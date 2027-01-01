const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const crypto = require('node:crypto')
const source = ts.transpileModule(fs.readFileSync('src/modules/customer-revenue/pos/services/paymentSubmission.ts', 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText

class ApiError extends Error {
  constructor(status) { super(); this.status = status }
}
const catalog = { type: 'company', id: '1', catalogId: 2 }
const method = { id: 3, name: 'Cash', methodType: 'CASH', active: true }
const card = { id: 10, name: 'Card', methodType: 'CARD', active: true }
const units = [{ id: 'a', version: 2, price: 3.25 }, { id: 'b', version: 0, price: 0 }]
const checkout = { tableId: 1, tableName: 'Table 01', sessionId: 'visit', units }
const parts = [{ method: card, cents: 125 }, { method, cents: 500 }]

function fixture() {
  const storage = new Map()
  const calls = []
  const answers = []
  const apiRequest = async (path, options) => {
    calls.push({ path, ...options })
    const answer = answers.shift()
    if (answer instanceof Error) throw answer
    return answer
  }
  function load(cashier) {
    const exports = {}
    const dependencies = { '@/services/httpClient': { apiRequest, ApiError },
      '@/services/posRuntime': { runtimeCashierId: () => cashier },
      './posCatalogService': { posOwnerPath: owner => '/api/companies/' + owner.id } }
    vm.runInNewContext(source, { exports, require: path => dependencies[path], AbortSignal, crypto,
      localStorage: { getItem: key => storage.get(key), setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) } })
    return exports
  }
  const api = load()
  const intent = api.preparePayment(checkout, [units[0]], parts, '')
  const receipt = { paymentId: 'payment', receiptNumber: 'R001', sessionId: 'visit',
    units: [{ ...units[0], version: 3 }], totalAmount: 3.25, receivedAmount: 6.25, changeAmount: 3,
    tenders: intent.request.tenders.map(t => ({ ...t, methodType: t.expectedMethodType, methodName: t.expectedMethodName })) }
  return { ...api, intent, calls, answers, receipt, load, storage }
}

test('recovery drafts belong to the original POS account, separate from management', async () => {
  const f = fixture()
  f.answers.push(new ApiError(503))
  await f.load('pos:7').submitPayment(catalog, f.intent, 'submit')
  assert.equal(f.load('pos:7').pendingPayment(catalog).request.requestKey, f.intent.request.requestKey)
  assert.equal(f.load('pos:8').pendingPayment(catalog), null)
  assert.equal(f.pendingPayment(catalog), null)
})

test('only the chosen portion is submitted, mixed cash uses applied vs received, duplicate clicks send once', async () => {
  const f = fixture()
  const r = f.intent.request
  assert.equal(r.units.length, 1)
  assert.equal(r.units[0].version, 2)
  assert.equal(r.tenders[0].expectedMethodType, 'CARD')
  assert.equal(r.tenders[0].expectedMethodName, 'Card')
  assert.equal(r.tenders[1].expectedMethodName, 'Cash')
  assert.equal(r.tenders[1].appliedAmount, 2)
  assert.equal(r.tenders[1].receivedAmount, 5)
  assert.equal(f.calls.length, 0)
  f.answers.push(f.receipt)
  const submit = () => f.submitPayment(catalog, f.intent, 'submit')
  const results = await Promise.all([submit(), submit()])
  assert.equal(results[0].status, 'paid')
  assert.equal(f.calls.length, 1)
  assert.equal(f.calls[0].path, '/api/companies/1/payments')
  assert.equal(f.calls[0].method, 'POST')
  assert.equal(f.pendingPayment(catalog), null)
})

test('unknown result survives reload, blocks new keys and 404 permits only an explicit same-body retry', async () => {
  const f = fixture()
  f.answers.push(new Error('offline'), new ApiError(404), f.receipt)
  assert.equal((await f.submitPayment(catalog, f.intent, 'submit')).status, 'unknown')
  const api = f.load()
  const pending = api.pendingPayment(catalog)
  assert.equal(api.pendingPayment({ ...catalog, catalogId: 3 }), null)
  const other = api.preparePayment(checkout, units, parts, '')
  assert.equal((await api.submitPayment(catalog, other, 'submit')).status, 'blocked')
  assert.equal((await api.submitPayment(catalog, pending, 'lookup')).status, 'missing')
  assert.equal(f.calls.length, 2)
  assert.equal(f.calls[1].method, 'GET')
  assert.equal(f.calls[1].path, '/api/companies/1/payments/by-request/' + pending.request.requestKey)
  assert.equal((await api.submitPayment(catalog, pending, 'retry')).status, 'paid')
  assert.equal(JSON.stringify(f.calls[2].body), JSON.stringify(f.calls[0].body))
})

test('legacy draft lookup preserves historical names and an explicit retry uses the original labels', async () => {
  for (const found of [true, false]) {
    const f = fixture()
    for (const part of f.intent.request.tenders) delete part.expectedMethodName
    f.storage.set('pos-pending-payment:/api/companies/1:2', JSON.stringify(f.intent))
    const pending = f.pendingPayment(catalog)
    if (found) {
      f.receipt.tenders[0].methodName = 'Historical card'
      f.answers.push(f.receipt)
      assert.equal((await f.submitPayment(catalog, pending, 'lookup')).status, 'paid')
      assert.equal(f.calls[0].method, 'GET')
    } else {
      f.answers.push(new ApiError(404), f.receipt)
      assert.equal((await f.submitPayment(catalog, pending, 'lookup')).status, 'missing')
      assert.equal((await f.submitPayment(catalog, pending, 'retry')).status, 'paid')
      assert.equal(f.calls[1].body.requestKey, pending.request.requestKey)
      assert.equal(f.calls[1].body.tenders[0].expectedMethodName, 'Card')
      assert.equal(f.calls[1].body.tenders[1].expectedMethodName, 'Cash')
    }
  }
})

test('wrong method name preserves the pending key until the original receipt is recovered', async () => {
  const f = fixture()
  const tenders = [f.receipt.tenders[0], { ...f.receipt.tenders[1], methodName: 'Renamed' }]
  f.answers.push({ ...f.receipt, tenders }, f.receipt)
  assert.equal((await f.submitPayment(catalog, f.intent, 'submit')).status, 'unknown')
  const pending = f.pendingPayment(catalog)
  assert.equal(pending.request.requestKey, f.intent.request.requestKey)
  assert.equal((await f.submitPayment(catalog, pending, 'lookup')).status, 'paid')
  assert.equal(f.calls.filter(c => c.method === 'POST').length, 1)
})

test('mismatched receipt keeps the intent until the original record is verified', async () => {
  const f = fixture()
  f.answers.push({ ...f.receipt, changeAmount: 9 }, f.receipt)
  assert.equal((await f.submitPayment(catalog, f.intent, 'submit')).status, 'unknown')
  assert.equal((await f.submitPayment(catalog, f.intent, 'lookup')).status, 'paid')
  assert.equal(f.calls.filter(c => c.method === 'POST').length, 1)
})

test('known rejection and unavailable browser storage do not trigger automatic retries', async () => {
  for (const status of [400, 409]) {
    const f = fixture()
    f.answers.push(new ApiError(status))
    assert.equal((await f.submitPayment(catalog, f.intent, 'submit')).status, 'rejected')
    assert.equal(f.pendingPayment(catalog), null)
    f.storage.set = () => { throw new Error('quota') }
    assert.equal((await f.submitPayment(catalog, f.intent, 'submit')).status, 'storage')
    assert.equal(f.calls.length, 1)
  }
})

test('zero checkout needs a reason, noncash excess and short payments never reach the API', () => {
  const f = fixture()
  const free = f.preparePayment(checkout, [units[1]], [], ' Gift ').request
  assert.equal(free.zeroAmountReason, 'Gift')
  assert.equal(free.tenders.length, 0)
  assert.throws(() => f.preparePayment(checkout, [units[1]], [], ' '))
  assert.throws(() => f.preparePayment(checkout, units, [{ method: card, cents: 500 }], ''))
  assert.throws(() => f.preparePayment(checkout, units, [parts[0]], ''))
  assert.throws(() => f.preparePayment(checkout, [units[0], units[0]], parts, ''))
  assert.equal(f.calls.length, 0)
})

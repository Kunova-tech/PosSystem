const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

function load(name, dependencies) {
  const exports = {}
  const source = fs.readFileSync('src/modules/customer-revenue/pos/services/' + name + '.ts', 'utf8')
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
    { exports, require: path => dependencies[path] })
  return exports
}

const catalog = { type: 'company', id: '1', catalogId: 2 }
const unit = { id: 'a', orderId: 'o1', orderNumber: '001', price: 0, name: 'Gift', version: 0, options: [] }
const checkout = { tableId: 1, tableName: 'Table 1', sessionId: 'visit', totalAmount: 0, units: [unit] }
const owner = load('posCatalogService', {})
class ApiError extends Error {
  constructor(status, code) { super(); this.status = status; this.code = code }
}
const service = apiRequest => load('paymentService', { '@/services/httpClient': { apiRequest, ApiError }, './posCatalogService': owner })

const methods = [
  { id: 1, catalogId: 2, methodType: 'CASH', name: 'Cash', active: true },
  { id: 2, catalogId: 2, methodType: 'QR', name: 'QR', active: false },
]

test('method errors distinguish confirmed business rules from ambiguous writes', async () => {
  const api = service()
  for (const [status, code, expected] of [
    [409, 'DUPLICATE_NAME', 'pmDuplicate'], [409, 'IN_USE', 'pmReferenced'], [409, 'LAST_ACTIVE', 'pmLast'],
    [409, 'OTHER', 'pmConflict'], [409, undefined, 'pmConflict'], [400, undefined, 'pmInvalid'],
    [403, undefined, 'pmDenied'], [500, undefined, 'pmUnconfirmed'],
  ]) assert.equal(api.methodChangeError(new ApiError(status, code)), 'pos.' + expected)
  assert.equal(api.methodChangeError(new TypeError('offline')), 'pos.pmUnconfirmed')
  await assert.rejects(api.changePaymentMethods(catalog, methods, { action: 'save', name: ' ' }),
    error => api.methodChangeError(error) === 'pos.pmInvalid')
})

test('method management scopes writes and preserves inactive rows in the full order', async () => {
  const card = { ...methods[0], id: 3, methodType: 'CARD', name: 'Visa' }
  const edited = { ...card, name: 'Card' }
  const responses = [card, edited, { ...edited, active: false }, [methods[1], methods[0]], undefined]
  const calls = []
  const api = service(async (path, { method, body }) => {
    calls.push([method, path, body && JSON.parse(JSON.stringify(body))])
    return responses.shift()
  })
  const change = (rows, action) => api.changePaymentMethods(catalog, rows, action)
  const created = await change(methods, { action: 'save', name: ' Visa ', methodType: 'CARD' })
  const renamed = await change(created, { action: 'save', id: 3, name: 'Card', methodType: 'CARD' })
  assert.equal((await change(renamed, { action: 'toggle', id: 3 }))[2].active, false)
  const sorted = await change(methods, { action: 'order', orderedIds: [2, 1] })
  assert.equal((await change(sorted, { action: 'delete', id: 2 }))[0].id, 1)
  const base = '/api/companies/1/payment-methods'
  assert.deepEqual(calls, [
    ['POST', base, { name: 'Visa', methodType: 'CARD' }],
    ['PUT', base + '/3', { name: 'Card', methodType: 'CARD' }],
    ['PUT', base + '/3/active', { active: false }],
    ['PUT', base + '/order', { orderedIds: [2, 1] }],
    ['DELETE', base + '/2', undefined],
  ])
})

test('invalid changes and removal of the last active method never reach the API', async () => {
  let calls = 0
  const api = service(async () => { calls++ })
  for (const change of [
    { action: 'toggle', id: 1 }, { action: 'delete', id: 1 },
    { action: 'order', orderedIds: [1] }, { action: 'order', orderedIds: [2, 2] },
    { action: 'save', name: ' '.repeat(3) }, { action: 'save', name: 'a'.repeat(101) },
  ]) await assert.rejects(api.changePaymentMethods(catalog, methods, change))
  assert.equal(calls, 0)
})

test('method management propagates conflicts without retry and rejects mismatched catalog responses', async () => {
  let calls = 0
  const conflict = new Error('Referenced')
  const api = service(async () => { calls++; throw conflict })
  await assert.rejects(api.changePaymentMethods(catalog, methods, { action: 'delete', id: 2 }), conflict)
  assert.equal(calls, 1)
  const wrong = service(async () => ({ ...methods[1], catalogId: 3, active: true }))
  await assert.rejects(wrong.changePaymentMethods(catalog, methods, { action: 'toggle', id: 2 }), /Invalid/)
  assert.equal(methods[1].active, false)
})

test('checkout starts both requests together and returns the selected table with its methods', async () => {
  const { signal } = new AbortController()
  const calls = []
  const cash = { id: 3, catalogId: 2, methodType: 'CASH', name: 'Cash', active: true }
  const paidItems = { ...checkout, totalAmount: 9, units: [{ ...unit, price: 9 }] }
  const api = service((path, options) => new Promise(resolve => calls.push({ path, options, resolve })))
  const pending = api.loadCheckout(catalog, 1, signal)
  assert.equal(calls.length, 2)
  assert.ok(calls.every(call => call.options.signal === signal))
  calls.find(call => call.path.includes('/checkout/')).resolve(paidItems)
  calls.find(call => call.path.includes('/payment-methods')).resolve([cash])
  const result = await pending
  assert.equal(result.checkout, paidItems)
  assert.deepEqual(result.methods, [cash])
})

test('method failure keeps unpaid items available and empty or free tables do not wait for methods', async () => {
  const { signal } = new AbortController()
  const order = { ...checkout, totalAmount: 9, units: [{ ...unit, price: 9 }] }
  const api = service(async path => {
    if (path.includes('/payment-methods')) throw new Error('offline')
    return order
  })
  const result = await api.loadCheckout(catalog, 1, signal)
  assert.equal(result.checkout, order)
  assert.equal(result.methods, null)
  for (const table of [checkout, { ...checkout, sessionId: null, units: [] }]) {
    const slow = service(async path => path.includes('/checkout/') ? table : new Promise(() => {}))
    assert.equal((await slow.loadCheckout(catalog, 1, signal)).checkout, table)
  }
})

test('payment methods are active, scoped to the selected owner and never submit money', async () => {
  const cash = { id: 3, catalogId: 2, methodType: 'CASH', name: 'Cash', active: true }
  const api = service(async (path, options) => {
    assert.equal(path, '/api/companies/1/payment-methods?activeOnly=true')
    assert.equal(options.method ?? 'GET', 'GET')
    assert.equal(options.cache, 'no-store')
    return [cash, { ...cash, id: 4, active: false }]
  })
  assert.deepEqual(await api.fetchPaymentMethods(catalog), [cash])
  for (const rows of [[cash, cash], [{ ...cash, catalogId: 4 }], [{ ...cash, methodType: 'UNKNOWN' }]]) {
    await assert.rejects(service(async () => rows).fetchPaymentMethods(catalog))
  }
})

test('checkout uses only the scoped checkout endpoint and passes cancellation through', async () => {
  const { signal } = new AbortController()
  const calls = []
  const { openCheckout } = service(async (path, options) => {
    calls.push(path)
    assert.equal(options.method, 'POST')
    assert.equal(options.cache, 'no-store')
    assert.equal(options.signal, signal)
    assert.equal(options.body, undefined)
    return checkout
  })
  assert.equal(await openCheckout(catalog, 1, signal), checkout)
  await openCheckout({ type: 'group', id: '5', catalogId: 3 }, 1, signal)
  await assert.rejects(openCheckout(catalog, 0))
  await assert.rejects(openCheckout({ ...catalog, id: '' }, 1))
  assert.deepEqual(calls, ['/api/companies/1/payments/checkout/1', '/api/groups/5/payments/checkout/1'])
})

test('checkout distinguishes empty tables from unpaid free portions and sums in cents', async () => {
  for (const result of [checkout, { ...checkout, sessionId: null, units: [] },
    { ...checkout, totalAmount: 0.3, units: [{ ...unit, price: 0.1 }, { ...unit, id: 'b', price: 0.2 }] }]) {
    assert.equal(await service(async () => result).openCheckout(catalog, 1), result)
  }
})

test('checkout rejects mismatched tables, stale or malformed portions and inconsistent totals', async () => {
  for (const fields of [{ tableId: 2 }, { sessionId: null }, { units: [] }, { units: [unit, unit] },
    { totalAmount: 3 }, { units: [{ ...unit, version: -1 }] }, { units: [{ ...unit, price: -1 }] }]) {
    await assert.rejects(service(async () => ({ ...checkout, ...fields })).openCheckout(catalog, 1))
  }
})

test('a failed checkout is not treated as an empty table or automatically retried', async () => {
  let calls = 0
  const { openCheckout } = service(async () => { calls++; throw new Error('Offline') })
  await assert.rejects(openCheckout(catalog, 1), /Offline/)
  assert.equal(calls, 1)
})

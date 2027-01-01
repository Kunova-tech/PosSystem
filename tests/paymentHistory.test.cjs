const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')

const catalog = { type: 'company', id: '1', catalogId: 2 }
const filters = { keyword: ' Coke & tea ', from: '2026-12-30', to: '2026-12-31', method: '1', page: 2 }
const signal = new AbortController().signal
const cash = { paymentMethodId: 1, methodType: 'CASH', methodName: 'Cash', appliedAmount: 3.1, receivedAmount: 5 }
const item = { paymentId: 'p1', receiptNumber: 'R1', paidAt: '2026-12-30T06:00:00Z', totalAmount: 3.1, matchedAmount: 3.1, tenders: [cash] }
function load(name, deps = {}) {
  const exports = {}
  const path = name.startsWith('src/') ? name : 'src/modules/customer-revenue/pos/services/' + name
  const source = fs.readFileSync(path + '.ts', 'utf8')
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, require: path => deps[path], URLSearchParams })
  return exports
}
function service(apiRequest) {
  return load('paymentHistory', { './posCatalogService': load('posCatalogService'), '@/services/httpClient': { apiRequest } })
}

test('history requests one server page with scoped, encoded filters and no writes', async () => {
  const api = service(async (path, options) => {
    assert.equal(path, '/api/companies/1/payments?page=2&size=5&keyword=Coke+%26+tea&dateFrom=2026-12-30&dateTo=2026-12-31&paymentMethodId=1')
    assert.equal(options.method ?? 'GET', 'GET')
    assert.equal(options.signal, signal)
    assert.equal(options.cache, 'no-store')
    return { page: 2, size: 5, totalCount: 6, totalAmount: 55, items: [item] }
  })
  const data = await api.fetchHistory(catalog, filters, signal)
  assert.equal(data.totalAmount, 55)
  assert.equal(data.items.length, 1)
})

test('invalid history amounts, matching method and page boundaries are rejected', async () => {
  const page = { page: 2, size: 5, totalCount: 6, totalAmount: 55, items: [item] }
  for (const patch of [{ size: 6 }, { totalCount: -1 }, { totalCount: 5 }, { totalAmount: -1 },
    { totalAmount: 2 }, { totalAmount: 5.333 }, { totalCount: 20, items: Array(6).fill(item) }]) {
    await assert.rejects(service(async () => ({ ...page, ...patch })).fetchHistory(catalog, filters, signal))
  }
  for (const patch of [{ matchedAmount: -1 }, { matchedAmount: 3 }, { matchedAmount: 4 }, { totalAmount: 5 },
    { tenders: [{ ...cash, paymentMethodId: 2 }] }, { tenders: [{ ...cash, receivedAmount: 2 }] },
    { tenders: [{ ...cash, methodType: 'CARD' }] }, { paidAt: 'bad date' }]) {
    await assert.rejects(service(async () => ({ ...page, items: [{ ...item, ...patch }] })).fetchHistory(catalog, filters, signal))
  }
})

test('a shrinking history moves to its last available page without losing the summary', async () => {
  for (const [totalCount, target] of [[10, 2], [4, 1], [0, 1]]) {
    const api = service(async () => ({ page: 3, size: 5, totalCount, totalAmount: totalCount * 5, items: [] }))
    const data = await api.fetchHistory(catalog, { ...filters, page: 3 }, signal)
    assert.equal(api.availableHistoryPage(data), target)
    assert.equal(data.totalAmount, totalCount * 5)
  }
})

test('clearing the date range keeps all dates available', async () => {
  const api = service(async path => {
    assert.equal(path, '/api/companies/1/payments?page=1&size=5')
    return { page: 1, size: 5, totalCount: 0, totalAmount: 0, items: [] }
  })
  await api.fetchHistory(catalog, { keyword: '', from: '', to: '', method: '', page: 1 }, signal)
})

test('history defaults to today and shows matched amounts while details keep the full receipt', () => {
  const source = fs.readFileSync('src/modules/customer-revenue/pos/pages/PaymentsPage.tsx', 'utf8')
  const { outputText } = ts.transpileModule(source, {
    fileName: 'PaymentsPage.tsx',
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  })
  const split = [{ ...cash, appliedAmount: 30, receivedAmount: 30 },
    { paymentMethodId: 2, methodName: 'Card', appliedAmount: 70, receivedAmount: 70 }]
  for (const [method, matchedAmount] of [['1', 30], ['2', 70], ['', 100], ['MIXED', 100], ['FREE', 0]]) {
    const totalAmount = method === 'FREE' ? 0 : 100
    const row = { ...item, paidAt: '2026-12-31T16:00:00Z', totalAmount, matchedAmount, tenders: totalAmount ? split : [] }
    const timeZone = method === 'FREE' ? 'Asia/Kuala_Lumpur' : 'UTC'
    const data = { items: [row], size: 5, page: 1, totalCount: 1, totalAmount: matchedAmount, timeZone }
    const responses = [data]
    const dates = load('src/components/ui/dateRange')
    const deps = {
      react: { ...React, useState: initial => React.useState(typeof initial === 'function' ? () => ({ ...initial(), method })
        : initial === undefined ? responses.shift() : initial) },
      'react/jsx-runtime': require('react/jsx-runtime'),
      'react-i18next': { useTranslation: () => ({ t: key => key }) },
      '../hooks/usePosCatalog': { usePosCatalog: () => ({ catalog }) },
      '../services/posCatalogService': { posOwnerKey: () => 'company:1' },
      '../services/paymentHistory': service(),
      '../services/paymentTime': load('paymentTime'),
      '@/components/ui/dateRange': dates,
      '@/components/ui/DateRangeField': { DateRangeField: props => {
        assert.equal(props.timeZone, timeZone)
        assert.equal(props.value.from, '2027-01-01')
        assert.equal(props.value.to, props.value.from)
        return null
      } },
      '../services/paymentDraft': load('paymentDraft'),
      '@/components/ui/TablePanel': { TablePanel: ({ children }) => children },
    }
    const page = {}
    const Today = class extends Date { constructor() { super('2026-12-31T16:00:00Z') } }
    vm.runInNewContext(outputText, { exports: page, Date: Today, require: path => deps[path] ?? new Proxy({}, { get: () => () => null }) })
    const html = renderToStaticMarkup(React.createElement(page.PaymentsPage))
    assert.equal(html.match(/class="ph-record"[^>]*>.*?<b>(.*?)<\/b>/)[1], 'RM ' + matchedAmount.toFixed(2))
    assert.ok(html.includes('class="ph-total">RM ' + totalAmount.toFixed(2)))
    const timestamp = timeZone === 'UTC' ? '31/12/2026, 16:00' : '01/01/2027, 00:00'
    assert.ok(html.includes('class="ph-day">' + timestamp.split(',')[0]))
    assert.ok(html.includes(timestamp))
  }
})

test('grouped cash amounts use integer cents and repeated tenders stay one method', () => {
  const groups = service().groupTenders([cash, { ...cash, receivedAmount: 0.2, appliedAmount: 0.2 }])
  assert.equal(groups.length, 1)
  assert.equal(groups[0].count, 2)
  assert.equal(groups[0].applied, 330)
  assert.equal(groups[0].received - groups[0].applied, 190)
})

test('unsupported mixed or free filters cannot silently show unfiltered results', async () => {
  const api = service(async () => ({ page: 2, size: 5, totalCount: 6, totalAmount: 55, items: [item] }))
  for (const method of ['MIXED', 'FREE']) {
    await assert.rejects(api.fetchHistory(catalog, { ...filters, method }, signal), /Invalid payment history/)
  }
})

test('group receipt is read by ID and inconsistent snapshots are rejected', async () => {
  const group = { ...catalog, type: 'group' }
  const receipt = { ...item, receivedAmount: 5, changeAmount: 1.9, units: [{ price: 3.1, options: [] }] }
  const api = service(async (path, options) => {
    assert.equal(path, '/api/groups/1/payments/p1')
    assert.equal(options.method ?? 'GET', 'GET')
    return receipt
  })
  assert.equal(await api.fetchHistoryReceipt(group, item, signal), receipt)
  for (const patch of [{ paymentId: 'p2' }, { receiptNumber: 'R2' }, { units: [] }, { totalAmount: 1 },
    { changeAmount: 0 }, { receivedAmount: 3.1 }, { units: [{ price: 3, options: [] }] }]) {
    await assert.rejects(service(async () => ({ ...receipt, ...patch })).fetchHistoryReceipt(group, item, signal))
  }
})

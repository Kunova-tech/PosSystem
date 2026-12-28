const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const service = {}
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/modules/customer-revenue/pos/services/orderService.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText, { exports: service, require: () => ({}) })

test('three portions become three independent request units with option IDs', () => {
  const selection = { 2: [11, 10] }
  const units = service.orderUnitRequests([{ source: { id: 7 }, price: 750, selection, quantity: 3 }])
  assert.equal(units.length, 3)
  assert.equal(units[0].itemId, 7)
  assert.equal(units[0].expectedPrice, 7.5)
  assert.equal(units[0].selections[0].optionIds.join(','), '10,11')
  assert.notEqual(units[0], units[1])
  assert.notEqual(units[0].selections[0].optionIds, units[1].selections[0].optionIds)
  assert.equal(selection[2].join(','), '11,10')
})

test('oversized or invalid orders are rejected before submission', () => {
  for (const quantity of [0, -1, .5, 501]) assert.throws(() => service.orderUnitRequests([{ source: { id: 7 }, price: 100, quantity }]))
  assert.throws(() => service.orderUnitRequests([{ source: { id: 7 }, price: 100, quantity: 300 }, { source: { id: 8 }, price: 100, quantity: 300 }]))
})
test('free text remarks travel with each portion and keep distinct instructions', () => {
  const units = service.orderUnitRequests([
    { source: { id: 7 }, price: 100, quantity: 2, remark: ' No onion ' },
    { source: { id: 7 }, price: 100, quantity: 1, remark: 'Extra onion' },
  ])
  assert.equal(units[0].remark, 'No onion')
  assert.equal(units[1].remark, 'No onion')
  assert.equal(units[2].remark, 'Extra onion')
  assert.throws(() => service.orderUnitRequests([{ source: { id: 7 }, price: 100, quantity: 1, remark: 'x'.repeat(501) }]))
})

function transferFixture() {
  const calls = []
  const api = {}
  const dependencies = {
    '@/services/httpClient': { apiRequest: async (...args) => { calls.push(args); return [] } },
    './posCatalogService': { posOwnerPath: () => '/api/companies/1' },
  }
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/modules/customer-revenue/pos/services/orderService.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText, { exports: api, require: name => dependencies[name] })
  return { api, calls }
}

test('saved open item edits keep the manual price separate from extras and remarks', async () => {
  const { api, calls } = transferFixture()
  const saved = { id: 'a', version: 1, tableId: 10, paymentStatus: 'UNPAID', price: 43.10,
    options: [{ pricingMode: 'ADDITIONAL_PRICE', price: 5 }, { pricingMode: 'ADDITIONAL_PRICE', price: 0.10 },
      { pricingMode: 'INCLUDED', price: 0 }] }
  const basePrice = api.savedBasePrice(saved)
  assert.equal(basePrice, 3800)
  const [item] = api.orderUnitRequests([{ source: { id: 7, openItem: true, allowNameOverride: true },
    name: 'Fish', price: 4310, basePrice, quantity: 1, remark: ' No onion ', selection: { 2: [3] } }])
  await api.editSavedOrderUnit({}, saved, item, 2)
  assert.deepEqual(JSON.parse(JSON.stringify(calls[0][1].body)), { tableId: 10, version: 1, quantity: 2,
    item: { itemId: 7, expectedPrice: 43.10, openItemName: 'Fish', openItemPrice: 38, remark: 'No onion',
      selections: [{ classId: 2, optionIds: [3] }] } })
})

test('batch transfers send each selected portion ID and version with the whole-table flag', async () => {
  const { api, calls } = transferFixture()
  const units = [{ id: 'a', version: 0, tableId: 10, paymentStatus: 'UNPAID' }, { id: 'b', version: 2, tableId: 10, paymentStatus: 'UNPAID' }]
  await api.transferOrderUnits({}, units, 11, true)
  assert.equal(calls[0][0], '/api/companies/1/orders/transfer')
  const body = JSON.parse(JSON.stringify(calls[0][1].body))
  assert.deepEqual(body, { fromTableId: 10, toTableId: 11, units: [{ id: 'a', version: 0 }, { id: 'b', version: 2 }], wholeTable: true })
})

test('empty, duplicate, paid, mixed-table and same-table moves never issue a request', async () => {
  const { api, calls } = transferFixture()
  const a = { id: 'a', version: 0, tableId: 10, paymentStatus: 'UNPAID' }
  for (const units of [[], [a, a], [{ ...a, paymentStatus: 'PAID' }], [a, { ...a, id: 'b', tableId: 12 }]]) {
    await assert.rejects(() => api.transferOrderUnits({}, units, 11))
  }
  await assert.rejects(() => api.transferOrderUnits({}, [a], 10))
  assert.equal(calls.length, 0)
})

test('open prices are per unit and custom names are restricted to enabled items', () => {
  const line = { source: { id: 7, openItem: true }, name: 'Fish', basePrice: 3800, price: 4300, quantity: 2 }
  const units = service.orderUnitRequests([line,
    { ...line, source: { ...line.source, allowNameOverride: true }, name: ' Special ', basePrice: 1250, price: 1250, quantity: 1 },
    { ...line, source: { id: 8 }, quantity: 1 }])
  assert.equal(units.length, 4)
  assert.equal(units[0].openItemPrice, 38)
  assert.equal(units[1].expectedPrice, 43)
  assert.equal(units[0].openItemName, undefined)
  assert.equal(units[2].openItemPrice, 12.5)
  assert.equal(units[2].openItemName, 'Special')
  assert.equal(units[3].openItemPrice, undefined)
  for (const basePrice of [undefined, -1, 0, 1.5, 1000000000000]) {
    assert.throws(() => service.orderUnitRequests([{ ...line, basePrice }]))
  }
})

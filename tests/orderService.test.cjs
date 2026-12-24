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

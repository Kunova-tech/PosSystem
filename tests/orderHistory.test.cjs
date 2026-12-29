const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const moduleResult = { exports: {} }
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/modules/customer-revenue/pos/services/orderHistory.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, moduleResult)
const { filterOrderHistory, groupOrderUnits } = moduleResult.exports
const order = (id, statuses) => ({ id, units: statuses.map((paymentStatus, index) => ({ id: id + index, paymentStatus })) })
const orders = [order('unpaid', ['UNPAID', 'VOIDED']), order('mixed', ['PAID', 'UNPAID']), order('paid', ['PAID', 'VOIDED']), order('void', ['VOIDED']), order('empty', [])]
const ids = rows => Array.from(rows, row => row.id)

const portion = (number, changes = {}) => ({ id: String(number), number, orderId: 'order', itemId: 1, code: 'SUSHI', name: 'Salmon Sushi', price: 5, tableId: 4, paymentStatus: 'UNPAID', kitchenStatus: 'PENDING', options: [], ...changes })

test('identical portions are grouped without changing the stored portions', () => {
  const units = [portion(186), portion(187)]
  const groups = groupOrderUnits(units)
  assert.equal(groups.length, 1)
  assert.equal(groups[0].units.length, 2)
  assert.equal(groups[0].units.reduce((sum, unit) => sum + unit.price, 0), 10)
  assert.equal(units.length, 2)
})
test('different prices, remarks, names, tables, states and void reasons stay separate', () => {
  for (const changes of [{ price: 6 }, { remark: 'No sauce' }, { name: 'Custom Sushi' }, { tableId: 5 }, { paymentStatus: 'PAID' }, { kitchenStatus: 'READY' }, { voidReason: 'Wrong item' }, { itemId: 2 }]) {
    assert.equal(groupOrderUnits([portion(1), portion(2, changes)]).length, 2)
  }
})
test('option order does not prevent grouping but different choices do', () => {
  const option = { classId: 1, optionId: 2, name: 'Less ice', className: 'Ice', pricingMode: 'INCLUDED', price: 0 }
  const second = { ...option, classId: 3, optionId: 4 }
  assert.equal(groupOrderUnits([portion(1, { options: [option, second] }), portion(2, { options: [second, option] })]).length, 1)
  assert.equal(groupOrderUnits([portion(1, { options: [option] }), portion(2, { options: [second] })]).length, 2)
})

test('unpaid includes any order with payable portions, including partially paid orders', () => {
  const result = filterOrderHistory(orders, 'UNPAID')
  assert.deepEqual(ids(result), ['unpaid', 'mixed'])
  assert.equal(result[0].units.length, 1)
  assert.equal(orders[0].units.length, 2)
})
test('paid excludes orders that still have unpaid portions', () => {
  assert.deepEqual(ids(filterOrderHistory(orders, 'PAID')), ['paid'])
})
test('all includes fully voided orders while hiding voided portions in active orders', () => {
  const result = filterOrderHistory(orders, 'all')
  assert.deepEqual(ids(result), ['unpaid', 'mixed', 'paid', 'void'])
  assert.equal(result[0].units.length, 1)
  assert.equal(result[3].units[0].paymentStatus, 'VOIDED')
})
test('voided includes only fully voided orders', () => {
  assert.deepEqual(ids(filterOrderHistory(orders, 'VOIDED')), ['void'])
})

test('all except fully voided keeps unpaid, paid and partially voided orders', () => {
  const result = filterOrderHistory(orders, 'NON_VOIDED')
  assert.deepEqual(ids(result), ['unpaid', 'mixed', 'paid'])
  assert.equal(result[0].units.length, 1)
  assert.equal(orders[0].units.length, 2)
})

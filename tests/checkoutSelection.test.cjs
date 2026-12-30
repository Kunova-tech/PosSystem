const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

function load(name, dependencies = {}) {
  const exports = {}
  const source = fs.readFileSync('src/modules/customer-revenue/pos/services/' + name + '.ts', 'utf8')
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, require: path => dependencies[path] })
  return exports
}
const { checkoutOrders, checkoutSummary, selectPortions } = load('checkoutSelection', {
  './orderHistory': load('orderHistory'),
})
const coke = { orderId: 'a', orderNumber: '001', itemId: 1, code: 'DR', name: 'Coke', version: 0, price: 3,
  options: [{ classId: 1, optionId: 2, className: 'Ice', name: 'Normal', price: 0 }] }
const drinks = [1, 2, 3].map(id => ({ ...coke, id: String(id), version: id }))

test('full, partial and empty checkout preserve individual IDs and versions without mutating the order', () => {
  const all = selectPortions(new Set(), drinks, 3)
  const partial = selectPortions(all, drinks, 2)
  assert.equal(checkoutSummary(drinks, all).dueCents, 900)
  const summary = checkoutSummary(drinks, partial)
  assert.deepEqual(summary.portions.map(unit => [unit.id, unit.version]), [['1', 1], ['2', 2]])
  assert.equal(summary.dueCents, 600)
  assert.equal(selectPortions(partial, drinks, 0).size, 0)
  assert.equal(selectPortions(partial, drinks, 4), partial)
  assert.equal(selectPortions(partial, drinks, -1), partial)
})

test('orders, open prices, remarks and modifiers stay distinct', () => {
  const orders = checkoutOrders([...drinks, { ...coke, id: '4', orderId: 'b', orderNumber: '002' },
    { ...coke, id: '5', price: 5 }, { ...coke, id: '6', remark: 'No straw' },
    { ...coke, id: '7', options: [] }])
  assert.equal(orders.length, 2)
  assert.equal(orders[0].groups.length, 4)
  assert.equal(orders[0].groups[0].units.length, 3)
  assert.equal(orders[1].number, '002')
})

test('free portions count, stored prices already include extras and cents sum exactly', () => {
  const gift = { ...coke, id: 'g', price: 0 }
  const units = [gift, { ...coke, id: 'x', price: 0.1 }, { ...coke, id: 'y', price: 0.2, options: [{ price: 0.1 }] }]
  const selected = selectPortions(new Set(), [gift], 1)
  assert.equal(checkoutSummary(units, selected).portions.length, 1)
  assert.equal(checkoutSummary(units, selected).dueCents, 0)
  const both = selectPortions(selected, units.slice(1), 2)
  assert.equal(checkoutSummary(units, both).dueCents, 30)
  assert.equal(selectPortions(both, [gift], 0).size, 2)
  assert.equal(checkoutSummary([], both).dueCents, 0)
})

test('a checkout allows 1000 distinct portions and rejects overflow without losing current selections', () => {
  const units = Array.from({ length: 1001 }, (_, id) => ({ ...coke, id: String(id) }))
  const selected = selectPortions(new Set(), units, 1000)
  assert.equal(selected.size, 1000)
  assert.equal(selectPortions(selected, [units[1000]], 1), selected)
  assert.equal(selectPortions(selected, units, 0).size, 0)
})

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const api = {}
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/modules/customer-revenue/pos/services/itemCustomization.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText, { exports: api })
const group = (id, pricingMode = 'ADDITIONAL_PRICE', min = 1, max = 1) => ({
  assignment: { classId: id, minSelection: min, maxSelection: max, pricingMode },
  detail: { id, name: 'Ice', status: 'ACTIVE', options: [
    { id: 10, status: 'ACTIVE', itemId: null, remarkText: 'Less ice', additionalPrice: .1, displayOrder: 0 },
    { id: 11, status: 'ACTIVE', itemId: null, remarkText: 'Regular ice', additionalPrice: .2, displayOrder: 1 },
  ] },
})
const item = (groups) => ({ id: 1, prices: [{ isDefault: true, sellingPrice: 7 }], classAssignments: groups.map(g => g.assignment) })

test('required selections, limits, duplicates and unknown choices are rejected', () => {
  const g = group(2)
  for (const selected of [[], [10, 11], [10, 10], [999]]) {
    assert.equal(api.customizeItem(item([g]), [g], { 2: selected }, []).valid, false)
  }
  assert.equal(api.customizeItem(item([g]), [], {}, []).valid, false)
})

test('ice choices produce distinct lines and repeated choices use a stable key', () => {
  const g = group(2, 'INCLUDED')
  const less = api.customizeItem(item([g]), [g], { 2: [10] }, [])
  const regular = api.customizeItem(item([g]), [g], { 2: [11] }, [])
  assert.equal(less.valid, true)
  assert.equal(less.price, 700)
  assert.equal(less.labels[0], 'Ice: Less ice')
  assert.notEqual(less.key, regular.key)
  assert.equal(less.key, api.customizeItem(item([g]), [g], { 2: [10] }, []).key)
})

test('multiple add-ons use integer cents and selection order does not split lines', () => {
  const g = group(2, 'ADDITIONAL_PRICE', 0, 2)
  const result = api.customizeItem(item([g]), [g], { 2: [11, 10] }, [])
  assert.equal(result.valid, true)
  assert.equal(result.price, 730)
  assert.equal(result.key, api.customizeItem(item([g]), [g], { 2: [10, 11] }, []).key)
})

test('selected item price replaces the base and additional groups still add their charges', () => {
  const g = group(2, 'ITEM_PRICE')
  g.detail.options[0].itemId = 9
  g.detail.options[0].remarkText = null
  const extra = group(3)
  const subitem = { id: 9, name: 'Large', status: 'ACTIVE', prices: [{ isDefault: true, sellingPrice: 9 }] }
  const result = api.customizeItem(item([g, extra]), [extra, g], { 2: [10], 3: [11] }, [subitem])
  assert.equal(result.valid, true)
  assert.equal(result.price, 920)
  subitem.status = 'INACTIVE'
  assert.equal(api.customizeItem(item([g]), [g], { 2: [10] }, [subitem]).valid, false)
})

test('inactive classes and options cannot be added', () => {
  const g = group(2)
  g.detail.options[0].status = 'INACTIVE'
  assert.equal(api.customizeItem(item([g]), [g], { 2: [10] }, []).valid, false)
  g.detail.status = 'INACTIVE'
  assert.equal(api.customizeItem(item([g]), [g], { 2: [11] }, []).valid, false)
})

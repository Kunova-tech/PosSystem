const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')

function load(name, dependencies = {}) {
  const exports = {}
  const file = path.join(__dirname, '../src/modules/customer-revenue/pos/services', name + '.ts')
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, require: key => dependencies[key] })
  return exports
}

const form = load('itemForm')
const { previewOptions, previewTotal } = load('assignmentPreview', { './itemForm': form })
const draft = { productMode: 'ITEM', prices: [{ amount: '90.00' }, { amount: '7.10', isDefault: true }] }
const option = { id: 5, itemId: 8, status: 'ACTIVE', additionalPrice: 0.20, displayOrder: 1 }
const group = { catalogId: 1, status: 'ACTIVE', options: [option] }
const item = { catalogId: 1, name: 'Coffee', status: 'ACTIVE',
  prices: [{ sellingPrice: 9 }, { sellingPrice: 6, isDefault: true }] }

function row(pricingMode) {
  return { classId: 1, minSelection: 1, maxSelection: 1,
    options: previewOptions(group, { pricingMode }, new Map([[8, item]])) }
}

test('preview uses the default price, ignores included surcharges and never adds a chooser parent', () => {
  const before = JSON.stringify({ draft, group, item })
  assert.equal(previewTotal(draft, [row('ADDITIONAL_PRICE')], { 1: [5] }), 7.30)
  assert.equal(previewTotal(draft, [row('INCLUDED')], { 1: [5] }), 7.10)
  const chooser = { ...draft, productMode: 'CHOOSER' }
  assert.equal(previewTotal(chooser, [row('ITEM_PRICE')], { 1: [5] }), 6)
  assert.equal(previewTotal(chooser, [row('ITEM_PRICE')], {}), 'pos.previewPending')
  assert.equal(JSON.stringify({ draft, group, item }), before)
})

test('preview tolerates fewer options than max and rejects incomplete, excessive or invalid totals', () => {
  const r = row('ADDITIONAL_PRICE')
  assert.equal(previewTotal(draft, [{ ...r, maxSelection: 3 }], { 1: [5, 5] }), 7.30)
  assert.equal(previewTotal(draft, [r], { 1: [42] }), 'pos.previewPending')
  const options = [...r.options, { id: 7, cents: 25 }]
  assert.equal(previewTotal(draft, [{ ...r, options }], { 1: [5, 7] }), 'pos.previewPending')
  assert.equal(previewTotal({ ...draft, prices: [{ isDefault: true, amount: '2.123' }] }, [], {}), 'pos.previewPriceMissing')
})

test('unavailable items are excluded and active remarks follow display order', () => {
  for (const other of [{ ...item, status: 'INACTIVE' }, { ...item, catalogId: 2 }, undefined]) {
    assert.equal(previewOptions(group, {}, new Map([[8, other]])).length, 0)
  }
  const remark = { ...option, itemId: null, remarkText: 'Less sugar' }
  const options = [remark, { ...remark, id: 6, displayOrder: 0 }, { ...remark, id: 7, status: 'INACTIVE' }]
  const result = previewOptions({ ...group, options }, { pricingMode: 'ADDITIONAL_PRICE' }, new Map())
  assert.equal(result.map(o => o.id).join(','), '6,5')
  assert.equal(result[0].label, 'Less sugar')
  assert.equal(result[0].cents, 20)
})

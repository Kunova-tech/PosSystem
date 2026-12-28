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

test('preview excludes open items only when the child supplies the price', () => {
  const items = new Map([[8, { ...item, openItem: true }]])
  const options = pricingMode => previewOptions(group, { pricingMode }, items)
  assert.equal(options('ITEM_PRICE').length, 0)
  assert.equal(options('INCLUDED')[0].cents, 0)
  assert.equal(options('ADDITIONAL_PRICE')[0].cents, 20)
})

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

function previewComponent(modules) {
  const exports = {}
  const source = fs.readFileSync('src/modules/customer-revenue/pos/components/AssignmentPreview.tsx', 'utf8')
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, { exports, require: key => modules[key] || {}, AbortController, queueMicrotask })
  return exports.AssignmentPreview
}

test('preview waits for matching details when a save changes assignment count or order before effects run', () => {
  const catalog = { type: 'company', id: '1', catalogId: 101 }
  const details = [9, 4].map(id => ({ id, catalogId: 101, name: 'Group ' + id, status: 'ACTIVE', options: [] }))
  const render = previewComponent({
    react: { useState: value => [value === null ? details : value, () => {}], useEffect: () => {} },
    'react/jsx-runtime': require('react/jsx-runtime'),
    'react-i18next': { useTranslation: () => ({ t: key => key }) },
    '../services/itemForm': form,
    '../services/assignmentPreview': { previewOptions, previewTotal },
  })
  function preview(ids) {
    const classAssignments = ids.map(classId => ({ classId, minSelection: '0', maxSelection: '1', pricingMode: 'INCLUDED' }))
    return render({ catalog, draft: { ...draft, classAssignments }, items: [], classes: new Map(ids.map(id => [id, { id }])) })
  }
  assert.equal(preview([9, 4]).type, 'div')
  assert.equal(preview([9, 4, 5]).props.role, 'status')
  assert.equal(preview([4, 9]).props.role, 'status')
  assert.equal(preview([9]).props.role, 'status')
})

test('preview skips a discarded StrictMode mount, keeps the same request key for rule edits and cancels on exit', async () => {
  const calls = []
  let effect, dependencies
  const modules = {
    react: {
      useState: value => [value, () => {}],
      useEffect: (callback, deps) => { effect = callback; dependencies = deps },
    },
    'react/jsx-runtime': require('react/jsx-runtime'),
    'react-i18next': { useTranslation: () => ({ t: key => key }) },
    '../services/itemClassService': {
      fetchPreviewClasses: (catalog, ids, signal) => {
        calls.push({ catalog, ids, signal })
        return new Promise(() => {})
      },
    },
  }
  const AssignmentPreview = previewComponent(modules)
  const catalog = { type: 'company', id: '1', catalogId: 101 }
  function render(ids, maxSelection) {
    const classAssignments = ids.map(classId => ({ classId, maxSelection }))
    AssignmentPreview({ catalog, draft: { classAssignments } })
    return dependencies
  }
  const first = render([9, 4], '1')
  const discard = effect()
  discard()
  const close = effect()
  await new Promise(setImmediate)
  assert.equal(calls.length, 1)
  assert.deepEqual(Array.from(calls[0].ids), [9, 4])
  assert.equal(calls[0].catalog, catalog)
  assert.deepEqual(render([9, 4], '2'), first)
  assert.notDeepEqual(render([4, 9], '2'), first)
  close()
  assert.equal(calls[0].signal.aborted, true)
})

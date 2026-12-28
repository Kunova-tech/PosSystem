const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')

const form = {}
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/modules/customer-revenue/pos/services/itemForm.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports: form })

function draft() {
  const value = form.newItemDraft()
  Object.assign(value, { code: 'COFFEE', name: '  Vanilla Latte  ', description: 'Coffee with milk', uomCode: 'CUP' })
  value.prices[0].amount = '10.00'
  return value
}

const topping = { id: 4, classType: 'ITEM', name: 'Topping', status: 'ACTIVE' }
const sugar = { id: 5, classType: 'REMARK', name: 'Sugar', status: 'ACTIVE' }
const groups = new Map([[4, topping], [5, sugar]])

test('assignment defaults, inactive classes and duplicate clicks', () => {
  const value = draft()
  assert.equal(value.productMode, 'ITEM')
  value.classAssignments = form.addAssignment(value, topping)
  assert.equal(form.addAssignment(value, topping), value.classAssignments)
  assert.equal(form.addAssignment(value, { ...sugar, status: 'INACTIVE' }), value.classAssignments)
  value.classAssignments[0].maxSelection = '3'
  value.classAssignments = form.addAssignment(value, sugar)
  const rows = form.buildItemRequest(value, groups).classAssignments
  assert.deepEqual(JSON.parse(JSON.stringify(rows[0])), {
    classId: 4, minSelection: 0, maxSelection: 3, displayOrder: 1, pricingMode: 'ADDITIONAL_PRICE',
  })
  assert.equal(rows[1].displayOrder, 2)
  assert.throws(() => form.buildItemRequest(value, new Map()), /invalidAssignment/)
  value.classAssignments.push(value.classAssignments[0])
  assert.throws(() => form.buildItemRequest(value, groups), /invalidAssignment/)
})

test('rejects missing, fractional, negative and overflowing selection counts', () => {
  const value = draft()
  const [row] = form.addAssignment(value, topping)
  for (const change of [{ minSelection: '-1' }, { minSelection: '2' }, { maxSelection: '0' }, { maxSelection: '' },
    { maxSelection: '2147483648' }, { maxSelection: '1.5' }, { minSelection: '1e2' }]) {
    value.classAssignments = [{ ...row, ...change }]
    assert.throws(() => form.buildItemRequest(value, groups), /assignmentRange/)
  }
  value.classAssignments = [{ ...row, minSelection: '1', maxSelection: '2147483647' }]
  assert.equal(form.buildItemRequest(value, groups).classAssignments[0].maxSelection, 2147483647)
})

test('assignment positions replace duplicate order values and follow the class through reorders and removals', () => {
  const original = form.buildItemRequest(draft())
  original.classAssignments = [
    { classId: 4, minSelection: 0, maxSelection: 3, pricingMode: 'ADDITIONAL_PRICE', displayOrder: 2 },
    { classId: 5, minSelection: 1, maxSelection: 1, pricingMode: 'INCLUDED', displayOrder: 2 },
  ]
  const edit = form.itemToDraft(original)
  const save = () => form.itemUpdateBody(form.buildItemRequest(edit, groups), original)
  assert.equal(save().classAssignments[0].displayOrder, 1)
  edit.classAssignments.reverse()
  const saved = save()
  assert.equal(saved.classAssignments[0].classId, 5)
  assert.equal(saved.classAssignments[0].pricingMode, 'INCLUDED')
  assert.equal(saved.classAssignments[1].displayOrder, 2)
  assert.equal(saved.classAssignments[1].maxSelection, 3)
  edit.classAssignments.shift()
  assert.equal(save().classAssignments[0].displayOrder, 1)
  assert.equal(original.classAssignments[0].displayOrder, 2)
})

test('switching chooser main updates both roles without reordering or mutating other assignments', () => {
  const value = draft()
  value.productMode = 'CHOOSER'
  const coffee = { ...topping, id: 6, name: 'Coffee' }
  for (const group of [sugar, coffee, topping]) value.classAssignments = form.addAssignment(value, group)
  const original = value.classAssignments
  original[0].pricingMode = 'INCLUDED'
  original[2].maxSelection = '3'
  for (const invalid of [sugar, coffee, { ...topping, status: 'INACTIVE' }, { ...topping, id: 20 }]) {
    assert.equal(form.setChooserMain(value, invalid), original)
  }
  assert.equal(form.setChooserMain({ ...value, productMode: 'COMBO' }, topping), original)
  value.classAssignments = form.setChooserMain(value, topping)
  assert.equal(original[1].pricingMode, 'ITEM_PRICE')
  assert.equal(original[2].maxSelection, '3')
  assert.equal(value.classAssignments[0], original[0])
  const result = form.buildItemRequest(value, new Map([...groups, [6, coffee]]))
  assert.deepEqual(JSON.parse(JSON.stringify(result.classAssignments)), [
    { classId: 5, minSelection: 0, maxSelection: 1, displayOrder: 1, pricingMode: 'INCLUDED' },
    { classId: 6, minSelection: 0, maxSelection: 1, displayOrder: 2, pricingMode: 'ADDITIONAL_PRICE' },
    { classId: 4, minSelection: 1, maxSelection: 1, displayOrder: 3, pricingMode: 'ITEM_PRICE' },
  ])
  assert.equal(result.prices[0].sellingPrice, 0)
})

test('chooser uses exactly one item source, zeroes all parent prices and preserves unsaved amounts', () => {
  const value = draft()
  value.prices.push({ ...value.prices[0], priceName: 'Member', amount: '8.50', isDefault: false })
  value.productMode = 'CHOOSER'
  value.classAssignments = form.addAssignment(value, sugar)
  assert.throws(() => form.buildItemRequest(value, groups), /chooserRule/)
  value.classAssignments = form.addAssignment(value, topping)
  const body = form.buildItemRequest(value, groups)
  assert.equal(body.classAssignments[1].pricingMode, 'ITEM_PRICE')
  assert.equal(body.classAssignments[1].minSelection, 1)
  assert.ok(body.prices.every(price => price.sellingPrice === 0))
  const [remark, item] = value.classAssignments
  value.classAssignments = [{ ...remark, minSelection: '1', pricingMode: 'ITEM_PRICE' }]
  assert.throws(() => form.buildItemRequest(value, groups), /chooserRule/)
  value.classAssignments = [{ ...item, maxSelection: '2' }]
  assert.throws(() => form.buildItemRequest(value, groups), /chooserRule/)
  value.classAssignments = [item, { ...item, classId: 6 }]
  assert.throws(() => form.buildItemRequest(value), /chooserRule/)
  value.productMode = 'COMBO'
  assert.throws(() => form.buildItemRequest(value), /itemPriceOnlyChooser/)
  value.classAssignments = []
  assert.equal(form.buildItemRequest(value).prices[1].sellingPrice, 8.5)
})

test('editing a class, status-only updates and explicitly clearing a class have different payloads', () => {
  const value = draft()
  value.classAssignments = form.addAssignment(value, topping)
  const original = form.buildItemRequest(value, groups)
  Object.assign(original.classAssignments[0], { id: 88, required: false, catalogId: 1, itemId: 2 })
  const edit = form.itemToDraft(original)
  edit.status = 'INACTIVE'
  const save = () => form.itemUpdateBody(form.buildItemRequest(edit, groups), original)
  assert.equal('classAssignments' in save(), false)
  assert.equal('productMode' in save(), false)
  edit.classAssignments[0].pricingMode = 'INCLUDED'
  assert.equal(save().classAssignments[0].pricingMode, 'INCLUDED')
  assert.equal('required' in save().classAssignments[0], false)
  assert.equal('id' in save().classAssignments[0], false)
  edit.classAssignments = []
  assert.equal(save().classAssignments.length, 0)
})

test('item quantity accepts zero, fractional counts and the decimal upper boundary', () => {
  for (const [input, expected] of [['0', '0.000'], ['25', '25.000'], ['.125', '0.125'], ['0001.5', '1.500'], ['99999999999.999', '99999999999.999']]) {
    assert.equal(form.normalizeItemQuantity(input), expected)
  }
})

test('invalid quantities cannot be rounded or parsed into a valid stock count', () => {
  for (const input of ['', '-1', '1.0001', '1e3', 'Infinity', 'NaN', '1,000', '100000000000', '1abc']) {
    assert.equal(form.normalizeItemQuantity(input), null, input)
    assert.throws(() => form.buildItemRequest({ ...draft(), itemQuantity: input }), error => error.message === 'pos.itemQuantityInvalid')
  }
})

test('item names are required, trimmed, limited to 150 characters and separate from descriptions', () => {
  const body = form.buildItemRequest(draft())
  assert.equal(body.name, 'Vanilla Latte')
  assert.equal(body.description, 'Coffee with milk')
  assert.equal(body.itemQuantity, 0)
  assert.throws(() => form.buildItemRequest({ ...draft(), name: ' ' }), error => error.message === 'pos.enterAnItemCodeNameDescriptionAndUOMCode')
  assert.throws(() => form.buildItemRequest({ ...draft(), name: 'A'.repeat(151) }), error => error.message === 'pos.itemFieldLimit' && error.values.max === 150)
  assert.equal(form.buildItemRequest({ ...draft(), name: 'A'.repeat(150) }).name.length, 150)
})

test('long descriptions accept 255 characters and reject 256 without truncation', () => {
  for (const text of ['A'.repeat(255), '茶'.repeat(255)]) {
    assert.equal(form.buildItemRequest({ ...draft(), longDescription: text }).longDescription, text)
    assert.throws(() => form.buildItemRequest({ ...draft(), longDescription: text + 'x' }),
      error => error.message === 'pos.itemFieldLimit' && error.values.max === 255)
  }
  assert.equal(form.buildItemRequest({ ...draft(), longDescription: '' }).longDescription, null)
})

test('edits and status changes preserve the original stock count for conflict detection', () => {
  const item = { ...form.buildItemRequest(draft()), id: 7, companyId: 1, itemQuantity: 25.125, prices: [{ id: 8, priceName: 'Regular', sellingPrice: 10, isDefault: true }] }
  const edit = form.itemToDraft(item)
  edit.itemQuantity = '26'
  edit.status = 'INACTIVE'
  const body = form.buildItemRequest(edit)
  assert.equal(body.itemQuantity, 26)
  assert.equal(body.expectedItemQuantity, 25.125)
  assert.equal(body.name, 'Vanilla Latte')
  assert.equal(body.prices[0].id, 8)
  assert.equal(body.status, 'INACTIVE')
})

test('open name changes require open pricing and are not allowed on a chooser', () => {
  const value = draft()
  value.openItem = true
  value.allowNameOverride = true
  value.prices[0].amount = '0.00'
  const body = form.buildItemRequest(value)
  assert.equal(body.allowNameOverride, true)
  assert.equal(body.prices[0].sellingPrice, 0)
  value.openItem = false
  assert.equal(form.buildItemRequest(value).allowNameOverride, false)
  value.openItem = true
  value.productMode = 'CHOOSER'
  assert.throws(() => form.buildItemRequest(value), /chooserOpenConflict/)
})

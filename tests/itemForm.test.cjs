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

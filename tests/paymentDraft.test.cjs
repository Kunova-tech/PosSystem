const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const source = fs.readFileSync('src/modules/customer-revenue/pos/services/paymentDraft.ts', 'utf8')
const draft = {}
vm.runInNewContext(ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports: draft })
const { keyAmount, quickCash, autoFill, paymentPreview } = draft
const cash = { methodType: 'CASH' }
const card = { methodType: 'CARD' }

test('calculator input starts in ringgit, overwrites presets and stops at two decimals', () => {
  assert.equal(keyAmount('18.00', '5', true), '5')
  assert.equal(keyAmount('5', '.', false), '5.')
  assert.equal(keyAmount('5.', '.', false), '5.')
  assert.equal(keyAmount('5.20', '1', false), '5.20')
  assert.equal(keyAmount('5.20', 'Backspace', false), '5.2')
  assert.equal(keyAmount('5.20', 'Delete', false), '')
  assert.equal(keyAmount('', '.', false), '0.')
  assert.equal(paymentPreview(1000, '5', cash, 0).cents, 500)
  assert.equal(paymentPreview(1000, '0.29', cash, 0).cents, 29)
})

test('cash shortcuts use the outstanding amount and only cash returns change', () => {
  assert.deepEqual([...quickCash(1800)], [2000, 5000, 10000])
  assert.deepEqual([...quickCash(300)], [500, 1000, 2000])
  assert.deepEqual([...quickCash(10000)], [10500, 11000, 15000])
  assert.equal(paymentPreview(1800, '20', cash, 0).change, 200)
  assert.equal(autoFill(cash), false)
  for (const methodType of ['CARD', 'QR', 'OTHER']) {
    const method = { methodType }
    assert.equal(autoFill(method), methodType !== 'OTHER')
    assert.equal(paymentPreview(1800, '18.01', method, 0).valid, false)
    assert.equal(paymentPreview(1800, '18', method, 0).valid, true)
  }
})

test('mixed payment reduces balance in cents and reserves the last tender', () => {
  const first = paymentPreview(1800, '10.10', cash, 0)
  assert.equal(first.partial, true)
  assert.equal(first.left, 790)
  assert.equal(paymentPreview(first.left, '7.90', card, 1).left, 0)
  assert.equal(paymentPreview(790, '0', card, 1).valid, false)
  assert.equal(paymentPreview(0, '1', cash, 0).valid, false)
  assert.equal(paymentPreview(790, '1', card, 49).valid, false)
  assert.equal(paymentPreview(790, '7.9', card, 49).valid, true)
  assert.equal(paymentPreview(790, '7.9', card, 50).valid, false)
})

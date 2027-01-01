const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const source = ts.transpileModule(fs.readFileSync('src/modules/customer-revenue/pos/components/PaymentSuccessDialog.tsx', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  fileName: 'PaymentSuccessDialog.tsx',
}).outputText
const history = {}
const paymentTime = {}
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/modules/customer-revenue/pos/services/paymentTime.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports: paymentTime })
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/modules/customer-revenue/pos/services/orderHistory.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports: history })
const receipt = {
  receiptNumber: 'R001', tableName: 'Table 01', sessionId: 'A', paidAt: '2026-12-29T16:00:00Z',
  merchantName: 'Test Cafe', cashierName: 'Demo', totalAmount: 38, changeAmount: 12,
  units: [{ id: '1', name: 'Fish', price: 38, options: [], orderId: 'a', orderNumber: '001' }],
  tenders: [{ methodName: 'Cash', methodType: 'CASH', appliedAmount: 38, receivedAmount: 50 }],
}
const empty = { units: [], sessionId: null, totalAmount: 0 }
function render(balance, changes = {}, slip = false) {
  const exports = {}
  const deps = {
    'react/jsx-runtime': require('react/jsx-runtime'),
    react: { ...React, useState: () => [slip, () => {}] },
    'react-i18next': { useTranslation: () => ({ t: key => key, i18n: { language: 'en-GB' } }) },
    '../services/orderHistory': history,
    '../services/paymentTime': paymentTime,
    '../services/paymentDraft': { money: cents => 'RM ' + (cents / 100).toFixed(2) },
  }
  vm.runInNewContext(source, { exports, require: path => deps[path] })
  return renderToStaticMarkup(React.createElement(exports.PaymentResult, {
    balance, receipt: { ...receipt, ...changes }, onContinue() {}, onTables() {}, onRetry() {},
  }))
}
test('payment result and receipt agree at midnight across configured and legacy zones', () => {
  for (const slip of [false, true]) {
    assert.match(render(empty, { timeZone: 'UTC' }, slip), /29\/12\/2026, 16:00/)
    assert.match(render(empty, { timeZone: 'Asia/Kuala_Lumpur' }, slip), /30\/12\/2026, 00:00/)
    assert.match(render(empty, {}, slip), /30\/12\/2026, 00:00/)
    assert.match(render(empty, { timeZone: 'Unknown/Zone' }, slip), /30\/12\/2026, 00:00/)
  }
})
test('cash change is prominent, a settled table has no continue action', () => {
  const html = render(empty)
  assert.match(html, /pos.giveChange.*RM<\/span> 12.00/)
  assert.match(html, /RM 38.00/)
  assert.match(html, /RM 50.00/)
  assert.match(html, /pos.tablePaid/)
  assert.doesNotMatch(html, /pos.continueCheckout/)
})
test('continue only for the same visit, including unpaid free portions', () => {
  const partial = { sessionId: 'A', units: [{}], totalAmount: 0 }
  assert.match(render(partial, { changeAmount: 0 }), /pos.paidExact.*pos.continueCheckout/)
  assert.match(render({ ...partial, totalAmount: 5 }), /RM 5.00/)
  const next = render({ ...partial, sessionId: 'B' })
  assert.match(next, /pos.visitChanged/)
  assert.doesNotMatch(next, /pos.continueCheckout/)
})
test('failed balance refresh leaves success and receipt intact', () => {
  const html = render('error')
  assert.match(html, /pos.paymentSaved.*pos.balanceUnknown.*pos.retry.*pos.viewReceipt/)
  assert.doesNotMatch(html, /pos.tablePaid|pos.payConfirm/)
})
test('complimentary, card and receipt views use payment snapshots', () => {
  assert.match(render(empty, { totalAmount: 0, changeAmount: 0, tenders: [], zeroAmountReason: 'Gift' }), /pos.freeComplete.*Gift/)
  assert.match(render(empty, { changeAmount: 0, tenders: [{ methodName: 'Visa', methodType: 'CARD', receivedAmount: 38 }] }), /pos.paidTotal.*Visa/)
  assert.match(render(empty, {}, true), /pos.backToResult.*Test Cafe.*SALES RECEIPT.*R001.*30\/12\/2026.*Fish.*RM 12.00/)
})
test('paper receipt groups identical units and separates applied cash from received and change', () => {
  const unit = { ...receipt.units[0], price: 19 }
  const html = render(empty, { units: [unit, { ...unit, id: '2' }] }, true)
  assert.match(html, /<td>2<\/td><td>Fish<span> @19\.00<\/span><\/td><td>38\.00/)
  assert.doesNotMatch(html, /pos.slipOrder|>001</)
  assert.match(html, /R001.*pos.slipQty.*pos.item.*RM.*pos.slipSubtotal.*pos.slipTotal.*RM 38\.00/)
  assert.match(html, /pos.slipPaid.*Cash.*RM 38\.00.*pos.payCash.*RM 50\.00.*pos.payChange.*RM 12\.00/)
  assert.doesNotMatch(html, /pos.continueCheckout/)
})
test('receipt combines matching portions across orders without exposing order numbers', () => {
  const unit = { ...receipt.units[0], price: 19, orderNumber: 'ORDER-A' }
  const html = render(empty, { units: [unit, { ...unit, id: '2', orderId: 'b', orderNumber: 'ORDER-B' }] }, true)
  assert.doesNotMatch(html, /pos.slipOrder|ORDER-A|ORDER-B/)
  assert.match(html, /<td>2<\/td><td>Fish<span> @19\.00<\/span><\/td><td>38\.00/)
})
test('split receipt keeps modifiers and remarks with their items', () => {
  const unit = { ...receipt.units[0], price: 19 }
  const html = render(empty, {
    units: [unit, { ...unit, orderId: 'b', orderNumber: '002', id: '2', remark: 'Less salt',
      options: [{ classId: 1, optionId: 2, className: 'Spice', name: 'Mild' }] }],
    tenders: [{ methodName: 'Card', methodType: 'CARD', appliedAmount: 20, receivedAmount: 20 },
      { methodName: 'QR', methodType: 'QR', appliedAmount: 18, receivedAmount: 18 }],
    changeAmount: 0,
  }, true)
  assert.doesNotMatch(html, /pos.slipOrder|002/)
  assert.match(html, /Fish.*Fish.*Spice: Mild.*Less salt.*Card.*RM 20\.00.*QR.*RM 18\.00/)
  assert.doesNotMatch(html, /@19|pos.payCash|pos.payChange|slip-outlet|E-INVOICE/)
})
test('free receipt preserves reason without cash or change', () => {
  const html = render(empty, { units: [{ ...receipt.units[0], price: 0 }], totalAmount: 0,
    changeAmount: 0, tenders: [], zeroAmountReason: 'Birthday' }, true)
  assert.match(html, /pos.slipTotal.*RM 0\.00.*pos.freeComplete.*Birthday/)
  assert.doesNotMatch(html, /pos.payCash|pos.payChange/)
})

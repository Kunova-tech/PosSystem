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
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/modules/customer-revenue/pos/services/orderHistory.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports: history })
const receipt = {
  receiptNumber: 'R001', tableName: 'Table 01', sessionId: 'A', paidAt: '2026-12-29T16:00:00Z',
  merchantName: 'Test Cafe', cashierName: 'Demo', totalAmount: 38, changeAmount: 12,
  units: [{ id: '1', name: 'Fish', price: 38, options: [], orderNumber: '001' }],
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
    '../services/paymentDraft': { money: cents => 'RM ' + (cents / 100).toFixed(2) },
  }
  vm.runInNewContext(source, { exports, require: path => deps[path] })
  return renderToStaticMarkup(React.createElement(exports.PaymentResult, {
    balance, receipt: { ...receipt, ...changes }, onContinue() {}, onTables() {}, onRetry() {},
  }))
}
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
  assert.match(html, /<td>2<\/td><td>19\.00<\/td><td><b>38\.00/)
  assert.match(html, /pos.slipPaid.*Cash.*RM 38\.00.*pos.payCash.*RM 50\.00.*pos.payChange.*RM 12\.00/)
  assert.doesNotMatch(html, /pos.continueCheckout/)
})

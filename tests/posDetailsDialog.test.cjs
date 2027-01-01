const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const { jsx } = require('react/jsx-runtime')
const { renderToStaticMarkup } = require('react-dom/server')

function render(props) {
  const exports = {}, buttons = []
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname,
    '../src/modules/customer-revenue/pos/components/PosDetailsDialog.tsx'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, {
    exports,
    require: name => {
      if (name === 'react' || name === 'react/jsx-runtime') return require(name)
      if (name === 'react-i18next') return { useTranslation: () => ({ t: key => key }) }
      if (name === '@/components/icons/Icons') return { IconEye: () => null, IconX: () => null }
      if (name === '@/components/ui/Button') return { Button: ({ variant, size, ...props }) => {
        buttons.push(props)
        return jsx('button', props)
      } }
      return {}
    },
  })
  return { html: renderToStaticMarkup(jsx(exports.PosDetailsDialog, props)), buttons }
}

test('details are readable text rather than editable or submittable controls', () => {
  const { html, buttons } = render({ title: 'Item details', onClose() {}, fields: [
    { label: 'Quantity', value: 0 }, { label: 'Description', value: '<script>unsafe()</script>' },
    { label: 'Barcode', value: null },
  ] })
  assert.match(html, /role="dialog"/)
  assert.match(html, /aria-modal="true"/)
  assert.match(html, /<dd>0<\/dd>/)
  assert.match(html, /&lt;script&gt;unsafe\(\)&lt;\/script&gt;/)
  assert.match(html, /<dd>—<\/dd>/)
  assert.doesNotMatch(html, /<(form|input|select|textarea|script)\b/)
  assert.equal(buttons.length, 2, 'only the header and footer close actions are present')
})

test('view actions only close the dialog and optional price content is retained', () => {
  let closed = 0
  const { html, buttons } = render({ title: 'Item details', fields: [], onClose: () => closed++,
    children: jsx('table', { children: jsx('tbody', { children: jsx('tr', {
      children: jsx('td', { children: 'Regular 10.00' }),
    }) }) }),
  })
  assert.match(html, /Regular 10\.00/)
  for (const button of buttons) button.onClick()
  assert.equal(closed, 2)
})

test('the busy deletion dialog keeps its confirmation copy accessible and blocks closing', () => {
  let closed = 0
  const { html, buttons } = render({
    title: 'Delete item?', role: 'alertdialog', fields: [], busy: true,
    onClose: () => closed++, children: jsx('p', { children: 'Remove Latte from the catalog?' }),
    footer: jsx('button', { disabled: true, children: 'Deleting…' }),
  })
  assert.match(html, /role="alertdialog"/)
  assert.match(html, /aria-busy="true"/)
  const descriptionId = html.match(/aria-describedby="([^"]+)"/)[1]
  assert.ok(html.includes(`id="${descriptionId}" class="pos-details__body"`))
  assert.match(html, /Remove Latte from the catalog\?/)
  assert.equal(buttons[0].disabled, true)
  buttons[0].onClick()
  assert.equal(closed, 0)
})

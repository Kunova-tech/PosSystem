const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const React = require('react')

function load(file, dependencies = {}) {
  const exports = {}
  const source = fs.readFileSync('src/modules/customer-revenue/pos/' + file, 'utf8')
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, { exports, require: name => dependencies[name] || {}, AbortController })
  return exports
}

// Run the dialog's field handlers and submit against the actual price and modifier helpers.
async function dialog(patch, props = {}) {
  const calls = [], state = [], effects = []
  let cursor = 0
  const item = { id: 1, name: 'Open Item', openItem: true, productMode: 'ITEM',
    prices: [{ isDefault: true, sellingPrice: 0 }], classAssignments: [], ...patch }
  const { ItemCustomizationDialog } = load('components/ItemCustomizationDialog.tsx', {
    react: {
      useRef: current => ({ current }),
      useEffect: callback => effects.push(callback),
      useState(initial) {
        const key = cursor++
        if (!(key in state)) state[key] = initial
        return [state[key], value => { state[key] = value }]
      },
    },
    'react/jsx-runtime': require('react/jsx-runtime'),
    'react-i18next': { useTranslation: () => ({ t: key => key }) },
    '@/components/ui/TextField': { TextField: 'input' },
    '../services/itemForm': load('services/itemForm.ts'),
    '../services/itemCustomization': load('services/itemCustomization.ts'),
    '../services/itemClassService': { fetchItemClass: async () => ({ id: 2, name: 'Sauce', status: 'ACTIVE',
      options: [{ id: 3, status: 'ACTIVE', itemId: null, remarkText: 'Curry', additionalPrice: 5 }] }) },
  })
  function render() {
    cursor = 0
    const nodes = []
    function visit(node) {
      if (!React.isValidElement(node)) return
      nodes.push(node)
      React.Children.forEach(node.props.children, visit)
    }
    visit(ItemCustomizationDialog({ item, items: [], onAdd: result => calls.push(result), ...props }))
    return nodes
  }
  render()
  // Skip the native showModal effect. Resolve the class loader before editing.
  effects[1]()
  await new Promise(setImmediate)
  const fields = () => render().filter(node => node.type === 'input' && node.props.maxLength)
  return { calls, fields,
    change: (index, value) => fields()[index].props.onChange({ target: { value } }),
    submit: () => render().find(node => node.type === 'footer').props.children.at(-1).props.onClick(),
  }
}

test('price only hides the name and requires a positive base even with a surcharge', async () => {
  const d = await dialog({ name: 'Fish', classAssignments: [
    { classId: 2, minSelection: 1, maxSelection: 1, pricingMode: 'ADDITIONAL_PRICE' },
  ] }, { initialSelection: { 2: [3] } })
  assert.equal(d.fields().length, 1)
  for (const value of ['0.00', '', '-1', '0.001', '1e3']) {
    d.change(0, value)
    d.submit()
  }
  assert.equal(d.calls.length, 0)
  d.change(0, '38')
  d.submit()
  assert.equal(d.calls[0].name, 'Fish')
  assert.equal(d.calls[0].basePrice, 3800)
  assert.equal(d.calls[0].price, 4300)
})

test('cashier can keep the menu name, rename it or reopen a custom line', async () => {
  const d = await dialog({ allowNameOverride: true })
  assert.equal(d.fields()[0].props.value, 'Open Item')
  d.change(1, '12.50')
  d.submit()
  assert.equal(d.calls[0].name, 'Open Item')
  d.change(0, '   ')
  d.submit()
  assert.equal(d.calls.length, 1)
  d.change(0, ' Special ')
  d.submit()
  assert.equal(d.calls[1].name, 'Special')
  const edit = await dialog({ allowNameOverride: true }, {
    editing: true, initialName: d.calls[1].name, initialBasePrice: d.calls[1].basePrice,
  })
  assert.deepEqual(edit.fields().map(field => field.props.value), ['Special', '12.50'])
  const regular = await dialog({ openItem: false })
  assert.equal(regular.fields().length, 0)
})

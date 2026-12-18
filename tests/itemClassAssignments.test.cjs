const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const { jsx } = require('react/jsx-runtime')
const { renderToStaticMarkup } = require('react-dom/server')

const reorder = {}
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname,
  '../src/modules/customer-revenue/pos/hooks/useRowReorder.tsx'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText, {
  exports: reorder,
  require: name => {
    if (name === 'react' || name === 'react/jsx-runtime') return require(name)
    if (name === 'react-i18next') return { useTranslation: () => ({ t: key => key }) }
    return {}
  },
})

function render(component, props) {
  const exports = {}, selects = {}, inputs = {}
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname,
    '../src/modules/customer-revenue/pos/components/ItemClassAssignments.tsx'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, {
    exports,
    require: name => {
      if (name === '../hooks/useRowReorder') return reorder
      if (name === 'react/jsx-runtime') return require(name)
      if (name === 'react-i18next') return { useTranslation: () => ({ t: key => key }) }
      if (name === '@/components/ui/SelectField') return { SelectField: props => {
        selects[props.id] = props
        return jsx('button', { children: props.value })
      } }
      if (name === '@/components/ui/TextField') return { TextField: props => {
        inputs[props['aria-label']] = props
        return jsx('input', props)
      } }
      if (name === '@/components/ui/IconButton') return { IconButton: () => jsx('button', {}) }
      return {}
    },
  })
  const html = renderToStaticMarkup(jsx(exports[component], props))
  return { html, selects, inputs }
}

const classes = new Map([
  [2, { id: 2, code: 'CF', name: 'Coffee', classType: 'ITEM', status: 'ACTIVE' }],
  [3, { id: 3, code: 'SL', name: 'Sugar', classType: 'REMARK', status: 'ACTIVE' }],
  [4, { id: 4, code: 'TP', name: 'Topping', classType: 'ITEM', status: 'INACTIVE' }],
  [5, { id: 5, code: 'ML', name: 'Milk', classType: 'ITEM', status: 'ACTIVE' }],
])
const draft = { productMode: 'CHOOSER', classAssignments: [
  { classId: 2, pricingMode: 'ITEM_PRICE', minSelection: '1', maxSelection: '1' },
  { classId: 3, pricingMode: 'INCLUDED', minSelection: '0', maxSelection: '1' },
] }

test('chooser locks source counts and filters out already assigned and inactive classes', () => {
  const { html, selects, inputs } = render('ItemClassAssignments', { classes, draft, disabled: false })
  assert.equal(inputs['Coffee · pos.minSelection'].disabled, true)
  assert.equal(inputs['Coffee · pos.maxSelection'].disabled, true)
  assert.equal(inputs['Coffee · pos.classOrder'], undefined)
  assert.equal(html.match(/draggable="true"/g).length, 2)
  assert.equal(inputs['Sugar · pos.minSelection'].disabled, false)
  assert.equal(selects['pricing-3'].options.find(row => row.value === 'ITEM_PRICE').disabled, true)
  assert.equal(selects['add-item-class'].options.map(row => row.value).join(','), ',5')
  assert.match(html, /pos.assignmentRequired/)
  assert.match(html, /pos.assignmentOptional/)
})

test('item detail shows assignment names and pricing without edit controls', () => {
  const { html } = render('AssignmentDetails', { classes, item: draft })
  assert.match(html, /Coffee/)
  assert.match(html, /Sugar/)
  assert.match(html, /pos.itemPriceMode/)
  assert.match(html, /pos.includedMode/)
  assert.doesNotMatch(html, /<(form|input|button|select|textarea)\b/)
})

function dragFixture(disabled = false) {
  const changes = []
  const rows = [{ id: 1 }, { id: 2 }, { id: 3 }]
  let handlers
  function List() {
    handlers = reorder.useRowReorder(rows, disabled, next => changes.push(next))
    return null
  }
  renderToStaticMarkup(jsx(List, {}))
  return {
    changes, rows,
    handle: index => handlers.handle(index, 'Row').props.children.props,
    drop: (index, clientY) => handlers.rowProps(index).onDrop({
      preventDefault() {}, clientY, currentTarget: { getBoundingClientRect: () => ({ top: 100, height: 40 }) },
    }),
  }
}

test('dropping above or below a row uses the correct gap in both directions', () => {
  for (const [from, target, y, result] of [[2, 0, 101, '312'], [2, 0, 139, '132'], [0, 2, 101, '213'], [0, 2, 139, '231']]) {
    const { changes, rows, handle, drop } = dragFixture()
    handle(from).onDragStart({ dataTransfer: { setData() {} } })
    drop(target, y)
    assert.equal(changes.length, 1)
    assert.equal(changes[0].map(row => row.id).join(''), result)
    assert.equal(rows.map(row => row.id).join(''), '123')
    assert.ok(changes[0].every(row => rows.includes(row)))
  }
})

test('cancelled, external and no-op drops do not modify a form, arrow keys move one row', () => {
  const { changes, handle, drop } = dragFixture()
  drop(1, 101)
  handle(0).onDragStart({ dataTransfer: { setData() {} } })
  handle(0).onDragEnd()
  drop(2, 139)
  handle(0).onDragStart({ dataTransfer: { setData() {} } })
  drop(1, 101)
  handle(0).onKeyDown({ key: 'ArrowUp', preventDefault() {} })
  assert.equal(changes.length, 0)
  handle(1).onKeyDown({ key: 'ArrowDown', preventDefault() {} })
  assert.equal(changes[0].map(row => row.id).join(''), '132')
  assert.equal(dragFixture(true).handle(1).draggable, false)
})

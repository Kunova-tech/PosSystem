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
  const exports = {}, selects = {}, inputs = {}, buttons = {}
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname,
    '../src/modules/customer-revenue/pos/components/ItemClassAssignments.tsx'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, {
    exports,
    require: name => {
      if (name === '../hooks/useRowReorder') return reorder
      if (name === 'react') return require(name)
      if (name === 'react/jsx-runtime') {
        const runtime = require(name)
        const capture = factory => (type, props, key) => {
          if (type === 'button') buttons[props['aria-label'] || props.children] = props
          return factory(type, props, key)
        }
        return { ...runtime, jsx: capture(runtime.jsx), jsxs: capture(runtime.jsxs) }
      }
      if (name === '@/components/icons/Icons') return { IconChevronDown: () => null, IconEye: () => null, IconFolder: () => null }
      if (name === '@/components/ui/Button') return { Button: ({ children }) => jsx('button', { children }) }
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
  return { html, selects, inputs, buttons }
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
  const { html, selects, inputs, buttons } = render('ItemClassAssignments', { classes, draft, disabled: false })
  assert.equal(inputs['Coffee · pos.minSelection'], undefined)
  assert.equal(inputs['Coffee · pos.maxSelection'], undefined)
  assert.equal(buttons['pos.chooserMain']['aria-pressed'], true)
  assert.equal(buttons['pos.chooserExtra'].disabled, true)
  assert.equal(html.match(/aria-label="pos.chooserRole"/g).length, 1)
  assert.match(html, /pos.itemPriceMode/)
  assert.equal(inputs['Coffee · pos.classOrder'], undefined)
  assert.equal(html.match(/draggable="true"/g).length, 2)
  assert.equal(inputs['Sugar · pos.minSelection'].disabled, false)
  assert.equal(selects['pricing-3'], undefined)
  assert.equal(buttons['pos.chooserIncluded']['aria-pressed'], true)
  assert.equal(selects['add-item-class'].options.map(row => row.value).join(','), ',5')
  assert.match(html, /pos.assignmentRequired/)
  assert.match(html, /pos.assignmentOptional/)
})

test('requesting a different main group does not patch the draft before confirmation', () => {
  const next = { ...draft, classAssignments: [...draft.classAssignments, { ...draft.classAssignments[1], classId: 5 }] }
  const { buttons, html } = render('ItemClassAssignments', {
    classes, draft: next, disabled: false, onChange: () => assert.fail('unexpected update'),
  })
  assert.equal(html.match(/aria-label="pos.chooserRole"/g).length, 2)
  assert.equal(buttons['pos.chooserMain']['aria-pressed'], false)
  buttons['pos.chooserMain'].onClick()
  for (const productMode of ['ITEM', 'COMBO']) {
    const { html } = render('ItemClassAssignments', { classes, draft: { ...next, productMode }, disabled: false })
    assert.doesNotMatch(html, /pos.chooserRole/)
    assert.match(html, /pos.itemPriceOnlyChooser/)
    assert.match(html, /pos.extraPriceMode/)
  }
})

test('single selection hides both limits and keeps the required switch independent', () => {
  const item = { productMode: 'ITEM', classAssignments: [{ ...draft.classAssignments[1] }] }
  const props = { classes, draft: item, disabled: false, onChange: patch => Object.assign(item, patch) }
  const renderRow = () => render('ItemClassAssignments', props)
  const hiddenCounts = () => (renderRow().html.match(/pos-assignments__quantity" hidden/g) || []).length
  assert.equal(hiddenCounts(), 2)
  renderRow().buttons['Sugar · pos.assignmentRequired'].onClick()
  assert.equal(hiddenCounts(), 2)
  renderRow().buttons['pos.multipleSelection'].onClick()
  assert.equal(hiddenCounts(), 0)
  assert.equal(item.classAssignments[0].maxSelection, '2')
  renderRow().buttons['Sugar · pos.assignmentRequired'].onClick()
  assert.equal(hiddenCounts(), 1)
  assert.match(renderRow().html, /pos-assignments__quantity" hidden="">.*?pos.minSelection/)
  assert.equal(item.classAssignments[0].minSelection, '0')
  renderRow().buttons['Sugar · pos.maxSelection +'].onClick()
  renderRow().buttons['Sugar · pos.assignmentRequired'].onClick()
  assert.equal(hiddenCounts(), 0)
  assert.equal(item.classAssignments[0].minSelection, '1')
  assert.equal(item.classAssignments[0].maxSelection, '3')
  renderRow().buttons['pos.singleSelection'].onClick()
  assert.equal(hiddenCounts(), 2)
  assert.equal(item.classAssignments[0].minSelection, '1')
  assert.equal(item.classAssignments[0].maxSelection, '1')
})

test('required minimum stops at one and only the switch can make it optional', () => {
  const item = { productMode: 'ITEM', classAssignments: [
    { ...draft.classAssignments[1], minSelection: '2', maxSelection: '12' },
  ] }
  const row = () => render('ItemClassAssignments', {
    classes, draft: item, disabled: false, onChange: patch => Object.assign(item, patch),
  })
  const minus = 'Sugar · pos.minSelection −'
  assert.equal(row().buttons[minus].disabled, false)
  row().buttons[minus].onClick()
  assert.equal(row().buttons[minus].disabled, true)
  const type = value => row().inputs['Sugar · pos.minSelection'].onChange({ target: { value } })
  for (const value of ['0', '00', '-1']) {
    type(value)
    assert.equal(item.classAssignments[0].minSelection, '1')
  }
  type('10')
  assert.equal(item.classAssignments[0].minSelection, '10')
  row().buttons['Sugar · pos.assignmentRequired'].onClick()
  assert.equal(item.classAssignments[0].minSelection, '0')
  assert.equal(item.classAssignments[0].maxSelection, '12')
})

test('multiple selection keeps max at least two and at least min until Single is selected', () => {
  for (const min of [0, 1, 4]) {
    const lower = Math.max(2, min)
    const item = { productMode: 'ITEM', classAssignments: [
      { ...draft.classAssignments[1], minSelection: String(min), maxSelection: String(lower + 1) },
    ] }
    const row = () => render('ItemClassAssignments', {
      classes, draft: item, disabled: false, onChange: patch => Object.assign(item, patch),
    })
    const minus = 'Sugar · pos.maxSelection −'
    assert.equal(row().buttons[minus].disabled, false)
    row().buttons[minus].onClick()
    assert.equal(row().buttons[minus].disabled, true)
    const input = row().inputs['Sugar · pos.maxSelection']
    for (const value of ['', '0', '-1', '1', String(lower - 1)]) {
      input.onChange({ target: { value } })
      assert.equal(item.classAssignments[0].maxSelection, String(lower))
    }
    input.onChange({ target: { value: '12' } })
    assert.equal(item.classAssignments[0].maxSelection, '12')
    row().buttons['pos.singleSelection'].onClick()
    assert.equal(item.classAssignments[0].maxSelection, '1')
    assert.equal(item.classAssignments[0].minSelection, min ? '1' : '0')
  }
})

test('assignment shortcuts update only the selected draft row without submitting the form', () => {
  const first = { classId: 5, minSelection: '0', maxSelection: '3', pricingMode: 'ADDITIONAL_PRICE' }
  const item = { productMode: 'ITEM', classAssignments: [first, draft.classAssignments[1]] }
  const props = { classes, draft: item, disabled: false, onChange: patch => Object.assign(item, patch) }
  const { buttons } = render('ItemClassAssignments', props)
  assert.equal(buttons['Milk · pos.assignmentRequired'].type, 'button')
  buttons['Milk · pos.assignmentRequired'].onClick()
  assert.equal(item.classAssignments[0].minSelection, '1')
  assert.equal(first.minSelection, '0')
  render('ItemClassAssignments', props).buttons['Milk · pos.maxSelection +'].onClick()
  assert.equal(item.classAssignments[0].maxSelection, '4')
  assert.equal(item.classAssignments[1], draft.classAssignments[1])
  assert.equal(render('ItemClassAssignments', { ...props, disabled: true }).buttons['pos.includedMode'].disabled, true)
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

test('touch cancellation clears the drag before a subsequent drop', () => {
  const { changes, handle, drop } = dragFixture()
  const grip = handle(1)
  grip.onPointerDown({ pointerType: 'touch', isPrimary: true, pointerId: 1,
    currentTarget: { setPointerCapture() {} } })
  grip.onPointerCancel({ pointerType: 'touch' })
  drop(2, 139)
  assert.equal(changes.length, 0)
  grip.onDragStart({ dataTransfer: { setData() {} } })
  drop(2, 139)
  assert.equal(changes[0].map(row => row.id).join(''), '132')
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

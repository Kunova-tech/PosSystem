const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const React = require('react')
const { act } = React
const { createRoot } = require('react-dom/client')
const { MemoryRouter } = require('react-router-dom')

function load(file, dependencies = {}) {
  const exports = {}
  const source = fs.readFileSync('src/modules/customer-revenue/pos/' + file, 'utf8')
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, { exports, require: name => dependencies[name] || {}, AbortController, URLSearchParams, setTimeout, clearTimeout, crypto: require('node:crypto') })
  return exports
}

test('failed submission preserves the frozen draft, blocks table switching and retries the same request', async t => {
  global.window = { HTMLIFrameElement: class {} }
  global.IS_REACT_ACT_ENVIRONMENT = true
  const root = createRoot({ nodeType: 1, tagName: 'DIV', addEventListener() {},
    ownerDocument: { nodeType: 9, addEventListener() {} } })
  t.after(async () => {
    await act(async () => root.unmount())
    delete global.window
    delete global.IS_REACT_ACT_ENVIRONMENT
  })
  const requests = []
  const catalog = { catalogId: 1 }
  const item = { id: 7, name: 'Fish', status: 'ACTIVE', categoryId: null, openItem: true,
    prices: [{ isDefault: true, sellingPrice: 0 }], classAssignments: [] }
  // Capture the page's controls without mounting native dialogs or sending real orders.
  const controls = new Map()
  function jsx(type, props) {
    if (typeof type === 'function') return React.createElement(type, props)
    if (type?.$$typeof === Symbol.for('react.memo')) {
      if (props.dish) controls.set('pos.addDish', { disabled: props.disabled, onClick: () => props.onAdd(props.dish) })
      return null
    }
    if (props.onAdd) controls.set('dialog', props)
    if (props.id === 'waiter-table-select') controls.set('table', props)
    if (type === 'button') controls.set(props['aria-label'] || React.Children.toArray(props.children)[0], props)
    if (type === 'button' && props['data-state']) controls.set('table-' + props['data-state'], props)
    if (type === 'li') controls.set('line', props)
    if (type === 'textarea' && props.maxLength === 500) controls.set('remark', props)
    return null
  }
  const { PosFeDemoPage } = load('fe-demo/PosFeDemoPage.tsx', {
    react: React, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-router-dom': require('react-router-dom'),
    'react-i18next': { useTranslation: () => ({ t: key => key }) },
    '@/stores/companyStore': { useCompanyStore: () => 'Test' },
    '@/services/httpClient': { ApiError: class extends Error {} },
    '../hooks/useTableLiveUpdates': { useTableLiveUpdates: () => {} },
    '../hooks/usePosCatalog': { usePosCatalog: () => ({ catalog }) },
    '../hooks/useLiveOrders': load('hooks/useLiveOrders.ts', {
      react: React,
      '../services/orderService': { fetchOrders: async () => [] },
      '../services/orderLive': { subscribeOrderUpdates: () => () => {} },
      '../services/posCatalogService': { posOwnerPath: () => '/api/companies/1' },
    }),
    '../hooks/useTablePositions': { useTablePositions: () => ({ viewport: { current: null }, position: () => ({}) }) },
    '../services/tableSeats': load('services/tableSeats.ts'),
    '../hooks/useTableBackground': { useTableBackground: () => ({}) },
    '../hooks/useTableSize': { useTableSize: () => ({ percent: 100 }) },
    '../services/posCatalogService': { posOwnerKey: () => 'test' },
    '../services/posLayout': { usePosLayout: () => ({ rows: 2, columns: 2 }) },
    '../services/itemService': { fetchItems: async () => [item], isOpenItemPricingConflict: () => false },
    '../services/categoryService': { fetchItemCategories: async () => [] },
    '../services/tableService': { fetchTables: async () => [1, 2].map(id => ({ id, name: 'Table ' + id, seats: 4, status: 'ACTIVE' })) },
    '../services/categoryNavigation': load('services/categoryNavigation.ts'),
    '../services/orderLines': load('services/orderLines.ts'),
    '../services/orderService': {
      ...load('services/orderService.ts'), fetchOrders: async () => [],
      createOrder: async (_, request) => {
        requests.push(request)
        if (requests.length === 1) throw new Error('Network unavailable')
        return { id: 'saved', units: [{ tableId: request.tableId }] }
      },
    },
  })
  await act(async () => root.render(React.createElement(MemoryRouter, { initialEntries: ['/?table=1'] },
    React.createElement(PosFeDemoPage))))
  async function run(key, handler = 'onClick', ...args) {
    const control = controls.get(key)
    assert.ok(control && !control.disabled, key)
    controls.clear()
    await act(async () => control[handler](...args))
  }
  async function add(price) {
    await run('pos.addDish')
    await run('dialog', 'onAdd', { name: 'Fish', price, basePrice: price, labels: [], selection: {} }, 1, 'Steamed')
  }
  await add(3800)
  // Direct switching prompts to move or discard the draft. Returning to the floor keeps it on table 1.
  await run('pos.tables')
  assert.ok(controls.has('table-draft'))
  await run('pos.addDishes')
  await run('table-open')
  assert.equal(controls.get('table').value, '2')
  assert.equal(controls.has('line'), false)
  await add(4500)
  await run('remark', 'onChange', { target: { value: 'No onion' } })
  await run('pos.saveAndSendOrder')
  assert.ok(controls.has('line'))
  assert.equal(requests[0].tableId, 2)
  assert.equal(requests[0].units.length, 1)
  assert.equal(requests[0].units[0].openItemPrice, 45)
  assert.equal(requests[0].units[0].remark, 'No onion')
  await act(async () => controls.get('table').onChange('1'))
  assert.equal(controls.get('table').value, '2')
  await run('pos.retrySaveOrder')
  assert.equal(requests.length, 2)
  assert.equal(requests[1], requests[0])
  assert.equal(requests[1].tableId, 2)
  assert.equal(controls.has('line'), false)
  await run('table', 'onChange', '1')
  assert.equal(controls.get('table').value, '1')
  await run('pos.editOrderLine')
  assert.equal(controls.get('dialog').initialBasePrice, 3800)
  assert.equal(controls.get('dialog').initialRemark, 'Steamed')
  await run('dialog', 'onClose')
})

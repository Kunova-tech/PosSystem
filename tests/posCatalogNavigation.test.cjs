const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const React = require('react')
const { createRoot } = require('react-dom/client')
const router = require('react-router-dom')
const { act } = React

function load(file, dependencies) {
  const exports = {}
  const source = fs.readFileSync('src/' + file, 'utf8')
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, { exports, AbortController, require: name => dependencies[name] || {} })
  return exports
}

async function fixture(t) {
  // The route probes render no DOM nodes. Only the root event targets are needed.
  global.window = { HTMLIFrameElement: class {} }
  global.IS_REACT_ACT_ENVIRONMENT = true
  const root = createRoot({ nodeType: 1, tagName: 'DIV', addEventListener() {},
    ownerDocument: { nodeType: 9, addEventListener() {} } })
  t.after(async () => {
    await act(() => root.unmount())
    delete global.window
    delete global.IS_REACT_ACT_ENVIRONMENT
  })
  const calls = []
  const company = require('zustand').create(() => ({ companyId: '1', selectedGroupId: null, catalogReady: true }))
  const base = 'modules/customer-revenue/pos/'
  const service = load(base + 'services/posCatalogService.ts', {
    '@/services/httpClient': { apiRequest: (url, { signal }) => new Promise((resolve, reject) => {
      calls.push({ url, signal, resolve, reject })
    }) },
  })
  const dependencies = {
    react: React, 'react/jsx-runtime': require('react/jsx-runtime'),
    'react-router-dom': { ...router, BrowserRouter: ({ children }) =>
      React.createElement(router.MemoryRouter, { initialEntries: ['/customer-revenue/pos/categories'] }, children) },
    'react-i18next': { useTranslation: () => ({ t: key => key }) },
    '@/stores/companyStore': { useCompanyStore: company },
    '../services/posCatalogService': service,
  }
  const hooks = load(base + 'hooks/usePosCatalog.ts', dependencies)
  // Exercise lazy imports with the real Suspense boundary, without rendering the loading paragraph.
  dependencies['./lazyPage'] = load('routes/lazyPage.tsx', {
    ...dependencies,
    'react/jsx-runtime': { jsx: (type, props) => type === 'p' ? null : React.createElement(type, props) },
  })
  let navigate, current
  function Probe() {
    navigate = router.useNavigate()
    current = hooks.usePosCatalog()
    return null
  }
  dependencies['@/' + base + 'fe-demo/PosFeDemoPage'] = { PosFeDemoPage: Probe }
  dependencies['@/routes/ProtectedRoute'] = { ProtectedRoute: router.Outlet }
  dependencies['@/layouts/AppShell'] = { AppShell: router.Outlet }
  dependencies['@/navigation/sidebarNav'] = {
    ...load('navigation/sidebarNav.ts', {}),
    posFeDemoLink: { path: '/demo' },
  }
  dependencies['@/' + base + 'hooks/usePosCatalog'] = hooks
  for (const page of ['CategoriesPage', 'ItemsPage', 'ItemClassesPage', 'TablesPage', 'PosLayoutPage']) {
    dependencies['@/' + base + 'pages/' + page] = { [page]: () => React.createElement(Probe) }
  }
  const pages = []
  const { AppRouter } = load('routes/router.tsx', new Proxy(dependencies, {
    get(target, name) {
      if (name.endsWith('Page')) pages.push(name.split('/').pop())
      return target[name]
    },
  }))
  await act(() => root.render(React.createElement(AppRouter)))
  return {
    calls, pages, read: () => current,
    go: async path => act(() => navigate(path.startsWith('/') ? path : '/customer-revenue/' + path)),
    change: async patch => act(() => company.setState(patch)),
  }
}

const companyCatalog = { id: 101, companyId: 1, groupId: null }

test('category startup defers other POS and identity pages and reuses loaded modules', async t => {
  const f = await fixture(t)
  assert.ok(f.pages.includes('CategoriesPage'))
  for (const name of ['ItemsPage', 'ItemClassesPage', 'PosFeDemoPage', 'TablesPage', 'PosLayoutPage',
    'UsersPage', 'UserDetailPage', 'OrganizationPage', 'ActivityPage', 'RolesAndAccessPage']) {
    assert.ok(!f.pages.includes(name), name)
  }
  const initial = f.pages.length
  await f.go('pos/items')
  await f.go('pos/item-classes')
  await f.go('pos/items')
  assert.deepEqual(f.pages.slice(initial), ['ItemsPage', 'ItemClassesPage'])
  assert.equal(f.calls.length, 1)
})

test('POS tabs share pending and resolved catalog requests until leaving the route', async t => {
  const f = await fixture(t)
  await f.go('pos/items')
  assert.equal(f.calls.length, 1)
  assert.equal(f.calls[0].signal.aborted, false)
  await act(() => f.calls[0].resolve(companyCatalog))
  for (const tab of ['pos/item-classes', 'pos/categories', 'management/tables', 'management/pos-layout']) {
    await f.go(tab)
    assert.equal(f.read().catalog.catalogId, 101)
  }
  assert.equal(f.calls.length, 1)
  await f.go('/demo')
  assert.equal(f.calls.length, 2)
  assert.equal(f.read().catalog, null)
  await act(() => f.calls[1].resolve(companyCatalog))
  await f.go('pos/items')
  assert.equal(f.calls.length, 3)
  assert.equal(f.read().catalog, null)
})

test('owner and session changes discard old catalogs and ignore late responses', async t => {
  const f = await fixture(t)
  await act(() => f.calls[0].resolve(companyCatalog))
  await f.change({ companyId: '', selectedGroupId: 'group-1' })
  assert.equal(f.read().catalog, null)
  assert.equal(f.calls[1].url, '/api/groups/1/pos-catalog')
  await f.change({ companyId: '1' })
  assert.equal(f.calls[1].signal.aborted, true)
  await act(() => f.calls[1].resolve({ id: 202, companyId: null, groupId: 1 }))
  assert.equal(f.read().catalog, null)
  await act(() => f.calls[2].resolve(companyCatalog))
  await f.change({ catalogReady: false })
  assert.equal(f.read().catalog, null)
  await f.change({ catalogReady: true })
  assert.equal(f.calls.length, 4)
})

test('failed catalog lookups can retry manually or on the next tab', async t => {
  const f = await fixture(t)
  await act(() => f.calls[0].reject(new Error('offline')))
  assert.equal(f.read().error, true)
  await act(() => f.read().retry())
  await act(() => f.calls[1].reject(new Error('offline')))
  await f.go('pos/items')
  assert.equal(f.calls.length, 3)
  await act(() => f.calls[2].resolve(companyCatalog))
  assert.equal(f.read().catalog.catalogId, 101)
})

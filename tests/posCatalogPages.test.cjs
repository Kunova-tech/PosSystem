const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const { renderToStaticMarkup } = require('react-dom/server')
const { jsx } = require('react/jsx-runtime')

function fixture(pageName) {
  let state = { catalog: null, loading: false, error: false, retry: () => {} }
  const exports = {}
  // The CommonJS VM runs without Vite's build-time environment replacement.
  const source = fs.readFileSync(path.join(__dirname,
    `../src/modules/customer-revenue/pos/pages/${pageName}.tsx`), 'utf8')
    .replaceAll('import.meta.env.VITE_ENABLE_ITEM_CLONING', 'undefined')
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, {
    exports,
    require: name => {
      if (name === 'react' || name === 'react/jsx-runtime') return require(name)
      if (name === 'react-i18next') return { useTranslation: () => ({ t: key => key }) }
      if (name === '@/stores/companyStore') return { useCompanyStore: select => select({ companyId: '1' }) }
      if (name === '../hooks/usePosCatalog') return { usePosCatalog: () => state }
      if (name === '../services/posCatalogService') return { posOwnerKey: owner => `${owner.type}:${owner.id}` }
      if (name === '../components/CentralCatalogGate') return { CentralCatalogGate: () => jsx('div', { role: 'status', children: 'pos.loadingPosCatalog' }) }
      if (name === '@/components/ui/Button') return { Button: props => jsx('button', props) }
      return {}
    },
  })
  return {
    set(next) { state = { ...state, ...next } },
    element: () => exports[pageName](),
  }
}

test('CategoriesPage always edits the central catalog across owner changes', () => {
  const f = fixture('CategoriesPage')
  const central = { type: 'central', id: '1', catalogId: 11 }
  for (const catalog of [null, { type: 'company', id: '1', catalogId: 2 }, { type: 'group', id: '1', catalogId: 8 }]) {
    f.set({ catalog })
    const gate = f.element()
    assert.match(renderToStaticMarkup(gate), /pos.loadingPosCatalog/)
    assert.equal(gate.props.children(central).props.catalog, central)
  }
})

for (const page of ['ItemsPage']) {
  test(`${page}: equal company/group owner IDs remount catalog content with a distinct key`, () => {
    const f = fixture(page)
    const company = { type: 'company', id: '1', catalogId: 101 }
    const group = { type: 'group', id: '1', catalogId: 202 }
    f.set({ catalog: company })
    const before = f.element()
    f.set({ catalog: group })
    const after = f.element()
    assert.notEqual(before.key, after.key, 'forms and rows must not survive owner switches')
    assert.equal(before.props.catalog, company)
    assert.equal(after.props.catalog, group)
    assert.equal(after.type, before.type)
    f.set({ catalog: { ...group, catalogId: 303 } })
    assert.notEqual(f.element().key, after.key, 'a changed catalog mapping also resets page state')
  })

  test(`${page}: loading and lookup errors hide previously resolved catalog content`, () => {
    const f = fixture(page)
    f.set({ catalog: { type: 'company', id: '1', catalogId: 101 } })
    const content = f.element().type
    f.set({ loading: true })
    assert.notEqual(f.element().type, content)
    assert.match(renderToStaticMarkup(f.element()), /role="status"/)
    let retries = 0
    f.set({ loading: false, error: true, retry: () => retries++ })
    const error = f.element()
    assert.notEqual(error.type, content)
    assert.match(renderToStaticMarkup(error), /role="alert"/)
    error.props.children.props.children[1].props.onClick()
    assert.equal(retries, 1)
  })

  test(`${page}: no catalog opens the central library`, () => {
    const f = fixture(page)
    assert.match(renderToStaticMarkup(f.element()), /pos.loadingPosCatalog/)
  })
}

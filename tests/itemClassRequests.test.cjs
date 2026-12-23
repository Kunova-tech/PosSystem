const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

const source = fs.readFileSync('src/modules/customer-revenue/pos/pages/ItemClassesPage.tsx', 'utf8')
const script = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText

function openDirectory(classType) {
  const catalog = { type: 'company', id: '1', catalogId: 101 }
  const calls = []
  const effects = []
  const request = name => (...args) => {
    calls.push({ name, catalog: args[0], signal: args.at(-1) })
    return new Promise(() => {})
  }
  const dependencies = {
    react: {
      useState: value => [value, () => {}], useRef: current => ({ current }),
      useEffect: callback => effects.push(callback),
    },
    'react/jsx-runtime': require('react/jsx-runtime'),
    'react-i18next': { useTranslation: () => ({ t: key => key }) },
    '../hooks/usePosCatalog': { usePosCatalog: () => ({ catalog }) },
    '../services/posCatalogService': { posOwnerKey: () => 'company:1' },
    '@/components/ui/useTablePagination': { useTablePagination: () => ({ rows: [{ id: 4, classType }] }) },
    '../services/itemService': { fetchItems: request('items') },
    '../services/itemClassService': {
      fetchItemClasses: request('list'), fetchItemClass: request('detail'), fetchSelectableItems: request('options'),
    },
  }
  const exports = {}
  vm.runInNewContext(script, { exports, AbortController, require: key => dependencies[key] || {} })
  const page = exports.ItemClassesPage()
  page.type(page.props)
  const cleanup = effects.map(run => run())
  return { catalog, calls, close: () => cleanup.forEach(stop => stop?.()) }
}

test('ITEM starts options while detail is pending and cancels both on exit', () => {
  const { calls, catalog, close } = openDirectory('ITEM')
  assert.deepEqual(calls.map(call => call.name).sort(), ['detail', 'items', 'list', 'options'])
  assert.ok(calls.every(call => call.catalog === catalog && !call.signal.aborted))
  close()
  assert.ok(calls.every(call => call.signal.aborted))
})

test('REMARK skips selectable items', () => {
  const { calls, close } = openDirectory('REMARK')
  assert.deepEqual(calls.map(call => call.name).sort(), ['detail', 'items', 'list'])
  close()
})

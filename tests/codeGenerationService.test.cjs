const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')

function fixture(result = { code: '001' }) {
  const calls = [], service = {}
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/modules/customer-revenue/pos/services/codeGenerationService.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, {
    exports: service,
    require: () => ({ apiRequest: async (...args) => { calls.push(args); return result } }),
  })
  return { service, calls }
}

test('category generation sends POST and keeps leading zeros', async () => {
  const { service, calls } = fixture()
  assert.equal(await service.generateCategoryCode('1'), '001')
  assert.equal(calls[0][0], '/api/companies/1/categories/generate-code')
  assert.equal(calls[0][1].method, 'POST')
  assert.equal(calls[0][1].body, undefined)
})

test('item generation sends the selected category and cancellation signal', async () => {
  const { service, calls } = fixture({ code: 'BEV-001' })
  const controller = new AbortController()
  assert.equal(await service.generateItemCode('1', '2', controller.signal), 'BEV-001')
  assert.equal(calls[0][0], '/api/companies/1/items/generate-code')
  assert.equal(calls[0][1].body.categoryId, 2)
  assert.equal(calls[0][1].signal, controller.signal)
  await service.generateItemCode('1', '')
  assert.equal(calls[1][1].body.categoryId, null)
})

test('invalid company/category ids never issue a generation request', async () => {
  const { service, calls } = fixture()
  for (const companyId of ['', '0', '-1', 'abc', '9007199254740992']) {
    await assert.rejects(() => service.generateCategoryCode(companyId))
  }
  await assert.rejects(() => service.generateItemCode('1', '-1'))
  assert.equal(calls.length, 0)
})

test('malformed generated codes cannot fill the form', async () => {
  for (const result of [null, { code: 1 }, { code: '' }, { code: ' ' }, { code: 'A'.repeat(51) }]) {
    await assert.rejects(() => fixture(result).service.generateCategoryCode('1'), /Invalid generated code/)
  }
})

test('code placeholders reflect the selected prefix without adding duplicate separators', () => {
  const { service } = fixture()
  for (const [prefix, expected] of [[null, '001'], ['', '001'], [' BEV ', 'BEV-001'], ['BEV-', 'BEV-001'], ['FOOD', 'FOOD-001'], ['饮品', '饮品-001']]) {
    assert.equal(service.itemCodeExample(prefix), expected)
  }
})

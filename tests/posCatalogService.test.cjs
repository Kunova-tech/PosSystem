const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')

function fixture(result) {
  const calls = [], service = {}
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname,
    '../src/modules/customer-revenue/pos/services/posCatalogService.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports: service, require: () => ({
    apiRequest: async (...args) => { calls.push(args); return result },
  }) })
  return { service, calls }
}

test('company selection takes priority and group-only selection removes the picker prefix', () => {
  const { service } = fixture()
  assert.equal(service.selectedPosOwner('1', 'group-2').type, 'company')
  assert.equal(service.selectedPosOwner('1', 'group-2').id, '1')
  assert.equal(service.selectedPosOwner('', 'group-2').type, 'group')
  assert.equal(service.selectedPosOwner('', 'group-2').id, '2')
  assert.equal(service.selectedPosOwner('', null), null)
  assert.equal(service.selectedPosOwner('invalid', 'group-2'), null)
  assert.equal(service.selectedPosOwner('', 'group-0'), null)
})

test('company and group with equal owner IDs have different page keys and API paths', () => {
  const { service } = fixture()
  assert.equal(service.posOwnerKey({ type: 'company', id: '1' }), 'company:1')
  assert.equal(service.posOwnerKey({ type: 'group', id: '1' }), 'group:1')
  assert.equal(service.posOwnerPath({ type: 'company', id: '1' }), '/api/companies/1')
  assert.equal(service.posOwnerPath({ type: 'group', id: '1' }), '/api/groups/1')
})

test('catalog resolution verifies ownership and forwards cancellation without caching', async () => {
  for (const type of ['company', 'group']) {
    const f = fixture({ id: type === 'company' ? 101 : 202,
      companyId: type === 'company' ? 1 : null, groupId: type === 'group' ? 1 : null })
    const signal = new AbortController().signal
    const context = await f.service.fetchPosCatalog({ type, id: '1' }, signal)
    assert.equal(context.type, type)
    assert.equal(context.id, '1')
    assert.equal(context.catalogId, type === 'company' ? 101 : 202)
    assert.equal(f.calls[0][1].signal, signal)
    assert.equal(f.calls[0][1].cache, 'no-store')
    assert.equal(f.calls[0][0], `/api/${type === 'company' ? 'companies' : 'groups'}/1/pos-catalog`)
  }
})

test('foreign, ambiguous, missing and malformed catalogs cannot be shown', async () => {
  for (const result of [null, { id: 0, companyId: 1, groupId: null },
    { id: 101, companyId: 2, groupId: null }, { id: 101, companyId: 1, groupId: 1 },
    { id: 101, companyId: null, groupId: 1 }, { id: '101', companyId: 1, groupId: null }]) {
    await assert.rejects(() => fixture(result).service.fetchPosCatalog({ type: 'company', id: '1' }), /Could not verify/)
  }
})

test('invalid owner values never make catalog lookup requests', async () => {
  const { service, calls } = fixture()
  for (const owner of [{ type: 'outlet', id: '1' }, { type: 'group', id: '1/other' },
    { type: 'company', id: '9007199254740992' }, { type: 'group', id: '0' }]) {
    await assert.rejects(() => service.fetchPosCatalog(owner))
  }
  assert.equal(calls.length, 0)
})

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')

function load(file, dependencies = {}) {
  const exports = {}
  const source = fs.readFileSync(path.join(__dirname, '../src/modules/customer-revenue/pos/services', file + '.ts'), 'utf8')
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, require: key => dependencies[key] })
  return exports
}

const { classToDraft, buildClassRequest, classStatusRequest, newClassOptions, itemsRequiringClass } = load('itemClassForm', { './itemForm': load('itemForm') })

test('deactivation warning lists only active items requiring the selected class', () => {
  const item = (code, status, minSelection) => ({ code, status, classAssignments: [
    { classId: 8, minSelection: 1 }, { classId: 7, minSelection },
  ] })
  const items = [item('SET-001', 'ACTIVE', 1), item('SET-002', 'INACTIVE', 1),
    item('SET-003', 'ACTIVE', 0), item('SET-004', 'ACTIVE', 2)]
  assert.deepEqual(itemsRequiringClass(items, 7), [items[0], items[3]])
  assert.deepEqual(itemsRequiringClass(items, 9), [])
})
const company = { type: 'company', id: '1', catalogId: 101 }
const group = { type: 'group', id: '1', catalogId: 202 }

function fixture(result) {
  const calls = []
  const http = { apiRequest: async (url, options) => { calls.push({ url, ...options }); return result } }
  const service = load('itemClassService', {
    '@/services/httpClient': http, './posCatalogService': load('posCatalogService', { '@/services/httpClient': http }),
  })
  return { service, calls }
}

function detail() {
  return { id: 4, catalogId: 101, code: 'TOP', name: 'Topping', description: null, classType: 'ITEM', status: 'ACTIVE',
    options: [{ id: 5, catalogId: 101, classId: 4, itemId: 8, remarkText: null, additionalPrice: 2.50,
      displayOrder: 0, status: 'INACTIVE' }] }
}

test('preview reads four assigned classes once per opening, in assignment order and without stale prices', async () => {
  const rows = [9, 4, 7, 2].map(id => ({ ...detail(), id, options: [] }))
  const ids = rows.map(row => row.id)
  const { calls, service } = fixture(rows)
  const signal = new AbortController().signal
  const first = await service.fetchPreviewClasses(company, ids, signal)
  assert.deepEqual(Array.from(first, row => row.id), ids)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, '/api/companies/1/item-classes/batch?ids=9,4,7,2')
  assert.equal(calls[0].signal, signal)
  assert.equal(calls[0].cache, 'no-store')
  rows[1] = detail()
  const next = await service.fetchPreviewClasses(company, ids, signal)
  assert.equal(next[1].options[0].additionalPrice, 2.5)
  assert.equal(calls.length, 2)
})

test('preview rejects missing, reordered, duplicated and foreign classes and keeps single-class lookup', async () => {
  const a = detail()
  const b = { ...a, id: 7, options: [] }
  for (const rows of [[a], [b, a], [a, a], [a, { ...b, catalogId: 202 }]]) {
    await assert.rejects(fixture(rows).service.fetchPreviewClasses(company, [4, 7]))
  }
  const { calls, service } = fixture(a)
  await assert.rejects(service.fetchPreviewClasses(company, [4, 4]))
  await service.fetchPreviewClasses(company, [])
  assert.equal(calls.length, 0)
  await service.fetchPreviewClasses(company, [4])
  assert.equal(calls[0].url, '/api/companies/1/item-classes/4')
})

test('group previews split large assignments at the batch limit', async () => {
  const ids = Array.from({ length: 101 }, (_, index) => index + 1)
  const urls = []
  const http = { apiRequest: async url => {
    urls.push(url)
    return url.split('=')[1].split(',').map(id => ({ ...detail(), catalogId: 202, id: Number(id), options: [] }))
  } }
  const service = load('itemClassService', {
    '@/services/httpClient': http, './posCatalogService': load('posCatalogService'),
  })
  const result = await service.fetchPreviewClasses(group, ids)
  assert.equal(urls.length, 2)
  assert.equal(urls[1], '/api/groups/1/item-classes/batch?ids=101')
  assert.deepEqual(Array.from(result, row => row.id), ids)
})

test('class list keeps zero and nonzero counts with one request and accepts older responses', async () => {
  const { options, ...row } = detail()
  const { service, calls } = fixture([{ ...row, optionCount: 0 }, { ...row, id: 5, optionCount: 3 }, { ...row, id: 6 }])
  const rows = await service.fetchItemClasses(company, new AbortController().signal)
  assert.deepEqual(rows.map(item => item.optionCount), [0, 3, undefined])
  assert.equal(calls.length, 1)
})

test('bulk add keeps existing IDs and assigns the same extra price to each new item', () => {
  const draft = classToDraft(detail())
  const options = newClassOptions(draft, ['17', '19'], '0.5', 2)
  assert.equal(draft.options.length, 1)
  assert.equal(options[0].key, 'new-2')
  assert.equal(options[1].key, 'new-3')
  assert.equal(options[1].amount, '0.50')
  const body = buildClassRequest({ ...draft, options: [...draft.options, ...options] })
  assert.deepEqual(JSON.parse(JSON.stringify(body.options)), [
    { id: 5, status: 'INACTIVE', itemId: 8, remarkText: null, additionalPrice: 2.5, displayOrder: 1 },
    { id: null, status: 'ACTIVE', itemId: 17, remarkText: null, additionalPrice: 0.5, displayOrder: 2 },
    { id: null, status: 'ACTIVE', itemId: 19, remarkText: null, additionalPrice: 0.5, displayOrder: 3 },
  ])
  assert.throws(() => newClassOptions(draft, ['17', '8'], '2.00', 0), /duplicateClassOption/)
  assert.throws(() => newClassOptions(draft, ['17', '17'], '2.00', 0), /duplicateClassOption/)
  assert.equal(draft.options.length, 1)
})

test('quick remarks trim text, check duplicates and reject invalid prices before adding', () => {
  const draft = { ...classToDraft(), classType: 'REMARK' }
  draft.options = newClassOptions(draft, [' Half sugar '], '0.00', 0)
  assert.equal(draft.options[0].source, 'Half sugar')
  assert.equal(draft.options[0].amount, '0.00')
  assert.throws(() => newClassOptions(draft, [' HALF SUGAR '], '0', 1), /duplicateClassOption/)
  assert.throws(() => newClassOptions(draft, ['   '], '0', 1), /invalidClassOption/)
  for (const price of ['-1', '0.001', '10000000000', '', 'NaN']) {
    assert.throws(() => newClassOptions(draft, ['Extra sugar'], price, 1), /invalidClassPrice/)
  }
  assert.equal(newClassOptions(draft, ['Extra sugar'], '9999999999.99', 1)[0].amount, '9999999999.99')
})

test('status update preserves option identity, price, order and independent status', async () => {
  const { service, calls } = fixture(detail())
  const saved = await service.fetchItemClass(company, 4)
  await service.saveItemClass(company, 4, classStatusRequest(saved, 'INACTIVE'))
  assert.equal(calls[1].url, '/api/companies/1/item-classes/4')
  assert.equal(calls[1].method, 'PUT')
  assert.equal(calls[1].body.status, 'INACTIVE')
  assert.deepEqual(JSON.parse(JSON.stringify(calls[1].body.options)), [
    { id: 5, itemId: 8, remarkText: null, displayOrder: 0, additionalPrice: 2.5, status: 'INACTIVE' },
  ])
})

test('new remark class sends trimmed text without item, generated IDs or class status', async () => {
  const result = detail()
  result.classType = 'REMARK'
  Object.assign(result.options[0], { itemId: null, remarkText: 'Less' })
  const draft = classToDraft(result)
  Object.assign(draft.options[0], { id: null, source: '  Less  ', amount: '0' })
  const { service, calls } = fixture(result)
  await service.saveItemClass(company, undefined, buildClassRequest(draft))
  assert.equal(calls[0].method, 'POST')
  assert.equal('status' in calls[0].body, false)
  assert.equal('key' in calls[0].body.options[0], false)
  assert.equal(calls[0].body.options[0].remarkText, 'Less')
  assert.equal(calls[0].body.options[0].itemId, null)
  assert.equal(calls[0].body.options[0].additionalPrice, 0)
})

test('option order follows the draft without mutating saved IDs, prices or statuses', () => {
  const original = detail()
  original.options.push({ ...original.options[0], id: 6, itemId: 9, additionalPrice: 1, status: 'ACTIVE' })
  const draft = classToDraft(original)
  draft.options.reverse()
  const rows = buildClassRequest(draft).options
  assert.equal(rows[0].id, 6)
  assert.equal(rows[0].displayOrder, 1)
  assert.equal(rows[0].additionalPrice, 1)
  assert.equal(rows[1].displayOrder, 2)
  assert.equal(rows[1].status, 'INACTIVE')
  assert.equal(original.options[0].id, 5)
  draft.options.shift()
  assert.equal(buildClassRequest(draft).options[0].displayOrder, 1)
})

test('nonempty distinct options and exact decimal amounts are enforced', () => {
  const draft = classToDraft(detail())
  const row = draft.options[0]
  for (const amount of ['-1', '0.001', '1e3', '', '10000000000']) {
    assert.throws(() => buildClassRequest({ ...draft, options: [{ ...row, amount }] }), /invalidClassPrice/)
  }
  row.amount = '9999999999.99'
  assert.equal(buildClassRequest(draft).options[0].additionalPrice, 9999999999.99)
  draft.options.push({ ...row, id: null })
  assert.throws(() => buildClassRequest(draft), /duplicateClassOption/)
  draft.classType = 'REMARK'
  row.source = 'Sugar'
  draft.options[1].source = ' sugar '
  assert.throws(() => buildClassRequest(draft), /duplicateClassOption/)
  row.source = '   '
  assert.throws(() => buildClassRequest(draft), /invalidClassOption/)
})

test('rejects mismatched tenant, class, duplicate IDs and invalid price before a full update', async () => {
  const row = detail()
  await assert.rejects(fixture(row).service.fetchItemClass(group, 4))
  await assert.rejects(fixture(row).service.fetchItemClass(company, 5))
  for (const change of [{ catalogId: 202 }, { classId: 9 }, { additionalPrice: -1 }, { remarkText: 'both' }]) {
    await assert.rejects(fixture({ ...row, options: [{ ...row.options[0], ...change }] }).service.fetchItemClass(company, 4))
  }
  row.options.push(row.options[0])
  await assert.rejects(fixture(row).service.fetchItemClass(company, 4))
})

test('company and group use separate option selectors and deletion paths', async () => {
  const { service, calls } = fixture([{ catalogId: 202, id: 5, code: 'A', name: 'A' }])
  await service.fetchSelectableItems(group)
  await assert.rejects(service.fetchSelectableItems(company))
  await service.deleteItemClass(group, 4)
  assert.equal(calls[0].url, '/api/groups/1/item-classes/selectable-items')
  assert.equal(calls[1].url, '/api/companies/1/item-classes/selectable-items')
  assert.equal(calls[2].url, '/api/groups/1/item-classes/4')
  assert.equal(calls[2].method, 'DELETE')
})

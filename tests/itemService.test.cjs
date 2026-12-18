const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')

const company = { type: 'company', id: '1', catalogId: 101 }
const group = { type: 'group', id: '1', catalogId: 202 }

function item(catalogId = 101) {
  return {
    id: 7, catalogId, categoryId: null, code: '001', name: 'Coffee', description: 'Coffee',
    longDescription: null, shortDescription: null, kitchenDescription: null, barcode: null,
    uomCode: 'CUP', itemQuantity: 25.125, kitchenQueue: null,
    weighingItem: false, lotTracking: false, openItem: false, status: 'ACTIVE',
    productMode: 'ITEM', classAssignments: [],
    prices: [{ id: 8, catalogId, itemId: 7, priceName: 'Regular', sellingPrice: 10, isDefault: true }],
  }
}

function fixture(result, fetch) {
  const calls = []
  const http = { apiRequest: async (...args) => { calls.push(args); return result } }
  function load(filename, dependencies) {
    const exports = {}
    vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname,
      '../src/modules/customer-revenue/pos/services/', filename), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText, { exports, fetch, require: name => dependencies[name] })
    return exports
  }
  const catalog = load('posCatalogService.ts', { '@/services/httpClient': http })
  const service = load('itemService.ts', {
    '@/services/httpClient': http, './posCatalogService': catalog,
  })
  return { service, calls }
}

test('assignment responses reject incorrect ownership, missing fields and inconsistent rules', async () => {
  const row = { id: 42, itemId: 7, catalogId: 101, classId: 1, minSelection: 1, maxSelection: 1,
    displayOrder: 0, pricingMode: 'INCLUDED', required: true }
  const saved = { ...item(), classAssignments: [row] }
  assert.equal(await fixture(saved).service.fetchItem(company, '7'), saved)
  for (const patch of [{ itemId: 2 }, { catalogId: 202 }, { required: false }, { classId: -1 }, { maxSelection: 0 },
    { displayOrder: 0.1 }, { pricingMode: 'ITEM_PRICE' }, { pricingMode: 'UNKNOWN' }]) {
    await assert.rejects(fixture({ ...saved, classAssignments: [{ ...row, ...patch }] }).service.fetchItem(company, '7'))
  }
  for (const patch of [{ productMode: 'CHOOSER' }, { productMode: 'OTHER' }, { classAssignments: null },
    { classAssignments: [row, { ...row, id: 43 }] }, { classAssignments: [row, { ...row, classId: 2 }] }]) {
    await assert.rejects(fixture({ ...saved, ...patch }).service.fetchItem(company, '7'))
  }
})

test('item reads use owner URLs and validate their distinct catalog IDs', async () => {
  for (const owner of [company, group]) {
    const saved = item(owner.catalogId)
    const list = fixture([saved])
    const signal = new AbortController().signal
    assert.equal((await list.service.fetchItems(owner, signal))[0], saved)
    assert.equal(list.calls[0][0], `/api/${owner.type === 'group' ? 'groups' : 'companies'}/1/items`)
    assert.equal(list.calls[0][1].signal, signal)
    assert.equal(list.calls[0][1].cache, 'no-store')
    const single = fixture(saved)
    assert.equal(await single.service.fetchItem(owner, '7'), saved)
    assert.ok(single.calls[0][0].endsWith('/items/7'))
  }
})

test('item writes and deletion preserve bodies, cancellation and selected owner routes', async () => {
  for (const owner of [company, group]) {
    const saved = item(owner.catalogId)
    const body = { code: '001', prices: [{ id: null, priceName: 'Regular', sellingPrice: 10, isDefault: true }] }
    const signal = new AbortController().signal
    const f = fixture(saved)
    await f.service.createItem(owner, body, signal)
    const update = { ...body, status: 'ACTIVE', expectedItemQuantity: saved.itemQuantity }
    await f.service.updateItem(owner, '7', update, signal)
    assert.equal(f.calls[0][1].method, 'POST')
    assert.equal(f.calls[0][1].body, body)
    assert.equal(f.calls[1][1].method, 'PUT')
    assert.equal(f.calls[1][1].body, update)
    assert.equal(f.calls[1][1].signal, signal)
    const deleted = fixture(undefined)
    await deleted.service.deleteItem(owner, '7', signal)
    assert.equal(deleted.calls[0][1].method, 'DELETE')
    assert.equal(deleted.calls[0][0], f.calls[1][0])
  }
})

test('wrong catalog, wrong item, and cross-catalog prices are rejected', async () => {
  const foreignItem = fixture(item(group.catalogId))
  await assert.rejects(() => foreignItem.service.fetchItem(company, '7'), /Could not verify/)
  const wrongId = fixture({ ...item(), id: 9 })
  await assert.rejects(() => wrongId.service.fetchItem(company, '7'), /Could not verify/)
  for (const patch of [{ catalogId: 202 }, { itemId: 99 }]) {
    const saved = item()
    Object.assign(saved.prices[0], patch)
    const f = fixture(saved)
    await assert.rejects(() => f.service.fetchItem(company, '7'), /Could not verify/)
  }
  const list = fixture([item(), item(group.catalogId)])
  await assert.rejects(() => list.service.fetchItems(company), /Could not verify/)
})

test('quantity and price validation remain enforced on received items', async () => {
  for (const quantity of [-1, 0.0001, NaN, Infinity, 100000000000]) {
    const f = fixture({ ...item(), itemQuantity: quantity })
    await assert.rejects(() => f.service.fetchItem(company, '7'), /Could not verify/)
  }
  for (const change of [saved => { saved.prices[0].sellingPrice = -1 },
    saved => { saved.prices[0].sellingPrice = 1.001 },
    saved => { saved.prices[0].isDefault = false },
    saved => { saved.prices.push({ ...saved.prices[0] }) }]) {
    const saved = item()
    change(saved)
    const f = fixture(saved)
    await assert.rejects(() => f.service.fetchItem(company, '7'), /Could not verify/)
  }
})

test('invalid catalog contexts and item IDs never issue HTTP requests', async () => {
  const f = fixture(item())
  for (const owner of [{ ...company, catalogId: 0 }, { ...company, id: '0' },
    { ...company, id: '1/other' }, { ...company, type: 'outlet' }]) {
    await assert.rejects(() => f.service.fetchItems(owner))
  }
  for (const id of ['0', '-1', '7/other', '9007199254740992']) {
    await assert.rejects(() => f.service.fetchItem(company, id))
  }
  assert.equal(f.calls.length, 0)
})

test('new items cannot claim existing price IDs and deletion must return no content', async () => {
  const f = fixture(item())
  await assert.rejects(() => f.service.createItem(company, { prices: [{ id: 8 }] }), /existing price IDs/)
  assert.equal(f.calls.length, 0)
  await assert.rejects(() => f.service.deleteItem(company, '7'), /Could not confirm item deletion/)
})

test('item photos use the selected owner and send the original image bytes', async () => {
  const file = new Blob(['photo'], { type: 'image/jpeg' })
  const signal = new AbortController().signal
  for (const owner of [company, group]) {
    const path = '/api/' + (owner === company ? 'companies' : 'groups') + '/1/items/7/image'
    const { service } = fixture(null, async (url, options) => {
      assert.equal(url, path)
      assert.equal(options.method, 'PUT')
      assert.equal(options.headers['Content-Type'], file.type)
      assert.equal(options.body, file)
      assert.equal(options.signal, signal)
      return { ok: true }
    })
    assert.equal(service.itemImagePath(owner, 7), path)
    assert.throws(() => service.itemImagePath(owner, -1))
    await service.saveItemImage(owner, 7, file, signal)
  }
  const failed = fixture(null, async () => ({ ok: false }))
  await assert.rejects(failed.service.saveItemImage(company, 7, file, signal), /upload/)
})

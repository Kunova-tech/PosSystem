const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const api = {}
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/modules/customer-revenue/pos/services/orderLines.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText, { exports: api })

test('editing the same options replaces quantity instead of adding to it', () => {
  const original = { lessIce: 2, regularIce: 1 }
  const next = api.replaceDraftLine(original, 'lessIce', 'lessIce', 3)
  assert.equal(next.lessIce, 3)
  assert.equal(next.regularIce, 1)
  assert.equal(original.lessIce, 2)
})

test('editing into another existing configuration merges quantities and removes the old line', () => {
  const next = api.replaceDraftLine({ lessIce: 2, regularIce: 3 }, 'lessIce', 'regularIce', 2)
  assert.equal(next.lessIce, undefined)
  assert.equal(next.regularIce, 5)
})

test('adding a configuration increments its quantity and preserves other lines', () => {
  const next = api.replaceDraftLine({ lessIce: 2, tea: 1 }, null, 'lessIce', 1)
  assert.equal(next.lessIce, 3)
  assert.equal(next.tea, 1)
})

const empty = { quantities: {}, configured: {}, note: 'Keep this note' }

test('repeated open item edits and deletions retain only live configurations', () => {
  const fish = { id: 'open:fish', price: 3800 }
  let draft = api.configureDraftLine(empty, null, fish, 1)
  for (let i = 0; i < 1000; i++) {
    const id = 'open:' + i
    draft = api.configureDraftLine(draft, null, { id, price: 100 }, 1)
    draft = api.configureDraftLine(draft, id, { id, price: 2500 }, 2)
    assert.equal(draft.configured[id].price, 2500)
    assert.equal(draft.quantities[id], 2)
    draft = api.removeDraftLine(draft, id)
  }
  assert.deepEqual(Object.keys(draft.configured), [fish.id])
  assert.deepEqual(Object.keys(draft.quantities), [fish.id])
  assert.equal(draft.configured[fish.id], fish)
  assert.equal(draft.note, empty.note)
})

test('merging modifier lines releases the old configuration without changing another table', () => {
  const a = { id: 'custom:a' }, b = { id: 'custom:b' }
  const other = api.configureDraftLine(empty, null, a, 2)
  const before = api.configureDraftLine(other, null, b, 3)
  const after = api.configureDraftLine(before, a.id, b, 2)
  assert.deepEqual(Object.keys(after.configured), [b.id])
  assert.equal(after.quantities[b.id], 5)
  assert.equal(after.quantities[a.id], undefined)
  assert.equal(other.configured[a.id], a)
  assert.equal(other.quantities[a.id], 2)
  assert.equal(before.configured[a.id], a)
})

test('deleting a regular menu item preserves unrelated options', () => {
  const draft = api.configureDraftLine(empty, null, { id: 'custom:tea' }, 1)
  const next = api.removeDraftLine({ ...draft, quantities: { ...draft.quantities, 42: 1 } }, '42')
  assert.equal(next.quantities[42], undefined)
  assert.equal(next.configured, draft.configured)
  assert.equal(next.quantities['custom:tea'], 1)
})

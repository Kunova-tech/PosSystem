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

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

const exportsObject = {}
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/modules/customer-revenue/pos/services/categoryOrdering.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText, { exports: exportsObject })
const { canMoveCategory, projectCategoryDrop } = exportsObject
const categories = [
  { id: '1', parentId: null, displayOrder: 0, status: 'active', depth: 0 },
  { id: '2', parentId: null, displayOrder: 1, status: 'inactive', depth: 0 },
  { id: '3', parentId: null, displayOrder: 2, status: 'active', depth: 0 },
]

test('moving a category under an inactive parent is rejected, including drag previews', () => {
  assert.equal(canMoveCategory(categories, '3', '2'), false)
  assert.equal(projectCategoryDrop(categories, categories, '3', '2', true, 1), null)
})

test('active parents and moving back to the top level remain supported', () => {
  assert.equal(canMoveCategory(categories, '3', '1'), true)
  assert.equal(projectCategoryDrop(categories, categories, '3', '1', true, 1).parentId, '1')
  const nested = [...categories, { id: '4', parentId: '1', displayOrder: 0, status: 'active' }]
  assert.equal(canMoveCategory(nested, '4', null), true)
  assert.equal(canMoveCategory(nested, '1', '4'), false)
})

test('legacy children of an inactive ancestor cannot receive new children', () => {
  const legacy = [...categories, { id: '4', parentId: '2', displayOrder: 0, status: 'active' }]
  assert.equal(canMoveCategory(legacy, '3', '4'), false)
})

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const api = {}
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/modules/customer-revenue/pos/services/categoryNavigation.ts','utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports: api })
const categories = [
  {id:'1',name:'Drinks',parentId:null}, {id:'2',name:'Coffee',parentId:'1'},
  {id:'3',name:'Tea',parentId:'1'}, {id:'4',name:'Iced coffee',parentId:'2'},
  {id:'5',name:'Food',parentId:null}, {id:'6',name:'Orphan',parentId:'inactive'},
]
test('root shows top-level categories and promotes unavailable-parent categories', () => {
  assert.deepEqual(Array.from(api.categoryNavigation(categories,'').children,c=>c.id),['1','5','6'])
})
test('parents include own category and all nested descendants, excluding other branches', () => {
  const result=api.categoryNavigation(categories,'1')
  assert.deepEqual(Array.from(result.descendantIds).sort(),['1','2','3','4'])
  assert.deepEqual(Array.from(result.children,c=>c.id),['2','3'])
})
test('leaf selection retains sibling navigation and complete breadcrumb path', () => {
  const result=api.categoryNavigation(categories,'4')
  assert.equal(result.scope.id,'2')
  assert.deepEqual(Array.from(result.path,c=>c.id),['1','2','4'])
  assert.deepEqual(Array.from(result.descendantIds),['4'])
})
test('missing selections fall back to root and malformed cycles terminate', () => {
  assert.equal(api.categoryNavigation(categories,'deleted').scope,undefined)
  const cycle=[{id:'a',name:'A',parentId:'b'},{id:'b',name:'B',parentId:'a'}]
  assert.equal(api.categoryNavigation(cycle,'a').path.length,2)
  assert.equal(api.categoryNavigation(cycle,'a').descendantIds.size,2)
})

test('parent scope includes direct and nested items while direct-only excludes child items', () => {
  const result=api.categoryNavigation(categories,'1')
  assert.equal(api.matchesCategory('1','1',false,result.descendantIds),true)
  assert.equal(api.matchesCategory('4','1',false,result.descendantIds),true)
  assert.equal(api.matchesCategory('1','1',true,result.descendantIds),true)
  assert.equal(api.matchesCategory('2','1',true,result.descendantIds),false)
  assert.equal(api.matchesCategory('5','1',false,result.descendantIds),false)
})
test('all items includes items without a category and leaf scopes remain precise', () => {
  assert.equal(api.matchesCategory('','',false,new Set()),true)
  const result=api.categoryNavigation(categories,'4')
  assert.equal(api.matchesCategory('4','4',false,result.descendantIds),true)
  assert.equal(api.matchesCategory('2','4',false,result.descendantIds),false)
})

test('POS categories keep populated branches and omit empty siblings and roots', () => {
  const menuCategories = categories.map(category => ({
    id: Number(category.id), parentId: category.parentId === null ? null : Number(category.parentId),
  }))
  assert.deepEqual(Array.from(api.categoriesWithItems(menuCategories, [4, null, 4]), row => row.id), [1, 2, 4])
  assert.deepEqual(Array.from(api.categoriesWithItems(menuCategories, [null])), [])
})

test('item category data accepts shared references while validating the local category list', async () => {
  const service = {}
  let local = [{ id: 7, catalogId: 3 }]
  const shared = { id: 4, catalogId: 2 }
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/modules/customer-revenue/pos/services/categoryService.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, {
    exports: service,
    require: name => name === '@/services/httpClient'
      ? { apiRequest: async path => path.endsWith('/item-categories') ? [shared] : local }
      : { posOwnerPath: () => '/api/companies/2' },
  })
  const catalog = { type: 'company', id: '2', catalogId: 3 }
  const categories = await service.fetchCategoriesWithItemReferences(catalog)
  assert.deepEqual(Array.from(categories, category => category.id), [7, 4])
  local = [shared]
  await assert.rejects(service.fetchCategoriesWithItemReferences(catalog), /Invalid category response/)
})

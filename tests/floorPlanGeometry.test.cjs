const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const result = { exports: {} }
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/modules/customer-revenue/pos/services/floorPlanGeometry.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText, result)
const { fitFloorPlan, floorDragPoint, floorTileSize } = result.exports

test('background proportions stay fixed when table size or count changes', () => {
  for (const size of [98.4, 164, 328]) {
    const canvas = fitFloorPlan(1920, 730, 1.68, 100, size, true)
    assert.ok(Math.abs(canvas.width / canvas.height - 1.68) < 1e-8)
    assert.ok(canvas.width * canvas.scale <= 1920)
    assert.ok(canvas.height * canvas.scale <= 730)
  }
})

test('table size changes spacing and keeps enlarged tables inside drag boundaries', () => {
  for (const percent of [60, 80, 100, 120, 150, 200]) {
    const size = floorTileSize * percent / 100
    const canvas = fitFloorPlan(1024, 592, 16 / 9, 80, size)
    assert.ok(canvas.columns * (size + 16) <= canvas.width)
    assert.ok(Math.ceil(80 / canvas.columns) * (size + 16) <= canvas.height)
    const edge = floorDragPoint(0, 0, 99999, 99999, canvas.scale, canvas.height, size)
    assert.equal(edge.x, 1)
    assert.equal(edge.y, Math.min(canvas.height - size, 10000))
  }
})

test('the complete shared canvas fits desktop, tablet and phone in both orientations', () => {
  for (const [w, h] of [[1920, 900], [1024, 592], [390, 640], [844, 214]]) {
    for (const aspect of [16 / 9, 4 / 3, 9 / 16]) {
      const canvas = fitFloorPlan(w, h, aspect, 3)
      assert.ok(canvas.width * canvas.scale <= w + 1e-8)
      assert.ok(canvas.height * canvas.scale <= h + 1e-8)
      assert.ok(Math.abs(canvas.width / canvas.height - aspect) < 1e-8)
    }
  }
})

test('the same visual drag moves a table by the same canvas distance at every screen size', () => {
  for (const scale of [.2, .5, 1, 1.5]) {
    const point = floorDragPoint(200, 100, 80 * scale, 60 * scale, scale, 1080)
    assert.ok(Math.abs(point.x * (1920 - floorTileSize) - 280) < 1e-8)
    assert.equal(point.y, 160)
    const edge = floorDragPoint(200, 100, 99999, 99999, scale, 1080)
    assert.equal(edge.x, 1)
    assert.equal(edge.y, 1080 - floorTileSize)
    const origin = floorDragPoint(200, 100, -99999, -99999, scale, 1080)
    assert.equal(origin.x, 0)
    assert.equal(origin.y, 0)
  }
})

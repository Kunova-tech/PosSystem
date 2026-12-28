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

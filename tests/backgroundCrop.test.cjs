const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const result = { exports: {} }
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/modules/customer-revenue/pos/services/backgroundCrop.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText, result)
const { backgroundCrop } = result.exports

test('screen crops preserve aspect ratio and stay inside landscape and portrait photos', () => {
  for (const [width, height] of [[4000, 3000], [2000, 4000], [1920, 1080]]) {
    for (const aspect of [16 / 9, 9 / 16, 4 / 3]) {
      for (const zoom of [1, 2, 4]) {
        for (const center of [-1, 0, .5, 1, 2]) {
          const crop = backgroundCrop(width, height, aspect, zoom, center, center)
          assert.ok(Math.abs(crop.width / crop.height - aspect) < 1e-10)
          assert.ok(crop.x >= 0 && crop.y >= 0)
          assert.ok(crop.x + crop.width <= width + 1e-8)
          assert.ok(crop.y + crop.height <= height + 1e-8)
        }
      }
    }
  }
})

test('zoom doubles the displayed image scale while keeping the crop centered', () => {
  const full = backgroundCrop(4000, 3000, 16 / 9, 1, .5, .5)
  const zoomed = backgroundCrop(4000, 3000, 16 / 9, 2, .5, .5)
  assert.equal(zoomed.width, full.width / 2)
  assert.equal(zoomed.height, full.height / 2)
  assert.equal(zoomed.x + zoomed.width / 2, 2000)
  assert.equal(zoomed.y + zoomed.height / 2, 1500)
})

test('zooming out includes white space outside the photo and keeps it centered', () => {
  const crop = backgroundCrop(1920, 1080, 16 / 9, .5, .5, .5)
  assert.equal(crop.width, 3840)
  assert.equal(crop.height, 2160)
  assert.equal(crop.x, -960)
  assert.equal(crop.y, -540)
  assert.equal(crop.x + crop.width / 2, 960)
  assert.equal(crop.y + crop.height / 2, 540)
  for (const center of [-2, 0, 1, 3]) {
    const moved = backgroundCrop(1920, 1080, 16 / 9, .25, center, center)
    assert.ok(moved.x <= 0 && moved.y <= 0)
    assert.ok(moved.x + moved.width >= 1920)
    assert.ok(moved.y + moved.height >= 1080)
  }
})

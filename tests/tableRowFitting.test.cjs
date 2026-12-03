const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')

function fixture({ height = 440, width = 430, natural = 50, count = 4, measurement = { width: 0, height: 0 } } = {}) {
  let writes = 0, timerId = 0, observer, stopped = false
  const timers = new Map(), capacities = [], observed = []
  function style() {
    const values = {}
    return new Proxy({ removeProperty(key) { if (key in values) { delete values[key]; writes++ } } }, {
      get: (target, key) => key in target ? target[key] : values[key],
      set(target, key, value) { if (values[key] !== value) writes++; values[key] = value; return true },
    })
  }
  const rows = Array.from({ length: count }, () => ({ style: style(), getBoundingClientRect() { return { height: Math.max(natural, parseFloat(this.style.height) || 0) } } }))
  const header = { style: style(), getBoundingClientRect: () => ({ height: 40 }) }
  const table = { style: style(), querySelector: () => header, querySelectorAll: () => rows }
  const container = { clientWidth: width, clientHeight: height, querySelector: () => table }
  const exports = {}
  const filename = path.join(__dirname, '../src/components/ui/tableRowFitting.ts')
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, {
    exports,
    ResizeObserver: class {
      constructor(callback) { observer = callback }
      observe(target) { observed.push(target) }
      disconnect() { stopped = true }
    },
    setTimeout(callback) { const id = ++timerId; timers.set(id, callback); return id },
    clearTimeout(id) { timers.delete(id) },
  })
  const stop = exports.observeTableRowFitting(container, measurement, capacity => capacities.push(capacity))
  return {
    container, table, rows, header, capacities, observed, measurement, stop, capacity: exports.tableRowCapacity,
    get writes() { return writes }, get stopped() { return stopped }, get pending() { return timers.size },
    notify() { observer([]) },
    resize(nextHeight, nextWidth = container.clientWidth) { container.clientHeight = nextHeight; container.clientWidth = nextWidth; observer([]) },
    setNatural(value) { natural = value },
    flush() { const callbacks = [...timers.values()]; timers.clear(); callbacks.forEach(callback => callback()) },
  }
}

test('repeated resize notifications settle without rewriting the fitted table', () => {
  const f = fixture()
  const writes = f.writes
  for (let i = 0; i < 200; i++) { f.notify(); f.flush() }
  assert.deepEqual(f.capacities, [8])
  assert.equal(f.writes, writes)
  assert.equal(f.pending, 0)
  assert.deepEqual(f.observed, [f.container], 'the table being resized must never observe itself')
  f.stop()
})

test('fractional table rounding and one-pixel phone viewport jitter do not oscillate capacity', () => {
  const f = fixture({ natural: 50.001 })
  const writes = f.writes
  for (let i = 0; i < 200; i++) { f.resize(i % 2 ? 439 : 440); f.flush() }
  assert.equal(f.capacities.length, 1)
  assert.equal(f.writes, writes)
  assert.equal(f.capacity(399.5, 50, 8), 8)
  assert.equal(f.capacity(400.5, 50, 7), 7)
  assert.equal(f.capacity(402, 50, 7), 8)
  assert.equal(f.capacity(398, 50, 8), 7)
  f.stop()
})

test('animated viewport resizing is coalesced and still responds to a genuine resize', () => {
  const f = fixture()
  f.resize(460); f.resize(480); f.resize(500)
  assert.equal(f.pending, 1)
  assert.deepEqual(f.capacities, [8])
  f.flush()
  assert.deepEqual(f.capacities, [8, 9])
  assert.ok(parseFloat(f.table.style.height) <= 500)
  f.stop()
})

test('rotation invalidates the old natural row measurement', () => {
  const f = fixture()
  f.setNatural(72)
  f.resize(440, 932); f.flush()
  assert.equal(f.measurement.width, 932)
  assert.equal(f.measurement.height, 72)
  assert.deepEqual(f.capacities, [8, 5])
  f.stop()
})

test('a short last page keeps the same capacity and uniform fitted row height', () => {
  const cache = { width: 430, height: 60, capacity: 6 }
  const f = fixture({ natural: 45, count: 1, measurement: cache })
  assert.equal(cache.height, 60)
  assert.equal(cache.capacity, 6)
  assert.equal(f.capacities.length, 0)
  assert.ok(Math.abs(parseFloat(f.rows[0].style.height) - 400 / 6) < .02)
  f.stop()
})

test('overflowing initial rows remain natural until pagination commits the smaller page', () => {
  const f = fixture({ count: 10 })
  assert.deepEqual(f.capacities, [8])
  assert.equal(f.table.style.height, undefined)
  assert.ok(f.rows.every(row => row.style.height === undefined))
  f.stop()
})

test('hidden scrollports and empty tables do not calculate invalid capacities', () => {
  const hidden = fixture({ height: 0 })
  assert.equal(hidden.capacities.length, 0)
  hidden.resize(440); hidden.flush()
  assert.deepEqual(hidden.capacities, [8])
  hidden.stop()
  const empty = fixture({ count: 0 })
  assert.equal(empty.capacities.length, 0)
  empty.stop()
})

test('cleanup cancels pending work and clears automatic sizes for manual pagination', () => {
  const f = fixture()
  f.resize(500)
  f.stop()
  assert.equal(f.stopped, true)
  assert.equal(f.pending, 0)
  assert.equal(f.table.style.height, undefined)
  assert.equal(f.header.style.height, undefined)
  assert.ok(f.rows.every(row => row.style.height === undefined))
  const writes = f.writes
  f.resize(600); f.flush()
  assert.equal(f.writes, writes)
  assert.deepEqual(f.capacities, [8])
})

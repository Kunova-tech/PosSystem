const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const React = require('react')
const { createRoot } = require('react-dom/client')

async function setup(t) {
  global.window = { HTMLIFrameElement: class {} }
  global.IS_REACT_ACT_ENVIRONMENT = true
  const root = createRoot({ nodeType: 1, tagName: 'DIV', addEventListener() {}, ownerDocument: { nodeType: 9, addEventListener() {} } })
  const requests = [], timers = new Map()
  let change, path, stopped = false, state, nextTimer = 0
  const dependencies = {
    react: React,
    '../services/posCatalogService': { posOwnerPath: () => '/api/companies/7' },
    '../services/orderService': { fetchOrders: (catalog, signal) => new Promise((resolve, reject) => requests.push({ catalog, signal, resolve, reject })) },
    '../services/orderLive': { subscribeOrderUpdates: (url, onChange) => {
      path = url
      change = onChange
      return () => { stopped = true }
    } },
  }
  const exports = {}
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/modules/customer-revenue/pos/hooks/useLiveOrders.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, {
    exports, require: name => dependencies[name], AbortController,
    setTimeout: (callback, delay) => { const id = ++nextTimer; timers.set(id, { callback, delay }); return id },
    clearTimeout: id => timers.delete(id),
  })
  const catalog = { type: 'company', id: '7', catalogId: 3 }
  function Harness() { state = exports.useLiveOrders(catalog, 0); return null }
  await React.act(async () => root.render(React.createElement(Harness)))
  async function unmount() { await React.act(async () => root.unmount()) }
  t.after(async () => { await unmount(); delete global.window; delete global.IS_REACT_ACT_ENVIRONMENT })
  return {
    requests, timers, path, state: () => state, stopped: () => stopped, unmount,
    change: () => change(),
    run: async delay => { await React.act(async () => {
      for (const [id, timer] of [...timers]) if (timer.delay === delay) { timers.delete(id); timer.callback() }
    }) },
    resolve: async (index, rows) => { await React.act(async () => requests[index].resolve(rows)) },
    reject: async index => { await React.act(async () => requests[index].reject(new Error('offline'))) },
  }
}

test('table orders subscribe to the owner, reconcile changes and coalesce notification bursts', async t => {
  const live = await setup(t)
  assert.equal(live.path, '/api/companies/7/orders/live')
  await live.resolve(0, [{ id: 'first', units: [{ tableId: 1 }] }])
  assert.equal(live.state().loading, false)
  live.change(); live.change(); live.change()
  assert.equal(live.timers.size, 1)
  await live.run(150)
  assert.equal(live.requests.length, 2)
  assert.equal(live.state().loading, false)
  await live.resolve(1, [{ id: 'transferred', units: [{ tableId: 2 }] }])
  assert.equal(live.state().orders[0].units[0].tableId, 2)
  live.change(); await live.run(150); await live.resolve(2, [])
  assert.equal(live.state().orders.length, 0)
})

test('a late snapshot cannot overwrite newer table orders and cleanup stops pending work', async t => {
  const live = await setup(t)
  live.change()
  assert.equal(live.requests[0].signal.aborted, true)
  await live.run(150)
  await live.resolve(1, [{ id: 'new' }])
  await live.resolve(0, [{ id: 'old' }])
  assert.equal(live.state().orders[0].id, 'new')
  live.change()
  await live.unmount()
  assert.equal(live.stopped(), true)
  assert.equal(live.timers.size, 0)
  assert.ok(live.requests.every(request => request.signal.aborted))
})

test('failed refresh retries while retaining the last usable table snapshot', async t => {
  const live = await setup(t)
  await live.reject(0)
  assert.equal(live.state().error, true)
  await live.run(5000)
  await live.resolve(1, [{ id: 'saved' }])
  assert.equal(live.state().error, false)
  live.change(); await live.run(150); await live.reject(2)
  assert.equal(live.state().orders[0].id, 'saved')
  assert.equal(live.state().error, false)
  await live.run(5000)
  await live.resolve(3, [])
  assert.equal(live.state().orders.length, 0)
})

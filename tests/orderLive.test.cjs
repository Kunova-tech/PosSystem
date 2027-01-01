const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

function setup(eventName = 'orders.changed') {
  const timers = new Map(), listeners = new Map(), sockets = []
  let next = 0, now = 0, changes = 0
  const states = []
  class Socket {
    static OPEN = 1
    constructor(url) { this.url = url; this.readyState = 0; this.sent = []; sockets.push(this) }
    open() { this.readyState = 1; this.onopen?.() }
    close() { this.readyState = 3; this.onclose?.() }
    send(message) { this.sent.push(message) }
    message(data) { this.onmessage?.({ data }) }
  }
  const target = {
    location: { href: 'https://pos.example/orders' }, visibilityState: 'visible',
    addEventListener(name, callback) { listeners.set(name, callback) },
    removeEventListener(name) { listeners.delete(name) },
  }
  const context = {
    exports: {}, URL, WebSocket: Socket, window: target, document: target, Date: { now: () => now },
    setTimeout: (callback, delay) => { const id = ++next; timers.set(id, { callback, delay, interval: false }); return id },
    setInterval: (callback, delay) => { const id = ++next; timers.set(id, { callback, delay, interval: true }); return id },
    clearTimeout: id => timers.delete(id), clearInterval: id => timers.delete(id),
  }
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/modules/customer-revenue/pos/services/orderLive.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, context)
  const stop = context.exports.subscribeOrderUpdates('/api/companies/1/orders/live', () => changes++, state => states.push(state), eventName)
  function run(delay) {
    for (const [id, timer] of [...timers]) if (timer.delay === delay) {
      if (!timer.interval) timers.delete(id)
      timer.callback()
    }
  }
  return { sockets, states, stop, timers, listeners, run, changes: () => changes, setNow: value => { now = value } }
}

test('connects securely and reconciles on connection and order changes only', () => {
  const live = setup()
  assert.equal(live.sockets[0].url, 'wss://pos.example/api/companies/1/orders/live')
  live.sockets[0].open()
  assert.equal(live.changes(), 1)
  live.sockets[0].message('pong')
  assert.equal(live.changes(), 1)
  live.sockets[0].message('orders.changed')
  assert.equal(live.changes(), 2)
  assert.equal(live.states.at(-1), 'connected')
  live.stop()
})
test('reconnects and reconciles missed orders after disconnect', () => {
  const live = setup()
  live.sockets[0].open(); live.sockets[0].close()
  assert.equal(live.states.at(-1), 'reconnecting')
  live.run(1000)
  live.sockets[1].open()
  assert.equal(live.changes(), 2)
  live.stop()
})
test('heartbeat detects a stale connection and reconnects', () => {
  const live = setup()
  live.sockets[0].open()
  live.run(15000)
  assert.deepEqual(live.sockets[0].sent, ['ping'])
  live.setNow(46000); live.run(15000)
  assert.equal(live.states.at(-1), 'reconnecting')
  live.stop()
})
test('page resume reconnects, cleanup cancels all timers and listeners', () => {
  const live = setup()
  live.sockets[0].open()
  live.listeners.get('visibilitychange')()
  assert.equal(live.sockets.length, 2)
  live.stop()
  assert.equal(live.timers.size, 0)
  assert.equal(live.listeners.size, 0)
  live.sockets[0].message('orders.changed')
  assert.equal(live.changes(), 1)
})
test('an incomplete handshake times out and retries', () => {
  const live = setup()
  live.run(10000)
  assert.equal(live.states.at(-1), 'reconnecting')
  live.run(1000)
  assert.equal(live.sockets.length, 2)
  live.stop()
})

test('layout subscribers refresh on layout events without reacting to order events', () => {
  const live = setup('tables.layout.changed')
  live.sockets[0].open()
  assert.equal(live.changes(), 1)
  live.sockets[0].message('orders.changed')
  assert.equal(live.changes(), 1)
  live.sockets[0].message('tables.layout.changed')
  assert.equal(live.changes(), 2)
  live.stop()
})

test('the order directory can receive order and table changes on one connection', () => {
  const live = setup(['orders.changed', 'tables.changed'])
  live.sockets[0].open()
  live.sockets[0].message('orders.changed')
  live.sockets[0].message('tables.changed')
  live.sockets[0].message('tables.layout.changed')
  assert.equal(live.sockets.length, 1)
  assert.equal(live.changes(), 3)
  live.stop()
})

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
function setup() {
 const requests = [], events = []
 let status = 200
 const window = { location: { href: 'http://localhost:5175/pos', origin: 'http://localhost:5175', pathname: '/pos' }, fetch: async (input, init) => { requests.push({ input, init }); return new Response(null, { status }) }, dispatchEvent: event => events.push(event.type) }
 const context = { exports: {}, window, document: { cookie: 'pos_csrf=csrf-value' }, Request, Response, Headers, URL, Event }
 vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/services/posRuntime.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, context)
 context.exports.installPosRuntimeFetch(() => 'pos:7')
 return { window, requests, events, setStatus: next => { status = next } }
}
test('standalone API calls use the session boundary and include CSRF for mutations', async () => {
 const f = setup()
 await f.window.fetch('/api/companies/10/orders', { method: 'POST', body: '{}' })
 const { input, init } = f.requests[0]
 assert.equal(input.url, 'http://localhost:5175/api/pos-runtime/companies/10/orders')
 assert.equal(init.headers.get('X-POS-CSRF'), 'csrf-value')
 assert.equal(init.credentials, 'include')
 assert.equal(init.body, '{}')
})
test('external requests do not receive POS credentials and login is not rewritten', async () => {
 const f = setup()
 await f.window.fetch('https://example.org/api/items')
 assert.equal(f.requests[0].input, 'https://example.org/api/items')
 assert.equal(f.requests[0].init, undefined)
 await f.window.fetch('/api/pos-entry/login', { method: 'POST' })
 assert.equal(f.requests[1].input.url, 'http://localhost:5175/api/pos-entry/login')
})
test('checkout checks the account shown in the current tab', async () => {
 const f = setup()
 await f.window.fetch('/api/companies/10/payments', { method: 'POST' })
 assert.equal(f.requests[0].init.headers.get('X-POS-Expected-Cashier'), 'pos:7')
})
test('revoked session responses notify the login screen', async () => {
 const f = setup(); f.setStatus(401)
 await f.window.fetch('/api/companies/10/orders')
 assert.deepEqual(f.events, ['pos-session-expired'])
})

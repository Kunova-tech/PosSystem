const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')

function fixture(refresh, initial = {}) {
  const state = {
    accessToken: null, user: null, isHydrated: false, ...initial,
    setHydrated(value) { state.isHydrated = value },
    clearSession() { state.accessToken = null; state.user = null },
  }
  let calls = 0
  const exports = {}
  const dependencies = {
    '@/services/httpClient': { refreshSession: async () => { calls++; await refresh(state) } },
    '@/stores/authStore': { useAuthStore: { getState: () => state } },
    '@/modules/core/auth/types/auth': {},
  }
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname,
    '../src/modules/core/auth/services/authService.ts'), 'utf8').replaceAll('import.meta.env', '({})'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, require: name => dependencies[name] })
  return { state, hydrate: exports.hydrateSession, calls: () => calls }
}

test('reload waits for the cookie session before allowing route decisions', async () => {
  let completeRefresh
  const pending = new Promise(resolve => { completeRefresh = resolve })
  const { state, hydrate, calls } = fixture(async state => {
    await pending
    state.accessToken = 'restored-token'
    state.user = { id: '7' }
  })
  const hydration = hydrate()
  assert.equal(state.isHydrated, false)
  completeRefresh()
  await hydration
  assert.equal(state.accessToken, 'restored-token')
  assert.equal(state.user.id, '7')
  assert.equal(state.isHydrated, true)
  assert.equal(calls(), 1)
})

test('an existing session does not need another refresh', async () => {
  const { state, hydrate, calls } = fixture(async () => {}, { accessToken: 'existing' })
  await hydrate()
  assert.equal(state.isHydrated, true)
  assert.equal(calls(), 0)
})

test('expired sessions finish hydration so the login page can open', async () => {
  const { state, hydrate } = fixture(async () => {})
  await hydrate()
  assert.equal(state.isHydrated, true)
  assert.equal(state.accessToken, null)
})

test('network failures finish hydration instead of blocking application startup', async () => {
  const { state, hydrate } = fixture(async () => { throw new Error('offline') })
  await hydrate()
  assert.equal(state.isHydrated, true)
  assert.equal(state.accessToken, null)
  assert.equal(state.user, null)
})

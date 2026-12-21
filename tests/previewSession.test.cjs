const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

function fixture(initial = {}) {
  const state = {
    accessToken: null, user: null, isHydrated: false, ...initial,
    setSession(accessToken, user) { Object.assign(state, { accessToken, user }) },
    setHydrated(isHydrated) { state.isHydrated = isHydrated },
  }
  const exports = {}
  const dependencies = {
    '@/stores/authStore': { useAuthStore: { getState: () => state } },
    './data/users': {
      seedUsers: [{ id: 'demo', name: 'Demo User' }],
      toPublicUser: user => ({ ...user, profileComplete: true }),
    },
  }
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/mocks/previewSession.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText, { exports, require: name => dependencies[name] })
  return { state, start: exports.startPreviewSession }
}

test('local preview starts with a demo session on every fresh load', () => {
  for (let reload = 0; reload < 2; reload++) {
    const { state, start } = fixture()
    start()
    assert.equal(state.accessToken, 'access_demo')
    assert.equal(state.user.id, 'demo')
    assert.equal(state.user.isOwner, true)
    assert.equal(state.isHydrated, true)
  }
})

test('preview startup preserves an existing session', () => {
  const user = { id: 'existing-user' }
  const { state, start } = fixture({ accessToken: 'existing-token', user })
  start()
  assert.equal(state.accessToken, 'existing-token')
  assert.equal(state.user, user)
  assert.equal(state.isHydrated, true)
})

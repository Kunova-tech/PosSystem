const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

function fixture() {
  const calls = []
  let effect, resolve, reject, signal
  const pending = new Promise((ok, fail) => { resolve = ok; reject = fail })
  const dependencies = {
    react: { useEffect: callback => { effect = callback } },
    './authStore': { useAuthStore: select => select({ isHydrated: true, user: { id: 'demo' }, accessToken: 'access_demo' }) },
    './companyStore': { useCompanyStore: select => select({ setData: (...args) => calls.push(args) }) },
    '@/modules/core/identity/services/companyPickerService': {
      fetchCompanyPickerData: controllerSignal => { signal = controllerSignal; return pending },
    },
  }
  const exports = {}
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/stores/useCompanyBootstrap.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText, { exports, AbortController, require: name => dependencies[name] })
  exports.useCompanyBootstrap()
  const cleanup = effect()
  return { calls, resolve, reject, cleanup, signal }
}

test('company bootstrap loads the saved selection data without a sidebar', async () => {
  const f = fixture()
  assert.equal(f.calls[0][2], false)
  const companies = [{ value: '1', label: 'Restaurant' }]
  const groups = []
  f.resolve({ companies, groups })
  await new Promise(setImmediate)
  assert.equal(f.calls[1][0], companies)
  assert.equal(f.calls[1][1], groups)
})

test('failed company loading finishes initialization rather than leaving Loading forever', async () => {
  const f = fixture()
  f.reject(new Error('offline'))
  await new Promise(setImmediate)
  assert.equal(f.calls.length, 2)
  assert.equal(f.calls[1][0].length, 0)
  assert.equal(f.calls[1][1].length, 0)
  assert.equal(f.calls[1][2], undefined)
})

test('cancelled company loads cannot overwrite a newer session', async () => {
  const f = fixture()
  f.cleanup()
  assert.equal(f.signal.aborted, true)
  f.resolve({ companies: [{ value: 'old' }], groups: [] })
  await new Promise(setImmediate)
  assert.equal(f.calls.length, 1)
})

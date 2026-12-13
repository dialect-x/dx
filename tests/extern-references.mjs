import assert from 'node:assert/strict'

export function checkExternReferences(compile) {
  const module = new WebAssembly.Module(compile(`
    (import-fn echo "host" "echo" [extern/T] extern/T)
    (import-fn maybe "host" "maybe" [(Nullable extern/T)] (Nullable extern/T))
    (global (mut saved) (Nullable extern/T) (ref/null extern/T))
    (fn identity [(v extern/T)] extern/T v)
    (fn relay [(v extern/T)] extern/T (echo v))
    (fn store [(v (Nullable extern/T))] unit/T (global/set saved (maybe v)))
    (fn empty [] bool/T (ref/is-null (global/get saved)))
    (fn read [] extern/T (ref/require-non-null (global/get saved)))
    (fn first [(v extern/T)] (Nullable extern/T)
      (array/get (array/literal (Nullable extern/T) (ref/nullable v)) 0))`))
  const token = Object.freeze({})
  const seen = []
  const echo = value => { seen.push(value); return value }
  const load = host => new WebAssembly.Instance(module, {host}).exports
  const api = load({echo, maybe: echo})
  assert.equal(api.identity(token), token)
  assert.equal(api.first(token), token)
  assert.equal(api.relay(token), token)
  assert.equal(seen[0], token)
  assert.equal(api.empty(), 1)
  assert.throws(() => api.read(), WebAssembly.RuntimeError)
  api.store(token)
  assert.equal(api.empty(), 0)
  assert.equal(api.read(), token)
  api.store(null)
  assert.equal(seen[2], null)
  assert.equal(api.empty(), 1)
  assert.throws(() => api.identity(null), TypeError)
  const bad = load({echo: () => null, maybe: echo})
  assert.throws(() => bad.relay(token), TypeError)
}

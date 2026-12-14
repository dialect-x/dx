import assert from 'node:assert/strict'

/** Checks short-circuit evaluation and boolean operators through a standard namespace alias. */
export function checkBooleans(compile) {
  for (const expr of ['(b/&& false 1)', '(b/|| true 1)', '(b/! 0)']) {
    assert.throws(() => compile(`(import std/bool :as b) (fn f [] b/T ${expr})`), /bool\/T.*i32\/T/)
  }
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/bool :as b)
(fn same [(x b/T) (y b/T)] b/T (b/= x y))
(fn different [(x b/T) (y b/T)] b/T (b/!= x y))
(fn lazy [(x b/T)] b/T
  (b/&& (b/&&) (b/! (b/||)) (b/|| x (trap))))`))).exports
  for (const x of [0, 1, 7]) for (const y of [0, 1, -2]) {
    assert.equal(api.same(x, y), Number(Boolean(x) === Boolean(y)))
    assert.equal(api.different(x, y), Number(Boolean(x) !== Boolean(y)))
  }
  assert.equal(api.lazy(1), 1)
  assert.throws(() => api.lazy(0), WebAssembly.RuntimeError)
}

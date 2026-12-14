import assert from 'node:assert/strict'

/** Checks that unreachable handlers and conditional arms add no command imports. */
export async function checkKnownBranches(build) {
  const folded = build(`(import/fn missing "absent" "missing" [] unit/T)
(fn main [] unit/T (if/likely false (missing) (if true () (trap))))`)
  assert.deepEqual(folded, build('(fn main [] unit/T ())'))
  // Selecting a value still evaluates both operands, even with a literal condition.
  const eager = build(`(import/fn observe "host" "observe" [i32/T] i32/T)
(fn main [] unit/T
  (do
    (observe (select (observe 1) (observe 2) true))
    (if/unlikely true () (trap))))`)
  const events = []
  const {instance} = await WebAssembly.instantiate(eager, {host: {observe(x) { events.push(x); return x }}})
  instance.exports._start()
  assert.deepEqual(events, [1, 2, 1])

  // Successful propagation must evaluate its payload exactly once, including traps.
  for (const [result, constructor, extract] of [
    ['(o/T i32/T)', 'o/T Some', '(try/option VALUE)'],
    ['(r/T i32/T i32/T)', 'r/T Ok', '(try/result VALUE)'],
    ['(r/T i32/T i32/T)', 'r/T Ok', '(try/option VALUE :error (missing 0))'],
    ['(r/T i32/T i32/T)', 'r/T Ok', '(try/result VALUE :map-error (lambda [e] (missing (+ x e))))'],
  ]) {
    const program = value => `(import std/result :as r)
(import std/option :as o)
(import/fn missing "absent" "missing" [i32/T] i32/T)
(import/fn observe "host" "observe" [i32/T] i32/T)
(fn required [(x i32/T)] ${result}
  (let n ${value} (variant ${constructor} n)))
(fn main [] unit/T (do (required 42) ()))`
    const wrapper = extract.startsWith('(try/option') ? 'o/T Some' : '(r/T i32/T i32/T) Ok'
    for (const payload of ['(observe x)', '(i32/div (observe x) 0)']) {
      const wrapped = extract.replace('VALUE', `(variant ${wrapper} ${payload})`)
      const bytes = build(program(wrapped))
      assert.deepEqual(bytes, build(program(payload)), wrapped)
      const seen = []
      const {instance} = await WebAssembly.instantiate(bytes, {host: {observe(x) { seen.push(x); return x }}})
      if (payload.includes('i32/div')) assert.throws(() => instance.exports._start(), WebAssembly.RuntimeError)
      else instance.exports._start()
      assert.deepEqual(seen, [42])
    }
  }
}

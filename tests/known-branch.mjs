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

  {
    // A known failure cuts off the rest of a sequence or strict call.
    // Instantiate without the skipped import, even for a trapping fallback.
    const prefix = `(import std/result :as r)
(import std/option :as o)
(import/fn skipped "absent" "skipped" [i32/T] i32/T)
(import/fn observe "host" "observe" [i32/T] i32/T)`
    async function runFailure(body, expected, trap = false) {
      const seen = []
      const {instance} = await WebAssembly.instantiate(build(prefix + '\n' + body), {
        host: {observe(x) { seen.push(x); return x }},
      })
      if (trap) assert.throws(() => instance.exports._start(), WebAssembly.RuntimeError)
      else instance.exports._start()
      assert.deepEqual(seen, expected)
    }
    for (const [extract, expected, trap] of [
      ['(try/option (variant (o/T i32/T) None) :error (observe x))', [1, 42, 42]],
      ['(try/option (variant (o/T i32/T) None) :error (i32/div (observe x) 0))', [1, 42], true],
      ['(try/result (variant (r/T i32/T i32/T) Err (observe x)))', [1, 42, 42]],
      ['(try/result (variant (r/T i32/T i32/T) Err (observe 2)) :map-error (lambda [_] x))', [1, 2, 42]],
      [`(try/result (variant (r/T i32/T i32/T) Err (observe 2))
      :map-error (lambda [e] (observe (+ x e))))`, [1, 2, 44, 44]],
    ]) {
      await runFailure(`(fn required [(x i32/T)] (r/T bool/T i32/T)
  (let n (+ (observe 1) ${extract})
    (variant r/T Ok (= (skipped n) 0))))
(fn main [] unit/T
  (match (required 42)
    ((Err e) (do (observe e) ()))
    ((Ok _) (trap))))`, expected, trap)
    }
    await runFailure(`(fn combine [(a i32/T :default 0) (b i32/T :default 0) (c i32/T :default 0)] i32/T
  (skipped (+ a (+ b c))))
(fn required [] (o/T i32/T)
  (do
    (combine :b (observe 1) :a (try/option (variant (o/T i32/T) None)) :c (skipped 3))
    (variant o/T Some (skipped 4))))
(fn main [] unit/T (do (observe (o/value-or (required) 42)) ()))`, [1, 42])
    await runFailure(`(fn choose [(flag bool/T)] (o/T i32/T)
  (let n (if flag (skipped (try/option (variant (o/T i32/T) None))) 42)
    (variant o/T Some (observe n))))
(fn main [] unit/T
  (do
    (observe (o/value-or (choose true) 1))
    (observe (o/value-or (choose false) 2))
    ()))`, [1, 42, 42])
    await runFailure(`(fn main [] unit/T
  (do
    (observe (o/value-or (apply (lambda [] (o/T i32/T)
      (variant o/T Some (skipped (try/option (variant (o/T i32/T) None)))))) 42))
    (observe 43)
    ()))`, [42, 43])
  }
}

import assert from 'node:assert/strict'

/** Checks discarded values against empty commands and preserves observable evaluation order. */
export async function checkDiscard(build) {
  const empty = await build('(fn main [] unit/T ())')
  const unused = await build(`(import/fn missing "absent" "missing" [] i32/T)
(fn main [] unit/T
  (let/* [(x "never") (alias x) (callback (ref/func missing))]
    (do alias callback ())))`)
  assert.deepEqual(unused, empty)

  assert.deepEqual(await build(`(import/fn missing "absent" "missing" [] i32/T)
(fn main [] unit/T (let f (lambda [] i32/T (missing)) ()))`), empty)

  // Discarding a total expression can release the last read of a global.
  const arithmetic = await build(`(global n i32/T 41)
(fn main [] unit/T
  (let/* [(x (global/get n)) (y (+ (* x 2) 1)) (_ (i64/from-i32 y))]
    (do (! (< x y)) (f64// (f64/literal 1) (f64/literal 0)) ())))`)
  assert.deepEqual(arithmetic, empty)

  {
    const observe = '(import/fn observe "host" "observe" [i32/T] i32/T)\n'
    assert.deepEqual(await build(`(import/fn missing "absent" "missing" [i32/T] i32/T)
(fn main [] unit/T
  (do (array/literal (-> i32/T i32/T) missing (lambda [n] (missing n)))
    (array/literal byte-array/T (byte-array/literal) (byte-array/literal 42)) ()))`), empty)

    const effects = await build(observe + `(fn run [(n i32/T)] i32/T
  (do (array/literal byte-array/T
      (byte-array/literal (observe 1) (i32/div (observe 2) n))
      (byte-array/literal (observe 3)))
    (byte-array/length (byte-array/literal (observe 4) (observe 5)))))
(fn early [] i32/T
  (do (byte-array/literal (observe 6) (return 42) (observe 7)) 0))
(export "run" run)
(export "early" early)
(fn main [] unit/T ())`)
    const seen = []
    const {instance} = await WebAssembly.instantiate(effects, {
      host: {observe: n => { seen.push(n); return n }}
    })
    assert.equal(instance.exports.run(1), 2)
    assert.deepEqual(seen.splice(0), [1, 2, 3, 4, 5])
    assert.throws(() => instance.exports.run(0), WebAssembly.RuntimeError)
    assert.deepEqual(seen.splice(0), [1, 2])
    assert.equal(instance.exports.early(), 42)
    assert.deepEqual(seen, [6])
  }

  const nullable = await build(`(fn check [(xs (Nullable byte-array/T))] unit/T
  (let _ (ref/require-non-null xs) ()))
(export "check" check)
(fn main [] unit/T ())`)
  const checked = await WebAssembly.instantiate(nullable)
  assert.throws(() => checked.instance.exports.check(null), WebAssembly.RuntimeError)

  const guarded = await build(`(import/fn observe "host" "observe" [i32/T] i32/T)
(fn execute [(n i32/T) (x f64/T)] unit/T
  (let/* [(_ (+ (observe 1) (* 0 (i32/div 42 n))))
    (ignored (+ (observe 2) (i32/truncate-f64 x)))]
    (do (i32/count-ones (observe 3)) ())))
(export "execute" execute)
(fn main [] unit/T ())`)
  const calls = []
  const {execute} = (await WebAssembly.instantiate(guarded, {
    host: {observe: n => calls.push(n)}
  })).instance.exports
  execute(2, 4)
  assert.throws(() => execute(0, 4), WebAssembly.RuntimeError)
  assert.throws(() => execute(2, NaN), WebAssembly.RuntimeError)
  assert.deepEqual(calls, [1, 2, 3, 1, 1, 2])

  const effects = await build(`(import/fn observe "host" "observe" [i32/T] i32/T)
(tag failed [i32/T i32/T i32/T])
(fn execute [(n i32/T)] i32/T
  (let/* [(first (observe 1))
      (unused (lambda [] i32/T (+ first (observe 99))))
      (quotient (i32/div 42 n))
      (last (observe 2))]
    (try (throw failed 9 42 7)
      (catch failed [_ value _] value))))
(fn main [] unit/T ())
(export "execute" execute)`)
  const observed = []
  const effectApi = (await WebAssembly.instantiate(effects, {
    host: {observe: n => observed.push(n)}
  })).instance.exports
  assert.equal(effectApi.execute(1), 42)
  assert.throws(() => effectApi.execute(0), WebAssembly.RuntimeError)
  assert.deepEqual(observed, [1, 2, 1])

  // The inner lambda used to force a text capture in both environments.
  const nested = `(fn nested [(n i32/T)] i32/T
  (let/* [(dead "never")
      (outer (lambda [(x i32/T)] i32/T
          (let inner (lambda [] i32/T
              (if false (text/code-unit-length dead) (+ n x)))
            (inner))))]
    (outer 2)))
(fn main [] unit/T ())
(export "nested" nested)`
  const trimmed = await build(nested)
  assert.deepEqual(trimmed, await build(nested.replace('(dead "never")', '')
    .replace('(if false (text/code-unit-length dead) (+ n x))', '(+ n x)')))
  assert.equal((await WebAssembly.instantiate(trimmed)).instance.exports.nested(40), 42)

  // A closure keeps its original declaration even after the name is rebound.
  const shadow = await build(`(import/fn missing "absent" "missing" [] i32/T)
(fn read [(n i32/T)] i32/T
  (let/* [
    (x (+ 1 n))
    (alias x)
    (get-x (lambda [] i32/T alias))
    (x (lambda [] i32/T (missing)))]
    (do x (get-x))))
(export "read" read)
(fn main [] unit/T ())`)
  assert.equal((await WebAssembly.instantiate(shadow)).instance.exports.read(41), 42)
}

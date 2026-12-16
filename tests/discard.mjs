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

  await checkDiscardedBranches(build)
}

async function checkDiscardedBranches(build) {
  const observe = '(import/fn observe "host" "observe" [i32/T] i32/T)\n'
  const mixed = await build(observe + `(global dead i32/T 10)
(fn main [] unit/T
  (do (+ (observe 1) (* 2 (global/get dead))) ()))`)
  assert.deepEqual(mixed, await build(observe + '(fn main [] unit/T (do (observe 1) ()))'))

  for (const expr of [
    '(do (observe 1) (+ 2 (global/get dead)))',
    '(let/* [\n    (x (global/get dead))\n    (y (observe 1))]\n    (* x y))',
    '(+ (do (observe 1) (global/get dead)) 2)',
  ]) {
    assert.deepEqual(await build(observe + `(global dead i32/T 10)
(fn main [] unit/T (do ${expr} ()))`), mixed)
  }

  const deadBranch = await build(observe + `(global dead i32/T 10)
(fn main [] unit/T
  (let v (global/get dead)
    (do (if/likely (> (observe 1) v) (+ v 2) (do v (* v 3))) ())))`)
  assert.deepEqual(deadBranch, mixed)

  const pureNested = await build(`(global dead i32/T 10)
(fn main [] unit/T
  (let v (global/get dead)
    (do (if (> v 2) (if (< v 9) (* v 2) 1) (+ 1 v)) ())))`)
  assert.deepEqual(pureNested, await build('(fn main [] unit/T ())'))

  // The inner arms disappear.
  // Their condition still belongs to the outer arm.
  const gated = expr => build(observe + `(global dead i32/T 10)
(fn gated [(n i32/T)] i32/T
  (do
    (if (> n 0) 0 ${expr})
    (observe 7)))
(export "gated" gated)
(fn main [] unit/T ())`)
  const gatedBytes = await gated(`(if/likely (> (i32/div (observe 42) n) 0)
      (global/get dead) (* n 2))`)
  assert.deepEqual(gatedBytes, await gated('(i32/div (observe 42) n)'))
  const gatedTrace = []
  const gatedApi = (await WebAssembly.instantiate(gatedBytes, {
    host: {observe: n => { gatedTrace.push(n); return n }}
  })).instance.exports
  assert.equal(gatedApi.gated(1), 7)
  assert.equal(gatedApi.gated(-1), 7)
  assert.throws(() => gatedApi.gated(0), WebAssembly.RuntimeError)
  assert.deepEqual(gatedTrace, [7, 42, 7, 42])

  const selection = await build(observe + `(global dead i32/T 10)
(fn decide [(n i32/T)] i32/T
  (do
    (if/likely (> (observe n) 0)
      (+ (global/get dead) (observe 11))
      (* (observe 22) (i32/div 42 n)))
    (if/unlikely (= n 1) (return (observe 33)) (global/get dead))
    (observe 44)))
(export "select" decide)
(fn main [] unit/T ())`)
  const selectionModule = new WebAssembly.Module(selection)
  const hints = WebAssembly.Module.customSections(selectionModule, 'metadata.code.branch_hint')
  assert.equal(hints.length, 1)
  // Two hints on the surviving if instructions, one likely and one unlikely.
  const hintBytes = new Uint8Array(hints[0])
  assert.equal(hintBytes[2], 2)
  assert.equal(hintBytes[5], 1)
  assert.equal(hintBytes[8], 0)
  const traceSelection = []
  const {select} = new WebAssembly.Instance(selectionModule, {
    host: {observe: n => { traceSelection.push(n); return n }}
  }).exports
  assert.equal(select(1), 33)
  assert.equal(select(2), 44)
  assert.equal(select(-1), 44)
  assert.throws(() => select(0), WebAssembly.RuntimeError)
  assert.deepEqual(traceSelection, [1, 11, 33, 2, 11, 44, -1, 22, 44, 0, 22])

  const nestedEffects = await build(observe + `(global (mut total) i32/T 0)
(fn run [(n i32/T)] i32/T
  (do
    (let v (observe 1)
      (do
        (global/set total (+ v 40))
        (+ (observe 2) (i32/div (global/get total) n))))
    (do (observe 3) (return (global/get total)))
    (observe 4)))
(export "run" run)
(fn main [] unit/T ())`)
  const nestedEvents = []
  const {run} = (await WebAssembly.instantiate(nestedEffects, {
    host: {observe: n => { nestedEvents.push(n); return n }}
  })).instance.exports
  assert.throws(() => run(0), WebAssembly.RuntimeError)
  assert.deepEqual(nestedEvents, [1, 2])
  nestedEvents.length = 0
  assert.equal(run(1), 41)
  assert.deepEqual(nestedEvents, [1, 2, 3])

  const ordered = await build(observe + `(global dead i32/T 99)
(fn execute [] i32/T
  (let/* [
    (x (global/get dead))
    (ignored (+ (* x (observe 1)) (- (observe 2) x)))
    (_ (i32/count-ones (+ x (observe 3))))]
    (+ (+ (observe 4) x) (+ (return (observe 5)) (observe 6)))))
(export "execute" execute)
(fn main [] unit/T ())`)
  const visits = []
  const orderedApi = (await WebAssembly.instantiate(ordered, {
    host: {observe: n => { visits.push(n); return n }}
  })).instance.exports
  assert.equal(orderedApi.execute(), 5)
  assert.deepEqual(visits, [1, 2, 3, 4, 5])
}

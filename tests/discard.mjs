import assert from 'node:assert/strict'

/** Checks discarded values against empty commands and preserves observable evaluation order. */
export async function checkDiscard(build) {
  const empty = await build('(fn main [] unit/T ())')
  const unused = await build(`(import/fn missing "absent" "missing" [] i32/T)
(fn main [] unit/T
  (let/* [
    (x "never")
    (alias x)
    (callback (ref/func missing))]
    (do alias callback ())))`)
  assert.deepEqual(unused, empty)

  assert.deepEqual(await build(`(import/fn missing "absent" "missing" [] i32/T)
(fn main [] unit/T (let f (lambda [] i32/T (missing)) ()))`), empty)

  // Discarding a total expression can release the last read of a global.
  const arithmetic = await build(`(global n i32/T 41)
(fn main [] unit/T
  (let/* [
    (x (global/get n))
    (y (+ (* x 2) 1))
    (_ (i64/from-i32 y))]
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
  (let/* [
    (_ (+ (observe 1) (* 0 (i32/div 42 n))))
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
  (let/* [
    (first (observe 1))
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
  (let/* [
    (dead "never")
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

/** Checks that unused trait views and collection imports leave the command unchanged. */
export async function checkTraitReachability(build) {
  const empty = await build('(fn main [] unit/T ())')
  // An unused packing specialization must not root its host callback.
  assert.deepEqual(await build(`(trait Source (type Item) (read [Self] Item))
(trait/view IntSource :of (Source (Item i32/T)) :pack pack)
(import/fn missing "absent" "read" [i32/T] i32/T)
(fn read [(x i32/T)] i32/T (missing x))
(impl Source i32/T (type Item i32/T) (read read))
(fn unused [] IntSource (pack 42))
(fn main [] unit/T ())`), empty)
  // Keep the boolean view live and remove only the integer specialization.
  const view = `(trait Source (type Item) (read [Self] Item))
(trait/view (View E) :of (Source (Item E)) :pack pack)
(fn flag [(x bool/T)] bool/T x)
(impl Source bool/T (type Item bool/T) (read flag))
(fn main [] unit/T (if (method Source read (pack true)) () (trap)))`
  const bytes = await build(view)
  assert.deepEqual(await build(view + `
(import/fn missing "absent" "read" [i32/T] i32/T)
(fn read [(x i32/T)] i32/T (missing x))
(impl Source i32/T (type Item i32/T) (read read))
(fn unused [] (View i32/T) (pack 42))`), bytes)
  new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports._start()
  // Importing collection traits also loads their implementations and dependencies.
  for (const name of ['default', 'fold', 'glob :as pattern', 'semver :as version', 'lookup']) {
    assert.deepEqual(await build(`(import std/${name})\n(fn main [] unit/T ())`), empty, name)
  }
  const direct = `(import std/lookup)
(import std/option)
(import std/pair)
(fn main [] unit/T
  (let entries (array/literal _ (pair/make 1 42))
    (match (lookup/get entries 1) ((Some 42) ()) (_ (trap)))))`
  const plain = await build(direct)
  assert.deepEqual(await build(direct + `
(fn unused [(entries (array/T (pair/T i32/T i32/T)))] (option/T i32/T)
  (lookup/get (array/literal _ (lookup/of entries)) 1))`), plain)
  new WebAssembly.Instance(new WebAssembly.Module(plain)).exports._start()
}

/** Checks the effects and traps that survive discarded calls and constructors. */
export async function checkDiscardedCalls(build, {compareElision = false} = {}) {
  const observe = '(import/fn observe "host" "observe" [i32/T] i32/T)\n'
  const empty = await build('(fn main [] unit/T ())')
  async function checkPure(source) {
    const bytes = await build(source)
    if (compareElision) assert.deepEqual(bytes, empty)
    const {instance} = await WebAssembly.instantiate(bytes)
    instance.exports._start()
  }

  {
    const inc = '(fn inc [(x i32/T)] i32/T (+ x 1))\n'
    assert.deepEqual(await build(inc + '(fn main [] unit/T (do (inc 41) ()))'), empty)
    const helpers = inc + `(fn sum [(x i32/T) (y i32/T) (z i32/T)] i32/T
  (+ (inc x) (+ y z)))
`
    const body = `(fn run [(n i32/T)] unit/T
  (do (sum (inc (observe 1)) (i32/div (observe 2) n) (observe 3)) ()))
(export "run" run)
(fn main [] unit/T ())`
    const actual = await build(observe + helpers + body)
    if (compareElision) {
      const expected = await build(observe + body.replace('(sum (inc (observe 1))', '(do (observe 1)'))
      assert.deepEqual(actual, expected)
    }
    const seen = []
    const host = {observe: n => { seen.push(n); return n }}
    const {instance} = await WebAssembly.instantiate(actual, {host})
    instance.exports.run(1)
    assert.deepEqual(seen.splice(0), [1, 2, 3])
    assert.throws(() => instance.exports.run(0), WebAssembly.RuntimeError)
    assert.deepEqual(seen.splice(0), [1, 2])

    const live = await build(observe + inc + `(global (mut count) i32/T 0)
(fn tick [(x i32/T)] i32/T (do (global/set count (observe x)) x))
(fn answer [] i32/T
  (let n (inc 40)
    (do (inc 0) (tick n) (inc (global/get count)))))
(export "answer" answer)
(export "increment" inc)
(fn main [] unit/T ())`)
    const api = (await WebAssembly.instantiate(live, {host})).instance.exports
    assert.equal(api.answer(), 42)
    assert.deepEqual(seen, [41])
    assert.equal(api.increment(6), 7)
  }
  {
    const twice = '(fn twice [(n i32/T)] i32/T (let t (+ n 1) (+ t t)))\n'
    await checkPure(twice + '(fn main [] unit/T (do (twice 20) ()))')
    await checkPure(twice + `(fn step [(n i32/T)] i32/T
  (let/* [
    (x (twice n))
    (y (+ x 1))]
    (do (twice y) (if (< x 0) (return x) y))))
(fn main [] unit/T (do (step 20) ()))`)
    const captured = `(fn main [] unit/T
  (let offset 2
    (let add (lambda [(x i32/T)] (+ x offset))
      (do (add 40) (add 41) ()))))`
    await checkPure(captured)
    const withEffects = captured.replace('offset 2', 'offset (observe 2)')
      .replace('(add 40)', '(add (observe 40))')
    const traced = await build(observe + withEffects)
    if (compareElision) assert.deepEqual(traced,
      await build(observe + '(fn main [] unit/T (do (observe 2) (observe 40) ()))'))
    const events = []
    const command = await WebAssembly.instantiate(traced, {host: {observe: n => { events.push(n); return n }}})
    command.instance.exports._start()
    assert.deepEqual(events, [2, 40])

    // The lambda's frame is private but its captured array is shared.
    const effects = await build(observe + twice + `(global (mut total) i32/T 0)
(fn update [(n i32/T)] i32/T
  (let/* [
    (unused (observe 1))
    (q (i32/div 42 n))]
    (do (global/set total q) (observe 2) (return 0))))
(fn run [(n i32/T)] i32/T
  (let/* [
    (cell (array/literal i32/T 0))
    (write (lambda [(v i32/T)] (do (array/set cell 0 v) 0)))]
    (do (update n) (write 1) (write (twice 20))
      (+ (global/get total) (array/get cell 0)))))
(export "run" run)
(fn main [] unit/T ())`)
    const seen = []
    const {instance} = await WebAssembly.instantiate(effects, {
      host: {observe: n => { seen.push(n); return n }}
    })
    assert.equal(instance.exports.run(2), 63)
    assert.deepEqual(seen.splice(0), [1, 2])
    assert.throws(() => instance.exports.run(0), WebAssembly.RuntimeError)
    assert.deepEqual(seen, [1])
  }
  {
    const point = '(struct Point [(x i32/T) (y i32/T)])\n'
    const choice = '(enum Choice (One i32/T) (Other))\n'
    await checkPure(point + '(fn main [] unit/T (do (new Point 40 2) ()))')
    await checkPure(choice + '(fn main [] unit/T (do (variant Choice One 42) ()))')
    await checkPure(point + choice + `(fn box [(x i32/T)] Point (new Point {y 2 x x}))
(fn main [] unit/T
  (let unused (box 40)
    (do (new Point {y 1 x 2}) (variant Choice Other) ())))`)
    const entry = `(export "run" run)
(fn main [] unit/T ())`
    const effects = await build(observe + point + choice + `(fn run [(n i32/T)] i32/T
  (do (new Point {y (observe 1) x (observe 2)})
    (variant Choice One (i32/div (observe 3) n))
    (new Point (observe 4) (return 42))
    (observe 5)))
` + entry)
    if (compareElision) {
      const expected = await build(observe + `(fn run [(n i32/T)] i32/T
  (do (observe 1) (observe 2) (i32/div (observe 3) n)
    (observe 4) (return 42)))
` + entry)
      assert.deepEqual(effects, expected)
    }
    const seen = []
    const {instance} = await WebAssembly.instantiate(effects, {
      host: {observe: n => { seen.push(n); return n }}
    })
    assert.equal(instance.exports.run(1), 42)
    assert.deepEqual(seen.splice(0), [1, 2, 3, 4])
    assert.throws(() => instance.exports.run(0), WebAssembly.RuntimeError)
    assert.deepEqual(seen, [1, 2, 3])

    const identity = await build(point + choice + `(fn run [] bool/T
  (let/* [
    (a (new Point 1 2))
    (b (new Point 1 2))
    (x (variant Choice Other))
    (y (variant Choice Other))]
    (and (ref/same a a) (! (ref/same a b)) (ref/same x x) (! (ref/same x y)))))
` + entry)
    assert.equal((await WebAssembly.instantiate(identity)).instance.exports.run(), 1)
  }
}

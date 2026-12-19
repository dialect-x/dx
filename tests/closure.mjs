import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

async function traceFixture(build, name, events) {
  const path = new URL(`./fixtures/closure-${name}.dx`, import.meta.url)
  const bytes = await build(readFileSync(path, 'utf8'))
  const {instance} = await WebAssembly.instantiate(bytes, {
    host: {trace(n) { events.push(n); return n }}
  })
  return instance.exports
}

/** Checks closure identity, capture order and the destination of local returns. */
export async function checkClosures(build) {
  {
    const direct = `(import/fn log "host" "log" [i32/T] unit/T)
(fn inc [(n i32/T)] i32/T (+ n 1))
(fn answer [] i32/T (do (log 1) (inc 41)))
(export "answer" answer)
(fn main [] unit/T ())`
    const baseline = await build(direct)
    for (const body of [
      '(let f (do (log 1) inc) (f 41))',
      '(let f (let g inc (do (log 1) g)) (apply f 41))',
      '(apply (do (log 1) inc) 41)',
      '(apply (lambda [f] (f 41)) (do (log 1) inc))'
    ]) {
      const bytes = await build(direct.replace('(do (log 1) (inc 41))', body))
      assert.deepEqual(bytes, baseline, body)
      const log = []
      const {instance} = await WebAssembly.instantiate(bytes, {host: {log: n => log.push(n)}})
      assert.equal(instance.exports.answer(), 42)
      assert.deepEqual(log, [1], body)
    }

    const events = []
    const api = await traceFixture(build, 'target', events)
    assert.equal(api.repeated(), 42)
    assert.deepEqual(events.splice(0), [1, 2, 3, 40])
    assert.equal(api.selected(1), 42)
    assert.equal(api.selected(0), 42)
    assert.deepEqual(events.splice(0), [4, 5, 41, 4, 6, 41])
    assert.equal(api.stop(1), 42)
    assert.throws(() => api.stop(0), WebAssembly.RuntimeError)
    assert.deepEqual(events.splice(0), [7, 7])
    assert.equal(api.stop(2), 1)
    assert.deepEqual(events.splice(0), [7, 0])
    assert.equal(api.leave(), 42)
    assert.deepEqual(events.splice(0), [8, 42])
    assert.equal(api.use(), 42)
    assert.deepEqual(events, [9, 11, 41])
  }

  {
    const repeated = `(fn answer [] i32/T
  (let inc (lambda [(x i32/T)] (+ x 1)) (inc (apply inc 40))))
(export "answer" answer)
(fn main [] unit/T ())`
    const shared = await build(repeated)
    const direct = await build(`(fn answer [] i32/T (inc (inc 40)))
(export "answer" answer)
(fn main [] unit/T ())
(fn inc [(x i32/T)] i32/T (+ x 1))`)
    assert.deepEqual(shared, direct)
    for (const module of [shared, direct]) {
      assert.equal((await WebAssembly.instantiate(module)).instance.exports.answer(), 42)
    }
  }

  {
    const prefix = `(fn/private bump [(x i32/T)] i32/T (+ x 1))
(fn/private twice [(x i32/T) (f (-> i32/T i32/T))] i32/T (f (f x)))
(export "run" run)
(fn main [] unit/T ())`
    const repeated = await build(prefix + `
(fn run [(x i32/T)] i32/T (+ (twice x bump) (twice :f bump :x (+ x 1))))`)
    assert.equal((await WebAssembly.instantiate(repeated)).instance.exports.run(10), 25)

    // Both forwarders see bump before a later call changes the right one.
    const divergent = await build(prefix + `
(fn/private dec [(x i32/T)] i32/T (- x 1))
(fn/private left [(x i32/T) (f (-> i32/T i32/T))] i32/T (twice x f))
(fn/private right [(x i32/T) (f (-> i32/T i32/T))] i32/T (let alias f (twice :f alias :x x)))
(fn/private late [(x i32/T)] i32/T (right x dec))
(fn/private later [(x i32/T)] i32/T (late x))
(fn run [(x i32/T)] i32/T (+ (+ (left x bump) (right x bump)) (later x)))`)
    assert.equal((await WebAssembly.instantiate(divergent)).instance.exports.run(10), 32)
  }

  {
    const captured = await build(`(fn answer [(offset i32/T)] i32/T
  (let add (lambda [(x i32/T)] (+ x offset)) (add (add 40))))
(export "answer" answer)
(fn main [] unit/T ())`)
    const lifted = await build(`(fn answer [(offset i32/T)] i32/T
  (add offset (add offset 40)))
(export "answer" answer)
(fn main [] unit/T ())
(fn add [(offset i32/T) (x i32/T)] i32/T (+ x offset))`)
    assert.deepEqual(captured, lifted)
    for (const module of [captured, lifted]) {
      assert.equal((await WebAssembly.instantiate(module)).instance.exports.answer(1), 42)
    }

    const events = []
    const api = await traceFixture(build, 'capture', events)
    assert.notEqual(api.named(), api.named())
    assert.deepEqual(events.splice(0), [42, 42])
    assert.equal(api.reordered(1), 42)
    assert.equal(api.reordered(-1), 40)
    assert.deepEqual(events.splice(0), [2, 39, 41, 2, 39, 41])
    assert.equal(api.changing(1), 1)
    assert.equal(api.changing(100_000), -99_998)
    assert.equal(api.advance(1), 12)
    assert.equal(api.advance(16), 42)
    assert.deepEqual(events.splice(0), [1, 10, 11, 12, 16, 10, 26, 42])
    assert.equal(api.changed(0), 30)
    assert.equal(api.changed(2), 42)
    assert.equal(api.alias(10), 42)
    assert.equal(api['nested-steps'](5), 45)
    assert.equal(api['nested-steps'](4), 30)
    assert.equal(api.swapped(40), 42)
    assert.equal(api.swapped(7), 9)
    assert.deepEqual(events.splice(0), [11, 12, 20, 30])
    assert.equal(api.distinct(0), 42)
    assert.equal(api.distinct(1), 39)
    assert.deepEqual(events.splice(0), [2, 5, 2, 5])
    assert.equal(api.shadow(), 42)
    assert.deepEqual(events.splice(0), [5, 4, 39, 1])
    assert.equal(api.nested(1), 42)
    assert.equal(api.inside(), 42)
    assert.equal(api.mutable(), 42)
    assert.equal(api.via(), 42)
    assert.equal(api.stop(7), 42)
    assert.deepEqual(events, [2, 1, 2, 10])
  }

  {
    const local = `(fn answer [] i32/T
  (let x 41 (+ x 1)))
(export "answer" answer)
(fn main [] unit/T ())`
    const expected = await build(local)
    for (const body of [
      '(apply (lambda [x] (+ x 1)) 41)',
      '(apply (as (-> _ i32/T) (lambda [x] (+ x 1))) 41)',
      '(let (add (-> _ i32/T)) (lambda [x] (+ x 1)) (add 41))',
      '(let (add (-> _ _)) (lambda [x] (+ x 1)) (apply add 41))',
      '(let add (lambda [x] (+ x 1)) (add 41))',
      `(let/* [
    (add (lambda [x] (+ x 1)))
    (run add)]
    (run 41))`,
      `(let/* [
    (add (lambda [x] (+ x 1)))
    ((run (-> _ _)) add)]
    (run 41))`,
      `(let/* [
    (add (lambda [x] (+ x 1)))
    ((pass (-> _ i32/T)) add)
    ((run (-> i32/T _)) pass)]
    (apply run 41))`,
      `(let/* [
    (add (lambda [(x i32/T)] (+ x 1)))
    (pass add)
    (run pass)]
    (apply run 41))`,
      `(let/* [
    ((add (-> _ _)) (lambda [x] (+ x 1)))
    (pass add)
    (run pass)]
    (apply run 41))`,
      '(let add (lambda [(x _)] (+ x 1)) (apply add 41))',
      '(let add (lambda [(x i32/T)] (+ x 1)) (add 41))',
      '(let (add (-> i32/T i32/T)) (lambda [x] (+ x 1)) (apply add 41))'
    ]) {
      const bytes = await build(local.replace('(let x 41 (+ x 1))', body))
      assert.deepEqual(bytes, expected, body)
      assert.equal((await WebAssembly.instantiate(bytes)).instance.exports.answer(), 42, body)
    }
  }

  {
    const calls = []
    const api = await traceFixture(build, 'local', calls)
    assert.equal(api.guarded(1), 42)
    assert.equal(api.shadow(40), 42)
    assert.equal(api.run(), 42)
    assert.equal(api.captures(1), 42)
    assert.equal(api.mixed(), 42)
    assert.equal(api.aliased(), 42)
    assert.equal(api.handled(), 42)
    assert.equal(api.ordered(), 42)
    assert.deepEqual(calls.splice(0), [40, 41, 1, 2, 39])
    assert.equal(api.multiple(), 42)
    assert.equal(api.absent(), 42)
    assert.equal(api.recur(100000), 42)
    assert.equal(api.inferred(), 42)
    assert.deepEqual(calls.splice(0), [1, 2, 39, 42])
    assert.equal(api.effects(), 42)
    assert.deepEqual(calls.splice(0), [1, 40, 41])
    assert.equal(api['via-callback'](), 42)
    assert.deepEqual(calls.splice(0), [39, 2, 1, 2, 41])
    assert.equal(api['via-alias'](), 42)
    assert.deepEqual(calls.splice(0), [40, 2, 2, 42])
    assert.equal(api['inferred-delay'](), 42)
    assert.equal(api['inferred-exit'](), 42)
    assert.deepEqual(calls.splice(0), [10, 30, 31, 41, 42])
    assert.equal(api.delayed(), 42)
    assert.equal(api.early(), 42)
    assert.equal(api.replaced(), 42)
    assert.equal(api.repeated(), 42)
    assert.deepEqual(calls, [10, 30, 31, 41, 42, 2, 1, 41, 42])
  }

  {
    // The lambda body has a local return target.
    // Its arguments still exit their caller, even when that caller is itself an immediate lambda.
    const calls = []
    const inlineApi = await traceFixture(build, 'immediate', calls)
    assert.equal(inlineApi.nested(20), 42)
    assert.equal(inlineApi.exit(41), 42)
    assert.equal(inlineApi.absent(), 42)
    assert.equal(inlineApi.fail(), 42)
    assert.equal(inlineApi.propagate(), 42)
    assert.equal(inlineApi.recur(100000), 42)
    assert.equal(inlineApi.escape(40), 42)
    assert.equal(inlineApi.effects(), 42)
    assert.throws(() => inlineApi.stop(), WebAssembly.RuntimeError)
    assert.deepEqual(calls, [1, 42, 3, 42, 4])
  }

  const constructed = `(enum (Choice A) (Left A) (Empty))
(fn answer [] i32/T
  (match (apply (variant/fn Choice Left) 42) ((Left n) n) ((Empty) 0)))
(export "answer" answer)
(fn main [] unit/T ())`
  const immediate = await build(constructed)
  assert.deepEqual(immediate, await build(constructed.replace(
    '(apply (variant/fn Choice Left) 42)', '(variant Choice Left 42)')))
  const {instance: choice} = await WebAssembly.instantiate(immediate)
  assert.equal(choice.exports.answer(), 42)

  const bound = await build(constructed.replace(
    '(apply (variant/fn Choice Left) 42)', '(let left (variant/fn (Choice i32/T) Left) (left 42))'))
  assert.deepEqual(bound, immediate)
  assert.equal((await WebAssembly.instantiate(bound)).instance.exports.answer(), 42)

  const native = `(fn (identity A) [(x A)] A x)
(fn invoke [(b bool/T)] bool/T (apply (ref/func identity) b))
(fn address [] (FnRef bool/T bool/T) (ref/func identity))
(export "invoke" invoke)
(export "address" address)
(fn main [] unit/T ())`
  const inferred = await build(native)
  assert.deepEqual(inferred, await build(native.replace('(ref/func identity)',
    '(as (FnRef bool/T bool/T) (ref/func identity))')))
  const {instance: flags} = await WebAssembly.instantiate(inferred)
  for (const fn of [flags.exports.invoke, flags.exports.address()]) {
    assert.equal(fn(0), 0)
    assert.equal(fn(7), 1)
  }

  const direct = `(fn live [(x bool/T)] i32/T (if x 42 0))
(fn main [] unit/T (do (live true) ()))`
  const taking = direct + '\n(fn address [] (FnRef bool/T i32/T) (ref/func live))'
  assert.deepEqual(await build(taking), await build(direct))
  const escaped = await WebAssembly.instantiate(await build(taking + '\n(export "address" address)'))
  const callback = escaped.instance.exports.address()
  assert.equal(callback(2), 42)
  assert.equal(callback(0), 0)
}

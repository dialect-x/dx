import assert from 'node:assert/strict'

/** Checks that unreachable handlers and conditional arms add no command imports. */
export async function checkKnownBranches(build) {
  const folded = await build(`(import/fn missing "absent" "missing" [] unit/T)
(fn main [] unit/T (if/likely false (missing) (if true () (trap))))`)
  assert.deepEqual(folded, await build('(fn main [] unit/T ())'))
  const choose = expression => build(`(import std/pair)
(fn choose [(flag bool/T)] i32/T
  (let [a b] ${expression} (+ a b)))
(export "choose" choose)
(fn main [] unit/T ())`)
  const yes = '(pair/make 40 2)'
  const no = '(pair/make 10 3)'
  const matches = [
    await choose(`(match flag (false ${no}) (true ${yes}))`),
    await choose(`(match flag (true ${yes}) (false ${no}))`),
  ]
  for (const bytes of matches) {
    const selected = (await WebAssembly.instantiate(bytes)).instance.exports.choose
    assert.equal(selected(-1), 42)
    assert.equal(selected(0), 13)
  }
  {
    const direct = await choose(`(if flag ${yes} ${no})`)
    for (const bytes of matches) assert.deepEqual(bytes, direct)
    assert.deepEqual(await choose(`(match flag (true :when true ${yes}) (false ${no}) (_ ${no}))`), direct)
    assert.deepEqual(await choose(`(match flag (true :when (! false) ${yes}) (false ${no}) (_ ${no}))`), direct)
    assert.deepEqual(await choose(`(match flag (_ :when (! true) ${no}) (_ ${yes}))`), await choose(`(do flag ${yes})`))
    assert.deepEqual(await choose(`(match flag (_ :when false ${no}) (_ ${yes}))`), await choose(`(do flag ${yes})`))
    assert.deepEqual(await build(`(import/fn missing "absent" "missing" [] unit/T)
(fn main [] unit/T (match false (true (missing)) (false ())))`), folded)
  }

  // Guards still require a pattern match and the subject is evaluated exactly once.
  const guarded = await build(`(import std/pair)
(import/fn missing "absent" "missing" [] i32/T)
(import/fn mark "host" "mark" [i32/T] i32/T)
(fn choose [(n i32/T)] i32/T
  (match (mark n)
    (0 :when false (missing))
    (1 :when true 41)
    (2 :when (= (mark 20) 0) 42)
    ((:as _ x) :when true (+ x 3))
    (_ (missing))))
(export "choose" choose)
(fn pair-case [(input i32/T)] i32/T
  (let [x y] (match (mark input)
    (0 :when (do (mark 10) false) (pair/make (missing) 1))
    ((:as _ n) :when (let abort (= n 2) (do (mark 11) (if abort (return (mark 12)) ()) true))
      (pair/make (mark n) 2))
    (_ (pair/make 3 (missing))))
    (+ x y)))
(export "pair-case" pair-case)
(fn single [] i32/T
  (match (mark 40) (_ :when (do (mark 41) false) (missing)) (_ 42)))
(export "single" single)
(fn negated [(n i32/T)] i32/T
  (match (mark n)
    (0 :when (! (do (mark 51) true)) (missing))
    (_ :when (do (mark 52) (bool/! (do (if (= n 2) (return (mark 53)) ()) false))) (mark 54))
    (_ (missing))))
(export "negated" negated)
(fn logic [(n i32/T)] i32/T
  (match (mark n)
    (_ :when (and (= (mark 61) n) (do (mark 62) false)) (missing))
    (_ :when (or (= n 1) (do (mark 63) true)) (mark 64))
    (_ (missing))))
(export "logic" logic)
(fn discarded [(abort bool/T)] i32/T
  (do
    (if (do (mark 71) (if abort (return (mark 72)) ()) false) (missing) (mark 73))
    (mark 74)))
(export "discarded" discarded)
(fn risky [(n i32/T)] i32/T
  (match n (_ :when (and (= (i32// 7 n) 1) false) (missing)) (_ 42)))
(export "risky" risky)
(fn main [] unit/T (match (mark 30) (_ :when true (do (mark 31) ())) (_ (do (missing) ()))))`)
  const observedGuards = []
  const {instance: guardedMatch} = await WebAssembly.instantiate(guarded, {
    host: {mark(n) { observedGuards.push(n); return n }},
  })
  assert.deepEqual([0, 1, 2, 3].map(n => guardedMatch.exports.choose(n)), [3, 41, 5, 6])
  guardedMatch.exports._start()
  assert.deepEqual(observedGuards, [0, 1, 2, 20, 3, 30, 31])
  observedGuards.length = 0
  assert.equal(guardedMatch.exports.single(), 42)
  assert.deepEqual([0, 1, 2].map(n => guardedMatch.exports['pair-case'](n)), [2, 3, 12])
  assert.deepEqual(observedGuards, [40, 41, 0, 10, 11, 0, 1, 11, 1, 2, 11, 12])
  observedGuards.length = 0
  assert.deepEqual([0, 1, 2].map(n => guardedMatch.exports.negated(n)), [54, 54, 53])
  assert.deepEqual(observedGuards, [0, 51, 52, 54, 1, 52, 54, 2, 52, 53])
  observedGuards.length = 0
  assert.deepEqual([1, 61].map(n => guardedMatch.exports.logic(n)), [64, 64])
  assert.deepEqual(observedGuards, [1, 61, 64, 61, 61, 62, 63, 64])
  observedGuards.length = 0
  assert.deepEqual([0, 1].map(flag => guardedMatch.exports.discarded(flag)), [74, 72])
  assert.deepEqual(observedGuards, [71, 73, 74, 71, 72])
  assert.equal(guardedMatch.exports.risky(7), 42)
  assert.throws(() => guardedMatch.exports.risky(0), WebAssembly.RuntimeError)

  // The host supplies only the reachable prefix, even through a local callback.
  const logical = await build(`(import/fn observe "host" "observe" [i32/T] bool/T)
(import/fn missing "absent" "missing" [] bool/T)
(fn first [] bool/T :effects [observe] (and (observe 1) false (missing)))
(fn second [] bool/T :effects [observe] (or (observe 2) true (missing)))
(fn early [] i32/T :effects [observe] (if (or (observe 3) (return 7) (missing)) 4 5))
(fn capture [(input bool/T)] bool/T
  (let/* [
    (v (observe 4))
    (f (lambda [(x bool/T)] (and x false v)))]
    (or (f input) (f true))))
(fn risky [(x i32/T)] bool/T (and (= (i32// 42 x) 1) false (missing)))
(fn negated [(flag bool/T)] bool/T :effects [observe]
  (or flag (! (do (observe 5) false)) (missing)))
(fn nested [(flag bool/T)] bool/T :effects [observe]
  (and (and flag (do (observe 6) false)) (missing)))
(fn setup [(x i32/T)] bool/T :effects []
  (and (let q (i32// 9 x) false) (missing)))
(fn main [] unit/T :effects [] (while (and false (missing)) (trap)))
(export "negated" negated)
(export "nested" nested)
(export "setup" setup)
(export "first" first)
(export "second" second)
(export "early" early)
(export "capture" capture)
(export "risky" risky)`)
  for (const flag of [0, -1]) {
    const log = []
    const {instance} = await WebAssembly.instantiate(logical, {
      host: {observe(x) { log.push(x); return flag }},
    })
    const api = instance.exports
    api._start()
    assert.equal(api.first(), 0)
    assert.equal(api.second(), 1)
    assert.equal(api.early(), flag ? 4 : 7)
    assert.equal(api.capture(flag), 0)
    assert.equal(api.risky(42), 0)
    assert.throws(() => api.risky(0), WebAssembly.RuntimeError)
    assert.equal(api.negated(flag), 1)
    assert.equal(api.nested(flag), 0)
    assert.equal(api.setup(1), 0)
    assert.throws(() => api.setup(0), WebAssembly.RuntimeError)
    assert.deepEqual(log, [1, 2, 3, 4, flag ? 6 : 5])
  }

  // An arm that follows an effectful test may return early or produce several values.
  const decisions = await build(`(import std/pair)
(import/fn mark "host" "mark" [i32/T] i32/T)
(import/fn missing "absent" "branch" [] i32/T)
(fn choose [(flag bool/T)] i32/T :effects [mark]
  (if/likely (and flag (do (mark 1) false)) (missing) (mark 2)))
(fn early [(flag bool/T)] i32/T :effects [mark]
  (if/unlikely (do (if flag (return (mark 3)) ()) true) (mark 4) (missing)))
(fn risky [(n i32/T)] i32/T :effects []
  (if (! (do (i32// 21 n) false)) 6 (missing)))
(fn pair-up [(flag bool/T)] (pair/T i32/T i32/T) :effects [mark]
  (if (or flag (do (mark 7) true))
    (pair/make (mark 8) (mark 9))
    (pair/make (missing) (missing))))
(fn both [(flag bool/T)] i32/T (let [a b] (pair-up flag) (+ a b)))
(fn capture [(flag bool/T)] i32/T :effects [mark]
  (let f missing (apply (lambda [] (if (and flag false) (f) (mark 10))))))
(fn main [] unit/T ())
(export "choose" choose)
(export "early" early)
(export "risky" risky)
(export "both" both)
(export "capture" capture)`)
  for (const flag of [0, -1]) {
    const calls = []
    const {instance} = await WebAssembly.instantiate(decisions, {
      host: {mark(x) { calls.push(x); return x }},
    })
    const api = instance.exports
    assert.equal(api.choose(flag), 2)
    assert.equal(api.early(flag), flag ? 3 : 4)
    assert.equal(api.risky(1), 6)
    assert.throws(() => api.risky(0), WebAssembly.RuntimeError)
    assert.equal(api.both(flag), 17)
    assert.equal(api.capture(flag), 10)
    assert.deepEqual(calls, flag ? [1, 2, 3, 8, 9, 10] : [2, 4, 7, 8, 9, 10])
  }

  // A known selection drops one callback but runs both prefixes and then the condition.
  const selections = await build(`(import/fn mark "host" "mark" [i32/T] i32/T)
(import/fn missing "absent" "choice" [] i32/T)
(fn local [] i32/T (mark 4))
(fn first [(flag bool/T)] i32/T :effects [mark]
  (apply (select (do (mark 1) local) (do (mark 2) missing)
    (do (mark 3) (if flag (return 8) ()) true))))
(fn second [(flag bool/T)] i32/T :effects [mark]
  (apply (select (do (mark 1) (ref/func missing)) (do (mark 2) (ref/func local))
    (and flag (do (mark 3) false)))))
(fn captured [(n i32/T)] i32/T :effects [mark]
  (let f (select (do (mark 1) (lambda [] (+ (mark 4) n))) (do (mark 2) (lambda [] (+ n (missing))))
    (do (mark 3) true))
    (+ (f) (f))))
(fn trap-before [(n i32/T)] i32/T
  (apply (select (do (i32// 42 n) missing) (do (mark 2) local) false)))
(fn trap-after [(n i32/T)] i32/T
  (apply (select (do (mark 1) local) (do (i32// 42 n) missing) true)))
(fn discard [(flag bool/T)] i32/T
  (do (select (do (mark 1) missing) (do (mark 2) missing) (do (mark 3) flag)) 0))
(fn capture [] i32/T
  (let f missing (apply (lambda [] (apply (select local f true))))))
(global (mut last) i32/T 2)
(fn snapshot [(x i32/T)] i32/T
  (select (global/get last) (do (global/set last x) 0) (do (global/set last (+ x 1)) true)))
(fn twice [(x i32/T)] i32/T
  (let/* [(a (mark 1)) (b (mark 2)) (f (lambda [(n i32/T)] (select a (i32// b n) true)))]
    (+ (f x) (f (+ x 1)))))
(fn main [] unit/T ())
(export "first" first)
(export "second" second)
(export "captured" captured)
(export "before" trap-before)
(export "after" trap-after)
(export "discard" discard)
(export "capture" capture)
(export "snapshot" snapshot)
(export "twice" twice)`)
  for (const flag of [0, -1]) {
    const calls = []
    const {instance: {exports: api}} = await WebAssembly.instantiate(selections, {
      host: {mark(n) { calls.push(n); return n }},
    })
    assert.equal(api.first(flag), flag ? 8 : 4)
    assert.deepEqual(calls.splice(0), flag ? [1, 2, 3] : [1, 2, 3, 4])
    assert.equal(api.second(flag), 4)
    assert.deepEqual(calls.splice(0), flag ? [1, 2, 3, 4] : [1, 2, 4])
    assert.equal(api.captured(flag), 2 * (4 + flag))
    assert.deepEqual(calls.splice(0), [1, 2, 3, 4, 4])
    assert.throws(() => api.before(0), WebAssembly.RuntimeError)
    assert.throws(() => api.after(0), WebAssembly.RuntimeError)
    assert.deepEqual(calls.splice(0), [1])
    assert.equal(api.discard(flag), 0)
    assert.equal(api.capture(), 4)
    assert.deepEqual(calls.splice(0), [1, 2, 3, 4])
    assert.equal(api.snapshot(6), 2)
    assert.equal(api.snapshot(9), 7)
    assert.equal(api.twice(8), 2)
    assert.throws(() => api.twice(flag), WebAssembly.RuntimeError)
    assert.deepEqual(calls, [1, 2, 1, 2])
  }

  // A condition can leave its enclosing loop before it reaches its final false value.
  const loops = await build(`(import/fn mark "host" "mark" [i32/T] i32/T)
(import/fn missing "absent" "body" [] unit/T)
(fn setup [(flag bool/T)] unit/T :effects [mark]
  (while (and flag (do (mark 1) false)) (missing)))
(fn leave-early [(flag bool/T)] i32/T :effects [mark]
  (do (while (do (mark 2) (if flag (return (mark 3)) ()) false) (missing)) 4))
(fn trap-test [(x i32/T)] unit/T :effects []
  (while (! (let n (i32// 9 x) true)) (missing)))
(fn nested [(flag bool/T)] unit/T :effects [mark]
  (while :outer (= (mark 6) 6)
    (do
      (while :frequency 255 (do (mark 7) (if flag (continue :outer) ()) false) (missing))
      (while (do (if flag () (break :outer)) false) (missing))
      (trap))))
(fn main [] unit/T (setup false))
(export "setup" setup)
(export "leave" leave-early)
(export "trap" trap-test)
(export "nested" nested)`)
  for (const flag of [0, 1]) {
    let visits = 0
    const calls = []
    const {instance} = await WebAssembly.instantiate(loops, {
      host: {mark(x) { calls.push(x); return x === 6 && visits++ ? 0 : x }},
    })
    const api = instance.exports
    api._start()
    api.setup(flag)
    assert.equal(api.leave(flag), flag ? 3 : 4)
    api.trap(1)
    assert.throws(() => api.trap(0), WebAssembly.RuntimeError)
    api.nested(flag)
    assert.deepEqual(calls, flag ? [1, 2, 3, 6, 7, 6] : [2, 6, 7])
  }

  // Selecting a value still evaluates both operands, even with a literal condition.
  const eager = await build(`(import/fn observe "host" "observe" [i32/T] i32/T)
(fn main [] unit/T
  (do
    (observe (select (observe 1) (observe 2) true))
    (if/unlikely true () (trap))))`)
  const events = []
  const {instance} = await WebAssembly.instantiate(eager, {host: {observe(x) { events.push(x); return x }}})
  instance.exports._start()
  assert.deepEqual(events, [1, 2, 1])

  {
    // Log the input, fallback and success path separately in both versions.
    const lazy = `(import std/option :as o)
(import std/result :as r)
(fn required [(v (o/T i32/T)) (log (array/T i32/T))] (r/T i32/T i32/T)
  (let n (try/option (do (mark log 1) v) :error (do (mark log 2) 42))
    (do (mark log 3) (variant r/T Ok n))))
(fn mark [(log (array/T i32/T)) (n i32/T)] unit/T
  (array/set log 0 (+ (* 10 (array/get log 0)) n)))
(fn main [] unit/T
  (let log (array/literal _ 0)
    (do
      (if (= (r/value-or (required (variant o/T Some 7) log) 0) 7) () (trap))
      (match (required (variant o/T None) log)
        ((Err 42) (if (= (array/get log 0) 1312) () (trap)))
        (_ (trap))))))`
    const explicit = lazy.replace('(try/option (do (mark log 1) v) :error (do (mark log 2) 42))',
      '(match (do (mark log 1) v) ((None) (raise (do (mark log 2) 42))) ((Some item) item))')
    await comparePropagation(build, 'try/option', lazy, explicit)
  }
  {
    // A capturing mapper can run directly in the failure branch.
    const mapped = `(import std/result)
(fn load [(x i32/T)] (result/T i32/T i32/T)
  (if (< x 0) (raise x) (variant result/T Ok x)))
(fn adjust [(x i32/T) (delta i32/T)] (result/T i32/T i32/T)
  (let n (try/result (load x) :map-error (lambda [e] (+ e delta)))
    (variant result/T Ok (+ n 1))))
(fn main [] unit/T
  (do
    (match (adjust -1 43) ((Err e) (if (= e 42) () (trap))) ((Ok _) (trap)))
    (if (= (result/value-or (adjust 41 43) 0) 42) () (trap))))`
    const nested = mapped.replace('(load x) :map-error (lambda [e] (+ e delta))',
      '(result/map-error (load x) (lambda [e] (+ e delta)))')
    await comparePropagation(build, 'try/result', mapped, nested)
  }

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
      const bytes = await build(program(wrapped))
      assert.deepEqual(bytes, await build(program(payload)), wrapped)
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
      const {instance} = await WebAssembly.instantiate(await build(prefix + '\n' + body), {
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

  {
    // The callback body is lazy, but constructing the callback is strict.
    const program = body => `(import std/option :as o)
(import std/result :as r)
(import/fn missing "absent" "missing" [i32/T] i32/T)
(import/fn observe "host" "observe" [i32/T] i32/T)
(fn read [(x i32/T)] i32/T ${body})
(fn main [] unit/T (do (observe (read 42)) ()))`
    async function check(expr, expected, trap = false) {
      const seen = []
      const bytes = await build(program(expr))
      const {instance} = await WebAssembly.instantiate(bytes, {host: {observe(x) { seen.push(x); return x }}})
      if (trap) assert.throws(() => instance.exports._start(), WebAssembly.RuntimeError)
      else instance.exports._start()
      assert.deepEqual(seen, expected)
      return bytes
    }
    const direct = await build(program('(observe x)'))
    for (const [name, input, fallback] of [
      ['o', '(variant o/T Some (observe x))', '(lambda [] (missing x))'],
      ['r', '(variant (r/T i32/T i32/T) Ok (observe x))', '(lambda [e] (missing (+ e x)))'],
    ]) {
      const call = arg => `(${name}/value-or-else ${input} ${arg})`
      assert.deepEqual(await check(call(fallback), [42, 42]), direct)
      await check(call(`(do (observe 1) ${fallback})`), [42, 1, 42])
      await check(call(`(do (i32/div (observe 2) 0) ${fallback})`), [42, 2], true)
    }
    const recover = handler => `(r/value-or (r/or-else (variant (r/T i32/T i32/T) Ok (observe x)) ${handler}) 0)`
    const unused = '(lambda [e] (variant (r/T i32/T bool/T) Ok (missing e)))'
    await check(recover(unused), [42, 42])
    await check(recover(`(do (observe 1) ${unused})`), [42, 1, 42])
    await check(recover(`(do (i32/div (observe 2) 0) ${unused})`), [42, 2], true)
    await check('(r/value-or (r/or-else (variant (r/T i32/T i32/T) Err (observe 1)) (lambda [e] (variant (r/T i32/T bool/T) Ok (observe (- x e))))) 0)', [1, 41, 41])
    const choose = fallback => `(o/value-or (o/or-else (variant o/T Some (observe x)) ${fallback}) 0)`
    const absent = '(lambda [] (variant _ Some (missing x)))'
    await check(choose(absent), [42, 42])
    await check(choose(`(do (observe 1) ${absent})`), [42, 1, 42])
    await check('(o/value-or (o/or-else (variant (o/T i32/T) None) (lambda [] (variant _ Some (observe x)))) 0)', [42, 42])
    await check('(o/value-or-else (variant (o/T i32/T) None) (lambda [] (observe 7)))', [7, 7])
    await check('(r/value-or-else (variant (r/T i32/T i32/T) Err (observe 1)) (lambda [e] (observe (+ e 2))))', [1, 3, 3])
    await check('(o/value-or-else (variant (o/T i32/T) None) (lambda [] (observe x)))', [42, 42])
    await check('(r/value-or-else (variant (r/T i32/T i32/T) Err (observe 1)) (lambda [e] (observe (- x e))))', [1, 41, 41])
    await check('(do (o/value-or-else (variant (o/T unit/T) Some (do (observe 1) ())) (do (observe 2) (lambda [] (trap)))) 42)', [1, 2, 42])
    await check('(r/value-or-else (variant (r/T i32/T i32/T) Err (observe 1)) observe)', [1, 1, 1])
  }
  {
    // A runtime input must be evaluated once.
    // A return inside the fallback exits the callback, and the caller continues after it.
    const program = expr => `(import std/option :as o)
(import std/result :as r)
(import/fn log "host" "log" [i32/T] i32/T)
(fn read [(flag i32/T) (n i32/T)] i32/T
  (+ 1 ${expr}))
(export "read" read)
(fn main [] unit/T ())`
    for (const [expr, expected] of [
      ['(o/value-or (o/or-else (if (= (log flag) 0) (variant (o/T i32/T) None) (variant _ Some 41)) (lambda [] (return (variant _ Some (log n))))) 0)', 8],
      ['(o/value-or-else (if (= (log flag) 0) (variant (o/T i32/T) None) (variant _ Some 41)) (lambda [] (return (log n))))', 8],
      ['(r/value-or (r/or-else (if (= (log flag) 0) (variant (r/T i32/T i32/T) Err 2) (variant _ Ok 41)) (lambda [e] (return (variant (r/T i32/T bool/T) Ok (log (- n e)))))) 0)', 6],
      ['(r/value-or-else (if (= (log flag) 0) (variant (r/T i32/T i32/T) Err 2) (variant _ Ok 41)) (lambda [e] (return (log (- n e)))))', 6],
    ]) {
      const events = []
      const {instance} = await WebAssembly.instantiate(await build(program(expr)), {host: {log(x) { events.push(x); return x }}})
      assert.equal(instance.exports.read(1, 7), 42)
      assert.equal(instance.exports.read(0, 7), expected)
      assert.deepEqual(events, [1, 0, expected - 1])
    }
    const translate = `(match (r/or-else
      (if (= flag 0) (variant (r/T i32/T i32/T) Err n) (variant _ Ok n))
      (lambda [code] (variant (r/T i32/T text/T) Err (if (= code n) "retry" "bad"))))
      ((Ok value) value)
      ((Err message) (text/code-unit-length message)))`
    const changed = await WebAssembly.instantiate(await build(program(translate)))
    assert.equal(changed.instance.exports.read(1, 41), 42)
    assert.equal(changed.instance.exports.read(0, 41), 6)
    const identity = `(let input (variant (r/T i32/T i32/T) Ok n)
      (if (ref/same input (r/or-else input (lambda [e] (variant (r/T i32/T i32/T) Err e)))) 0 n))`
    const fresh = await WebAssembly.instantiate(await build(program(identity)))
    assert.equal(fresh.instance.exports.read(0, 41), 42)
    const trap = '(o/value-or-else (if (= flag 0) (variant (o/T i32/T) None) (variant _ Some n)) (lambda [] (trap)))'
    const {instance} = await WebAssembly.instantiate(await build(program(trap)))
    assert.equal(instance.exports.read(1, 41), 42)
    assert.throws(() => instance.exports.read(0, 41), WebAssembly.RuntimeError)
  }
}

async function comparePropagation(build, kind, program, alternative) {
  assert.notEqual(program, alternative, kind + ' fixture did not change')
  const direct = await build(program)
  const expanded = await build(alternative)
  for (const bytes of [direct, expanded]) {
    const {instance} = await WebAssembly.instantiate(bytes)
    instance.exports._start()
  }
  assert.ok(direct.length <= expanded.length,
    `${kind} produced ${direct.length} bytes compared with ${expanded.length} for its expansion`)
}

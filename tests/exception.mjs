import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'

/** Checks ordered catches, payload binding and the identity of rethrown exceptions. */
export function checkExceptions(compile) {
  checkHandlerPatterns(compile)
  checkForwardedCatches(compile)
  for (const expr of [
    '(try 0)',
    '(try 0 (catch/all 1) (catch stop [] 2))',
    '(try 0 (catch/all [e] 1) (catch/all 2))',
    '(try 0 (catch stop [] 1) (catch/all [] 2))',
    '(try 0 (catch stop [] 1) (catch/ref data [x] x))',
    '(try 0 (catch data [x] x) (catch stop [] x))',
    '(try (throw stop) (catch stop [] 1) (catch/all false))',
  ]) {
    assert.throws(() => compile(`(tag stop []) (tag data [i32/T]) (fn run [] i32/T ${expr})`), expr)
  }

  const quotient = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(tag send [(FnRef i32/T) i32/T])
(fn local [] i32/T 42)
(fn run [(n i32/T)] i32/T :effects []
  (try (throw send (ref/func local) (i32// 8 n))
    (catch send [act _] (act))
    (catch/all 0)))`))).exports
  assert.equal(quotient.run(2), 42)
  assert.throws(() => quotient.run(0), WebAssembly.RuntimeError)

  const multiCatch = new WebAssembly.Module(compile(`
(import host/tags :as t)
(tag stop [])
(fn dispatch [(mode i32/T)] i32/T
  (try
    (match mode
      (0 90)
      (1 (throw t/second 3))
      (2 (throw stop))
      (_ (throw t/first 7)))
    (catch stop [] 5)
    (catch t/first [n] (+ 10 n))
    (catch t/second [n] (+ 20 n))))
(fn outward [] i32/T
  (try
    (try (throw stop)
      (catch stop [] (throw t/second 31))
      (catch t/second [_] 0))
    (catch t/second [n] n)))`, new Map([['host/tags', `
(import/tag first "host" "first" [i32/T])
(import/tag second "host" "second" [i32/T])`]])))
  const first = new WebAssembly.Tag({parameters: ['i32']})
  for (const second of [new WebAssembly.Tag({parameters: ['i32']}), first]) {
    const api = new WebAssembly.Instance(multiCatch, {host: {first, second}}).exports
    assert.deepEqual([0, 1, 2, 3].map(api.dispatch), [90, first === second ? 13 : 23, 5, 17])
    assert.equal(api.outward(), 31)
  }

  // If both imports refer to the same tag, the first handler can invoke the second payload.
  const provider = new WebAssembly.Module(compile(`
(tag event [(FnRef i32/T)])
(export "event" (tag event))`))
  const consumer = new WebAssembly.Module(compile(`
(import/fn read "env" "read" [] i32/T)
(import/tag first "env" "first" [(FnRef i32/T)])
(import/tag second "env" "second" [(FnRef i32/T)])
(tag third [(FnRef i32/T)])
(fn/private local [] i32/T 3)
(fn run [(mode i32/T)] i32/T
  (try (match mode
    (0 (throw first (ref/func local)))
    (1 (throw second (ref/func read)))
    (_ (throw third (ref/func local))))
    (catch first [act] (act))
    (catch/ref second [_ e] 5)
    (catch third [act] (act))))`))
  const event = () => new WebAssembly.Instance(provider).exports.event
  const firstEvent = event()
  for (const other of [event(), firstEvent]) {
    let calls = 0
    const env = {first: firstEvent, second: other, read() {
      calls++
      return 7
    }}
    const {run} = new WebAssembly.Instance(consumer, {env}).exports
    assert.deepEqual([0, 1, 2].map(run), [3, firstEvent === other ? 7 : 5, 3])
    assert.equal(calls, Number(firstEvent === other))
  }

  const fallbackModule = compile(`
(import lib/fallback :as f)
(import/fn foreign "host" "foreign" [] i32/T)
(tag known [i32/T])
(fn run [(mode i32/T)] i32/T
  (try
    (match mode (0 7) (1 (throw known 13)) (2 (trap)) (_ (foreign)))
    (catch known [n] n)
    (catch/all (f/value))))
(fn only [] i32/T (try (foreign) (catch/all 51)))
(fn outer [] i32/T
  (try (try (foreign) (catch/all (throw known 55))) (catch known [n] n)))`,
    new Map([['lib/fallback', '(fn value [] i32/T 42)']]))
  const foreignTag = new WebAssembly.Tag({parameters: ['i64']})
  const fallback = new WebAssembly.Instance(new WebAssembly.Module(fallbackModule), {host: {
    foreign() { throw new WebAssembly.Exception(foreignTag, [123n]) },
  }}).exports
  assert.equal(fallback.run(0), 7)
  assert.equal(fallback.run(1), 13)
  assert.throws(() => fallback.run(2), WebAssembly.RuntimeError)
  assert.equal(fallback.run(3), 42)
  assert.equal(fallback.only(), 51)
  assert.equal(fallback.outer(), 55)

  const original = new WebAssembly.Exception(foreignTag, [9876543210n])
  const captureExceptions = new WebAssembly.Module(compile(`
(import/fn fail "host" "fail" [] i32/T)
(fn/private (identity T) [(x T)] T x)
(fn/private propagate [(original exception)] i32/T (rethrow original))
(fn forward [] i32/T
  (try (fail) (catch/all [caught] (propagate (identity caught)))))
(fn delayed [] (-> i32/T)
  (try (do (fail) (lambda [] i32/T 0))
    (catch/all [caught] (lambda [] i32/T (rethrow caught)))))
(fn invoke [(callback (-> i32/T))] i32/T (apply callback))`))
  const captured = new WebAssembly.Instance(captureExceptions, {host: {
    fail() { throw original },
  }}).exports
  function isOriginal(error) {
    assert.equal(error, original)
    assert.equal(error.getArg(foreignTag, 0), 9876543210n)
    return true
  }
  assert.throws(() => captured.forward(), isOriginal)
  const deferredRethrow = captured.delayed()
  assert.throws(() => captured.invoke(deferredRethrow), isOriginal)

  const taggedCaptureModule = new WebAssembly.Module(compile(`
(import signals/events :as e)
(import/fn fail "host" "fail" [] i64/T)
(fn handle [] i64/T
  (try (fail)
    (catch/ref e/problem [code detail original]
      (if (< code 0) (rethrow original) (i64/+ (i64/from-i32 code) detail)))
    (catch/all (i64/from-i32 -1))))`,
    new Map([['signals/events', '(import/tag problem "host" "problem" [i32/T i64/T])']])))
  const signal = new WebAssembly.Tag({parameters: ['i32', 'i64']})
  let incoming = new WebAssembly.Exception(signal, [7, 12345678910n])
  const taggedCapture = new WebAssembly.Instance(taggedCaptureModule, {host: {
    problem: signal,
    fail() { throw incoming },
  }}).exports
  assert.equal(taggedCapture.handle(), 12345678917n)
  incoming = new WebAssembly.Exception(signal, [-3, 999n])
  assert.throws(() => taggedCapture.handle(), e => {
    assert.equal(e, incoming)
    assert.deepEqual([0, 1].map(i => e.getArg(signal, i)), [-3, 999n])
    return true
  })
  incoming = new WebAssembly.Exception(new WebAssembly.Tag({parameters: ['i32', 'i64']}), [7, 2n])
  assert.equal(taggedCapture.handle(), -1n)

  // Cross the single-byte boundary for the arm count, target depths and tag indices.
  const tags = Array.from({length: 129}, (_, i) => 't' + i)
  const wide = new WebAssembly.Instance(new WebAssembly.Module(compile(`
${tags.map(tag => `(tag ${tag} [])`).join('\n')}
(fn wide [(fail bool/T)] i32/T
  (try (if fail (throw t128) 42)
    ${tags.map((tag, i) => `(catch ${tag} [] ${i})`).join('\n    ')}))`))).exports
  assert.equal(wide.wide(0), 42)
  assert.equal(wide.wide(1), 128)

  const local = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(tag a [i32/T])
(tag b [i32/T])
(fn leave-arm [] i32/T
  (block :result i32/T
    (try (throw a 42)
      (catch a [n] (leave :result n))
      (catch b [n] n)
      (catch/all 0))))
(fn exit-loop [] i32/T
  (do
    (while true
      (try (throw b 42)
        (catch a [_] (trap))
        (catch b [_] (break))
        (catch/all (trap))))
    42))
(fn from-body [] i32/T
  (block :result i32/T
    (try (leave :result 42) (catch a [n] n) (catch/all 0))))`))).exports
  assert.equal(local['leave-arm'](), 42)
  assert.equal(local['exit-loop'](), 42)
  assert.equal(local['from-body'](), 42)
}

function checkForwardedCatches(compile) {
  const bytes = compile(`
(import std/pair)
(import/tag first "host" "first" [i32/T])
(import/tag second "host" "second" [i32/T])
(tag pair [i32/T i32/T])
(tag stop [])
(fn ordered [] i32/T
  (block :outer i32/T
    (+ 1 (block :inner i32/T
      (try (throw second 41)
        (catch first [n] (leave :outer n))
        (catch second [n] (leave :inner n)))))))
(fn direct [] i32/T
  (let [a b] (block :done (pair/T i32/T i32/T)
    (try (throw pair 20 22)
      (catch pair [a b] (leave :done (new pair/T a b)))))
    (- b a)))
(fn swapped [] i32/T
  (let [a b] (block :done (pair/T i32/T i32/T)
    (try (throw pair 20 22)
      (catch pair [a b] (leave :done (new pair/T b a)))))
    (- b a)))
(fn captured [(n i32/T)] i32/T
  (block :done i32/T
    (try (throw first 13)
      (catch first [unused] (leave :done n)))))
(fn empty [] i32/T
  (do
    (block :done unit/T
      (do (try (throw stop) (catch stop [] (leave :done ()))) (trap)))
    42))
(fn mixed [(n i32/T)] i32/T
  (block :answer i32/T
    (do
      (block :skip unit/T
        (match n
          (0 (leave :answer 0))
          (_ (leave :skip ()))))
      42)))
(struct Box [(code i32/T)])
(tag boxed [Box])
(fn box [] Box (new Box 42))
(fn exact [(x Box)] Box
  (block :done Box
    (try (throw boxed x) (catch boxed [v] (leave :done v)))))
(fn wider [(x Box)] (Nullable Box)
  (block :done (Nullable Box)
    (try (throw boxed x) (catch boxed [v] (leave :done (ref/nullable v))))))`)
  const wat = execFileSync('wasm-tools', ['print'], {input: bytes, encoding: 'utf8'})
  // The swapped fields, captured argument and wider reference still have handler bodies.
  assert.equal(wat.match(/try_table \(result /g)?.length, 4)
  assert.equal(wat.match(/try_table \(catch /g)?.length, 3)
  const module = new WebAssembly.Module(bytes)
  const first = new WebAssembly.Tag({parameters: ['i32']})
  for (const second of [first, new WebAssembly.Tag({parameters: ['i32']})]) {
    const api = new WebAssembly.Instance(module, {host: {first, second}}).exports
    assert.equal(api.ordered(), first === second ? 41 : 42)
    assert.equal(api.direct(), 2)
    assert.equal(api.swapped(), -2)
    assert.equal(api.captured(7), 7)
    assert.equal(api.empty(), 42)
    assert.equal(api.mixed(0), 0)
    assert.equal(api.mixed(1), 42)
    const box = api.box()
    assert.equal(api.exact(box), box)
    assert.equal(api.wider(box), box)
  }
}

function checkHandlerPatterns(compile) {
  const bytes = compile(`
(import std/pair)
(import/fn foreign "host" "foreign" [] i32/T)
(struct Cell [(mut value i32/T)])
(tag failed [(pair/T Cell i32/T) Cell])
(fn fail [] i32/T
  (let cell (new Cell 20)
    (throw failed (pair/make cell 2) cell)))
(fn forward [] i32/T
  (try (foreign)
    (catch/ref failed [[{:value} delta] (:as {value before} cell) caught]
      (do
        (set cell value (+ before delta))
        (if (= value before) (rethrow caught) (trap))))))
(fn observe [] i32/T
  (try (foreign)
    (catch failed [[{:value} delta] {value other}]
      (if (= value other) (+ value delta) (trap)))))
(fn capture [] i32/T
  (let read (try (do (fail) (lambda [] 0))
    (catch failed [[(:as {:value} cell) delta] other]
      (do
        (set other value (+ value delta))
        (lambda [] (+ value (get cell value))))))
    (read)))
(fn inferred [] i32/T
  (let xs (try (do (fail) (array/literal i32/T))
    (catch failed [[_ delta] _] (array/literal _ delta)))
    (array/get xs 0)))`)
  let original
  const api = new WebAssembly.Instance(new WebAssembly.Module(bytes), {
    host: {foreign() { throw original }},
  }).exports
  assert.throws(() => api.fail(), error => {
    assert.ok(error instanceof WebAssembly.Exception)
    original = error
    return true
  })
  assert.equal(api.observe(), 22)
  assert.throws(() => api.forward(), error => error === original)
  assert.equal(api.observe(), 24)
  assert.equal(api.capture(), 42)
  assert.equal(api.inferred(), 2)
}

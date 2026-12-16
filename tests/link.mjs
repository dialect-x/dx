import assert from 'node:assert/strict'

/** Checks native function identity and link errors across independently compiled modules. */
export function checkLink(compile) {
  checkImportOrder(compile, false)
  checkDependencies(compile)
  checkBridge(compile)
  checkImportIndices(compile)
  checkHostAliases(compile)
  checkCallbacks(compile)
  checkRecordCycle(compile)
  checkReferenceCasts(compile)
  checkIntegerReferences(compile)
  checkTask(compile)
  checkResults(compile)
  checkNativeEntries(compile)
}

/** Checks observable host lookups across kinds and repeated function declarations. */
export function checkImportOrder(compile, command) {
  const module = new WebAssembly.Module(compile(`(module/exports explicit)
(import/global seed "h" "seed" i32/T)
(import/fn first "h" "read" [] i32/T)
(import/memory heap "h" "heap" 0)
(import/fn dead "h" "dead" [] i32/T)
(import/tag signal "h" "signal" [])
(import/table slots "h" "slots" funcref 0)
(import/fn second "h" "read" [] i32/T)
(fn main [] unit/T ())
(fn run [] i32/T (+ (second) (* 10 (first))))
(export "second" second)
(export "run" run)
(export "first" first)`))
  const expected = ['seed', 'read', 'heap', ...(command ? [] : ['dead']), 'signal', 'slots', 'read']
  assert.deepEqual(WebAssembly.Module.imports(module).map(item => item.name), expected)
  const seen = []
  let count = 0
  const h = new Proxy({
    seed: 0,
    heap: new WebAssembly.Memory({initial: 0}),
    signal: new WebAssembly.Tag({parameters: []}),
    slots: new WebAssembly.Table({initial: 0, element: 'anyfunc'}),
    dead() {},
    get read() {
      const value = ++count
      return () => value
    },
  }, {
    get(target, name) {
      seen.push(name)
      return target[name]
    },
  })
  const api = new WebAssembly.Instance(module, {h}).exports
  assert.deepEqual(seen, expected)
  assert.equal(api.first(), 1)
  assert.equal(api.second(), 2)
  assert.equal(api.run(), 12)
  checkOperandOrder(compile)
}

function checkOperandOrder(compile) {
  const bytes = compile(`(module/exports explicit)
(type/alias Count i32/T)
(import/fn mark "host" "mark" [Count] Count)
(import/fn flag "host" "flag" [i32/T] bool/T)
(import/fn record "host" "record" [i32/T] unit/T)
(fn main [] unit/T ())
(fn run [(x i32/T)] i32/T (- (mark (* x 2)) (mark (+ 1 x))))
(fn chain [] i32/T (mark (mark -1)))
(fn normalized [(n i32/T)] bool/T (flag (mark n)))
(fn guarded [(n i32/T)] i32/T (do (record n) (if (flag n) (mark n) 0)))
(export "run" run)
(export "chain" chain)
(export "normalized" normalized)
(export "guarded" guarded)`)
  const events = []
  const failure = new Error('first operand failed')
  const api = new WebAssembly.Instance(new WebAssembly.Module(bytes), {host: {
    mark(n) {
      events.push(['mark', n])
      if (n === 14) throw failure
      return n + 2
    },
    flag(n) { events.push(['flag', n]); return n },
    record(n) { events.push(['record', n]) },
  }}).exports
  assert.equal(api.run(5), 4)
  assert.deepEqual(events.splice(0), [['mark', 10], ['mark', 6]])
  assert.throws(() => api.run(7), error => error === failure)
  assert.deepEqual(events.splice(0), [['mark', 14]])
  assert.equal(api.chain(), 3)
  assert.deepEqual(events.splice(0), [['mark', -1], ['mark', 1]])
  assert.equal(api.normalized(-5), 1)
  assert.deepEqual(events.splice(0), [['mark', -5], ['flag', -3]])
  assert.equal(api.guarded(0), 0)
  assert.equal(api.guarded(-3), -1)
  assert.deepEqual(events, [['record', 0], ['flag', 0], ['record', -3], ['flag', -3], ['mark', -3]])
}

function checkDependencies(compile) {
  const module = new WebAssembly.Module(compile(`(import left)
(import right)
(namespace extra (import/global count "h" "extra" i32/T))
(import/fn read "h" "entry" [] i32/T)`, new Map([
    ['left', '(import common) (import/global value "h" "left" i32/T)'],
    ['right', '(import common) (import/fn read "h" "right" [] i32/T)'],
    ['common', '(import std/clock) (import/global value "h" "common" i32/T)'],
  ])))
  assert.deepEqual(WebAssembly.Module.imports(module).map(item => item.name),
    ['now', 'common', 'left', 'right', 'extra', 'entry'])
}

function checkBridge(compile) {
  const types = `
(import std/pair)
(type/alias Count i32/T)
(type/alias Wide i64/T)
(type/alias Done unit/T)
(type/alias Callback funcref)
(type/alias Parts (pair/T Count Wide))`
  const bridge = `
(import data/types :as t)
(type/alias Local t/Count)
(import/fn widen "host" "widen" [Local] t/Wide)
(import/fn note "host" "note" [t/Wide] t/Done)
(import/values split "host" "split" [Local] t/Parts)
(import/tag signal "host" "signal" [Local t/Wide])
(import/global (mut total) "host" "total" t/Wide)
(global initial Local 3)
(global callback t/Callback (ref/func widen))
(fn store [(n Local)] t/Wide
  (do
    (table/set calls 0 (global/get callback))
    (global/set total (table/call calls 0 [Local] t/Wide (+ n (global/get initial))))
    (global/get total)))
(table calls funcref 2)
(elements calls 0 [widen split])
(fn direct [(n Local)] t/Wide (get (split n) second))
(fn indirect [(n Local)] t/Wide
  (do
    (note (table/call calls 0 [Local] t/Wide n))
    (get (table/call-values calls 1 [Local] t/Parts n) second)))
(fn send [(n Local)] unit/T (throw signal n (widen n)))`
  const modules = new Map([['data/types', types], ['app/bridge', bridge]])
  const labels = ['store', 'direct', 'indirect', 'send']
  const binary = compile(`(module/exports explicit)
(import app/bridge :as api)
${labels.map(name => `(export "app/bridge/${name}" api/${name})`).join('\n')}`, modules)
  const signal = new WebAssembly.Tag({parameters: ['i32', 'i64']})
  const seen = []
  const host = {
    total: new WebAssembly.Global({value: 'i64', mutable: true}, 0n),
    widen: n => BigInt(n) << 40n,
    note: n => seen.push(n),
    split: n => [n, BigInt(n) + 100n],
    signal,
  }
  const api = new WebAssembly.Instance(new WebAssembly.Module(binary), {host}).exports
  assert.deepEqual(Object.keys(api).sort(), labels.map(name => 'app/bridge/' + name).sort())
  assert.equal(api['app/bridge/store'](2), 5n << 40n)
  assert.equal(host.total.value, 5n << 40n)
  assert.equal(api['app/bridge/direct'](5), 105n)
  assert.equal(api['app/bridge/indirect'](-7), 93n)
  assert.deepEqual(seen, [-7n << 40n])
  assert.throws(() => api['app/bridge/send'](9), e =>
    e instanceof WebAssembly.Exception && e.is(signal) &&
    e.getArg(signal, 0) === 9 && e.getArg(signal, 1) === 9n << 40n)
}

function checkImportIndices(compile) {
  const provider = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(fn inc [(n i32/T)] i32/T (+ n 1))
(fn dec [(n i32/T)] i32/T (- n 1))`))).exports
  const imports = Array.from({length: 128}, (_, i) => `(import/fn f${i} "env" "f${i}" [] i32/T)`)
  const module = new WebAssembly.Module(compile(`
${imports.join('\n')}
(import/fn inc "p" "inc" [i32/T] i32/T)
(import/fn dec "p" "dec" [i32/T] i32/T)
(export "again" inc)
(fn increment [] (FnRef i32/T i32/T) (ref/func inc))
(fn decrement [] (FnRef i32/T i32/T) (ref/func dec))
(fn local [(x i32/T)] i32/T (inc (inc x)))`))
  assert.equal(WebAssembly.Module.imports(module).length, 130)
  const env = Object.fromEntries(imports.map((_, i) => ['f' + i, () => i]))
  const api = new WebAssembly.Instance(module, {env, p: provider}).exports
  assert.equal(api.again, provider.inc)
  assert.equal(api.increment(), provider.inc)
  assert.equal(api.decrement(), provider.dec)
  assert.equal(api.local(40), 42)
}

function checkCallbacks(compile) {
  const provider = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(type/alias Unary (FnRef i32/T i32/T))
(fn inc [(x i32/T)] i32/T (+ x 1))
(fn choose [(f Unary) (n i32/T)] Unary (if (< n 0) (ref/func inc) f))`))).exports
  const consumer = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(type/alias Unary (FnRef i32/T i32/T))
(type/alias Choose (FnRef Unary i32/T Unary))
(import/fn choose "p" "choose" [Unary i32/T] Unary)
(fn twice [(x i32/T)] i32/T (* x 2))
(fn pick [] Choose (ref/func choose))
(fn direct [(n i32/T)] i32/T (apply (choose (ref/func twice) n) 20))
(fn indirect [(n i32/T)] i32/T (apply (apply (pick) (ref/func twice) n) 20))`)), {p: provider}).exports
  for (const run of [consumer.direct, consumer.indirect]) {
    assert.equal(run(-1), 21)
    assert.equal(run(0), 40)
  }

  const incompatible = new WebAssembly.Module(compile(`
(type/alias Wide (FnRef i64/T i64/T))
(import/fn choose "p" "choose" [Wide i32/T] Wide)`))
  assert.throws(() => new WebAssembly.Instance(incompatible, {p: provider}), WebAssembly.LinkError)

  const sharedTypes = `
(struct Box [(n i32/T) (read (FnRef Box i32/T))])
(type/alias Read (FnRef Box i32/T))`
  const recursiveProvider = new WebAssembly.Instance(new WebAssembly.Module(compile(`
${sharedTypes}
(struct ProviderOnly [(n i64/T)])
(fn forward [(read Read)] Read read)`))).exports
  const direct = new WebAssembly.Module(compile(`
(struct ConsumerOnly [(names (array/T text/T))])
${sharedTypes}
(import/fn forward "p" "forward" [Read] Read)
(fn unbox [(b Box)] i32/T (get b n))
(fn run [(n i32/T)] i32/T
  (let read (forward (ref/func unbox))
    (apply read (new Box n read))))`))
  assert.equal(new WebAssembly.Instance(direct, {p: recursiveProvider}).exports.run(38), 38)

  const recursive = new WebAssembly.Module(compile(`
${sharedTypes}
(import/fn forward "env" "forward" [Read] Read)
(global forwarder (FnRef Read Read) (ref/func forward))
(fn unbox [(b Box)] i32/T (get b n))
(fn run [(n i32/T)] i32/T
  (let read (apply (global/get forwarder) (ref/func unbox))
    (apply read (new Box n read))))`))
  const api = new WebAssembly.Instance(recursive, {env: {forward: f => f}}).exports
  assert.equal(api.run(42), 42)
}

function checkReferenceCasts(compile) {
  const modules = new Map([['shape', `(struct Node [(visit (FnRef Node Node))])
(type/alias Encode (FnRef text/T (Nullable byte-array/T)))
(type/alias Decode (FnRef byte-array/T (Nullable text/T)))
(type/alias Codec (FnRef Encode Decode))`]])
  const provider = new WebAssembly.Instance(new WebAssembly.Module(compile(`(import shape :as s)
(import std/pair)
(fn echo [(node s/Node)] s/Node node)
(fn make [] s/Node (new s/Node (ref/func echo)))
(fn encode [(text text/T)] (Nullable byte-array/T) (ref/null byte-array/T))
(fn decode [(bytes byte-array/T)] (Nullable text/T) (ref/null text/T))
(fn codec [(write s/Encode)] s/Decode (ref/func decode))
(fn direct [(flag bool/T) (ignored unit/T)] i32/T (if flag 42 0))
(fn factory [] (FnRef bool/T unit/T i32/T) (ref/func direct))
(fn integer [(left i32/T) (right i32/T)] i32/T (+ left right))
(fn words [(n i32/T)] (pair/T i32/T i64/T) (pair/make n (i64/from-i32 n)))
(fn flags [] (pair/T bool/T i32/T) (pair/make true 42))`, modules))).exports
  const consumer = new WebAssembly.Module(compile(`(import shape :as m)
(import std/pair)
(import/fn make "host" "make" [] m/Node)
(import/fn echo "p" "echo" [m/Node] m/Node)
(import/fn words "p" "words" [i32/T] (pair/T i32/T i64/T))
(import/fn flags "p" "flags" [] (pair/T bool/T i32/T))
(export/values "split" words)
(export/values "bits" flags)
(fn recover [] m/Node (ref/cast m/Node (eq/of-ref (make))))
(fn pass [(v m/Node)] m/Node (echo v))
(fn cast [(f funcref)] (Nullable m/Codec) (ref/cast (Nullable m/Codec) f))
(fn kind [(f funcref)] i32/T
  (match f
    ((:is m/Encode _) 1)
    ((:is m/Decode _) 2)
    ((:is m/Codec _) 3)
    ((:is (FnRef m/Node m/Node) _) 4)
    ((:is (FnRef bool/T unit/T i32/T) _) 5)
    ((:is (FnRef i32/T i32/T i32/T) _) 6)
    (_ 0)))`, modules))
  const node = provider.make()
  let calls = 0
  const host = {make() {
    calls++
    return node
  }}
  const api = new WebAssembly.Instance(consumer, {p: provider, host}).exports
  assert.equal(api.recover(), node)
  assert.equal(calls, 1)
  assert.equal(api.pass(node), node)
  assert.equal(api.kind(api.pass), 4)
  assert.equal(api.kind(provider.echo), 4)
  assert.equal(api.kind(provider.encode), 1)
  assert.equal(api.kind(provider.decode), 2)
  assert.equal(api.kind(provider.codec), 3)
  assert.equal(provider.factory(), provider.direct)
  assert.equal(api.kind(provider.direct), 5)
  assert.equal(api.kind(provider.integer), 6)
  assert.equal(provider.factory()(-2, 17), 42)
  assert.equal(api.cast(provider.codec)(provider.encode), provider.decode)
  assert.equal(api.cast(null), null)
  assert.throws(() => api.cast(provider.encode), WebAssembly.RuntimeError)
  assert.deepEqual(api.split(-7), [-7, -7n])
  assert.deepEqual(api.bits(), [1, 42])
}

function checkIntegerReferences(compile) {
  const module = new WebAssembly.Module(compile(`(import/global seed "host" "seed" i32/T)
(import/fn maybe "host" "maybe" [i31/T] (Nullable i31/T))
(import/fn present "host" "present" [(Nullable i31/T)] i31/T)
(global first i31/T (i31/from-i32 (+ (global/get seed) 1)))
(global (mut slot) (Nullable i31/T) (ref/nullable (global/get first)))
(global (mut cell) eq/T (eq/of-ref (as i31/T (global/get first))))
(global absent (Nullable eq/T) (eq/of-ref (ref/null i31/T)))
(fn initial [] i32/T (i32/from-i31 (ref/require-non-null (global/get slot))))
(fn read [] i32/T (i32/from-i31 (ref/cast i31/T (global/get cell))))
(fn empty [] bool/T (ref/is-null (global/get absent)))
(fn forward [] i32/T (i32/from-i31 (present (maybe (global/get first)))))`))
  for (const seed of [41, 1073741823, 2147483647]) {
    const expected = (seed + 1) << 1 >> 1
    const host = {seed, maybe: n => n === 0 ? null : n, present: n => n ?? 7}
    const api = new WebAssembly.Instance(module, {host}).exports
    assert.equal(api.initial(), expected)
    assert.equal(api.read(), expected)
    assert.equal(api.empty(), 1)
    assert.equal(api.forward(), expected || 7)
  }
}

function checkRecordCycle(compile) {
  // Reverse declaration order in a cycle spanning records, an array and a callback.
  const left = '(struct Left [(right (array/T Right))])'
  const right = '(struct Right [(n i32/T) (f (FnRef Left i32/T))])'
  const provider = new WebAssembly.Instance(new WebAssembly.Module(compile(`
${left}
${right}
(fn read [(l Left)] i32/T (get (array/get (get l right) 0) n))
(fn forward [(ignored (FnRef Left i32/T))] (FnRef Left i32/T) (ref/func read))`))).exports
  const linked = new WebAssembly.Module(compile(`
${right}
${left}
(import/fn forward "p" "forward" [(FnRef Left i32/T)] (FnRef Left i32/T))
(fn zero [(l Left)] i32/T 0)
(fn run [(n i32/T)] i32/T
  (apply (forward (ref/func zero)) (new Left (array/literal Right (new Right n (ref/func zero))))))`))
  assert.equal(new WebAssembly.Instance(linked, {p: provider}).exports.run(53), 53)
  const incompatible = new WebAssembly.Module(compile(`
${left}
${right.replace('(n i32/T)', '(n i64/T)')}
(import/fn forward "p" "forward" [(FnRef Left i32/T)] (FnRef Left i32/T))`))
  assert.throws(() => new WebAssembly.Instance(incompatible, {p: provider}), WebAssembly.LinkError)
}

function checkTask(compile) {
  const task = '(enum Task (Done i32/T) (Step (-> i32/T Task)))'
  const provider = new WebAssembly.Instance(new WebAssembly.Module(compile(`
${task}
(fn evaluate [(task Task)] i32/T
  (match task
    ((Done n) n)
    ((Step f) (evaluate (f 2)))))
(fn evaluator [] (FnRef Task i32/T) (ref/func evaluate))`))).exports
  const consumer = new WebAssembly.Module(compile(`
(struct Noise [(f (-> i64/T i64/T))])
${task}
(import/fn evaluator "p" "evaluator" [] (FnRef Task i32/T))
(fn run [(n i32/T)] i32/T
  (apply (evaluator)
    (variant Task Step (lambda [(x i32/T)] Task (variant Task Done (+ x n))))))`))
  assert.equal(new WebAssembly.Instance(consumer, {p: provider}).exports.run(40), 42)
  const incompatible = new WebAssembly.Module(compile(`
(enum Task (Done i64/T) (Step (-> i32/T Task)))
(import/fn evaluator "p" "evaluator" [] (FnRef Task i32/T))`))
  assert.throws(() => new WebAssembly.Instance(incompatible, {p: provider}), WebAssembly.LinkError)
}

function checkNativeEntries(compile) {
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/pair)
(fn/private notify [] unit/T ())
(export/values "notify" notify)
(table handlers funcref 2 :init (ref/values notify))
(elements handlers 0 [(ref/values notify)])
(global saved funcref (ref/values notify))
(fn original [] funcref (global/get saved))
(fn handler [(i i32/T)] funcref (table/get handlers i))
(fn reset [] unit/T (table/set handlers 0 (ref/values notify)))
(table parts funcref 3 5 :init (ref/values fallback))
(elements parts 1 [(ref/values patch)])
(fn/private fallback [(n i32/T)] (pair/T i32/T i64/T) (pair/make n (i64/from-i32 7)))
(fn/private patch [(n i32/T)] (pair/T i32/T i64/T) (pair/make (+ n 1) (i64/from-i32 -1)))
(fn entry [(i i32/T)] funcref (table/get parts i))`))).exports
  assert.equal(api.notify(), undefined)
  assert.equal(api.original(), api.notify)
  assert.equal(api.handler(0), api.notify)
  assert.equal(api.handler(1), api.notify)
  api.reset()
  assert.equal(api.handler(0), api.notify)
  assert.deepEqual(api.entry(0)(41), [41, 7n])
  assert.deepEqual(api.entry(1)(41), [42, -1n])
  assert.equal(api.entry(2), api.entry(0))
}

function checkResults(compile) {
  const types = `
(import std/pair)
(type/alias Step (FnRef i32/T i32/T))
(type/alias Wide (FnRef i32/T i64/T))
(type/alias Callbacks (pair/T Step Wide))`
  const provider = new WebAssembly.Instance(new WebAssembly.Module(compile(`
${types}
(global (mut count) i32/T 0)
(fn count-calls [] i32/T (global/get count))
(fn/private widen [(n i32/T)] i64/T (i64/from-i32 n))
(fn/private choose [(step Step)] Callbacks
  (do
    (global/set count (+ (global/get count) 1))
    (new Callbacks step (ref/func widen))))
(export/values "choose" choose)`))).exports
  const receiver = new WebAssembly.Instance(new WebAssembly.Module(compile(`
${types}
(import/values choose "p" "choose" [Step] Callbacks)
(export/values "again" choose)
(fn erased [] non-null-funcref (ref/func choose))
(fn typed [] (FnRef Step [Step Wide]) (ref/values choose))
(table selectors funcref 1)
(elements selectors 0 [choose])
(fn twice [(x i32/T)] i32/T (* x 2))
(fn direct [(n i32/T)] i64/T
  (let [step wide] (choose (ref/func twice))
    (apply wide (apply step n))))
(fn indirect [(n i32/T)] i64/T
  (let [step wide] (table/call-values selectors 0 [Step] Callbacks (ref/func twice))
    (apply wide (apply step n))))`)), {p: provider}).exports
  assert.equal(receiver.direct(-7), -14n)
  assert.equal(receiver.indirect(21), 42n)
  assert.equal(receiver.again, provider.choose)
  assert.equal(receiver.erased(), provider.choose)
  assert.equal(receiver.typed(), provider.choose)
  const [step, wide] = receiver.again(receiver.twice)
  assert.equal(step, receiver.twice)
  assert.equal(wide(step(9)), 18n)
  assert.equal(provider['count-calls'](), 3)
  const reversed = new WebAssembly.Module(compile(`
${types}
(import/values choose "p" "choose" [Step] (pair/T Wide Step))`))
  assert.throws(() => new WebAssembly.Instance(reversed, {p: provider}), WebAssembly.LinkError)
}

function checkHostAliases(compile) {
  const module = new WebAssembly.Module(compile(`(import std/pair)
(import/global seed "h" "seed" i32/T)
(import/fn put "h" "put" [i32/T] unit/T)
(import/global (mut result) "h" "result" i32/T)
(import/fn sample "h" "sample" [f32/T] f64/T)
(import/values split "h" "split" [i64/T] (pair/T i64/T i32/T))
(export "put" put)
(export "sample" sample)
(export "split" split)
(export "alias" split)
(fn run [] unit/T (global/set result (+ 1 (global/get seed))))`))
  assert.deepEqual(WebAssembly.Module.imports(module).map(item => item.name), ['seed', 'put', 'result', 'sample', 'split'])
  const seen = []
  const result = new WebAssembly.Global({value: 'i32', mutable: true}, 0)
  const h = {
    seed: 41, result,
    put(n) { seen.push(n) },
    sample(n) { return n + 0.25 },
    split(n) { return [n + 1n, Number(n)] },
  }
  const api = new WebAssembly.Instance(module, {h}).exports
  api.run()
  api.put(result.value)
  assert.deepEqual(seen, [42])
  assert.equal(api.sample(2), 2.25)
  assert.equal(api.split, api.alias)
  assert.deepEqual(api.alias(41n), [42n, 41])
}

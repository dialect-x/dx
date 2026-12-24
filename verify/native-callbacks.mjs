// Compare typed function exports, factory results and tables across dX modules.
import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fixture} from './fixture.mjs'

const work = mkdtempSync(join(tmpdir(), 'dx-native-callbacks-'))
try {
  const {build: compile, variants, directions} = fixture(work)
  const instantiate = (binary, imports) => new WebAssembly.Instance(new WebAssembly.Module(binary), imports).exports
  function checkDispatch() {
    const order = []
    const dispatch = instantiate(compile(`
      (import/fn step "h" "step" [i32/T] i32/T)
      (table slots funcref 1 :init (ref/func loop))
      (export "slots" (table slots))
      (fn loop [(n i32/T) (flag bool/T)] bool/T
        (if (= n 0) flag
          (table/call slots 0 [i32/T bool/T] bool/T (- n 1) (! flag))))
      (fn run [] bool/T
        (table/call slots (step 0) [i32/T bool/T] bool/T (step 1) (= (step 2) 2)))
      (fn consume [] bool/T (let flag (table/call slots 0 [i32/T bool/T] bool/T 0 true) flag))
      (fn integer [] i32/T (table/call slots 0 [i32/T i32/T] i32/T 0 1))`),
      {h: {step(n) { order.push(n); return n }}})
    assert.equal(dispatch.run(), 0)
    assert.deepEqual(order, [0, 1, 2])
    assert.equal(dispatch.loop(1000001, -7), 0)
    assert.throws(() => dispatch.integer(), WebAssembly.RuntimeError)
    const foreign = instantiate(execFileSync('wasm-tools', ['parse', '-'], {input: `(module
      (rec (type $s (func (param i32 i32) (result i32))) (type (func (param i32 i64 i64))))
      (func (export "raw") (type $s) i32.const -7))`}))
    dispatch.slots.set(0, foreign.raw)
    assert.equal(dispatch.consume(), 1)
  }
  checkDispatch()
  function checkCallbackDispatch() {
    const types = `
      (type/alias Step (FnRef i32/T i32/T))
      (type/alias Maybe (Nullable Step))
      (type/alias Predicate (FnRef i32/T bool/T))`
    const provider = instantiate(compile(`
      ${types}
      (fn increment [(x i32/T)] i32/T (+ x 1))
      (fn positive [(x i32/T)] bool/T (> x 0))
      (fn factory [] Step (ref/func increment))
      (fn predicate [] Predicate (ref/func positive))
      (fn absent [] Maybe (ref/null Step))
      (fn echo [(cb Maybe)] Maybe cb)
      (fn use [(cb Step)] i32/T (apply cb 41))
      (fn wrong [(cb Predicate)] i32/T (if (apply cb 41) 1 0))
      (fn consume [(cb Step)] unit/T (do (apply cb 0) ()))
      (export/values "send" consume)`))
    const client = instantiate(compile(`
      ${types}
      (table slots funcref 1)
      (export "slots" (table slots))
      (fn factory [] Step (table/call slots 0 [] Step))
      (fn run [] i32/T (apply (table/call slots 0 [] Step) 41))
      (fn optional [] Maybe (table/call slots 0 [] Maybe))
      (fn echo [(cb Maybe)] Maybe (table/call slots 0 [Maybe] Maybe cb))
      (fn use [(cb Step)] i32/T (table/call slots 0 [Step] i32/T cb))
      (fn relay [(cb Step)] unit/T (table/call slots 0 [Step] unit/T cb))
      (export/values "send" relay)
      (fn loop [(n i32/T) (cb Step)] Step
        (if (= n 0) cb (table/call slots 0 [i32/T Step] Step (- n 1) cb)))`))
    const set = fn => client.slots.set(0, fn)
    set(provider.factory)
    assert.equal(client.factory(), provider.increment)
    assert.equal(client.run(), 42)
    set(provider.predicate)
    assert.throws(client.factory, WebAssembly.RuntimeError)
    set(provider.absent)
    assert.equal(client.optional(), null)
    assert.throws(client.factory, WebAssembly.RuntimeError)
    set(provider.echo)
    assert.equal(client.echo(null), null)
    assert.equal(client.echo(provider.increment), provider.increment)
    set(provider.use)
    assert.equal(client.use(provider.increment), 42)
    set(provider.wrong)
    assert.throws(() => client.use(provider.increment), WebAssembly.RuntimeError)
    set(provider.send)
    assert.equal(client.send(provider.increment), undefined)
    assert.equal(client.relay(provider.increment), 0)
    set(provider.consume)
    assert.throws(() => client.send(provider.increment), WebAssembly.RuntimeError)
    set(client.loop)
    assert.equal(client.loop(1000000, provider.increment), provider.increment)
  }
  checkCallbackDispatch()

  const signatures = [
    ['i32/T', 'i32/T', '42', 42], ['bool/T', 'bool/T', 'true', 1],
    ['bool/T', 'i32/T', '17', 17], ['i32/T', 'bool/T', 'false', 0],
    ['unit/T', 'i32/T', '23', 23], ['i32/T', 'unit/T', '()', 0],
  ]
  const matrix = directions(compile => signatures.map(([param, result, body, expected]) => {
    const f = `(FnRef ${param} ${result})`
    const arg = param === 'unit/T' ? '()' : param === 'bool/T' ? 'true' : '3'
    // 'direct' is never taken by reference inside its defining module.
    const direct = instantiate(compile(`(fn direct [(x ${param})] ${result} ${body})`)).direct
    const bytes = compile(`
      (fn/private compute [(x ${param})] ${result} ${body})
      (fn factory [] ${f} (ref/func compute))
      (fn inferred [] ${f} (let cb (ref/func compute) cb))
      (table slots (Nullable ${f}) 1)
      (fn/private populate [] unit/T (table/set slots 0 (ref/nullable (ref/func compute))))
      (start populate)
      (export "slots" (table slots))`)
    const clients = compile(`
      (import/fn factory "p" "factory" [] ${f})
      (import/table slots "p" "slots" (Nullable ${f}) 1)
      (fn use [(cb ${f})] ${result} (apply cb ${arg}))
      (fn accepts [(v funcref)] bool/T (ref/test ${f} v))
      (fn accepts-null [(v funcref)] bool/T (ref/test (Nullable ${f}) v))
      (fn optional [(v funcref)] (Nullable ${f}) (ref/cast (Nullable ${f}) v))
      (fn recover [(v funcref)] ${f} (ref/cast ${f} v))
      (fn invoke [(v funcref)] ${result} (apply (ref/cast ${f} v) ${arg}))
      (fn read [] ${result} (apply (factory) ${arg}))
      (fn tab [] ${result} (table/call slots 0 [${param}] ${result} ${arg}))`)
    const erased = param === 'unit/T' || result === 'unit/T' ? null : instantiate(compile(`
      (table slots funcref 1)
      (export "slots" (table slots))
      (fn invoke [] ${result} (table/call slots 0 [${param}] ${result} ${arg}))`))
    return {direct, expected, clients, erased, versions: variants(bytes).map(bytes => instantiate(bytes))}
  }))
  const [[cases]] = matrix
  for (const [cases, consumers] of matrix) {
    for (const [index, a] of cases.entries()) {
      const {clients, erased} = consumers[index]
      for (const provider of a.versions) {
        const {read, tab, use, accepts, optional, recover, invoke, 'accepts-null': acceptsNull} = instantiate(clients, {p: provider})
        if (erased) {
          erased.slots.set(0, provider.factory())
          assert.equal(erased.invoke(), a.expected)
          for (const b of cases.filter(b => b !== a)) {
            erased.slots.set(0, b.direct)
            assert.throws(() => erased.invoke(), WebAssembly.RuntimeError)
          }
        }
        assert.equal(read(), a.expected)
        assert.equal(tab(), a.expected)
        assert.equal(use(a.direct), a.expected)
        assert.equal(use(provider.inferred()), a.expected)
        assert.equal(accepts(null), 0)
        assert.equal(acceptsNull(null), 1)
        assert.equal(optional(null), null)
        assert.throws(() => recover(null), WebAssembly.RuntimeError)
        assert.equal(accepts(a.direct), 1)
        assert.equal(recover(a.direct), a.direct)
        assert.equal(invoke(a.direct), a.expected)
        for (const b of cases.filter(b => b !== a)) {
          assert.throws(() => use(b.direct), TypeError)
          assert.equal(accepts(b.direct), 0)
          assert.throws(() => optional(b.direct), WebAssembly.RuntimeError)
          assert.throws(() => invoke(b.direct), WebAssembly.RuntimeError)
          for (const other of b.versions) {
            for (const field of ['factory', 'slots']) {
              assert.throws(() => instantiate(clients, {p: {...provider, [field]: other[field]}}), WebAssembly.LinkError)
            }
          }
        }
      }
    }
  }
  // Each identity has the same arity.
  // Compile the consumers separately and in reverse order so module-local type indices cannot stand in for identity.
  {
    const shapes = `
      (struct Point [(x i32/T)])
      (enum (Token A) (Only))
      (struct Node [(visit (FnRef Node Node))])`
    const modules = new Map([['app/left', shapes], ['app/right', shapes]])
    const parts = [
      'text/T', 'byte-array/T', '(Nullable text/T)', '(Nullable byte-array/T)',
      '(array/T text/T)', '(array/T byte-array/T)', '(array/T (Nullable byte-array/T))',
      '(FnRef text/T (Nullable byte-array/T))', '(FnRef byte-array/T (Nullable text/T))',
      'eq/T', '(Nullable eq/T)', 'i31/T', '(Nullable i31/T)', 'arrayref', 'structref',
      'funcref', 'non-null-funcref', 'exception', '(Nullable exception)',
      '(FnRef i32/T i32/T)', '(FnRef bool/T i32/T)', '(FnRef i32/T bool/T)',
      '(Nullable (FnRef i32/T i32/T))', '(FnRef (Nullable eq/T) i32/T)',
      '(FnRef (FnRef i32/T i32/T) i32/T)',
      'a/Point', 'b/Point', '(Nullable a/Point)', '(Nullable b/Point)', 'a/Node', 'b/Node',
      '(a/Token bool/T)', '(a/Token i32/T)', '(b/Token bool/T)',
      '(array/T a/Point)', '(array/T b/Point)', '(array/T i32/T)', '(array/T bool/T)',
      '(FnRef a/Point i32/T)', '(FnRef b/Point i32/T)',
      '(-> i32/T i32/T)', '(-> bool/T i32/T)', '(-> i32/T bool/T)',
      '(Nullable (-> i32/T i32/T))', '(-> text/T i32/T)', '(-> (Nullable text/T) i32/T)',
      '(-> a/Point i32/T)', '(-> b/Point i32/T)', '(-> (-> i32/T) i32/T)',
      '(FnRef (Nullable (-> byte-array/T text/T)))', '(FnRef (-> byte-array/T text/T))',
      '(array/T (-> i32/T i32/T))', '(array/T (-> bool/T i32/T))',
    ]
    const integer = parts.indexOf('(FnRef i32/T i32/T)')
    const boolean = parts.indexOf('(FnRef bool/T i32/T)')
    const providers = compile(`
      (import app/left :as a)
      (import app/right :as b)
      (fn point [] a/Point (new a/Point 42))
    ` + parts.map((part, i) => `(fn pass${i} [(v ${part})] ${part} v)`).join('\n'), modules)
    const clientParts = parts.map(part => part.replace('a/', 'left/').replace('b/', 'right/'))
    const consumers = instantiate(compile(`
      (import app/right :as right)
      (import app/left :as left)
      (fn read [(f funcref) (point left/Point)] i32/T
        (match f
          ((:is (FnRef left/Point left/Point) pass) (get (pass point) x))
          (_ -1)))
    ` + clientParts.map((part, i) => `
      (type/alias F${i} (FnRef ${part} ${part}))
      (fn accepts${i} [(f funcref)] bool/T (ref/test F${i} f))
      (fn cast${i} [(f funcref)] (Nullable F${i}) (ref/cast (Nullable F${i}) f))
      (fn match${i} [(f funcref)] bool/T (match f ((:is F${i} _) true) (_ false)))`).reverse().join('\n') + `
      (fn invoke [(f funcref) (step (FnRef i32/T i32/T))] i32/T
        (match f ((:is F${integer} relay) (apply (relay step) 41)) (_ -1)))`, modules))
    const recursiveClient = compile(`
      (import app/left :as m)
      (import/fn visit "p" "visit" [m/Node] m/Node)
      (fn run [(callback (FnRef m/Node m/Node))] i32/T
        (let node (new m/Node callback)
          (if (ref/same (visit node) node) 42 0)))`, modules)
    const step = instantiate(compile('(fn step [(n i32/T)] i32/T (+ n 1))')).step
    for (const binary of variants(providers)) {
      const api = instantiate(binary)
      for (const [i, part] of parts.entries()) {
        const cast = consumers[`cast${i}`]
        assert.equal(cast(null), null)
        for (const [j, other] of parts.entries()) {
          const f = api[`pass${j}`]
          const label = `${part} accepting ${other}`
          assert.equal(consumers[`accepts${i}`](f), Number(i === j), label)
          assert.equal(consumers[`match${i}`](f), Number(i === j), label)
          if (i === j) assert.equal(cast(f), f, label)
          else assert.throws(() => cast(f), WebAssembly.RuntimeError, label)
        }
      }
      const visit = api[`pass${parts.indexOf('a/Node')}`]
      const other = api[`pass${parts.indexOf('b/Node')}`]
      assert.equal(instantiate(recursiveClient, {p: {visit}}).run(visit), 42)
      assert.throws(() => instantiate(recursiveClient, {p: {visit: other}}), WebAssembly.LinkError)
      assert.equal(consumers.read(api[`pass${parts.indexOf('a/Point')}`], api.point()), 42)
      assert.equal(consumers.read(api[`pass${parts.indexOf('b/Point')}`], api.point()), -1)
      assert.equal(consumers.invoke(api[`pass${integer}`], step), 42)
      assert.equal(consumers.invoke(api[`pass${boolean}`], step), -1)
    }
  }

  // The closure captures a value in a concrete environment subtype.
  // Its public base and call signature must agree across compilations.
  const closures = signatures.map(([param, result, body, expected]) => {
    const ty = `(-> ${param} ${result})`
    const arg = param === 'unit/T' ? '()' : param === 'bool/T' ? 'true' : '3'
    // Hold the outer result constant so only the closure distinguishes consumers.
    const call = `(step ${arg})`
    const asInt = result === 'unit/T' ? `(do ${call} 0)` : result === 'bool/T' ? `(if ${call} 1 0)` : call
    const provider = compile(`
      (fn make [(captured ${result})] ${ty} (lambda [x] captured))
      (fn get-closure [] ${ty} (make ${body}))
      (fn consume [(step ${ty})] i32/T ${asInt})
      (fn factory [] (FnRef ${ty}) (ref/func get-closure))`)
    const client = compile(`
      (import/fn factory "p" "factory" [] (FnRef ${ty}))
      (fn read [] ${result} (apply (apply (factory)) ${arg}))`)
    const probe = instantiate(compile(`
      (type/alias Step ${ty})
      (fn is-step [(v (Nullable eq/T))] bool/T (ref/test Step v))
      (fn optional-step [(v (Nullable eq/T))] (Nullable Step) (ref/cast (Nullable Step) v))
      (fn call-step [(v (Nullable eq/T))] i32/T
        (let step (ref/cast Step v) ${asInt}))
      (fn match-step [(v (Nullable eq/T))] i32/T
        (match v ((:is Step step) ${asInt}) ((struct _) -1) (null -2) (_ -3)))
      (type/alias Consume (FnRef ${ty} i32/T))
      (type/alias Make (FnRef ${ty}))
      (fn accepts [(f funcref)] bool/T (ref/test Make f))
      (fn takes [(f funcref)] bool/T (ref/test Consume f))
      (fn invoke [(f funcref) (g funcref)] i32/T
        (apply (ref/cast Consume g) (apply (ref/cast Make f))))
      (fn checked [(f funcref) (g funcref)] i32/T
        (match f
          ((:is Make make) (match g ((:is Consume use) (use (make))) (_ -2)))
          (_ -1)))`))
    return {expected, client, probe, versions: variants(provider).map(bytes => instantiate(bytes))}
  })
  for (const a of closures) {
    const {probe, versions: [own]} = a
    assert.equal(probe['is-step'](null), 0)
    assert.equal(probe['optional-step'](null), null)
    assert.throws(() => probe['call-step'](null), WebAssembly.RuntimeError)
    assert.equal(probe['match-step'](null), -2)
    assert.equal(probe.checked(null, own.consume), -1)
    assert.equal(probe.checked(own.factory(), null), -2)
    for (const b of closures) {
      for (const p of b.versions) {
        const make = p.factory()
        const step = p['get-closure']()
        assert.equal(probe['is-step'](step), Number(a === b))
        assert.equal(probe['match-step'](step), a === b ? a.expected : -1)
        if (a === b) {
          assert.equal(probe['optional-step'](step), step)
          assert.equal(probe['call-step'](step), a.expected)
        } else {
          assert.throws(() => probe['optional-step'](step), WebAssembly.RuntimeError)
          assert.throws(() => probe['call-step'](step), WebAssembly.RuntimeError)
        }
        assert.equal(probe.accepts(make), Number(a === b))
        assert.equal(probe.takes(p.consume), Number(a === b))
        if (a === b) {
          assert.equal(instantiate(a.client, {p}).read(), a.expected)
          assert.equal(probe.invoke(make, own.consume), a.expected)
          assert.equal(probe.checked(own.factory(), p.consume), a.expected)
        } else {
          assert.throws(() => instantiate(a.client, {p}), WebAssembly.LinkError)
          assert.throws(() => probe.invoke(make, own.consume), WebAssembly.RuntimeError)
          assert.throws(() => probe.invoke(own.factory(), p.consume), WebAssembly.RuntimeError)
          assert.equal(probe.checked(make, own.consume), -1)
          assert.equal(probe.checked(own.factory(), p.consume), -2)
        }
      }
    }
  }
  {
    // Isolate each result position.
    // The outer arrays have identical storage, and the inner closures differ only in a scalar parameter.
    const types = `(import std/pair)
      (type/alias Ints (array/T (-> i32/T i32/T)))
      (type/alias Flags (array/T (-> bool/T i32/T)))`
    const p = instantiate(compile(`${types}
      (fn make [(n i32/T)] Ints (array/literal (-> i32/T i32/T) (lambda [x] (+ n x))))
      (fn both [] (pair/T Ints Flags)
        (pair/make (make 40) (array/literal (-> bool/T i32/T) (lambda [flag] (if flag 2 0)))))
      (export/values "split" both)`))
    const client = compile(`${types}
      (import/values split "p" "split" [] (pair/T Ints Flags))
      (fn read [] i32/T
        (let [ns flags] (split)
          (+ (apply (array/get ns 0) 0) (apply (array/get flags 0) true))))`)
    assert.equal(instantiate(client, {p}).read(), 42)
    for (const [left, right] of [['Flags', 'Flags'], ['Ints', 'Ints']]) {
      const mismatch = compile(`${types}
        (import/values split "p" "split" [] (pair/T ${left} ${right}))
        (fn read [] i32/T (let [a b] (split) (+ (array/length a) (array/length b))))`)
      assert.throws(() => instantiate(mismatch, {p}), WebAssembly.LinkError)
    }
  }
  const patterns = instantiate(compile(`
    (type/alias Flag (FnRef bool/T bool/T))
    (type/alias Number (FnRef i32/T i32/T))
    (enum Event (First funcref) (Second funcref))
    (fn top [(v funcref) (allow bool/T)] i32/T
      (match v
        ((:is Flag cb) :when allow (if (apply cb true) 11 12))
        ((:is Flag _) 13)
        ((:is Number cb) (apply cb 0))
        (null -1)
        ((non-null _) -2)))
    (fn required [(v non-null-funcref)] i32/T
      (match v ((:is Number cb) (apply cb 3)) (_ -2)))
    (fn nested [(v funcref) (left bool/T)] i32/T
      (match (if left (variant Event First v) (variant Event Second v))
        ((:or (First (:is Flag cb)) (Second (:is Flag cb))) :when (apply cb true) 11)
        ((First (:is Number cb)) (apply cb 0))
        ((:or (First null) (Second null)) -1)
        (_ -2)))`))
  const integer = cases[0].direct
  const boolean = cases[1].direct
  assert.equal(patterns.top(integer, 1), 42)
  assert.equal(patterns.top(boolean, 1), 11)
  assert.equal(patterns.top(boolean, 0), 13)
  assert.equal(patterns.top(null, 0), -1)
  assert.equal(patterns.top(cases[2].direct, 0), -2)
  assert.equal(patterns.required(integer), 42)
  assert.equal(patterns.required(boolean), -2)
  for (const left of [0, 1]) {
    assert.equal(patterns.nested(boolean, left), 11)
    assert.equal(patterns.nested(integer, left), left ? 42 : -2)
    assert.equal(patterns.nested(null, left), -1)
  }
  const order = instantiate(compile(`
    (global (mut count) i32/T 0)
    (fn visits [] i32/T (global/get count))
    (fn/private stamp [(f funcref)] funcref (do (global/set count (+ (visits) 1)) f))
    (fn test [(f funcref)] bool/T (ref/test (FnRef bool/T bool/T) (stamp f)))
    (fn call [(f funcref)] bool/T
      (apply (ref/cast (FnRef bool/T bool/T) (stamp f))
        (do (global/set count (+ (visits) 100)) true)))`))
  assert.equal(order.test(cases[0].direct), 0)
  assert.equal(order.visits(), 1)
  assert.throws(() => order.call(cases[0].direct), WebAssembly.RuntimeError)
  assert.equal(order.visits(), 2)
  assert.equal(order.call(cases[1].direct), 1)
  assert.equal(order.visits(), 103)
  const resume = compile(`
    (import/fn factory "p" "factory" [] (FnRef bool/T bool/T))
    (fn run [] i32/T (if (cont/resume (cont/new (factory)) true) 42 0))`)
  const target = join(work, 'consumer.wasm')
  const providerFile = join(work, 'provider.wasm')
  writeFileSync(target, resume)
  for (const [param, result, body] of signatures.slice(0, 2)) {
    writeFileSync(providerFile, compile(`
      (fn read [(x ${param})] ${result} ${body})
      (fn factory [] (FnRef ${param} ${result}) (ref/func read))`))
    const run = spawnSync('wasmtime', ['run', '-W', 'stack-switching=y', '--preload', `p=${providerFile}`, '--invoke', 'run', target], {encoding: 'utf8'})
    if (param === 'bool/T') {
      assert.equal(run.status, 0, run.stderr)
      assert.equal(run.stdout.trim(), '42')
    } else {
      assert.notEqual(run.status, 0)
      assert.match(run.stderr, /incompatible import type|type mismatch/)
    }
  }
  for (const [type, value] of [
    ['i64/T', '(i64/literal "9007199254740993")'],
    ['f32/T', '(f32/literal "1.5")'], ['f64/T', '(f64/literal 2.25)'],
    ['v128/T', '(i32x4/splat 42)'],
  ]) {
    const raw = instantiate(compile(`(fn value [] ${type} ${value})`)).value
    const result = type === 'v128/T' ? '(i32x4/extract-lane x 0)' : 'x'
    const outputType = type === 'v128/T' ? 'i32/T' : type
    const {call} = instantiate(compile(`
      (fn call [(v funcref)] ${outputType}
        (let x (apply (ref/cast (FnRef ${type}) v)) ${result}))`))
    const expected = {'i64/T': 9007199254740993n, 'f32/T': 1.5, 'f64/T': 2.25, 'v128/T': 42}
    assert.equal(call(raw), expected[type])
  }
  const wide = index => Array.from({length: 129}, (_, i) => i === index ? 'bool/T' : 'i32/T')
  const args = wide(128)
  const check = instantiate(compile(`(fn take [(f (FnRef ${args.join(' ')} i32/T))] i32/T 1)`)).take
  for (const position of [127, 128]) {
    const params = wide(position).map((ty, i) => `(p${i} ${ty})`)
    const {direct} = instantiate(compile(`(fn direct [${params.join(' ')}] i32/T 42)`))
    if (position === 128) assert.equal(check(direct), 1)
    else assert.throws(() => check(direct), TypeError)
  }
} finally {
  rmSync(work, {recursive: true, force: true})
}

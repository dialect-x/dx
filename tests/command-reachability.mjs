// Execute remapped references independently of the compiler's WAT names.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

import {readFile} from '../tools/check-source.mjs'
import {createCompilerSession} from '../tools/compiler-session.mjs'

const dx = fileURLToPath(new URL('../dx', import.meta.url))
const dir = mkdtempSync(join(tmpdir(), 'dx compact '))
const source = join(dir, 'command.dx')
const wasm = join(dir, 'command.wasm')
try {
  writeFileSync(join(dir, 'model.dx'), '(struct Check [(x i32/T)])')
  writeFileSync(source, `(import model)
(import/fn record "host" "record" [i32/T] unit/T)
(fn unused [] i32/T 99)
(fn unused-factory [] (-> i32/T) (lambda [] i32/T 100))
(global title text/T "abc")
(fn boot [] unit/T (record (text/code-unit-length (global/get title))))
(start boot)
(fn dead [] text/T "discard")
(fn callback [] i32/T (text/code-unit-length "four"))
(table slots funcref 1)
(elements slots 0 [callback])
(fn unused-before-global [] i32/T 101)
(fn remembered [] i32/T 5)
(global saved (FnRef i32/T) (ref/func remembered))
(fn adapter-target [] i32/T 6)
(fn unused-adapter [] (-> i32/T) adapter-target)
(fn provider [] (-> i32/T) adapter-target)
(fn main [] unit/T
  (let/* [(f (provider))
      (g (lambda [] i32/T (+ (f) 1)))]
    (do
      (record (table/call slots 0 [] i32/T))
      (record (apply (global/get saved)))
      (record (g)))))
(fn after [] unit/T (record 8))
(fn exposed [] unit/T (after))
(export/values "send" exposed)
(fn choose [(flag bool/T)] i32/T (if flag 9 10))
(export "choose" choose)
(struct Head [(links (array/T Link))])
(enum Link (End) (Next Head text/T byte-array/T))
(struct Dead [(link Link)])
(fn root [] (Nullable Head) (ref/null Head))
(export "root" root)
(fn test-model [(value (Nullable eq/T))] bool/T (ref/test model/Check value))
(export "test-model" test-model)
(fn helpers [] bool/T
  (text/= (text/slice "abcd" 1 3)
    (text/from-code-units (array/literal i32/T 98 99) 0 2)))
(export "helpers" helpers)`)
  execFileSync(dx, ['build', source, '-o', wasm, '--source-map'])
  const seen = []
  const {instance} = await WebAssembly.instantiate(readFileSync(wasm), {host: {record: n => seen.push(n)}})
  assert.deepEqual(Object.keys(instance.exports).sort(), ['_start', 'choose', 'helpers', 'root', 'send', 'test-model'])
  assert.deepEqual(seen, [3])
  instance.exports._start()
  assert.deepEqual(seen, [3, 4, 5, 7])
  instance.exports.send()
  assert.deepEqual(seen, [3, 4, 5, 7, 8])
  assert.equal(instance.exports.choose(0), 10)
  assert.equal(instance.exports.choose(2), 9)
  assert.equal(instance.exports.root(), null)
  assert.equal(instance.exports['test-model'](null), 0)
  assert.equal(instance.exports.helpers(), 1)

  // Interleave dead imports with live imports and boolean adapters.
  // Each surviving host function is reachable through a different kind of edge.
  writeFileSync(source, `(import std/pair)
(import/fn lost "missing" "lost" [] bool/T)
(import/fn initialize "host" "init" [] unit/T)
(import/fn in-table "host" "table" [] i32/T)
(import/global seed "host" "seed" i32/T)
(import/fn gone "missing" "gone" [bool/T] unit/T)
(import/fn truth "host" "truth" [] bool/T)
(import/fn saved "host" "saved" [] i32/T)
(import/values values "host" "values" [] (pair/T i32/T i32/T))
(import/values flags "host" "flags" [] (pair/T bool/T i32/T))
(import/fn echo "host" "echo" [i32/T] i32/T)
(import/fn last "missing" "last" [] i32/T)
(start initialize)
(table slots funcref 1)
(elements slots 0 [in-table])
(global original (FnRef i32/T) (ref/func saved))
(fn unused [] unit/T (do (lost) (gone false) (ref/func last) ()))
(fn dispatch [] i32/T (table/call slots 0 [] i32/T))
(fn from-global [] i32/T (apply (global/get original)))
(fn both [] (pair/T i32/T i32/T) (values))
(fn normalized [] (pair/T bool/T i32/T) (flags))
(fn main [] unit/T ())
(export "table" dispatch)
(export "global" from-global)
(export "flag" truth)
(export "echo" echo)
(export/values "both" both)
(export/values "normalized" normalized)`)
  execFileSync(dx, ['build', source, '-o', wasm, '--source-map'])
  const module = new WebAssembly.Module(readFileSync(wasm))
  const fields = WebAssembly.Module.imports(module).map(item => item.name)
  assert.deepEqual(fields, ['init', 'table', 'seed', 'truth', 'saved', 'values', 'flags', 'echo'])
  let initialized = 0
  const api = new WebAssembly.Instance(module, {host: {
    init() { initialized++ }, table: () => 17, seed: 0, truth: () => 9, saved: () => 23,
    values: () => [3, 4], flags: () => [-1, 5], echo: n => n
  }}).exports
  assert.equal(initialized, 1)
  assert.equal(api.table(), 17)
  assert.equal(api.global(), 23)
  assert.equal(api.flag(), 1)
  assert.equal(api.echo(29), 29)
  assert.deepEqual(api.both(), [3, 4])
  assert.deepEqual(api.normalized(), [1, 5])

  writeFileSync(source, `(import/global seed "host" "seed" i32/T)
(global dead text/T "discard this")
(global title text/T "abc")
(global alias text/T (global/get title))
(global base i32/T (+ (global/get seed) 1))
(global unused i32/T 55)
(global copy i32/T (* (global/get base) 2))
(global address i32/T 7)
(global offset i32/T 1)
(memory heap 1)
(data heap (global/get address) [42])
(global callback funcref (ref/func size))
(table slots funcref 2)
(elements slots (global/get offset) [(global/get callback)])
(fn size [] i32/T (text/code-unit-length (global/get alias)))
(fn main [] unit/T ())
(export "copy" (global copy))
(export "heap" (memory heap))
(export "slots" (table slots))`)
  execFileSync(dx, ['build', source, '-o', wasm])
  const compact = await WebAssembly.instantiate(readFileSync(wasm), {host: {seed: 20}})
  const {copy, heap, slots} = compact.instance.exports
  assert.equal(copy.value, 42)
  assert.equal(new Uint8Array(heap.buffer)[7], 42)
  assert.equal(slots.get(1)(), 3)

  // The exported alias closes a callback cycle.
  // A different callback survives only through a table, despite also having a dead global.
  writeFileSync(source, `(import/fn unused "absent" "unused" [bool/T] i32/T)
(import/fn shared "host" "shared" [] i32/T)
(import/fn notify "host" "notify" [i32/T] unit/T)
(global dead funcref (ref/func unused))
(global other funcref (ref/func shared))
(global recur (FnRef i32/T i32/T) (ref/func count))
(global alias (FnRef i32/T i32/T) (global/get recur))
(fn count [(n i32/T)] i32/T
  (if (= n 0) 42 (apply (global/get recur) (- n 1))))
(table callbacks funcref 1)
(elements callbacks 0 [shared])
(global native funcref (ref/values send))
(fn send [(flag bool/T)] unit/T (notify (if flag 1 0)))
(global imported funcref (ref/values notify))
(fn main [] unit/T ())
(export "count" (global alias))
(export "table" (table callbacks))
(export "send" (global native))
(export "notify" (global imported))`)
  execFileSync(dx, ['build', source, '-o', wasm])
  const events = []
  const callbacks = await WebAssembly.instantiate(readFileSync(wasm), {
    host: {shared: () => 17, notify: n => events.push(n)}
  })
  const exported = callbacks.instance.exports
  assert.equal(exported.count.value(4), 42)
  assert.equal(exported.table.get(0)(), 17)
  exported.send.value(2)
  exported.notify.value(7)
  assert.deepEqual(events, [1, 7])

  const direct = `(fn live [(x bool/T)] i32/T (if x 42 0))
(fn main [] unit/T (do (live true) ()))`
  // These fixtures change one command repeatedly.
  // Keep the compiler warm and compare against the launcher on demand.
  // Source maps use the CLI above.
  const compiler = createCompilerSession(readFile)
  const verifyCLI = process.argv.includes('--verify-cli')
  function build(program) {
    const input = compiler.compile_command(source, program)
    const binary = execFileSync('wasm-tools', ['strip', '-d', '^name$', '-'], {input})
    if (verifyCLI) {
      writeFileSync(source, program)
      execFileSync(dx, ['build', source, '-o', wasm])
      assert.deepEqual(binary, readFileSync(wasm), program)
    }
    return binary
  }
  {
    // Count prefixes on descent, then append digits on the way out.
    // The callback captures 22 even though the argument shadows x with 20.
    const depth = 1024
    let value = '(do (if stop (return 17) ()) (let x 20 x))'
    for (let i = 0; i < depth; i++) {
      value = `(do (visit cell) ${value})`
      const body = i === 0 ? '(do (mark cell 2) x)' :
        i === depth - 1 ? '(do (mark cell 3) x)' : 'x'
      value = i % 3 === 0 ? `(let/* [(x ${value})] ${body})` :
        `(let ${i % 3 === 1 ? '(x i32/T)' : 'x'} ${value} ${body})`
    }
    const program = `(struct Cell [(mut trace i32/T)])
(fn visit [(cell Cell)] unit/T
  (set cell trace (+ (get cell trace) 1)))
(fn mark [(cell Cell) (digit i32/T)] unit/T
  (set cell trace (+ (* (get cell trace) 10) digit)))
(fn (through A B) [(value A) (step (-> A B))] B (step value))
(fn inner [(cell Cell) (stop bool/T) (x i32/T)] i32/T
  (let step (lambda [n] (do (mark cell 4) (+ n x)))
    (through ${value} step)))
(fn run [(stop bool/T)] i32/T
  (let/* [(cell (new Cell 0)) (result (inner cell stop 22))]
    (+ (* (get cell trace) 100) result)))
(export "run" run)
(fn main [] unit/T ())`
    const inferred = build(program)
    assert.deepEqual(inferred, build(program.replace('[n]', '[(n i32/T)]')))
    const {instance} = await WebAssembly.instantiate(inferred)
    assert.equal(instance.exports.run(0), depth * 100000 + 23442)
    assert.equal(instance.exports.run(1), depth * 100 + 17)
  }
  {
    // A fresh Some or Ok can disappear, but the payload must stay live.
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
      const bytes = build(program(expr))
      const {instance} = await WebAssembly.instantiate(bytes, {host: {observe(x) { seen.push(x); return x }}})
      if (trap) assert.throws(() => instance.exports._start(), WebAssembly.RuntimeError)
      else instance.exports._start()
      assert.deepEqual(seen, expected)
      return bytes
    }
    const direct = build(program('(observe x)'))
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
      const {instance} = await WebAssembly.instantiate(build(program(expr)), {host: {log(x) { events.push(x); return x }}})
      assert.equal(instance.exports.read(1, 7), 42)
      assert.equal(instance.exports.read(0, 7), expected)
      assert.deepEqual(events, [1, 0, expected - 1])
    }
    const translate = `(match (r/or-else
      (if (= flag 0) (variant (r/T i32/T i32/T) Err n) (variant _ Ok n))
      (lambda [code] (variant (r/T i32/T text/T) Err (if (= code n) "retry" "bad"))))
      ((Ok value) value)
      ((Err message) (text/code-unit-length message)))`
    const changed = await WebAssembly.instantiate(build(program(translate)))
    assert.equal(changed.instance.exports.read(1, 41), 42)
    assert.equal(changed.instance.exports.read(0, 41), 6)
    const identity = `(let input (variant (r/T i32/T i32/T) Ok n)
      (if (ref/same input (r/or-else input (lambda [e] (variant (r/T i32/T i32/T) Err e)))) 0 n))`
    const fresh = await WebAssembly.instantiate(build(program(identity)))
    assert.equal(fresh.instance.exports.read(0, 41), 42)
    const trap = '(o/value-or-else (if (= flag 0) (variant (o/T i32/T) None) (variant _ Some n)) (lambda [] (trap)))'
    const {instance} = await WebAssembly.instantiate(build(program(trap)))
    assert.equal(instance.exports.read(1, 41), 42)
    assert.throws(() => instance.exports.read(0, 41), WebAssembly.RuntimeError)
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
    const direct = build(lazy)
    const matched = build(explicit)
    assert.ok(direct.length <= matched.length)
    for (const bytes of [direct, matched]) {
      const {instance} = await WebAssembly.instantiate(bytes)
      instance.exports._start()
    }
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
    const direct = build(mapped)
    const previous = build(nested)
    assert.ok(direct.length <= previous.length)
    for (const bytes of [direct, previous]) {
      const {instance} = await WebAssembly.instantiate(bytes)
      instance.exports._start()
    }
  }
  {
    // Both the boolean adapter and a call with no live result locals must survive import compaction.
    // An ignored result cannot suppress a trap.
    const resultModule = new WebAssembly.Module(build(`(import std/pair)
(import/values unused "missing" "dead" [] (pair/T i32/T i32/T))
(import/values read "host" "read" [] (pair/T bool/T i32/T))
(import/values check "host" "check" [] (pair/T i32/T (pair/T bool/T i64/T)))
(fn main [] unit/T ())
(fn selected [] bool/T (let [ok n] (read) ok))
(fn ignored [] i32/T (let [_ _] (check) 42))
(export "selected" selected)
(export "ignored" ignored)`))
    assert.deepEqual(WebAssembly.Module.imports(resultModule).map(item => item.name), ['read', 'check'])
    const effects = []
    const results = new WebAssembly.Instance(resultModule, {host: {
      read() { effects.push('read'); return [-7, 12] },
      check() { effects.push('check'); throw new Error('host failed') },
    }}).exports
    assert.equal(results.selected(), 1)
    assert.throws(() => results.ignored(), /host failed/)
    assert.deepEqual(effects, ['read', 'check'])
  }
  {
    const program = `(fn answer [] i32/T (twice 40))
(export "answer" answer)
(fn/private twice [(x i32/T)] _ (inc (inc x)))
(fn/private inc [(x i32/T)] _ (+ x 1))
(fn main [] unit/T ())`
    const inferred = build(program)
    assert.deepEqual(inferred, build(program.replaceAll(' _ ', ' i32/T ')))
    const {instance} = await WebAssembly.instantiate(inferred)
    assert.equal(instance.exports.answer(), 42)
  }
  {
    const program = `(fn/private (capture A) [(x A)] _ (lambda [] x))
(fn/private (identity T) [(x T)] _ x)
(fn answer [] i32/T
  (if (apply (capture (identity true))) (apply (capture (identity 42))) 0))
(export "answer" answer)
(fn main [] unit/T ())`
    const inferred = build(program)
    const typed = program.replace(' _ (lambda', ' (-> A) (lambda').replace(' _ x)', ' T x)')
    assert.deepEqual(inferred, build(typed))
    const {instance} = await WebAssembly.instantiate(inferred)
    assert.equal(instance.exports.answer(), 42)
  }
  {
    const program = `(import std/option)
(fn/private (wrap A) [(x A)] (option/T _) (variant _ Some x))
(fn/private read [(n i32/T)] (option/T _)
  (if (= n 0) (return (variant _ None)) (wrap n)))
(fn answer [] i32/T (+ (option/value-or (read 0) 2) (option/value-or (read 40) 0)))
(export "answer" answer)
(fn main [] unit/T ())`
    const inferred = build(program)
    const explicit = program.replace('(option/T _)', '(option/T A)').replace('(option/T _)', '(option/T i32/T)')
    assert.deepEqual(inferred, build(explicit))
    const {instance} = await WebAssembly.instantiate(inferred)
    assert.equal(instance.exports.answer(), 42)
  }
  {
    const program = `(import std/option)
(fn answer [] i32/T
  (let offset 2
    (let wrap (lambda [(x i32/T)] (option/T _)
        (if (= x 0) (return (variant _ None)) (variant _ Some (+ x offset))))
      (+ (option/value-or (wrap 0) 1) (option/value-or (wrap 39) 0)))))
(export "answer" answer)
(fn main [] unit/T ())`
    const inferred = build(program)
    assert.deepEqual(inferred, build(program.replace('(option/T _)', '(option/T i32/T)')))
    const {instance} = await WebAssembly.instantiate(inferred)
    assert.equal(instance.exports.answer(), 42)
  }
  {
    const program = `(import std/result)
(fn answer [] i32/T
  (let offset 2
    (apply (lambda [(x (result/T _ bool/T)) (n _)]
        (+ (result/value-or x 0) n))
      (variant _ Ok 40) offset)))
(export "answer" answer)
(fn main [] unit/T ())`
    const inferred = build(program)
    const explicit = program.replace('(result/T _ bool/T)', '(result/T i32/T bool/T)').replace('(n _)', '(n i32/T)')
    assert.deepEqual(inferred, build(explicit))
    const {instance} = await WebAssembly.instantiate(inferred)
    assert.equal(instance.exports.answer(), 42)
  }
  // Known targets need neither a closure adapter nor a runtime dispatch.
  const named = `(fn (identity A) [(x A)] A x)
(fn increment [(x i32/T)] i32/T (+ x 1))
(fn answer [] i32/T (apply increment (apply identity 41)))
(export "answer" answer)
(fn main [] unit/T ())`
  const applied = build(named)
  assert.deepEqual(applied, build(named.replaceAll('(apply ', '(')))
  const genericCalls = named.replace('(apply increment (apply identity 41))',
    '(if (identity true) (increment (identity 41)) 0)')
  const genericAliases = named.replace('(apply increment (apply identity 41))',
    '(let/* [(keep identity) (pass keep)] (if (keep true) (increment (apply pass 41)) 0))')
  assert.deepEqual(build(genericAliases), build(genericCalls))
  const {instance: known} = await WebAssembly.instantiate(applied)
  assert.equal(known.exports.answer(), 42)

  {
    const aliases = named.replace('(apply increment (apply identity 41))',
      '(let/* [(f increment) (g f) ((id (-> i32/T i32/T)) identity)] (apply g (id 41)))')
    assert.deepEqual(build(aliases), applied)
    const program = `(import/fn trace "host" "trace" [i32/T] i32/T)
(import/fn notify "host" "notify" [bool/T] unit/T)
(fn inc [(x i32/T)] i32/T (+ x 1))
(fn dec [(x i32/T)] i32/T (- x 1))
(fn twice [(flag bool/T)] i32/T
  (let f (if flag inc dec)
    (f (apply f 40))))
(fn shadow [] i32/T
  (let f inc
    (+ (let f dec (f 21)) (f 21))))
(fn escape [(flag bool/T)] (-> i32/T i32/T)
  (let f inc (if flag f (lambda [x] (f (f x))))))
(fn dynamic [(flag bool/T)] i32/T
  (let g (escape flag) (g 40)))
(fn captured [(n i32/T)] i32/T
  (let/* [(f inc) (g (lambda [(f (-> i32/T i32/T))] (f n)))]
    (+ (g dec) (f n))))
(fn effects [] i32/T
  (let/* [(f trace) (g notify) (h (do (f 1) inc))]
    (do (g true) (apply h (apply f 41)))))
(export "twice" twice)
(export "shadow" shadow)
(export "dynamic" dynamic)
(export "captured" captured)
(export "effects" effects)
(fn main [] unit/T ())`
    const events = []
    const {instance} = await WebAssembly.instantiate(build(program), {host: {
      trace(n) { events.push(n); return n },
      notify(n) { events.push('notify ' + n) }
    }})
    const api = instance.exports
    assert.equal(api.twice(1), 42)
    assert.equal(api.twice(0), 38)
    assert.equal(api.shadow(), 42)
    assert.equal(api.dynamic(1), 41)
    assert.equal(api.dynamic(0), 42)
    assert.equal(api.captured(21), 42)
    assert.equal(api.effects(), 42)
    assert.deepEqual(events, [1, 'notify 1', 41])
  }

  {
    const direct = `(import/fn log "host" "log" [i32/T] unit/T)
(fn inc [(n i32/T)] i32/T (+ n 1))
(fn answer [] i32/T (do (log 1) (inc 41)))
(export "answer" answer)
(fn main [] unit/T ())`
    const baseline = build(direct)
    for (const body of [
      '(let f (do (log 1) inc) (f 41))',
      '(let f (let g inc (do (log 1) g)) (apply f 41))',
      '(apply (do (log 1) inc) 41)',
      '(apply (lambda [f] (f 41)) (do (log 1) inc))'
    ]) {
      assert.deepEqual(build(direct.replace('(do (log 1) (inc 41))', body)), baseline, body)
    }

    const program = `(import/fn trace "host" "trace" [i32/T] i32/T)
(fn inc [(x i32/T)] i32/T (+ x 1))
(fn repeated [] i32/T
  (let f (do (trace 1) (let g inc (do (trace 2) g)))
    (do (trace 3) (f (apply f (trace 40))))))
(fn selected [(flag bool/T)] i32/T
  (apply (if (do (trace 4) flag)
    (do (trace 5) inc)
    (do (trace 6) inc))
    (trace 41)))
(fn stop [(n i32/T)] i32/T
  (let f (do (trace 7) (if (= n 1) (return 42) (if (= n 0) (trap) ())) inc)
    (f (trace 0))))
(fn leave-now [] i32/T
  (apply (do (trace 8) inc) (return (trace 42))))
(fn escape [] (-> i32/T i32/T)
  (let f (do (trace 9) inc)
    (do (trace (f 10)) f)))
(fn use [] i32/T
  (let g (escape) (g (trace 41))))
(export "repeated" repeated)
(export "selected" selected)
(export "stop" stop)
(export "leave" leave-now)
(export "use" use)
(fn main [] unit/T ())`
    const events = []
    const {instance} = await WebAssembly.instantiate(build(program), {
      host: {trace(n) { events.push(n); return n }}
    })
    const api = instance.exports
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
    const shared = build(repeated)
    const direct = build(`(fn answer [] i32/T (inc (inc 40)))
(export "answer" answer)
(fn main [] unit/T ())
(fn inc [(x i32/T)] i32/T (+ x 1))`)
    assert.deepEqual(shared, direct)
    const {instance} = await WebAssembly.instantiate(shared)
    assert.equal(instance.exports.answer(), 42)
  }

  {
    const captured = build(`(fn answer [(offset i32/T)] i32/T
  (let add (lambda [(x i32/T)] (+ x offset)) (add (add 40))))
(export "answer" answer)
(fn main [] unit/T ())`)
    assert.deepEqual(captured, build(`(fn answer [(offset i32/T)] i32/T
  (add offset (add offset 40)))
(export "answer" answer)
(fn main [] unit/T ())
(fn add [(offset i32/T) (x i32/T)] i32/T (+ x offset))`))

    const bytes = build(`(import/fn trace "host" "trace" [i32/T] i32/T)
(fn factory [(a i32/T) (b i32/T)] (-> i32/T i32/T)
  (let f (lambda [(x i32/T)] (let delta (- a b) (+ x delta)))
    (do (trace (f 0)) f)))
(fn distinct [(flag bool/T)] i32/T
  (let/* [(first (factory 5 3))
      (second (factory 12 7))
      (chosen (if flag first second))]
    (chosen (first (second 30)))))
(export "distinct" distinct)
(fn shadow [] i32/T
  (let/* [(a (trace 5))
      (b (trace 4))
      (add (lambda [(x i32/T)] (+ x (- a b))))
      (alias add)
      (a 39)]
    (alias (add (+ (trace a) (trace 1))))))
(export "shadow" shadow)
(fn nested [(outer i32/T)] i32/T
  (let build (lambda [(x i32/T)]
    (lambda [(y i32/T)] (+ outer (+ x y))))
    (apply (build 2) (apply (build 3) 35))))
(export "nested" nested)
(fn enclosing [(base i32/T)] (-> i32/T i32/T)
  (lambda [(offset i32/T)]
    (let add (lambda [(x i32/T)] (+ x (+ base offset)))
      (add (add 30)))))
(fn inside [] i32/T (apply (enclosing 4) 2))
(export "inside" inside)
(fn mutable [] i32/T
  (let/* [(cell (array/literal i32/T 1))
      (read (lambda [] (array/get cell 0)))
      (before (read))]
    (do (array/set cell 0 41) (+ before (read)))))
(export "mutable" mutable)
(fn via-closure [(offset i32/T)] (-> i32/T i32/T)
  (let add (lambda [(x i32/T)] (+ offset x))
    (do (trace (add 0)) (lambda [(n i32/T)] (add (add n))))))
(fn via [] i32/T (apply (via-closure 2) 38))
(export "via" via)
(fn stop [(offset i32/T)] i32/T
  (let f (lambda [(x i32/T) (y i32/T)] (trace (+ offset (+ x y))))
    (do (f (trace 1) (trace 2)) (f (return 42) (trace 3)))))
(export "stop" stop)
(fn main [] unit/T ())`)
    const events = []
    const {instance} = await WebAssembly.instantiate(bytes, {
      host: {trace(n) { events.push(n); return n }}
    })
    const api = instance.exports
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
    const local = `(fn answer [] i32/T (let x 41 (+ x 1)))
(export "answer" answer)
(fn main [] unit/T ())`
    const expected = build(local)
    assert.deepEqual(expected, build(local.replace(
      '(let x 41 (+ x 1))', '(apply (lambda [x] (+ x 1)) 41)')))
    for (const body of [
      '(apply (as (-> _ i32/T) (lambda [x] (+ x 1))) 41)',
      '(let (add (-> _ i32/T)) (lambda [x] (+ x 1)) (add 41))',
      '(let (add (-> _ _)) (lambda [x] (+ x 1)) (apply add 41))',
      '(let add (lambda [x] (+ x 1)) (add 41))',
      '(let/* [(add (lambda [x] (+ x 1))) (run add)] (run 41))',
      '(let/* [(add (lambda [x] (+ x 1))) ((run (-> _ _)) add)] (run 41))',
      '(let/* [(add (lambda [x] (+ x 1))) ((pass (-> _ i32/T)) add) ((run (-> i32/T _)) pass)] (apply run 41))',
      '(let/* [(add (lambda [(x i32/T)] (+ x 1))) (pass add) (run pass)] (apply run 41))',
      '(let/* [((add (-> _ _)) (lambda [x] (+ x 1))) (pass add) (run pass)] (apply run 41))',
      '(let add (lambda [(x _)] (+ x 1)) (apply add 41))',
      '(let add (lambda [(x i32/T)] (+ x 1)) (add 41))',
      '(let (add (-> i32/T i32/T)) (lambda [x] (+ x 1)) (apply add 41))'
    ]) assert.deepEqual(build(local.replace('(let x 41 (+ x 1))', body)), expected)
  }

  {
    const bytes = build(`(import std/option :as o)
(import/fn trace "host" "trace" [i32/T] i32/T)
(tag failed [i32/T])
(fn fail [(n i32/T)] i32/T (throw failed n))
(fn guarded [(offset i32/T)] i32/T
  (let action (lambda [(n i32/T)] (try (fail n) (catch failed [x] (+ offset x))))
    (action 41)))
(export "guarded" guarded)
(fn shadow [(f i32/T)] i32/T
  (let f (lambda [(x i32/T)] (+ f x)) (f 2)))
(export "shadow" shadow)
(fn make [(n i32/T)] (-> i32/T i32/T)
  (let bind (lambda [(x i32/T)] (lambda [(y i32/T)] (+ n (+ x y)))) (bind 1)))
(fn run [] i32/T (apply (make 40) 1))
(export "run" run)
(fn invoke [(f (-> i32/T i32/T)) (n i32/T)] i32/T (f n))
(fn mixed [] i32/T
  (let step (lambda [(n i32/T)] (let x (trace n) (+ x 1)))
    (invoke step (step 40))))
(export "mixed" mixed)
(fn captures [(offset i32/T)] i32/T
  (let step (lambda [(x i32/T)] (+ offset x)) (step (step 40))))
(export "captures" captures)
(fn aliased [] i32/T
  (let/* [(inc (lambda [(x i32/T)] (+ x 1)))
      (alias inc)
      (twice (lambda [(x i32/T)] (alias (inc x))))]
    (twice (twice 38))))
(export "aliased" aliased)
(fn handled [] i32/T
  (let f (lambda [(n i32/T)] (try (fail n) (catch failed [v] (+ v 1))))
    (f (f 40))))
(export "handled" handled)
(fn ordered [] i32/T
  (let f (lambda [(x i32/T) (y i32/T)] (+ x y))
    (f (trace 1) (f (trace 2) (trace 39)))))
(export "ordered" ordered)
(fn multiple [] i32/T
  (let inc (lambda [(x i32/T)] (+ x 1)) (inc (inc 40))))
(export "multiple" multiple)
(fn absent [] i32/T
  (o/value-or (let f (lambda [] (o/T i32/T)
    (variant _ Some (try/option (variant (o/T i32/T) None)))) (f)) 42))
(export "absent" absent)
(fn recur [(n i32/T)] i32/T
  (let go (lambda [(x i32/T)] (if (= x 0) 42 (return (recur (- x 1))))) (go n)))
(export "recur" recur)
(fn effects [] i32/T
  (+ 1 (let f (lambda [(x i32/T) (y i32/T)] (return (trace (+ x y))))
    (apply f (trace 1) (trace 40)))))
(fn inferred [] i32/T
  (let/* [(base (trace 1))
    (sum (lambda [x y] (return (trace (+ base (+ x y))))))]
    (sum (trace 2) (trace 39))))
(export "inferred" inferred)
(fn delayed [] i32/T
  (+ 1
    (let/* [(base (trace 10))
        (sum (lambda [(n i32/T)] (return (trace (+ base n)))))
        (base (trace 30))]
      (apply sum (trace (+ base 1))))))
(export "delayed" delayed)
(fn inferred-delay [] i32/T
  (+ 1
    (let/* [(base (trace 10))
        ((sum (-> _ _)) (lambda [n] (return (trace (+ base n)))))
        (base (trace 30))]
      (apply sum (trace (+ base 1))))))
(export "inferred-delay" inferred-delay)
(fn via-alias [] i32/T
  (let/* [(base (trace 40))
      (add (lambda [n] (return (trace (+ base n)))))
      ((step (-> _ i32/T)) add)
      (base (trace 2))
      ((run (-> i32/T _)) step)]
    (apply run (trace base))))
(export "via-alias" via-alias)
(fn invoke-offset [(n i32/T) (f (-> i32/T i32/T)) (extra i32/T)] i32/T
  (+ extra (f n)))
(fn via-callback [] i32/T
  (let/* [(base (trace 39))
      (add (lambda [x] (trace (+ base x))))
      (base (trace 2))]
    (invoke-offset :extra (trace 1) :f add :n (trace base))))
(export "via-callback" via-callback)
(fn inferred-exit [] i32/T
  (+ 100
    (let/* [(later (lambda [x] (trace x)))
        (_ (return (trace 42)))]
      (later (trace 99)))))
(export "inferred-exit" inferred-exit)
(fn early [] i32/T
  (+ 100
    (let/* [(later (lambda [] (trace 99)))
        (_ (return (trace 42)))]
      (later))))
(export "early" early)
(fn replaced [] i32/T
  (let/* [(f (lambda [] (trace 1)))
      (f (lambda [] (+ 41 (f))))
      (_ (trace 2))]
    (f)))
(export "replaced" replaced)
(fn repeated [] i32/T
  (let/* [(add (lambda [(n i32/T)] (trace (+ n 1))))
      (value (add 40))]
    (add value)))
(export "repeated" repeated)
(export "effects" effects)
(fn main [] unit/T ())`)
    const calls = []
    const {instance} = await WebAssembly.instantiate(bytes, {
      host: {trace(n) { calls.push(n); return n }}
    })
    const api = instance.exports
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
    const inlined = build(`(import std/option :as o)
(import std/result :as r)
(import/fn trace "host" "trace" [i32/T] i32/T)
(fn nested [(n i32/T)] i32/T
  (+ 1 (apply (lambda [x]
    (+ 1 (apply (lambda [y] (return (+ x y))) x))) n)))
(export "nested" nested)
(fn exit [(n i32/T)] i32/T
  (+ 1 (apply (lambda [x]
    (+ 100 (apply (lambda [(_ i32/T)] (return 5)) (return x)))) n)))
(export "exit" exit)
(fn absent [] i32/T
  (o/value-or (apply (lambda [] (o/T i32/T)
    (variant _ Some (try/option (variant (o/T i32/T) None))))) 42))
(export "absent" absent)
(fn fail [] i32/T
  (r/value-or (apply (lambda [] (r/T i32/T bool/T) (raise false))) 42))
(export "fail" fail)
(fn propagate [] i32/T
  (r/value-or (apply (lambda [] (r/T i32/T bool/T)
    (variant _ Ok (try/result (variant (r/T i32/T bool/T) Err false))))) 42))
(export "propagate" propagate)
(fn recur [(n i32/T)] i32/T
  (apply (lambda [x] (if (= x 0) 42 (return (recur (- x 1))))) n))
(export "recur" recur)
(fn escape [(x i32/T)] i32/T
  (let f (apply (lambda [x] (lambda [(y i32/T)] (+ x y))) (+ x 1))
    (f 1)))
(export "escape" escape)
(fn effects [] i32/T
  (apply (lambda [_ n _] (trace n)) (trace 1) (trace 42) (trace 3)))
(export "effects" effects)
(fn stop [] i32/T
  (apply (lambda [_ (_ i32/T) _] (trace 9)) (trace 4) (trap) (trace 5)))
(export "stop" stop)
(fn main [] unit/T ())`)
    const calls = []
    const {instance: inline} = await WebAssembly.instantiate(inlined, {
      host: {trace(n) { calls.push(n); return n }}
    })
    const inlineApi = inline.exports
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
  const immediate = build(constructed)
  assert.deepEqual(immediate, build(constructed.replace(
    '(apply (variant/fn Choice Left) 42)', '(variant Choice Left 42)')))
  const {instance: choice} = await WebAssembly.instantiate(immediate)
  assert.equal(choice.exports.answer(), 42)

  assert.deepEqual(build(constructed.replace(
    '(apply (variant/fn Choice Left) 42)', '(let left (variant/fn (Choice i32/T) Left) (left 42))')), immediate)

  const native = `(fn (identity A) [(x A)] A x)
(fn invoke [(b bool/T)] bool/T (apply (ref/func identity) b))
(fn address [] (FnRef bool/T bool/T) (ref/func identity))
(export "invoke" invoke)
(export "address" address)
(fn main [] unit/T ())`
  const inferred = build(native)
  assert.deepEqual(inferred, build(native.replace('(ref/func identity)',
    '(as (FnRef bool/T bool/T) (ref/func identity))')))
  const {instance: flags} = await WebAssembly.instantiate(inferred)
  for (const fn of [flags.exports.invoke, flags.exports.address()]) {
    assert.equal(fn(0), 0)
    assert.equal(fn(7), 1)
  }

  const taking = direct + '\n(fn address [] (FnRef bool/T i32/T) (ref/func live))'
  assert.deepEqual(build(taking), build(direct))
  const escaped = await WebAssembly.instantiate(build(taking + '\n(export "address" address)'))
  const callback = escaped.instance.exports.address()
  assert.equal(callback(2), 42)
  assert.equal(callback(0), 0)

  {
    // A transparent wrapper should disappear along with the temporary pairs.
    const sum = `(import std/pair)
(fn wrap [(x i32/T) (y i32/T)] (pair/T i32/T i32/T) (new pair/T x y))
(fn sum [(n i32/T)] i32/T
  (let [a [b c]] (new pair/T n (new pair/T 1 2)) (+ a (+ b c))))
(export "sum" sum)
(fn main [] unit/T ())`
    const direct = build(sum)
    assert.deepEqual(build(sum.replace('(new pair/T n (new pair/T 1 2))', '(pair/make n (pair/make 1 2))')), direct)
    assert.deepEqual(build(sum.replace('(new pair/T 1 2)', '(wrap 1 2)')), direct)
    const printed = execFileSync('wasm-tools', ['print', '-'], {input: direct, encoding: 'utf8'})
    assert.doesNotMatch(printed, /struct\.(get|new)/)
    assert.equal((await WebAssembly.instantiate(direct)).instance.exports.sum(39), 42)

    const program = build(`(import std/pair)
(import/fn mark "host" "mark" [i32/T] i32/T)
(struct Cell [(mut x i32/T)])
(fn delayed [] i32/T
  (let cell (new Cell 1)
    (let [[{:x} _] _]
      (pair/make (new pair/T cell 2) (do (set cell x 42) 0))
      x)))
(export "delayed" delayed)
(fn reverse [(a i32/T) (b i32/T)] (pair/T i32/T i32/T) (new pair/T b a))
(fn effect [(a i32/T) (b i32/T)] (pair/T i32/T i32/T)
  (do (mark 9) (new pair/T a b)))
(fn nested [(n i32/T)] i32/T
  (let/* [(p (pair/make 40 2))
    ([[a _] [alias b]]
      (pair/make (new pair/T (mark 5) (i32/div (mark 6) n))
        (pair/make p (mark 7))))]
    (if (ref/same p alias) (+ (* a 10) b) 0)))
(fn named [] i32/T
  (let [a b] (new pair/T {second (mark 2) first (mark 4)}) (+ (* a 10) b)))
(fn ignored [] i32/T
  (let [_ _] (pair/make (mark 1) (pair/make (mark 2) (mark 3))) 42))
(fn wrappers [] i32/T
  (let [a b] (reverse (mark 2) (mark 4))
    (let [x y] (effect a b) (+ (* x 10) y))))
(export "nested" nested)
(export "named" named)
(export "ignored" ignored)
(export "wrappers" wrappers)
(fn main [] unit/T ())`)
    const trace = []
    const api = (await WebAssembly.instantiate(program, {host: {
      mark(n) { trace.push(n); return n },
    }})).instance.exports
    assert.equal(api.delayed(), 42)
    assert.equal(api.nested(1), 57)
    assert.throws(() => api.nested(0), WebAssembly.RuntimeError)
    assert.deepEqual(trace.splice(0), [5, 6, 7, 5, 6])
    assert.equal(api.named(), 42)
    assert.deepEqual(trace.splice(0), [2, 4])
    assert.equal(api.ignored(), 42)
    assert.deepEqual(trace.splice(0), [1, 2, 3])
    assert.equal(api.wrappers(), 42)
    assert.deepEqual(trace, [2, 4, 9])
  }

  {
    // Declaration, initializer and pattern orders intentionally differ.
    const binary = build(`(import/fn mark "host" "mark" [i32/T] i32/T)
(struct Row [(x i32/T) (y i32/T) (z i32/T)])
(struct Bits [(lo i32/T :packed 8) (hi i32/T :packed 16 :default 65538)])
(fn ordered [] i32/T
  (let {z tens x ones} (new Row {y (mark 9) x (mark 2) z (mark 4)})
    (+ (* 10 tens) ones)))
(fn trapped [(n i32/T)] i32/T
  (let {:x} (new Row (mark 5) (i32/div (mark 6) n) (mark 7)) x))
(fn empty [] i32/T
  (let {} (new Row (mark 1) (mark 2) (mark 3)) 42))
(fn packed [(n i32/T)] i32/T
  (let {:hi :lo} (new Bits {lo n}) (+ lo hi)))
(export "ordered" ordered)
(export "trapped" trapped)
(export "empty" empty)
(export "packed" packed)
(fn main [] unit/T ())`)
    const printed = execFileSync('wasm-tools', ['print', '-'], {input: binary, encoding: 'utf8'})
    assert.doesNotMatch(printed, /struct\.(new|get)/)
    const trace = []
    const api = (await WebAssembly.instantiate(binary, {host: {
      mark(n) { trace.push(n); return n },
    }})).instance.exports
    assert.equal(api.ordered(), 42)
    assert.deepEqual(trace.splice(0), [9, 2, 4])
    assert.equal(api.trapped(1), 5)
    assert.throws(() => api.trapped(0), WebAssembly.RuntimeError)
    assert.deepEqual(trace.splice(0), [5, 6, 7, 5, 6])
    assert.equal(api.empty(), 42)
    assert.deepEqual(trace, [1, 2, 3])
    for (const n of [-1, 0, 255, 256, 65537]) assert.equal(api.packed(n), (n & 255) + 2)

    const mutable = build(`(struct Cell [(mut x i32/T)])
(struct Row [(cell Cell) (effect unit/T)])
(fn delayed [] i32/T
  (let c (new Cell 1)
    (let {cell {:x}} (new Row c (set c x 42)) x)))
(fn copy [] i32/T
  (let c (new Cell 42)
    (let {:x} (with c {x (+ (get c x) 1)}) (- x 1))))
(export "delayed" delayed)
(export "copy" copy)
(fn main [] unit/T ())`)
    const {instance} = await WebAssembly.instantiate(mutable)
    assert.equal(instance.exports.delayed(), 42)
    assert.equal(instance.exports.copy(), 42)
  }

  // Nested operand sequences preserve the stack and left-to-right effects.
  // Even an unread field is evaluated in order before a two-result exit.
  const splitBlock = build(`(import std/pair)
(import/fn mark "host" "mark" [i32/T] i32/T)
(fn route [(early bool/T)] i32/T
  (let [a b]
    (block :done (pair/T i32/T i32/T)
      (if early
        (leave :done (new pair/T (mark 4) (mark 2)))
        (leave :done (new pair/T (mark 1) (mark 3)))))
    (+ (* 10 a) b)))
(fn unused [(n i32/T)] i32/T
  (let [a _]
    (block :done (pair/T i32/T i32/T)
      (leave :done (new pair/T (mark 8) (i32/div 1 n))))
    a))
(fn inline [(offset i32/T)] i32/T
  (let add (lambda [(n i32/T)] i32/T
      (let [a b]
        (block :done (pair/T i32/T i32/T)
          (leave :done (new pair/T offset n)))
        (+ a b)))
    (add 2)))
(fn nested [(n i32/T)] i32/T
  (let/* [(p (new pair/T 4 2))
    ([[a _] [alias b]]
      (block :done
        (leave :done
          (new pair/T (new pair/T (mark 5) (i32/div (mark 6) n))
            (new pair/T p (mark 7))))))]
    (if (ref/same alias p) (+ (* 10 a) b) 0)))
(fn keep [] bool/T
  (let/* [(p (new pair/T 4 2))
    (alias (block :done (leave :done p)))]
    (ref/same p alias)))
(fn main [] unit/T ())
(export "route" route)
(export "nested" nested)
(export "inline" inline)
(export "unused" unused)
(export "keep" keep)`)
  const marks = []
  const splitExports = (await WebAssembly.instantiate(splitBlock, {host: {
    mark(n) { marks.push(n); return n },
  }})).instance.exports
  assert.equal(splitExports.route(1), 42)
  assert.equal(splitExports.route(0), 13)
  assert.equal(splitExports.unused(1), 8)
  assert.throws(() => splitExports.unused(0), WebAssembly.RuntimeError)
  assert.equal(splitExports.nested(1), 57)
  assert.throws(() => splitExports.nested(0), WebAssembly.RuntimeError)
  assert.deepEqual(marks, [4, 2, 1, 3, 8, 8, 5, 6, 7, 5, 6])
  assert.equal(splitExports.keep(), 1)
  assert.equal(splitExports.inline(40), 42)

  // Branches must still target the named block and the protected call must stay inside its handler, even though it occurs in a return expression.
  const sequences = build(`(import/fn trace "host" "trace" [i32/T] unit/T)
(table calls funcref 1)
(elements calls 0 [trace])
(global (mut total) i32/T 0)
(tag stop [i32/T])
(fn fail [] i32/T (throw stop 41))
(fn guarded [] i32/T
  (try (let x 1 (do (trace x) (return (fail))))
    (catch stop [n] (let result (+ n 1) result))))
(fn ordered [(early bool/T)] i32/T
  (block :done
    (+ (do (trace 2) (global/set total 20) (global/get total))
      (let n (do (table/call calls 0 [i32/T] unit/T 3) 22)
        (if early (leave :done n) (do (trace 4) n))))))
(fn countdown [(n i32/T)] i32/T
  (let next (- n 1)
    (if (= n 0) (global/get total)
      (do (global/set total n) (countdown next)))))
(fn main [] unit/T ())
(export "ordered" ordered)
(export "guarded" guarded)
(export "countdown" countdown)`)
  const history = []
  const seq = await WebAssembly.instantiate(sequences, {host: {trace: x => history.push(x)}})
  assert.equal(seq.instance.exports.guarded(), 42)
  assert.equal(seq.instance.exports.ordered(0), 42)
  assert.equal(seq.instance.exports.ordered(1), 22)
  assert.deepEqual(history, [1, 2, 3, 4, 2, 3])
  assert.equal(seq.instance.exports.countdown(100000), 1)

  const folded = build(`(import/fn missing "absent" "missing" [] unit/T)
(fn main [] unit/T (if/likely false (missing) (if true () (trap))))`)
  assert.deepEqual(folded, build('(fn main [] unit/T ())'))
  const dynamic = build(`(import/fn trace "host" "trace" [i32/T] unit/T)
(fn run [(flag bool/T)] unit/T
  (if/likely (do (trace 1) flag)
    (trace 2)
    (if false (trap) (trace 3))))
(fn main [] unit/T (do (run false) (run true)))`)
  const branches = []
  const conditional = await WebAssembly.instantiate(dynamic, {host: {trace: n => branches.push(n)}})
  conditional.instance.exports._start()
  assert.deepEqual(branches, [1, 3, 1, 2])

  // Compare complete binaries so an orphaned local type cannot hide behind correct results.
  // Each function has its own parameter prefix.
  assert.deepEqual(build('(fn main [] unit/T (if false (let x "never" ()) ()))'),
    build('(fn main [] unit/T ())'))
  {
    // Native fields stay in written order.
    // The first reference observes the later mutation, even when the caller ignores the middle result.
    const fields = build(`(import std/pair)
(import/fn mark "host" "mark" [i32/T] i32/T)
(type/alias Reply (pair/T byte-array/T (pair/T i32/T byte-array/T)))
(fn fresh [(data byte-array/T) (n i32/T)] Reply
  (let a (mark 1)
    (pair/make (do (mark 2) data)
      (let b (mark 3)
        (new pair/T (i32/div (+ a b) n) (do (byte-array/set data 0 (mark 4)) data))))))
(fn early [(stop bool/T)] (pair/T i32/T i32/T)
  (pair/make (mark 5)
    (if stop (return (pair/make 7 8)) (mark 6))))
(fn choose [(data byte-array/T) (flag i32/T) (n i32/T)] Reply
  (let base (mark 10)
    (if/likely (> (mark flag) 0)
      (pair/make data (pair/make (+ base (mark 11)) data))
      (if/unlikely (= (mark flag) 0)
        (let x (mark 12)
          (new pair/T data (new pair/T (i32/div x n) (do (mark 13) data))))
        (fresh data n)))))
(export/values "choose" choose)
(fn buffer [] byte-array/T (byte-array/literal 0))
(fn first [(b byte-array/T)] i32/T (byte-array/get b 0))
(fn main [] unit/T ())
(export/values "fresh" fresh)
(export/values "early" early)
(export "buffer" buffer)
(export "first" first)`)
    const order = []
    const api = (await WebAssembly.instantiate(fields, {host: {
      mark(n) { order.push(n); return n },
    }})).instance.exports
    const data = api.buffer()
    const [a, n, b] = api.fresh(data, 2)
    assert.equal(a, data)
    assert.equal(b, data)
    assert.equal(api.first(a), 4)
    assert.equal(n, 2)
    assert.deepEqual(order.splice(0), [1, 2, 3, 4])
    assert.throws(() => api.fresh(data, 0), WebAssembly.RuntimeError)
    assert.deepEqual(order.splice(0), [1, 2, 3])
    assert.deepEqual(api.early(1), [7, 8])
    assert.deepEqual(order.splice(0), [5])
    assert.deepEqual(api.early(0), [5, 6])
    assert.deepEqual(order.splice(0), [5, 6])
    const check = (flag, divisor, expected, trace) => {
      const [left, value, right] = api.choose(data, flag, divisor)
      assert.equal(left, data)
      assert.equal(value, expected)
      assert.equal(right, data)
      assert.deepEqual(order.splice(0), trace)
    }
    check(1, 0, 21, [10, 1, 11])
    check(0, 3, 4, [10, 0, 0, 12, 13])
    check(-1, 2, 2, [10, -1, -1, 1, 2, 3, 4])
    assert.throws(() => api.choose(data, 0, 0), WebAssembly.RuntimeError)
    assert.deepEqual(order, [10, 0, 0, 12])
  }

  const locals = `(import std/pair)
(tag failure [i32/T i32/T])
(fn capture [(n i32/T)] i32/T
  (if false (let dead "unused" 0)
    (let/* [(base (+ n 1))
        (f (lambda [(x i32/T)] i32/T
            (if false (let dead "unused" 0)
              (let y (+ base x) y))))]
      (f 1))))
(fn recover [(n i32/T)] i32/T
  (if false (let dead "unused" 0)
    (try (throw failure n 2)
      (catch failure [a b] (+ a b)))))
(fn split [(n i32/T)] (pair/T i32/T i32/T)
  (if false (let dead "unused" (pair/make 0 0))
    (let next (+ n 1) (pair/make n next))))
(fn main [] unit/T ())
(export "capture" capture)
(export "recover" recover)
(export/values "split" split)`
  const compacted = build(locals)
  const baseline = locals.replaceAll('(let dead "unused" 0)', '0')
    .replace('(let dead "unused" (pair/make 0 0))', '(pair/make 0 0)')
  assert.deepEqual(compacted, build(baseline))
  const localApi = (await WebAssembly.instantiate(compacted)).instance.exports
  assert.equal(localApi.capture(40), 42)
  assert.equal(localApi.recover(40), 42)
  assert.deepEqual(localApi.split(41), [41, 42])

  const unused = build(`(import/fn missing "absent" "missing" [] i32/T)
(fn main [] unit/T
  (let/* [(x "never") (alias x) (callback (ref/func missing))]
    (do alias callback ())))`)
  assert.deepEqual(unused, build('(fn main [] unit/T ())'))

  assert.deepEqual(build(`(import/fn missing "absent" "missing" [] i32/T)
(fn main [] unit/T (let f (lambda [] i32/T (missing)) ()))`), build('(fn main [] unit/T ())'))

  // Discarding a total expression can release the last read of a global.
  const arithmetic = build(`(global n i32/T 41)
(fn main [] unit/T
  (let/* [(x (global/get n)) (y (+ (* x 2) 1)) (_ (i64/from-i32 y))]
    (do (! (< x y)) (f64// (f64/literal 1) (f64/literal 0)) ())))`)
  assert.deepEqual(arithmetic, build('(fn main [] unit/T ())'))

  const observe = '(import/fn observe "host" "observe" [i32/T] i32/T)\n'
  {
    // Compare the complete module against the same exports returning constants.
    // This keeps the CLI cross-check at two builds for all literal cases.
    const cases = [
      ['(= -2147483648 -2147483648)', true],
      ['(!= 2147483647 2147483647)', false],
      ['(< -2147483648 2147483647)', true],
      ['(> -1 0)', false],
      ['(<= -1 -1)', true],
      ['(>= -2147483648 0)', false],
      ['(i32/less-unsigned -2147483648 2147483647)', false],
      ['(i32/greater-unsigned -1 0)', true],
      ['(i32/less-equal-unsigned -1 -1)', true],
      ['(i32/greater-equal-unsigned 0 -1)', false],
      ['(let n (text/code-unit-length "A🙂") (if (= n 3) 42 (unused)))', 42],
      ['(let/* [(n 1) (i n) (n 0)] (text/code-unit-at "AB" i))', 66],
      ['(let/* [(n -1) (i n) (n 0)] (if (i32/less-unsigned n i) 42 (unused)))', 42],
      ['(let/* [(n 1) (read (lambda [] (text/code-unit-at "AB" n))) (n 0)] (read))', 66],
      ['(if (= (text/code-unit-length "A🙂") 3) 42 (unused))', 42],
      ['(if (i32/< (text/code-unit-at "AZ" (text/code-unit-length "a")) 90) (unused) 7)', 7],
      ['(match "A🙂" ("no" 7) ("A🙂" 42) (_ 0))', 42],
      ['(match "" ("no" 1) (_ 0))', 0],
      ['(let s "run" (match s ((:as (:or "exec" "run") t) (text/code-unit-length t)) (_ 0)))', 3],
      ['(text/code-unit-length "")', 0],
      ['(text/code-unit-length "A🙂")', 3],
      ['(let s "A🙂" (text/code-unit-length s))', 3],
      ['(let/* [(s "A🙂") (t s) (f (lambda [] (text/code-unit-length t)))] (f))', 3],
      ['(let/* [(s "A🙂") (t s) (s "new")] (text/code-unit-at t 2))', 56898],
      ['(let/* [(s "first") (t s) (s "second")] (text/= s t))', false],
      ['(text/code-unit-at "A🙂" 0)', 65],
      ['(text/code-unit-at "A🙂" 1)', 55357],
      ['(text/code-unit-at "A🙂" 2)', 56898],
      ['(text/code-unit-at "\\uffff" 0)', 65535],
      ['(text/= "A🙂" "\\u0041\\ud83d\\ude42")', true],
      ['(text/= "é" "e\\u0301")', false],
    ]
    function literalModule(folded) {
      const declarations = cases.map(([expr, constant], i) => {
        const type = typeof constant === 'boolean' ? 'bool/T' : 'i32/T'
        return `(fn value${i} [] ${type} ${folded ? constant : expr})
(export "probe${i}" value${i})`
      })
      if (!folded) declarations.unshift('(import/fn unused "absent" "unused" [] i32/T)')
      return build([...declarations, '(fn main [] unit/T ())'].join('\n'))
    }
    const binary = literalModule(false)
    assert.deepEqual(binary, literalModule(true))
    const folded = await WebAssembly.instantiate(binary)
    cases.forEach(([expr, expected], i) => {
      assert.equal(folded.instance.exports['probe' + i](), Number(expected), expr)
    })

    const guarded = build(observe + `(import/fn dead "missing" "dead" [] bool/T)
(fn answer [] i32/T
  (match "go"
    ("stay" :when (dead) 0)
    ((:or "go" "run") :when (= (observe 1) 0) 1)
    ("go" :when (= (observe 2) 2) (observe 42))
    (_ (observe 3))))
(export "answer" answer)
(fn main [] unit/T ())`)
    const visits = []
    const matched = await WebAssembly.instantiate(guarded, {
      host: {observe: n => { visits.push(n); return n }}
    })
    assert.equal(matched.instance.exports.answer(), 42)
    assert.deepEqual(visits, [1, 2, 42])

    const program = build(observe + `(fn read [(i i32/T)] i32/T
  (text/code-unit-at "A🙂" (observe i)))
(fn size [] i32/T (text/code-unit-length "A🙂"))
(fn compare [(n i32/T)] bool/T (i32/greater-unsigned (observe n) 0))
(fn checked-index [] bool/T (= (observe 11) (text/code-unit-at "" 0)))
(fn effect [] i32/T
  (let n (do (observe 12) 1) (if (= n 1) 42 0)))
(fn outside [] i32/T (let n 2 (text/code-unit-at "AB" n)))
(fn nested [] (-> (-> i32/T i32/T))
  (let n 1
    (lambda [] (lambda [(i i32/T)]
      (if (= n 1) (+ i n) 0)))))
(fn nested-use [] i32/T (apply (apply (nested)) 41))
(fn shadow [] (-> i32/T bool/T)
  (let n 1 (lambda [(n i32/T)] (= n 1))))
(fn shadow-use [] bool/T (apply (shadow) 2))
(export "shadow" shadow-use)
(export "nested" nested-use)
(export "outside" outside)
(export "effect" effect)
(export "compare" compare)
(export "trap" checked-index)
(fn negative [] i32/T (text/code-unit-at "A🙂" -1))
(fn past [] i32/T (text/code-unit-at "A🙂" 3))
(fn empty [] i32/T (text/code-unit-at "" 0))
(fn checked [] bool/T (text/= (do (observe 9) "A🙂") "A🙂"))
(export "at" read)
(export "length" size)
(export "negative" negative)
(export "past" past)
(export "empty" empty)
(fn factory [(i i32/T)] (-> text/T i32/T)
  (let/* [(s "A🙂") (t s)]
    (lambda [(s text/T)]
      (+ (text/code-unit-length s) (text/code-unit-at t i)))))
(fn use [] i32/T (apply (factory 0) "x"))
(fn changed [] i32/T
  (let x (do (observe 10) "hello") (text/code-unit-length x)))
(export "checked" checked)
(export "use" use)
(export "changed" changed)
(fn main [] unit/T ())`)
    const calls = []
    const {instance} = await WebAssembly.instantiate(program, {
      host: {observe: n => { calls.push(n); return n }}
    })
    const api = instance.exports
    assert.equal(api.length(), 3)
    assert.equal(api.at(2), 56898)
    assert.equal(api.checked(), 1)
    for (const run of [api.negative, api.past, api.empty, () => api.at(3)]) {
      assert.throws(run, WebAssembly.RuntimeError)
    }
    assert.equal(api.use(), 66)
    assert.equal(api.changed(), 5)
    assert.equal(api.compare(-1), 1)
    assert.equal(api.compare(0), 0)
    assert.throws(api.trap, WebAssembly.RuntimeError)
    assert.equal(api.nested(), 42)
    assert.equal(api.shadow(), 0)
    assert.equal(api.effect(), 42)
    assert.throws(api.outside, WebAssembly.RuntimeError)
    assert.deepEqual(calls, [2, 9, 3, 10, -1, 0, 11, 12])
  }
  {
    const empty = build('(fn main [] unit/T ())')
    // An unused packing specialization must not root its host callback.
    assert.deepEqual(build(`(trait Source (type Item) (read [Self] Item))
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
    const bytes = build(view)
    assert.deepEqual(build(view + `
(import/fn missing "absent" "read" [i32/T] i32/T)
(fn read [(x i32/T)] i32/T (missing x))
(impl Source i32/T (type Item i32/T) (read read))
(fn unused [] (View i32/T) (pack 42))`), bytes)
    new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports._start()
    // Importing collection traits also loads their implementations and dependencies.
    assert.deepEqual(build('(import std/fold)\n(fn main [] unit/T ())'), empty)
    assert.deepEqual(build('(import std/lookup)\n(fn main [] unit/T ())'), empty)
    const direct = `(import std/lookup)
(import std/option)
(import std/pair)
(fn main [] unit/T
  (let entries (array/literal _ (pair/make 1 42))
    (match (lookup/get entries 1) ((Some 42) ()) (_ (trap)))))`
    const plain = build(direct)
    assert.deepEqual(build(direct + `
(fn unused [(entries (array/T (pair/T i32/T i32/T)))] (option/T i32/T)
  (lookup/get (array/literal _ (lookup/of entries)) 1))`), plain)
    new WebAssembly.Instance(new WebAssembly.Module(plain)).exports._start()
    const inc = '(fn inc [(x i32/T)] i32/T (+ x 1))\n'
    assert.deepEqual(build(inc + '(fn main [] unit/T (do (inc 41) ()))'), empty)
    const helpers = inc + `(fn sum [(x i32/T) (y i32/T) (z i32/T)] i32/T
  (+ (inc x) (+ y z)))
`
    const body = `(fn run [(n i32/T)] unit/T
  (do (sum (inc (observe 1)) (i32/div (observe 2) n) (observe 3)) ()))
(export "run" run)
(fn main [] unit/T ())`
    const actual = build(observe + helpers + body)
    const expected = build(observe + body.replace('(sum (inc (observe 1))', '(do (observe 1)'))
    assert.deepEqual(actual, expected)
    const seen = []
    const host = {observe: n => { seen.push(n); return n }}
    const {instance} = await WebAssembly.instantiate(actual, {host})
    instance.exports.run(1)
    assert.deepEqual(seen.splice(0), [1, 2, 3])
    assert.throws(() => instance.exports.run(0), WebAssembly.RuntimeError)
    assert.deepEqual(seen.splice(0), [1, 2])

    const live = build(observe + inc + `(global (mut count) i32/T 0)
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
    const empty = build('(fn main [] unit/T ())')
    const twice = '(fn twice [(n i32/T)] i32/T (let t (+ n 1) (+ t t)))\n'
    assert.deepEqual(build(twice + '(fn main [] unit/T (do (twice 20) ()))'), empty)
    assert.deepEqual(build(twice + `(fn step [(n i32/T)] i32/T
  (let/* [(x (twice n)) (y (+ x 1))]
    (do (twice y) (if (< x 0) (return x) y))))
(fn main [] unit/T (do (step 20) ()))`), empty)
    const captured = `(fn main [] unit/T
  (let offset 2
    (let add (lambda [(x i32/T)] (+ x offset))
      (do (add 40) (add 41) ()))))`
    assert.deepEqual(build(captured), empty)
    const withEffects = captured.replace('offset 2', 'offset (observe 2)')
      .replace('(add 40)', '(add (observe 40))')
    assert.deepEqual(build(observe + withEffects),
      build(observe + '(fn main [] unit/T (do (observe 2) (observe 40) ()))'))

    // The lambda's frame is private but its captured array is shared.
    const effects = build(observe + twice + `(global (mut total) i32/T 0)
(fn update [(n i32/T)] i32/T
  (let/* [(unused (observe 1)) (q (i32/div 42 n))]
    (do (global/set total q) (observe 2) (return 0))))
(fn run [(n i32/T)] i32/T
  (let/* [(cell (array/literal i32/T 0))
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
    const empty = build('(fn main [] unit/T ())')
    const point = '(struct Point [(x i32/T) (y i32/T)])\n'
    const choice = '(enum Choice (One i32/T) (Other))\n'
    assert.deepEqual(build(point + '(fn main [] unit/T (do (new Point 40 2) ()))'), empty)
    assert.deepEqual(build(choice + '(fn main [] unit/T (do (variant Choice One 42) ()))'), empty)
    assert.deepEqual(build(point + choice + `(fn box [(x i32/T)] Point (new Point {y 2 x x}))
(fn main [] unit/T
  (let unused (box 40)
    (do (new Point {y 1 x 2}) (variant Choice Other) ())))`), empty)
    const entry = `(export "run" run)
(fn main [] unit/T ())`
    const effects = build(observe + point + choice + `(fn run [(n i32/T)] i32/T
  (do (new Point {y (observe 1) x (observe 2)})
    (variant Choice One (i32/div (observe 3) n))
    (new Point (observe 4) (return 42))
    (observe 5)))
` + entry)
    const expected = build(observe + `(fn run [(n i32/T)] i32/T
  (do (observe 1) (observe 2) (i32/div (observe 3) n)
    (observe 4) (return 42)))
` + entry)
    assert.deepEqual(effects, expected)
    const seen = []
    const {instance} = await WebAssembly.instantiate(effects, {
      host: {observe: n => { seen.push(n); return n }}
    })
    assert.equal(instance.exports.run(1), 42)
    assert.deepEqual(seen.splice(0), [1, 2, 3, 4])
    assert.throws(() => instance.exports.run(0), WebAssembly.RuntimeError)
    assert.deepEqual(seen, [1, 2, 3])

    const identity = build(point + choice + `(fn run [] bool/T
  (let/* [(a (new Point 1 2)) (b (new Point 1 2))
      (x (variant Choice Other)) (y (variant Choice Other))]
    (and (ref/same a a) (! (ref/same a b)) (ref/same x x) (! (ref/same x y)))))
` + entry)
    assert.equal((await WebAssembly.instantiate(identity)).instance.exports.run(), 1)
  }
  {
    // Generated segments survive startup and a drop of a user-defined segment.
    const count = 10001
    const payload = Array.from({length: count}, (_, i) => i - 513).join(' ')
    const program = build(`(passive-data seed [42])
(global (mut initial) i32/T 0)
(fn packed [] byte-array/T (byte-array/literal ${payload}))
(fn repeated [] byte-array/T (byte-array/literal ${'511 -1 '.repeat(5001)}))
(fn load [] byte-array/T (byte-array/from-data seed 0 1))
(fn boot [] unit/T
  (do
    (global/set initial (+ (byte-array/get (load) 0) (byte-array/get (packed) 0)))
    (data/drop seed)))
(start boot)
(fn saved [] i32/T (global/get initial))
(fn size [(b byte-array/T)] i32/T (byte-array/length b))
(fn read [(b byte-array/T) (i i32/T)] i32/T (byte-array/get b i))
(fn change [(b byte-array/T)] unit/T (byte-array/set b 0 0))
(export "packed" packed)
(export "repeated" repeated)
(export "load" load)
(export "saved" saved)
(export "size" size)
(export "read" read)
(export "change" change)
(fn main [] unit/T ())`)
    const api = (await WebAssembly.instantiate(program)).instance.exports
    assert.equal(api.saved(), 42 + 255)
    assert.throws(() => api.load(), WebAssembly.RuntimeError)
    for (const make of [api.packed, api.repeated]) {
      const first = make()
      const second = make()
      assert.notEqual(first, second)
      api.change(first)
      assert.equal(api.read(first, 0), 0)
      assert.equal(api.read(make(), 0), 255)
      const length = make === api.packed ? count : 10002
      assert.equal(api.size(second), length)
      for (let i = 0; i < length; i++) {
        assert.equal(api.read(second, i), make === api.packed ? (i - 513) & 255 : 255)
      }
    }
  }
  {
    // The first element seeds the destination.
    // Index 10001 starts a second copy.
    const seen = []
    const host = {observe: n => { seen.push(n); return n }}
    const program = build('(import std/text)\n' + observe + `
(struct Item [(n i32/T)])
(fn items [(x Item)] (array/T Item)
  (array/literal Item (new Item (observe 1)) ${'x '.repeat(9999)}
    (new Item (observe 2)) (new Item (observe 3)) x))
(fn make [] Item (new Item 0))
(fn at [(xs (array/T Item)) (i i32/T)] Item (array/get xs i))
(fn number [(x Item)] i32/T (get x n))
(fn bytes [(n i32/T)] byte-array/T
  (let pack (lambda [(last i32/T)] byte-array/T
      (byte-array/literal (observe -1) ${'0 '.repeat(9999)} (observe 256) (observe last)))
    (pack n)))
(fn byte [(xs byte-array/T) (i i32/T)] i32/T (byte-array/get xs i))
(fn early [] i32/T
  (do (byte-array/literal (observe 4) ${'0 '.repeat(9999)} (return 42) (observe 5)) 0))
(fn formatted [] i32/T (text/code-unit-length (text/format ${'"x" '.repeat(10001)})))
(export "items" items)
(export "make" make)
(export "at" at)
(export "number" number)
(export "bytes" bytes)
(export "byte" byte)
(export "early" early)
(export "formatted" formatted)
(fn main [] unit/T ())`)
    const {instance} = await WebAssembly.instantiate(program, {host})
    const api = instance.exports
    const x = api.make()
    const items = api.items(x)
    assert.deepEqual(seen.splice(0), [1, 2, 3])
    for (const i of [1, 9999, 10002]) assert.equal(api.at(items, i), x)
    assert.deepEqual([0, 10000, 10001].map(i => api.number(api.at(items, i))), [1, 2, 3])
    const bytes = api.bytes(511)
    assert.deepEqual(seen.splice(0), [-1, 256, 511])
    assert.deepEqual([0, 9999, 10000, 10001].map(i => api.byte(bytes, i)), [255, 0, 0, 255])
    assert.equal(api.early(), 42)
    assert.deepEqual(seen, [4])
    assert.equal(api.formatted(), 10001)
  }
  {
    const empty = build('(fn main [] unit/T ())')
    const size = expr => `(fn size [] i32/T ${expr})
(export "size" size)
(fn main [] unit/T ())`
    assert.deepEqual(build('(import std/source-map) (fn main [] unit/T ())'), empty)
    assert.deepEqual(build('(import std/base64) (fn main [] unit/T ())'), empty)
    assert.deepEqual(build('(import std/sha256) (fn main [] unit/T ())'), empty)
    const packed = '(byte-array/literal 0 1 2 3 4 5 6 7 8 9 10 11 255)'
    assert.deepEqual(build(`(fn dead [] byte-array/T ${packed}) (fn main [] unit/T ())`), empty)
    assert.deepEqual(build(`(fn main [] unit/T (do ${packed} ()))`), empty)
    assert.deepEqual(build(size(`(byte-array/length ${packed})`)), build(size('13')))
    for (const [read, value] of [['byte-array/get', '255'], ['byte-array/get-signed', '-1']]) {
      assert.deepEqual(build(size(`(${read} ${packed} 12)`)), build(size(value)))
    }
    const large = `(array/literal i32/T ${'1 '.repeat(10000)} 2)`
    assert.deepEqual(build(`(fn main [] unit/T (do ${large} ()))`), empty)
    assert.deepEqual(build(size(`(array/length ${large})`)), build(size('10001')))
    assert.deepEqual(build(size(`(array/get ${large} 10000)`)), build(size('2')))
    const two = build(size('2'))
    for (const [literal, length] of [
      ['(array/literal i32/T 40 2)', 'array/length'],
      ['(byte-array/literal 40 2)', 'byte-array/length']
    ]) {
      assert.deepEqual(build(`(fn main [] unit/T (do ${literal} ()))`), empty)
      assert.deepEqual(build(size(`(${length} ${literal})`)), two)
    }
    assert.deepEqual(build(size('(array/get (array/literal i32/T 40 2) 1)')), two)
    const reads = build(observe + `(global (mut value) i32/T 42)
(fn pick [] i32/T
  (array/get (array/literal i32/T (observe 1) (global/get value)
    (do (global/set value 7) (observe 2))) 1))
(fn packed [] i32/T
  (+ (byte-array/get (byte-array/literal -1 (observe 3)) 0)
    (byte-array/get-signed (byte-array/literal (observe 4) 511) 1)))
(fn bounds [(n i32/T)] i32/T (array/get (array/literal i32/T (observe 5)) n))
(fn invalid [] i32/T (byte-array/get (byte-array/literal (observe 6)) 1))
(fn trapped [(n i32/T)] i32/T
  (array/get (array/literal i32/T (observe 7) (i32/div 42 n) (observe 8)) 0))
(fn call [] i32/T
  (apply (array/get (array/literal (-> i32/T) (lambda [] 42) (lambda [] 0)) 0)))
(export "pick" pick)
(export "packed" packed)
(export "bounds" bounds)
(export "invalid" invalid)
(export "trapped" trapped)
(export "call" call)
(fn main [] unit/T ())`)
    const trace = []
    const read = (await WebAssembly.instantiate(reads, {
      host: {observe: n => { trace.push(n); return n }}
    })).instance.exports
    assert.equal(read.pick(), 42)
    assert.equal(read.pick(), 7)
    assert.equal(read.packed(), 254)
    assert.equal(read.bounds(0), 5)
    assert.throws(() => read.bounds(-1), WebAssembly.RuntimeError)
    assert.throws(() => read.invalid(), WebAssembly.RuntimeError)
    assert.throws(() => read.trapped(0), WebAssembly.RuntimeError)
    assert.equal(read.call(), 42)
    assert.deepEqual(trace, [1, 2, 1, 2, 3, 4, 5, 5, 6, 7])
    assert.deepEqual(build(`(import/fn missing "absent" "missing" [i32/T] i32/T)
(fn main [] unit/T
  (do (array/literal (-> i32/T i32/T) missing (lambda [n] (missing n)))
    (array/literal byte-array/T (byte-array/literal) (byte-array/literal 42)) ()))`), empty)

    const effects = build(observe + `(fn run [(n i32/T)] i32/T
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

    const live = build(`(passive-data seed [1 2 3 4])
(fn check [] bool/T
  (let/* [(a (array/literal i32/T 1)) (b (array/literal i32/T 1))
      (x (byte-array/literal 1)) (y (byte-array/literal 1))]
    (do (array/set a 0 2) (byte-array/set x 0 3)
      (and (! (ref/same a b)) (! (ref/same x y))
        (= (array/get b 0) 1) (= (byte-array/get y 0) 1)))))
(fn from-array [(n i32/T)] unit/T (do (array/from-data i32/T seed 0 n) ()))
(fn from-bytes [(n i32/T)] unit/T (do (byte-array/from-data seed 0 n) ()))
(fn repeat-array [(n i32/T)] unit/T (do (array/repeat 0 n) ()))
(fn repeat-bytes [(n i32/T)] unit/T (do (byte-array/repeat 0 n) ()))
(export "check" check)
(export "fromArray" from-array)
(export "fromBytes" from-bytes)
(export "repeatArray" repeat-array)
(export "repeatBytes" repeat-bytes)
(fn main [] unit/T ())`)
    const api = (await WebAssembly.instantiate(live)).instance.exports
    assert.equal(api.check(), 1)
    for (const fn of [api.fromArray, api.fromBytes, api.repeatArray, api.repeatBytes]) {
      fn(1)
      assert.throws(() => fn(-1), WebAssembly.RuntimeError)
    }
  }
  {
    for (const [ty, op] of [
      ['(array/T i32/T)', 'array/length'], ['arrayref', 'array/length'],
      ['byte-array/T', 'byte-array/length'], ['text/T', 'text/code-unit-length']
    ]) {
      const probe = body => `(fn size [(xs ${ty})] i32/T (${op} xs))
(fn probe [(xs ${ty})] unit/T ${body})
(export "probe" probe)
(fn main [] unit/T ())`
      assert.deepEqual(build(probe('(do (size xs) ())')), build(probe('()')))
    }
    const lengths = build(observe + `(fn checked [(xs (Nullable byte-array/T))] unit/T
  (do (byte-array/length (do (observe 1) (ref/require-non-null xs))) (observe 2) ()))
(fn at [(i i32/T)] unit/T
  (do (text/code-unit-length (array/get (array/literal text/T "a") (observe i))) ()))
(export "checked" checked)
(export "at" at)
(fn main [] unit/T ())`)
    const trace = []
    const api = (await WebAssembly.instantiate(lengths, {
      host: {observe: n => { trace.push(n); return n }}
    })).instance.exports
    assert.throws(() => api.checked(null), WebAssembly.RuntimeError)
    api.at(0)
    assert.throws(() => api.at(3), WebAssembly.RuntimeError)
    assert.deepEqual(trace, [1, 0, 3])
  }
  {
    const point = '(struct Point [(mut x i32/T) (y i32/T)])\n'
    const simple = expr => `(fn read [] i32/T ${expr})
(export "read" read)
(fn main [] unit/T ())`
    const direct = build(simple('42'))
    for (const args of ['42 1', '{y 1 x 42}']) {
      assert.deepEqual(build(point + simple(`(get (new Point ${args}) x)`)), direct)
    }
    assert.deepEqual(build(`(import std/iter)
(import std/vector)
(fn main [] unit/T
  (do (iter/of-vector ((vector/create i32/T))) ()))`), build('(fn main [] unit/T ())'))
    const effects = build(observe + point + `(fn read [(p Point)] i32/T (get p x))
(fn probe [(p (Nullable Point))] unit/T
  (do (read (do (observe 1) (ref/require-non-null p)))
    (get (do (observe 2) (ref/require-non-null p)) y)
    ()))
(fn run [] unit/T (probe (ref/nullable (new Point 1 2))))
(export "probe" probe)
(export "run" run)
(fn main [] unit/T ())`)
    const seen = []
    const checks = (await WebAssembly.instantiate(effects, {
      host: {observe: n => { seen.push(n); return n }}
    })).instance.exports
    checks.run()
    assert.deepEqual(seen, [1, 2])
    assert.throws(() => checks.probe(null), WebAssembly.RuntimeError)
    assert.deepEqual(seen, [1, 2, 1])
    const program = build(observe + point + `(global (mut current) i32/T 42)
(struct Bits [(lo i32/T :packed 8) (hi i32/T :packed 16)])
(struct Pair [(first Point) (second Point)])
(fn changed [(n i32/T)] i32/T (do (global/set current n) (observe n)))
(fn positional [] i32/T
  (get (new Point (global/get current) (changed 1)) x))
(fn ordered [] i32/T
  (get (new Point {y (observe 2) x (observe 3)}) y))
(fn copied [] i32/T
  (let base (new Point 41 2)
    (get (with base {y (do (set base x 99) (observe 4))}) x)))
(fn trapped [(n i32/T)] i32/T
  (get (new Point (observe 5) (i32/div (observe 6) n)) x))
(fn early [] i32/T
  (get (new Point {y (return 42) x (observe 7)}) x))
(fn packed [] i32/T
  (+ (get (new Bits -1 0) lo) (get (new Bits {hi 65538 lo 0}) hi)))
(fn same [] bool/T
  (let p (new Point 1 2)
    (ref/same p (get (new Pair p (new Point 1 2)) first))))
(export "positional" positional)
(export "ordered" ordered)
(export "copied" copied)
(export "trapped" trapped)
(export "early" early)
(export "packed" packed)
(export "same" same)
(fn main [] unit/T ())`)
    const trace = []
    const api = (await WebAssembly.instantiate(program, {
      host: {observe: n => { trace.push(n); return n }}
    })).instance.exports
    assert.equal(api.positional(), 42)
    assert.equal(api.ordered(), 2)
    assert.equal(api.copied(), 41)
    assert.throws(() => api.trapped(0), WebAssembly.RuntimeError)
    assert.equal(api.early(), 42)
    assert.equal(api.packed(), 257)
    assert.equal(api.same(), 1)
    assert.deepEqual(trace, [1, 2, 3, 4, 5, 6])
  }
  {
    // Keep the enum live while unused derived implementations disappear.
    const base = `(enum Mode (Quick) (Full))
(fn choose [(full bool/T)] Mode (if full (variant _ Full) (variant _ Quick)))
(export "choose" choose)
(fn main [] unit/T ())`
    const derived = '(import std/enum)\n' + base.replace('(Full))', '(Full) :derive [enum/Values])')
    const equality = '(import std/equal)\n' + base.replace('(Full))', '(Full) :derive [equal/Eq])')
    const hashing = '(import std/hash)\n' + equality.replace('[equal/Eq]', '[equal/Eq hash/Hash]')
    const ordering = '(import std/order)\n' + equality.replace('[equal/Eq]', '[equal/Eq order/Ord]')
    const plain = build(base)
    assert.deepEqual(build(ordering), plain)
    assert.deepEqual(build(hashing), plain)
    assert.deepEqual(build(derived), plain)
    const expand = program => program.replace('(Quick)', '(A) (B) (C) (D) (E) (F) (G) (Quick)')
    assert.deepEqual(build(expand(derived)), build(expand(base)))
    assert.deepEqual(build(equality), plain)
  }
  {
    // Exceed the V8 array.new_fixed limit and inspect every generated tag.
    const count = 10001
    const cases = Array.from({length: count}, (_, i) => `(Case${i})`).join(' ')
    const program = build(`(import std/enum)
(import std/equal)
(import std/hash)
(enum Mode ${cases} :derive [enum/Values equal/Eq hash/Hash])
(fn values [] (array/T Mode) (enum/values))
(fn size [(xs (array/T Mode))] i32/T (array/length xs))
(fn at [(xs (array/T Mode)) (i i32/T)] Mode (array/get xs i))
(fn code [(x Mode)] i32/T (hash/of x))
(export "values" values)
(export "size" size)
(export "at" at)
(export "code" code)
(fn main [] unit/T ())`)
    const {instance} = await WebAssembly.instantiate(program)
    const {values, size, at, code} = instance.exports
    const first = values()
    const second = values()
    assert.notEqual(first, second)
    assert.equal(size(first), count)
    assert.equal(size(second), count)
    for (let i = 0; i < count; i++) {
      const item = at(first, i)
      assert.equal(code(item), i)
      assert.notEqual(item, at(second, i))
      assert.equal(code(at(second, i)), i)
    }
  }
  {
    // Compare every pair across independent allocations, including tags large enough to need more than one byte as signed i32 constants.
    const count = 128
    const cases = Array.from({length: count}, (_, i) => `(Case${i})`).join(' ')
    const program = build(`(import std/equal)
(import std/enum)
(import std/hash)
(import std/order)
(enum Mode ${cases} :derive [equal/Eq hash/Hash order/Ord enum/Values])
(fn compare [(a Mode) (b Mode)] i32/T
  (match (order/compare a b) ((Less) -1) ((Equal) 0) ((Greater) 1)))
(export "compare" compare)
(fn code [(value Mode)] i32/T (hash/of value))
(export "code" code)
(fn make [(i i32/T)] Mode (array/get ((enum/values Mode)) i))
(fn same [(a Mode) (b Mode)] bool/T (equal/same a b))
(export "make" make)
(export "same" same)
(fn main [] unit/T ())`)
    const {instance} = await WebAssembly.instantiate(program)
    const {make, same, code, compare} = instance.exports
    const left = Array.from({length: count}, (_, i) => make(i))
    const right = Array.from({length: count}, (_, i) => make(i))
    for (let i = 0; i < count; i++) {
      assert.equal(code(left[i]), i)
      assert.equal(code(right[i]), i)
      for (let j = 0; j < count; j++) {
        assert.equal(same(left[i], right[j]), Number(i === j))
        assert.equal(compare(left[i], right[j]), Math.sign(i - j))
      }
    }
  }
  assert.deepEqual(build(`(import std/text :as fmt)
(struct Point [(x i32/T) (y i32/T)] :derive [fmt/Display])
(enum Event (Stop) (Changed Point) :derive [fmt/Display])
(import std/list)
(import std/vector)
(fn render [(items (vector/T (list/T Event)))] text/T (fmt/of items))
(import std/equal)
(import std/order)
(fn matches [(xs (vector/T i32/T))] bool/T (equal/same xs xs))
(fn ordering [(xs (vector/T i32/T))] order/T (order/compare xs xs))
(fn main [] unit/T ())`), build('(fn main [] unit/T ())'))
  const mixed = build(observe + `(global dead i32/T 10)
(fn main [] unit/T
  (do (+ (observe 1) (* 2 (global/get dead))) ()))`)
  assert.deepEqual(mixed, build(observe + '(fn main [] unit/T (do (observe 1) ()))'))

  for (const expr of [
    '(do (observe 1) (+ 2 (global/get dead)))',
    '(let/* [(x (global/get dead)) (y (observe 1))] (* x y))',
    '(+ (do (observe 1) (global/get dead)) 2)',
  ]) {
    assert.deepEqual(build(observe + `(global dead i32/T 10)
(fn main [] unit/T (do ${expr} ()))`), mixed)
  }

  const deadBranch = build(observe + `(global dead i32/T 10)
(fn main [] unit/T
  (let v (global/get dead)
    (do (if/likely (> (observe 1) v) (+ v 2) (do v (* v 3))) ())))`)
  assert.deepEqual(deadBranch, mixed)

  const pureNested = build(`(global dead i32/T 10)
(fn main [] unit/T
  (let v (global/get dead)
    (do (if (> v 2) (if (< v 9) (* v 2) 1) (+ 1 v)) ())))`)
  assert.deepEqual(pureNested, build('(fn main [] unit/T ())'))

  // The inner arms disappear.
  // Their condition still belongs to the outer arm.
  const gated = expr => build(observe + `(global dead i32/T 10)
(fn gated [(n i32/T)] i32/T
  (do
    (if (> n 0) 0 ${expr})
    (observe 7)))
(export "gated" gated)
(fn main [] unit/T ())`)
  const gatedBytes = gated(`(if/likely (> (i32/div (observe 42) n) 0)
      (global/get dead) (* n 2))`)
  assert.deepEqual(gatedBytes, gated('(i32/div (observe 42) n)'))
  const gatedTrace = []
  const gatedApi = (await WebAssembly.instantiate(gatedBytes, {
    host: {observe: n => { gatedTrace.push(n); return n }}
  })).instance.exports
  assert.equal(gatedApi.gated(1), 7)
  assert.equal(gatedApi.gated(-1), 7)
  assert.throws(() => gatedApi.gated(0), WebAssembly.RuntimeError)
  assert.deepEqual(gatedTrace, [7, 42, 7, 42])

  const selection = build(observe + `(global dead i32/T 10)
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

  const nestedEffects = build(observe + `(global (mut total) i32/T 0)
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

  const ordered = build(observe + `(global dead i32/T 99)
(fn execute [] i32/T
  (let/* [(x (global/get dead))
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

  const guarded = build(`(import/fn observe "host" "observe" [i32/T] i32/T)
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

  const effects = build(`(import/fn observe "host" "observe" [i32/T] i32/T)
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
  const trimmed = build(nested)
  assert.deepEqual(trimmed, build(nested.replace('(dead "never")', '')
    .replace('(if false (text/code-unit-length dead) (+ n x))', '(+ n x)')))
  assert.equal((await WebAssembly.instantiate(trimmed)).instance.exports.nested(40), 42)
} finally {
  rmSync(dir, {recursive: true, force: true})
}

// Execute remapped references independently of the compiler's WAT names.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

const dx = fileURLToPath(new URL('../dx', import.meta.url))
const dir = mkdtempSync(join(tmpdir(), 'dx compact '))
const source = join(dir, 'command.dx')
const wasm = join(dir, 'command.wasm')
async function checkReferences() {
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

  // A local alias can also escape, be shadowed or capture a host function.
  {
    writeFileSync(source, `(import/fn trace "host" "trace" [i32/T] i32/T)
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
(fn main [] unit/T ())`)
    execFileSync(dx, ['build', source, '-o', wasm])
    const events = []
    const {instance} = await WebAssembly.instantiate(readFileSync(wasm), {host: {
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
}

// A plain command can number private markers, while every exposed type still links to a module.
function checkCommandMarkers(build) {
  writeFileSync(join(dir, 'other.dx'), '(struct Check [(x i32/T)])', {flag: 'wx'})
  const types = '(import model) (import other)'
  const report = '(import/fn report "host" "report" [i32/T] unit/T)'
  const classify = `(fn classify [(value (Nullable eq/T))] i32/T
  (match value
    ((:is model/Check item) (get item x))
    ((:is other/Check item) (+ (get item x) 1))
    (_ -1)))`
  const run = (bytes, expected, imports = {}) => {
    const results = []
    const host = {report: n => results.push(n), ...imports}
    new WebAssembly.Instance(new WebAssembly.Module(bytes), {host}).exports._start()
    assert.deepEqual(results, expected)
  }
  const local = `${types} ${report} ${classify}
(fn main [] unit/T
  (do
    (report (classify (ref/nullable (eq/of-ref (new model/Check 41)))))
    (report (classify (ref/nullable (eq/of-ref (new other/Check 41)))))))`
  const bytes = build(local)
  run(bytes, [41, 42])
  assert.deepEqual(build(local + '\n(import/fn dead "host" "dead" [model/Check] other/Check)'), bytes)
  const library = build(`${types} ${classify}
(fn make [] model/Check (new model/Check 41))`, true)
  const api = new WebAssembly.Instance(new WebAssembly.Module(library)).exports
  const exported = build(`${types} ${classify}
(fn main [] unit/T ())
(export "classify" classify)`)
  const command = new WebAssembly.Instance(new WebAssembly.Module(exported)).exports
  assert.equal(command.classify(api.make()), 41)
  run(build(`${types} ${report} ${classify}
(import/fn make "host" "make" [] model/Check)
(fn main [] unit/T (report (classify (ref/nullable (eq/of-ref (make))))))`), [41], api)
  run(build(`${types} ${report}
(import/fn classify "host" "classify" [(Nullable eq/T)] i32/T)
(fn main [] unit/T (report (classify (ref/nullable (eq/of-ref (new other/Check 41))))))`), [42], api)

  // A private record could otherwise share the first compact marker with an explicit sibling.
  const collision = build(`(import model)
(struct Local [(x i32/T)])
(fn/type Digit (FnRef f64/T i64/T []))
(wasm/rec [Local Digit])
(fn inspect [(choice i32/T)] i32/T
  (let item (if (= choice 0) (eq/of-ref (new Local 0)) (eq/of-ref (new model/Check 1)))
    (if (ref/test model/Check item) 1 0)))`, true)
  const {inspect} = new WebAssembly.Instance(new WebAssembly.Module(collision)).exports
  assert.equal(inspect(0), 0)
  assert.equal(inspect(1), 1)

  // The internal callback cycle has a different signature from the exported scalar function.
  const isolated = owner => build(`(namespace ${owner} :as data
  (struct Node [(next (Nullable (FnRef Node i32/T))) (n i32/T)]))
(fn/private value [(node data/Node)] i32/T (get node n))
(fn answer [(x i32/T)] i32/T
  (value (new data/Node (ref/null (FnRef data/Node i32/T)) x)))`, true)
  const internal = isolated('first')
  assert.deepEqual(isolated('other'), internal)
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(internal)).exports.answer(42), 42)

  // Boolean and unit signatures carry fixed markers even when exported under several names.
  const marked = owner => build(`(namespace ${owner} :as data (struct Cell [(n i32/T)]))
(fn/type Predicate (FnRef i32/T bool/T))
(fn/private positive [(cell data/Cell)] bool/T (> (get cell n) 0))
(fn check [(x i32/T)] bool/T :wasm/type Predicate (positive (new data/Cell x)))
(fn verify [] unit/T (if (check 1) () (trap)))
(export "test" check)
(export "again" check)`, true)
  const flags = marked('first')
  assert.deepEqual(marked('other'), flags)
  const predicates = new WebAssembly.Instance(new WebAssembly.Module(flags)).exports
  assert.equal(predicates.test(0), 0)
  assert.equal(predicates.again(1), 1)
  assert.equal(predicates.verify(), 0)

  // Both canonical packed widths can cross modules without exposing either private record.
  for (const [type, literal, length] of [
    ['text/T', '"x🙂"', 'text/code-unit-length'],
    ['byte-array/T', '(byte-array/literal 0 128 255)', 'byte-array/length'],
  ]) {
    const packedTypes = owner => `(namespace ${owner} :as data (struct Box [(s ${type})]))
(fn/type Echo (FnRef ${type} ${type}))
(fn/private unpack [(box data/Box)] ${type} (get box s))`
    const sender = owner => build(`${packedTypes(owner)}
(fn value [] ${type} ${literal})
(fn echo [(s ${type})] ${type} :wasm/type Echo (unpack (new data/Box s)))
(fn maybe [(n i32/T)] (Nullable ${type})
  (if (= n 0) (ref/null ${type}) (ref/nullable (value))))
(export "copy" echo)`, true)
    const receiver = owner => build(`${packedTypes(owner)}
(import/fn copy "host" "copy" [${type}] ${type} :wasm/type Echo)
(import/fn maybe "host" "maybe" [i32/T] (Nullable ${type}))
(fn size [(s ${type})] i32/T (${length} (copy (unpack (new data/Box s)))))
(fn fetch [(n i32/T)] (Nullable ${type}) (maybe n))
(export "relay" copy)`, true)
    const sent = sender('first')
    const received = receiver('other')
    assert.deepEqual(sent, sender('other'))
    assert.deepEqual(received, receiver('first'))
    const host = new WebAssembly.Instance(new WebAssembly.Module(sent)).exports
    const client = new WebAssembly.Instance(new WebAssembly.Module(received), {host}).exports
    const payload = host.value()
    assert.equal(client.size(payload), 3)
    assert.equal(client.relay(payload), payload)
    assert.equal(client.fetch(0), null)
    assert.equal(client.size(client.fetch(1)), 3)
  }

  // The scalar callback, its child and a second group all depend on the companion record.
  // Two modules declare the same type names and layouts under different owners.
  const group = `(struct Cell [(n i32/T)])
(fn/type Source (FnRef i32/T) :wasm/open)
(wasm/rec [Source Cell])
(fn/type Child (FnRef i32/T) :wasm/parent Source)
(fn/type Link (FnRef Source i32/T))
(fn/type Indirect (FnRef i32/T))
(wasm/rec [Indirect Link])`
  const provider = owner => {
    writeFileSync(join(dir, owner + '.dx'), group, {flag: 'wx'})
    const bytes = build(`(import ${owner} :as data)
(fn read [] i32/T :wasm/type data/Source 41)
(fn next [] i32/T :wasm/type data/Child 42)
(fn deep [] i32/T :wasm/type data/Indirect 43)`, true)
    return new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  }
  const matching = provider('input')
  const different = provider('rival')
  for (const [name, type, result] of [
    ['read', 'Source', 41],
    ['next', 'Child', 42],
    ['deep', 'Indirect', 43],
  ]) {
    const bytes = build(`(import input) ${report}
(import/fn get-value "host" "${name}" [] i32/T :wasm/type input/${type})
(fn main [] unit/T (report (get-value)))`)
    run(bytes, [result], matching)
    assert.throws(() => run(bytes, [], different), WebAssembly.LinkError)
  }
}

async function checkAliases(build) {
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

  for (const body of [
    '(let/* [(f increment) (g f) ((id (-> i32/T i32/T)) identity)] (apply g (id 41)))',
    '(let f increment (let f f (f (identity 41))))',
  ]) {
    const aliases = build(named.replace('(apply increment (apply identity 41))', body))
    assert.deepEqual(aliases, applied)
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(aliases)).exports.answer(), 42)
  }
  for (const body of [
    '(let f increment (if (ref/same f f) (f 41) 0))',
    '(let/* [(f increment) (g (lambda [] (f 41)))] (g))',
  ]) {
    const bytes = build(named.replace('(apply increment (apply identity 41))', body))
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.answer(), 42)
  }
}


try {
  await checkReferences()
  const build = (program, module = false) => {
    writeFileSync(source, program)
    execFileSync(dx, ['build', ...(module ? ['--module'] : []), source, '-o', wasm])
    return execFileSync('wasm-tools', ['strip', '-d', '^name$', wasm])
  }
  // Unused JSON floats and their aggregate storage leave no stripped Wasm behind.
  {
    const settings = join(dir, 'numbers.json')
    const program = '(import "numbers.json" :as cfg)\n(fn main [] unit/T (do (cfg/value) ()))'
    writeFileSync(settings, '{"value":42}', {flag: 'wx'})
    const before = build(program)
    writeFileSync(settings, '{"value":42,"x":1e2,"a":[-0.0,0.5],"r":{"f":5e-324,"xs":[1e2,0.125]},"rows":[{"n":[1.5]},{"n":[]}]}')
    assert.deepEqual(build(program), before)
  }
  // A named procedure call supplies a unit value locally while a first-class reference needs a callable adapter.
  {
    const bytes = build(`(import/fn send "host" "send" [i32/T] unit/T)
(import/fn next "host" "next" [i32/T] i32/T)
(import/fn flag "host" "flag" [bool/T] unit/T)
(global native funcref (ref/values send))
(export "native" (global native))
(fn handle [] (FnRef i32/T unit/T) (ref/func send))
(fn run [(x bool/T)] unit/T (do (send (next 1)) (flag x) (send (next 2))))`, true)
    const events = []
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes), {host: {
      send(n) { events.push(n); return 42 },
      next(n) { events.push('next ' + n); return n + 10 },
      flag(n) { events.push('flag ' + n) }
    }}).exports
    assert.equal(api.run(2), 0)
    assert.equal(api.handle()(13), 0)
    assert.equal(api.native.value(14), undefined)
    assert.deepEqual(events, ['next 1', 11, 'flag 1', 'next 2', 12, 13, 14])
  }

  checkCommandMarkers(build)
  const empty = '(fn main [] unit/T ())'
  const reader = build(`(import std/cli)
(fn main [] unit/T
  (match (cli/read-file-text "input" :follow false)
  ((Ok value) (cli/print value))
  (_ (cli/exit 1))))`)
  const imports = WebAssembly.Module.imports(new WebAssembly.Module(reader))
    .filter(item => item.module === 'wasi_snapshot_preview1').map(item => item.name)
  for (const name of ['path_open', 'fd_read', 'fd_close']) assert.ok(imports.includes(name), name)
  for (const name of ['path_create_directory', 'path_rename', 'path_unlink_file', 'path_filestat_get']) assert.ok(!imports.includes(name), name)
  const metadata = build(`(import std/cli)
(fn main [] unit/T
  (match (cli/path-kind-at 3 "input") ((Ok (File)) ()) (_ (trap))))`)
  assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(metadata)), [
    {module: 'wasi_snapshot_preview1', name: 'path_filestat_get', kind: 'function'},
  ])
  const output = build(`(import std/cli)
(fn main [] unit/T
  (match (cli/write-chunk (cli/stdout) (byte-array/literal 65))
    ((Ok _) ())
    ((Err _) (trap))))`)
  assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(output)), [
    {module: 'wasi_snapshot_preview1', name: 'fd_write', kind: 'function'},
  ])
  const names = readdirSync(new URL('../std/', import.meta.url))
    .filter(file => file.endsWith('.dx') && !file.endsWith('.test.dx')).sort().map(file => file.slice(0, -3))
  const hosts = new Set(['cli', 'clock', 'process', 'tcp'])
  const pure = names.filter(name => !hosts.has(name))
  const client = group => group.map((name, i) => `(import std/${name} :as unused${i})`).join('\n') + '\n' + empty
  // Plain modules keep declared imports even when their callers are dead.
  // A host dependency anywhere in the combined graph breaks the pure library contract.
  function interfaces(group) {
    writeFileSync(source, client(group))
    execFileSync(dx, ['build', '--module', source, '-o', wasm])
    const module = new WebAssembly.Module(readFileSync(wasm))
    return [...new Set(WebAssembly.Module.imports(module).map(item => item.module))].sort()
  }
  assert.ok(pure.includes('http') && pure.includes('jsonrpc') && pure.includes('websocket'))
  assert.deepEqual(interfaces(pure), [])
  assert.deepEqual(interfaces(names), [
    'dx_process_v1', 'dx_tcp_v1', 'wasi:clocks/monotonic-clock@0.2.0', 'wasi_snapshot_preview1',
  ])

  // Commands should drop the entire graph, including host bindings and their memories.
  // Isolate an offending library only when the combined check fails.
  const baseline = build(empty)
  const combined = build(client(names))
  if (!combined.equals(baseline)) {
    for (const name of names) assert.deepEqual(build(client([name])), baseline, name)
    assert.deepEqual(combined, baseline, 'combined standard library')
  }
  await checkAliases(build)
} finally {
  rmSync(dir, {recursive: true, force: true})
}

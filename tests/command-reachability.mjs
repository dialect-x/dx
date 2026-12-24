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

// A plain command can number private markers, while every exposed type still links to a module.
function checkCommandMarkers(build) {
  writeFileSync(join(dir, 'model.dx'), '(struct Check [(x i32/T)])', {flag: 'wx'})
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

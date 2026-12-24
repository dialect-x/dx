import {fixtureCommand, fixtureResult} from './fixture.mjs'
import {checkAtomicMemory} from './atomic-memory.mjs'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const [, , flag, seed, ...groups] = process.argv
if (flag !== '--compiler' || !seed) throw new Error('Expected --compiler FILE.wasm')
const dx = fileURLToPath(new URL('../dx', import.meta.url))
const selected = ['--compiler', resolve(seed)]
const jobs = groups[0] === '--jobs' ? groups.splice(0, 2) : []
const compiled = new WebAssembly.Module(readFileSync(seed))
const cwd = mkdtempSync(join(tmpdir(), 'dx exports '))
process.env.DX_CACHE_DIR ||= join(cwd, '.cache')
const entry = join(cwd, 'main.dx')
const source = `(import helper :as h)
(import std/pair)
(type/alias Reply (pair/T bool/T (pair/T i64/T (pair/T bool/T i32/T))))
(import/values dormant "unreachable" "many" [] Reply)
(import/values read "host" "read" [bool/T i32/T] Reply)
(fn read-fn [] non-null-funcref (ref/func read))
(fn read-values [] (FnRef bool/T i32/T [bool/T i64/T bool/T i32/T]) (ref/values read))
(fn direct [(n i32/T)] i32/T
  (let [first [wide [ok value]]] (read true n)
    (if (and first ok) (+ (i64/low-bits wide) value) -1)))
(fn retained [(n i32/T)] Reply (read false n))
(export/values "retained" retained)
(fn inline [] i32/T
  (let [_ [_ [_ value]]] (apply (ref/values read) false 9) value))
(export "read" read)
(export/values "read-again" read)
(export "read-fn" read-fn)
(export "read-values" read-values)
(export "direct" direct)
(export "inline" inline)
(import/fn lost "unreachable" "lost" [] i32/T)
(import/fn mark "host" "mark" [] unit/T)
(import/fn flag "host" "flag" [bool/T] bool/T)
(fn/private twice [(x i32/T)] i32/T (+ x x))
(fn split [(x i32/T)] (pair/T i32/T (pair/T bool/T i32/T))
  (do (mark) (new pair/T x (new pair/T true (+ x 1)))))
(fn native [] (FnRef i32/T [i32/T bool/T i32/T]) (ref/values split))
(fn plain [] i32/T (get (split 42) first))
(fn main [] unit/T (mark))
(export/values "parts" split)
(export/values "same" split)
(export "native" native)
(export "boxed" split)
(export "plain" plain)
(export/values "void" main)
(export/values "host" mark)
(export "倍" twice)
(export "alias" twice)
(export "value" h/value)
(export "flag" flag)
(export "manually" main)
(global base i32/T 12)
(global answer i32/T (+ (global/get base) (global/get h/base)))
(global (mut count) i32/T 5)
(global callback (FnRef i32/T) (ref/func only-here))
(fn/private only-here [] i32/T 37)
(fn bump [] unit/T (global/set count (+ (global/get count) 1)))
(export "answer" (global answer))
(export "count" (global count))
(export "total" (global count))
(export "wide" (global h/wide))
(export "callback" (global callback))
(export "bump" bump)
(fn fail [] unit/T (throw h/problem 42))
(export "fail" fail)
(export "problem" (tag h/problem))
(export "issue" (tag h/problem))
(export "other" (tag h/other))
(export "slots" (table h/slots))
(export "dispatch" (table h/slots))
(memory heap 1)
(export "buffer" (memory heap))`

function exercise(bytes) {
  const module = new WebAssembly.Module(bytes)
  const events = []
  const api = new WebAssembly.Instance(module, {host: {
    mark() { events.push('main') },
    read(flag, n) {
      events.push([flag, n])
      return [-7, 40n, n ? 9 : 0, n]
    },
    flag(x) { events.push(x); return x ? -5 : 0 },
  }}).exports
  assert.equal(api.slots.length, 2)
  assert.equal(api.slots.get(0)(3), 4)
  assert.equal(api.slots.get(1)(3), 6)
  api.dispatch.set(0, api.dispatch.get(1))
  assert.equal(api.slots.get(0)(3), 6)
  assert.throws(() => api.fail(), error =>
    error instanceof WebAssembly.Exception && error.is(api.problem) &&
    error.is(api.issue) && !error.is(api.other) && error.getArg(api.issue, 0) === 42)
  assert.equal(api.answer.value, 42)
  assert.throws(() => { api.answer.value = 1 }, TypeError)
  assert.equal(api.callback.value(), 37)
  assert.equal(api.wide.value, 9007199254740993n)
  assert.equal(api.count.value, 5)
  // A host can wrap the same Wasm cell in distinct objects.
  api.total.value = 29
  assert.equal(api.count.value, 29)
  api.bump()
  assert.equal(api.total.value, 30)
  assert.equal(api.alias, api.倍)
  assert.equal(api.倍(7), 14)
  assert.equal(api.value(), 42)
  assert.equal(api.flag(0), 0)
  assert.equal(api.flag(-8), 1)
  assert.equal(api.manually(), 0)
  assert.equal(api._start(), undefined)
  assert.deepEqual(events, [0, 1, 'main', 'main'])
  assert.equal(api.buffer.buffer.byteLength, 65536)
  events.length = 0
  assert.equal(api.parts, api.same)
  assert.equal(api.parts, api.native())
  assert.deepEqual(api.parts(7), [7, 1, 8])
  assert.equal(typeof api.boxed(3), 'object')
  assert.equal(api.plain(), 42)
  assert.equal(api.void(), undefined)
  assert.equal(api.host(), undefined)
  assert.deepEqual(events, Array(5).fill('main'))
  events.length = 0
  assert.equal(api.read, api['read-again'])
  assert.equal(api.read, api['read-fn']())
  assert.equal(api.read, api['read-values']())
  assert.deepEqual(api.read(-12, 8), [1, 40n, 1, 8])
  assert.deepEqual(api.read(0, 0), [1, 40n, 0, 0])
  assert.equal(api.direct(2), 42)
  assert.equal(api.direct(0), -1)
  assert.deepEqual(api.retained(6), [1, 40n, 1, 6])
  assert.equal(api.inline(), 9)
  assert.deepEqual(events, [[1, 8], [0, 0], [1, 2], [1, 0], [0, 6], [0, 9]])
  const imports = WebAssembly.Module.imports(module).map(i => [i.module, i.name, i.kind]).sort()
  assert.deepEqual(imports, [['host', 'flag', 'function'], ['host', 'mark', 'function'], ['host', 'read', 'function']])
  return WebAssembly.Module.exports(module).map(e => [e.name, e.kind]).sort()
}

// Reuse the compiled command for independent emission checks.
// Keep launcher comparisons for file output and resident builds.
function emit() {
  return fixtureCommand(compiled, cwd, entry, 'build')
}

function build(args, output, resident = false) {
  const path = join(cwd, output)
  const reply = execFileSync(dx, ['build', ...args, ...(resident ? ['--stdio'] : []), entry, '-o', path],
    {cwd, input: resident ? 'build\n' : '', encoding: 'utf8'})
  if (resident) assert.deepEqual(JSON.parse(reply), {ok: true})
  return readFileSync(path)
}

async function checkAtomics() {
  function compile(input, modules = new Map()) {
    for (const [name, contents] of modules) {
      const path = join(cwd, name + '.dx')
      mkdirSync(dirname(path), {recursive: true})
      writeFileSync(path, contents, {flag: 'wx'})
    }
    const exports = Array.from(input.matchAll(/^\(fn ([^ ]+) /gm), ([, name]) => `(export "${name}" ${name})`)
    writeFileSync(entry, `${input}\n(fn main [] unit/T ())\n${exports.join('\n')}`)
    return emit()
  }
  for (const width of ['i32', 'i64']) await checkAtomicMemory(compile, width)
}

function checkExports() {
  writeFileSync(entry, source)
  const actual = build(selected, 'command.wasm')
  const exports = exercise(actual)
  const expected = {
    function: ['_start', 'read', 'read-again', 'read-fn', 'read-values', 'direct', 'retained', 'inline',
      'parts', 'same', 'native', 'boxed', 'plain', 'void', 'host', '倍', 'alias', 'value', 'flag', 'manually', 'bump', 'fail'],
    global: ['answer', 'count', 'total', 'wide', 'callback'],
    tag: ['problem', 'issue', 'other'],
    table: ['slots', 'dispatch'],
    memory: ['buffer'],
  }
  assert.deepEqual(exports, Object.entries(expected).flatMap(([kind, names]) => names.map(name => [name, kind])).sort())
  assert.deepEqual(build(selected, 'session.wasm', true), actual)
}

function checkDeclarations() {
  const forms = `(import helper :as h)
(fn/private value [] i32/T 42)
(memory buffer 1)
(export "_start" value)
(export "" value)
(export "count" (global h/wide))
(export "handler" (tag h/problem))
(export "callbacks" (table h/slots))
(export "bytes" (memory buffer))`
  for (const [extra, problem] of [
    ['', null],
    ['(export "answer" h/value)', null],
    ['(fn public [] i32/T 42) (export "public" value)', /duplicate export public/],
    ['(fn/private local [] i32/T 42) (export "local" local)', null],
    ['(module/exports explicit) (fn local [] i32/T 42) (export "local" local)', null],
    ['(test "case" true) (export "dx.test:case" value)', /duplicate export dx.test:case/],
    ['(export "🙂" missing)', /:13: unknown function missing/],
    ['(fn (id A) [(x A)] A x) (export "identity" id)', /generic function id/],
    ['(export "bytes" value)', /:9: duplicate export bytes/],
    ['(export "callbacks" (global h/wide))', /duplicate export callbacks/],
    ['(export "x" (memory missing))', /:21: unknown memory missing/],
    ['(export "x" (global missing))', /unknown global missing/],
    ['(export "x" (table missing))', /unknown table missing/],
    ['(export "x" (tag missing))', /unknown tag missing/],
    ['(export/values "x" value)', /export\/values requires unit/],
  ]) {
    writeFileSync(entry, forms + '\n' + extra)
    const {status, stderr} = fixtureResult(compiled, cwd, entry, 'check')
    assert.equal(status, problem ? 1 : 0, extra + '\n' + stderr)
    if (problem) assert.match(stderr.toString(), problem)
  }
}

function checkErrors() {
  for (const [extra, problem] of [
    [`(import std/option :as o)
(fn bad [] (o/T i32/T)
  (let n (try/option (variant (o/T i32/T) None))
    (variant o/T Some (if n 1 2))))`, /bool\/T.*i32\/T/],
    ['(fn bad [] i32/T (if true 1 false))', /i32\/T.*bool\/T/],
    ['(fn bad [] (FnRef bool/T i32/T [bool/T i64/T bool/T i32/T]) (ref/func read))', /non-null-funcref/],
    ['(fn bad [] Reply (apply (ref/func read) true 0))', /non-null-funcref/],
    ['(import/values bad "host" "bad" [] i32/T)', /import\/values requires/],
    ['(import/values bad "host" "bad" [] unit/T)', /import\/values requires/],
    ['(import/values bad "host" "bad" [] (pair/T unit/T i32/T))', /invalid native result slot/],
    ['(export "" twice)', /:9: empty export name/],
    ['(export "_start" twice)', /:9: duplicate export _start/],
    ['(export/values "bad" twice)', /export\/values requires unit/],
    ['(export/values "alias" main)', /duplicate export alias/],
    ['(export "alias" main)', /duplicate export alias/],
    ['(export "buffer" main)', /duplicate export buffer/],
    ['(export "buffer" (global count))', /duplicate export buffer/],
    ['(export "alias" (global count))', /duplicate export alias/],
    ['(export "_start" (global count))', /duplicate export _start/],
    ['(export "new" (global missing))', /unknown global missing/],
    ['(export/values "new" (global count))', /invalid export/],
    ['(export "problem" (table h/slots))', /duplicate export problem/],
    ['(export "count" (tag h/other))', /duplicate export count/],
    ['(export "new" (tag absent))', /unknown tag absent/],
    ['(export "new" (table absent))', /unknown table absent/],
    ['(export "new" missing)', /unknown function missing/],
    ['(export "new" (fn twice))', /:15: invalid export/],
  ]) {
    writeFileSync(entry, source + '\n' + extra)
    const {status, stdout, stderr} = fixtureResult(compiled, cwd, entry, 'build')
    assert.equal(status, 1, stderr.toString())
    assert.equal(stdout.length, 0)
    assert.match(stderr.toString(), problem)
  }
}

function checkNativeBindings() {
  for (const [output, expected] of [
    ['x y', [7, 8]],
    ['y x', [8, 7]],
    ['x x', [7, 7]],
    ['x (+ y 1)', [7, 9]],
    ['(let x 3 x) y', [3, 8]],
  ]) {
    writeFileSync(entry, `(module/exports explicit)
(import std/pair)
(fn/private split [(n i32/T)] (pair/T i32/T i32/T) (new pair/T n (+ n 1)))
(fn run [(n i32/T)] (pair/T i32/T i32/T)
  (let/* [
    ([x y] (split n))]
    (new pair/T ${output})))
(fn main [] unit/T ())
(export/values "run" run)`)
    const bytes = emit()
    const wat = execFileSync('wasm-tools', ['print'], {input: bytes, encoding: 'utf8'})
    assert.equal(/\breturn_call /.test(wat), output === 'x y', output)
    assert.deepEqual(new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.run(7), expected)
  }
  const callback = `(type $f (func (param i32) (result i32 i64 i32)))`
  const provider = new WebAssembly.Instance(new WebAssembly.Module(execFileSync('wasm-tools', ['parse'], {
    input: `(module ${callback}
      (global $count (export "count") (mut i32) (i32.const 0))
      (func (export "supply") (type $f)
        global.get $count i32.const 1 i32.add global.set $count
        local.get 0 i32.eqz if unreachable end
        local.get 0 i64.const 11 i32.const 7))`,
  }))).exports
  for (const [name, pattern, body, expected, boxed] of [
    ['all', '[a [b c]]', '(+ a (+ (i64/low-bits b) c))', 42, false],
    ['skip', '[a [_ c]]', '(- a c)', 17, false],
    ['discard', '[_ [_ _]]', '9', 9, false],
    ['suffix', '[a rest]', '(+ a (get rest second))', 31, true],
  ]) {
    writeFileSync(entry, `(import std/pair)
(type/alias Supply (FnRef i32/T [i32/T i64/T i32/T]))
(fn run [(f Supply) (n i32/T)] i32/T
  (let ${pattern} (apply f n) ${body}))
(fn main [] unit/T ())
(export "run" run)`)
    const bytes = emit()
    const wat = execFileSync('wasm-tools', ['print'], {input: bytes, encoding: 'utf8'})
    assert.equal(/struct\.new/.test(wat), boxed, name)
    const {run} = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    const before = provider.count.value
    assert.equal(run(provider.supply, 24), expected)
    assert.throws(() => run(provider.supply, 0), WebAssembly.RuntimeError)
    assert.equal(provider.count.value, before + 2)
  }
}

function checkHostBindings(indirect) {
  const raw = execFileSync('wasm-tools', ['parse'], {input: `(module
    (rec (type (func (param i32) (result i32 i64 i32 i32 i32)))
      (type (func (param i32 i64 i32 i64 i32 i64))))
    (func (export "supply") (type 0)
      local.get 0 i32.eqz if unreachable end
      i32.const -7 i64.const 4294967297 i32.const 0 local.get 0 i32.const 9))`})
  const {supply} = new WebAssembly.Instance(new WebAssembly.Module(raw)).exports
  const slots = new WebAssembly.Table({element: 'anyfunc', initial: 1})
  const events = []
  const host = {
    slots,
    supply(n) {
      events.push('supply')
      return supply(n)
    },
    index() {
      events.push('index')
      slots.set(0, null)
      return 0
    },
    argument(n) {
      events.push(n)
      slots.set(0, supply)
      return n
    },
    record(...values) { events.push(values) },
  }
  const call = indirect ? '(table/call-values slots (index) [i32/T] Reply (argument n))' : '(supply (argument n))'
  const order = n => indirect ? ['index', n] : [n, 'supply']
  for (const [name, pattern, body, boxed] of [
    ['full', '[a [b [c [d e]]]]', '(record a b c d e)', false],
    ['discard', '[_ [_ [_ [_ _]]]]', '()', false],
    ['suffix', '[a [b [c rest]]]', '(record a b c (get rest first) (get rest second))', true],
  ]) {
    writeFileSync(entry, `(import std/pair)
(import/table slots "host" "slots" funcref 1)
(import/fn index "host" "index" [] i32/T)
(import/fn argument "host" "argument" [i32/T] i32/T)
(import/fn record "host" "record" [bool/T i64/T bool/T i32/T bool/T] unit/T)
(type/alias Reply (pair/T bool/T (pair/T i64/T (pair/T bool/T (pair/T i32/T bool/T)))))
(import/values supply "host" "supply" [i32/T] Reply)
(fn run [(n i32/T)] unit/T
  (let ${pattern}
    ${call}
    ${body}))
(fn main [] unit/T ())
(export "run" run)`)
    const bytes = emit()
    const wat = execFileSync('wasm-tools', ['print'], {input: bytes, encoding: 'utf8'})
    assert.equal(/struct\.new/.test(wat), boxed, name)
    const {run} = new WebAssembly.Instance(new WebAssembly.Module(bytes), {host}).exports
    run(42)
    assert.deepEqual(events.splice(0), name === 'discard' ? order(42) :
      [...order(42), [1, 4294967297n, 0, 42, 1]])
    assert.throws(() => run(0), WebAssembly.RuntimeError)
    assert.deepEqual(events.splice(0), order(0))
  }
}

const checks = new Map([
  ['memory', 'memory-command'],
  ['atomic-memory', checkAtomics],
  ['scalar-memory', 'scalar-command'],
  ['data', ['lifetime-command', 'bulk-command']],
  ['data-runs', 'data-command'],
  ['integer-data', 'integer-command'],
  ['array-data', 'array-data-command'],
  ['indirect', 'indirect-command'],
  ['match-results', 'match-command'],
  ['fresh-results', ['block-tail-command', 'fresh-command']],
  ['native-bindings', checkNativeBindings],
  ['table-bindings', () => checkHostBindings(true)],
  ['import-bindings', () => checkHostBindings(false)],
  ['extern', 'extern'],
  ['active-elements', 'active-command'],
  ['table-limits', 'limits-command'],
  ['passive-elements', 'elements-command'],
  ['bindings', 'binding-command'],
  ['known-branches', ['branch-command', 'selection-command', 'propagation-command', 'fallback-command']],
  ['command-results', 'results-command'],
  ['aggregates', 'aggregate-command'],
  ['closures', 'closure-command'],
  ['literal', 'literal-command'],
  ['literal-arrays', 'literal-array-command'],
  ['derivations', 'derivation-command'],
  ['binding-depth', 'binding-depth'],
  ['trait-reachability', 'reachability-command'],
  ['discarded-calls', 'calls-command'],
  ['discard', ['discard-command', 'discarded-branch-command']],
  ['conditional-depth', 'conditional-command'],
  ['order', 'order'],
  ['exports', checkExports],
  ['globals', ['initializer-command', 'linked-global-command', 'cell-command']],
  ['boolean-globals', 'boolean-command'],
  ['text', 'text-global-command'],
  ['declarations', checkDeclarations],
  ['errors', checkErrors],
  ['startup', 'startup-command'],
])

try {
  writeFileSync(join(cwd, 'helper.dx'), `(fn value [] i32/T 42)
(global base i32/T 30)
(global wide i64/T (i64/literal "9007199254740993"))
(type/alias Code i32/T)
(tag problem [Code])
(tag other [Code])
(fn/private next [(x i32/T)] i32/T (+ x 1))
(fn/private twice [(x i32/T)] i32/T (+ x x))
(table slots (FnRef i32/T i32/T) 2 :init (ref/func next))
(elements slots 1 [twice])`, {flag: 'wx'})
  writeFileSync(entry, '', {flag: 'wx'})
  // Use the full inventory by default and keep the original focused names for mixed requests.
  const fixtures = new Set()
  for (const name of groups.length ? new Set(groups) : checks.keys()) {
    const check = checks.get(name)
    if (!check) throw new Error(`Unknown group ${name}. Choose from ${[...checks.keys()].join(', ')}`)
    if (Array.isArray(check)) check.forEach(group => fixtures.add(group))
    else if (typeof check === 'string') fixtures.add(check)
    else await check()
  }
  if (!groups.length || fixtures.size) {
    const args = groups.length ? [...selected, ...jobs, ...fixtures] : ['--exports', ...selected, ...jobs]
    execFileSync('bash', ['tests/run-wasm.sh', ...args], {stdio: 'inherit'})
  }
} finally {
  rmSync(cwd, {recursive: true, force: true})
}

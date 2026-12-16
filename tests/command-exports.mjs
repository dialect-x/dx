import './reference.mjs'
import {checkImportOrder} from './link.mjs'
import {standaloneSession} from '../tools/standalone-session.mjs'
import {checkBindingDepth} from './depth.mjs'
import {checkDerivations} from './derivation.mjs'
import {checkLiteralArrays} from './literal-array.mjs'
import {checkLiterals} from './literal.mjs'
import {checkDiscard, checkDiscardedCalls, checkTraitReachability} from './discard.mjs'
import {checkKnownBranches} from './known-branch.mjs'
import {checkCommandResults} from './command-result.mjs'
import {checkAggregates} from './aggregate.mjs'
import {checkClosures} from './closure.mjs'
import {checkAtomicMemory} from './atomic-memory.mjs'
import {checkExternReferences} from './extern-references.mjs'
import {checkPassiveElements} from './passive-elements.mjs'
import {checkDataRuns} from './data-runs.mjs'
import {checkIntegerData} from './integer-data.mjs'
import {checkScalarMemory} from './scalar-memory.mjs'
import {checkArrayData} from './array-data.mjs'
import {checkBulkMemory} from './bulk-memory.mjs'
import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const [, , flag, seed, ...groups] = process.argv
if (flag !== '--compiler' || !seed) throw new Error('Expected --compiler FILE.wasm')
const dx = fileURLToPath(new URL('../dx', import.meta.url))
const selected = ['--compiler', resolve(seed)]
const cross = groups[0] === '--cross'
if (cross) groups.shift()
const compilers = cross ? [[], selected] : [selected]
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

function build(args, output, resident = false) {
  const path = join(cwd, output)
  const reply = execFileSync(dx, ['build', ...args, ...(resident ? ['--stdio'] : []), entry, '-o', path],
    {cwd, input: resident ? 'build\n' : '', encoding: 'utf8'})
  if (resident) assert.deepEqual(JSON.parse(reply), {ok: true})
  return readFileSync(path)
}

function checkSegments(check) {
  let index = 0
  for (const args of compilers) {
    check((input, modules, names) => {
      if (args === compilers[0]) {
        for (const [name, contents] of modules) {
          const path = join(cwd, name + '.dx')
          mkdirSync(dirname(path), {recursive: true})
          writeFileSync(path, contents, {flag: 'wx'})
        }
      }
      const exports = names.map(name => `(export "${name}" ${name})`).join('\n')
      writeFileSync(entry, `${input}\n(fn main [] unit/T ())\n${exports}`)
      const bytes = build(args, `arrays-${++index}.wasm`)
      if (args.length) assert.deepEqual(build(args, `resident-arrays-${index}.wasm`, true), bytes)
      return bytes
    }, args === selected)
  }
}

let memoryIndex = 0
function memoryBinaries(input, names) {
  const exports = names.map(name => `(export "${name}" ${name})`).join('\n')
  writeFileSync(entry, `${input}\n(fn main [] unit/T ())\n${exports}`)
  memoryIndex++
  return compilers.map((args, i) => build(args, `data-${memoryIndex}-${i}.wasm`))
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
    return build(selected, `atomic-${++memoryIndex}.wasm`)
  }
  for (const width of ['i32', 'i64']) await checkAtomicMemory(compile, width)
}

function checkData() {
  const payload = Array.from({length: 16}, (_, i) => 42 + i).join(' ')
  const live = `(export "heap" (memory heap))
(data used heap 0 [17])
(passive-data first [${payload}])
(data heap 0 [19])
(memory heap 1)
(passive-data second [${payload}])
(fn copy [] unit/T (memory/init heap first 1 0 1))
(fn discard [] unit/T (do (data/drop first) (data/drop used)))
(fn read [] i32/T (byte-array/get (byte-array/from-data second 0 1) 0))
(fn literal [(i i32/T)] i32/T (byte-array/get (byte-array/literal ${payload}) i))
(export "copy" copy)
(export "discard" discard)
(export "read" read)
(export "literal" literal)
(fn main [] unit/T ())`
  writeFileSync(entry, live)
  const clean = build(selected, 'live.wasm')
  writeFileSync(entry, `(passive-data unused ["never copied"])
(fn/private dead [] unit/T (data/drop unused))
${live}`)
  const pruned = build(selected, 'pruned.wasm')
  assert.deepEqual(pruned, clean)
  const wat = execFileSync('wasm-tools', ['print', '-'], {input: pruned, encoding: 'utf8'})
  // Both named copies and the pooled literal must survive with separate lifetimes.
  assert.equal(wat.match(/^\s*\(data /gm)?.length, 5, wat)
  const api = new WebAssembly.Instance(new WebAssembly.Module(pruned)).exports
  api.copy()
  assert.deepEqual([...new Uint8Array(api.heap.buffer, 0, 2)], [19, 42])
  api.discard()
  assert.throws(() => api.copy(), WebAssembly.RuntimeError)
  assert.equal(api.read(), 42)
  assert.equal(api.literal(15), 57)

  checkBulkMemory(memoryBinaries)
  writeFileSync(join(cwd, 'payload.dx'), `(memory heap 1)
(passive-data seed [10 "é" 20])
(data used heap 0 [70])
(fn release [] unit/T (data/drop seed))`, {flag: 'wx'})
  writeFileSync(entry, `(import payload :as p)
(memory target 1)
(passive-data seed [9])
(fn main [] unit/T
  (do
    (memory/init p/heap p/seed 1 0 4)
    (memory/copy target p/heap 0 0 5)
    (memory/copy target target 1 0 5)
    (memory/fill target 6 511 2)
    (memory/init target seed 8 0 1)
    (p/release)
    (data/drop p/used)))
(fn used [(n i32/T)] unit/T (memory/init target p/used 0 0 n))
(fn copy [(n i32/T)] unit/T (memory/copy target p/heap 65535 0 n))
(fn fill [(n i32/T)] unit/T (memory/fill target 65535 7 n))
(export "used" used)
(export "copy" copy)
(export "fill" fill)
(export "bytes" (memory target))`)
  for (const [i, args] of compilers.entries()) {
    const bytes = build(args, `bulk-${i}.wasm`)
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    api._start()
    const view = new Uint8Array(api.bytes.buffer)
    assert.deepEqual([...view.slice(0, 9)], [70, 70, 10, 195, 169, 20, 255, 255, 9])
    assert.equal(api.used(0), 0)
    assert.throws(() => api.used(1), WebAssembly.RuntimeError)
    assert.throws(() => api.copy(2), WebAssembly.RuntimeError)
    assert.throws(() => api.fill(2), WebAssembly.RuntimeError)
    assert.equal(view[65535], 0)
    assert.throws(() => api._start(), WebAssembly.RuntimeError)
    if (args.length) assert.deepEqual(build(args, 'bulk-session.wasm', true), bytes)
  }
}

function checkMemory() {
  writeFileSync(join(cwd, 'storage.dx'), `(import/memory spare "host" "spare" 0)
(import/memory heap "host" "共有" 1 3)`, {flag: 'wx'})
  writeFileSync(entry, `(import storage :as s)
(import/global base "host" "base" i32/T)
(global index i32/T 4)
(global (mut observed) i32/T -1)
(data s/heap (* (global/get index) 4) [0 127 255])
(data s/heap (+ (global/get base) -1) [42 "é"])
(data scratch 16 [7])
(memory scratch 1)
(fn boot [] unit/T
  (global/set observed (+ (memory/load-byte s/heap 17) (text/code-unit-length "A😀"))))
(start boot)
(fn grow [] i32/T (memory/grow s/heap 1))
(fn main [] unit/T (memory/store-byte s/heap 21 (memory/load-byte scratch 16)))
(export "observed" (global observed))
(export "heap" (memory s/heap))
(export "alias" (memory s/heap))
(export "scratch" (memory scratch))
(export "grow" grow)`)
  for (const [i, args] of compilers.entries()) {
    const bytes = build(args, `memory-${i}.wasm`)
    const module = new WebAssembly.Module(bytes)
    const host = {spare: new WebAssembly.Memory({initial: 0}), base: 18}
    const link = memory => new WebAssembly.Instance(module, {host: {...host, 共有: memory}}).exports
    for (const limits of [{initial: 0, maximum: 3}, {initial: 1, maximum: 4}, {initial: 1}]) {
      assert.throws(() => link(new WebAssembly.Memory(limits)), WebAssembly.LinkError)
    }
    const memory = new WebAssembly.Memory({initial: 1, maximum: 2})
    new Uint8Array(memory.buffer).fill(99)
    const api = link(memory)
    assert.equal(api.heap, memory)
    assert.equal(api.alias, memory)
    assert.equal(api.observed.value, 45)
    assert.deepEqual([...new Uint8Array(memory.buffer, 15, 6)], [99, 0, 42, 195, 169, 99])
    assert.equal(new Uint8Array(api.scratch.buffer)[16], 7)
    assert.equal(api.grow(), 1)
    api._start()
    assert.equal(new Uint8Array(memory.buffer)[21], 7)
    assert.equal(api.grow(), -1)
    assert.ok(WebAssembly.Module.imports(module).some(item => item.name === 'spare' && item.kind === 'memory'))
    if (args.length) assert.deepEqual(build(args, 'memory-session.wasm', true), bytes)
  }
  writeFileSync(entry, '(memory m 1) (data m 4294967295 []) (fn main [] unit/T ())')
  for (const [i, args] of compilers.entries()) {
    const module = new WebAssembly.Module(build(args, `overflow-${i}.wasm`))
    assert.throws(() => new WebAssembly.Instance(module), WebAssembly.RuntimeError)
  }
}

function shareBindings(provider, client) {
  const env = new WebAssembly.Instance(provider).exports
  const imports = WebAssembly.Module.imports(client).map(i => [i.name, i.kind]).sort()
  assert.deepEqual(imports, [['base', 'global'], ['fail', 'function'], ['problem', 'tag'],
    ['slots', 'table'], ['spare', 'table'], ['unused', 'tag']])
  assert.equal(env.slots.get(1)(20), 21)
  const api = new WebAssembly.Instance(client, {env}).exports
  assert.equal(api.caught(), 42)
  assert.throws(() => api.send(), error =>
    error.is(env.problem) && error.is(api.forward) && !error.is(api.local) && error.getArg(env.problem, 0) === 40)
  assert.throws(() => api.other(), error => error.is(api.local) && !error.is(api.forward))
  assert.equal(env.slots.get(1)(20), 40)
  assert.equal(api.read(), 40)
  assert.equal(api.own.get(0)(20), 23)
  api.shared.set(1, api.own.get(0))
  assert.equal(env.slots.get(1)(20), 23)
  assert.equal(api.read(), 23)
  assert.throws(() => new WebAssembly.Instance(client, {env: {...env, problem: env.unused}}), WebAssembly.LinkError)
  assert.throws(() => new WebAssembly.Instance(client, {env: {...env, slots: env.spare}}), WebAssembly.LinkError)
}

function checkTableLimits() {
  // Inspect the limits without allocating a table with billions of elements.
  writeFileSync(entry, `(import/table external "env" "slots" funcref 2147483648 4294967295)
(table slots funcref 2 4294967295)
(export "external" (table external))
(export "slots" (table slots))
(fn main [] unit/T ())`)
  for (const [i, args] of compilers.entries()) {
    const input = build(args, `limits-${i}.wasm`)
    execFileSync('wasm-tools', ['validate', '--features', 'all'], {input})
    const wat = execFileSync('wasm-tools', ['print'], {input, encoding: 'utf8'})
    assert.match(wat, /\(import "env" "slots" \(table .*2147483648 4294967295 funcref/)
    assert.match(wat, /^\s*\(table .* 2 4294967295 funcref/m)
  }
}

function checkActiveElements() {
  // Imported tables precede local tables even when both exports are forward references.
  writeFileSync(entry, `(export "owned" (table local))
(export "shared" (table host))
(table local funcref 3)
(elements local 0 [first (ref/null-func) last])
(import/table host "env" "slots" funcref 4 5)
(fn/private first [] i32/T 11)
(fn/private last [] i32/T 42)
(fn copy [(dst i32/T) (src i32/T) (n i32/T)] unit/T (table/copy host local dst src n))
(fn size [] i32/T (table/size local))
(export "copy" copy)
(export "size" size)
(fn main [] unit/T ())`)
  for (const [i, args] of compilers.entries()) {
    const module = new WebAssembly.Module(build(args, `copy-tables-${i}.wasm`))
    const slots = new WebAssembly.Table({element: 'anyfunc', initial: 4, maximum: 5})
    const api = new WebAssembly.Instance(module, {env: {slots}}).exports
    assert.equal(api.shared, slots)
    assert.equal(api.size(), 3)
    api.copy(1, 0, 3)
    assert.equal(slots.get(1), api.owned.get(0))
    assert.equal(slots.get(1)(), 11)
    assert.equal(slots.get(2), null)
    assert.equal(slots.get(3)(), 42)
    api.copy(4, 3, 0)
    for (const range of [[3, 0, 2], [1, 2, 2], [0, 4, 0], [-1, 0, 0]]) {
      assert.throws(() => api.copy(...range), WebAssembly.RuntimeError)
    }
    assert.equal(slots.get(1)(), 11)
    assert.equal(slots.get(3)(), 42)
  }
  writeFileSync(join(cwd, 'provider.dx'), `(import/table left "env" "left" funcref 3)
(import/table right "env" "right" funcref 3)`, {flag: 'wx'})
  writeFileSync(entry, `(import provider :as p)
(import/global base "env" "base" i32/T)
(global stride i32/T 2)
(global (mut initialized) i32/T 0)
(fn/private first [] i32/T 11)
(fn/private last [] i32/T 42)
(elements p/right (as i32/T (+ (global/get base) -1)) [first])
(elements p/left (- (* (global/get stride) (global/get base)) 2) [last])
(elements p/right (i32/+ (global/get base) 1) [first])
(fn ready [] unit/T
  (global/set initialized (if (ref/is-null (table/get p/left 0)) 0 1)))
(start ready)
(export "initialized" (global initialized))
(fn main [] unit/T ())`)
  for (const [i, args] of compilers.entries()) {
    const bytes = build(args, `active-${i}.wasm`)
    const module = new WebAssembly.Module(bytes)
    const make = () => new WebAssembly.Table({initial: 3, element: 'anyfunc'})
    const load = (left, right, base) => new WebAssembly.Instance(module, {env: {left, right, base}}).exports
    const left = make()
    const right = make()
    assert.equal(load(left, right, 1).initialized.value, 1)
    assert.equal(left.get(0)(), 42)
    assert.equal(right.get(0)(), 11)
    assert.equal(right.get(2)(), 11)
    const shared = make()
    load(shared, shared, 1)
    assert.equal(shared.get(0)(), 42)
    assert.equal(shared.get(2)(), 11)
    assert.throws(() => load(make(), make(), 2), WebAssembly.RuntimeError)
    assert.throws(() => load(make(), make(), 0), WebAssembly.RuntimeError)
    if (args.length) assert.deepEqual(build(args, 'resident-active.wasm', true), bytes)
  }
  // The table reads the second imported global and the local table refers to a later function.
  writeFileSync(entry, `(table slots funcref 2 :init (global/get seed))
(table local funcref 1 3 :init (ref/func value))
(import/global count "env" "count" i32/T)
(import/global seed "env" "seed" funcref)
(fn value [] i32/T (global/get count))
(fn main [] unit/T ())
(export "value" value)
(export "local" (table local))
(export "slots" (table slots))`)
  for (const [i, args] of compilers.entries()) {
    const module = new WebAssembly.Module(build(args, `default-${i}.wasm`))
    const load = (seed, count) => new WebAssembly.Instance(module, {env: {seed, count}}).exports
    const first = load(null, 42)
    assert.equal(first.slots.get(0), null)
    assert.equal(first.local.get(0), first.value)
    const second = load(first.value, 17)
    assert.equal(second.local.get(0)(), 17)
    assert.equal(second.slots.get(0), first.value)
    assert.equal(second.slots.get(1)(), 42)
  }
  // An active segment can trap even if the table is never read or exported.
  writeFileSync(entry, `(table dead funcref 1)
(elements dead 4294967295 [])
(fn main [] unit/T ())`)
  for (const [i, args] of compilers.entries()) {
    const module = new WebAssembly.Module(build(args, `trap-${i}.wasm`))
    assert.throws(() => new WebAssembly.Instance(module), WebAssembly.RuntimeError)
  }
}

function checkBindings() {
  writeFileSync(entry, `(tag unused [])
(tag problem [i32/T])
(global base i32/T 40)
(fn fail [] i32/T (throw problem 2))
(fn next [(x i32/T)] i32/T (+ x 1))
(table slots (FnRef i32/T i32/T) 2 3 :init (ref/func next))
(table spare funcref 1)
(fn main [] unit/T ())
(export "fail" fail)
(export "base" (global base))
(export "unused" (tag unused))
(export "problem" (tag problem))
(export "slots" (table slots))
(export "spare" (table spare))`)
  const providers = compilers.map((args, i) => new WebAssembly.Module(build(args, `host-${i}.wasm`)))
  writeFileSync(join(cwd, 'binding.dx'), `(type/alias Code i32/T)
(type/alias Step (FnRef i32/T i32/T))
(import/tag unused "env" "unused" [])
(import/table spare "env" "spare" funcref 1)
(import/table slots "env" "slots" Step 2 3)
(import/tag problem "env" "problem" [Code])
(fn/private twice [(n i32/T)] i32/T (+ n n))
(elements slots 1 [twice])`, {flag: 'wx'})
  writeFileSync(entry, `(import binding :as b)
(tag local [i32/T])
(fn add [(n i32/T)] i32/T (+ n 3))
(table own (FnRef i32/T i32/T) 1 :init (ref/func add))
(import/global base "env" "base" i32/T)
(import/fn fail "env" "fail" [] i32/T)
(fn caught [] i32/T (try (fail) (catch b/problem [code] (+ code (global/get base)))))
(fn send [] unit/T (throw b/problem (global/get base)))
(fn other [] unit/T (throw local 7))
(fn read [] i32/T (apply (table/get b/slots 1) 20))
(fn main [] unit/T ())
(export "caught" caught)
(export "send" send)
(export "read" read)
(export "other" other)
(export "local" (tag local))
(export "forward" (tag b/problem))
(export "own" (table own))
(export "shared" (table b/slots))`)
  for (const [i, args] of compilers.entries()) {
    const bytes = build(args, `consumer-${i}.wasm`)
    const client = new WebAssembly.Module(bytes)
    for (const provider of providers) shareBindings(provider, client)
    if (args.length) assert.deepEqual(build(args, 'consumer-session.wasm', true), bytes)
  }
}

function shareText(provider, client) {
  const env = new WebAssembly.Instance(provider).exports
  const api = new WebAssembly.Instance(client, {env}).exports
  assert.equal(env.length(), 1)
  assert.equal(api.length(), 3)
  assert.equal(api.initial(), 3)
  assert.throws(() => { api.title.value = env.current.value }, TypeError)
  assert.throws(() => { api.current.value = null }, TypeError)
  api._start()
  assert.equal(env.length(), 3)
  env._start()
  assert.equal(api.shared(), 1)
}

function linked(bytes) {
  const module = new WebAssembly.Module(bytes)
  const count = new WebAssembly.Global({value: 'i32', mutable: true}, 3)
  const host = {count, initial: 40, unused: 12n}
  assert.deepEqual(WebAssembly.Module.imports(module).map(i => [i.module, i.name, i.kind]).sort(),
    [['外', 'count', 'global'], ['外', 'initial', 'global'], ['外', 'unused', 'global']])
  const api = new WebAssembly.Instance(module, {外: host}).exports
  assert.equal(api.sum.value, 42)
  assert.equal(count.value, 6)
  api._start()
  assert.equal(count.value, 48)
  count.value = 10
  assert.equal(api.total.value, 10)
  api.total.value = 0
  assert.equal(count.value, 0)
  assert.throws(() => new WebAssembly.Instance(module, {外: {...host, count: 3}}), WebAssembly.LinkError)
}

function startup(bytes, expected) {
  const module = new WebAssembly.Module(bytes)
  for (let i = 0; i < 2; i++) {
    const calls = []
    const api = new WebAssembly.Instance(module, {host: {
      initialize() { calls.push('init') },
      record(n) { calls.push(n) },
    }}).exports
    assert.deepEqual(calls, [expected])
    api._start()
    api._start()
    assert.deepEqual(calls, [expected, 42, 42])
  }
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
  if (cross) {
    assert.deepEqual(exercise(build([], 'reference.wasm')), exports)
    assert.deepEqual(exercise(build([], 'reference-session.wasm', true)), exports)
  }
  assert.deepEqual(build(selected, 'session.wasm', true), actual)
}

function checkBooleanGlobals() {
  const source = `(module/exports explicit)
(type/alias Flag bool/T)
(import/global (mut shared) "host" "shared" Flag)
(global initial Flag (global/get seed))
(global (mut copy) bool/T (global/get initial))
(import/global seed "host" "seed" bool/T)
(global (mut local) Flag true)
(global disabled bool/T false)
(fn read-copy [] Flag (global/get copy))
(fn read-shared [] bool/T (global/get shared))
(fn read-local [] Flag (global/get local))
(fn save [] unit/T (global/set local (global/get shared)))
(fn reset [] unit/T (global/set local (global/get disabled)))
(fn main [] unit/T (global/set shared (global/get copy)))
(export "shared" (global shared))
(export "copy" (global copy))
(export "local" (global local))
(export "readCopy" read-copy)
(export "readShared" read-shared)
(export "readLocal" read-local)
(export "save" save)
(export "reset" reset)
(export "run" main)`
  writeFileSync(entry, source)
  const command = build(selected, 'flags.wasm')
  assert.deepEqual(build(selected, 'flags-session.wasm', true), command)
  const library = build([...selected, '--module'], 'flags-library.wasm')
  for (const bytes of [command, library]) {
    const module = new WebAssembly.Module(bytes)
    for (const seed of [0, 1, -1, 42, -2147483648]) {
      const shared = new WebAssembly.Global({value: 'i32', mutable: true}, -17)
      const api = new WebAssembly.Instance(module, {host: {seed, shared}}).exports
      assert.equal(api.shared, shared)
      assert.equal(api.readShared(), 1)
      assert.equal(api.copy.value, seed)
      assert.equal(api.readCopy(), Number(seed !== 0))
      api.run()
      assert.equal(shared.value, Number(seed !== 0))
      assert.equal(api.readLocal(), 1)
      api.reset()
      assert.equal(api.local.value, 0)
      api.local.value = -5
      assert.equal(api.readLocal(), 1)
      shared.value = seed
      api.save()
      assert.equal(api.local.value, Number(seed !== 0))
      assert.equal(shared.value, seed)
    }
  }
  writeFileSync(entry, source + '\n(global (mut unused) Flag (global/get seed))')
  assert.deepEqual(build(selected, 'flags-unused.wasm'), command)
}

function checkGlobals() {
  const initializers = `(memory heap 1)
(table slots funcref 4)
(data heap (+ (* (global/get base) 4) (- 0 1)) [17])
(elements slots (global/get base) [hidden])
(global base i32/T (+ (- (* (global/get offset) 2) 2) 1))
(import/global offset "host" "offset" i32/T)
(export "heap" (memory heap))
(export "slots" (table slots))
(global copy i64/T (i64/- (i64/literal "3") (global/get seed)))
(global (mut work) i64/T (i64/+ (global/get copy) (i64/* (global/get seed) (global/get copy))))
(global exact i64/T (i64/* (i64/literal "9007199254740993") (i64/literal "-2")))
(global single f32/T (global/get small))
(global (mut single-copy) f32/T (global/get single))
(global double f64/T (global/get big))
(global (mut double-copy) f64/T (global/get double))
(global (mut callback) funcref (ref/func hidden))
(global empty funcref (ref/null-func))
(import/global seed "host" "seed" i64/T)
(import/global small "host" "small" f32/T)
(import/global big "host" "big" f64/T)
(export "work" (global work))
(export "exact" (global exact))
(export "single" (global single-copy))
(export "double" (global double-copy))
(export "callback" (global callback))
(export "empty" (global empty))
(fn/private hidden [] i32/T 42)
(fn main [] unit/T ())`
  for (const [i, args] of compilers.entries()) {
    writeFileSync(entry, initializers)
    const bytes = build(args, `initializers-${i}.wasm`)
    const module = new WebAssembly.Module(bytes)
    for (const seed of [0n, -2n, 9007199254740993n, 2n ** 63n - 1n, -(2n ** 63n)]) {
      const host = {seed, offset: 2, small: -0, big: 1 + 2 ** -52}
      const api = new WebAssembly.Instance(module, {host}).exports
      assert.equal(api.work.value, BigInt.asIntN(64, (3n - seed) * (seed + 1n)))
      assert.equal(api.exact.value, -18014398509481986n)
      assert.equal(api.single.value, -0)
      assert.equal(api.double.value, host.big)
      assert.equal(api.hidden, undefined)
      assert.equal(api.empty.value, null)
      assert.equal(api.callback.value(), 42)
      assert.equal(api.slots.get(3), api.callback.value)
      assert.equal(new Uint8Array(api.heap.buffer)[11], 17)
    }
    if (args === selected) {
      writeFileSync(entry, initializers.replaceAll('i64/*', 'i64/mul'))
      assert.deepEqual(build(args, 'named-multiply.wasm'), bytes)
      const annotated = initializers
        .replace('(memory heap 1)', '(type/alias/private Index i32/T)\n(memory heap 1)')
        .replace('(* (global/get base) 4)', '(as Index (* (global/get base) (as Index 4)))')
        .replace('(elements slots (global/get base)', '(elements slots (as Index (global/get base))')
      writeFileSync(entry, annotated)
      assert.deepEqual(build(args, 'annotated-offsets.wasm'), bytes)
    }
  }

  writeFileSync(entry, `(global title text/T "abc")
(import/global (mut count) "外" "count" i32/T)
(import/global unused "外" "unused" i64/T)
(global sum i32/T (+ (global/get initial) 2))
(import/global initial "外" "initial" i32/T)
(export "total" (global count))
(export "sum" (global sum))
(fn init [] unit/T (global/set count (+ (global/get count) (text/code-unit-length (global/get title)))))
(start init)
(fn main [] unit/T (global/set count (+ (global/get sum) (global/get count))))`)
  if (cross) linked(build([], 'linked-reference.wasm'))
  const client = build(selected, 'linked.wasm')
  linked(client)
  assert.deepEqual(build(selected, 'linked-session.wasm', true), client)

  writeFileSync(entry, `(module/exports explicit)
(export "cell" (global total))
(export "read" total)
(fn total [] i32/T (global/get total))
(global (mut total) i32/T -42)
(import/global single "host" "single" f32/T)
(import/global double "host" "double" f64/T)
(import/global (mut narrow) "host" "narrow" f32/T)
(import/global (mut wide) "host" "wide" f64/T)
(fn copy [] unit/T
  (do
    (global/set narrow (global/get single))
    (global/set wide (global/get double))))
(export "copy" copy)
(fn main [] unit/T ())`)
  for (const library of [true, false]) {
    const args = library ? [...selected, '--module'] : selected
    const module = new WebAssembly.Module(build(args, library ? 'cells-library.wasm' : 'cells-command.wasm'))
    const narrow = new WebAssembly.Global({value: 'f32', mutable: true})
    const wide = new WebAssembly.Global({value: 'f64', mutable: true})
    const double = 1 + 2 ** -40
    const api = new WebAssembly.Instance(module, {host: {single: -0, double, narrow, wide}}).exports
    assert.equal(api.read(), -42)
    api.cell.value = 42
    assert.equal(api.read(), 42)
    api.copy()
    assert.equal(narrow.value, -0)
    assert.equal(wide.value, double)
  }
}

function checkText() {
  writeFileSync(entry, `(global title text/T "A😀")
(global (mut current) text/T "x")
(fn length [] i32/T (text/code-unit-length (global/get current)))
(fn main [] unit/T (global/set current "x"))
(export "length" length)
(export "current" (global current))
(export "title" (global title))`)
  const providers = compilers.map((args, i) => new WebAssembly.Module(build(args, `provider-${i}.wasm`)))
  writeFileSync(entry, `(import/global title "env" "title" text/T)
(import/global (mut current) "env" "current" text/T)
(global (mut copy) text/T (global/get title))
(global (mut seen) i32/T 0)
(fn length [] i32/T (text/code-unit-length (global/get copy)))
(fn shared [] i32/T (text/code-unit-length (global/get current)))
(fn initial [] i32/T (global/get seen))
(fn init [] unit/T (global/set seen (length)))
(start init)
(fn main [] unit/T (global/set current (global/get copy)))
(export "initial" initial)
(export "length" length)
(export "shared" shared)
(export "title" (global title))
(export "current" (global current))`)
  for (const [i, args] of compilers.entries()) {
    const client = new WebAssembly.Module(build(args, `client-${i}.wasm`))
    for (const provider of providers) shareText(provider, client)
  }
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
    for (const args of compilers) {
      const result = spawnSync(dx, ['check', ...args, entry], {cwd, encoding: 'utf8'})
      assert.equal(result.status, problem ? 1 : 0, extra + '\n' + result.stderr)
      if (problem && args.length) assert.match(result.stderr, problem)
    }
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
    for (const args of compilers) {
      const result = spawnSync(dx, ['build', ...args, entry, '-o', 'invalid.wasm'], {cwd, encoding: 'utf8'})
      assert.equal(result.status, 1, result.stderr)
      if (args.length) assert.match(result.stderr, problem)
    }
  }
}

function checkStartup() {
  // A dependency can initialize private storage without adding its standalone exports to the entry interface.
  writeFileSync(join(cwd, 'counter.dx'), `(struct/private Cell [(value i32/T)])
(struct/opaque Counter [(cell Cell)])
(global (mut initial) i32/T 0)
(fn/private initialize [] unit/T (global/set initial (text/code-unit-length "🙂")))
(start initialize)
(fn/private hidden [] i32/T 99)
(export "名" hidden)
(fn make [] Counter (new Counter (new Cell (global/get initial))))
(fn value [(counter Counter)] i32/T (get (get counter cell) value))`, {flag: 'wx'})
  writeFileSync(entry, `(module/exports explicit)
(import counter :as c)
(fn/private answer [] i32/T (twice (c/value (c/make))))
(import/fn twice "host" "倍" [i32/T] i32/T)
(export "名" answer)
(fn main [] unit/T ())`)
  for (const library of [true, false]) {
    const args = library ? [...selected, '--module'] : selected
    const module = new WebAssembly.Module(build(args, library ? 'counter-library.wasm' : 'counter-command.wasm'))
    const api = new WebAssembly.Instance(module, {host: {倍: n => n * 2}}).exports
    assert.deepEqual(Object.keys(api).sort(), library ? ['名'] : ['_start', '名'])
    assert.equal(api.名(), 4)
  }
  const main = '(import/fn record "host" "record" [i32/T] unit/T) (fn main [] unit/T (record 42))'
  writeFileSync(join(cwd, 'boot.dx'), `(import/fn record "host" "record" [i32/T] unit/T)
(global title text/T "abc")
(global copy text/T (global/get title))
(global (mut current) text/T (global/get copy))
(fn/private init [] unit/T
  (let before (text/code-unit-length (global/get current))
    (do
      (global/set current "changed")
      (record (+ before
        (+ (text/code-unit-length (global/get current))
          (text/code-unit-length (global/get title))))))))
(start init)`, {flag: 'wx'})
  for (const [name, setup, expected] of [
    ['local', '(import boot)', 13],
    ['host', '(import/fn initialize "host" "initialize" [] unit/T) (start initialize)', 'init'],
  ]) {
    writeFileSync(entry, setup + '\n' + main)
    if (cross) startup(build([], name + '-reference.wasm'), expected)
    const bytes = build(selected, name + '.wasm')
    startup(bytes, expected)
    assert.deepEqual(build(selected, name + '-session.wasm', true), bytes)
  }
  writeFileSync(entry, main + ' (fn fail [] unit/T (trap)) (start fail)')
  const trap = new WebAssembly.Module(build(selected, 'trap.wasm'))
  assert.throws(() => new WebAssembly.Instance(trap, {host: {record() {}}}), WebAssembly.RuntimeError)
}

function checkMatchResults() {
  writeFileSync(entry, `(import std/pair)
(import/fn mark "host" "mark" [i32/T] i32/T)
(type/alias Reply (pair/T byte-array/T (pair/T i64/T i32/T)))
(fn buffer [] byte-array/T (byte-array/literal 0))
(fn choose [(data byte-array/T) (n i32/T)] Reply
  (let [x saved]
    (if/likely (> (mark n) 0)
      (pair/make (mark 2) data)
      (if/unlikely (= n 0)
        (return (pair/make data (pair/make (i64/literal "7") (mark 8))))
        (new pair/T (mark 3) data)))
    (pair/make saved (pair/make (i64/from-i32 x) (mark 4)))))
(fn dense [(n i32/T)] (pair/T i32/T i32/T)
  (match (mark n)
    ((:or 0 -2) (pair/make 10 11))
    (1 (pair/make 12 13))
    (_ (pair/make 14 15))))
(fn main [] unit/T ())
(export "buffer" buffer)
(export/values "choose" choose)
(export/values "dense" dense)`)
  const bytes = build(selected, 'match-results.wasm')
  const wat = execFileSync('wasm-tools', ['print'], {input: bytes, encoding: 'utf8'})
  assert.doesNotMatch(wat, /\(struct\b|struct\.(new|get)/)
  assert.match(wat, /br_table/)
  assert.deepEqual([...wat.matchAll(/@metadata\.code\.branch_hint "(.*?)"\)\s+if\b/g)].map(m => m[1]), ['\\01', '\\00'])
  const events = []
  const host = {mark(n) { events.push(n); return n }}
  const api = new WebAssembly.Instance(new WebAssembly.Module(bytes), {host}).exports
  const data = api.buffer()
  for (const [n, expected, trace] of [[1, [2n, 4], [1, 2, 4]], [-1, [3n, 4], [-1, 3, 4]], [0, [7n, 8], [0, 8]]]) {
    const [saved, ...values] = api.choose(data, n)
    assert.equal(saved, data)
    assert.deepEqual(values, expected)
    assert.deepEqual(events.splice(0), trace)
  }
  assert.deepEqual(api.dense(0), [10, 11])
  assert.deepEqual(api.dense(1), [12, 13])
  assert.deepEqual(api.dense(-1), [14, 15])
  assert.deepEqual(api.dense(-2), [10, 11])
  assert.deepEqual(api.dense(2), [14, 15])
  assert.deepEqual(events.splice(0), [0, 1, -1, -2, 2])

  writeFileSync(entry, `(import std/pair)
(import/fn mark "host" "mark" [i32/T] i32/T)
(type/alias Reply (pair/T i32/T i32/T))
(fn make [] Reply (pair/make 20 22))
(fn keep [(n i32/T) (pair Reply)] (pair/T Reply i32/T)
  (match (if (> n 0) (pair/make 1 pair) (pair/make 0 pair))
    ([x rest] :when (> (mark x) 0) (pair/make rest 5))
    ([_ rest] (pair/make rest 6))))
(fn main [] unit/T ())
(export "make" make)
(export/values "keep" keep)`)
  const guarded = new WebAssembly.Instance(new WebAssembly.Module(build(selected, 'guarded.wasm')), {host}).exports
  const pair = guarded.make()
  for (const n of [1, 0]) {
    const [saved, value] = guarded.keep(n, pair)
    assert.equal(saved, pair)
    assert.equal(value, n ? 5 : 6)
    assert.deepEqual(events.splice(0), [n])
  }
}

function checkBlockTails() {
  writeFileSync(entry, `(import std/pair)
(type/alias Reply (pair/T i32/T i64/T))
(fn scalar [(n i32/T)] i32/T
  (block :done i32/T
    (if (= n 0) 42 (+ 1 (leave :done (scalar (- n 1)))))))
(fn direct [(n i32/T)] Reply
  (block :done Reply
    (if (= n 0) (leave :done (pair/make 7 (i64/from-i32 42))) (direct (- n 1)))))
(table slots funcref 1 :init (ref/values indirect))
(fn indirect [(n i32/T)] Reply
  (block :done Reply
    (if (= n 0) (pair/make 7 (i64/from-i32 42))
      (leave :done (table/call-values slots 0 [i32/T] Reply (- n 1))))))
(export "scalar" scalar)
(export/values "direct" direct)
(export/values "indirect" indirect)
(fn reference [(n i32/T)] Reply
  (block :done Reply
    (if (= n 0) (pair/make 7 (i64/from-i32 42))
      (leave :done (apply (ref/values reference) (- n 1))))))
(tag stop [i32/T])
(fn fail [] i32/T (throw stop 41))
(fn protected [] i32/T
  (block :done i32/T
    (try (leave :done (fail))
      (catch stop [n] (+ n 1)))))
(fn resume [] i32/T
  (+ 1 (block :done i32/T (leave :done (scalar 0)))))
(fn main [] unit/T ())
(export/values "reference" reference)
(export "protected" protected)
(export "resume" resume)`)
  const bytes = build(selected, 'block-tails.wasm')
  execFileSync('wasm-tools', ['validate'], {input: bytes})
  const wat = execFileSync('wasm-tools', ['print'], {input: bytes, encoding: 'utf8'})
  assert.match(wat, /return_call /)
  assert.match(wat, /return_call_indirect/)
  assert.match(wat, /return_call_ref/)
  const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  assert.equal(api.scalar(100000), 42)
  for (const run of [api.direct, api.indirect, api.reference]) {
    assert.deepEqual(run(100000), [7, 42n])
  }
  assert.equal(api.protected(), 42)
  assert.equal(api.resume(), 43)

  writeFileSync(entry, '(fn bad [] i32/T (block :out i32/T (leave :out false)))')
  const bad = spawnSync(dx, ['check', ...selected, entry], {cwd, encoding: 'utf8'})
  assert.equal(bad.status, 1)
  assert.match(bad.stderr, /:1:48: leave :out expects i32\/T, got bool\/T/)
}

function checkFreshResults() {
  checkBlockTails()
  writeFileSync(entry, `(import std/pair)
(import/fn mark "host" "mark" [i32/T] i32/T)
(type/alias Reply (pair/T i32/T (pair/T i64/T i32/T)))
(fn supply [(n i32/T)] Reply
  (let first (mark 1)
    (if/likely (> n 0)
      (pair/make (mark 2)
        (let middle (mark 3)
          (new pair/T (i64/from-i32 middle) (mark 4))))
      (new pair/T first
        (pair/make (i64/from-i32 (i32// (mark 5) n)) (mark 6))))))
(fn early [(stop bool/T)] (pair/T i32/T i32/T)
  (pair/make (mark 7)
    (if stop (return (new pair/T 8 9)) (mark 10))))
(fn factory [] (FnRef i32/T [i32/T i64/T i32/T]) (ref/values supply))
(table slots funcref 1 :init (ref/values supply))
(fn dispatch [(n i32/T)] Reply
  (table/call-values slots 0 [i32/T] Reply n))
(fn forward [(n i32/T)] Reply (apply (factory) n))
(fn main [] unit/T ())
(export/values "dispatch" dispatch)
(export/values "forward" forward)
(export/values "supply" supply)
(export/values "early" early)
(export "factory" factory)`)
  const bytes = build(selected, 'fresh.wasm')
  const wat = execFileSync('wasm-tools', ['print'], {input: bytes, encoding: 'utf8'})
  assert.doesNotMatch(wat, /struct\.(new|get)/)
  const events = []
  const host = {mark(n) { events.push(n); return n }}
  const api = new WebAssembly.Instance(new WebAssembly.Module(bytes), {host}).exports
  assert.equal(api.factory(), api.supply)
  assert.match(wat, /return_call_indirect/)
  assert.match(wat, /return_call_ref/)
  for (const run of [api.supply, api.dispatch, api.forward]) {
    assert.deepEqual(run(1), [2, 3n, 4])
    assert.deepEqual(events.splice(0), [1, 2, 3, 4])
  }
  assert.deepEqual(api.supply(-1), [1, -5n, 6])
  assert.deepEqual(events.splice(0), [1, 5, 6])
  assert.throws(() => api.supply(0), WebAssembly.RuntimeError)
  assert.deepEqual(events.splice(0), [1, 5])
  assert.deepEqual(api.early(1), [8, 9])
  assert.deepEqual(events.splice(0), [7])
  assert.deepEqual(api.early(0), [7, 10])
  assert.deepEqual(events.splice(0), [7, 10])

  writeFileSync(entry, `(import std/pair)
(type/alias Reply (pair/T i32/T i32/T))
(fn make [] Reply (pair/make 19 23))
(fn keep [(reply Reply)] Reply reply)
(fn main [] unit/T ())
(export "make" make)
(export "keep" keep)
(export/values "parts" keep)`)
  const saved = build(selected, 'saved.wasm')
  const ordinary = new WebAssembly.Instance(new WebAssembly.Module(saved)).exports
  const pair = ordinary.make()
  assert.equal(ordinary.keep(pair), pair)
  assert.deepEqual(ordinary.parts(pair), [19, 23])
}

function checkNativeBindings() {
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
    const bytes = build(selected, name + '.wasm')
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
    const bytes = build(selected, (indirect ? 'table-' : 'import-') + name + '.wasm')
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

async function checkProcedureEntries(build) {
  const procedures = await build(`
(import/fn log "host" "log" [i32/T] unit/T)
(table entries funcref 3)
(passive-elements erased [log])
(passive-elements native (FnRef i32/T []) [log])
(passive-elements boxed (FnRef i32/T unit/T) [log])
(fn install [] unit/T
  (do (table/init entries erased 0 0 1)
    (table/init entries native 1 0 1)
    (table/init entries boxed 2 0 1)))
(export "entries" (table entries))
(export "install" install)
(fn main [] unit/T ())`)
  const events = []
  const {install, entries} = new WebAssembly.Instance(new WebAssembly.Module(procedures), {
    host: {log: n => events.push(n)},
  }).exports
  install()
  assert.equal(entries.get(0)(1), undefined)
  assert.equal(entries.get(1)(2), undefined)
  assert.equal(entries.get(2)(3), 0)
  assert.deepEqual(events, [1, 2, 3])
}

function checkIndirectResults(compile, standalone) {
  const callbacks = compile(`(import std/pair)
(import/fn choose "host" "choose" [i32/T funcref] funcref)
(import/values lookup "host" "lookup" [] (pair/T i32/T funcref))
(table registry funcref 1)
(elements registry 0 [lookup])
(fn first [] funcref (ref/func add))
(fn second [] funcref (ref/func add))
(fn/private add [(n i32/T)] i32/T (+ n 1))
(fn run [] funcref (choose 7 (ref/null-func)))
(fn/private fetch [] (pair/T i32/T funcref)
  (table/call-values registry 0 [] (pair/T i32/T funcref)))
(export/values "fetch" fetch)
(fn score [] i32/T
  (let [n cb] (table/call-values registry 0 [] (pair/T i32/T funcref))
    (if (ref/is-null cb) 0 n)))`, new Map(), ['first', 'second', 'run', 'score'])
  let current = null
  const host = {
    choose(key, fallback) {
      assert.equal(key, 7)
      assert.equal(fallback, null)
      return current
    },
    lookup: () => [42, current],
  }
  const api = new WebAssembly.Instance(new WebAssembly.Module(callbacks), {host}).exports
  assert.equal(api.run(), null)
  assert.deepEqual(api.fetch(), [42, null])
  assert.equal(api.score(), 0)
  current = api.first()
  assert.equal(api.second(), current)
  assert.equal(api.run(), current)
  assert.deepEqual(api.fetch(), [42, current])
  assert.equal(api.score(), 42)
  assert.equal(current(41), 42)

  const flags = compile(`(type/alias Flag bool/T)
(table erased funcref 2)
(table typed (Nullable (FnRef Flag Flag)) 1)
(elements erased 0 [negate (ref/values observe)])
(elements typed 0 [negate])
(global (mut seen) i32/T 0)
(fn/private observe [(v i32/T)] unit/T (global/set seen v))
(fn/private negate [(v Flag)] Flag (! v))
(fn direct [(v Flag)] Flag (table/call erased 0 [Flag] bool/T v))
(fn exact [(v Flag)] Flag (table/call typed 0 [bool/T] Flag v))
(fn nested [(v Flag)] Flag (! (table/call erased 0 [Flag] Flag v)))
(fn send [(n i32/T)] unit/T (table/call erased 1 [i32/T] unit/T n))
(fn value [] i32/T (global/get seen))
(export/values "notify" send)`, new Map(), ['send', 'direct', 'exact', 'nested', 'value'])
  const calls = new WebAssembly.Instance(new WebAssembly.Module(flags)).exports
  for (const n of [0, 1, -2, 42]) {
    assert.equal(calls.direct(n), Number(!n))
    assert.equal(calls.exact(n), Number(!n))
    assert.equal(calls.nested(n), Number(Boolean(n)))
  }
  assert.equal(calls.send(7), 0)
  assert.equal(calls.value(), 7)
  assert.equal(calls.notify(42), undefined)
  assert.equal(calls.value(), 42)

  if (!standalone) return
  // Group by the emitted signature so type numbering and function order can change.
  function dispatches(bytes) {
    const wat = execFileSync('wasm-tools', ['print', '-'], {input: bytes, encoding: 'utf8'})
    const calls = [...wat.matchAll(/\b(return_call_indirect|call_indirect)(?: \d+)? \(type (\d+)\)/g)]
    return [...Map.groupBy(calls, match => match[2]).values()]
      .map(group => group.map(match => match[1]).sort())
      .sort((a, b) => a.length - b.length)
  }
  const both = ['call_indirect', 'return_call_indirect']
  assert.deepEqual(dispatches(callbacks), [both])
  assert.deepEqual(dispatches(flags), [both, [...both, 'return_call_indirect']])
}

function checkIndirect(compile) {
  const bytes = compile(`
(import std/pair)
(import/table slots "host" "slots" funcref 2)
(fn step [(x i32/T)] i32/T (+ x 1))
(fn split [(x i32/T)] (pair/T i32/T i32/T) (pair/make x 17))
(export/values "parts" split)
(fn flags [(x i32/T)] (pair/T bool/T i32/T) (pair/make (!= x 0) 17))
(export/values "flags" flags)
(fn call [(x i32/T)] i32/T (table/call slots 0 [i32/T] i32/T x))
(fn predicate [(x i32/T)] bool/T
  (let value (table/call slots 0 [i32/T] bool/T x) value))
(fn flag [(x i32/T)] bool/T
  (let [active value] (table/call-values slots 1 [i32/T] (pair/T bool/T i32/T) x)
    (and (= value 17) active)))`, new Map(), ['step', 'call', 'flag', 'predicate'])
  const slots = new WebAssembly.Table({element: 'anyfunc', initial: 2})
  const api = new WebAssembly.Instance(new WebAssembly.Module(bytes), {host: {slots}}).exports
  assert.throws(() => api.call(41), WebAssembly.RuntimeError)
  slots.set(0, api.step)
  assert.equal(api.call(41), 42)
  slots.set(0, api.parts)
  assert.throws(() => api.call(41), WebAssembly.RuntimeError)
  slots.set(1, api.parts)
  assert.throws(() => api.flag(0), WebAssembly.RuntimeError)
  slots.set(1, api.flags)
  assert.equal(api.flag(0), 0)
  assert.equal(api.flag(-2), 1)

  // A raw Wasm entry can return a noncanonical boolean despite the signature marker.
  const raw = execFileSync('wasm-tools', ['parse'], {input: `(module
    (rec (type (func (param i32) (result i32))) (type (func (param i32 i64))))
    (func (export "predicate") (type 0) local.get 0))`})
  slots.set(0, new WebAssembly.Instance(new WebAssembly.Module(raw)).exports.predicate)
  assert.equal(api.predicate(0), 0)
  assert.equal(api.predicate(-2), 1)
}

async function residentBuilds(check) {
  const compiler = standaloneSession(selected[1], entry)
  let first = true
  try {
    await check(async program => {
      writeFileSync(entry, program)
      const reply = await compiler.build()
      assert.equal(reply.ok, true, reply.diagnostic)
      const bytes = Buffer.from(reply.wasm, 'base64')
      if (first) {
        assert.deepEqual(bytes, build(selected, 'cold.wasm'))
        first = false
      }
      return bytes
    })
  } finally {
    compiler.close()
  }
}

async function checkConditionalDepth(build) {
  const depth = 2048
  for (const left of [false, true]) {
    const arm = (left ? '(if flag ' : '(if flag 0 ').repeat(depth) +
      '(observe 1)' + (left ? ' 0)' : ')').repeat(depth)
    const bytes = await build(`(import/fn observe "host" "observe" [i32/T] i32/T)
(fn run [(flag bool/T)] i32/T (do ${arm} 42))
(export "run" run)
(fn main [] unit/T ())`)
    const events = []
    const {run} = new WebAssembly.Instance(new WebAssembly.Module(bytes), {
      host: {observe(n) { events.push(n); return n }}
    }).exports
    assert.equal(run(!left), 42)
    assert.deepEqual(events, [])
    assert.equal(run(left), 42)
    assert.deepEqual(events, [1])
  }

  // A nested test produces a boolean even when the outer result is discarded.
  const test = '(if '.repeat(depth) + 'flag' + ' true false)'.repeat(depth)
  const bytes = await build(`(import/fn observe "host" "observe" [i32/T] i32/T)
(fn run [(flag bool/T)] i32/T
  (do
    (if/likely ${test} (observe 1) (observe 2))
    (select (observe 3) (observe 4) flag)))
(export "run" run)
(fn main [] unit/T ())`)
  const events = []
  const module = new WebAssembly.Module(bytes)
  assert.equal(WebAssembly.Module.customSections(module, 'metadata.code.branch_hint').length, 1)
  const {run} = new WebAssembly.Instance(module, {
    host: {observe(n) { events.push(n); return n }}
  }).exports
  assert.equal(run(1), 3)
  assert.equal(run(0), 4)
  assert.deepEqual(events, [1, 3, 4, 2, 3, 4])

  const folded = await build(`(import/fn missing "absent" "missing" [] bool/T)
(fn choose [] i32/T (if (if (< 3 2) (missing) true) (return 42) 0))
(export "choose" choose)
(fn main [] unit/T ())`)
  assert.equal((await WebAssembly.instantiate(folded)).instance.exports.choose(), 42)
}

const checks = new Map([
  ['memory', checkMemory],
  ['atomic-memory', checkAtomics],
  ['scalar-memory', () => checkScalarMemory(memoryBinaries)],
  ['data', checkData],
  ['data-runs', () => checkDataRuns(input => {
    writeFileSync(entry, input + '\n(fn main [] unit/T ())')
    return build(selected, 'runs-' + ++memoryIndex + '.wasm')
  })],
  ['integer-data', () => checkIntegerData(memoryBinaries)],
  ['array-data', () => checkSegments(checkArrayData)],
  ['indirect', async () => {
    checkSegments(checkIndirect)
    checkSegments(checkIndirectResults)
    await residentBuilds(checkProcedureEntries)
  }],
  ['match-results', checkMatchResults],
  ['fresh-results', checkFreshResults],
  ['native-bindings', checkNativeBindings],
  ['table-bindings', () => checkHostBindings(true)],
  ['import-bindings', () => checkHostBindings(false)],
  ['extern', () => checkSegments(checkExternReferences)],
  ['active-elements', checkActiveElements],
  ['table-limits', checkTableLimits],
  ['passive-elements', () => checkSegments(checkPassiveElements)],
  ['bindings', checkBindings],
  ['known-branches', () => residentBuilds(build => checkKnownBranches(build, {standalone: true}))],
  ['command-results', () => residentBuilds(checkCommandResults)],
  ['aggregates', () => residentBuilds(build => checkAggregates(build, {standalone: true}))],
  ['closures', () => residentBuilds(checkClosures)],
  ['literal', () => residentBuilds(checkLiterals)],
  ['literal-arrays', () => residentBuilds(checkLiteralArrays)],
  ['derivations', () => residentBuilds(checkDerivations)],
  ['binding-depth', () => checkBindingDepth(source => {
    writeFileSync(entry, source)
    return build(selected, 'binding-depth.wasm')
  })],
  ['trait-reachability', () => residentBuilds(checkTraitReachability)],
  ['discarded-calls', () => residentBuilds(checkDiscardedCalls)],
  ['discard', () => residentBuilds(checkDiscard)],
  ['conditional-depth', () => residentBuilds(checkConditionalDepth)],
  ['order', () => {
    for (const args of compilers) {
      checkImportOrder(source => {
        writeFileSync(entry, source)
        return build(args, args.length ? 'order.wasm' : 'reference-order.wasm')
      }, true)
    }
  }],
  ['exports', checkExports],
  ['globals', checkGlobals],
  ['boolean-globals', checkBooleanGlobals],
  ['text', checkText],
  ['declarations', checkDeclarations],
  ['errors', checkErrors],
  ['startup', checkStartup],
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
  for (const name of groups.length ? new Set(groups) : checks.keys()) {
    const check = checks.get(name)
    if (!check) throw new Error(`Unknown group ${name}. Choose from ${[...checks.keys()].join(', ')}`)
    await check()
  }
} finally {
  rmSync(cwd, {recursive: true, force: true})
}

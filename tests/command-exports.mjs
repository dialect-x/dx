import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const [, , flag, seed] = process.argv
if (flag !== '--compiler' || !seed) throw new Error('Expected --compiler FILE.wasm')
delete process.env.DX_COMPILER
const dx = fileURLToPath(new URL('../dx', import.meta.url))
const selected = ['--compiler', resolve(seed)]
const cwd = mkdtempSync(join(tmpdir(), 'dx exports '))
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

try {
  writeFileSync(join(cwd, 'helper.dx'), '(fn value [] i32/T 42)', {flag: 'wx'})
  writeFileSync(entry, source, {flag: 'wx'})
  const expected = exercise(build([], 'reference.wasm'))
  assert.deepEqual(exercise(build([], 'reference-session.wasm', true)), expected)
  const actual = build(selected, 'command.wasm')
  assert.deepEqual(exercise(actual), expected)
  assert.deepEqual(build(selected, 'session.wasm', true), actual)

  for (const [extra, problem] of [
    ['(fn bad [] (FnRef bool/T i32/T [bool/T i64/T bool/T i32/T]) (ref/func read))', /non-null-funcref/],
    ['(fn bad [] Reply (apply (ref/func read) true 0))', /non-null-funcref/],
    ['(import/values bad "host" "bad" [] i32/T)', /import\/values requires/],
    ['(import/values bad "host" "bad" [] unit/T)', /import\/values requires/],
    ['(import/values bad "host" "bad" [] (pair/T unit/T i32/T))', /invalid native result slot/],
    ['(export "" twice)', /empty export name/],
    ['(export "_start" twice)', /duplicate export _start/],
    ['(export/values "bad" twice)', /export\/values requires unit/],
    ['(export/values "alias" main)', /duplicate export alias/],
    ['(export "alias" main)', /duplicate export alias/],
    ['(export "buffer" main)', /duplicate export buffer/],
    ['(export "new" missing)', /unknown function missing/],
    ['(export "new" (fn twice))', /invalid export/],
  ]) {
    writeFileSync(entry, source + '\n' + extra)
    for (const args of [[], selected]) {
      const result = spawnSync(dx, ['build', ...args, entry, '-o', 'invalid.wasm'], {cwd, encoding: 'utf8'})
      assert.equal(result.status, 1, result.stderr)
      if (args.length) assert.match(result.stderr, problem)
    }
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
    startup(build([], name + '-reference.wasm'), expected)
    const bytes = build(selected, name + '.wasm')
    startup(bytes, expected)
    assert.deepEqual(build(selected, name + '-session.wasm', true), bytes)
  }
  writeFileSync(entry, main + ' (fn fail [] unit/T (trap)) (start fail)')
  const trap = new WebAssembly.Module(build(selected, 'trap.wasm'))
  assert.throws(() => new WebAssembly.Instance(trap, {host: {record() {}}}), WebAssembly.RuntimeError)
} finally {
  rmSync(cwd, {recursive: true, force: true})
}

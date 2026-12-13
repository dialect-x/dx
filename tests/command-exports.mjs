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
  const imports = WebAssembly.Module.imports(module).map(i => [i.module, i.name, i.kind]).sort()
  assert.deepEqual(imports, [['host', 'flag', 'function'], ['host', 'mark', 'function']])
  return WebAssembly.Module.exports(module).map(e => [e.name, e.kind]).sort()
}

function build(args, output, resident = false) {
  const path = join(cwd, output)
  const reply = execFileSync(dx, ['build', ...args, ...(resident ? ['--stdio'] : []), entry, '-o', path],
    {cwd, input: resident ? 'build\n' : '', encoding: 'utf8'})
  if (resident) assert.deepEqual(JSON.parse(reply), {ok: true})
  return readFileSync(path)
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
} finally {
  rmSync(cwd, {recursive: true, force: true})
}

import assert from 'node:assert/strict'
import {readFileSync, writeFileSync} from 'node:fs'
import {moduleSnapshot} from '../tools/check-source.mjs'
import {createCompiler} from '../tools/in-memory.mjs'

const module = new WebAssembly.Module(readFileSync(process.argv[2]))
assert.deepEqual(WebAssembly.Module.imports(module), [])
const compiler = createCompiler(module)
const entry = 'app.dx'
const files = {
  [entry]: '(import helper) (fn answer [] i32/T (helper/value)) (fn twice [] i32/T (* 2 (answer)))',
  'helper.dx': '(fn value [] i32/T 21)',
}
const original = compiler.snapshot(files)
function instantiate(result) {
  assert.ifError(result.error)
  assert.ok(result.bytes instanceof Uint8Array)
  return new WebAssembly.Instance(new WebAssembly.Module(result.bytes)).exports
}
const pair = instantiate(original.compile(entry, ['twice', 'answer']))
assert.deepEqual(Object.keys(pair), ['twice', 'answer'])
assert.equal(pair.twice(), 42)
assert.equal(pair.answer(), 21)

const compile = () => compiler.compile(files, entry, 'answer')
files['helper.dx'] = '(fn value [] i32/T false)'
assert.match(compile().error, /helper\.dx:.*expects i32\/T, got bool\/T/)
delete files['helper.dx']
assert.match(compile().error, /helper\.dx: not found/)
files['helper.dx'] = '(fn value [] i32/T 43)'
assert.equal(instantiate(compile()).answer(), 43)
assert.equal(instantiate(original.compile(entry, 'answer')).answer(), 21)
assert.match(original.compile(entry, []).error, /expected at least one name/)
assert.match(original.compile(entry, ['answer', 'answer']).error, /duplicate export answer/)

// With no name selection, the module's own exports determine its host interface.
const plain = {
  [entry]: `(module/exports explicit)
(import helper)
(import/fn input "env" "input" [] i32/T)
(fn/private add [] i32/T (+ (helper/value) (input)))
(fn unused [] i32/T 0)
(export "renamed" add)
(export "read" helper/value)`,
  'helper.dx': '(fn value [] i32/T 21)',
}
const expected = compiler.compile(plain, entry)
assert.ifError(expected.error)
const plainModule = new WebAssembly.Module(expected.bytes)
assert.deepEqual(WebAssembly.Module.exports(plainModule).map(e => e.name), ['renamed', 'read'])
const app = new WebAssembly.Instance(plainModule, {env: {input: () => 22}})
assert.equal(app.exports.renamed(), 43)
assert.equal(app.exports.read(), 21)
assert.match(compiler.compile({...plain, [entry]: plain[entry] + '\n(export "read" unused)'}, entry).error,
  /duplicate export read/)
assert.deepEqual(compiler.snapshot(plain).compile(entry).bytes, expected.bytes)
assert.equal(instantiate(compiler.compile(files, entry)).twice(), 86)

const withLibrary = createCompiler(module, {'std/sample.dx': '(fn value [] i32/T 7)'})
const caller = {[entry]: '(import std/sample) (fn run [] i32/T (sample/value))'}
assert.equal(instantiate(withLibrary.compile(caller, entry, 'run')).run(), 7)
assert.match(compiler.compile(caller, entry, 'run').error, /std\/sample/)
assert.equal(compiler.unpack(compiler.pack('a🙂λ')), 'a🙂λ')

// A command starts from main and explicit exports, while a plain module retains all public functions.
const script = {
  [entry]: `(import/fn unused "host" "side-effect" [] unit/T)
(fn unreachable [] unit/T (unused))
(fn answer [] i32/T 42)
(export "value" answer)
(fn main [] unit/T ())`,
}
const saved = compiler.snapshot(script)
const portable = saved.buildCommand(entry)
assert.ifError(portable.error)
const command = new WebAssembly.Module(portable.bytes)
assert.deepEqual(WebAssembly.Module.imports(command), [])
const api = new WebAssembly.Instance(command).exports
assert.deepEqual(Object.keys(api).sort(), ['_start', 'value'])
assert.equal(api._start(), undefined)
assert.equal(api.value(), 42)
assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(saved.compile(entry).bytes)),
  [{module: 'host', name: 'side-effect', kind: 'function'}])
for (const [source, diagnostic] of [
  ['(fn other [] unit/T ())', /unknown function main/],
  ['(fn/private main [] unit/T ())', /private function main/],
  ['(fn main [] i32/T 0)', /a command requires/],
  ['(fn main [(x i32/T)] unit/T ())', /a command requires/],
  ['(fn main [] unit/T ()) (export "_start" main)', /duplicate export _start/],
]) {
  script[entry] = source
  assert.match(compiler.buildCommand(script, entry).error, diagnostic)
}
assert.deepEqual(saved.buildCommand(entry), portable)
script[entry] = '(fn main [] unit/T ())'
assert.equal(instantiate(compiler.buildCommand(script, entry))._start(), undefined)

if (process.argv[3]) {
  const standard = moduleSnapshot('std')
  const hello = 'examples/hello.dx'
  const result = createCompiler(module, standard).buildCommand({[hello]: readFileSync(hello, 'utf8')}, hello)
  assert.ifError(result.error)
  writeFileSync(process.argv[3], result.bytes, {flag: 'wx'})
}
console.log('In-memory dX compiler passed snapshot, recovery, library and command checks')

import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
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
const pair = instantiate(original(entry, ['twice', 'answer']))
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
assert.equal(instantiate(original(entry, 'answer')).answer(), 21)
assert.match(original(entry, []).error, /expected at least one name/)
assert.match(original(entry, ['answer', 'answer']).error, /duplicate export answer/)

const withLibrary = createCompiler(module, {'std/sample.dx': '(fn value [] i32/T 7)'})
const caller = {[entry]: '(import std/sample) (fn run [] i32/T (sample/value))'}
assert.equal(instantiate(withLibrary.compile(caller, entry, 'run')).run(), 7)
assert.match(compiler.compile(caller, entry, 'run').error, /std\/sample/)
assert.equal(compiler.unpack(compiler.pack('a🙂λ')), 'a🙂λ')
console.log('In-memory dX compiler passed snapshot, recovery and library checks')

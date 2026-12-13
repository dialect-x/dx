import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readdirSync} from 'node:fs'
import {createCompilerSession} from '../tools/compiler-session.mjs'
import {readFile} from '../tools/check-source.mjs'

function instantiate(bytes) {
  const module = new WebAssembly.Module(bytes)
  assert.deepEqual(WebAssembly.Module.imports(module), [])
  return new WebAssembly.Instance(module).exports
}

function assemble(wat) {
  return instantiate(execFileSync('wasm-tools', ['parse', '-'], {input: wat}))
}

// Supply the same source snapshot to each generation without filesystem access in the guest.
const host = assemble(createCompilerSession(readFile).compile(`
(import std/map)
(import std/result)
(fn files [] (map/T text/T text/T) (map/create))
(fn put [(files (map/T text/T text/T)) (path text/T) (source text/T)] unit/T (map/put files path source))
(fn loader [(files (map/T text/T text/T))] (-> text/T (result/T text/T text/T))
  (lambda [path]
    (match (map/get files path)
      ((Some source) (variant _ Ok source))
      ((None) (variant _ Err "not found")))))
(fn message [(r (result/T byte-array/T text/T))] text/T
  (match r ((Ok _) "") ((Err e) e)))
(fn bytes [(r (result/T byte-array/T text/T))] byte-array/T
  (match r ((Ok data) data) (_ (trap))))`, '{}'))
const arrays = assemble(`(module
  (type $t (array (mut i16)))
  (type $b (array (mut i8)))
  (func (export "make") (param i32) (result (ref $t)) (array.new_default $t (local.get 0)))
  (func (export "put") (param (ref $t) i32 i32) (array.set $t (local.get 0) (local.get 1) (local.get 2)))
  (func (export "get") (param (ref $t) i32) (result i32) (array.get_u $t (local.get 0) (local.get 1)))
  (func (export "length") (param (ref $t)) (result i32) (array.len (local.get 0)))
  (func (export "byte") (param (ref $b) i32) (result i32) (array.get_u $b (local.get 0) (local.get 1)))
  (func (export "size") (param (ref $b)) (result i32) (array.len (local.get 0))))`)

function pack(s) {
  const text = arrays.make(s.length)
  for (let i = 0; i < s.length; i++) arrays.put(text, i, s.charCodeAt(i))
  return text
}

function message(result) {
  const text = host.message(result)
  return Array.from({length: arrays.length(text)}, (_, i) => String.fromCharCode(arrays.get(text, i))).join('')
}

const files = host.files()
for (const dir of ['compiler', 'std']) {
  for (const file of readdirSync(dir).filter(name => name.endsWith('.dx') && !name.endsWith('_test.dx'))) {
    const path = dir + '/' + file
    host.put(files, pack(path), pack(readFile(path)))
  }
}
const loader = host.loader(files)
const entry = 'compiler/lookup.dx'
function compile(compiler, path, name) {
  const result = compiler.compile(pack(path), loader, pack(name), 1)
  assert.equal(message(result), '')
  const data = host.bytes(result)
  const bytes = Buffer.alloc(arrays.size(data))
  for (let i = 0; i < bytes.length; i++) bytes[i] = arrays.byte(data, i)
  return bytes
}

const first = execFileSync('./dx', ['run', '--read-dir', '.', entry, '--std', '--entry', entry, 'emit', 'compile'])
const second = compile(instantiate(first), entry, 'compile')
assert.equal(second.length, first.length)
assert.equal(second.compare(first), 0, 'rebuilding the compiler changed the module bytes')
const third = compile(instantiate(second), entry, 'compile')
assert.equal(third.compare(second), 0, 'the second self-build changed the module bytes')
const rebuilt = instantiate(third)
host.put(files, pack('example.dx'), pack(`(import std/array)
(fn answer [(x i32/T)] i32/T
  (array/fold (array/literal i32/T 1 2 3) 0 (lambda [sum n] (+ sum (* x n)))))`))
const example = instantiate(compile(rebuilt, 'example.dx', 'answer'))
assert.equal(example.answer(7), 42)
host.put(files, pack('bad.dx'), pack('(fn f [] i32/T false)'))
assert.match(message(rebuilt.compile(pack('bad.dx'), loader, pack('f'), 1)), /function result expects i32\/T, got bool\/T/)
console.log(`dX rebuilt its compile entry twice byte for byte (${second.length} bytes) and ran the example`)

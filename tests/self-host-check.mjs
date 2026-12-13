import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {rebuild} from './rebuild.mjs'

const {sources, standardLibrary, diagnostics, conversion, cases} = JSON.parse(readFileSync('input.json', 'utf8'))
const rebuilt = rebuild({
  seed: readFileSync('seed.wasm'),
  sources,
  standardLibrary,
})
const path = 'example.dx'
const source = `(import std/array)
(fn answer [(x i32/T)] i32/T
  (array/fold (array/literal i32/T 1 2 3) 0 (lambda [sum n] (+ sum (* x n)))))`

function example(files, standard = false) {
  const {bytes, error} = rebuilt.compile(files, path, 'answer', standard)
  assert.ifError(error)
  return new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.answer
}

assert.equal(example({[path]: source}, true)(7), 42)
const caller = '(import helper) (fn answer [] i32/T (helper/value))'
const files = {[path]: caller, 'helper.dx': '(fn value [] i32/T 10)'}
assert.equal(example(files)(), 10)
files['helper.dx'] = '(fn value [] i32/T 11)'
assert.equal(example(files)(), 11)
delete files['helper.dx']
assert.match(rebuilt.compile(files, path, 'answer').error, /helper\.dx: not found/)
assert.match(rebuilt.compile({[path]: '(fn other [] i32/T 1)'}, path, 'answer').error, /unknown function answer/)

for (const [invalid, expected] of diagnostics) {
  const {error} = rebuilt.compile({[path]: invalid}, path, 'answer')
  assert.equal(error, expected.replace(/^<input>:/, path + ':'))
}
assert.equal(example({[path]: source}, true)(7), 42)

// Read a fallible result without prescribing its WasmGC representation in JavaScript.
const probe = `
(import json-sexp)
(import std/result)
(fn status [(r (result/T text/T text/T))] i32/T
  (match r ((Ok _) 0) ((Err _) 1)))
(fn output [(r (result/T text/T text/T))] text/T
  (match r ((Ok value) value) ((Err message) message)))`
const project = {'tools/json-sexp.dx': conversion, 'tools/probe.dx': probe}
const names = ['json-sexp/convert', 'status', 'output']
const {bytes, error} = rebuilt.compile(project, 'tools/probe.dx', names, true)
assert.ifError(error)
const module = new WebAssembly.Module(bytes)
assert.deepEqual(WebAssembly.Module.imports(module), [])
const tool = new WebAssembly.Instance(module).exports
for (const {input, status, output} of cases) {
  const result = tool['json-sexp/convert'](rebuilt.pack(input))
  assert.equal(tool.status(result), status)
  assert.equal(rebuilt.unpack(tool.output(result)) + '\n', output)
}

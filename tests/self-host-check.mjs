import assert from 'node:assert/strict'
import {readFileSync, writeFileSync} from 'node:fs'
import {createCompiler} from '../tools/in-memory.mjs'
import {rebuild} from './rebuild.mjs'

const {sources, standardLibrary, diagnostics, conversion, cases, scanner, term, hits} = JSON.parse(readFileSync('input.json', 'utf8'))
const seed = readFileSync(process.argv[3])
function loadCompiler() {
  // The clean bootstrap has already verified both rebuild directions before this process starts.
  if (!sources) return createCompiler(new WebAssembly.Module(seed), standardLibrary)
  const rebuilt = rebuild({seed, sources, standardLibrary})
  const cli = rebuilt.compiler.buildCommand('compiler/lookup.dx')
  assert.ifError(cli.error)
  assert.ok(readFileSync(process.argv[2]).equals(cli.bytes), 'In-memory and standalone compiler commands differ')
  return rebuilt
}
const rebuilt = loadCompiler()
const path = 'example.dx'
const source = `(import std/array)
(export/fn answer [(x i32/T)] i32/T
  (array/fold (array/literal i32/T 1 2 3) 0 (lambda [sum n] (+ sum (* x n)))))`

function example(files, standard = false) {
  const {bytes, error} = rebuilt.compile(files, path, 'answer', standard)
  assert.ifError(error)
  return new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.answer
}

assert.equal(example({[path]: source}, true)(7), 42)
const caller = '(import helper) (export/fn answer [] i32/T (helper/value))'
const files = {[path]: caller, 'helper.dx': '(export/fn value [] i32/T 10)'}
assert.equal(example(files)(), 10)
files['helper.dx'] = '(export/fn value [] i32/T 11)'
assert.equal(example(files)(), 11)
delete files['helper.dx']
assert.match(rebuilt.compile(files, path, 'answer').error, /helper\.dx: not found/)
assert.match(rebuilt.compile({[path]: '(fn other [] i32/T 1)'}, path, 'answer').error, /unknown function answer/)

for (const [invalid, expected] of diagnostics) {
  const {error} = rebuilt.compile({[path]: invalid}, path, 'answer')
  assert.equal(error, path + ':' + expected)
}
assert.equal(example({[path]: source}, true)(7), 42)

// Read a fallible result without prescribing its WasmGC representation in JavaScript.
const probe = `
(import std/sexp)
(import std/result)
(import std/option)
(export/fn no-locations [] (option/T (-> i32/T i32/T i32/T i32/T unit/T))
  (variant _ None))
(export/fn status [(r (result/T text/T text/T))] i32/T
  (match r ((Ok _) 0) ((Err _) 1)))
(export/fn output [(r (result/T text/T text/T))] text/T
  (match r ((Ok value) value) ((Err message) message)))`
const project = {'tools/probe.dx': probe}
const names = ['sexp/json-view', 'no-locations', 'status', 'output']
const {bytes, error} = rebuilt.compile(project, 'tools/probe.dx', names, true)
assert.ifError(error)
const module = new WebAssembly.Module(bytes)
assert.deepEqual(WebAssembly.Module.imports(module), [])
const tool = new WebAssembly.Instance(module).exports
// The Wasm export takes the full signature, including the defaulted callback option.
const locations = tool['no-locations']()
for (const {input, status, output} of cases) {
  const result = tool['sexp/json-view'](rebuilt.pack(input), locations)
  assert.equal(tool.status(result), status)
  assert.equal(rebuilt.unpack(tool.output(result)) + '\n', output)
}

// Hand the actual command back to the parent for execution with WASI.
const command = rebuilt.compile({'tools/json-sexp.dx': conversion + '\n(export main)\n'}, 'tools/json-sexp.dx', 'main', true)
assert.ifError(command.error)
const imports = WebAssembly.Module.imports(new WebAssembly.Module(command.bytes))
assert.deepEqual(imports.map(item => [item.module, item.name]).sort(),
  ['fd_read', 'fd_write', 'proc_exit'].map(name => ['wasi_snapshot_preview1', name]))
writeFileSync('json.wasm', command.bytes, {flag: 'wx'})

// Compile the repository scanner without granting access to directory traversal.
const searchPath = 'tools/search.dx'
const hostPath = 'tools/search-host.dx'
const search = rebuilt.compile(scanner, hostPath, ['pattern', 'scan', 'path-text', 'path-size', 'write-path'], true)
assert.ifError(search.error)
const matcher = new WebAssembly.Module(search.bytes)
assert.deepEqual(WebAssembly.Module.imports(matcher), [{module: 'search', name: 'hit', kind: 'function'}])
const rows = []
const api = new WebAssembly.Instance(matcher, {search: {
  hit(line, start, end) {
    const value = Buffer.from(api.memory.buffer, start, end - start).toString()
    rows.push(line ? searchPath + ':' + line + ':' + value : value)
  },
}}).exports
const needle = Buffer.from(term)
const input = Buffer.from(scanner[searchPath])
api.memory.grow(1)
const memory = Buffer.from(api.memory.buffer)
memory.set(needle)
const pattern = api.pattern(needle.length)
memory.set(input, needle.length)
const count = api.scan(pattern, input.length, false, 0)
assert.equal(count, rows.length)
assert.equal(rows.join('\n') + '\n', hits)
rows.length = 0
const prefix = Buffer.from(searchPath + ':')
memory.set(prefix, needle.length + input.length)
assert.equal(api.scan(pattern, input.length, false, prefix.length), count)
assert.deepEqual(rows, [hits.slice(0, -1)])
const file = '目录/🙂.dx'
memory.set(Buffer.from(file, 'utf16le'), 1)
const value = api['path-text'](1, file.length)
assert.equal(api['path-size'](value), file.length)
api['write-path'](value, 63)
assert.equal(memory.toString('utf16le', 63, 63 + file.length * 2), file)

// Add the directory exports and supply a deterministic host tree with no filesystem access.
const traversal = rebuilt.compile(scanner, hostPath, ['walk', 'add-entry'], true)
assert.ifError(traversal.error)
const walk = new WebAssembly.Module(traversal.bytes)
assert.deepEqual(WebAssembly.Module.imports(walk).map(i => i.name).sort(), ['list', 'visit'])
const visited = []
const tree = {
  '.': [['z.dx', false], ['_build', true], ['dir', true], ['a.dx', false], ['.hidden', false]],
  dir: [['.skip', false], ['🙂.dx', false], ['keep.txt', false]],
}
const directory = new WebAssembly.Instance(walk, {search: {
  list(path, items) {
    for (const [name, folder] of tree[rebuilt.unpack(path)]) {
      directory['add-entry'](items, rebuilt.pack(name), Number(folder))
    }
  },
  visit(path) { visited.push(rebuilt.unpack(path)) },
}}).exports
directory.walk(rebuilt.pack('.'))
assert.deepEqual(visited, ['a.dx', 'dir/keep.txt', 'dir/🙂.dx', 'z.dx'])

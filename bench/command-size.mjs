// Compare default command builds with explicit exports and dead code removal.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

const cwd = fileURLToPath(new URL('../', import.meta.url))
const dir = mkdtempSync(join(tmpdir(), 'dx command size '))
const file = name => join(dir, name)
const run = (program, ...args) => execFileSync(program, args, {cwd, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024})
const greeting = '(import std/cli)\n(fn main [] unit/T (cli/println "Hello, world!"))\n'
const kept = ['_start', 'memory']
const results = []
const optimizations = process.argv.includes('--optimize')
  ? [['pruned', '--remove-unused-module-elements'], ['size', '-Oz']] : []
function measure(name, stage, path, expected) {
  assert.equal(run('wasmtime', 'run', '-W', 'gc=y,function-references=y', path), expected)
  const module = new WebAssembly.Module(readFileSync(path))
  const exports = WebAssembly.Module.exports(module).map(e => e.name).sort()
  const imports = WebAssembly.Module.imports(module).map(e => e.name).sort()
  assert.deepEqual(exports, name === 'empty' ? ['_start'] : kept)
  if (name !== 'empty') {
    assert.deepEqual(imports, ['fd_write', 'proc_exit'])
  }
  const sections = run('wasm-tools', 'objdump', path)
  const codeBytes = Number(/^ +code +\|[^\n]+?\| +(\d+) bytes/m.exec(sections)[1])
  const printed = run('wasm-tools', 'print', path)
  const resultBlocks = (printed.match(/^ +block \(result /gm) ?? []).length
  results.push({name, stage, bytes: statSync(path).size, codeBytes, resultBlocks,
    exports: exports.length, imports: imports.length})
}
try {
  const deadGlobals = `(global unused text/T "never loaded")
(global count i32/T 123)
(import/fn hidden "absent" "hidden" [bool/T] i32/T)
(global callback funcref (ref/func hidden))
`
  for (const [name, source, expected] of [
    ['empty', '(fn main [] unit/T ())\n', ''],
    ['hello', greeting, 'Hello, world!\n'],
    ['globals', deadGlobals + greeting, 'Hello, world!\n'],
    ['unused', '(import std/json)\n(import std/websocket)\n' + greeting, 'Hello, world!\n']
  ]) {
    const entry = file(name + '.dx')
    const wasm = file(name + '.wasm')
    writeFileSync(entry, source, {flag: 'wx'})
    run('./dx', 'build', entry, '-o', wasm)
    measure(name, 'default', wasm, expected)
    if (name === 'empty') continue
    if (name !== 'hello') {
      assert.deepEqual(readFileSync(wasm), readFileSync(file('hello.wasm')),
        'unused declarations changed the default binary for ' + name)
    }
    const command = file(name + '-explicit.dx')
    const explicit = file(name + '-explicit.wasm')
    writeFileSync(command, '(module/exports explicit)\n' + source, {flag: 'wx'})
    run('./dx', 'build', command, '-o', explicit)
    assert.deepEqual(readFileSync(explicit), readFileSync(wasm))
    for (const [stage, flag] of optimizations) {
      const output = file(name + '-' + stage + '.wasm')
      // Keep optimized imports readable by both Wasmtime and the Node module inspector.
      run('wasm-opt', '--enable-gc', '--enable-reference-types', '--enable-multivalue',
        '--enable-tail-call', '--enable-bulk-memory', '--enable-sign-ext', flag, wasm, '-o', output)
      measure(name, stage, output, expected)
    }
    if (name === 'hello' && process.argv.includes('--native')) {
      const binary = file('hello.bin')
      run('./dx', 'build', entry, '--format', 'native', '-o', binary)
      assert.equal(run(binary), expected)
      console.log('Standalone executable bytes', statSync(binary).size)
    }
  }
  console.table(results)
  for (const stage of ['default', ...optimizations.map(([stage]) => stage)]) {
    const [hello, globals, unused] = results.filter(result => result.name !== 'empty' && result.stage === stage)
    assert.equal(globals.bytes, hello.bytes, stage + ' retained overhead from unused globals')
    assert.equal(unused.bytes, hello.bytes, stage + ' retained overhead from unused imports')
  }
} finally {
  rmSync(dir, {recursive: true, force: true})
}

import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {moduleSnapshot, readFile} from '../tools/check-source.mjs'
import {compileStandalone, compilerFeatures} from '../tools/standalone.mjs'

const diagnostics = [
  ['(export/fn answer [] i32/T false)',
    "1:28: function result expects i32/T, got bool/T"],
  ['(export/fn answer [] i32/T (+ 1 nope))',
    "1:33: unbound name 'nope'"],
  ['(export/fn answer [] i32/T 1]',
    "1:29: unexpected closing delimiter ]"],
  ['(export/fn answer [] i32/T\r\n  (let amount 42 (do "🙂 amout" amout)))',
    "2:32: unbound name 'amout'. Did you mean 'amount'?"],
  ['(export/fn answer [(a𐐀b i32/T)] i32/T a🙂b)',
    "1:39: unbound name 'a🙂b'. Did you mean 'a𐐀b'?"],
  ['(export/fn answer [(count i32/T) (court i32/T)] i32/T coust)',
    "1:55: unbound name 'coust'"],
  ['(export/fn answer [] i32/T (do (let count 1 count) cont))',
    "1:52: unbound name 'cont'"],
  ['(export/fn answer [] i32/T (let/* [(total 1) (count ttoal)] count))',
    "1:53: unbound name 'ttoal'. Did you mean 'total'?"],
  ['(export/fn answer [(count i32/T)] (-> i32/T) (lambda [] cont))',
    "1:57: unbound name 'cont'. Did you mean 'count'?"],
  ['(export/fn answer [(count i32/T)] (-> i32/T i32/T) (lambda [count] cont))',
    "1:68: unbound name 'cont'. Did you mean 'count'?"],
  ['(export/fn answer [(count (-> i32/T))] (-> i32/T i32/T) (lambda [count] (cont)))',
    "1:74: unbound name 'cont'"],
  ['(export/fn answer [(count (FnRef i32/T))] i32/T (cont))',
    "1:50: unbound name 'cont'. Did you mean 'count'?"],
  ['(export/fn answer [(count (-> i32/T))] i32/T ((cont)))',
    "1:48: unbound name 'cont'. Did you mean 'count'?"],
  ['(export/fn answer [(count (-> i32/T))] i32/T ((cont i32/T)))',
    "1:48: unbound name 'cont'"],
  ['(export/fn (id A) [(x A)] A x) (export/fn answer [] i32/T (let identity id ((identty i32/T) 42)))',
    "1:78: unbound name 'identty'. Did you mean 'identity'?"],
  ['(export/fn answer [(count i32/T)] i32/T (apply cont))',
    "1:48: unbound name 'cont'. Did you mean 'count'?"],
  ['; 🙂\n(export/fn answer [] i32/T false)',
    "2:28: function result expects i32/T, got bool/T"],
]

function conversionCases(flags) {
  // Place the first byte of a four-byte scalar at the end of a 4096-byte read.
  const split = '"' + 'a'.repeat(4094) + '🙂"'
  return [
    [readFile('tests/scanner-corpus.json'), 0],
    [split, 0, split],
    ['{"x":1.00,"x":[false,null,"🙂",9007199254740993]}', 0,
      '(object (field "x" (number "1.00")) (field "x" (array (bool "false") (nil) "🙂" (number "9007199254740993"))))'],
    ['["🙂",]', 1, 'invalid JSON at UTF-16 offset 6'],
    ['{"x":'.repeat(66) + '0' + '}'.repeat(66), 1, 'tree too deep'],
  ].map(([input, status, expected]) => {
    const result = spawnSync('./dx', ['run', ...flags, 'tools/json-sexp.dx'], {input, encoding: 'utf8'})
    assert.equal(result.status, status, result.stderr)
    assert.equal(status ? result.stdout : result.stderr, '')
    const output = status ? result.stderr : result.stdout
    if (expected !== undefined) assert.equal(output, expected + '\n')
    return {input, status, output}
  })
}

function checkCommand(command, cwd, flags, name, cases) {
  const path = 'tools/' + name + '.dx'
  const file = name + '.wasm'
  writeFileSync(join(cwd, file), compileStandalone(command, path, 'build'), {flag: 'wx'})
  for (const [args, input, status, pattern] of cases) {
    const options = {input, encoding: 'utf8'}
    const expected = spawnSync('./dx', ['run', ...flags, path, ...args], options)
    const actual = spawnSync('wasmtime', ['-W', compilerFeatures, file, ...args], {...options, cwd})
    assert.equal(expected.status, status, expected.stderr)
    assert.equal(actual.status, status, actual.stderr)
    assert.equal(actual.stdout, expected.stdout)
    assert.equal(actual.stderr, expected.stderr)
    assert.equal(status ? actual.stdout : actual.stderr, '')
    assert.match(status ? actual.stderr : actual.stdout, pattern)
  }
}

function checkReports(command, cwd, flags) {
  checkCommand(command, cwd, flags, 'test-report', [
    [['list'], '', 0, /^name,area,coverage\n/],
    [['list', '-fnames', 'protocols'], '', 0, /^jsonrpc\nwebsocket\n$/],
    [['show', 'csv'], '', 0, /^CSV records, fields and streams\n$/],
    [['show', 'missing'], '', 2, /invalid group 'missing'/],
  ])
  const offsets = ['0', '0x2']
  checkCommand(command, cwd, flags, 'locate', [
    [offsets, '{"version":3,"sources":["a🙂.dx"],"mappings":"AAAA"}', 0, /^a🙂\.dx:1:1\na🙂\.dx:1:1\n$/],
    [offsets, '{"version":3,"sources":[17],"mappings":"AAAA"}', 1, /\["sources"\]\[0\]: expected string/],
    [offsets, '{"version":3,"sources":[]}', 1, /\["mappings"\]: missing field/],
    [offsets, '{"version":2147483648}', 1, /\["version"\]: expected a signed 32-bit integer/],
    [offsets, '[]', 1, /expected object, got array/],
    [offsets, '{', 1, /invalid JSON at UTF-16 offset 1/],
  ])
}

function checkDirectory(command, cwd) {
  const bytes = compileStandalone(command, 'tools/find-files.dx', 'build')
  writeFileSync(join(cwd, 'find.wasm'), bytes, {flag: 'wx'})
  mkdirSync(join(cwd, 'tree', 'sub'), {recursive: true})
  for (const file of ['one.dx', 'sub/two.dx', 'other.txt', '.hidden.dx']) {
    writeFileSync(join(cwd, 'tree', file), '', {flag: 'wx'})
  }
  const listed = execFileSync('wasmtime', ['-W', compilerFeatures, '--dir', '.', 'find.wasm', '--suffix', '.dx', 'tree'],
    {cwd, encoding: 'utf8'})
  assert.equal(listed, 'tree/one.dx\ntree/sub/two.dx\n')
}

/** Compares the import-free adapter with the launcher and executable Wasm commands. */
export function checkCompilerTools(command, adapter, standardLibrary, {sources} = {}) {
  const flags = ['--compiler', command]
  const conversion = readFile('tools/json-sexp.dx')
  const cases = conversionCases(flags)
  const path = 'tools/search.dx'
  const scanner = Object.fromEntries([path, 'tools/repository.dx', 'tools/repository-path.dx', 'tools/source-batch.dx'].map(name => [name, readFile(name)]))
  scanner['tools/search-host.dx'] = readFile('tests/fixtures/search-host.dx')
  // The current compiler must supply exact source hashes even if the launcher can use an older seed.
  const {inputs} = JSON.parse(compileStandalone(command, path, 'check-inputs'))
  const files = new Map(inputs)
  assert.equal(files.size, inputs.length)
  assert.ok(files.has('search.dx') && files.has('repository.dx') && files.has('repository-path.dx') && files.has('source-batch.dx'))
  assert.ok(inputs.some(([name]) => name.startsWith('std/')))
  for (const [name, digest] of files) {
    const source = name.startsWith('std/') ? standardLibrary[name] : scanner['tools/' + name]
    assert.equal(digest, createHash('sha256').update(source).digest('hex'), name)
  }
  const term = 'memory/'
  const hits = execFileSync('./dx', ['search', ...flags, term, path], {encoding: 'utf8'})
  const lines = scanner[path].split('\n').flatMap((line, i) => line.includes(term) ? [path + ':' + (i + 1) + ':' + line] : [])
  assert.ok(lines.length)
  assert.equal(hits, lines.join('\n') + '\n')

  const cwd = mkdtempSync(join(tmpdir(), 'dx compiler tools '))
  try {
    const input = {sources, standardLibrary, diagnostics, conversion, cases, scanner, term, hits}
    writeFileSync(join(cwd, 'input.json'), JSON.stringify(input), {flag: 'wx'})
    const check = fileURLToPath(new URL('./self-host-check.mjs', import.meta.url))
    execFileSync(process.execPath, [check, resolve(command), resolve(adapter)], {cwd, env: {PATH: ''}, stdio: 'inherit'})

    const bytes = compileStandalone(command, 'tools/json-sexp.dx', 'build')
    writeFileSync(join(cwd, 'command.wasm'), bytes, {flag: 'wx'})
    for (const {input, output, status} of cases) {
      const options = {cwd, input, encoding: 'utf8'}
      const cli = spawnSync('wasmtime', ['-W', compilerFeatures, 'command.wasm'], options)
      assert.equal(cli.status, status, cli.stderr)
      assert.equal(cli.stdout, status ? '' : output)
      assert.equal(cli.stderr, status ? output : '')
      const result = spawnSync('wasmtime', ['-W', compilerFeatures, '--invoke', 'main', 'json.wasm'], options)
      assert.equal(result.status, status, result.stderr)
      // Wasmtime prints the unit result on normal return and nothing on proc_exit.
      assert.equal(result.stdout, status ? '' : output + '0\n')
      if (status) assert.equal(result.stderr, output)
    }
    checkDirectory(command, cwd)
    checkReports(command, cwd, flags)
    console.log(`Checked ${diagnostics.length} diagnostics, ${cases.length} JSON conversions, search, directory traversal, test reports and source maps`)
  } finally {
    rmSync(cwd, {recursive: true, force: true})
  }
}

if (import.meta.main) {
  const [, , adapter, command] = process.argv
  if (!adapter || !command) throw new Error('Usage: node tests/compiler-tools.mjs ADAPTER.wasm COMMAND.wasm')
  checkCompilerTools(command, adapter, moduleSnapshot('std'))
}

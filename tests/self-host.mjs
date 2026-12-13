import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {createCompilerSession} from '../tools/compiler-session.mjs'
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {prepare} from './seed.mjs'
import {readFile} from '../tools/check-source.mjs'

const features = ['-W', 'gc=y,function-references=y,tail-call=y,exceptions=y']
const [flag, destination] = process.argv.slice(2)
if (process.argv.length !== 2 && (flag !== '--save-command' || !destination || process.argv.length !== 4)) {
  throw new Error('Usage: node tests/self-host.mjs [--save-command OUTPUT.wasm]')
}

function rebuildCommand(cwd) {
  const bootstrap = join(cwd, 'bootstrap.wasm')
  execFileSync('./dx', ['build', 'compiler/lookup.dx', '-o', bootstrap])
  const command = join(cwd, 'lookup.wasm')
  execFileSync(process.execPath, ['tools/bootstrap.mjs', command, bootstrap])
  const first = readFileSync(command)
  const rebuilt = join(cwd, 'rebuilt.wasm')
  execFileSync(process.execPath, ['tools/bootstrap.mjs', rebuilt, command])
  const second = readFileSync(rebuilt)
  assert.equal(second.compare(first), 0, 'the standalone compiler changed its own command bytes')
  const exports = WebAssembly.Module.exports(new WebAssembly.Module(second))
  assert.deepEqual(exports.map(item => item.name).sort(), ['_start', 'memory'])
  for (const input of ['(fn main [] i32/T 1)', '(fn main [(x i32/T)] unit/T ())']) {
    const bad = spawnSync('wasmtime', [...features, rebuilt, 'build'], {input, encoding: 'utf8'})
    assert.equal(bad.status, 1)
    assert.equal(bad.stdout, '')
    assert.match(bad.stderr, /expected \(fn main/)
  }
  console.log(`dX rebuilt its standalone WASI command byte for byte (${second.length} bytes)`)
  return rebuilt
}

const bootstrap = createCompilerSession(readFile)
const diagnostics = []
for (const invalid of [
  '(fn answer [] i32/T false)',
  '(fn answer [] i32/T (+ 1 nope))',
  '(fn answer [] i32/T 1]',
  '; 🙂\n(fn answer [] i32/T false)',
]) {
  assert.throws(() => bootstrap.compile(invalid, '{}'), diagnostic => {
    diagnostics.push([invalid, diagnostic.message])
    return true
  })
}

const tool = 'tools/json-sexp.dx'
const conversion = readFile(tool)
const cases = [
  [readFile('tests/scanner-corpus.json'), 0],
  // Split a four-byte scalar across the command's 4096-byte read boundary.
  ['"' + 'a'.repeat(4094) + '🙂"', 0],
  ['{"x":1.00,"x":[false,null,"🙂",9007199254740993]}', 0],
  ['["🙂",]', 1],
  ['{"x":'.repeat(66) + '0' + '}'.repeat(66), 1],
].map(([input, status]) => {
  const result = spawnSync('./dx', ['run', tool], {input, encoding: 'utf8'})
  assert.equal(result.status, status, result.stderr)
  assert.equal(status ? result.stdout : result.stderr, '')
  return {input, status, output: status ? result.stderr : result.stdout}
})

const scanner = {'tools/search.dx': readFile('tools/search.dx'), 'tools/repository.dx': readFile('tools/repository.dx')}
const term = 'memory/'
const hits = execFileSync('./dx', ['search', term, 'tools/search.dx'], {encoding: 'utf8'})
const cwd = mkdtempSync(join(tmpdir(), 'dx seed '))
try {
  const command = rebuildCommand(cwd)
  const {seed, sources, standardLibrary} = prepare((file, names) =>
    execFileSync('wasmtime', [...features, '--dir', '.', command, '--std', '--entry', file, 'emit', ...names]))
  writeFileSync(join(cwd, 'seed.wasm'), seed, {flag: 'wx'})
  const input = {sources, standardLibrary, diagnostics, conversion, cases, scanner, term, hits}
  writeFileSync(join(cwd, 'input.json'), JSON.stringify(input), {flag: 'wx'})
  const check = fileURLToPath(new URL('./self-host-check.mjs', import.meta.url))
  execFileSync(process.execPath, [check], {cwd, env: {PATH: ''}, stdio: 'inherit'})
  function buildTool(path, name) {
    const bytes = execFileSync('wasmtime', [...features, '--dir', '.', command, '--std', '--entry', path, 'build'])
    writeFileSync(join(cwd, name), bytes, {flag: 'wx'})
  }
  buildTool('tools/find-files.dx', 'find.wasm')
  mkdirSync(join(cwd, 'tree', 'sub'), {recursive: true})
  for (const file of ['one.dx', 'sub/two.dx', 'other.txt', '.hidden.dx']) {
    writeFileSync(join(cwd, 'tree', file), '', {flag: 'wx'})
  }
  const listed = execFileSync('wasmtime', [...features, '--dir', '.', 'find.wasm', '--suffix', '.dx', 'tree'],
    {cwd, encoding: 'utf8'})
  assert.equal(listed, 'tree/one.dx\ntree/sub/two.dx\n')
  const report = 'tools/test-report.dx'
  buildTool(report, 'report.wasm')
  for (const args of [['list'], ['list', '-fnames', 'protocols'], ['show', 'csv'], ['show', 'missing']]) {
    const expected = spawnSync('./dx', ['run', report, ...args], {encoding: 'utf8'})
    const actual = spawnSync('wasmtime', [...features, 'report.wasm', ...args], {cwd, encoding: 'utf8'})
    assert.equal(expected.status, args.includes('missing') ? 2 : 0, expected.stderr)
    assert.equal(actual.status, expected.status, actual.stderr)
    assert.equal(actual.stdout, expected.stdout)
    assert.equal(actual.stderr, expected.stderr)
  }
  for (const [name, calls] of [
    ['measure', [
      [['-u', 'bytes', '🙂'], 0], [['--unit=utf16', '🙂'], 0], [['--help'], 0],
      [['--dx-complete', '--unit='], 0], [['--unit=wrong', 'x'], 2],
    ]],
    ['greet', [[[], 0], [['-lLfr'], 0], [['--language=es'], 2]]],
  ]) {
    const path = `examples/${name}.dx`
    buildTool(path, name + '.wasm')
    for (const [args, status] of calls) {
      const expected = spawnSync('./dx', ['run', path, ...args])
      const actual = spawnSync('wasmtime', [...features, name + '.wasm', ...args], {cwd})
      assert.equal(expected.status, status, expected.stderr.toString())
      assert.equal(actual.status, status, actual.stderr.toString())
      assert.deepEqual(actual.stdout, expected.stdout)
      assert.deepEqual(actual.stderr, expected.stderr)
    }
  }
  const locate = 'tools/locate.dx'
  buildTool(locate, 'locate.wasm')
  for (const [input, status] of [
    ['{"version":3,"sources":["a🙂.dx"],"mappings":"AAAA"}', 0],
    ['{"version":3,"sources":[17],"mappings":"AAAA"}', 1],
    ['{"version":3,"sources":[]}', 1],
    ['{"version":2147483648}', 1],
    ['[]', 1],
    ['{', 1],
  ]) {
    const options = {input, encoding: 'utf8'}
    const expected = spawnSync('./dx', ['run', locate, '0', '0x2'], options)
    const actual = spawnSync('wasmtime', [...features, 'locate.wasm', '0', '0x2'], {...options, cwd})
    assert.equal(expected.status, status, expected.stderr)
    assert.equal(actual.status, status, actual.stderr)
    assert.equal(actual.stdout, expected.stdout)
    assert.equal(actual.stderr, expected.stderr)
  }
  buildTool(tool, 'command.wasm')
  for (const {input, output, status} of cases) {
    const cli = spawnSync('wasmtime', [...features, 'command.wasm'], {cwd, input, encoding: 'utf8'})
    assert.equal(cli.status, status, cli.stderr)
    assert.equal(cli.stdout, status ? '' : output)
    assert.equal(cli.stderr, status ? output : '')
    const result = spawnSync('wasmtime', ['-W', 'gc=y,function-references=y,tail-call=y',
      '--invoke', 'main', 'json.wasm'], {cwd, input, encoding: 'utf8'})
    assert.equal(result.status, status, result.stderr)
    // Wasmtime prints the unit result on normal return and nothing on proc_exit.
    assert.equal(result.stdout, status ? '' : output + '0\n')
    if (status) assert.equal(result.stderr, output)
  }
  if (destination) writeFileSync(destination, readFileSync(command), {flag: 'wx'})
  console.log(`dX rebuilt its compile entry twice byte for byte (${seed.length} bytes) and passed session checks`)
} finally {
  rmSync(cwd, {recursive: true, force: true})
}

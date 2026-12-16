import './reference.mjs'
import assert from 'node:assert/strict'
import {execFileSync, spawn, spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {parseArgs} from 'node:util'
import {checkPhases} from './self-host-phases.mjs'
import {createCompilerSession} from '../tools/compiler-session.mjs'
import {mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {checkScripts} from './script.mjs'
import {prepare} from './seed.mjs'
import {checkCompilerTools} from './compiler-tools.mjs'
import {readFile} from '../tools/check-source.mjs'

const features = ['-W', 'gc=y,function-references=y,tail-call=y,exceptions=y']
const {values: {jobs: limit, timings, 'save-command': destination}} = parseArgs({options: {
  jobs: {type: 'string'}, timings: {type: 'boolean'}, 'save-command': {type: 'string'},
}})
const jobs = Number(limit ?? 1)
if (![1, 2, 3].includes(jobs) || destination === '' || (jobs > 1 && (destination || !process.env.DX_TEST_LOCK))) {
  throw new Error('Usage: node tests/self-host.mjs [--timings] [--save-command OUTPUT.wasm]')
}

function reportTime(name, start) {
  if (timings) console.error(`self-host ${name} ${((performance.now() - start) / 1000).toFixed(2)}s`)
}

async function timed(name, task) {
  const start = performance.now()
  try {
    return await task()
  } finally {
    reportTime(name, start)
  }
}

function phase(name, program, ...args) {
  return () => timed(name, async () => {
    const child = spawn(program, args, {stdio: 'inherit'})
    const [code, signal] = await once(child, 'close')
    if (code !== 0) throw new Error(`${name} failed (${signal ?? code})`)
  })
}

function rebuildCommand(cwd) {
  const bootstrap = join(cwd, 'bootstrap.wasm')
  execFileSync(process.execPath, ['tools/bootstrap.mjs', bootstrap, 'lib/dx.wasm'])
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
    assert.match(bad.stderr, /a command requires \(fn main/)
  }
  console.log(`dX rebuilt its standalone WASI command byte for byte (${second.length} bytes)`)
  return rebuilt
}

async function checkSessions(command, cwd) {
  const {seed, sources, standardLibrary} = await timed('prepare', () => prepare(command, cwd))
  const sessionStart = performance.now()
  checkCompilerTools(command, join(cwd, 'seed.wasm'), standardLibrary, {sources, reference: createCompilerSession(readFile)})
  function buildTool(path, name) {
    const bytes = execFileSync('wasmtime', [...features, '--dir', '.', command, '--std', '--entry', path, 'build'])
    writeFileSync(join(cwd, name), bytes, {flag: 'wx'})
  }
  const checked = new Set()
  function buildExample(name) {
    const path = `app/${name}.dx`
    buildTool(path, name + '.wasm')
    assert.ok(WebAssembly.validate(readFileSync(join(cwd, name + '.wasm'))), path)
    checked.add(name)
    return path
  }
  for (const [name, calls] of [
    ['measure', [
      [['-u', 'bytes', '🙂'], 0], [['--unit=utf16', '🙂'], 0], [['--help'], 0],
      [['--dx-complete', '--unit='], 0], [['--unit=wrong', 'x'], 2],
    ]],
    ['greet', [[[], 0], [['-lLfr'], 0], [['--language=es'], 2]]],
    ['scale', [
      [['-v', '0.1', '-v', '2'], 0], [['--factor=-1.5', '--value=2'], 0], [['-v', 'bad'], 2],
    ]],
    ['in-range', [
      [['--min=0.5', '--max=2'], 0, '0.25\n0.5\n1.5\n2\n2.1\n'],
      [['--min=1'], 1, '2\ninvalid\n'], [['--min=2', '--max=1'], 2],
    ]],
    ['json-total', [
      [[], 0, '{"payments":[{"paid":true,"cents":17},{"paid":false,"cents":9}]}\n'],
      [[], 1, '{"payments":[]}\n{"payments":[{}]}\n'], [[], 1, '{\n'],
    ]],
  ]) {
    const path = buildExample(name)
    for (const [args, status, input = ''] of calls) {
      const expected = spawnSync('./dx', ['run', path, ...args], {input})
      const actual = spawnSync('wasmtime', [...features, name + '.wasm', ...args], {cwd, input})
      assert.equal(expected.status, status, expected.stderr.toString())
      assert.equal(actual.status, status, actual.stderr.toString())
      assert.deepEqual(actual.stdout, expected.stdout)
      assert.deepEqual(actual.stderr, expected.stderr)
    }
  }
  // The HTTP router must run without any host permissions, including for malformed queries.
  assert.equal(execFileSync('./dx', ['effects', '--compiler', command, 'app/http-server.dx', 'router/route'],
    {encoding: 'utf8'}), '(effects)\n')
  // Use identical deterministic hosts without granting access to a real clock or child process.
  const time = buildExample('time')
  execFileSync('./dx', ['build', time, '-o', join(cwd, 'reference.wasm')])
  writeFileSync(join(cwd, 'clock.wat'), `(module (global $tick (mut i64) (i64.const 0))
    (func (export "now") (result i64)
      (global.set $tick (i64.add (global.get $tick) (i64.const 2500000)))
      (global.get $tick)))`, {flag: 'wx'})
  writeFileSync(join(cwd, 'process.wat'),
    '(module (func (export "run") (param i32 i32) (result i32) (i32.const 0)))', {flag: 'wx'})
  for (const [limit, status] of [['1ms', 1], ['3ms', 0]]) {
    for (const file of ['reference.wasm', 'time.wasm']) {
      const result = spawnSync('wasmtime', ['run', ...features,
        '--preload', 'wasi:clocks/monotonic-clock@0.2.0=clock.wat', '--preload', 'dx_process_v1=process.wat',
        file, '--max', limit, '/example'], {cwd, encoding: 'utf8'})
      assert.equal(result.status, status, result.stderr)
      assert.equal(result.stdout, '')
      assert.equal(result.stderr, '2.5 ms\n' + (status ? 'time: exceeded 1 ms\n' : ''))
    }
  }
  function exampleModule(name) {
    const output = join(cwd, name + '.wasm')
    execFileSync('./dx', ['build', '--compiler', command, '--module', 'app/' + name + '.dx', '-o', output])
    checked.add(name)
    return new WebAssembly.Module(readFileSync(output))
  }
  const plugin = exampleModule('extension')
  assert.deepEqual(WebAssembly.Module.imports(plugin), [])
  const {memory, transform} = new WebAssembly.Instance(plugin).exports
  const data = new Uint8Array(memory.buffer)
  assert.equal(data.length, 65536)
  assert.equal(transform(-1), -1)
  assert.equal(transform(data.length + 1), -1)
  data[0] = 0xff
  assert.equal(transform(1), -2)
  data.set(Buffer.from('a->b'))
  assert.equal(Buffer.from(data.slice(0, transform(4))).toString(), 'a→b')
  if (destination) {
    exampleModule('compression')
    exampleModule('supervise')
    for (const file of readdirSync('app')) {
      if (file.endsWith('.dx') && !file.endsWith('.test.dx') && !checked.has(file.slice(0, -3))) buildExample(file.slice(0, -3))
    }
    // An imported standard module checks only reachable bodies.
    // Check each entry directly to cover private helpers and its own namespace.
    const modules = readdirSync('std').filter(file => file.endsWith('.dx'))
    for (const file of modules) {
      execFileSync('./dx', ['check', '--compiler', command, join('std', file)])
    }
    console.log(`Validated ${checked.size} examples and ${modules.length} standard modules with the release compiler`)
  }
  reportTime('sessions', sessionStart)
  console.log(`dX rebuilt its compile entry twice byte for byte (${seed.length} bytes) and passed session checks`)
}

const cwd = mkdtempSync(join(tmpdir(), 'dx seed '))
try {
  const command = await timed('rebuild', () => rebuildCommand(cwd))
  await checkPhases({
    traits: phase('traits', 'tests/commands.sh', '--compiler', command, 'derived-traits', 'packed-view'),
    runtime: phase('runtime', 'tests/run-wasm.sh', '--compiler', command, '--cross'),
    scripts: () => timed('scripts', () => checkScripts(command, createCompilerSession(readFile))),
    launcher: phase('launcher', 'tests/commands.sh', '--compiler', command, 'local-compiler', 'launcher',
      'build-session', 'source-map', 'arithmetic-map', 'search', 'search-cache', 'select', 'git-graph', 'git-libraries'),
    compare: phase('compare', 'tests/commands.sh', '--compare', command),
    suites: phase('suites', process.execPath, 'tests/self-host-suite.mjs', command, join(cwd, 'suites')),
    sessions: () => checkSessions(command, cwd),
  }, jobs)
  if (destination) writeFileSync(destination, readFileSync(command), {flag: 'wx'})
} finally {
  rmSync(cwd, {recursive: true, force: true})
}

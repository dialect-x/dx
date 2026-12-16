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
import {checkApplications, moduleExamples} from './application.mjs'
import {compileStandalone} from '../tools/standalone.mjs'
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
  const checked = checkApplications(command, {reference: true})
  if (destination) {
    for (const file of readdirSync('app')) {
      const name = file.slice(0, -3)
      if (!file.endsWith('.dx') || file.endsWith('.test.dx') || checked.has(name)) continue
      const kind = moduleExamples.has(name) ? 'module' : 'build'
      assert.ok(WebAssembly.validate(compileStandalone(command, join('app', file), kind)), file)
      checked.add(name)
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
    suites: phase('suites', process.execPath, 'tests/self-host-suite.mjs', command, join(cwd, 'suites'), '--reference'),
    sessions: () => checkSessions(command, cwd),
  }, jobs)
  if (destination) writeFileSync(destination, readFileSync(command), {flag: 'wx'})
} finally {
  rmSync(cwd, {recursive: true, force: true})
}

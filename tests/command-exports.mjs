import {fixtureCommand} from './fixture.mjs'
import {checkAtomicMemory} from './atomic-memory.mjs'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const [, , flag, seed, ...groups] = process.argv
if (flag !== '--compiler' || !seed) throw new Error('Expected --compiler FILE.wasm')
const dx = fileURLToPath(new URL('../dx', import.meta.url))
const selected = ['--compiler', resolve(seed)]
const jobs = groups[0] === '--jobs' ? groups.splice(0, 2) : []
const compiled = new WebAssembly.Module(readFileSync(seed))
const cwd = mkdtempSync(join(tmpdir(), 'dx exports '))
process.env.DX_CACHE_DIR ||= join(cwd, '.cache')
const entry = join(cwd, 'main.dx')
const fixturesRoot = new URL('./fixtures/command-exports/', import.meta.url)
const source = readFileSync(new URL('command.dx', fixturesRoot), 'utf8')

function exercise(bytes) {
  const module = new WebAssembly.Module(bytes)
  const events = []
  const api = new WebAssembly.Instance(module, {host: {
    mark() { events.push('main') },
    read(flag, n) {
      events.push([flag, n])
      return [-7, 40n, n ? 9 : 0, n]
    },
    flag(x) { events.push(x); return x ? -5 : 0 },
  }}).exports
  assert.equal(api.slots.length, 2)
  assert.equal(api.slots.get(0)(3), 4)
  assert.equal(api.slots.get(1)(3), 6)
  api.dispatch.set(0, api.dispatch.get(1))
  assert.equal(api.slots.get(0)(3), 6)
  assert.throws(() => api.fail(), error =>
    error instanceof WebAssembly.Exception && error.is(api.problem) &&
    error.is(api.issue) && !error.is(api.other) && error.getArg(api.issue, 0) === 42)
  assert.equal(api.answer.value, 42)
  assert.throws(() => { api.answer.value = 1 }, TypeError)
  assert.equal(api.callback.value(), 37)
  assert.equal(api.wide.value, 9007199254740993n)
  assert.equal(api.count.value, 5)
  // A host can wrap the same Wasm cell in distinct objects.
  api.total.value = 29
  assert.equal(api.count.value, 29)
  api.bump()
  assert.equal(api.total.value, 30)
  assert.equal(api.alias, api.倍)
  assert.equal(api.倍(7), 14)
  assert.equal(api.value(), 42)
  assert.equal(api.flag(0), 0)
  assert.equal(api.flag(-8), 1)
  assert.equal(api.manually(), 0)
  assert.equal(api._start(), undefined)
  assert.deepEqual(events, [0, 1, 'main', 'main'])
  assert.equal(api.buffer.buffer.byteLength, 65536)
  events.length = 0
  assert.equal(api.parts, api.same)
  assert.equal(api.parts, api.native())
  assert.deepEqual(api.parts(7), [7, 1, 8])
  assert.equal(typeof api.boxed(3), 'object')
  assert.equal(api.plain(), 42)
  assert.equal(api.void(), undefined)
  assert.equal(api.host(), undefined)
  assert.deepEqual(events, Array(5).fill('main'))
  events.length = 0
  assert.equal(api.read, api['read-again'])
  assert.equal(api.read, api['read-fn']())
  assert.equal(api.read, api['read-values']())
  assert.deepEqual(api.read(-12, 8), [1, 40n, 1, 8])
  assert.deepEqual(api.read(0, 0), [1, 40n, 0, 0])
  assert.equal(api.direct(2), 42)
  assert.equal(api.direct(0), -1)
  assert.deepEqual(api.retained(6), [1, 40n, 1, 6])
  assert.equal(api.inline(), 9)
  assert.deepEqual(events, [[1, 8], [0, 0], [1, 2], [1, 0], [0, 6], [0, 9]])
  const imports = WebAssembly.Module.imports(module).map(i => [i.module, i.name, i.kind]).sort()
  assert.deepEqual(imports, [['host', 'flag', 'function'], ['host', 'mark', 'function'], ['host', 'read', 'function']])
  return WebAssembly.Module.exports(module).map(e => [e.name, e.kind]).sort()
}

// Reuse the compiled command for independent emission checks.
// Keep launcher comparisons for file output and resident builds.
function emit() {
  return fixtureCommand(compiled, cwd, entry, 'build')
}

function build(args, output, resident = false) {
  const path = join(cwd, output)
  const reply = execFileSync(dx, ['build', ...args, ...(resident ? ['--stdio'] : []), entry, '-o', path],
    {cwd, input: resident ? 'build\n' : '', encoding: 'utf8'})
  if (resident) assert.deepEqual(JSON.parse(reply), {ok: true})
  return readFileSync(path)
}

async function checkAtomics() {
  function compile(input, modules = new Map()) {
    for (const [name, contents] of modules) {
      const path = join(cwd, name + '.dx')
      mkdirSync(dirname(path), {recursive: true})
      writeFileSync(path, contents, {flag: 'wx'})
    }
    const exports = Array.from(input.matchAll(/^\(fn ([^ ]+) /gm), ([, name]) => `(export "${name}" ${name})`)
    writeFileSync(entry, `${input}\n(fn main [] unit/T ())\n${exports.join('\n')}`)
    return emit()
  }
  for (const width of ['i32', 'i64']) await checkAtomicMemory(compile, width)
}

function checkExports() {
  writeFileSync(entry, source)
  const actual = build(selected, 'command.wasm')
  const exports = exercise(actual)
  const expected = {
    function: ['_start', 'read', 'read-again', 'read-fn', 'read-values', 'direct', 'retained', 'inline',
      'parts', 'same', 'native', 'boxed', 'plain', 'void', 'host', '倍', 'alias', 'value', 'flag', 'manually', 'bump', 'fail'],
    global: ['answer', 'count', 'total', 'wide', 'callback'],
    tag: ['problem', 'issue', 'other'],
    table: ['slots', 'dispatch'],
    memory: ['buffer'],
  }
  assert.deepEqual(exports, Object.entries(expected).flatMap(([kind, names]) => names.map(name => [name, kind])).sort())
  assert.deepEqual(build(selected, 'session.wasm', true), actual)
}

const checks = new Map([
  ['memory', 'memory-command'],
  ['atomic-memory', checkAtomics],
  ['scalar-memory', 'scalar-command'],
  ['data', ['lifetime-command', 'bulk-command']],
  ['data-runs', 'data-command'],
  ['integer-data', 'integer-command'],
  ['array-data', 'array-data-command'],
  ['indirect', 'indirect-command'],
  ['match-results', 'match-command'],
  ['fresh-results', ['block-tail-command', 'fresh-command']],
  ['native-bindings', 'native-binding-command'],
  ['table-bindings', 'host-binding-command'],
  ['import-bindings', 'host-binding-command'],
  ['extern', 'extern'],
  ['active-elements', 'active-command'],
  ['table-limits', 'limits-command'],
  ['passive-elements', 'elements-command'],
  ['bindings', 'binding-command'],
  ['known-branches', ['branch-command', 'selection-command', 'propagation-command', 'fallback-command']],
  ['command-results', 'results-command'],
  ['aggregates', 'aggregate-command'],
  ['closures', 'closure-command'],
  ['literal', 'literal-command'],
  ['literal-arrays', 'literal-array-command'],
  ['derivations', 'derivation-command'],
  ['binding-depth', 'binding-depth'],
  ['trait-reachability', 'reachability-command'],
  ['discarded-calls', 'calls-command'],
  ['discard', ['discard-command', 'discarded-branch-command']],
  ['conditional-depth', 'conditional-command'],
  ['order', 'order'],
  ['exports', checkExports],
  ['globals', ['initializer-command', 'linked-global-command', 'cell-command']],
  ['boolean-globals', 'boolean-command'],
  ['text', 'text-global-command'],
  ['declarations', 'export-declarations'],
  ['errors', 'export-errors'],
  ['startup', 'startup-command'],
])

try {
  writeFileSync(join(cwd, 'helper.dx'), readFileSync(new URL('helper.dx', fixturesRoot)), {flag: 'wx'})
  writeFileSync(entry, '', {flag: 'wx'})
  // Use the full inventory by default and keep the original focused names for mixed requests.
  const fixtures = new Set()
  for (const name of groups.length ? new Set(groups) : checks.keys()) {
    const check = checks.get(name)
    if (!check) throw new Error(`Unknown group ${name}. Choose from ${[...checks.keys()].join(', ')}`)
    if (Array.isArray(check)) check.forEach(group => fixtures.add(group))
    else if (typeof check === 'string') fixtures.add(check)
    else await check()
  }
  if (!groups.length || fixtures.size) {
    const args = groups.length ? [...selected, ...jobs, ...fixtures] : ['--exports', ...selected, ...jobs]
    execFileSync('bash', ['tests/run-wasm.sh', ...args], {stdio: 'inherit'})
  }
} finally {
  rmSync(cwd, {recursive: true, force: true})
}

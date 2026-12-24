import {fixtureCommand} from './fixture.mjs'
import {checkAtomicMemory} from './atomic-memory.mjs'
import {execFileSync} from 'node:child_process'
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname, join, resolve} from 'node:path'

const [, , flag, seed, ...groups] = process.argv
if (flag !== '--compiler' || !seed) throw new Error('Expected --compiler FILE.wasm')
const selected = ['--compiler', resolve(seed)]
const jobs = groups[0] === '--jobs' ? groups.splice(0, 2) : []
const compiled = new WebAssembly.Module(readFileSync(seed))
const cwd = mkdtempSync(join(tmpdir(), 'dx exports '))
process.env.DX_CACHE_DIR ||= join(cwd, '.cache')
const entry = join(cwd, 'main.dx')
async function checkAtomics() {
  function compile(input, modules = new Map()) {
    for (const [name, contents] of modules) {
      const path = join(cwd, name + '.dx')
      mkdirSync(dirname(path), {recursive: true})
      writeFileSync(path, contents, {flag: 'wx'})
    }
    const exports = Array.from(input.matchAll(/^\(fn ([^ ]+) /gm), ([, name]) => `(export "${name}" ${name})`)
    writeFileSync(entry, `${input}\n(fn main [] unit/T ())\n${exports.join('\n')}`)
    return fixtureCommand(compiled, cwd, entry, 'build')
  }
  for (const width of ['i32', 'i64']) await checkAtomicMemory(compile, width)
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
  ['exports', 'export-command'],
  ['globals', ['initializer-command', 'linked-global-command', 'cell-command']],
  ['boolean-globals', 'boolean-command'],
  ['text', 'text-global-command'],
  ['declarations', 'export-declarations'],
  ['errors', 'export-errors'],
  ['startup', 'startup-command'],
])

try {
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

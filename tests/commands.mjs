import {bootstrapJobs} from './bootstrap-worker.mjs'
import {emissionGroups} from './emission-group.mjs'
import {standaloneEditGroups} from './session-edits.mjs'
import {execFile, execFileSync} from 'node:child_process'
import {mkdtempSync, rmSync, statSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {parseArgs} from 'node:util'

const repo = fileURLToPath(new URL('../', import.meta.url))
const {values, positionals} = parseArgs({allowPositionals: true, options: {
  native: {type: 'boolean'}, mutate: {type: 'boolean'}, timings: {type: 'boolean'}, jobs: {type: 'string'},
  list: {type: 'boolean'}, compiler: {type: 'string'}, 'shared-adapter': {type: 'string'},
}})
const groups = new Map()
if (values.compiler !== undefined &&
    !statSync(values.compiler, {throwIfNoEntry: false})?.isFile()) {
  console.error(`--compiler requires a standalone compiler file`)
  process.exit(2)
}
const shared = values['shared-adapter']
if (shared !== undefined && (!values.compiler || !statSync(shared, {throwIfNoEntry: false})?.isFile())) {
  console.error('--shared-adapter requires --compiler and an adapter file')
  process.exit(2)
}
// Resolve the checkout compiler only after listing and argument validation.
const command = Symbol('selected compiler')
groups.set('component', [process.execPath, 'tests/component.mjs'])
groups.set('provider', [process.execPath, 'tests/provider.mjs'])
groups.set('frame-page', [process.execPath, '--test', 'host/gpu/web/frame.test.mjs'])
groups.set('component-string', [process.execPath, 'tests/component-string.mjs', ...(values.native ? ['--native'] : [])])
groups.set('effect-model', ['bash', 'verify/effect.sh', '--compiler', command])
groups.set('compile-evaluator', [process.execPath, 'tests/compile-evaluator.mjs'])
groups.set('compile-transport', [process.execPath, 'tests/compile-transport.mjs', command])
groups.set('list-law', ['bash', 'tests/commands/list-law.sh'])
groups.set('array-law', ['bash', 'tests/commands/array-law.sh'])
groups.set('ascii-law', ['bash', 'verify/ascii-law.sh', '--check'])
groups.set('utf16-law', ['bash', 'verify/utf16-law.sh', '--check'])
groups.set('search-window', ['bash', 'verify/search-window.sh', '--check'])
groups.set('pointer-law', ['bash', 'verify/pointer-law.sh', '--check'])
groups.set('hex-law', ['bash', 'verify/hex-law.sh', '--check'])
groups.set('bit-order', ['bash', 'verify/bit-order.sh'])
groups.set('editor-boundary', ['bash', 'verify/editor-boundary.sh', '--check'])
groups.set('text-pool', ['bash', 'verify/text-pool.sh', '--check'])
groups.set('text-format', ['bash', 'verify/text-format.sh', '--check'])
groups.set('command-references', [process.execPath, 'tests/command-reachability.mjs'])
const wasi = [process.execPath, '--disable-warning=ExperimentalWarning']
const signatures = [...wasi, 'tests/signatures.mjs', '--compiler', command]
groups.set('signature-queries', signatures)
for (const name of emissionGroups) {
  groups.set(name + '-emission', [...signatures, '--' + name])
}
for (const [name, checks] of Object.entries(standaloneEditGroups)) {
  groups.set(name, [...wasi, 'tests/check-session.mjs', '--compiler', command,
    ...checks.map(check => '--' + check)])
}
for (const name of ['script', 'type-query', 'derived-traits', 'packed-view', 'local-compiler', 'launcher', 'source-map', 'arithmetic-map', 'command-exports', 'search', 'select', 'deps', 'git-graph', 'git-libraries']) {
  const node = ['script', 'type-query', 'command-exports'].includes(name) ? wasi : [process.execPath]
  groups.set(name, [...node, `tests/${name}.mjs`, '--compiler', command])
}
for (const name of ['codec', 'command-runner', 'compression', 'http', 'libraries', 'search-cache', 'source-ranges', 'supervise', 'tree-tools']) {
  groups.set(name, [process.execPath, `tests/${name}.mjs`])
}
groups.set('calendar', ['bash', 'tests/calendar.sh'])
groups.set('test-report', ['bash', 'tests/test-report.sh', '--inventory'])
groups.set('markdown-input', ['bash', 'tests/markdown-input.sh'])
groups.set('markdown-discovery', ['bash', 'tests/markdown-discovery.sh'])
groups.set('format-errors', ['bash', 'tests/format-errors.sh'])
groups.set('median', ['bash', 'tests/median.sh'])
groups.set('offline-help', ['bash', 'tests/offline-help.sh'])
groups.set('completion', ['bash', 'tests/completion.bash'])
groups.set('dx-test', [...wasi, 'tests/dx-test.mjs'])
groups.set('doc-test', [process.execPath, 'tests/doc-test.mjs'])
groups.set('build-session', [process.execPath, 'tests/build-session.mjs', '--compiler', command,
  ...(values.native ? ['--native'] : [])])
groups.set('run-map', [process.execPath, 'tests/run-map.mjs', ...(values.native ? ['--native'] : [])])
if (values.native) {
  if (process.platform === 'linux' && process.arch === 'x64') {
    groups.set('checkout-commands', ['bash', 'tests/checkout-commands.sh', command])
    groups.set('eval-terminal', ['bash', 'tests/eval-terminal.sh'])
    groups.set('check-session', [process.execPath, 'tests/build-session.mjs', '--compiler', command, '--native-check'])
  }
  groups.set('test-host', [process.execPath, 'tests/test-host.mjs', ...(values.timings ? ['--timings'] : [])])
  groups.set('component-host', [process.execPath, 'tests/component-host.mjs'])
  groups.set('extension', [process.execPath, 'tests/extension.mjs'])
  groups.set('tcp', [process.execPath, 'tests/tcp.mjs'])
  groups.set('listener', [process.execPath, 'tests/listener.mjs'])
  groups.set('process-host', ['bash', 'tests/process-host.sh'])
  groups.set('capabilities', ['bash', 'tests/capabilities.sh'])
}
for (const name of ['packaging', 'clock', 'paths', 'proposals', 'display', 'files', 'directory', 'arguments', 'option-reachability', 'integer-options', 'decimal-options', 'duration-options', 'text-options', 'choice-options', 'subcommands', 'repeated', 'formats', 'lines', 'environment']) {
  groups.set(name, ['bash', `tests/commands/${name}.sh`, ...(values.native ? ['--native'] : [])])
}

if (values.list) {
  console.log([...groups.keys()].join('\n'))
  process.exit(0)
}
const names = positionals.length ? [...new Set(positionals)] : [...groups.keys()]
for (const name of names) {
  if (!groups.has(name)) {
    console.error(`Unknown command test group '${name}'. See tests/commands.sh --list.`)
    process.exit(2)
  }
}
if (values.mutate) {
  if (!names.includes('effect-model')) {
    console.error('--mutate requires the effect-model group')
    process.exit(2)
  }
  groups.get('effect-model').push('--mutate')
}
const jobs = Number(values.jobs ?? bootstrapJobs())
if (!Number.isSafeInteger(jobs) || jobs < 1) {
  console.error('--jobs requires a positive integer')
  process.exit(2)
}
if (values.native && values.jobs !== undefined) {
  groups.get('test-host').push('--jobs', String(jobs))
  groups.get('check-session')?.push(String(jobs))
  groups.get('build-session').push(String(jobs))
}
delete process.env.DX_COMPILER
const compiler = values.compiler ? resolve(values.compiler) : (await import('../tools/local-compiler.mjs')).localCompiler()
if (!compiler) {
  console.error('Missing compiler seed. Run tools/seed.sh or pass --compiler FILE.wasm.')
  process.exit(1)
}
process.env.DX_COMPILER = compiler
for (const args of groups.values()) {
  const slot = args.indexOf(command)
  if (slot !== -1) args[slot] = compiler
}
const work = mkdtempSync(join(tmpdir(), 'dx-command-suite-'))
const env = {...process.env, DX_CACHE_DIR: join(work, 'cache')}
const start = performance.now()
const elapsed = since => ((performance.now() - since) / 1000).toFixed(2)
// Start the longest command groups early in native runs.
// Timed runs report groups on completion and ordinary runs preserve request order.
const queue = names.map((_, i) => i)
if (jobs > 1 && values.native) {
  const longest = new Set(['local-compiler', 'test-host', 'launcher', 'build-session'])
  const heavy = new Set(['effect-model', 'type-query', 'command-exports', 'files', 'proposals', 'process-host', 'lines',
    'dx-test', 'listener', 'check-session', 'formats', 'component'])
  const priority = name => longest.has(name) ? 2 : Number(heavy.has(name))
  queue.sort((a, b) => priority(names[b]) - priority(names[a]))
}
const results = []
let next = 0

function report(i, {error, stdout, stderr, seconds}) {
  process.stdout.write(stdout)
  process.stderr.write(stderr)
  if (values.timings) console.error(`${names[i]} ${seconds}s`)
  if (error) {
    console.error(`${names[i]} failed (${error.signal ?? error.code})`)
    process.exitCode = 1
  }
}

async function worker() {
  while (next < names.length) {
    const index = queue[next++]
    const [program, ...args] = groups.get(names[index])
    const since = performance.now()
    const result = await new Promise(resolve => {
      execFile(program, args, {cwd: repo, env, maxBuffer: 16 * 1024 * 1024}, (error, stdout, stderr) => {
        resolve({error, stdout, stderr, seconds: elapsed(since)})
      })
    })
    if (values.timings) report(index, result)
    else results[index] = result
  }
}

try {
  // The full bootstrap already compared its adapter with the launcher and the in-memory compiler.
  // A standalone run only builds an adapter for the complete emission suite.
  const emissions = emissionGroups.map(name => name + '-emission')
  let adapter = shared && resolve(shared)
  if (emissions.every(name => names.includes(name))) {
    if (!adapter) {
      adapter = join(work, 'adapter.wasm')
      execFileSync('bash', ['tools/bootstrap.sh', '--module', adapter, env.DX_COMPILER], {cwd: repo, env})
    }
    for (const name of emissions) groups.get(name).push('--adapter', adapter)
  }
  await Promise.all(Array.from({length: Math.min(jobs, names.length)}, worker))
  if (!values.timings) {
    for (const [index, result] of results.entries()) report(index, result)
  }
  if (values.timings) console.error(`total ${elapsed(start)}s`)
  if (!process.exitCode) console.log('dX command checks passed')
} finally {
  rmSync(work, {recursive: true, force: true})
}

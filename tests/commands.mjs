import {emissionGroups} from './emission-group.mjs'
import {standaloneEditGroups} from './session-edits.mjs'
import {execFile, execFileSync, spawnSync} from 'node:child_process'
import {mkdtempSync, rmSync, statSync, writeFileSync} from 'node:fs'
import {availableParallelism, tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {parseArgs} from 'node:util'

const repo = fileURLToPath(new URL('../', import.meta.url))
const {values, positionals} = parseArgs({allowPositionals: true, options: {
  native: {type: 'boolean'}, timings: {type: 'boolean'}, jobs: {type: 'string'},
  list: {type: 'boolean'}, reference: {type: 'boolean'}, compiler: {type: 'string'}, compare: {type: 'string'},
}})
const groups = new Map()
const comparison = values.compare !== undefined
const standalone = !comparison && !values.reference
if ((values.reference && (comparison || values.compiler !== undefined)) ||
    (comparison && (values.compiler !== undefined || values.native))) {
  console.error('Choose one of --reference, --compiler FILE.wasm or --compare FILE.wasm. Comparison excludes --native.')
  process.exit(2)
}
if ((comparison || values.compiler !== undefined) &&
    !statSync(values.compare ?? values.compiler, {throwIfNoEntry: false})?.isFile()) {
  console.error(`${comparison ? '--compare' : '--compiler'} requires a standalone compiler file`)
  process.exit(2)
}
// Resolve the checkout compiler only after listing and argument validation.
const command = Symbol('selected compiler')
if (comparison) {
  // Keep the bootstrap as the default for each independent reference run.
  const candidate = resolve(values.compare)
  for (const name of ['type-query', 'command-exports', 'check-session', 'deps']) {
    groups.set(name, [process.execPath, `tests/${name}.mjs`, '--compiler', candidate, '--cross'])
  }
  groups.set('acceptance', [process.execPath, 'tests/check-session.mjs', '--compare-acceptance', candidate])
} else if (standalone) {
  groups.set('component', [process.execPath, 'tests/component.mjs'])
  groups.set('component-string', [process.execPath, 'tests/component-string.mjs', ...(values.native ? ['--native'] : [])])
  groups.set('effect-model', [process.execPath, 'verify/effect.mjs', '--compiler', command])
  groups.set('list-law', ['bash', 'tests/commands/list-law.sh'])
  groups.set('command-references', [process.execPath, 'tests/command-reachability.mjs', '--references'])
  groups.set('signature-queries', [process.execPath, 'tests/signatures.mjs', '--compiler', command])
  for (const name of emissionGroups) {
    groups.set(name + '-emission', [process.execPath, 'tests/signatures.mjs', '--compiler', command, '--' + name])
  }
  for (const [name, checks] of Object.entries(standaloneEditGroups)) {
    groups.set(name, [process.execPath, 'tests/check-session.mjs', '--compiler', command,
      ...checks.map(check => '--' + check)])
  }
  for (const name of ['script', 'type-query', 'derived-traits', 'packed-view', 'local-compiler', 'launcher', 'build-session', 'source-map', 'arithmetic-map', 'command-exports', 'search', 'select', 'deps', 'git-graph', 'git-libraries']) {
    groups.set(name, [process.execPath, `tests/${name}.mjs`, '--compiler', command])
  }
} else {
  for (const name of ['git-graph', 'git-libraries', 'command-cache', 'build-session', 'run-cache', 'run-compiler', 'command-reachability', 'source-map', 'arithmetic-map', 'check-session', 'type-query', 'signatures', 'self-host']) {
    groups.set(name, [process.execPath, `tests/${name}.mjs`])
  }
  groups.get('signatures').push('--cross')
  for (const name of ['select', 'search']) groups.set(name, [process.execPath, `tests/${name}.mjs`])
}
if (!comparison) {
  for (const name of ['calendar', 'codec', 'command-runner', 'compression', 'http', 'libraries', 'median', 'search-cache', 'source-ranges', 'supervise', 'format-errors', 'test-report', 'tree-tools']) {
    groups.set(name, [process.execPath, `tests/${name}.mjs`])
  }
  groups.set('completion', ['bash', 'tests/completion.bash'])
  for (const name of ['dx-test', 'doc-test']) groups.set(name, [process.execPath, `tests/${name}.mjs`])
  groups.set('run-map', [process.execPath, 'tests/run-map.mjs', ...(values.native ? ['--native'] : [])])
  if (values.native) {
    if (standalone) {
      groups.set('component-host', [process.execPath, 'tests/component-host.mjs'])
    }
    groups.set('extension', [process.execPath, 'tests/extension.mjs'])
    groups.set('tcp', [process.execPath, 'tests/tcp.mjs'])
    groups.set('listener', [process.execPath, 'tests/listener.mjs'])
    groups.set('process-host', ['bash', 'tests/process-host.sh'])
    groups.set('capabilities', ['bash', 'tests/capabilities.sh'])
  }
  for (const name of ['packaging', 'clock', 'paths', 'proposals', 'display', 'files', 'directory', 'arguments', 'option-reachability', 'integer-options', 'decimal-options', 'duration-options', 'text-options', 'choice-options', 'subcommands', 'repeated', 'formats', 'lines', 'environment']) {
    groups.set(name, ['bash', `tests/commands/${name}.sh`, ...(values.native ? ['--native'] : [])])
  }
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
const canLock = standalone || spawnSync('bash', ['-c', 'command -v flock'], {stdio: 'ignore'}).status === 0
const jobs = Number(values.jobs ?? (canLock ? Math.min(4, availableParallelism()) : 1))
if (!Number.isSafeInteger(jobs) || jobs < 1) {
  console.error('--jobs requires a positive integer')
  process.exit(2)
}
if (jobs > 1 && names.length > 1 && !canLock) {
  console.error('Parallel command tests require flock. Use --jobs 1 for a serial run.')
  process.exit(2)
}
const parallelSelfHost = names.length === 1 && names[0] === 'self-host' && jobs > 1 && canLock
if (parallelSelfHost) groups.get('self-host').push('--jobs', String(Math.min(3, jobs)))
if (values.timings && names.includes('self-host')) groups.get('self-host').push('--timings')
if (standalone) {
  delete process.env.DX_MOONBIT
  delete process.env.DX_COMPILER
  const compiler = values.compiler ? resolve(values.compiler) : (await import('../tools/local-compiler.mjs')).localCompiler()
  if (!compiler) {
    console.error('Missing compiler seed. Run node tools/seed.mjs or pass --compiler FILE.wasm.')
    process.exit(1)
  }
  process.env.DX_COMPILER = compiler
  for (const args of groups.values()) {
    const slot = args.indexOf(command)
    if (slot !== -1) args[slot] = compiler
  }
} else {
  await import('./reference.mjs')
}
const work = mkdtempSync(join(tmpdir(), 'dx-command-suite-'))
const env = {...process.env, DX_CACHE_DIR: join(work, 'cache')}
const start = performance.now()
const elapsed = since => ((performance.now() - since) / 1000).toFixed(2)
// Start the longest native builds early.
// Timed runs report groups on completion and ordinary runs preserve request order.
const queue = names.map((_, i) => i)
if (jobs > 1 && values.native) {
  const heavy = new Set(['type-query', 'command-exports', 'files', 'proposals', 'process-host', 'lines'])
  queue.sort((a, b) => Number(heavy.has(names[b])) - Number(heavy.has(names[a])))
}
const libraryGroups = new Set(['git-graph', 'git-libraries', 'libraries'])
let libraryEnv
// These groups edit consumer repositories only.
// Build the CLI and resident checker once, then run each CLI request with its real inputs, caches and Wasm host.
function libraryEnvironment() {
  if (libraryEnv) return libraryEnv
  const build = (...args) => execFileSync('moon', args, {cwd: repo, env, encoding: 'utf8'})
  const driver = build('run', 'src/cmd/dx', '--target', 'wasm-gc', '--release', '--build-only', '--quiet')
  const checker = build('build', 'src/cmd/check_session', '--target', 'wasm-gc', '--release', '--quiet', '--output-json')
  libraryEnv = {...env, DX_TEST_DRIVER: driver, DX_TEST_CHECKER: checker,
    DX_TEST_CLI: JSON.parse(driver).artifacts_path[0]}
  return libraryEnv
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
    // Isolated checkouts exercise build races outside the shared Moon lock.
    const childEnv = ['search-cache', 'run-compiler'].includes(names[index]) ? process.env :
      !standalone && env.DX_TEST_LOCK && libraryGroups.has(names[index]) ? libraryEnvironment() : env
    const since = performance.now()
    const result = await new Promise(resolve => {
      execFile(program, args, {cwd: repo, env: childEnv, maxBuffer: 16 * 1024 * 1024}, (error, stdout, stderr) => {
        resolve({error, stdout, stderr, seconds: elapsed(since)})
      })
    })
    if (values.timings) report(index, result)
    else results[index] = result
  }
}

try {
  // Share one adapter build across the complete emission suite.
  // Focused checks keep the fast command-only path.
  const emissions = emissionGroups.map(name => name + '-emission')
  if (standalone && emissions.every(name => names.includes(name))) {
    const adapter = join(work, 'adapter.wasm')
    execFileSync(process.execPath, ['tools/bootstrap.mjs', '--module', adapter, env.DX_COMPILER], {cwd: repo, env})
    for (const name of emissions) groups.get(name).push('--adapter', adapter)
  }
  if (!standalone && !env.DX_TEST_LOCK && jobs > 1 && (names.length > 1 || parallelSelfHost)) {
    // Concurrent Moon invocations print lock notices into stderr that CLI tests compare byte for byte.
    // Serialize builds, leaving the actual compiler (moonrun), Wasm engines and packaged commands concurrent.
    const moon = spawnSync('bash', ['-c', 'command -v moon'], {encoding: 'utf8'})
    if (moon.status !== 0) throw new Error('moon not found')
    env.DX_TEST_MOON = moon.stdout.trimEnd()
    env.DX_TEST_LOCK = join(work, 'moon.lock')
    // A clean build invokes moon tool embed recursively under that lock.
    writeFileSync(join(work, 'moon'), `#!/bin/sh
if [ -n "$DX_TEST_CLI" ]; then
  case "$*" in
    "run src/cmd/dx --target wasm-gc --release --build-only --quiet") printf '%s' "$DX_TEST_DRIVER"; exit ;;
    "build src/cmd/check_session --target wasm-gc --release --quiet --output-json") printf '%s' "$DX_TEST_CHECKER"; exit ;;
    "run src/cmd/dx --target wasm-gc --release -- "*) shift 6; exec moonrun "$DX_TEST_CLI" -- "$@" ;;
  esac
fi
case "$1" in
  run|build) exec flock "$DX_TEST_LOCK" "$DX_TEST_MOON" "$@" ;;
  *) exec "$DX_TEST_MOON" "$@" ;;
esac
`, {mode: 0o700})
    env.PATH = work + ':' + env.PATH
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

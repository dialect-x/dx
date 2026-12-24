import {bootstrapJobs} from './bootstrap-worker.mjs'
import {commandGroups, emissionGroups} from './command-group.mjs'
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
const wasi = [process.execPath, '--disable-warning=ExperimentalWarning']
function register(name, args) {
  if (groups.has(name)) throw new Error('Duplicate command group ' + name)
  groups.set(name, args)
}
for (const [scope, name, kind, ...fields] of commandGroups) {
  if (!['all', 'native', 'linux-amd64'].includes(scope)) throw new Error('Invalid command scope ' + scope)
  if (scope !== 'all' && !values.native) continue
  if (scope === 'linux-amd64' && (process.platform !== 'linux' || process.arch !== 'x64')) continue
  if (kind === 'script') {
    const [script, flag] = fields
    const args = []
    if (flag === '--exports') args.push(flag, '--compiler', command)
    else if (flag === '--compiler') args.push(flag, command)
    else if (flag === '--check' || (flag === '--native' && values.native)) args.push(flag)
    else if (flag && flag !== '--native') throw new Error('Invalid script option ' + flag)
    register(name, ['bash', script, ...args])
  } else if (kind === 'emit') {
    register(name, [...wasi, 'tests/signatures.mjs', '--compiler', command, '--' + name.slice(0, -'-emission'.length)])
  } else if (kind === 'edit') {
    register(name, [...wasi, 'tests/check-session.mjs', '--compiler', command, ...fields.map(check => '--' + check)])
  } else {
    const prefix = {bash: ['bash'], node: [process.execPath], wasi}[kind]
    if (!prefix) throw new Error('Invalid command runner ' + kind)
    const args = fields.flatMap(field => {
      if (field === '@compiler') return [command]
      if (field === '@native') return values.native ? ['--native'] : []
      if (field === '@timings') return values.timings ? ['--timings'] : []
      return [field]
    })
    register(name, [...prefix, ...args])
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
if (values.jobs !== undefined) groups.get('command-exports').push('--jobs', String(jobs))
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

import {bootstrapJobs, concurrentWasmJobs, runChecks} from './bootstrap-worker.mjs'
import {execFileSync} from 'node:child_process'
import {cliGroups, runFixtures, sharedGroups} from './cli-files.mjs'
import {mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {takeCompiler} from '../tools/standalone.mjs'
import {memoryFixtures, moduleCompiler} from './fixture.mjs'
import {interfaceChecks, interfaceFixture, checkFunctionSections, checkFunctionInterface, checkWasmSections} from './wasm-sections.mjs'
import {checkBinaryEmission} from './binary-emission.mjs'

// Keep the largest recovery group separate and give the other groups a shared reader.
async function checkInterface(work, compile) {
  if (jobs === 1) return checkFunctionInterface(compile, work)
  const checks = {...interfaceChecks}
  delete checks['gc-recovery']
  const selection = adapter ? ['--adapter', adapter] : ['--compiler', selected]
  const child = (name, ...groups) => [name, process.execPath, '--disable-warning=ExperimentalWarning',
    'tests/focused.mjs', '--interface-worker', ...selection, ...groups]
  const tasks = [child('gc', 'gc-recovery')]
  if (jobs > 2) tasks.push(child('other', ...Object.keys(checks)))
  const pending = runChecks(tasks, jobs - 1, {
    work: mkdtempSync(join(work, 'interface-')), cwd: process.cwd(), env: process.env,
  })
  try {
    checkFunctionInterface(compile, work, jobs > 2 ? {} : checks)
  } finally {
    await pending
  }
}

const interfaceDrivers = {
  'wasm-interface': ['wide-recovery', 'start-recovery', 'frequency-recovery'],
  'gc-recovery': [
    'record-recovery', 'array-global-recovery', 'aggregate-recovery', 'catch-recovery',
    'table-recovery', 'reference-recovery', 'cast-recovery', 'name-recovery', 'concrete-recovery',
    'signature-recovery', 'dependency-recovery', 'packed-recovery', 'boxed-recovery', 'private-recovery', 'layout-recovery', 'recursive-recovery', 'numeric-array-recovery', 'function-array-recovery',
    'array-boundary-recovery', 'inheritance-recovery', 'transfer-recovery',
  ],
  'wasm-bodies': ['atomic-recovery', 'simd-recovery'],
  'callback-recovery': [
    'callback-entry-recovery', 'callback-group-recovery', 'callback-subtype-recovery',
    'callback-field-recovery', 'callback-tail-recovery', 'callback-limit-recovery',
  ],
}

let recoveryFixture
// The parent owns the shared drivers even when a child runs the callback reader.
const interfaceWorker = process.argv[2] === '--interface-worker'
// GC continuation execution still needs V8, so keep this driver outside the shared inventory.
const drivers = interfaceWorker ? [] : [...sharedGroups(), 'continuation-recovery']
const groups = {
  ...Object.fromEntries(Object.entries(interfaceChecks).map(([name, check]) => [
    name, (work, compile) => check(compile, recoveryFixture ??= interfaceFixture(compile)),
  ])),
  'wasm-bodies': (work, compile) => checkFunctionSections(compile),
  'wasm-interface': checkInterface,
  'wasm-sections': (work, compile) => {
    checkBinaryEmission(compile, selected, work)
    checkWasmSections(compile, work)
  },
}

const names = process.argv.slice(interfaceWorker ? 3 : 2)
const selected = takeCompiler(names)
const adapter = !selected && names[0] === '--adapter' ? names.splice(0, 2)[1] : null
const requested = names[0] === '--jobs' ? names.splice(0, 2)[1] : undefined
const jobs = bootstrapJobs(requested)
// These groups only need the module compiler and never launch the command themselves.
const available = interfaceWorker ? ['wasm-interface', ...Object.keys(interfaceChecks)]
  : adapter ? [...drivers, ...Object.keys(groups).filter(name => name !== 'wasm-sections')]
  : [...drivers, ...Object.keys(groups), ...cliGroups]
if (selected && !names.length) names.push(...available)
if (names.length === 1 && names[0] === '--list') {
  console.log(available.join('\n'))
} else if (!names.length || names.some(name => !available.includes(name))) {
  console.error('Available WasmGC test groups: ' + available.join(', '))
  process.exitCode = 2
} else {
  const work = mkdtempSync(join(tmpdir(), 'dx-focused-'))
  try {
    let compile
    // Share compiled code across recovery fixtures and give each one a fresh instance.
    if (names.includes('wasm-sections')) {
      for (const name of [
        'active-data', 'integer-data', 'scalar-memory', 'bulk-memory', 'memory-sections', 'memory-access', 'type-sections',
        'import-sections', 'export-sections', 'section-layout',
      ]) if (!names.includes(name)) names.push(name)
    }
    const fullInterface = names.includes('wasm-interface')
    // Keep the raw decoder and round trips in their original focused selections.
    for (const [selection, shared] of Object.entries(interfaceWorker ? {} : interfaceDrivers)) {
      if (!fullInterface && !names.includes(selection)) continue
      for (const name of shared) if (!names.includes(name)) names.push(name)
    }
    const precompile = fullInterface ||
      names.includes('callback-recovery') || names.includes('gc-recovery') ||
      names.includes('wasm-bodies') || names.includes('wasm-sections')
    const included = fullInterface
      ? names.filter(name => Object.hasOwn(interfaceChecks, name))
      : []
    const selection = adapter ? ['--adapter', adapter] : ['--compiler', selected]
    // The reader can occupy three slots when it splits GC and callback work.
    const spare = concurrentWasmJobs(jobs, fullInterface ? 3 : 1)
    // Repeated requests stay in the serial loop because pool directories are keyed by name.
    const parallel = jobs > 1
      ? names.filter(name => drivers.includes(name) && names.indexOf(name) === names.lastIndexOf(name))
      : []
    const tasks = parallel.map(name => [name, 'bash', 'tests/wasm/group.sh', name, ...selection, work])
    const runDrivers = limit => runChecks(tasks, limit, {
      work: mkdtempSync(join(work, 'drivers-')), cwd: process.cwd(), env: process.env, timings: true,
    })
    const pending = tasks.length && spare ? runDrivers(spare) : null
    async function readers() {
      for (const name of names) {
        if (parallel.includes(name) || included.includes(name) || cliGroups.includes(name)) continue
        const start = performance.now()
        if (drivers.includes(name)) {
          execFileSync('bash', ['tests/wasm/group.sh', name, ...selection, work], {stdio: 'inherit'})
        } else {
          compile ??= adapter ? memoryFixtures(adapter).compile : moduleCompiler(work, selected, {precompile})
          if (name === 'wasm-interface' && included.length) {
            console.log('wasm-interface includes ' + included.join(', '))
          }
          await groups[name](work, compile)
        }
        console.log(`${name} passed in ${((performance.now() - start) / 1000).toFixed(1)}s`)
      }
    }
    // Drain both sides before cleaning up their shared compiler and helper builds.
    for (const result of await Promise.allSettled([pending, readers()])) {
      if (result.status === 'rejected') throw result.reason
    }
    // With too few slots to overlap the pools, reuse the whole budget after the reader exits.
    if (tasks.length && !pending) await runDrivers(jobs)
    const cli = cliGroups.filter(name => names.includes(name))
    if (cli.length) await runFixtures(join(work, 'cli'), cli, selected, requested)
  } finally {
    rmSync(work, {recursive: true, force: true})
  }
}

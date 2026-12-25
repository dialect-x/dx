import {execFileSync} from 'node:child_process'
import {bootstrapJobs, runChecks} from './bootstrap-worker.mjs'
import {constants, copyFileSync, mkdirSync, readFileSync, realpathSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {takeCompiler} from '../tools/standalone.mjs'

/** Lists the file-based groups accepted by the focused runner. */
export const cliGroups = readFileSync(new URL('wasm-groups.txt', import.meta.url), 'utf8')
  .trim().split('\n').map(line => line.split(/\s+/))
  .filter(([name, scope]) => scope === 'command' && name.startsWith('cli-'))
  .map(([name]) => name)

/** Maps each focused selection to the shared drivers also run by wasm-interface. */
export const interfaceDrivers = {
  'wasm-bodies': ['atomic-recovery', 'simd-recovery'],
  'callback-recovery': [
    'callback-entry-recovery', 'callback-subtype-recovery', 'callback-tail-recovery', 'callback-limit-recovery',
  ],
}
const interfaceGroups = Object.values(interfaceDrivers).flat()

/** Lists the shared dX groups after validating their entry points. */
export function sharedGroups() {
  const runner = fileURLToPath(new URL('run-wasm.sh', import.meta.url))
  return execFileSync('bash', [runner, '--shared', '--list'], {encoding: 'utf8'}).trimEnd().split('\n')
}

/** Runs file, runtime and ABI checks under a single worker limit. */
export async function runFixtures(work, groups, compiler, requested) {
  const jobs = bootstrapJobs(requested)
  mkdirSync(work, {recursive: true})
  // The launcher resolves symlinks such as /var on macOS before reporting diagnostics.
  work = realpathSync(work)
  // Every job reads the same compiler bytes from a private copy.
  const driver = join(work, 'cli-driver.wasm')
  copyFileSync(compiler, driver, constants.COPYFILE_EXCL)

  // The interface worker already runs these shared recovery groups.
  const drivers = jobs > 1 && groups.includes('runtime') ? sharedGroups().filter(name => !interfaceGroups.includes(name)) : []
  const fixtures = groups.flatMap(group => {
    if (group === 'cli-diagnostics') return [group, 'cli-diagnostics-traits', 'cli-diagnostics-calls', 'cli-diagnostics-patterns']
    // Function interface recovery takes about as long as all other runtime checks together.
    if (group === 'runtime' && jobs > 1) return ['runtime-core', 'runtime-interface']
    return [group]
  })
  // Reserve at most two extra workers for the interface's recovery checks.
  const extra = fixtures.includes('runtime-interface') ? Math.min(2, Math.max(0, jobs - fixtures.length)) : 0
  const checks = fixtures.map(group => {
    const entry = join(work, group)
    if (group.startsWith('cli-') || group === 'continuation-recovery') {
      return [group, 'bash', 'tests/wasm/group.sh', group, '--compiler', driver, work]
    }
    if (group === 'abi') return [group, 'bash', 'tests/run-wasm.sh', '--abi', '--compiler', driver]
    if (group === 'runtime-interface') {
      return [group, process.execPath, '--disable-warning=ExperimentalWarning', 'tests/focused.mjs',
        '--compiler', driver, '--jobs', String(1 + extra), 'wasm-interface']
    }
    if (group === 'runtime' || group === 'runtime-core') {
      const part = group === 'runtime-core' ? ['--core'] : []
      return [group, process.execPath, '--disable-warning=ExperimentalWarning', 'tests/runtime.mjs', entry, '--compiler', driver, ...part]
    }
    throw new Error('Unknown Wasm fixture ' + group)
  })
  for (const name of drivers) checks.push([name, 'bash', 'tests/wasm/group.sh', name, '--compiler', driver, work])
  const cwd = fileURLToPath(new URL('../', import.meta.url))
  await runChecks(checks, jobs - extra, {work, cwd, env: process.env, timings: true})
}

if (import.meta.main) {
  const [work, ...args] = process.argv.slice(2)
  const compiler = takeCompiler(args)
  if (!compiler || !work || args.length > 2 || (args.length && args[0] !== '--full')) {
    throw new Error('Usage: node tests/cli-files.mjs WORK --compiler FILE.wasm [--full [JOBS]]')
  }
  const groups = ['continuation-recovery', ...cliGroups]
  await runFixtures(work, args.length ? ['runtime', 'abi', ...groups] : groups, compiler, args[1])
}

import {bootstrapJobs, runChecks} from './bootstrap-worker.mjs'
import {constants, copyFileSync, mkdirSync, realpathSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {takeCompiler} from '../tools/standalone.mjs'

/** Lists the file-based groups accepted by the focused runner. */
export const cliGroups = ['cli-imports', 'cli-diagnostics', 'cli-recovery', 'cli-array-recovery']

/** Runs file, runtime and ABI checks under a single worker limit. */
export async function runFixtures(work, groups, compiler, requested) {
  const jobs = bootstrapJobs(requested)
  mkdirSync(work, {recursive: true})
  // The launcher resolves symlinks such as /var on macOS before reporting diagnostics.
  work = realpathSync(work)
  // Every job reads the same compiler bytes from a private copy.
  const driver = join(work, 'cli-driver.wasm')
  copyFileSync(compiler, driver, constants.COPYFILE_EXCL)

  const fixtures = groups.flatMap(group => {
    if (group === 'cli-diagnostics') return [group, 'cli-diagnostics-traits', 'cli-diagnostics-calls', 'cli-diagnostics-patterns']
    // Function interface recovery takes about as long as all other runtime checks together.
    if (group === 'runtime' && jobs > 1) return ['runtime-core', 'runtime-interface']
    return [group]
  })
  const checks = fixtures.map(group => {
    const entry = join(work, group)
    if (group === 'abi') return [group, 'bash', 'tests/run-wasm.sh', '--abi', '--compiler', driver]
    if (group === 'runtime-interface') {
      // The interface may use extra slots only when every other fixture has a worker.
      const available = Math.max(1, jobs - fixtures.length + 1)
      return [group, process.execPath, '--disable-warning=ExperimentalWarning', 'tests/focused.mjs',
        '--compiler', driver, '--jobs', String(available), 'wasm-interface']
    }
    if (group === 'runtime' || group === 'runtime-core') {
      const part = group === 'runtime-core' ? ['--core'] : []
      return [group, process.execPath, '--disable-warning=ExperimentalWarning', 'tests/runtime.mjs', entry, '--compiler', driver, ...part]
    }
    const flags = group === 'cli-recovery' ? ['--disable-warning=ExperimentalWarning'] : []
    return [group, process.execPath, ...flags, `tests/${group}.mjs`, entry, driver]
  })
  const cwd = fileURLToPath(new URL('../', import.meta.url))
  await runChecks(checks, jobs, {work, cwd, env: process.env, timings: true})
}

if (import.meta.main) {
  const [work, ...args] = process.argv.slice(2)
  const compiler = takeCompiler(args)
  if (!compiler || !work || args.length > 2 || (args.length && args[0] !== '--full')) {
    throw new Error('Usage: node tests/cli-files.mjs WORK --compiler FILE.wasm [--full [JOBS]]')
  }
  await runFixtures(work, args.length ? ['runtime', 'abi', ...cliGroups] : cliGroups, compiler, args[1])
}

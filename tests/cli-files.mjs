import {execFileSync, spawn} from 'node:child_process'
import {once} from 'node:events'
import {copyFileSync, mkdirSync, realpathSync} from 'node:fs'
import {join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {takeCompiler} from '../tools/standalone.mjs'

export const cliGroups = ['cli-imports', 'cli-diagnostics', 'cli-recovery']

export async function runCliFiles(work, groups = cliGroups, compiler = null) {
  mkdirSync(work, {recursive: true})
  // The launcher resolves symlinks such as /var on macOS before reporting diagnostics.
  work = realpathSync(work)
  // Snapshot one build for this suite.
  // Each invocation still runs the CLI in a fresh process and reads the current fixture files from disk.
  const driver = join(work, 'cli-driver.wasm')
  if (compiler) {
    copyFileSync(compiler, driver)
  } else {
    const {artifacts_path: [artifact]} = JSON.parse(execFileSync('moon',
      ['run', 'src/cmd/dx', '--build-only', '--quiet'], {encoding: 'utf8'}))
    copyFileSync(artifact, driver)
  }

  async function run(group) {
    const name = group.slice(4)
    const start = performance.now()
    const script = fileURLToPath(new URL(`./${group}.mjs`, import.meta.url))
    const child = spawn(process.execPath, [script, join(work, name), driver, ...(compiler ? ['--compiler'] : [])], {stdio: 'inherit'})
    const [code, signal] = await once(child, 'close')
    if (code !== 0) throw new Error(`CLI ${name} failed (${signal ?? code})`)
    console.log(`CLI ${name} passed in ${((performance.now() - start) / 1000).toFixed(1)}s`)
  }

  // Drain the children before the caller removes the shared snapshot.
  const fixtures = groups.flatMap(group => group === 'cli-diagnostics'
    ? [group, 'cli-diagnostics-traits', 'cli-diagnostics-calls', 'cli-diagnostics-patterns']
    : [group])
  const results = await Promise.allSettled(fixtures.map(run))
  const failures = results.filter(result => result.status === 'rejected')
  if (failures.length) {
    throw new AggregateError(failures.map(result => result.reason), 'CLI fixture failures')
  }
}

if (import.meta.main) {
  const [work, ...args] = process.argv.slice(2)
  const compiler = takeCompiler(args)
  if (!work || args.length) throw new Error('Usage: node tests/cli-files.mjs WORK [--compiler FILE.wasm]')
  await runCliFiles(resolve(work), cliGroups, compiler)
}

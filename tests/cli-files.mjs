import {execFileSync, spawn} from 'node:child_process'
import {once} from 'node:events'
import {copyFileSync, mkdirSync} from 'node:fs'
import {join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const work = resolve(process.argv[2])
mkdirSync(work, {recursive: true})
// Snapshot one build for this suite. Each invocation still runs the CLI in
// a fresh process and reads the current fixture files from disk.
const {artifacts_path: [artifact]} = JSON.parse(execFileSync('moon',
  ['run', 'src/cmd/dx', '--build-only', '--quiet'], {encoding: 'utf8'}))
const driver = join(work, 'cli-driver.wasm')
copyFileSync(artifact, driver)

async function run(name) {
  const start = performance.now()
  const script = fileURLToPath(new URL(`./cli-${name}.mjs`, import.meta.url))
  const child = spawn(process.execPath, [script, join(work, name), driver], {stdio: 'inherit'})
  const [code, signal] = await once(child, 'close')
  if (code !== 0) throw new Error(`CLI ${name} failed (${signal ?? code})`)
  console.log(`CLI ${name} passed in ${((performance.now() - start) / 1000).toFixed(1)}s`)
}

// The caller removes the scratch tree on exit. Drain every child even if
// another fixture fails to start or exits before its siblings.
const results = await Promise.allSettled(['imports', 'diagnostics', 'recovery'].map(run))
for (const result of results) {
  if (result.status === 'rejected') {
    console.error(result.reason)
    process.exitCode = 1
  }
}

import {createHash} from 'node:crypto'
import {existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {cacheDir} from './cache-dir.mjs'
import {commandSnapshot, runStandalone, sourceLayout} from './standalone.mjs'

/** Selects a bundled compiler or rebuilds the checkout from its trusted seed. */
export function localCompiler() {
  try {
    return selection()?.compiler
  } catch (error) {
    throw Object.assign(new Error(rebuildError(error)), {exitCode: 1})
  }
}

function rebuildError(error) {
  return 'Could not rebuild the dX compiler with lib/dx.wasm.\n' + error.message
}

function selection() {
  const root = fileURLToPath(new URL('../', import.meta.url))
  const seed = join(root, 'lib/dx.wasm')
  if (!existsSync(seed)) return
  if (!existsSync(join(root, 'tools/bootstrap.mjs'))) return {compiler: seed}
  const entry = join(root, 'compiler/lookup.dx')
  const layout = sourceLayout(entry)
  const {bytes, inputs, compilerHash} = commandSnapshot(seed, entry, layout)
  // Keep a session on one generation even if another command rebuilds after an edit.
  const digest = createHash('sha256').update(bytes).digest('hex')
  const checkout = {seed, inputs, compilerHash, digest, library: layout.library}
  const dir = join(cacheDir, 'dx-compiler-v1')
  const path = join(dir, digest + '.wasm')
  try {
    if (readFileSync(path).equals(bytes)) return {compiler: path, checkout}
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  mkdirSync(dir, {recursive: true})
  const staging = mkdtempSync(join(dir, 'stage-'))
  try {
    const temp = join(staging, 'compiler.wasm')
    writeFileSync(temp, bytes, {flag: 'wx', mode: 0o600})
    renameSync(temp, path)
  } finally {
    rmSync(staging, {recursive: true, force: true})
  }
  return {compiler: path, checkout}
}

// The shell has already checked the entry and seed.
// The rebuilt compiler path is only known here.
function invoke({compiler, checkout}, destination, args) {
  if (destination) {
    const selected = statSync(compiler, {bigint: true})
    const paths = args.includes('--source-map') ? [destination, destination + '.map'] : [destination]
    for (const path of paths) {
      const file = statSync(path, {bigint: true, throwIfNoEntry: false})
      if (file && file.dev === selected.dev && file.ino === selected.ino) {
        console.error('Invalid output path: ' + path)
        process.exitCode = 2
        return
      }
    }
  }
  const [workspace, entry, output, format, option] = args
  return runStandalone(compiler, destination, workspace, entry, output, format, option, checkout)
}

if (import.meta.main) {
  try {
    const selected = selection()
    if (!selected) throw new Error('Missing local seed')
    const [mode, destination, ...args] = process.argv.slice(2)
    if (mode === '--invoke') await invoke(selected, destination, args)
    else console.log(selected.compiler)
  } catch (error) {
    console.error(rebuildError(error))
    process.exitCode = 1
  }
}

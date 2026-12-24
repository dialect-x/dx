import {existsSync, readFileSync, statSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {hash, publish} from './artifact.mjs'
import {cacheDir} from './cache-dir.mjs'
import {commandSnapshot, definitionPath, runStandalone, sourceLayout} from './standalone.mjs'
import {saveProof} from './standalone-cache.mjs'

/** Selects a bundled compiler or rebuilds the checkout from its trusted seed. */
export function localCompiler() {
  return localCommand()?.compiler
}

/** Retains a checkout compiler's verified image and digest for the current invocation. */
export function localCommand(last) {
  try {
    const selected = selection(last)
    if (selected) {
      const {compiler, checkout} = selected
      return {compiler, digest: checkout?.digest, seedDigest: checkout?.compilerHash, bytes: checkout?.bytes, verified: checkout?.verified}
    }
  } catch (error) {
    throw Object.assign(new Error(rebuildError(error)), {exitCode: 1})
  }
}

function rebuildError(error) {
  return 'Could not rebuild the dX compiler with lib/dx.wasm.\n' + error.message
}

function selection(last) {
  const root = fileURLToPath(new URL('../', import.meta.url))
  const seed = join(root, 'lib/dx.wasm')
  if (!existsSync(seed)) return
  if (!existsSync(join(root, 'tools/bootstrap.sh'))) return {compiler: seed}
  const entry = join(root, 'compiler/lookup.dx')
  const layout = sourceLayout(entry)
  const snapshot = commandSnapshot(seed, entry, layout, last)
  const {bytes, inputs, compilerHash, sameCompiler, outputHash, verified} = snapshot
  // Keep a session on one generation even if another command rebuilds after an edit.
  const digest = sameCompiler ? compilerHash : outputHash ?? hash(bytes)
  const checkout = {seed, inputs, compilerHash, digest, bytes, layout, verified}
  const dir = join(cacheDir, 'dx-compiler-v1')
  const path = join(dir, digest + '.wasm')
  try {
    if (readFileSync(path).equals(bytes)) return {compiler: path, checkout}
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  publish(path, bytes, {required: true})
  return {compiler: path, checkout}
}

// Checks, inspections and edited scripts can reuse the verified checkout command.
function saveCompiler(checkout) {
  if (process.platform !== 'linux' || !checkout) return
  const {seed, layout} = checkout
  saveProof('run', seed, layout, checkout, undefined, name => definitionPath(name, layout))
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
  const [workspace, entry, output, format, ...options] = args
  if (entry === '-' || format === 'run' || format === 'module' || (!output && format === 'check')) saveCompiler(checkout)
  return runStandalone(compiler, destination, workspace, entry, output, format, options, checkout)
}

if (import.meta.main) {
  try {
    const selected = selection()
    if (!selected) throw new Error('Missing local seed')
    const [mode, destination, ...args] = process.argv.slice(2)
    if (mode === '--invoke') await invoke(selected, destination, args)
    else {
      if (mode === '--save-run') saveCompiler(selected.checkout)
      console.log(selected.compiler)
    }
  } catch (error) {
    console.error(rebuildError(error))
    process.exitCode = 1
  }
}

import {createHash} from 'node:crypto'
import {existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {cacheDir} from './cache-dir.mjs'
import {commandBytes} from './standalone.mjs'

/** Selects a bundled compiler or rebuilds the checkout from its trusted seed. */
export function localCompiler() {
  const root = fileURLToPath(new URL('../', import.meta.url))
  const seed = join(root, 'lib/dx.wasm')
  if (process.env.DX_MOONBIT === '1' || !existsSync(seed)) return
  if (!existsSync(join(root, 'tools/bootstrap.mjs'))) return seed
  const bytes = commandBytes(seed, join(root, 'compiler/lookup.dx'))
  // Keep a session on one generation even if another command rebuilds after an edit.
  const digest = createHash('sha256').update(bytes).digest('hex')
  const dir = join(cacheDir, 'dx-compiler-v1')
  const path = join(dir, digest + '.wasm')
  try {
    if (readFileSync(path).equals(bytes)) return path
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
  return path
}

if (import.meta.main) {
  try {
    const compiler = localCompiler()
    if (!compiler) throw new Error('Missing local seed')
    console.log(compiler)
  } catch (error) {
    console.error('Could not rebuild the dX compiler with lib/dx.wasm.\n' + error.message)
    process.exitCode = 1
  }
}

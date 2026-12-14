import {createHash, randomUUID} from 'node:crypto'
import {lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {basename, dirname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const cache = fileURLToPath(new URL('../_build/dx-standalone-v1/', import.meta.url))
const hash = bytes => createHash('sha256').update(bytes).digest('hex')

function current(inputs, entry, library, locate) {
  const files = new Map()
  for (const [name, digest] of inputs) {
    if (name.startsWith('/') || name.split('/').includes('..')) return false
    const path = locate(name)
    if (files.has(path)) return false
    files.set(path, digest)
    // A new symlink could leave the directory the compiler was allowed to read.
    if (digest === null) {
      if (lstatSync(path, {throwIfNoEntry: false})) return false
    } else if (realpathSync(path) !== path || !lstatSync(path).isFile() || hash(readFileSync(path)) !== digest) {
      return false
    }
  }
  if (!files.get(entry)) return false
  return !library || (files.has(join(dirname(entry), 'dx.lock')) && !!files.get(join(dirname(entry), 'dx.lib')))
}

function load(path, key, entry, library, locate) {
  try {
    const {digest, command} = JSON.parse(readFileSync(path, 'utf8'))
    if (command.key !== key || hash(JSON.stringify(command)) !== digest) return
    if (current(command.inputs, entry, library, locate)) return Buffer.from(command.wasm, 'base64')
  } catch {
    // A missing source or unreadable record needs a fresh compiler diagnostic.
  }
}

function save(path, command) {
  const temp = path + '.' + randomUUID()
  try {
    mkdirSync(cache, {recursive: true})
    const digest = hash(JSON.stringify(command))
    writeFileSync(temp, JSON.stringify({digest, command}), {flag: 'wx', mode: 0o600})
    renameSync(temp, path)
  } catch {
    // Compilation also works in a read-only installation.
    try { rmSync(temp, {force: true}) } catch {}
  }
}

/** Reuses only command bytes compiled from the selected compiler and current source snapshots. */
export function cachedCommand(compiler, entry, layout, locate, build) {
  entry = join(realpathSync(dirname(resolve(entry))), basename(entry))
  const binary = readFileSync(compiler)
  const key = hash(JSON.stringify([hash(binary), layout]))
  const path = join(cache, hash(entry) + '.json')
  const hit = load(path, key, entry, layout.library, locate)
  if (hit) return hit

  // Compile with the bytes that identified this request even if another build replaces the seed.
  const work = mkdtempSync(join(tmpdir(), 'dx seed-'))
  try {
    const seed = join(work, 'compiler.wasm')
    writeFileSync(seed, binary, {flag: 'wx'})
    const {inputs, wasm} = JSON.parse(build(seed))
    const bytes = Buffer.from(wasm, 'base64')
    save(path, {key, inputs, wasm})
    return bytes
  } finally {
    rmSync(work, {recursive: true, force: true})
  }
}

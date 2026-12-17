import {createHash} from 'node:crypto'
import {lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {basename, dirname, join, resolve} from 'node:path'
import {cacheDir} from './cache-dir.mjs'
import {encodeArtifact, publish, readArtifact} from './artifact.mjs'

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
    const artifact = readArtifact(path)
    if (!artifact || artifact.metadata.key !== key) return
    const {inputs} = artifact.metadata
    if (current(inputs, entry, library, locate)) return {bytes: artifact.bytes, inputs}
  } catch {
    // A missing source or unreadable record needs a fresh compiler diagnostic.
  }
}

/** Reuses only Wasm bytes compiled from the selected compiler and current source snapshots. */
export function cachedWasm(compiler, entry, layout, query, names, locate, build) {
  entry = join(realpathSync(dirname(resolve(entry))), basename(entry))
  const binary = readFileSync(compiler)
  const compilerHash = hash(binary)
  const key = hash(JSON.stringify([compilerHash, layout, query, names]))
  // Several tools can request different exports from the same file.
  const path = query === 'build'
    ? join(cacheDir, 'dx-standalone-v2', hash(entry) + '.bin')
    : join(cacheDir, 'dx-modules-v2', hash(JSON.stringify([entry, query, names])) + '.bin')
  const hit = load(path, key, entry, layout.library, locate)
  if (hit) return {...hit, compilerHash}

  // Compile with the bytes that identified this request even if another build replaces the seed.
  const work = mkdtempSync(join(tmpdir(), 'dx seed-'))
  try {
    const seed = join(work, 'compiler.wasm')
    writeFileSync(seed, binary, {flag: 'wx'})
    const {inputs, wasm} = JSON.parse(build(seed))
    const bytes = Buffer.from(wasm, 'base64')
    publish(path, encodeArtifact({key, inputs}, bytes))
    return {bytes, inputs, compilerHash}
  } finally {
    rmSync(work, {recursive: true, force: true})
  }
}

/** Publishes a validated plain command and its ordered SHA-256 checks for the Linux launcher. */
export function saveRun(compiler, layout, {bytes, compilerHash, inputs}, checkout, locate) {
  if (layout.library || layout.file.includes('/') || inputs[0]?.[0] !== layout.file) return
  if (inputs.some(([name]) => name.includes('/') && !name.startsWith('std/'))) return
  const entry = locate(layout.file)
  const paths = new Map(inputs)
  if (checkout) {
    // Bind a checkout run to the seed and every source used to rebuild the actual compiler.
    if (checkout.digest !== compilerHash || checkout.library || checkout.inputs[0]?.[0] !== 'lookup.dx') return
    compiler = checkout.seed
    compilerHash = checkout.compilerHash
    for (const [name, digest] of checkout.inputs) {
      const key = name.startsWith('std/') ? name : 'compiler/' + name
      if (paths.has(key) && paths.get(key) !== digest) return
      paths.set(key, digest)
    }
  }
  const base = join(cacheDir, 'dx-run-v1', hash(entry) + (checkout ? '.local' : ''))
  // Match the exact output of sha256sum on the private copy, selected compiler and sources.
  let sums = hash(bytes) + '  -\n' + compilerHash + '  ' + resolve(compiler) + '\n'
  for (const [name, digest] of paths) {
    if (!digest || (name !== layout.file && !/^(?:(?:std|compiler)\/)?[a-zA-Z0-9_-]+(?:\.dx)?$/.test(name))) return
    sums += digest + '  ' + locate(name) + '\n'
  }
  const index = [hash(sums), ...Array.from(paths.keys()).slice(1)].join('\n') + '\n'
  publish(base + '.wasm', bytes)
  publish(base + '.inputs', index)
}

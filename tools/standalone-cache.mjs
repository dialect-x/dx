import {existsSync, lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {basename, dirname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {cacheDir} from './cache-dir.mjs'
import {comparisonBuffer, encodeArtifact, hash, publish, readArtifact, readCompiler} from './artifact.mjs'

const bundled = fileURLToPath(new URL('../lib/dx.wasm', import.meta.url))

// Resolve directory aliases such as /var on macOS without changing the leaf name.
function withPhysicalParent(path) {
  return join(realpathSync(dirname(resolve(path))), basename(path))
}

// A session's first verified read needs storage independent of the reusable scratch buffer.
const snapshot = {buffer: Buffer.alloc}

function current(inputs, entry, library, locate, saved) {
  const files = new Map()
  const reader = comparisonBuffer()
  for (const [name, digest] of inputs) {
    if (name.startsWith('/') || name.split('/').includes('..')) return false
    const path = locate(name)
    if (files.has(path)) return false
    files.set(path, digest)
    // A new symlink could leave the directory the compiler was allowed to read.
    if (digest === null) {
      if (lstatSync(path, {throwIfNoEntry: false})) return false
    } else {
      // The volume can preserve a different spelling of the final filename.
      // Require a canonical parent and reject links at the leaf before reading it.
      const resolved = realpathSync.native(path)
      if (resolved !== path && dirname(resolved) !== dirname(path)) return false
      if (!lstatSync(path).isFile()) return false
      const previous = saved?.sources.get(digest)
      const bytes = readFileSync(path, saved && !previous ? snapshot : reader)
      if (previous ? !previous.equals(bytes) : hash(bytes) !== digest) return false
      if (saved && !previous && bytes.buffer.byteLength <= saved.remaining) {
        saved.sources.set(digest, bytes)
        saved.remaining -= bytes.buffer.byteLength
      }
    }
  }
  if (!files.get(entry)) return false
  return !library || (files.has(join(dirname(entry), 'dx.lock')) && !!files.get(join(dirname(entry), 'lib.dx')))
}

function load(path, key, entry, layout, locate, seed, last) {
  try {
    const artifact = readArtifact(path, last)
    if (!artifact) return
    let retained
    if (last) {
      // A different seed or a different command record replaces the entire set of verified inputs.
      const remaining = last.remaining - last.record.buffer.byteLength
      if (remaining < 0) last.record = last.artifact = undefined
      else retained = artifact.verified ??= {remaining, sources: new Map()}
    }
    const {inputs, hosts, key: saved} = artifact.metadata
    // Only byte-identical self-builds omit the payload and refer to the seed hashed into this key.
    const fixed = seed !== null && artifact.bytes.length === 0
    if (saved !== (fixed ? 'seed:' + key : key)) return
    // Wasmtime must be able to open the standard directory even for a project without standard imports.
    if (statSync(layout.standard).isDirectory() && current(inputs, entry, layout.library, locate, retained)) {
      if (retained && !fixed) artifact.outputHash ??= hash(artifact.bytes)
      const bytes = fixed ? seed : artifact.bytes
      return {bytes, inputs, hosts, outputHash: artifact.outputHash, verified: retained?.sources}
    }
  } catch {
    // A missing source or unreadable record needs a fresh compiler diagnostic.
  }
}

// A native bootstrap may have published only the launcher's ordered input proof.
// Read it on a compiler cache miss and bind the exact bytes to the current seed and source paths.
function checkoutProof(compilerHash, entry, layout, locate) {
  try {
    const base = join(cacheDir, 'dx-run-v1', hash(entry))
    if (!lstatSync(base + '.inputs').isFile() || !lstatSync(base + '.wasm').isFile() ||
        !statSync(layout.standard).isDirectory()) return
    const [proof, ...names] = readFileSync(base + '.inputs', 'utf8').split('\n')
    if (names.pop() !== '' || !/^[0-9a-f]{64}$/.test(proof)) return
    const bytes = readFileSync(base + '.wasm')
    const inputs = []
    const reader = comparisonBuffer()
    let sums = hash(bytes) + '  -\n' + compilerHash + '  ' + bundled + '\n'
    for (const name of [layout.file, ...names]) {
      if (!/^(std\/)?[a-zA-Z0-9_-]+\.dx$/.test(name)) return
      const path = locate(name)
      if (!lstatSync(path).isFile() || realpathSync.native(path) !== path) return
      const digest = hash(readFileSync(path, reader))
      inputs.push([name, digest])
      sums += digest + '  ' + path + '\n'
    }
    if (proof === hash(sums)) return {bytes, inputs}
  } catch {
    // A missing or superseded snapshot needs the usual compiler lookup.
  }
}

/**
 * Reuses only successful checks and builds from the selected compiler and current source snapshots.
 * Without a compiler callback a miss returns a function to accept the corresponding batch report.
 * A read-only lookup exits before hashing the compiler when both module slots are absent.
 */
export function cachedCompilation(compiler, entry, layout, query, names, locate, compile, checkout, last, reuseOnly = false) {
  entry = withPhysicalParent(entry)
  // Several tools can request different exports from the same file.
  const base = query === 'build'
    ? join(cacheDir, 'dx-standalone-v2', hash(entry))
    : join(cacheDir, 'dx-modules-v2', hash(JSON.stringify([entry, query, names])))
  // Formatting and repair use the bundled seed even while the checkout compiler changes.
  // Keep both modules and share a hit when compiler bytes and all inputs agree.
  const slots = query !== 'module' ? ['.bin']
    : resolve(compiler) === bundled || (basename(compiler) === 'dx.wasm' && withPhysicalParent(compiler) === bundled)
      ? ['.seed.bin', '.bin'] : ['.bin', '.seed.bin']
  if (reuseOnly && !slots.some(suffix => existsSync(base + suffix))) return
  // Checkout selection already fixed this generation, including the bytes to stage on a miss.
  const {bytes: binary, digest: compilerHash} = checkout ?? readCompiler(compiler, last)
  const key = hash(JSON.stringify([compilerHash, layout, query, names]))
  for (const suffix of slots) {
    const hit = load(base + suffix, key, entry, layout, locate, query === 'build' ? binary : null, last?.input)
    // A self-hosted build can reproduce the seed exactly.
    if (hit) return {...hit, compilerHash, sameCompiler: binary?.equals(hit.bytes) ?? false}
  }

  function accept(report) {
    // An older seed can check the file without supplying a reusable snapshot.
    if (query === 'check' && report === undefined) return
    const {inputs, wasm, diagnostic, hosts} = JSON.parse(report)
    if (diagnostic !== undefined) throw new Error(diagnostic)
    const bytes = query === 'check' ? Buffer.alloc(0) : Buffer.from(wasm, 'base64')
    return store(bytes, inputs, hosts)
  }
  function store(bytes, inputs, hosts) {
    const sameCompiler = query === 'build' && bytes.equals(binary)
    // Older readers miss on the distinct key instead of interpreting an empty command.
    const record = sameCompiler
      ? encodeArtifact({key: 'seed:' + key, inputs, hosts}, Buffer.alloc(0))
      : encodeArtifact({key, inputs, hosts}, bytes)
    publish(base + slots[0], record)
    return {bytes, inputs, compilerHash, hosts, sameCompiler}
  }
  if (reuseOnly) return
  if (process.platform === 'linux' && query === 'build' && compiler === bundled && !layout.library &&
      entry === fileURLToPath(new URL('../compiler/lookup.dx', import.meta.url))) {
    const proof = checkoutProof(compilerHash, entry, layout, locate)
    if (proof) return store(proof.bytes, proof.inputs)
  }
  if (!compile) return {accept}
  const {seed, close, fail} = stageCompiler(compiler, binary)
  try {
    return accept(compile(seed))
  } catch (error) {
    fail(error)
  } finally {
    close()
  }
}

/** Stages the exact compiler bytes used to identify one or more cache misses. */
export function stageCompiler(compiler, binary) {
  const work = mkdtempSync(join(tmpdir(), 'dx seed-'))
  const seed = join(work, 'compiler.wasm')
  const close = () => rmSync(work, {recursive: true, force: true})
  function fail(error) {
    // Wasmtime can name the staged file when the selected compiler itself is invalid.
    if (error.message?.includes(seed)) error.message = error.message.replaceAll(seed, () => resolve(compiler))
    throw error
  }
  try {
    writeFileSync(seed, binary, {flag: 'wx'})
    return {seed, close, fail}
  } catch (error) {
    close()
    fail(error)
  }
}

/** Publishes the ordered SHA-256 checks for a successful loose check, command or module on Linux. */
export function saveProof(mode, compiler, layout, {bytes, compilerHash, inputs}, checkout, locate) {
  if (layout.library || inputs[0]?.[0] !== layout.file) return
  if (layout.file.includes('/') &&
      (mode !== 'check' || layout.root !== layout.standard || !/^std\/[^/]+\.dx$/.test(layout.file))) return
  const local = /^(?!(?:std|compiler)\/)(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.(?:dx|json|csv)$/
  if (inputs.some(([name]) => name.includes('/') && !name.startsWith('std/') && !local.test(name))) return
  const entry = locate(layout.file)
  const paths = new Map(inputs)
  if (checkout) {
    // Bind a checkout proof to the seed and every source used to rebuild the actual compiler.
    if (checkout.digest !== compilerHash || checkout.layout.library || checkout.inputs[0]?.[0] !== 'lookup.dx') return
    compiler = checkout.seed
    compilerHash = checkout.compilerHash
    for (const [name, digest] of checkout.inputs) {
      const key = name.startsWith('std/') ? name : 'compiler/' + name
      if (paths.has(key) && paths.get(key) !== digest) return
      paths.set(key, digest)
    }
  }
  const key = hash(entry)
  const base = join(cacheDir, 'dx-' + mode + '-v1', key + (checkout ? '.local' : ''))
  // The first sha256sum input is either the private command or the standard directory here-string.
  let sums = hash(mode === 'check' ? layout.standard + '\n' : bytes) + '  -\n' + compilerHash + '  ' + resolve(compiler) + '\n'
  const source = /^(?:(?:std|compiler)\/)?[a-zA-Z0-9_-]+(?:\.dx)?$/
  for (const [name, digest] of paths) {
    if (!digest || (name !== layout.file && !source.test(name) && !local.test(name))) return
    sums += digest + '  ' + locate(name) + '\n'
  }
  const index = [hash(sums), ...Array.from(paths.keys()).slice(1)].join('\n') + '\n'
  if (mode !== 'check') publish(base + '.wasm', bytes)
  publish(base + '.inputs', index)
  // The hint selects a candidate and never replaces verification of its bytes and ordered inputs.
  if (process.platform !== 'linux') return
  const tool = ['preview.dx', 'select.dx', 'search.dx'].includes(layout.file) &&
    entry === fileURLToPath(new URL(layout.file, import.meta.url))
  const lookup = entry === fileURLToPath(new URL('../compiler/lookup.dx', import.meta.url))
  if ((mode === 'run' && (tool || lookup)) || (mode === 'check' && checkout)) {
    publish(join(dirname(base), basename(entry) + '.key'), key + ' ' + entry + '\n')
  }
}

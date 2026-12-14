// Plain Wasm builds can cache direct bytes or fallback WAT.
// Other modes share mapped WAT.
import {execFileSync} from 'node:child_process'
import {createHash, randomUUID} from 'node:crypto'
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {cacheDir} from './cache-dir.mjs'

import {stripTrapMarkers} from './trap-markers.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const [entry, work, mapFlag, build, mode] = process.argv.slice(2)
const preferBinary = !mapFlag && mode === 'wasm'
const dir = join(cacheDir, 'dx-commands-v1')
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const cacheFile = join(dir, hash(entry) + (preferBinary ? '.build.json' : '.json'))
const options = {cwd: root, stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 256 * 1024 * 1024}

function loadRecord(compiler) {
  try {
    const record = JSON.parse(readFileSync(cacheFile, 'utf8'))
    if (record.compiler === compiler && Object.hasOwn(record.inputs, entry)) return record
  } catch {
    // The first build and unreadable records have no reusable work.
  }
}

function current(record) {
  try {
    if (preferBinary ? !['wasm', 'fallback'].includes(record.kind) : record.kind !== 'wat') return false
    const payload = record.kind === 'wasm' ? record.wasm : record.wat
    return typeof payload === 'string' && Object.entries(record.inputs).every(([path, digest]) => digest === null ? !existsSync(path) : hash(readFileSync(path)) === digest) &&
      hash(payload) === record.digest && (!mapFlag || hash(JSON.stringify(record.mapping)) === record.mappingDigest)
  } catch {
    return false
  }
}

function compile() {
  const {artifacts_path: [artifact]} = JSON.parse(build ?? execFileSync('moon', ['run', 'src/cmd/dx', '--target', 'wasm-gc', '--release', '--build-only', '--quiet'], options))
  const binary = readFileSync(artifact)
  const compiler = hash(binary)
  const record = loadRecord(compiler)
  if (record && current(record)) return record
  // Run the exact compiler whose bytes identify the cached checks, even if another process rebuilds the checkout after the lookup.
  const executable = join(work, 'compiler.wasm')
  writeFileSync(executable, binary)
  const args = [executable, '--', preferBinary ? '--command-binary-inputs' : '--command-inputs', entry]
  if (typeof record?.snapshot === 'string' && hash(record.snapshot) === record.snapshotDigest) {
    const previous = join(work, 'generic-checks.json')
    writeFileSync(previous, record.snapshot)
    args.push(previous)
  }
  const [output, sources, checks, bodies] = JSON.parse(execFileSync('moonrun', args, options))
  const artifactOutput = preferBinary && output.startsWith('wasm:')
    ? {kind: 'wasm', wasm: output.slice(5), digest: hash(output.slice(5))}
    : {kind: preferBinary ? 'fallback' : 'wat', wat: output, digest: hash(output)}
  // Resolve each offset against the exact revision read by the compiler.
  const lineStarts = new Map()
  const mapping = bodies.map(([ordinal, path, offset]) => {
    let starts = lineStarts.get(path)
    if (!starts) {
      starts = [0]
      for (const match of sources[path].matchAll(/\r\n|[\r\n]/g)) {
        starts.push(match.index + match[0].length)
      }
      lineStarts.set(path, starts)
    }
    let low = 0, high = starts.length
    while (low + 1 < high) {
      const middle = Math.floor((low + high) / 2)
      if (starts[middle] <= offset) low = middle
      else high = middle
    }
    return [ordinal, path, low, offset - starts[low]]
  })
  const snapshot = JSON.stringify(checks)
  const inputs = Object.fromEntries(Object.entries(sources).map(([path, content]) => [path, content === null ? null : hash(content)]))
  const temp = cacheFile + '.' + randomUUID()
  try {
    // Avoid replacing a newer compiler’s entry with an older result.
    if (hash(readFileSync(artifact)) === compiler) {
      mkdirSync(dir, {recursive: true})
      writeFileSync(temp, JSON.stringify({compiler, inputs, ...artifactOutput, mapping, mappingDigest: hash(JSON.stringify(mapping)), snapshot, snapshotDigest: hash(snapshot)}), {mode: 0o600})
      renameSync(temp, cacheFile)
    }
  } catch {
    // Cache storage is optional.
    // The compiler output is already available.
    try { rmSync(temp, {force: true}) } catch { /* The directory may be read-only. */ }
  }
  return {...artifactOutput, mapping, compiler}
}

try {
  const compiled = compile()
  if (mapFlag) {
    if (!compiled.mapping.length) throw new Error('Could not locate any command functions for the source map')
    writeFileSync(join(work, 'mapping.json'), JSON.stringify({mapping: compiled.mapping, compiler: compiled.compiler}))
  }
  if (compiled.kind === 'wasm') {
    writeFileSync(join(work, 'command.wasm'), Buffer.from(compiled.wasm, 'base64'))
  } else {
    const wat = mapFlag ? compiled.wat : stripTrapMarkers(compiled.wat)
    process.stdout.write(wat + '\n')
  }
} catch (error) {
  // moonrun's WasmGC console can route compiler diagnostics to stdout.
  if (error.status && error.stdout?.length) process.stderr.write(error.stdout)
  if (!Number.isInteger(error.status)) console.error(error.message)
  process.exitCode = error.status || 1
}

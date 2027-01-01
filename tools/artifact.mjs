import {createHash, hash as checksum, randomUUID} from 'node:crypto'
import {chmodSync, closeSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs'
import {dirname} from 'node:path'

const digestSize = 32

/** Returns the SHA-256 identity of a source, compiler or cache key. */
export const hash = data => checksum('sha256', data)

/**
 * Supplies reusable storage for synchronous file comparisons.
 * Each readFileSync result must be consumed before the next read.
 */
export function comparisonBuffer() {
  let scratch
  return {buffer(size) {
    if (!scratch || scratch.length < size) scratch = Buffer.allocUnsafe(size)
    return scratch
  }}
}

/**
 * Reads the selected compiler anew and reuses its digest only for byte-identical contents.
 * Keep a session slot private and treat its bytes as read-only.
 */
export function readCompiler(path, last) {
  const bytes = readFileSync(path)
  if (last?.input?.bytes.equals(bytes)) return last.input
  const current = {bytes, digest: hash(bytes)}
  // One session can retain up to 8 MiB of seed, command record and verified source bytes together.
  if (last) {
    current.remaining = 8 * 1024 ** 2 - bytes.buffer.byteLength
    last.input = current.remaining >= 0 ? current : undefined
  }
  return current
}

/** Encodes one JSON line and the raw Wasm payload under a single SHA-256 digest. */
export function encodeArtifact(metadata, bytes) {
  const header = Buffer.from(JSON.stringify(metadata) + '\n')
  const digest = createHash('sha256').update(header).update(bytes).digest()
  return Buffer.concat([digest, header, bytes])
}

/**
 * Returns verified metadata and payload or undefined on a missing or damaged cache entry.
 * A private slot can reuse the last byte-identical record.
 * Treat its metadata and payload as read-only when sharing a slot.
 */
export function readArtifact(path, last) {
  try {
    const record = readFileSync(path)
    const saved = last?.record?.equals(record) ? last.artifact : undefined
    if (saved?.bytes) return saved
    const end = record.indexOf(10, digestSize)
    if (end < 0) return
    const digest = checksum('sha256', record.subarray(digestSize), 'buffer')
    if (!digest.equals(record.subarray(0, digestSize))) return
    // A publisher can retain decoded code and leave the metadata to the first verified read.
    const artifact = saved ?? {}
    artifact.metadata = JSON.parse(record.toString('utf8', digestSize, end))
    artifact.bytes = record.subarray(end + 1)
    if (last) Object.assign(last, {record, artifact})
    return artifact
  } catch {
    return undefined
  }
}

/** Replaces an output by atomic rename and keeps the permission bits of an existing file. */
export function replaceOutput(file, output) {
  const previous = lstatSync(output, {throwIfNoEntry: false})
  if (previous?.isFile()) chmodSync(file, previous.mode & 0o777)
  renameSync(file, output)
}

/**
 * Publishes a private cache file by atomic rename and surfaces errors for required outputs.
 * Returns true only after the rename succeeds.
 */
export function publish(path, contents, {required = false} = {}) {
  const temp = path + '.' + randomUUID()
  let owned = false
  try {
    mkdirSync(dirname(path), {recursive: true})
    const fd = openSync(temp, 'wx', 0o600)
    owned = true
    try { writeFileSync(fd, contents) } finally { closeSync(fd) }
    renameSync(temp, path)
    return true
  } catch (error) {
    if (owned) {
      try { rmSync(temp, {force: true}) } catch {}
    }
    if (required) throw error
  }
}

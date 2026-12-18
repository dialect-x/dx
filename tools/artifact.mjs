import {createHash, hash as checksum, randomUUID} from 'node:crypto'
import {closeSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs'
import {dirname} from 'node:path'

const digestSize = 32

/** Returns the SHA-256 identity of a source, compiler or cache key. */
export const hash = data => checksum('sha256', data)

/** Encodes one JSON line and the raw Wasm payload under a single SHA-256 digest. */
export function encodeArtifact(metadata, bytes) {
  const header = Buffer.from(JSON.stringify(metadata) + '\n')
  const digest = createHash('sha256').update(header).update(bytes).digest()
  return Buffer.concat([digest, header, bytes])
}

/** Returns the verified metadata and payload or undefined on a missing or damaged cache entry. */
export function readArtifact(path) {
  try {
    const record = readFileSync(path)
    const end = record.indexOf(10, digestSize)
    if (end < 0) return
    const digest = checksum('sha256', record.subarray(digestSize), 'buffer')
    if (!digest.equals(record.subarray(0, digestSize))) return
    return {metadata: JSON.parse(record.toString('utf8', digestSize, end)), bytes: record.subarray(end + 1)}
  } catch {
    return undefined
  }
}

/** Publishes a private cache file by atomic rename and surfaces errors for required outputs. */
export function publish(path, contents, {required = false} = {}) {
  const temp = path + '.' + randomUUID()
  let owned = false
  try {
    mkdirSync(dirname(path), {recursive: true})
    const fd = openSync(temp, 'wx', 0o600)
    owned = true
    try { writeFileSync(fd, contents) } finally { closeSync(fd) }
    renameSync(temp, path)
  } catch (error) {
    if (owned) {
      try { rmSync(temp, {force: true}) } catch {}
    }
    if (required) throw error
  }
}

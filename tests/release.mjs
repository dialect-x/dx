import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {latestSeed} from '../tools/seed.mjs'

// Exercise the download path against the candidate before the first release exists.
const dir = process.argv[2]
const seed = readFileSync(join(dir, 'dx.wasm'))
const hash = readFileSync(join(dir, 'dx.wasm.sha256'), 'utf8')
const url = 'https://github.com/mirek/dx/releases/latest/download/dx.wasm'
function assets(binary, checksum) {
  return async path => {
    assert.ok(path === url || path === url + '.sha256')
    const body = path === url ? binary : checksum
    return body === null ? new Response(null, {status: 404}) : new Response(body)
  }
}
assert.deepEqual(await latestSeed(assets(seed, hash)), seed)
await assert.rejects(latestSeed(assets(null, hash)), /HTTP 404/)
await assert.rejects(latestSeed(assets(seed, null)), /HTTP 404/)
await assert.rejects(latestSeed(assets(seed.subarray(1), hash)), /checksum mismatch/)
await assert.rejects(latestSeed(assets(seed, hash.replace('dx.wasm', 'other.wasm'))), /checksum mismatch/)

import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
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

// Reject invalid release destinations before starting a build.
const bootstrap = fileURLToPath(new URL('./bootstrap.mjs', import.meta.url))
const existing = join(dir, 'dx.wasm')
function rejectOutput(args, message) {
  const result = spawnSync(process.execPath, [bootstrap, 'missing.wasm', ...args], {encoding: 'utf8'})
  assert.equal(result.status, 1)
  assert.match(result.stderr, message)
}
rejectOutput(['--save-command', existing], /Output already exists/)
rejectOutput(['--save-command', existing, '--keep-adapter', dir + '/./dx.wasm'], /distinct command and adapter/)
rejectOutput(['--commands-only', '--save-command', existing], /Usage:/)
assert.deepEqual(readFileSync(existing), seed)

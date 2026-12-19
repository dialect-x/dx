import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {latestSeed, pinnedSeed} from '../tools/seed.mjs'

// Exercise the moving release channel with a candidate before publication.
const dir = process.argv[2]
const seed = readFileSync(join(dir, 'dx.wasm'))
const hash = readFileSync(join(dir, 'dx.wasm.sha256'), 'utf8')
const url = 'https://github.com/dialect-x/dx/releases/latest/download/dx.wasm'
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

// A pinned build trusts the checkout's digest even if a server also offers a checksum.
const pinned = async path => {
  assert.match(path, /^https:\/\/github\.com\/dialect-x\/dx\/releases\/download\/v\d+\.\d+\.\d+\/dx\.wasm$/)
  return new Response('wrong command')
}
await assert.rejects(pinnedSeed(pinned), /checksum mismatch/)
await assert.rejects(pinnedSeed(async () => new Response(null, {status: 404})), /HTTP 404/)

// Reject invalid release destinations before starting a build.
const bootstrap = fileURLToPath(new URL('./bootstrap.mjs', import.meta.url))
const existing = join(dir, 'dx.wasm')
const installer = fileURLToPath(new URL('../tools/seed.mjs', import.meta.url))
const conflict = spawnSync(process.execPath, [installer, existing], {encoding: 'utf8'})
assert.equal(conflict.status, 1)
assert.match(conflict.stderr, /Output already exists/)
function rejectOutput(args, message) {
  const result = spawnSync(process.execPath, [bootstrap, 'missing.wasm', ...args], {encoding: 'utf8'})
  assert.equal(result.status, 1)
  assert.match(result.stderr, message)
}
rejectOutput(['--save-command', existing], /Output already exists/)
rejectOutput(['--save-command', existing, '--keep-adapter', dir + '/./dx.wasm'], /distinct command and adapter/)
rejectOutput(['--commands-only', '--save-command', existing], /Usage:/)
rejectOutput(['--commands-only', '--native-wasm'], /Usage:/)
rejectOutput(['--native', '--native-wasm'], /Usage:/)
rejectOutput(['--mutate'], /Usage:/)
rejectOutput(['--native-wasm', '--mutate'], /Usage:/)
rejectOutput(['--native', '--shared-adapter', existing], /Usage:/)
rejectOutput(['--commands-only', '--shared-adapter', ''], /Usage:/)
assert.deepEqual(readFileSync(existing), seed)

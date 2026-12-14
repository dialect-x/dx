import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdtempSync, rmSync} from 'node:fs'
import {homedir, tmpdir} from 'node:os'
import {join, resolve} from 'node:path'

const work = mkdtempSync(join(tmpdir(), 'dx viewport '))
const sdk = process.env.WASMTIME_C_API || join(process.env.XDG_DATA_HOME || join(homedir(), '.local/share'), 'dx/wasmtime-v48.0.11')
const host = join(work, 'viewport')
const guest = join(work, 'widget.wasm')

function invoke(args, expected) {
  const result = spawnSync(host, args.map(String), {
    encoding: 'utf8', timeout: 10000, env: {...process.env, WIDTH: '800'},
  })
  if (result.error) throw result.error
  if (expected instanceof RegExp) {
    assert.equal(result.status, 1, result.stderr)
    assert.match(result.stderr, expected)
    assert.equal(result.stdout, '')
  } else {
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stdout, expected + '\n')
  }
}

try {
  execFileSync(process.env.CC || 'cc', ['-O2', '-Wall', '-Wextra', '-Werror',
    '-I' + join(sdk, 'include'), 'host/viewport.c', join(sdk, 'lib/libwasmtime.so'),
    '-Wl,-rpath,' + join(sdk, 'lib'), '-o', host])
  execFileSync(resolve('dx'), ['build', '--workspace', resolve('.'), '--target', 'widget', '-o', guest], {cwd: 'app/viewport'})
  invoke([guest, 50], /imports function .width./)
  for (const [width, size, offset] of [
    [800, 50, 375], [801, 50, 375], [0, 0, 0], [12, 13, -1], [12, -1, -1],
    [2147483647, 0, 1073741823],
  ]) invoke(['--allow-width', width, guest, size], offset)
  invoke(['--allow-width', -1, guest, 50], /nonnegative/)
  invoke(['--allow-width', 2147483648, guest, 50], /signed 32-bit/)
  invoke(['--allow-width', 800, guest, '50px'], /signed 32-bit/)
} finally {
  rmSync(work, {recursive: true, force: true})
}

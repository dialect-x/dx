import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdtempSync, readFileSync, rmSync} from 'node:fs'
import {homedir, tmpdir} from 'node:os'
import {join, resolve} from 'node:path'

const work = mkdtempSync(join(tmpdir(), 'dx label '))
const sdk = process.env.WASMTIME_C_API || join(process.env.XDG_DATA_HOME || join(homedir(), '.local/share'), 'dx/wasmtime-v48.0.11')
const host = join(work, 'host')
const guest = join(work, 'label.wasm')
const core = join(work, 'core.wasm')

try {
  execFileSync(resolve('dx'), ['build', '--workspace', resolve('.'), '--target', 'label', '-o', guest], {cwd: 'app/label'})
  execFileSync(process.env.CC || 'cc', ['-O2', '-Wall', '-Wextra', '-Werror',
    '-I' + join(sdk, 'include'), 'tests/component-string.c', join(sdk, 'lib/libwasmtime.so'),
    '-Wl,-rpath,' + join(sdk, 'lib'), '-o', host])
  const run = spawnSync(host, [], {input: readFileSync(guest), encoding: 'utf8', timeout: 10000})
  if (run.error) throw run.error
  assert.equal(run.status, 0, run.stderr)
  assert.match(run.stderr, /wasm trap: .*unreachable/)

  // Bypass string lowering to exercise malformed UTF-8 and unsupported allocation requests.
  execFileSync('./dx', ['build', '--module', 'app/label/label.dx', '-o', core])
  const {memory, measure, cabi_realloc: reserve} = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(core))).exports
  assert.equal(memory.buffer.byteLength, 65536)
  assert.throws(() => memory.grow(1), RangeError)
  assert.equal(reserve(0, 0, 1, 65536), 0)
  for (const args of [[1, 0, 1, 1], [0, 1, 1, 1], [0, 0, 2, 1], [0, 0, 1, -1], [0, 0, 1, 65537]]) {
    assert.throws(() => reserve(...args), WebAssembly.RuntimeError)
  }
  for (const args of [[1, 0], [0, -1], [0, 65537]]) {
    assert.throws(() => measure(...args), WebAssembly.RuntimeError)
  }
  new Uint8Array(memory.buffer).set([0xf0, 0x9f, 0x99, 0x82])
  assert.throws(() => measure(0, 3), WebAssembly.RuntimeError)
  assert.equal(measure(0, 4), 1)
} finally {
  rmSync(work, {recursive: true, force: true})
}

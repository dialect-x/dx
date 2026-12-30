import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdtempSync, readFileSync, rmSync} from 'node:fs'
import {homedir, tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {bindWidget} from '../host/viewport.mjs'

const work = mkdtempSync(join(tmpdir(), 'dx viewport '))
const sdk = process.env.WASMTIME_C_API || join(process.env.XDG_DATA_HOME || join(homedir(), '.local/share'), 'dx/wasmtime-v48.0.11')
const host = join(work, 'viewport')
const bundle = join(work, 'guest')
const metrics = 'dx:viewport/metrics@0.1.0'
const newer = 'dx:viewport/metrics@0.1.1'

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
    '-I' + join(sdk, 'include'), 'host/viewport.c', '-L' + join(sdk, 'lib'), '-lwasmtime',
    '-Wl,-rpath,' + join(sdk, 'lib'), '-o', host])
  execFileSync(resolve('dx'), ['build', '--workspace', resolve('.'), '--target', 'widget', '--out-dir', bundle], {cwd: 'tests/fixtures/component/viewport'})
  const inventory = JSON.parse(readFileSync(join(bundle, 'artifacts.json'), 'utf8'))
  assert.equal(inventory.format, 'dx-artifacts-v1')
  assert.equal(inventory.component.target, 'widget')
  const {component: guest, core} = Object.fromEntries(inventory.files.map(({role, path}) => [role, join(bundle, path)]))
  const module = new WebAssembly.Module(readFileSync(core))
  invoke([guest, 50], /imports instance .dx:viewport\/metrics@0\.1\.0./)
  assert.throws(() => bindWidget(module), /Missing allowWidth/)
  assert.throws(() => bindWidget(module, Object.create({allowWidth: 800})), /Missing allowWidth/)
  for (const [width, size, offset] of [
    [800, 50, 375], [801, 50, 375], [0, 0, 0], [12, 13, -1], [12, -1, -1],
    [12, 12, 0], [2147483647, 0, 1073741823], [2147483647, -2147483648, -1],
  ]) {
    invoke(['--allow-width', width, guest, size], offset)
    assert.equal(bindWidget(module, {allowWidth: width})(size), offset)
  }
  invoke(['--allow-width', -1, guest, 50], /nonnegative/)
  invoke(['--allow-width', 2147483648, guest, 50], /signed 32-bit/)
  invoke(['--allow-width', 800, guest, '50px'], /signed 32-bit/)
  for (const allowWidth of [-1, 2147483648, 1.5]) assert.throws(() => bindWidget(module, {allowWidth}), RangeError)
  const center = bindWidget(module, {allowWidth: 800})
  for (const size of ['50px', -2147483649, 1.5]) assert.throws(() => center(size), RangeError)

  // A compatible patch release and a u32 result must both fail despite the identical core ABI.
  const component = execFileSync('wasm-tools', ['print', guest], {encoding: 'utf8'})
  for (const [name, input, expected] of [
    ['version', component.replaceAll(metrics, newer), /Expected dx:viewport\/metrics@0\.1\.0/],
    ['unsigned', component.replace('(result s32)', '(result u32)'), /Expected width\(\) -> s32/],
  ]) {
    const file = join(work, name + '.wasm')
    execFileSync('wasm-tools', ['parse', '-', '-o', file], {input})
    invoke(['--allow-width', 800, file, 50], expected)
  }

  function bind(name, result, size = 'i32') {
    const input = `(module (import "${name}" "width" (func (result ${result})))
      (func (export "center") (param ${size}) (result i32) call 0 drop i32.const 0))`
    const bytes = execFileSync('wasm-tools', ['parse', '-'], {input})
    return bindWidget(new WebAssembly.Module(bytes), {allowWidth: 800})
  }
  assert.throws(() => bind(newer, 'i32'), /Expected a width function/)
  assert.throws(() => bind(metrics, 'f32'), WebAssembly.LinkError)
  assert.throws(() => bind(metrics, 'i32', 'f32'), TypeError)
} finally {
  rmSync(work, {recursive: true, force: true})
}

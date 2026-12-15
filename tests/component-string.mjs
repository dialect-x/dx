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
  const invoke = expression => execFileSync('wasmtime', ['run', '-W', 'gc=y,tail-call=y,function-references=y',
    '--invoke', expression, guest], {encoding: 'utf8'}).trim()
  assert.equal(invoke('measure("a🙂b")'), '3')
  assert.equal(invoke('starts-with("a🙂b", "a🙂")'), 'true')
  assert.equal(invoke('starts-with("a🙂", "a🙂b")'), 'false')
  assert.equal(invoke('initial("🙂ab")'), '"🙂"')
  assert.equal(invoke('initial("")'), '""')
  assert.equal(invoke('inspect([65, 255])'), 'err(1)')
  assert.equal(invoke('inspect([65, 195, 169])'), 'ok(2)')
  if (process.argv.includes('--native')) {
    execFileSync(process.env.CC || 'cc', ['-O2', '-Wall', '-Wextra', '-Werror',
      '-I' + join(sdk, 'include'), 'tests/component-string.c', join(sdk, 'lib/libwasmtime.so'),
      '-Wl,-rpath,' + join(sdk, 'lib'), '-o', host])
    const run = spawnSync(host, [], {input: readFileSync(guest), encoding: 'utf8', timeout: 10000})
    if (run.error) throw run.error
    assert.equal(run.status, 0, run.stderr)
    assert.equal(run.stderr.match(/wasm trap: .*unreachable/g)?.length, 2, run.stderr)
  }

  // Bypass string lowering to exercise malformed UTF-8 and unsupported allocation requests.
  execFileSync('./dx', ['build', '--module', 'app/label/label.dx', '-o', core])
  const module = new WebAssembly.Module(readFileSync(core))
  const instance = () => new WebAssembly.Instance(module).exports
  const {memory, measure, 'starts-with': starts, initial,
    cabi_post_initial: release, inspect, cabi_post_inspect: finish, cabi_realloc: reserve} = instance()
  assert.equal(memory.buffer.byteLength, 65536)
  assert.throws(() => memory.grow(1), RangeError)
  for (const args of [[1, 0, 1, 1], [0, 1, 1, 1], [0, 0, 2, 1], [0, 0, 1, -1], [0, 0, 1, 65537]]) {
    assert.throws(() => instance().cabi_realloc(...args), WebAssembly.RuntimeError)
  }
  const full = instance()
  assert.equal(full.cabi_realloc(0, 0, 1, 65536), 0)
  assert.equal(full.cabi_realloc(0, 0, 1, 0), 65536)
  assert.throws(() => full.cabi_realloc(0, 0, 1, 1), WebAssembly.RuntimeError)
  for (const args of [[1, 0], [0, -1], [0, 65537], [0, 5], [0, 3]]) {
    const guest = instance()
    guest.cabi_realloc(0, 0, 1, 4)
    new Uint8Array(guest.memory.buffer).set(Buffer.from('🙂'))
    assert.throws(() => guest.measure(...args), WebAssembly.RuntimeError)
  }
  // Check the complete label even when the first scalar alone is well formed.
  for (const bytes of [[0x61, 0xff], [0x80], [0xf0, 0x9f, 0x99]]) {
    const guest = instance()
    guest.cabi_realloc(0, 0, 1, bytes.length)
    new Uint8Array(guest.memory.buffer).set(bytes)
    assert.throws(() => guest.initial(0, bytes.length), WebAssembly.RuntimeError)
  }
  // Reject wraparound, overlap, unreserved bytes and broken UTF-8 in either slice.
  for (const args of [
    [-1, 2, 0, 4], [0, 4, -1, 2], [0, -1, 4, 4], [0, 4, 4, -1],
    [0, 4, 0, 4], [0, 8, 4, 4], [4, 4, 0, 8], [0, 4, 4, 5], [9, 0, 0, 4],
    [0, 3, 4, 4], [0, 4, 4, 3],
  ]) {
    const guest = instance()
    guest.cabi_realloc(0, 0, 1, 8)
    new Uint8Array(guest.memory.buffer).set(Buffer.from('🙂🙂'))
    assert.throws(() => guest['starts-with'](...args), WebAssembly.RuntimeError)
  }

  // Reuse a single page across strings and byte lists.
  function lower(input) {
    const bytes = Buffer.from(input)
    const offset = reserve(0, 0, 1, bytes.length)
    new Uint8Array(memory.buffer).set(bytes, offset)
    return [offset, bytes.length]
  }
  // A raw core caller must finish lifting the result before reusing the page.
  const view = new DataView(memory.buffer)
  assert.throws(() => release(4), WebAssembly.RuntimeError)
  for (const input of ['', '\0x', 'abc', 'éx', '木', 'e\u0301', '🙂木', '🙂'.repeat(16384)]) {
    const descriptor = initial(...lower(input))
    assert.equal(descriptor, 4)
    const expected = Buffer.from(input ? String.fromCodePoint(input.codePointAt(0)) : '')
    const verify = () => {
      const start = view.getUint32(descriptor, true)
      const size = view.getUint32(descriptor + 4, true)
      assert.equal(start, 0)
      assert.equal(size, expected.length)
      assert.deepEqual(Buffer.from(memory.buffer, start, size), expected)
    }
    verify()
    for (const call of [() => reserve(0, 0, 1, 0), () => reserve(0, 0, 1, 1),
      () => inspect(0, 0), () => finish(descriptor), () => initial(0, 0),
      () => measure(0, 0), () => starts(0, 0, 0, 0), () => release(8)]) {
      assert.throws(call, WebAssembly.RuntimeError)
    }
    verify()
    assert.equal(release(descriptor), undefined)
    assert.throws(() => release(descriptor), WebAssembly.RuntimeError)
    assert.equal(reserve(0, 0, 1, 65536), 0)
    assert.equal(measure(0, 0), 0)
  }

  for (const [bytes, tag, payload] of [
    [[], 0, 0], [[0xff], 1, 0], [[65, 0, 66], 0, 3], [[0xc0, 0x80], 1, 0],
    [[0xc3, 0xa9, 0xf0, 0x9f], 1, 2], [Buffer.alloc(65536), 0, 65536],
  ]) {
    const descriptor = inspect(...lower(bytes))
    assert.throws(() => release(descriptor), WebAssembly.RuntimeError)
    assert.throws(() => reserve(0, 0, 1, 1), WebAssembly.RuntimeError)
    assert.equal(view.getUint8(descriptor), tag)
    assert.equal(view.getUint32(descriptor + 4, true), payload)
    finish(descriptor)
    assert.throws(() => finish(descriptor), WebAssembly.RuntimeError)
  }
  const labels = ['', 'a', 'a\0', 'a\0é', 'e', 'é', 'e\u0301', '🙂', '🙂木', '木🙂']
  for (const label of labels) {
    for (const prefix of labels) {
      for (const reverse of [false, true]) {
        const [first, second] = reverse ? [lower(prefix), lower(label)] : [lower(label), lower(prefix)]
        assert.equal(first[0], 0)
        assert.equal(second[0], first[1])
        const expected = Number(label.startsWith(prefix))
        assert.equal(reverse ? starts(...second, ...first) : starts(...first, ...second), expected)
      }
    }
    assert.equal(measure(...lower(label)), [...label].length)
  }
} finally {
  rmSync(work, {recursive: true, force: true})
}

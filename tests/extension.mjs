import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {existsSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {homedir, tmpdir} from 'node:os'
import {join} from 'node:path'

const work = mkdtempSync(join(tmpdir(), 'dx extension '))
const sdk = process.env.WASMTIME_C_API || join(process.env.XDG_DATA_HOME || join(homedir(), '.local/share'), 'dx/wasmtime-v48.0.11')
const host = join(work, 'host')
const guest = join(work, 'extension.wasm')
const page = 65536

function invoke(file, input, failure) {
  const result = spawnSync(host, [file], {input, timeout: 10000})
  if (result.error) throw result.error
  assert.equal(result.status, failure ? 1 : 0, result.stderr.toString())
  if (failure) {
    assert.equal(result.stdout.length, 0)
    assert.equal(result.stderr.toString().trim(), failure)
  } else assert.equal(result.stderr.length, 0)
  return result.stdout
}

try {
  execFileSync(process.env.CC || 'cc', ['-O2', '-Wall', '-Wextra', '-Werror', '-I' + join(sdk, 'include'),
    'app/extension-host.c', '-L' + join(sdk, 'lib'), '-lwasmtime', '-Wl,-rpath,' + join(sdk, 'lib'), '-o', host])
  const env = {...process.env}
  if (!env.DX_COMPILER && !existsSync('lib/dx.wasm')) {
    const seed = join(work, 'compiler.wasm')
    execFileSync('./dx', ['build', 'compiler/lookup.dx', '-o', seed])
    env.DX_COMPILER = seed
  }
  const build = source => execFileSync('./dx', ['build', '--module', source, '-o', guest], {env})
  build('app/extension.dx')
  const boundaries = '\u007f\u0080\u07ff\u0800\ud7ff\ue000\ufffd\uffff\u{10000}\u{10ffff}'
  for (const input of ['', '🙂->a\0->β', boundaries, 'x'.repeat(page), '->'.repeat(21845) + '!']) {
    assert.deepEqual(invoke(guest, input), Buffer.from(input.replaceAll('->', '→')))
  }
  invoke(guest, 'x'.repeat(page + 1), 'Invalid input length')
  invoke(guest, '->'.repeat(page / 2), 'Invalid output length')
  for (const invalid of [
    [0xff], [0xf0, 0x90], [0xc0, 0x80], [0xe0, 0x9f, 0xbf], [0xed, 0xa0, 0x80],
    [0xf0, 0x8f, 0xbf, 0xbf], [0xf4, 0x90, 0x80, 0x80], [65, 0xf4, 0x90, 0x80, 0x80, 66],
    [0x80], [0xc2, 65], [0xe0, 0xa0, 65], [0xf0, 0x90, 0x80, 65],
  ]) {
    invoke(guest, Buffer.from(invalid), 'Invalid UTF-8 input')
  }

  // The host must enforce the same boundary even without compiler annotations.
  const unbounded = join(work, 'unbounded.dx')
  writeFileSync(unbounded, `(memory buffer 1 1)
(export "memory" (memory buffer))
(import/fn close "wasi_snapshot_preview1" "fd_close" [i32/T] i32/T)
(fn transform [(length i32/T)] i32/T (close length))`, {flag: 'wx'})
  build(unbounded)
  invoke(guest, '', 'Extension imports denied')

  const memory = '(memory (export "memory") 1 1)'
  const signature = '(param i32) (result i32)'
  const spin = '(loop br 0) unreachable'
  const start = body => '(func $init ' + body + ') (start $init)'
  function reject(message, body, {type = signature, buffer = memory, extra = '', imports = ''} = {}) {
    const wat = '(module ' + imports + buffer + '(func (export "transform") ' + type + ' ' + body + ')' + extra + ')'
    const wasm = join(work, 'fixture.wasm')
    execFileSync('wasm-tools', ['parse', '-o', wasm], {input: wat})
    // The host can reject a module before reading stdin, so writing input here races its exit.
    invoke(wasm, '', message)
  }
  reject('Extension imports denied', 'i32.const 0', {
    imports: '(import "env" "read" (func))', extra: start('unreachable'),
  })
  reject('Extension imports denied', 'i32.const 0', {
    imports: '(import "wasi_snapshot_preview1" "sock_shutdown" (func (param i32 i32) (result i32)))',
  })
  reject('Extension imports denied', 'i32.const 0', {
    buffer: '(import "env" "shared" (memory 1 1)) (export "memory" (memory 0))',
  })
  reject('Expected transform(i32) -> i32', 'i32.const 0', {type: '(param externref) (result i32)'})
  reject('Expected transform(i32) -> i32', 'i32.const 0', {
    type: '(param i64) (result i32)', extra: start('unreachable'),
  })
  reject('Expected transform(i32) -> i32', 'i64.const 0', {type: '(param i32) (result i64)'})
  reject('Expected one fixed memory page', 'i32.const 0', {buffer: '(memory (export "memory") 1 2)'})
  reject('Unexpected extension export', 'i32.const 0', {extra: '(func (export "extra"))'})
  for (const length of [-1, 65537, 2147483647]) reject('Invalid output length', 'i32.const ' + length)
  reject('Invalid UTF-8 output', 'i32.const 0 i32.const 255 i32.store8 i32.const 1')
  // F4 90 80 80 is the first four-byte encoding beyond U+10FFFF.
  reject('Invalid UTF-8 output', 'i32.const 1 i32.const 0x808090f4 i32.store i32.const 6')
  reject('Extension trapped', 'unreachable')
  reject('Extension exhausted fuel', spin)
  reject('Extension exhausted fuel', 'i32.const 0', {extra: start(spin)})
} finally {
  rmSync(work, {recursive: true, force: true})
}

import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync, readdirSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

const dx = fileURLToPath(new URL('../dx', import.meta.url))
const cwd = mkdtempSync(join(tmpdir(), 'dx-run-map-'))
const entry = 'entry🙂 #.dx'
const helper = join(cwd, 'math.dx')
const divide = '(fn divide [(n i32/T)] i32/T\n  (+ 1\n    (i32// 42 n)))'
const factory = '\n(fn make [(n i32/T)] (-> i32/T i32/T)\n  (lambda [x]\n    (i32// n x)))'
const input = 'bytes 🙂\n'
function run(flags, arg, stdin = input) {
  const result = spawnSync(dx, ['run', ...flags, entry, arg], {cwd, input: stdin, encoding: 'utf8'})
  assert.ifError(result.error)
  assert.equal(result.signal, null)
  return result
}
try {
  writeFileSync(helper, divide + factory)
  writeFileSync(join(cwd, entry), [
    '(import math)',
    '(import std/cli)',
    '(fn main [] unit/T',
    '  (let arg (array/get (cli/args) 0)',
    '    (do',
    '      (match (cli/read-stdin-text)',
    '        ((Ok data) (do (cli/print data) (cli/eprint data)))',
    '        ((Err _) (cli/exit 9)))',
    '      (match arg',
    '        ("trap" (cli/println (math/divide 0)))',
    '        ("other" (cli/println (math/divide 0)))',
    '        ("closure" (let f (math/make 42)',
    '          (cli/println (+ (f 2) (apply f 0)))))',
    '        ("dispatch" (cli/println',
    '          (table/call slots 0 [i32/T] i32/T 0)))',
    '        ("empty" (cli/println (missing)))',
    '        ("exit" (cli/exit 37))',
    '        (_ (cli/println arg))))))',
    '(table slots funcref 2)',
    '(elements slots 0 [math/divide])',
    '(fn missing [] i32/T',
    '  (do 0 (table/call slots 1 [i32/T] i32/T 2)))',
  ].join('\n'))
  const mapped = ['--source-map']
  const hosts = [[]]
  if (process.argv.includes('--native')) hosts.push(['--read-dir', cwd])
  for (const flags of hosts) {
    const success = run([...mapped, ...flags], '--source-map')
    assert.equal(success.status, 0, success.stderr)
    assert.equal(success.stdout, input + '--source-map\n')
    assert.equal(success.stderr, input)

    // A deliberate exit with a guest-written stack must survive byte for byte, even beyond the diagnostic suffix limit.
    const message = 'x'.repeat(160000) + '\0error while executing at wasm backtrace:\n' +
      '    0:    0x2c0 - <unknown>!<wasm function 2>\n    2: wasm trap: unreachable\n'
    const exit = run([...flags, ...mapped], 'exit', message)
    assert.equal(exit.status, 37, flags.join(' ') + ' ' + exit.stderr.slice(-500))
    assert.equal(exit.stdout, message)
    assert.equal(exit.stderr, message)

    const plain = run(flags, 'trap')
    assert.notEqual(plain.status, 0)
    assert.match(plain.stderr, /integer divide by zero/)
    assert.doesNotMatch(plain.stderr, /dX source locations/)
    const trap = run([...flags, ...mapped], 'trap', message)
    assert.equal(trap.status, plain.status)
    assert.equal(trap.stdout, message)
    assert.ok(trap.stderr.startsWith(message))
    assert.match(trap.stderr, /integer divide by zero/)
    assert.match(trap.stderr.slice(message.length), /dX source locations\n  0: math\.dx:3:5\n  1: entry%F0%9F%99%82%20%23\.dx:10:30\n$/)
    const other = run([...flags, ...mapped], 'other')
    assert.equal(other.status, plain.status)
    assert.match(other.stderr, /dX source locations\n  0: math\.dx:3:5\n  1: entry%F0%9F%99%82%20%23\.dx:11:31\n$/)
    const closure = run([...flags, ...mapped], 'closure')
    assert.equal(closure.status, plain.status)
    assert.match(closure.stderr, /dX source locations\n  0: math\.dx:6:5\n  1: entry%F0%9F%99%82%20%23\.dx:13:33\n$/)
    const dispatch = run([...flags, ...mapped], 'dispatch')
    assert.equal(dispatch.status, plain.status)
    assert.match(dispatch.stderr, /dX source locations\n  0: math\.dx:3:5\n  1: entry%F0%9F%99%82%20%23\.dx:15:11\n$/)
    const empty = run([...flags, ...mapped], 'empty')
    assert.equal(empty.status, plain.status)
    assert.match(empty.stderr, /dX source locations\n  0: entry%F0%9F%99%82%20%23\.dx:22:9\n  1: entry%F0%9F%99%82%20%23\.dx:16:31\n$/)
  }
  writeFileSync(helper, '\n\n' + divide + factory)
  assert.match(run(mapped, 'trap').stderr, /0: math\.dx:5:5/)
  if (process.env.DX_COMPILER) {
    for (const [expression, site] of [
      ['(array/get (array/literal _ 42) (byte-array/get (byte-array/literal 1) 0))', 'array/get'],
      ['(memory/store-i32 heap 0 (memory/load-i32 heap :offset 130 65535))', 'memory/load-i32'],
      ['(memory/store-i32 heap 65535 (memory/load-i32 heap :offset 130 0))', 'memory/store-i32'],
    ]) {
      const body = '  (do "🙂" ' + expression + ' ()))'
      writeFileSync(join(cwd, entry), '(fn main [] unit/T\n' + body + '\n(memory heap 1)')
      for (const flags of hosts) {
        const result = run([...flags, ...mapped], 'bounds')
        assert.notEqual(result.status, 0)
        assert.ok(result.stderr.endsWith('dX source locations\n  0: entry%F0%9F%99%82%20%23.dx:2:' +
          (body.indexOf('(' + site) + 1) + '\n'), result.stderr)
      }
    }
  }
  // The mapped reader must mirror arbitrary guest bytes without decoding them.
  writeFileSync(join(cwd, entry), [
    '(import std/cli)',
    '(fn main [] unit/T',
    '  (do',
    '    (memory/store-i32 cli/scratch 0 16)',
    '    (memory/store-i32 cli/scratch 4 2)',
    '    (memory/store-i32 cli/scratch 16 255)',
    '    (cli/fd-write 2 0 1 8)',
    '    (cli/exit 13)))',
  ].join('\n'))
  const raw = spawnSync(dx, ['run', '--source-map', entry], {cwd})
  assert.equal(raw.status, 13, raw.stderr.toString())
  assert.deepEqual(raw.stdout, Buffer.alloc(0))
  assert.deepEqual(raw.stderr, Buffer.from([255, 0]))
  if (process.argv.includes('--native')) {
    const source = '(import std/clock) (import std/cli) (import math)\n' +
      '(fn main [] unit/T (do (clock/now) (match (cli/read-stdin-text) ((Ok data) (cli/eprint data)) (_ (trap))) (cli/println (math/divide 0))))'
    writeFileSync(join(cwd, entry), source)
    const flags = ['--allow-clock', '--source-map']
    const trap = run(flags, 'trap', 'guest\0')
    assert.equal(trap.status, 1, trap.stderr)
    assert.ok(trap.stderr.startsWith('guest\0'), trap.stderr)
    assert.match(trap.stderr, /dX source locations\n  0: math\.dx:5:5\n  1: entry%F0%9F%99%82%20%23\.dx:2:\d+\n$/)
    const granted = run([...flags, '--read-dir', cwd], 'trap', 'guest\0')
    assert.equal(granted.status, trap.status)
    assert.equal(granted.stderr, trap.stderr)
    const denied = run(mapped, 'trap')
    assert.equal(denied.status, 1)
    assert.equal(denied.stderr, 'Monotonic clock access requires --allow-clock\n')
  }
  assert.deepEqual(readdirSync(cwd).sort(), [entry, 'math.dx'])
} finally {
  rmSync(cwd, {recursive: true, force: true})
}

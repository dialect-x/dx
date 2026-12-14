import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {readdirSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {root, file, dx, run, rejected, project, selected} from './cli-fixture.mjs'

const {main, entry} = project()
assert.equal(run('--file', entry, '--root', root), 42)
assert.equal(run('--file', file('main.dx', main)), 42)
assert.equal(run('--module-source', 'one/math', '(fn n [] i32/T 11)', '--file', entry, '--root', root), 33)

const wrapper = fileURLToPath(new URL('../dx', import.meta.url))
function check(...args) {
  const result = spawnSync(wrapper, ['check', ...(selected ? ['--compiler', selected] : []), ...args], {cwd: root, encoding: 'utf8'})
  // Concurrent Moon builds can announce a lock wait before the driver's output.
  return {...result, stderr: result.stderr.replace(/^Blocking waiting for file lock [^\n]*\.moon-lock \.\.\.\n/gm, '')}
}
file('script.dx', '(import std/cli) (fn main [] unit/T (cli/exit 23))')
const beforeCheck = readdirSync(root).sort()
for (const path of ['main.dx', 'script.dx']) {
  const result = check(path)
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.stdout, '')
  assert.equal(result.stderr, '')
}
assert.deepEqual(readdirSync(root).sort(), beforeCheck)
assert.equal(check('main.dx', 'extra').status, 2)

for (const [source, expected] of [
  ['(fn unused [] i32/T missing)', 'missing'],
  ['(fn f [] i32/T 0) (export "other" missing)', selected ? 'unknown function missing' : 'UnknownExportTarget'],
  ['(memory heap 1) (data heap 0 [(:i16 65536)])', selected ? 'integer data outside the literal range' : 'InvalidData'],
  ['(passive-data bytes [256])', selected ? 'expected a byte in 0 through 255' : 'InvalidData'],
]) {
  const invalidPath = file('invalid-check.dx', source)
  const compiled = dx('--file', invalidPath)
  const checked = check('invalid-check.dx')
  assert.equal(compiled.status, 1)
  assert.equal(compiled.stdout, '')
  assert.ok(compiled.stderr.includes(expected), compiled.stderr)
  assert.equal(checked.status, compiled.status)
  assert.equal(checked.stderr, compiled.stderr)
  assert.equal(checked.stdout, '')
}

file('one/math.dx', '(import absent/target) (fn n [] i32/T 0)')
rejected(['--file', entry, '--root', root], selected ? 'one/math.dx:1:1: absent/target.dx: cannot read file (WASI errno 44)' : join(root, 'absent/target.dx'))
rejected(['--file', join(root, 'missing.dx')], selected ? 'missing.dx: cannot read file (WASI errno 44)' : 'missing.dx')
file('one/math.dx', Buffer.from([0xff]))
rejected(['--file', entry, '--root', root], selected ? 'main.dx:1:1: one/math.dx: invalid UTF-8 at byte 0' : 'invalid UTF-8')
const broken = file('one/math.dx', '; heading\r\n"🙂" )')
rejected(['--file', entry, '--root', root], broken + ':2:5: unexpected closing delimiter )')
const invalid = check('main.dx')
assert.equal(invalid.status, 1)
assert.equal(invalid.stdout, '')
assert.equal(invalid.stderr, dx('--file', join(root, 'main.dx')).stderr)
assert.ok(invalid.stderr.includes(broken + ':2:5:'))
const badEscape = file('bad-escape.dx', '; heading\r\n  "🙂\\u1G34"')
rejected(['--file', badEscape], badEscape + ':2:8: invalid string literal')
const open = file('open.dx', '\n  (fn')
rejected(['--file', open], open + ':2:3: unclosed delimiter, expected )')
rejected(['--module-source', 'one/math', '\n:', '--file', entry, '--root', root],
  "one/math:2:1: expected a name after ':'")
rejected(['--file', file('invalid.dx', '(import ../outside)')], selected ? 'invalid.dx:1:1: invalid import' : 'InvalidImport')

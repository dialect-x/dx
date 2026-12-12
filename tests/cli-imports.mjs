import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {readdirSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {root, file, dx, run, rejected, project} from './cli-fixture.mjs'

const {main, entry} = project()
assert.equal(run('--file', entry, '--root', root), 42)
assert.equal(run('--file', file('main.dx', main)), 42)
assert.equal(run('--module-source', 'one/math', '(fn n [] i32/T 11)', '--file', entry, '--root', root), 33)

const wrapper = fileURLToPath(new URL('../dx', import.meta.url))
function check(...args) {
  const result = spawnSync(wrapper, ['check', ...args], {cwd: root, encoding: 'utf8'})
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
  ['(fn f [] i32/T 0) (export "other" missing)', 'UnknownExportTarget'],
  ['(memory heap 1) (data heap 0 [(:i16 65536)])', 'InvalidData'],
  ['(passive-data bytes [256])', 'InvalidData'],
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
rejected(['--file', entry, '--root', root], join(root, 'absent/target.dx'))
rejected(['--file', join(root, 'missing.dx')], 'missing.dx')
file('one/math.dx', Buffer.from([0xff]))
rejected(['--file', entry, '--root', root], 'invalid UTF-8')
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
rejected(['--file', file('invalid.dx', '(import ../outside)')], 'InvalidImport')

const patternEntry = file('patterns.dx', '(import patterns/model)')
const patternModel = file('patterns/model.dx', `(enum Kind (A) (B))
(struct R [(kind Kind)])
(fn f [(r R)] i32/T
  (match r
    ({kind (A)} 0)
    ({kind (:or (B)
      (A))} 1)))`)
rejected(['--check-file', patternEntry], patternModel + ':7:7: unreachable match pattern')

for (const [arms, reason] of [
  ['((:or (A n)\n      (B _)) 1)', "alternative does not bind 'n'"],
  ['({kind (:or (A _)\n      (B n))} 1)', "alternative introduces extra binding 'n'"],
]) {
  const type = arms.startsWith('({') ? 'R' : 'Kind'
  file('patterns/model.dx', `(enum Kind (A i32/T) (B i32/T))
(struct R [(kind Kind)])
(fn f [(v ${type})] i32/T
  (match v ${arms}))`)
  rejected(['--check-file', patternEntry], patternModel + ':5:7: ' + reason)
}

file('patterns/model.dx', `(enum Kind (A i32/T bool/T) (B i64/T bool/T))
(struct R [(kind Kind)])
(fn f [(r R)] i32/T
  (match r
    ({kind (:or (A n _)
      (B _
        n))} n)))`)
rejected(['--check-file', patternEntry], patternModel + ":7:9: pattern binding 'n' has type bool/T, expected i32/T from the first alternative")

file('patterns/model.dx', `(struct Row [(n i32/T)])
(fn bad [(r Row)] i32/T
  (let {:n} r
    (let {:n} n 0)))`)
rejected(['--check-file', patternEntry], patternModel + ':4:10: pattern expects a record, got i32/T')
file('patterns/model.dx', `(struct Row [(n i32/T)])
(fn bad [] i32/T
  (do "🙂" (let {n [x y]} (new Row 42) x)))`)
rejected(['--file', patternEntry], patternModel + ':3:19: pattern expects pair/T, got i32/T')

for (const [pattern, reason] of [
  ['x n :n', "duplicate binding 'n'"],
  ['n x :n', "duplicate field 'n' in record pattern"],
]) {
  file('patterns/model.dx', `(struct Row [(x i32/T) (n i32/T)])
(fn read [(r Row)] i32/T
  (do "🙂" (let {${pattern}} r 0)))`)
  rejected(['--check-file', patternEntry], patternModel + ':3:21: ' + reason)
}

for (const [pattern, token, message] of [
  ['{x [a b c]}', '[', 'pair pattern expects two entries, got 3. Use [left right]'],
  ['[a :b]', ':b', "unexpected keyword ':b' in pair pattern. Use a name, _ or a nested pattern"],
  ['{x :y}', 'x', "field 'x' needs a binding. Use {:x} or {x name}"],
]) {
  const line = `  (do "🙂" (let ${pattern} 1 0)))`
  file('patterns/model.dx', '(fn read [] i32/T\n' + line)
  const column = [...line.slice(0, line.indexOf(token))].length + 1
  rejected(['--check-file', patternEntry], `${patternModel}:2:${column}: ${message}`)
}

const aliasEntry = file('aliases.dx', '(import pkg/left) (fn answer [] i32/T 0)')
const aliasLeft = file('pkg/left.dx', '(import pkg/right :as r)\r\n(type/alias A (array/T ; r/B\r\n  r/B))')
file('pkg/right.dx', '(import pkg/left :as l) (type/alias B l/A)')
rejected(['--file', aliasEntry], aliasLeft + ':3:3: cyclic type alias: pkg/right/B -> pkg/left/A -> pkg/right/B')
file('pkg/right.dx', '(type/alias (Items T) (array/T T))')
file('pkg/left.dx', '(import pkg/right :as r)\r\n(type/alias A (array/T ; r/Items\r\n  (r/Items i32/T bool/T)))')
rejected(['--file', aliasEntry], aliasLeft + ":3:4: type alias 'r/Items' expects 1 type argument, got 2")
file('pkg/left.dx', '(import pkg/right :as r)\r\n(fn (unused A) [(x A)] (array/T\r\n  r/Items) (trap))')
rejected(['--file', aliasEntry], aliasLeft + ":3:3: type alias 'r/Items' expects 1 type argument, got 0")
file('pkg/left.dx', '(import pkg/right :as r)\n(fn (copy A) [(x (r/Items A))] (r/Items A) x)')
assert.equal(run('--file', file('alias-use.dx', '(import pkg/left :as l) (fn answer [] i32/T (array/get (l/copy (array/literal i32/T 42)) 0))')), 42)
assert.equal(run(`
  (type/alias Chain Node)
  (enum Node (End) (Next Chain))
  (fn answer [] i32/T
    (match (variant Chain Next (variant Chain End))
      ((Next (End)) 42)
      (_ 0)))`), 42)

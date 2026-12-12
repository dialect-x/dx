import assert from 'node:assert/strict'
import {checkValuesRecovery, recoveryFixtures, checkFloatRecovery} from './recovery-fixtures.mjs'
import {execFileSync, spawnSync} from 'node:child_process'
import {copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync} from 'node:fs'
import {dirname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

// Match the launcher's absolute diagnostic paths even with a relative workdir.
const root = resolve(process.argv[2], 'source project')
function file(relative, source) {
  const path = join(root, relative)
  mkdirSync(dirname(path), {recursive: true})
  writeFileSync(path, source)
  return path
}
// Snapshot one build for this suite. Each invocation still runs the CLI in
// a fresh process and reads the current fixture files from disk.
const {artifacts_path: [artifact]} = JSON.parse(execFileSync('moon',
  ['run', 'src/cmd/dx', '--build-only', '--quiet'], {encoding: 'utf8'}))
mkdirSync(root, {recursive: true})
const driver = join(process.argv[2], 'cli-driver.wasm')
copyFileSync(artifact, driver)
const dx = (...args) => spawnSync('moonrun', [driver, '--', ...args], {encoding: 'utf8'})
function run(...args) {
  const result = dx(...args)
  assert.equal(result.status, 0, result.stderr)
  const wat = file('out.wat', result.stdout)
  const wasm = join(root, 'out.wasm')
  execFileSync('wasm-tools', ['parse', wat, '-o', wasm])
  return new WebAssembly.Instance(new WebAssembly.Module(readFileSync(wasm))).exports.answer()
}
function rejected(args, expected) {
  const result = dx(...args)
  assert.notEqual(result.status, 0)
  assert.equal(result.stdout, '')
  assert.ok(result.stderr.includes(expected), result.stderr)
}

const main = '(import one/math :as a) (import two/math :as b) (fn answer [] i32/T (+ (a/n) (b/n)))'
const entry = file('src/main.dx', main)
file('one/math.dx', '(import common/base :as c) (fn n [] i32/T (c/identity 20))')
file('two/math.dx', '(import common/base :as c) (fn n [] i32/T (c/identity 22))')
file('common/base.dx', '(import std/order) (fn identity [(n i32/T)] i32/T (order/min n n))')
file('std/order.dx', 'this would fail if the embedded module were shadowed')
file('unreachable.dx', '(')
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

// Earlier occurrences include a valid local and a string. The final symbol is unbound.
const visitor = '(import std/iter)\n(fn visit [] unit/T (iter/for-each (iter/range 0 1) (lambda [n]\n  n)))'
const visitorDiagnostic = ':3:3: lambda result expects unit/T, got i32/T'
const visitorPath = file('visitor.dx', visitor)
rejected(['--file', visitorPath], visitorPath + visitorDiagnostic)
rejected(['--check-file', file('use-visitor.dx', '(import visitor) (fn run [] unit/T (visitor/visit))')],
  visitorPath + visitorDiagnostic)
const badLocal = '(fn n [] i32/T\r\n  (do (let lost 1 lost) "🙂 lost" lost))'
const unknown = ":2:34: unbound name 'lost'"
rejected(['--file', file('local.dx', badLocal)], join(root, 'local.dx') + unknown)
file('one/math.dx', badLocal)
rejected(['--file', entry, '--root', root], join(root, 'one/math.dx') + unknown)
rejected(['--module-source', 'one/math', badLocal, '--file', entry, '--root', root], 'one/math' + unknown)
rejected([badLocal], '<input>' + unknown)

file('lib/identity.dx', '(fn (id A) [(x A)] A x)')
const nested = '(import lib/identity :as short)\r\n(fn n [] i32/T\r\n  ((short/id i32/T) ((short/absent i32/T) 42)))'
file('one/math.dx', nested)
rejected(['--file', entry, '--root', root], join(root, 'one/math.dx') + ":3:23: unbound name 'short/absent'")
const ordinary = '(import lib/identity :as short)\n(fn n [] i32/T (short/id (short/absent 42)))'
rejected(['--module-source', 'one/math', ordinary, '--file', entry, '--root', root],
  "one/math:2:27: unbound name 'short/absent'")
for (const [call, message] of [
  ['(short/id)', "'short/id' expects 1 argument, got 0"],
  ['((short/id i32/T) 1 2)', "'short/id' expects 1 argument, got 2"],
  ['((short/id i32/T bool/T) 1)', "'short/id' expects 1 type argument, got 2"],
]) {
  const body = '(import lib/identity :as short)\n(fn n [] i32/T\n  ' + call + ')'
  const column = call.startsWith('((') ? 5 : 4
  rejected(['--module-source', 'one/math', body, '--file', entry, '--root', root],
    `one/math:3:${column}: ${message}`)
}
rejected(['(import std/equal :as e)\n(fn bad [] bool/T (method e/Eq equal 1 false))'],
  "<input>:2:40: argument 2 of 'equal' expects i32/T, got bool/T")
rejected(['(trait A (code [Self] i32/T)) (trait B (code [Self] i32/T)) (trait Both :extends A B)\n(fn bad [] i32/T (method Both ; code\r\n  code 1))'],
  "<input>:3:3: method 'code' is ambiguous in trait 'Both'")
rejected(['--module-source', 'one/math', '(fn n [] i32/T (method Missing code 0))', '--file', entry, '--root', root],
  "one/math:1:24: unknown trait 'Missing'")
const badFormat = file('one/math.dx', [
  '(import std/text :as t)', '(struct Token [])',
  '(fn n [] text/T (t/format "value: " 1 ; non-displayable', '  (new Token)))',
].join('\n'))
rejected(['--file', entry, '--root', root],
  badFormat + ":4:3: 't/format' requires Token to implement t/Display")
const badImpl = file('one/math.dx', '(import std/equal :as e)\n(impl e/Typo i32/T)')
rejected(['--file', entry, '--root', root], badImpl + ":2:7: unknown trait 'e/Typo'")
for (const [signature, message] of [
  ['[] bool/T true', 'expected 2 parameters, got 0'],
  ['[(x bool/T) (y Row)] bool/T x', 'expected receiver Row, got bool/T'],
  ['[(x Row) (y bool/T)] bool/T y', 'expected parameter 2 of type Row, got bool/T'],
  ['[(x Row) (y Row)] Row x', 'expected result bool/T, got Row'],
]) {
  const path = file('one/math.dx', [
    '(import std/equal :as e)', '(struct Row [])', '(fn/private same ' + signature + ')',
    '(impl e/Eq Row (equal ; target', '  same))',
  ].join('\n'))
  rejected(['--file', entry, '--root', root],
    `${path}:5:3: 'same' cannot implement 'equal' of trait 'e/Eq': ${message}`)
}
for (const [target, message] of [
  ['absent', 'unknown function'],
  ['mono', 'expected 1 type parameter, got 0'],
  ['restricted', "trait 'Read' does not imply required bound 'e/Eq'"],
]) {
  const path = file('one/math.dx', [
    '(import std/equal :as e)', '(trait Read (read [Self] i32/T :default',
    `  ${target}))`, '(fn/private mono [] i32/T 0)',
    '(fn/private (restricted (T e/Eq)) [(x T)] i32/T 1)',
  ].join('\n'))
  rejected(['--file', entry, '--root', root],
    `${path}:3:3: '${target}' cannot implement 'read' of trait 'Read': ${message}`)
}
for (const [declaration, field, position] of [
  ['(struct Row [(ok i32/T)\n  (flag bool/T)] :derive [e/Eq o/Ord])', 'flag', '3:9'],
  ['(enum Row (A i32/T) (B i32/T ; bool/T\r\n    bool/T) :derive [e/Eq o/Ord])', 'B[2]', '3:5'],
]) {
  const path = file('one/math.dx', '(import std/equal :as e) (import std/order :as o)\n' + declaration)
  rejected(['--file', entry, '--root', root],
    `${path}:${position}: cannot derive implementation for Row: field ${field} requires bool/T to implement o/Ord`)
}
const nestedField = file('one/math.dx', [
  '(import std/equal :as e)', '(import std/list :as xs)', '(struct Token [])',
  '(struct Row [(items (xs/T Token))] :derive [e/Eq])',
].join('\n'))
rejected(['--file', entry, '--root', root],
  `${nestedField}:4:22: cannot derive implementation for Row: field items requires Token to implement e/Eq\n  required by e/Eq for (xs/T Token)`)
rejected(['(import std/equal :as e)\n(struct Key [] :derive [e/Eq ; e/Typo\r\n   e/Typo])'],
  "<input>:3:4: cannot derive trait e/Typo")
const missingBound = '(import std/set :as s)\n(struct Key [])\n(fn sorted [(xs (s/T Key))] (array/T Key)\n  ((s/values Key) xs))'
const boundFile = file('one/math.dx', missingBound)
rejected(['--file', entry, '--root', root],
  boundFile + ":4:5: 's/values' requires Key to implement order/Ord")
rejected(['(import std/list :as items)\n(fn f [] i32/T (let unused (items/empty) 0))'],
  "<input>:2:29: cannot infer type argument 'Item' for 'items/empty'")
file('one/math.dx', nested.replace('short/absent', 'short/id'))
assert.equal(run('--file', entry, '--root', root), 64)

// Compile the same call in two files, with the first module loaded successfully.
file('lib/key.dx', '(fn (choose T) [(flag bool/T) (fallback T)] T fallback)')
const keyImport = '(import lib/key :as k)'
const labeled = file('labeled.dx', keyImport + '\n(fn answer [] i32/T\n  (k/choose :fallback 42 :flag true))')
assert.equal(run('--file', labeled), 42)
file('labeled.dx', keyImport + '\n(fn answer [] i32/T\n  (k/choose :fallback 42))')
rejected(['--file', labeled], labeled + ":3:13: 'k/choose': missing required argument :flag")
file('labeled.dx', keyImport + '\n(fn answer [] i32/T\n  ((k/choose i32/T) :flag true :fallback false))')
rejected(['--file', labeled], labeled + ":3:42: argument :fallback of 'k/choose' expects i32/T, got bool/T")
const defaults = file('defaults.dx', keyImport + '\n(fn answer [] i32/T (k/count :step 3))')
file('lib/key.dx', '(fn count [(start i32/T :default 39) (step i32/T :default 1)] i32/T (+ start step))')
assert.equal(run('--file', defaults), 42)
file('defaults.dx', keyImport + '\n(fn answer [] i32/T (k/count 1 2 3))')
rejected(['--file', defaults], defaults + ":2:22: 'k/count' expects 0 to 2 arguments, got 3")
file('lib/key.dx', '(fn count [(x i32/T :default false)] i32/T x)')
rejected(['--file', defaults], join(root, 'lib/key.dx') + ":1:21: default for 'x' expects i32/T, got bool/T")
file('lib/key.dx', '(fn (choose T) [(flag bool/T) (fallback T)] T fallback)')
const caller = keyImport + '\r\n(fn n [] i32/T ((k/choose i32/T) (do "🙂 )" true) ; fallback\r\n  false))'
file('one/math.dx', keyImport + ' (fn n [] i32/T ((k/choose i32/T) true 1))')
const second = file('two/math.dx', caller)
rejected(['--file', entry, '--root', root], second + ":3:3: argument 2 of 'k/choose' expects i32/T, got bool/T")
rejected(['--file', file('bad-key.dx', keyImport + '\n(fn run [] i32/T (k/choose 42 42))')],
  join(root, 'bad-key.dx') + ":2:28: argument 1 of 'k/choose' expects bool/T, got i32/T")

for (const [ty, call, column, label] of [
  ['(-> bool/T i32/T i32/T)', '(f true true)', 11, 'f'],
  ['(FnRef bool/T i32/T i32/T)', '(apply f true true)', 17, 'apply'],
  ['(-> bool/T i32/T i32/T)', '(apply (do "🙂" f) true true)', 26, 'apply'],
]) {
  const program = `(fn invoke [(f ${ty})] i32/T\n  ${call})`
  rejected([program], `<input>:2:${column}: argument 2 of '${label}' expects i32/T, got bool/T`)
}
file('labels.dx', `
(import std/set :as labels)
(fn collect [] (labels/T text/T)
  (let xs ((labels/create text/T))
    (do
      (labels/insert xs "BB")
      (labels/insert xs "Aa")
      xs)))`)
const setClient = file('set-client.dx', `
(import labels)
(import std/set)
(fn answer [] bool/T
  (let/* [(xs (labels/collect)) (before (set/values xs))]
    (and
      (= (set/size ((set/create text/T))) 0)
      (= (set/size xs) 2)
      (! (set/insert xs (text/slice "_Aa" 1 3)))
      (set/contains xs "Aa")
      (set/remove xs "Aa")
      (! (set/remove xs "Aa"))
      (! (set/contains xs "Aa"))
      (set/contains xs "BB")
      (= (set/size xs) 1)
      (set/insert xs "")
      (= (array/length before) 2)
      (text/= (array/get before 0) "Aa")
      (text/= (array/get before 1) "BB")
      (text/= (array/get (set/values xs) 0) "")
      (do
        (array/set before 0 "changed")
        (! (set/contains xs "changed"))))))`)
assert.equal(run('--file', setClient), 1)

assert.equal(run(`
  (fn/private scale [(x i32/T)] i32/T (* x 5))
  (fn answer [] i32/T (- (scale 9) 3))`), 42)
const reverseCli = (...names) => spawnSync(process.execPath,
  ['tools/wasm-to-dx.mjs', join(root, 'out.wasm'), ...names], {encoding: 'utf8'})
const missing = reverseCli('missing')
assert.equal(missing.status, 1)
assert.equal(missing.stdout, '')
assert.match(missing.stderr, /unknown export/)
const recovered = reverseCli('answer')
assert.equal(recovered.status, 0, recovered.stderr)
assert.equal(run('--file', file('recovered.dx', recovered.stdout)), 42)
const shared = file('shared.wat', `(module
  (global $count (mut i32) (i32.const 5))
  (func $bump (param i32) (result i32)
    (global.set $count (i32.add (global.get $count) (local.get 0)))
    (global.get $count))
  (func $one (export "one") (export "uno") (result i32) (call $bump (i32.const 1)))
  (func (export "two") (result i32) (call $bump (i32.const 2)))
  (func $init (drop (call $bump (i32.const 3)))) (start $init)
  (func (export "unused") unreachable))`)
const binaryPath = join(root, 'out.wasm')
const {reverse, recoveredModules, checkContinuations} = recoveryFixtures(root)
checkContinuations()
{
  const binary = execFileSync('wasm-tools', ['parse'], {input: `(module
    (func (export "lane") (param v128) (result i32) local.get 0 i8x16.extract_lane_u 15)
    (func (export "ok") (result i32) i32.const 42))`})
  const opcode = binary.indexOf(Buffer.from([253, 22, 15]))
  assert.ok(opcode >= 0)
  binary[opcode + 2] = 16
  assert.equal(WebAssembly.validate(binary), false)
  writeFileSync(binaryPath, binary)
  assert.deepEqual(reverse('lane'), {
    status: 1, stdout: '', stderr: `invalid SIMD lane index at byte ${opcode + 2}\n`,
  })
  assert.equal(reverse('ok').status, 0)
}
{
  const binary = execFileSync('wasm-tools', ['parse'], {input:
    '(module (func (export "sync") atomic.fence))'})
  const opcode = binary.indexOf(Buffer.from([254, 3, 0]))
  assert.ok(opcode >= 0)
  binary[opcode + 2] = 1
  writeFileSync(binaryPath, binary)
  assert.deepEqual(reverse('sync'), {
    status: 1, stdout: '', stderr: `invalid atomic fence flags at byte ${opcode + 2}\n`,
  })
}
{
  execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input:
    '(module (type $s (struct (field i32))) (func (export "run") (result i32) i32.const 42 struct.new $s struct.get $s 0))'})
  const record = reverse('run')
  assert.equal(record.status, 0, record.stderr)
  assert.equal(new WebAssembly.Instance(buildRecovered(record.stdout)).exports.run(), 42)
}
{
  execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input:
    `(module (type $a (array (mut v128))) (data $seed "xabcdefghijklmnop")
      (func (export "load") (result i32)
        i32.const 1 i32.const 1 array.new_data $a $seed
        i32.const 0 array.get $a i32x4.extract_lane 3))`})
  const vector = reverse('load')
  assert.equal(vector.status, 0, vector.stderr)
  assert.equal(new WebAssembly.Instance(buildRecovered(vector.stdout)).exports.load(), 0x706f6e6d)
}
{
  execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input:
    `(module (type $buf (array (mut i8))) (type $hooks (array (mut funcref)))
      (func $read (result i32) i32.const 511 array.new_fixed $buf 1 i32.const 0 array.get_s $buf)
      (elem $entries func $read)
      (func (export "hook") (result funcref)
        i32.const 0 i32.const 1 array.new_elem $hooks $entries i32.const 0 array.get $hooks))`})
  const hooks = reverse('hook')
  assert.equal(hooks.status, 0, hooks.stderr)
  assert.match(hooks.stdout, /bytes\/literal/)
  assert.equal(new WebAssembly.Instance(buildRecovered(hooks.stdout)).exports.hook()(), -1)
}
{
  execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input:
    `(module
      (type $step (func (param i32) (result i32)))
      (type $hooks (array (mut (ref null $step))))
      (func $inc (type $step) local.get 0 i32.const 1 i32.add)
      (elem $entries (ref null $step) (ref.func $inc) (ref.null $step))
      (func (export "hooks") (result (ref $hooks))
        i32.const 0 i32.const 2 array.new_elem $hooks $entries)
      (func (export "use") (param (ref $hooks) i32) (result i32)
        i32.const 41 local.get 0 local.get 1 array.get $hooks call_ref $step))`})
  const typed = reverse('hooks', 'use')
  assert.equal(typed.status, 0, typed.stderr)
  const {hooks, use} = new WebAssembly.Instance(buildRecovered(typed.stdout)).exports
  const entries = hooks()
  assert.equal(use(entries, 0), 42)
  assert.throws(() => use(entries, 1), WebAssembly.RuntimeError)
}
{
  execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input:
    `(module
      (type $step (func (param i32) (result i32)))
      (table $slots (export "slots") 2 (ref null $step))
      (func $double (type $step) local.get 0 i32.const 2 i32.mul)
      (elem (table $slots) (i32.const 0) (ref $step) (ref.func $double))
      (func (export "run") (param i32) (result i32)
        i32.const 21 local.get 0 table.get $slots call_ref $step))`})
  const typed = reverse('slots', 'run')
  assert.equal(typed.status, 0, typed.stderr)
  const {slots, run} = new WebAssembly.Instance(buildRecovered(typed.stdout)).exports
  assert.equal(run(0), 42)
  assert.throws(() => run(1), WebAssembly.RuntimeError)
  slots.set(1, slots.get(0))
  assert.equal(run(1), 42)
}
{
  execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input:
    `(module
      (type $src (array (mut (ref i31))))
      (type $dst (array (mut eqref)))
      (func (export "copy") (param i32) (result eqref) (local (ref $dst))
        i32.const 2 array.new_default $dst local.tee 1 i32.const 1
        i32.const 42 ref.i31 array.new_fixed $src 1 i32.const 0 i32.const 1 array.copy $dst $src
        local.get 1 local.get 0 array.get $dst))`})
  const result = reverse('copy')
  assert.equal(result.status, 0, result.stderr)
  const {copy} = new WebAssembly.Instance(buildRecovered(result.stdout)).exports
  assert.equal(copy(0), null)
  assert.equal(copy(1), 42)
  assert.throws(() => copy(2), WebAssembly.RuntimeError)
}
{
  execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input:
    `(module (type $s (struct (field i8)))
      (func (export "run") (result i32) i32.const 298 struct.new $s struct.get_u $s 0))`})
  const packed = reverse('run')
  assert.equal(packed.status, 0, packed.stderr)
  assert.match(packed.stdout, /:packed 8/)
  assert.equal(new WebAssembly.Instance(buildRecovered(packed.stdout)).exports.run(), 42)
}
for (const [type, body, opcode, position] of [
  ['(type $a (array i32))', 'i32.const 0 array.new_default $a array.len', 'array.new_default', 1],
  ['(type $a (array funcref)) (elem func)', 'i32.const 0 i32.const 0 array.new_elem $a 0 array.len', 'array.new_elem', 2],
  ['(type $s (struct (field externref)))', 'ref.null extern struct.new $s ref.is_null', 'struct.new', 1],
]) {
  const binary = execFileSync('wasm-tools', ['parse'], {input:
    `(module ${type} (func (export "run") (result i32) ${body}))`})
  assert.ok(WebAssembly.validate(binary))
  writeFileSync(binaryPath, binary)
  assert.deepEqual(reverse('run'), {
    status: 1, stdout: '', stderr: `unsupported source recovery for ${opcode} at instruction ${position}\n`,
  })
}
const escapedLabel = '🙂"\\\x00\x1f\x7fend'
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input:
  String.raw`(module (func (export "🙂\22\5c\00\1f\7fend") (result i32) i32.const 42))`})
const escapedExport = reverse(escapedLabel)
assert.equal(escapedExport.status, 0, escapedExport.stderr)
assert.ok(escapedExport.stdout.includes(String.raw`"🙂\u0022\u005c\u0000\u001f\u007fend"`))
assert.equal(new WebAssembly.Instance(buildRecovered(escapedExport.stdout)).exports[escapedLabel](), 42)
execFileSync('wasm-tools', ['parse', shared, '-o', binaryPath])
const original = new WebAssembly.Module(readFileSync(binaryPath))
const missingSelection = reverse('two', 'absent')
assert.equal(missingSelection.status, 1)
assert.equal(missingSelection.stdout, '')
assert.match(missingSelection.stderr, /unknown export absent/)
const selection = reverse('two', 'uno', 'one', 'two')
assert.equal(selection.status, 0, selection.stderr)
assert.equal((selection.stdout.match(/\(fn\/private /g) ?? []).length, 4)
assert.equal((selection.stdout.match(/\(global \(mut /g) ?? []).length, 1)
const rebuiltWat = dx('--file', file('shared.dx', selection.stdout))
assert.equal(rebuiltWat.status, 0, rebuiltWat.stderr)
execFileSync('wasm-tools', ['parse', file('rebuilt.wat', rebuiltWat.stdout), '-o', binaryPath])
const rebuilt = new WebAssembly.Module(readFileSync(binaryPath))
assert.deepEqual(WebAssembly.Module.exports(rebuilt).map(e => e.name), ['two', 'uno', 'one'])
for (const module of [original, rebuilt]) {
  const api = new WebAssembly.Instance(module).exports
  assert.equal(api.one, api.uno)
  assert.deepEqual([api.two(), api.uno(), api.one(), api.two()], [10, 11, 12, 14])
}

// A host start runs once per instantiation, including when it traps.
execFileSync('wasm-tools', ['parse', file('host-start.wat', `(module
  (func $boot (import "env" "boot")) (start $boot)
  (func (export "read") (result i32) i32.const 42))`), '-o', binaryPath])
const hostStart = new WebAssembly.Module(readFileSync(binaryPath))
const recoveredStart = reverse('read')
assert.equal(recoveredStart.status, 0, recoveredStart.stderr)
const hostWat = dx('--file', file('host-start.dx', recoveredStart.stdout))
assert.equal(hostWat.status, 0, hostWat.stderr)
execFileSync('wasm-tools', ['parse', file('rebuilt-start.wat', hostWat.stdout), '-o', binaryPath])
for (const module of [hostStart, new WebAssembly.Module(readFileSync(binaryPath))]) {
  let calls = 0
  const error = new Error('startup failed')
  const env = {boot() { if (++calls === 2) throw error }}
  assert.equal(new WebAssembly.Instance(module, {env}).exports.read(), 42)
  assert.equal(calls, 1)
  assert.throws(() => new WebAssembly.Instance(module, {env}), e => e === error)
  assert.equal(calls, 2)
}
// Both functions are local. Function 0 traps and function 1 exports read.
const section = (id, payload) => [id, payload.length, ...payload]
const startModule = payload => Buffer.from([
  0, 97, 115, 109, 1, 0, 0, 0,
  ...section(1, [2, 96, 0, 0, 96, 0, 1, 127]),
  ...section(3, [2, 0, 1]),
  ...section(7, [1, 4, ...Buffer.from('read'), 0, 1]),
  ...section(8, payload),
  ...section(10, [2, 3, 0, 0, 11, 4, 0, 65, 42, 11]),
])
for (const payload of [[], [128], [0, 0], [2], [1]]) {
  const invalid = startModule(payload)
  assert.equal(WebAssembly.validate(invalid), false)
  writeFileSync(binaryPath, invalid)
  const result = reverse('read')
  assert.equal(result.status, 1)
  assert.equal(result.stdout, '')
  assert.match(result.stderr, /invalid Wasm start function at byte/)
}
const trapStart = startModule([0])
writeFileSync(binaryPath, trapStart)
const trapSource = reverse('read')
assert.equal(trapSource.status, 0, trapSource.stderr)
const trapWat = dx('--file', file('trap-start.dx', trapSource.stdout))
assert.equal(trapWat.status, 0, trapWat.stderr)
execFileSync('wasm-tools', ['parse', file('trap-start.wat', trapWat.stdout), '-o', binaryPath])
for (const bytes of [trapStart, readFileSync(binaryPath)]) {
  const module = new WebAssembly.Module(bytes)
  assert.throws(() => new WebAssembly.Instance(module), WebAssembly.RuntimeError)
}
checkFloatRecovery(root, recoveredModules)

const localNames = `(module (func (export "f") (result i32) (local i32) (local $x i32)
  i32.const 1 local.set 0 i32.const 2 local.set $x local.get 0 local.get $x i32.add))`
for (const module of recoveredModules(localNames)) {
  assert.equal(new WebAssembly.Instance(module).exports.f(), 3)
}
assert.match(readFileSync(join(root, 'selected.dx'), 'utf8'), /\(x 2\)/)

const namedSlots = `(module
  (func $helper (result i32) i32.const 1)
  (func (export "update") (param $arg i32) (result i32)
    (local $old i32) (local $dup (@name "arg") i32)
    (local $v3 i32) (local $helper i32) (local $zero i32)
    local.get $arg local.set $old
    local.get $old i32.const 3 local.tee $old i32.add
    local.get $arg local.set $dup i32.const 7 local.set $v3 call $helper local.set $helper
    local.get $dup i32.add local.get $v3 i32.add local.get $helper i32.add local.get $zero i32.add)
  (func (export "branch") (param $flag i32) (result i32) (local $score i32)
    i32.const 6 local.set $score local.get $score
    local.get $flag if i32.const 4 local.set $score end
    local.get $score i32.sub)
  (func (export "wide") (result i64) (local $wideZero i64) local.get $wideZero)
  (func (export "empty") (result i32) (local $node eqref) local.get $node ref.is_null))`
for (const module of recoveredModules(namedSlots)) {
  const {update, branch, wide, empty} = new WebAssembly.Instance(module).exports
  assert.equal(update(10), 31)
  assert.equal(branch(0), 0)
  assert.equal(branch(1), 2)
  assert.equal(wide(), 0n)
  assert.equal(empty(), 1)
}
const slotSource = readFileSync(join(root, 'selected.dx'), 'utf8')
assert.match(slotSource, /\(old arg\)/)
assert.match(slotSource, /\(score \(array\/literal i32\/T 0\)\)/)
assert.match(slotSource, /\(zero 0\)/)
assert.match(slotSource, /\(wideZero /)
assert.match(slotSource, /\(node \(ref\/null /)

const privateFunctions = `(module
  (rec)
  (import "host" "visit" (func $visit (param i32)))
  (func $visible (export "answer") (result i32) i32.const 42)
  (func $unused (param $value i32) (result i32 i64)
    local.get $value call $visit
    local.get $value call $twice i64.const -9007199254740993)
  (func $twice (param $n i32) (result i32) local.get $n local.get $n i32.add)
  (func $idle (call $visit (i32.const 0))))`
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: privateFunctions})
const allLocals = reverse()
assert.equal(allLocals.status, 0, allLocals.stderr)
for (const name of ['visible', 'unused', 'twice', 'idle']) {
  assert.equal(allLocals.stdout.split(`(fn/private ${name} `).length - 1, 1)
}
assert.match(allLocals.stdout, /\(fn\/private unused \[\(value i32\/T\)\]/)
assert.match(allLocals.stdout, /\(import std\/pair\)/)
const onlyAnswer = reverse('answer')
assert.equal(onlyAnswer.status, 0, onlyAnswer.stderr)
assert.doesNotMatch(onlyAnswer.stdout, /fn\/private (?:unused|twice|idle) /)
function buildRecovered(source) {
  const compiled = dx('--file', file('private-functions.dx', source))
  assert.equal(compiled.status, 0, compiled.stderr)
  execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: compiled.stdout})
  return new WebAssembly.Module(readFileSync(binaryPath))
}
const hiddenModule = buildRecovered(allLocals.stdout)
assert.deepEqual(WebAssembly.Module.exports(hiddenModule), [{name: 'answer', kind: 'function'}])
const observed = []
const host = {visit(n) { observed.push(n) }}
assert.equal(new WebAssembly.Instance(hiddenModule, {host}).exports.answer(), 42)
assert.deepEqual(observed, [])
// Expose the private definitions in a test copy to exercise their bodies and native result order.
const probe = buildRecovered(allLocals.stdout + '\n(export-values "probe" unused) (export-values "idle" idle)')
const probeApi = new WebAssembly.Instance(probe, {host}).exports
assert.deepEqual(probeApi.probe(21), [42, -9007199254740993n])
probeApi.idle()
assert.deepEqual(observed, [21, 0])

execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input:
  '(module (func $hidden (result i64 i32) i64.const 7 i32.const 3))'})
const noExports = reverse()
assert.equal(noExports.status, 0, noExports.stderr)
assert.match(noExports.stdout, /\(fn\/private hidden /)
assert.deepEqual(WebAssembly.Module.exports(buildRecovered(noExports.stdout)), [])

execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input:
  `(module (func (export "ok") (result i32) i32.const 42)
    (func $mask (result i32) v128.const i32x4 1 2 3 4 i8x16.bitmask))`})
const withMask = reverse()
assert.equal(withMask.status, 0, withMask.stderr)
assert.match(withMask.stdout, /\(i8x16\/bitmask /)
assert.equal(new WebAssembly.Instance(buildRecovered(withMask.stdout)).exports.ok(), 42)
assert.doesNotMatch(reverse('ok').stdout, /bitmask/)

for (const body of [
  '(table 1 externref)',
  '(func (param externref) (result externref) local.get 0)',
  '(type $base (sub (func))) (func (type $base))',
]) {
  execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input:
    `(module (func (export "ok") (result i32) i32.const 42) ${body})`})
  const failure = reverse()
  assert.equal(failure.status, 1, failure.stdout)
  assert.equal(failure.stdout, '')
  assert.match(failure.stderr, /unsupported/)
  const selected = reverse('ok')
  assert.equal(selected.status, 0, selected.stderr)
  assert.equal(new WebAssembly.Instance(buildRecovered(selected.stdout)).exports.ok(), 42)
}

const localFields = `
  (import "env" "memory" (memory 1))
  (import "env" "table" (table 0 funcref))
  (import "env" "tag" (tag))
  (memory $heap 1 2)
  (table $callbacks 1 2 funcref (ref.func $inc))
  (tag $problem (param i32 i64))
  (func $inc (param i32) (result i32) local.get 0 i32.const 1 i32.add)
  (elem declare func $inc)`
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: `(module ${localFields})`})
const localSource = reverse()
assert.equal(localSource.status, 0, localSource.stderr)
assert.deepEqual(WebAssembly.Module.exports(buildRecovered(localSource.stdout)), [])
const localProbe = buildRecovered(localSource.stdout + `
  (export "heap" (memory heap)) (export "callbacks" (table callbacks)) (export "problem" (tag problem))`)
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: `(module ${localFields}
  (export "heap" (memory $heap)) (export "callbacks" (table $callbacks)) (export "problem" (tag $problem)))`})
for (const module of [new WebAssembly.Module(readFileSync(binaryPath)), localProbe]) {
  const env = {memory: new WebAssembly.Memory({initial: 1}),
    table: new WebAssembly.Table({initial: 0, element: 'anyfunc'}), tag: new WebAssembly.Tag({parameters: []})}
  const {heap, callbacks, problem} = new WebAssembly.Instance(module, {env}).exports
  assert.equal(heap.grow(1), 1)
  assert.throws(() => heap.grow(1), RangeError)
  assert.equal(callbacks.get(0)(41), 42)
  assert.equal(callbacks.grow(1), 1)
  assert.throws(() => callbacks.grow(1), RangeError)
  const error = new WebAssembly.Exception(problem, [-42, 9007199254740993n])
  assert.equal(error.getArg(problem, 0), -42)
  assert.equal(error.getArg(problem, 1), 9007199254740993n)
  assert.equal(error.is(env.tag), false)
}

const privateGlobals = `
  (import "env" "seed" (global $seed i64))
  (global $base i32 (i32.const 2147483647))
  (global $word (mut i32) (i32.add (global.get $base) (i32.const 1)))
  (global $sum i64 (i64.add (global.get $seed) (i64.const 9007199254740993)))
  (global $copy (mut i64) (global.get $sum))
  (global $negative i64 (i64.const -9223372036854775808))`
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: `(module ${privateGlobals})`})
const globalsOnly = reverse()
assert.equal(globalsOnly.status, 0, globalsOnly.stderr)
assert.deepEqual(WebAssembly.Module.exports(buildRecovered(globalsOnly.stdout)), [])
const cellNames = ['base', 'word', 'sum', 'copy', 'negative']
const dxCells = cellNames.map(name => `(export "${name}" (global ${name}))`).join('\n')
const watCells = cellNames.map(name => `(export "${name}" (global $${name}))`).join('\n')
const cellProbe = buildRecovered(globalsOnly.stdout + '\n' + dxCells)
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: `(module ${privateGlobals} ${watCells})`})
for (const module of [new WebAssembly.Module(readFileSync(binaryPath)), cellProbe]) {
  for (const seed of [11n, (1n << 63n) - 2n]) {
    const api = new WebAssembly.Instance(module, {env: {seed}}).exports
    const sum = BigInt.asIntN(64, seed + 9007199254740993n)
    assert.equal(api.base.value, 2147483647)
    assert.equal(api.word.value, -2147483648)
    assert.equal(api.sum.value, sum)
    assert.equal(api.copy.value, sum)
    assert.equal(api.negative.value, -(1n << 63n))
    api.copy.value = 42n
    api.word.value = 7
    assert.equal(api.copy.value, 42n)
    assert.equal(api.word.value, 7)
    assert.equal(api.sum.value, sum)
    assert.throws(() => { api.base.value = 0 }, TypeError)
  }
}
// Probe through Wasm reinterprets so a host float conversion cannot quiet a NaN.
const floatCases = [
  ['f32', '-0', 0x80000000n], ['f64', '-0', 0x8000000000000000n],
  ['f32', '-nan:0x12345', 0xff812345n], ['f64', 'nan:0xabcde12345678', 0x7ffabcde12345678n],
  ['f32', '0x1p-149', 1n], ['f64', '-0x1p-1074', 0x8000000000000001n],
  ['f32', '0x1.fffffep127', 0x7f7fffffn], ['f64', 'inf', 0x7ff0000000000000n],
]
const floatFields = floatCases.map(([width, literal], i) =>
  `(global $g${i} ${i % 3 === 0 ? width : `(mut ${width})`} (${width}.const ${literal}))`).join('\n')
const exportFloat = floatCases.map((_, i) => `(export "g${i}" (global $g${i}))`).join('\n')
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: `(module ${floatFields})`})
const privateFloats = reverse()
assert.equal(privateFloats.status, 0, privateFloats.stderr)
assert.deepEqual(WebAssembly.Module.exports(buildRecovered(privateFloats.stdout)), [])
const floatModules = [buildRecovered(privateFloats.stdout + '\n' + exportFloat.replaceAll('$g', 'g'))]
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: `(module ${floatFields} ${exportFloat})`})
floatModules.push(new WebAssembly.Module(readFileSync(binaryPath)))
const selectedFloats = reverse(...floatCases.map((_, i) => `g${i}`))
assert.equal(selectedFloats.status, 0, selectedFloats.stderr)
floatModules.push(buildRecovered(selectedFloats.stdout))
const bitProbes = floatCases.map(([width], i) =>
  `(import "cells" "g${i}" (global $g${i} ${i % 3 === 0 ? width : `(mut ${width})`}))`)
const bitReads = floatCases.map(([width], i) =>
  `(func (export "g${i}") (result i${width.slice(1)}) (i${width.slice(1)}.reinterpret_${width} (global.get $g${i})))`)
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {
  input: `(module ${bitProbes.join(' ')} ${bitReads.join(' ')})`,
})
const floatProbe = new WebAssembly.Module(readFileSync(binaryPath))
for (const module of floatModules) {
  const cells = new WebAssembly.Instance(module).exports
  const read = new WebAssembly.Instance(floatProbe, {cells}).exports
  for (const [i, [width, , bits]] of floatCases.entries()) {
    const getBits = () => BigInt.asUintN(Number(width.slice(1)), BigInt(read[`g${i}`]()))
    assert.equal(getBits(), bits)
    if (i % 3 === 0) assert.throws(() => { cells[`g${i}`].value = 0 }, TypeError)
    else {
      cells[`g${i}`].value = 0
      assert.equal(getBits(), 0n)
    }
  }
}
// Move vectors through Wasm memory so every lane is observable from the host.
const vectorBytes = [255, 1, 128, 3, 4, 0, 6, 7, 8, 11, 10, 9, 12, 13, 14, 254]
const vectorFields = `
  (global $fixed v128 (v128.const i8x16 ${vectorBytes.join(' ')}))
  (global $cell (mut v128) (v128.const i8x16 ${vectorBytes.toReversed().join(' ')}))`
const vectorExports = '(export "fixed" (global $fixed)) (export "cell" (global $cell))'
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: `(module ${vectorFields})`})
const privateVectors = reverse()
assert.equal(privateVectors.status, 0, privateVectors.stderr)
assert.deepEqual(WebAssembly.Module.exports(buildRecovered(privateVectors.stdout)), [])
const vectors = [buildRecovered(privateVectors.stdout + '\n(export "fixed" (global fixed)) (export "cell" (global cell))'),
  ...recoveredModules(`(module ${vectorFields} ${vectorExports})`, ['cell', 'fixed'])]
const importedVectors = recoveredModules(`(module
  (import "env" "fixed" (global $a v128)) (import "env" "cell" (global $b (mut v128)))
  (export "fixed" (global $a)) (export "cell" (global $b)))`, ['cell', 'fixed'])
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: `(module
  (import "env" "fixed" (global $fixed v128)) (import "env" "cell" (global $cell (mut v128)))
  (memory (export "memory") 1)
  (func (export "read")
    (v128.store (i32.const 0) (global.get $fixed))
    (v128.store (i32.const 16) (global.get $cell)))
  (func (export "write") (global.set $cell (v128.load (i32.const 32)))))`})
const vectorProbe = new WebAssembly.Module(readFileSync(binaryPath))
for (const module of vectors) {
  const cells = new WebAssembly.Instance(module).exports
  for (const alias of importedVectors) {
    const env = new WebAssembly.Instance(alias, {env: cells}).exports
    const probe = new WebAssembly.Instance(vectorProbe, {env}).exports
    const direct = new WebAssembly.Instance(vectorProbe, {env: cells}).exports
    const memory = new Uint8Array(probe.memory.buffer)
    probe.read()
    assert.deepEqual([...memory.slice(0, 32)], [...vectorBytes, ...vectorBytes.toReversed()])
    memory.set(vectorBytes, 32)
    probe.write()
    direct.read()
    assert.deepEqual([...new Uint8Array(direct.memory.buffer, 0, 32)], [...vectorBytes, ...vectorBytes])
    memory.set(vectorBytes.toReversed(), 32)
    probe.write()
  }
}
// The section boundary limits both the SIMD subopcode and its 16-byte immediate.
for (const immediate of [[253, 140], [253, 12, ...vectorBytes.slice(0, 15)]]) {
  const payload = [1, 123, 0, ...immediate]
  const raw = Buffer.from([0, 97, 115, 109, 1, 0, 0, 0, 6, payload.length, ...payload])
  writeFileSync(binaryPath, raw)
  const error = reverse()
  assert.equal(error.status, 1)
  assert.equal(error.stdout, '')
  assert.match(error.stderr, new RegExp(`truncated Wasm global declaration at byte ${raw.length}\\b`))
}
const referenceGlobals = `
  (type $unary (func (param i32) (result i32)))
  (func $inc (type $unary) local.get 0 i32.const 1 i32.add)
  (global $target (ref $unary) (ref.func $inc))
  (global $copy (mut (ref null $unary)) (global.get $target))
  (global $empty (ref null $unary) (ref.null $unary))
  (global $packed (ref eq) (ref.i31 (i32.const -3)))`
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: `(module ${referenceGlobals})`})
const privateRefs = reverse()
assert.equal(privateRefs.status, 0, privateRefs.stderr)
assert.deepEqual(WebAssembly.Module.exports(buildRecovered(privateRefs.stdout)), [])
const refProbe = buildRecovered(privateRefs.stdout + `
  (export "target" (global target)) (export "copy" (global copy))
  (export "empty" (global empty)) (export "packed" (global packed))`)
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: `(module ${referenceGlobals}
  (export "target" (global $target)) (export "copy" (global $copy))
  (export "empty" (global $empty)) (export "packed" (global $packed)))`})
for (const module of [new WebAssembly.Module(readFileSync(binaryPath)), refProbe]) {
  const {target, copy, empty, packed} = new WebAssembly.Instance(module).exports
  assert.equal(copy.value, target.value)
  assert.equal(copy.value(41), 42)
  copy.value = null
  assert.equal(target.value(3), 4)
  assert.equal(empty.value, null)
  assert.equal(packed.value, -3)
}
// An unsupported private cell must also fail when there is no export to select.
for (const [field, error] of [
  ['(global externref (ref.null extern))', /unsupported global type at index 0/],
  ['(global i32 (i32.wrap_i64 (i64.const 0)))', /unsupported global initializer/],
]) {
  execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: `(module ${field})`})
  const failed = reverse()
  assert.equal(failed.status, 1)
  assert.equal(failed.stdout, '')
  assert.match(failed.stderr, error)
}

const importedExports = `(module
  (import "providers" "put" (func $put (param i32)))
  (import "providers" "unused" (global i32))
  (import "providers" "sample" (func $sample (param f32 f64) (result f64)))
  (import "providers" "split" (func $split (param i64) (result i64 i32)))
  (import "providers" "count" (func $count (param i32) (result i32)))
  (export "record" (func $put)) (export "alias" (func $put))
  (export "sample" (func $sample)) (export "split" (func $split)) (export "count" (func $count))
  (func (export "twice") (param i32) (result i32) local.get 0 call $count call $count))`
const providerWat = `(module
  (import "host" "observe" (func $observe (param i32)))
  (func (export "put") (param i32) local.get 0 call $observe)
  (func (export "sample") (param f32 f64) (result f64)
    local.get 0 f64.promote_f32 local.get 1 f64.add)
  (func (export "split") (param i64) (result i64 i32) local.get 0 local.get 0 i32.wrap_i64)
  (func (export "count") (param i32) (result i32)
    local.get 0 call $observe local.get 0 i32.const 1 i32.add))`
const providerModule = new WebAssembly.Module(execFileSync('wasm-tools', ['parse', '-'], {input: providerWat}))
for (const module of recoveredModules(importedExports, ['record', 'alias', 'sample', 'split', 'count', 'twice'])) {
  const visits = []
  const stop = new Error('provider trap')
  const providers = new WebAssembly.Instance(providerModule, {host: {observe(value) {
    visits.push(value)
    if (value < 0) throw stop
  }}}).exports
  const api = new WebAssembly.Instance(module, {providers: {...providers, unused: 0}}).exports
  assert.equal(api.record, providers.put)
  assert.equal(api.alias, api.record)
  assert.equal(api.sample, providers.sample)
  assert.equal(api.split, providers.split)
  assert.equal(api.count, providers.count)
  assert.equal(api.record(7), undefined)
  assert.equal(api.sample(1.5, 0.75), 2.25)
  assert.deepEqual(api.split(9007199254740993n), [9007199254740993n, 1])
  assert.equal(api.twice(40), 42)
  assert.throws(() => api.alias(-1), error => error === stop)
  assert.deepEqual(visits, [7, 40, 41, -1])
}

for (const signature of [
  '(type $f (sub (func (param i32))))',
  '(rec (type $f (func (param i32))) (type (struct)))',
]) {
  execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {
    input: `(module ${signature} (import "host" "f" (func (type $f))) (export "field" (func 0)))`,
  })
  const failed = reverse('field')
  assert.equal(failed.status, 1)
  assert.equal(failed.stdout, '')
  assert.match(failed.stderr, /unsupported function signature/)
}

const tagsWat = `(module
  (import "unused" "func" (func))
  (import "events" "notify" (tag $host (param i64)))
  (tag $unused)
  (tag $local (param i32 f32 i64 f64))
  (export "local" (tag $local)) (export "again" (tag $local))
  (export "notify" (tag $host)))`
const throwingProvider = new WebAssembly.Module(execFileSync('wasm-tools', ['parse', '-'], {input: `(module
  (import "events" "event" (tag $e (param i32 f32 i64 f64)))
  (func (export "fire") i32.const 42 f32.const 1.5 i64.const 9007199254740993 f64.const -0 throw $e))`}))
for (const module of recoveredModules(tagsWat, ['local', 'notify', 'again'])) {
  const notify = new WebAssembly.Tag({parameters: ['i64']})
  const imports = {unused: {func() {}}, events: {notify}}
  const first = new WebAssembly.Instance(module, imports).exports
  const second = new WebAssembly.Instance(module, imports).exports
  assert.equal(first.local, first.again)
  assert.equal(first.notify, notify)
  assert.equal(second.notify, notify)
  assert.notEqual(first.local, second.local)
  const {fire} = new WebAssembly.Instance(throwingProvider, {events: {event: first.again}}).exports
  assert.throws(fire, error => {
    assert.ok(error.is(first.local))
    assert.equal(error.is(first.notify), false)
    assert.equal(error.is(second.local), false)
    assert.deepEqual([0, 1, 2, 3].map(i => error.getArg(first.local, i)), [42, 1.5, 9007199254740993n, -0])
    return true
  })
  const event = new WebAssembly.Exception(first.notify, [123n])
  assert.equal(event.getArg(second.notify, 0), 123n)
}
const tagSource = readFileSync(join(root, 'selected.dx'), 'utf8')
for (const fragment of ['(import-tag host ', '(tag local ', '(export "again" (tag local))']) {
  assert.ok(tagSource.includes(fragment), tagSource)
}
for (const payload of [[1, 1, 0], [1, 0, 128], [0, 0]]) {
  writeFileSync(binaryPath, Buffer.from([
    0, 97, 115, 109, 1, 0, 0, 0,
    ...section(1, [1, 96, 0, 0]),
    ...section(13, payload),
    ...section(7, [1, 1, 120, 4, 0]),
  ]))
  const failed = reverse('x')
  assert.equal(failed.status, 1)
  assert.equal(failed.stdout, '')
  assert.match(failed.stderr, /invalid Wasm tag section at byte/)
}
const throwingWat = `(module
  (import "host" "seen" (func $seen (param i32) (result i32)))
  (import "host" "wide" (func $wide (param i64) (result i64)))
  (import "host" "event" (tag $host (param i32 i64)))
  (tag $local (export "local") (param i64))
  (func (export "emit") (param i32 i64) (result i32)
    i32.const 7 call $seen local.get 0 call $seen local.get 1 call $wide throw $host
    i32.const 9 call $seen drop)
  (func (export "discard") (param i32)
    i32.const 10 local.get 0 i32.div_s i64.const 5 throw $local)
  (func (export "maybe") (param i32 i64) (result i32)
    local.get 0 if local.get 1 throw $local end i32.const 42))`
for (const module of recoveredModules(throwingWat, ['emit', 'maybe', 'discard', 'local'])) {
  const event = new WebAssembly.Tag({parameters: ['i32', 'i64']})
  const seen = []
  const stop = new Error('operand failed')
  const {emit, maybe, discard, local} = new WebAssembly.Instance(module, {host: {
    event,
    seen(n) { seen.push(n); if (n < 0) throw stop; return n },
    wide(n) { seen.push(n); return n },
  }}).exports
  const wide = 9007199254740993n
  assert.throws(() => emit(41, wide), error => error.is(event) &&
    error.getArg(event, 0) === 41 && error.getArg(event, 1) === wide)
  assert.deepEqual(seen.splice(0), [7, 41, wide])
  assert.throws(() => emit(-1, wide), error => error === stop)
  assert.deepEqual(seen, [7, -1])
  assert.throws(() => discard(0), WebAssembly.RuntimeError)
  assert.throws(() => discard(2), error => error.is(local) && error.getArg(local, 0) === 5n)
  assert.equal(maybe(0, wide), 42)
  assert.throws(() => maybe(1, wide), error => error.is(local) && error.getArg(local, 0) === wide)
}
for (const [tag, body, diagnostic] of [
  ['(tag (param i64))', 'i32.const 1 throw 0', /unsupported operand type/],
  ['(tag (param i32 i64))', 'i64.const 1 throw 0', /missing operand/],
  ['', 'throw 0', /invalid exception tag for throw at index 0/],
  ['', 'throw_ref', /missing operand/],
  ['', 'ref.null eq throw_ref', /unsupported operand type/],
  ['(tag $event (param i32))', '(block (result exnref i32) (try_table (catch_ref $event 0) unreachable) unreachable) unreachable', /branch values do not match/],
  ['(tag (result i32))', 'throw 0', /invalid exception tag for throw at index 0/],
]) {
  execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {
    input: `(module ${tag} (func (export "bad") ${body}))`,
  })
  const failed = reverse('bad')
  assert.equal(failed.status, 1)
  assert.equal(failed.stdout, '')
  assert.match(failed.stderr, diagnostic)
}
// A branch carries the same ordered slots as ordinary fallthrough.
const wideBlock = `(module
  (func (export "digits") (param i32) (result i32)
    (local $last i32) (local $middle i64)
    block (result i32 i64 i32)
      i32.const 1 i64.const 2 i32.const 3 local.get 0 br_if 0
      drop drop drop i32.const 4 i64.const 5 i32.const 6
    end
    local.set $last local.set $middle
    i32.const 100 i32.mul local.get $middle i32.wrap_i64 i32.const 10 i32.mul
    i32.add local.get $last i32.add))`
for (const module of recoveredModules(wideBlock)) {
  const api = new WebAssembly.Instance(module).exports
  assert.equal(api.digits(1), 123)
  assert.equal(api.digits(0), 456)
}

checkValuesRecovery(recoveredModules)
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {
  input: `(module
    (func $three (result i32 i64 i32) i32.const 1 i64.const 2 i32.const 3)
    (func (export "bad") (result i32 f64 i32) return_call $three))`,
})
assert.match(reverse('bad').stderr, /unsupported function signature/)
const mixedReturnsWat = `(module
  (import "host" "observe" (func $observe))
  (func $pair (result i32 i64) call $observe i32.const -17 i64.const 9007199254740993)
  (func (export "direct") (result i32 i64) call $pair)
  (func (export "tail") (result i32 i64) return_call $pair)
  (func (export "reversed") (result i64 i32)
    (local $wide i64)
    call $pair local.set $wide drop local.get $wide i32.const 19))`
for (const module of recoveredModules(mixedReturnsWat, ['direct', 'tail', 'reversed'])) {
  let calls = 0
  const api = new WebAssembly.Instance(module, {host: {observe() { calls++ }}}).exports
  assert.deepEqual(api.direct(), [-17, 9007199254740993n])
  assert.deepEqual(api.tail(), [-17, 9007199254740993n])
  assert.deepEqual(api.reversed(), [9007199254740993n, 19])
  assert.equal(calls, 3)
}
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {
  input: `(module
    (func $pair (result i32 i64) i32.const 1 i64.const 2)
    (func (export "bad") (result i32 i32) return_call $pair))`,
})
const wrongTail = reverse('bad')
assert.equal(wrongTail.status, 1)
assert.match(wrongTail.stderr, /unsupported function signature/)
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {
  input: `(module
    (func $pair (result f32 f64) f32.const 1 f64.const 2)
    (func (export "bad") (result f64 f32) return_call $pair))`,
})
assert.match(reverse('bad').stderr, /unsupported function signature/)
const catchingWat = `(module
  (import "host" "read" (func $read (param i32) (result i32)))
  (import "host" "first" (tag $first (param i32)))
  (import "host" "second" (tag $second (param i32)))
  (func (export "run") (param i32) (result i32)
    (block $outer (result i32)
      (block $inner (result i32)
        (try_table (result i32) (catch $first $inner) (catch $second $outer)
          local.get 0 call $read)
        i32.const 100 i32.add)
      i32.const 10 i32.add))
  (func (export "mixed") (param i32) (result i64)
    (block $outer (result i32 i64)
      (block $inner (result i32 i64)
        i32.const 3 i64.const 5000000000 local.get 0 br_table $inner $outer)
      i64.const 5 i64.add)
    return)
  (func (export "tagged") (param i32) (result i32)
    (local $caught exnref)
    (block $handler (result i32 exnref)
      (try_table (result i32) (catch_ref $first $handler) local.get 0 call $read)
      return)
    local.set $caught
    local.get 0 i32.const 4 i32.eq
    if local.get $caught throw_ref end)
  (func (export "propagate") (param i32) (result i32)
    (block $caught (result exnref)
      (try_table (result i32) (catch_all_ref $caught) local.get 0 call $read)
      return)
    throw_ref)
  (func (export "protected-trap") (result i32)
    (block $caught (result exnref)
      (try_table (catch_all_ref $caught) unreachable)
      i32.const 1 return)
    drop i32.const 2)
  (func (export "throw-null") ref.null exn throw_ref)
  (func (export "no-trap-catch") (result i32)
    (block $caught
      (try_table (catch_all $caught) unreachable)
      i32.const 1 return)
    i32.const 2))`
for (const module of recoveredModules(catchingWat, ['run', 'no-trap-catch', 'propagate', 'throw-null', 'protected-trap', 'tagged', 'mixed'])) {
  const tag = () => new WebAssembly.Tag({parameters: ['i32']})
  const first = tag(), second = tag(), other = tag()
  const foreign = new WebAssembly.Exception(other, [42])
  const matching = new WebAssembly.Exception(first, [32])
  const visits = []
  const api = new WebAssembly.Instance(module, {host: {first, second, read(mode) {
    visits.push(mode)
    if (mode === 1 || mode === 4) throw matching
    if (mode === 2) throw new WebAssembly.Exception(second, [77])
    if (mode === 3) throw foreign
    return 5
  }}}).exports
  assert.equal(api.run(0), 115)
  assert.equal(api.run(1), 42)
  assert.equal(api.run(2), 77)
  assert.throws(() => api.run(3), error => error === foreign)
  assert.equal(api.propagate(0), 5)
  assert.throws(() => api.propagate(3), error => error === foreign && error.getArg(other, 0) === 42)
  assert.throws(api['protected-trap'], WebAssembly.RuntimeError)
  assert.throws(api['throw-null'], WebAssembly.RuntimeError)
  assert.equal(api.mixed(0), 5000000005n)
  assert.equal(api.mixed(1), 5000000000n)
  assert.equal(api.tagged(0), 5)
  assert.equal(api.tagged(1), 32)
  assert.throws(() => api.tagged(3), error => error === foreign)
  assert.throws(() => api.tagged(4), error => error === matching)
  assert.deepEqual(visits, [0, 1, 2, 3, 0, 3, 0, 1, 3, 4])
  assert.throws(api['no-trap-catch'], WebAssembly.RuntimeError)
}
for (const [signature, handler, diagnostic] of [
  ['(param i64)', '(catch $event 0)', /branch values do not match/],
  ['', '(catch $event 0)', /branch values do not match/],
  ['', '(catch_all_ref 0)', /branch values do not match/],
  ['(param i32)', '(catch $event 9)', /branch depth exceeds/],
]) {
  const wat = `(module (tag $event ${signature}) (func (export "bad") (result i32)
    (block (result i32) (try_table (result i32) ${handler} i32.const 42))))`
  execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: wat})
  const failed = reverse('bad')
  assert.equal(failed.status, 1)
  assert.equal(failed.stdout, '')
  assert.match(failed.stderr, diagnostic)
}
const overlappingNames = `(module
  (global $cell (mut i32) (i32.const 3))
  (global $other (@name "cell") (mut i32) (i32.const 7))
  (tag $signal (@name "cell") (param i32))
  (export "signal" (tag $signal))
  (func (export "fire") (param $cell i32) (param $tag0 i32)
    local.get $cell global.set $other
    global.get $cell global.get $other i32.add local.get $tag0 i32.add throw $signal))`
for (const module of recoveredModules(overlappingNames)) {
  const {signal, fire} = new WebAssembly.Instance(module).exports
  assert.throws(() => fire(5, 11), error => error.is(signal) && error.getArg(signal, 0) === 19)
}
const collisionSource = readFileSync(join(root, 'selected.dx'), 'utf8')
for (const fragment of ['(global (mut cell)', '(global (mut g1)', '(tag tag0 ',
  '[(p0 i32/T) (p1 i32/T)]', '(global/set g1 ', '(throw tag0 ']) {
  assert.ok(collisionSource.includes(fragment), collisionSource)
}

const globalsWat = `(module
  (import "env" "seed" (global $seed i32))
  (import "env" "wide" (global $wide (mut i64)))
  (global $local (mut i32) (global.get $seed))
  (global $fixed i32 (i32.const -2147483648))
  (global $large i64 (i64.const -9007199254740993))
  (export "counter" (global $local)) (export "alias" (global $local))
  (export "seed" (global $seed)) (export "wide" (global $wide))
  (export "fixed" (global $fixed)) (export "large" (global $large))
  (func (export "add") (param i32) (result i32)
    (global.set $local (i32.add (global.get $local) (local.get 0)))
    (global.get $local)))`
for (const module of recoveredModules(globalsWat)) {
  const env = {seed: new WebAssembly.Global({value: 'i32'}, 40),
    wide: new WebAssembly.Global({value: 'i64', mutable: true}, 1n)}
  const api = new WebAssembly.Instance(module, {env}).exports
  assert.equal(api.counter.value, api.alias.value)
  assert.equal(api.seed, env.seed)
  assert.equal(api.wide, env.wide)
  assert.equal(api.add(2), 42)
  api.alias.value = 100
  assert.equal(api.add(-1), 99)
  assert.equal(api.counter.value, 99)
  api.counter.value = -7
  assert.equal(api.alias.value, -7)
  assert.equal(api.fixed.value, -2147483648)
  assert.throws(() => { api.fixed.value = 0 }, TypeError)
  assert.equal(api.large.value, -9007199254740993n)
  api.wide.value = 9007199254740995n
  assert.equal(env.wide.value, 9007199254740995n)
  assert.equal(new WebAssembly.Instance(module, {env}).exports.counter.value, 40)
}
const globalSource = readFileSync(join(root, 'selected.dx'), 'utf8')
for (const fragment of ['(import-global seed ', '(global (mut local) i32/T (global/get seed))',
  '(global/set local ', '(global/get local)', '(export "alias" (global local))']) {
  assert.ok(globalSource.includes(fragment), globalSource)
}
for (const module of recoveredModules('(module (global (export "only") i32 (i32.const -7)))', ['only'])) {
  const {only} = new WebAssembly.Instance(module).exports
  assert.equal(only.value, -7)
  assert.throws(() => { only.value = 1 }, TypeError)
}
for (const module of recoveredModules('(module (memory (export "heap") 1 2 shared))', ['heap'])) {
  const {heap} = new WebAssembly.Instance(module).exports
  assert.ok(heap.buffer instanceof SharedArrayBuffer)
  assert.equal(heap.grow(1), 1)
}
const bareFields = `(func (export "add") (param i32 i32) (result i32) local.get 0 local.get 1 i32.add)
  (func (export "mul") (param i32 i32) (result i32) local.get 0 local.get 1 i32.mul)
  (global $counter (export "counter") (mut i32) (i32.const 42)) (memory (export "mem") 1 1)`
for (const module of recoveredModules(`(module ${bareFields})`)) {
  const api = new WebAssembly.Instance(module).exports
  assert.equal(api.add(19, 23), 42)
  assert.equal(api.mul(6, 7), 42)
  assert.equal(api.counter.value, 42)
  api.counter.value = 3
  assert.equal(api.counter.value, 3)
  assert.equal(api.mem.buffer.byteLength, 65536)
  assert.throws(() => api.mem.grow(1), RangeError)
}

assert.match(readFileSync(join(root, 'selected.dx'), 'utf8'), /\(global \(mut counter\) i32\/T 42\)/)

for (const module of recoveredModules('(module)')) {
  assert.deepEqual(Object.keys(new WebAssembly.Instance(module).exports), [])
}
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: `(module
  (func (export "word") (result i32) i32.const 7)
  (func (export "wide") (param i64) (result i64) local.get 0))`})
const providers = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(binaryPath))).exports
for (const module of recoveredModules(`(module
  (import "env" "shared" (func (result i32)))
  (import "env" "shared" (func (param i64) (result i64))))`)) {
  assert.deepEqual(WebAssembly.Module.imports(module).map(x => [x.module, x.name, x.kind]),
    [['env', 'shared', 'function'], ['env', 'shared', 'function']])
  let reads = 0
  new WebAssembly.Instance(module, {env: {get shared() { return [providers.word, providers.wide][reads++] }}})
  assert.equal(reads, 2)
  assert.throws(() => new WebAssembly.Instance(module, {env: {}}), WebAssembly.LinkError)
  assert.throws(() => new WebAssembly.Instance(module, {env: {shared: providers.word}}), WebAssembly.LinkError)
}
const mixedImports = `(module
  (import "env" "slot" (global $seed i32))
  (import "env" "slot" (func $observe (param i32)))
  (import "env" "slot" (global $unused (mut i64)))
  (import "env" "done" (func $done))
  (func $init (call $observe (global.get $seed)) (call $done))
  (start $init))`
for (const module of recoveredModules(mixedImports)) {
  assert.deepEqual(WebAssembly.Module.imports(module).map(i => [i.name, i.kind]),
    [['slot', 'global'], ['slot', 'function'], ['slot', 'global'], ['done', 'function']])
  function instantiate(unused) {
    const visits = []
    const fields = [new WebAssembly.Global({value: 'i32'}, 42), n => visits.push(n), unused]
    new WebAssembly.Instance(module, {env: {
      get slot() { visits.push('slot'); return fields.shift() },
      get done() { visits.push('done'); return () => visits.push('start') },
    }})
    return visits
  }
  assert.deepEqual(instantiate(new WebAssembly.Global({value: 'i64', mutable: true}, 7n)),
    ['slot', 'slot', 'slot', 'done', 42, 'start'])
  for (const invalid of [undefined, new WebAssembly.Global({value: 'i64'}, 7n),
    new WebAssembly.Global({value: 'i32', mutable: true}, 7)]) {
    assert.throws(() => instantiate(invalid), WebAssembly.LinkError)
  }
}
const allImportKinds = `(module
  (import "host" "table" (table $a 1 2 funcref))
  (import "host" "seed" (global $seed i64))
  (import "host" "event" (tag $event (param i32)))
  (import "host" "visit" (func $visit (param i64)))
  (import "host" "memory" (memory $m 1 2))
  (import "host" "table" (table $b 0 funcref))
  (import "host" "total" (global $total (mut i64)))
  (func $init (global.set $total (global.get $seed)) (call $visit (global.get $total)))
  (start $init))`
for (const module of recoveredModules(allImportKinds)) {
  const expected = ['table', 'seed', 'event', 'visit', 'memory', 'table', 'total']
  assert.deepEqual(WebAssembly.Module.imports(module).map(i => i.name), expected)
  const total = new WebAssembly.Global({value: 'i64', mutable: true}, 0n)
  const host = {
    table: new WebAssembly.Table({initial: 1, maximum: 2, element: 'anyfunc'}),
    seed: 9007199254740993n,
    event: new WebAssembly.Tag({parameters: ['i32']}),
    visit(n) { assert.equal(n, host.seed) },
    memory: new WebAssembly.Memory({initial: 1, maximum: 2}),
    total,
  }
  const lookups = []
  new WebAssembly.Instance(module, {host: new Proxy(host, {
    get(object, name) { lookups.push(name); return object[name] },
  })})
  assert.deepEqual(lookups, expected)
  assert.equal(total.value, host.seed)
  for (const [name, wrong] of [
    ['memory', new WebAssembly.Memory({initial: 0, maximum: 2})],
    ['table', new WebAssembly.Table({initial: 1, element: 'anyfunc'})],
    ['event', new WebAssembly.Tag({parameters: ['f32']})],
  ]) {
    assert.throws(() => new WebAssembly.Instance(module, {host: {...host, [name]: wrong}}), WebAssembly.LinkError)
  }
}
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: `(module
  (global (export "narrow") f32 (f32.const 1))
  (global (export "wide") (mut f64) (f64.const 2))
  (global (export "lanes") (mut v128) (v128.const i32x4 1 2 3 4)))`})
const numericGlobals = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(binaryPath))).exports
for (const module of recoveredModules(`(module
  (import "env" "narrow" (global f32))
  (import "env" "wide" (global (mut f64)))
  (import "env" "lanes" (global (mut v128))))`)) {
  assert.deepEqual(WebAssembly.Module.imports(module).map(i => i.name), ['narrow', 'wide', 'lanes'])
  new WebAssembly.Instance(module, {env: numericGlobals})
  assert.throws(() => new WebAssembly.Instance(module, {env: {...numericGlobals, lanes: numericGlobals.wide}}),
    WebAssembly.LinkError)
}
for (const module of recoveredModules(`(module
  (import "env" "narrow" (global $n f32))
  (import "env" "wide" (global $w (mut f64)))
  (export "first" (global $n)) (export "alias" (global $w)))`, ['alias', 'first'])) {
  const {first, alias} = new WebAssembly.Instance(module, {env: numericGlobals}).exports
  assert.equal(first.value, 1)
  alias.value = 17.5
  assert.equal(numericGlobals.wide.value, 17.5)
  numericGlobals.wide.value = 2
}
for (const module of recoveredModules('(module (import "host" "init" (func $init)) (start $init))')) {
  let calls = 0
  new WebAssembly.Instance(module, {host: {init() { calls++ }}})
  assert.equal(calls, 1)
}
for (const module of recoveredModules(`(module
  (import "env" "callbacks" (table 0 funcref))
  (func $one (result i32) i32.const 1)
  (func $two (result i32) i32.const 2)
  (elem (i32.const 0) $one $two)
  (elem (i32.const 1) $one))`)) {
  const callbacks = new WebAssembly.Table({initial: 2, element: 'anyfunc'})
  new WebAssembly.Instance(module, {env: {callbacks}})
  assert.equal(callbacks.get(0)(), 1)
  assert.equal(callbacks.get(0), callbacks.get(1))
  const short = new WebAssembly.Table({initial: 1, element: 'anyfunc'})
  assert.throws(() => new WebAssembly.Instance(module, {env: {callbacks: short}}), WebAssembly.RuntimeError)
}
for (const module of recoveredModules('(module (func (export "") (result i32) i32.const 19))')) {
  assert.equal(new WebAssembly.Instance(module).exports[''](), 19)
}
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: `(module
  (func (export "ok") (result i32) i32.const 1)
  (global (export "bad") externref (ref.null extern)))`})
const unsupported = reverse()
assert.equal(unsupported.status, 1)
assert.equal(unsupported.stdout, '')
assert.match(unsupported.stderr, /unsupported global type/)
assert.equal(reverse('ok').status, 0)
// Element section with one segment and the invalid flags value 8.
writeFileSync(binaryPath, Buffer.from([0, 97, 115, 109, 1, 0, 0, 0, 9, 2, 1, 8]))
const malformedElements = reverse()
assert.equal(malformedElements.status, 1)
assert.equal(malformedElements.stdout, '')
assert.match(malformedElements.stderr, /invalid Wasm element section/)

// A memory and a parameter compete for the same name.
for (const module of recoveredModules(`(module (memory $x 1)
  (data (i32.const 4) "A")
  (func (export "f") (param $x i32) (result i32) (i32.load $x (local.get $x))))`)) {
  const {f} = new WebAssembly.Instance(module).exports
  assert.equal(f(0), 0)
  assert.equal(f(4), 65)
}
const shadowSource = readFileSync(join(root, 'selected.dx'), 'utf8')
assert.match(shadowSource, /\(memory x 1\)/)
assert.match(shadowSource, /\(p0 i32\/T\)/)
assert.match(shadowSource, /\(memory\/load-i32 x /)

const memoryWat = `(module
  (import "env" "heap" (memory $host 1 2))
  (memory $local 1 2)
  (data (memory $local) (i32.const 0) "A")
  (export "local" (memory $local)) (export "alias" (memory $local))
  (export "external" (memory $host))
  (func (export "read") (result i32) (i32.load8_u $local (i32.const 0))))`
for (const module of recoveredModules(memoryWat, ['local', 'external', 'alias', 'read'])) {
  const heap = new WebAssembly.Memory({initial: 1, maximum: 2})
  const api = new WebAssembly.Instance(module, {env: {heap}}).exports
  assert.equal(api.external, heap)
  assert.equal(api.local, api.alias)
  assert.equal(api.read(), 65)
  new Uint8Array(api.alias.buffer)[0] = 42
  assert.equal(api.read(), 42)
  assert.equal(new Uint8Array(heap.buffer)[0], 0)
  assert.equal(api.local.grow(1), 1)
  assert.equal(api.alias.buffer.byteLength, 131072)
  assert.throws(() => api.alias.grow(1), RangeError)
}
const memorySource = readFileSync(join(root, 'selected.dx'), 'utf8')
for (const fragment of ['(import-memory host ', '(memory local ', '(data d0 local ',
  '(memory/load-byte local ', '(export "external" (memory host))', '(export "alias" (memory local))']) {
  assert.ok(memorySource.includes(fragment), memorySource)
}

const bulkNames = `(module
  (memory $dest 1 2) (memory $src 1) (memory $dup (@name "src") 1)
  (memory $collision (@name "payload") 1)
  (data $bytes "A")
  (func $payload (result i32) (memory.size $collision))
  (func (export "run") (result i32)
    (memory.init $src $bytes (i32.const 0) (i32.const 0) (i32.const 1))
    (memory.fill $src (i32.const 1) (i32.const 66) (i32.const 1))
    (memory.copy $dest $src (i32.const 4) (i32.const 0) (i32.const 2))
    (i32.store8 $dup (i32.const 0) (i32.const 3))
    (i32.add (i32.load16_u $dest (i32.const 4))
      (i32.add (memory.grow $dest (i32.const 1))
        (i32.add (call $payload) (i32.load8_u $dup (i32.const 0)))))))`
for (const module of recoveredModules(bulkNames)) {
  assert.equal(new WebAssembly.Instance(module).exports.run(), 0x4241 + 5)
}
const bulkSource = readFileSync(join(root, 'selected.dx'), 'utf8')
for (const fragment of ['(memory/init src d0 ', '(memory/fill src ', '(memory/copy dest src ',
  '(memory/grow dest ', '(memory/store-byte m2 ', '(memory/size m3)']) {
  assert.ok(bulkSource.includes(fragment), bulkSource)
}

const tableWat = `(module
  (type $unary (func (param i32) (result i32)))
  (import "env" "callbacks" (table $host 1 2 funcref))
  (table $local 2 3 funcref)
  (table $duplicate (@name "local") (export "empty") 0 funcref)
  (func $increment (type $unary) local.get 0 i32.const 1 i32.add)
  (elem (table $local) (i32.const 0) func $increment)
  (export "local" (table $local)) (export "alias" (table $local))
  (export "host" (table $host))
  (func (export "host-call") (param $host i32) (result i32)
    local.get $host i32.const 0 call_indirect $host (type $unary))
  (func (export "apply") (param $local i32) (result i32)
    local.get 0 i32.const 0 call_indirect $local (type $unary)))`
for (const module of recoveredModules(tableWat, ['local', 'apply', 'alias', 'host', 'host-call', 'empty'])) {
  const callbacks = new WebAssembly.Table({element: 'anyfunc', initial: 1, maximum: 2})
  const api = new WebAssembly.Instance(module, {env: {callbacks}}).exports
  assert.equal(api.host, callbacks)
  assert.equal(api.local, api.alias)
  const increment = api.local.get(0)
  callbacks.set(0, increment)
  assert.equal(api['host-call'](9), 10)
  assert.equal(api.empty.length, 0)
  assert.equal(api.apply(41), 42)
  assert.equal(api.alias.get(1), null)
  api.alias.set(0, null)
  assert.throws(() => api.apply(41), WebAssembly.RuntimeError)
  api.local.set(0, increment)
  assert.equal(api.apply(0), 1)
  assert.equal(api.alias.grow(1), 2)
  assert.equal(api.local.length, 3)
  assert.throws(() => api.local.grow(1), RangeError)
}
const tableSource = readFileSync(join(root, 'selected.dx'), 'utf8')
for (const fragment of ['(import-table host ', '(table local ', '(elements local ',
  '(table/call host ', '(table/call local ', '(export "alias" (table local))', '(table t2 ']) {
  assert.ok(tableSource.includes(fragment), tableSource)
}
for (const module of recoveredModules(tableWat, ['local'])) {
  const api = new WebAssembly.Instance(module, {
    env: {callbacks: new WebAssembly.Table({element: 'anyfunc', initial: 1, maximum: 2})},
  }).exports
  assert.equal(api.local.get(0)(41), 42)
}
for (const [field, message] of [
  ['(global (export "field") externref (ref.null extern))', /unsupported global type at index 0/],
  ['(table (export "field") 1 externref)', /unsupported table at index 0/],
  ['(export "field" (global 7))', /unknown global index/],
  ['(export "field" (memory 7))', /unsupported memory index/],
  ['(export "field" (tag 7))', /unsupported Wasm tag at index 7/],
]) {
  execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {
    input: `(module (func (export "valid") (result i32) i32.const 1) ${field})`,
  })
  const failed = reverse('valid', 'field')
  assert.equal(failed.status, 1)
  assert.equal(failed.stdout, '')
  assert.match(failed.stderr, message)
}
const invalidSeed = file('invalid-seed.wat', `(module
  (global (mut i64) (i64.const 7)) (global $copy i64 (global.get 0))
  (func (export "read") (result i64) global.get $copy))`)
execFileSync('wasm-tools', ['parse', invalidSeed, '-o', join(root, 'out.wasm')])
const mutableSeed = reverse('read')
assert.equal(mutableSeed.status, 1)
assert.equal(mutableSeed.stdout, '')
assert.match(mutableSeed.stderr, /expected an immutable global at index 0/)

{
  file('format/tools/markdown.mjs', readFileSync('tools/markdown.mjs'))
  const formatter = file('format/tools/indent-dx.mjs', readFileSync('tools/indent-dx.mjs'))
  const input = [
    '( ; trait/private&object in a comment',
    '  trait/private&object Count :type T :pack pack (current [Self] i32/T))',
    '(fn example [] text/T "(trait/private&object")',
    '(trait/private&objects)',
    '(trait/view&private T :of Read :pack pack)',
    '',
  ]
  const source = file('format/sample.dx', input.join('\n'))
  assert.equal(spawnSync(process.execPath, [formatter, '--check']).status, 1)
  execFileSync(process.execPath, [formatter])
  input[1] = input[1].replace('private&object', 'object&private')
  input[4] = input[4].replace('view&private', 'private&view')
  assert.equal(readFileSync(source, 'utf8'), input.join('\n'))
  execFileSync(process.execPath, [formatter, '--check'])
}

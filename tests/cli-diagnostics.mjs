import assert from 'node:assert/strict'
import {join} from 'node:path'
import {root, file, run, rejected, project} from './cli-fixture.mjs'

const {entry} = project()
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
  ['(struct Row [(ok i32/T)\n  (flag OnlyEq)] :derive [e/Eq o/Ord])', 'flag', '3:9'],
  ['(enum Row (A i32/T) (B i32/T ; OnlyEq\r\n    OnlyEq) :derive [e/Eq o/Ord])', 'B[2]', '3:5'],
]) {
  const path = file('one/math.dx', '(import std/equal :as e) (import std/order :as o) (struct OnlyEq [] :derive [e/Eq])\n' + declaration)
  rejected(['--file', entry, '--root', root],
    `${path}:${position}: cannot derive implementation for Row: field ${field} requires OnlyEq to implement o/Ord`)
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

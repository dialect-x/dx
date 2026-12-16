import {root, file, rejected, project, selected} from './cli-fixture.mjs'

const {entry} = project()
rejected([[
  '(import std/fold :as f)', '(import std/map)', '(import std/hash :as h)', '(struct Token [])',
  '(fn bad [] (map/T Token i32/T)', '  (f/count-by (array/literal _ 1) (lambda [_] (new Token))))',
].join('\n')], "<input>:6:4: 'f/count-by' requires Token to implement h/Hash")
rejected([[
  '(import std/fold :as f)', '(import std/option)', '(import std/order :as o)', '(struct Token [])',
  '(fn bad [] (option/T i32/T)', '  (f/min-by (array/literal _ 1 2) (lambda [_] (new Token))))',
].join('\n')], "<input>:6:4: 'f/min-by' requires Token to implement o/Ord")
rejected([[
  '(import std/fold :as f)', '(import std/option)', '(fn bad [] (option/T i32/T)',
  '  (f/reduce (array/literal _ 1 2) (lambda [a b] (< a b))))',
].join('\n')], '<input>:4:49: lambda result expects i32/T, got bool/T')
rejected(['(import std/default :as d)\n(struct Token [])\n(fn bad [] Token (d/value))'],
  "<input>:3:19: 'd/value' requires Token to implement d/T")
rejected(['(import std/equal :as e)\n(fn bad [] bool/T (method e/Eq equal 1 false))'],
  "<input>:2:40: argument 2 of 'equal' expects i32/T, got bool/T")
rejected(['(trait A (code [Self] i32/T)) (trait B (code [Self] i32/T)) (trait Both :extends A B)\n(fn bad [] i32/T (method Both ; code\r\n  code 1))'],
  "<input>:3:3: method 'code' is ambiguous in trait 'Both'")
rejected(['--module-source', 'one/math', '(fn n [] i32/T (method Missing code 0))', '--file', entry, '--root', root],
  "one/math:1:24: unknown trait 'Missing'")
const traitEntry = file('roles.dx', '(import roles/child)')
const parent = file('roles/base.dx', '(trait Base\n  (copy [Self] (array/T Self)))')
const child = file('roles/child.dx', '(import roles/base :as b) (trait/object Child :type T :pack pack :extends b/Base)')
const escape = 'Self is only allowed as the first object method parameter' + (selected
  ? ', the entire result, a success payload of option/T or result/T or the successor in an optional pair with or without an outer result/T'
  : '')
rejected(['--check-file', traitEntry], parent + ':2:25: ' + escape)
file('roles/child.dx', '(trait/object Copy :type T :pack pack\n  (copy [Self] (array/T Self)))')
rejected(['--check-file', traitEntry], child + ':2:25: ' + escape)
file('roles/child.dx', '(trait/private&object&private Read :type T :pack pack (current [Self] i32/T))')
rejected(['--check-file', traitEntry], child + ":1:2: repeated trait modifier 'private'")
for (const bound of ['missing', 'base/Missing']) {
  file('roles/child.dx', `(import roles/base)\n(trait/view T :of ${bound} :pack make)`)
  rejected(['--check-file', traitEntry], `${child}:2:19: unknown trait '${bound}'`)
}
file('roles/child.dx', '(trait/private&object Read :type T :pack pack (current [Self] i32/T))')
for (const name of ['current', 'pack']) {
  file('roles.dx', `(import roles/child :as c)\n(fn f [] i32/T (c/${name} 3))`)
  rejected(['--check-file', traitEntry], `${traitEntry}:2:17: unbound name 'c/${name}'`)
}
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
for (const [imports, bound] of [
  ['', 'hash/Hash'],
  ['(import std/hash :as h)', 'h/Hash'],
]) {
  const source = `(import std/map) ${imports}\n(fn (f K) [] (map/T K bool/T) (map/create))`
  rejected([source], `<input>:2:32: 'map/create' requires K to implement ${bound}`)
}
const missingBound = '(import std/set :as s)\n(struct Key [])\n(fn sorted [(xs (s/T Key))] (array/T Key)\n  ((s/values Key) xs))'
const boundFile = file('one/math.dx', missingBound)
rejected(['--file', entry, '--root', root],
  boundFile + ":4:5: 's/values' requires Key to implement order/Ord")
rejected(['(import std/list :as items)\n(fn f [] i32/T (let unused (items/empty) 0))'],
  "<input>:2:29: cannot infer type argument 'Item' for 'items/empty'")

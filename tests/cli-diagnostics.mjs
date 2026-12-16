import assert from 'node:assert/strict'
import {join} from 'node:path'
import {root, file, run, rejected, project, selected} from './cli-fixture.mjs'

const {entry} = project()
for (const [parameters, body, column] of [
  ['[n]', 'n', 5],
  ['[(n i32/T)] unit/T', '(+ n 1)', 5],
  ['[n]', '(return n)', 13],
]) {
  const visitor = file('visitor.dx', [
    '(import std/iter)', '(fn visit [] unit/T',
    '  (iter/for-each (iter/range 0 0) (lambda ' + parameters + ' ; result follows\r',
    '    ' + body + ')))',
  ].join('\n'))
  const diagnostic = visitor + ':4:' + column + ': lambda result expects unit/T, got i32/T'
  rejected(['--file', visitor], diagnostic)
  rejected(['--check-file', file('use-visitor.dx', '(import visitor) (fn run [] unit/T (visitor/visit))')], diagnostic)
}
for (const name of ['iter/to-list', 'iter/to-array']) {
  rejected(['(import std/iter)\n(' + name + ' (iter/range 0 3))'], "<input>:2:2: unbound name '" + name + "'")
}
if (selected) {
  for (const name of ['i64', 'bool', 'unit', 'Bytes', 'Array']) {
    const array = name === 'Array'
    rejected(['(fn f [(x ' + (array ? '(Array i32/T)' : name) + ')] unit/T ())'],
      "<input>:1:" + (array ? 12 : 11) + ": unknown type '" + name + "'")
  }
  for (const [expr, column, operand, op] of [
    ['(b/&& false 1)', 26, 2, '&&'], ['(b/|| true 1)', 25, 2, '||'], ['(b/! 0)', 19, 1, '!'],
  ]) {
    rejected(['(import std/bool :as b)\n(fn f [] b/T ' + expr + ')'],
      "<input>:2:" + column + ": argument " + operand + " of 'b/" + op + "' expects bool/T, got i32/T")
  }
  rejected(['(import std/iter) (import std/result)\n' +
    '(fn bad [] (result/T unit/T bool/T) (iter/try-for-each (iter/range 0 0) (lambda [i] (variant result/T Ok i))))'],
    "<input>:2:106: argument 1 of 'Ok' expects unit/T, got i32/T")
  rejected(['(import std/iter) (import std/pair) (struct Item [])\n' +
    '(fn run [(xs (iter/T Item))] (iter/T (pair/T Item i32/T)) (iter/enumerate xs))'],
    '<input>:2:59: function result expects (iter/T (pair/T Item i32/T)), got (iter/T (pair/T i32/T Item))')
}
const callbacks = file('callback.dx', `(import std/result :as r)
(fn run [] unit/T
  (let actions (array/literal (-> i32/T (r/T _ _))
    (lambda [n] (variant r/T Ok n))
    (lambda [n] (variant r/T Ok false))) ()))`)
rejected(['--check-file', callbacks], callbacks + ":5:33: argument 1 of 'Ok' expects i32/T, got bool/T")

// Earlier occurrences include a valid local and a string.
// The final symbol is unbound.
const typo = file('one/math.dx', '(fn n [] i32/T\r\n  (let amount 42 (do "🙂 amout" amout)))')
rejected(['--file', entry, '--root', root], typo + ":2:32: unbound name 'amout'. Did you mean 'amount'?")
file('shape.dx', '(struct (Box A) [(mut count A) (court A)])')
const fieldTypo = file('one/math.dx', '(import shape :as s)\n(fn n [(box (s/Box i32/T))] unit/T\n  (set box coust 42))')
rejected(['--file', entry, '--root', root],
  fieldTypo + ":3:12: record '(s/Box i32/T)' has no field 'coust'. Did you mean 'count'?")
const frozen = file('one/math.dx', '(import shape :as s)\n(fn n [(box (s/Box i32/T))] unit/T\n  (set box court 42))')
rejected(['--file', entry, '--root', root],
  frozen + ":3:12: field 'court' of record '(s/Box i32/T)' is immutable")
const caseTypo = file('one/math.dx', '(import std/option :as o)\n(fn n [] (o/T i32/T)\n  (variant _ Smoe 42))')
rejected(['--file', entry, '--root', root],
  caseTypo + ":3:14: unknown case 'Smoe' for (o/T i32/T). Did you mean 'Some'?")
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
file('one/math.dx', nested.replace('short/absent', 'short/id'))
assert.equal(run('--file', entry, '--root', root), 64)

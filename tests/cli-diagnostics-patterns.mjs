import assert from 'node:assert/strict'
import {compileFile, file, run, rejected, selected} from './cli-fixture.mjs'

const mutated = file('mutated.dx', `(enum E (A) (B) (C (array/T bool/T)))
(fn run [(e E)] i32/T
  (match e
    ((:or (A) (B) (C (:array true))) 1)
    ((C (:as (:array false) xs)) :when (do (array/set xs 0 true) false) 2)
    ((C (:array)) 3)
    ((C (:array false)) 4)
    ((C (:array _ _ :rest)) 5)))`)
rejected(['--check-file', mutated], mutated + ':3:4: match on (array/T bool/T) is missing case (:array true)')

const patternEntry = file('patterns.dx', '(import patterns/model)')
const patternModel = file('patterns/model.dx', `(enum Kind (A) (B))
(struct R [(kind Kind)])
(fn f [(r R)] i32/T
  (match r
    ({kind (A)} 0)
    ({kind (:or (B)
      (A))} 1)))`)
rejected(['--check-file', patternEntry], patternModel + ':7:7: unreachable match pattern')

if (selected) {
  const program = compileFile(`
    (import/fn next "host" "next" [] (Nullable any/T))
    (fn classify [] i32/T
      (match (next)
        (null 0)
        ((:is i31/T n) :when (> (i32/from-i31 n) 0) (i32/from-i31 n))
        ((:is (array/T i32/T) (:array n)) (+ 1 n))
        ((:is eq/T obj) (if (ref/same obj obj) -1 -2))
        ((non-null _) -3)))
    (fn items [] (array/T i32/T) (array/literal _ 42))`)
  let calls = 0
  let value
  const {classify, items} = new WebAssembly.Instance(new WebAssembly.Module(program), {
    host: {next() { calls++; return value }},
  }).exports
  for (const [input, expected] of [[null, 0], [7, 7], [-7, -1], [items(), 43],
    [{}, -3], ['text', -3], [true, -3], [undefined, -3]]) {
    value = input
    calls = 0
    assert.equal(classify(), expected)
    assert.equal(calls, 1)
  }

  file('patterns/model.dx', `(fn f [(n i32/T)] bool/T
  (match n
    ((:or (:or 1 2) (:or 3
      2)) :when false true)
    (_ false)))`)
  rejected(['--check-file', patternEntry], patternModel + ':4:7: unreachable match pattern')
  for (const [type, pattern, token, reason] of [
    ['(array/T i32/T)', ':array x :rest', 'x', "duplicate binding 'x'"],
    ['byte-array/T', ':bytes :rest', '42', 'expected a binding name after :rest'],
    ['(array/T bool/T)', ':array :rest', '(:array x)', 'expected a binding name after :rest'],
  ]) {
    file('patterns/model.dx', `(fn f [(xs ${type})] i32/T
  (match xs
    ((${pattern}
      ${token}) 1)
    (_ 0)))`)
    rejected(['--check-file', patternEntry], patternModel + ':4:7: ' + reason)
  }
  file('patterns/model.dx', `(fn f [(xs (array/T bool/T))] i32/T
  (match xs
    ((:array :rest tail) (array/length tail))
    ((:array) 0)))`)
  rejected(['--check-file', patternEntry], patternModel + ':4:6: unreachable match pattern')
}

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
  ['(list a :b)', ':b', "unexpected keyword ':b' in pair pattern. Use a name, _ or a nested pattern"],
  ['(map x :y)', 'x', "field 'x' needs a binding. Use {:x} or {x name}"],
  ['{:true}', ':true', "expected a binding name after ':' in a record pattern"],
  ['[a 1]', '1', 'expected a binding name, _ or a nested pattern'],
  ['{42}', '42', 'expected a field name. Use {:field} or {field name}'],
  ['{x [a b c]}', '[', 'pair pattern expects two entries, got 3. Use [left right]'],
  ['[a :b]', ':b', "unexpected keyword ':b' in pair pattern. Use a name, _ or a nested pattern"],
  ['{x :y}', 'x', "field 'x' needs a binding. Use {:x} or {x name}"],
]) {
  const line = `  (do "🙂" (let ${pattern} 1 0)))`
  file('patterns/model.dx', '(fn read [] i32/T\n' + line)
  const column = [...line.slice(0, line.indexOf(token))].length + 1
  rejected(['--check-file', patternEntry], `${patternModel}:2:${column}: ${message}`)
}

file('patterns/model.dx', '(fn bad [] i32/T (let/* [([a [b]] missing)] 1))')
rejected(['--check-file', patternEntry], patternModel + ':1:30: pair pattern expects two entries, got 1. Use [left right]')

const aliasEntry = file('aliases.dx', '(import pkg/left) (fn answer [] i32/T 0)')
const aliasLeft = file('pkg/left.dx', '(import pkg/right :as r)\r\n(type/alias A (array/T ; r/B\r\n  r/B))')
file('pkg/right.dx', '(import pkg/left :as l) (type/alias B l/A)')
rejected(['--file', aliasEntry], aliasLeft + ':3:3: cyclic type alias: pkg/right/B -> pkg/left/A -> pkg/right/B')
file('pkg/right.dx', '(type/alias (Items T) (array/T T))')
file('pkg/left.dx', '(import pkg/right :as r)\r\n(type/alias A (array/T ; r/Items\r\n  (r/Items i32/T bool/T)))')
rejected(['--file', aliasEntry], aliasLeft + ":3:4: type alias 'r/Items' expects 1 type argument, got 2")
file('pkg/left.dx', '(import pkg/right :as r)\r\n(fn (unused A) [(x A)] (array/T\r\n  r/Items) (trap))')
rejected(['--file', aliasEntry], aliasLeft + ":3:3: type alias 'r/Items' expects 1 type argument, got 0")
file('pkg/left.dx', '(import pkg/right :as r)\r\n(type/alias Names (array/T\r\n  (r/Items)))')
rejected(['--file', aliasEntry], aliasLeft + ":3:4: type alias 'r/Items' expects 1 type argument, got 0")
file('pkg/left.dx', '(import pkg/right :as r)\n(fn (copy A) [(x (r/Items A))] (r/Items A) x)')
assert.equal(run('--file', file('alias-use.dx', '(import pkg/left :as l) (fn answer [] i32/T (array/get (l/copy (array/literal i32/T 42)) 0))')), 42)
assert.equal(run(`
  (type/alias Chain Node)
  (enum Node (End) (Next Chain))
  (fn answer [] i32/T
    (match (variant Chain Next (variant Chain End))
      ((Next (End)) 42)
      (_ 0)))`), 42)

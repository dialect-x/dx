import assert from 'node:assert/strict'
import {join} from 'node:path'
import {root, file, run, rejected, project, selected} from './cli-fixture.mjs'

const {entry} = project()

// Keep the innermost error even when direct and explicit calls alternate.
for (const [operand, diagnostic] of [
  ['(as i32/T false)', selected ? ':2:13: ascription expects i32/T, got bool/T' : 'TypeMismatch("i32/T", "bool/T")'],
  ['(apply id)', ":2:4: 'apply' expects 1 argument, got 0"],
  ['(apply id 3 4)', ":2:4: 'apply' expects 1 argument, got 2"],
]) {
  const path = file('nested.dx', '(fn (id A) [(x A)] A x) (fn run [] i32/T ' +
    '(id (apply id '.repeat(2000) + '\n  ' + operand + ')'.repeat(4001))
  rejected(['--file', path], diagnostic.startsWith(':') ? path + diagnostic : diagnostic)
}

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

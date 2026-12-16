// Compare the two test runners in an isolated workspace owned by the self-host check.
import './reference.mjs'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {globSync, mkdirSync, readdirSync, writeFileSync} from 'node:fs'
import {join, sep} from 'node:path'
import {fileURLToPath} from 'node:url'

const features = ['-W', 'gc=y,function-references=y,tail-call=y,exceptions=y']
const [command, cwd] = process.argv.slice(2)
mkdirSync(cwd)
checkSuites(command, cwd)

function checkSuites(command, cwd) {
  const launcher = fileURLToPath(new URL('../dx', import.meta.url))
  function compare(args, status, dir = process.cwd()) {
    const options = {cwd: dir, encoding: 'utf8'}
    const reference = spawnSync(launcher, ['test', ...args], options)
    const actual = spawnSync(launcher, ['test', '--compiler', command, ...args], options)
    assert.equal(reference.status, status, reference.stderr)
    assert.equal(actual.status, status, actual.stderr)
    assert.equal(actual.stdout, reference.stdout)
    assert.equal(actual.stderr, reference.stderr)
    return actual.stderr
  }
  // Discover and run the entire checkout with the candidate.
  // The frozen reference can only parse the shared suites.
  // Compiler tests import the current implementation, which uses newer dX syntax.
  const candidateOnly = ['compiler' + sep, join('tests', 'standalone') + sep]
  const sharedFile = file => !candidateOnly.some(prefix => file.startsWith(prefix))
  const files = globSync('**/*.test.dx', {exclude: ['**/node_modules/**', '**/_build/**']})
  function output(args) {
    const run = spawnSync(launcher, ['test', ...args], {encoding: 'utf8'})
    assert.equal(run.status, 0, run.stderr)
    assert.equal(run.stderr, '')
    return run.stdout.trimEnd().split('\n')
  }
  const listed = output(['--compiler', command, '--list'])
  const discovered = [...new Set(listed.map(line => line.split(':')[0]))]
  assert.deepEqual(discovered.toSorted(), files.toSorted())
  const shared = discovered.filter(sharedFile)
  assert.deepEqual(listed.filter(sharedFile), output(['--list', ...shared]))
  const options = ['--jobs', '2', '--seed', '-2', '--cases', '5']
  const actual = output(['--compiler', command, ...options])
  const reference = output([...options, ...shared])
  assert.equal(actual.pop(), `${listed.length} passed, 0 failed, 0 file errors`)
  assert.equal(actual.length, listed.length)
  for (const [i, line] of listed.entries()) {
    const name = line.replace(/:(\d+):(\d+) /, ' · ')
    assert.ok(actual[i].startsWith('ok ' + name), line)
  }
  const common = actual.filter(line => sharedFile(line.slice('ok '.length)))
  assert.equal(reference.pop(), `${common.length} passed, 0 failed, 0 file errors`)
  assert.deepEqual(common, reference)
  writeFileSync(join(cwd, 'helper.dx'), '(fn ok [] bool/T true) (test "imported" false)', {flag: 'wx'})
  writeFileSync(join(cwd, 'suite.dx'), `(import helper)
(memory scratch 1)
(global (mut visits) i32/T 0)
(fn/private fresh [] bool/T
  (let n (memory/load-i32 scratch 0)
    (do
      (memory/store-i32 scratch 0 1)
      (global/set visits (+ (global/get visits) 1))
      (and (= n 0) (= (global/get visits) 1)))))
(test "isolated" (and (fresh) (helper/ok)))
(test "fresh cases" [seed] (fresh))
(test "false 🙂" false)
(test "replay" [n]
  (! (= n 2)))`.replaceAll('\n', '\r\n'), {flag: 'wx'})
  compare(['--list', '--jobs', '1', 'suite.dx'], 0, cwd)
  writeFileSync(join(cwd, 'list-invalid.dx'), '(test "wanted" true)\n(test "other" 42)', {flag: 'wx'})
  compare(['--list', '--filter', 'wanted', 'list-invalid.dx'], 1, cwd)
  compare(['--cases', '4', 'suite.dx'], 1, cwd)
  compare(['--filter', 'fresh', 'suite.dx'], 0, cwd)
  compare(['--seed', '2', '--cases', '1', '--filter', 'replay', 'suite.dx'], 1, cwd)
  mkdirSync(join(cwd, 'guide'))
  writeFileSync(join(cwd, 'guide/helper.dx'), '(fn ok [] bool/T true)', {flag: 'wx'})
  const guide = 'guide/examples.md'
  writeFileSync(join(cwd, guide), [
    '~~~dx', '(import missing)', '; (test "ignored" false)', '(unfinished', '~~~',
    '~~~dx', '(import helper)', '(test "same" (helper/ok))', '~~~',
    '~~~dx', '(test "same" [seed]', '  (= seed 0))', '~~~',
  ].join('\r\n'), {flag: 'wx'})
  compare(['--list', guide], 0, cwd)
  compare(['--cases', '2', guide], 1, cwd)
  writeFileSync(join(cwd, 'numbers.dx'), `
(test "wide" (let n (i64/literal "8") (i64/= n (i64/literal "2"))))
(test "single" (f32/= (f32/literal "1.25") (f32/literal "4.5")))
(test "double" (do () (f64/= (f64/literal 1.25) (f64/literal 4.5))))
`, {flag: 'wx'})
  compare(['numbers.dx'], 1, cwd)
  writeFileSync(join(cwd, 'text.test.dx'), '(import std/text) (test "std" (text/= "a" "a"))', {flag: 'wx'})
  compare(['text.test.dx'], 0, cwd)
  writeFileSync(join(cwd, 'difference.dx'), `(import std/text)
(global (mut visits) i32/T 0)
(fn/private once [(index i32/T) (value text/T)] text/T
  (if (= (global/get visits) index)
    (do (global/set visits (+ index 1)) value)
    (trap)))
(test "order" (let prefix "a" (text/= (once 0 prefix) (once 1 "ab"))))
(test "scalar" (do () (text/= "hi🙂" "hi🙃")))
(test "empty" (text/= "" "a"))
(test "numeric" (= 4 5))
(test "mixed pass" (text/= "same" "same"))
`, {flag: 'wx'})
  const differences = compare(['difference.dx'], 1, cwd)
  assert.match(differences, /expected: "ab"\n    actual: "a"\n  first difference at UTF-16 offset 1/)
  assert.match(differences, /expected: "hi🙃"\n    actual: "hi🙂"\n  first difference at UTF-16 offset 2/)
  assert.match(differences, /expected: "a"\n    actual: ""\n  first difference at UTF-16 offset 0/)
  writeFileSync(join(cwd, 'equality.dx'), `(import std/equal :as e)
(import std/text :as t)
(struct Key [(id i32/T)])
(struct Hidden [(n i32/T)] :derive [e/Eq])
(struct Point [(x i32/T)] :derive [e/Eq t/Display])
(global (mut step) i32/T 0)
(fn visit [(n i32/T)] unit/T
  (if (= n (global/get step)) (global/set step (+ n 1)) (trap)))
(fn make [(n i32/T)] Key (do (visit n) (new Key n)))
(fn compare [(a Key) (b Key)] bool/T
  (do (visit 2) (= (get a id) (get b id))))
(fn show [(k Key)] text/T
  (do (visit (+ 3 (get k id))) "key"))
(impl e/Eq Key (equal compare))
(impl t/Display Key (display show))
(fn same [(a i32/T) (b i32/T)] bool/T false)
(test "integer" (e/same 4 8))
(test "wide" (e/same (i64/literal "5000000000") (i64/literal "3")))
(test "boolean" (e/same true false))
(test "text" (e/same "a" "b"))
(test "derived" (e/same (new Point 4) (new Point 8)))
(test "array" (e/same (array/literal _ 1 2) (array/literal _ 3)))
(test "effects" (e/same (make 0) (make 1)))
(test "pass" (do (make 0) (make 1) (e/same (new Key 1) (new Key 1))))
(test "hidden" (e/same (new Hidden 1) (new Hidden 2)))
(test "no bound" (e/same (array/literal _ (new Hidden 1)) (array/literal _ (new Hidden 2))))
(test "local" (same 1 2))
(fn value [(n i32/T)] i32/T (do (visit n) n))
(test "reversed" (e/same :right (value 0) :left (value 1)))
`, {flag: 'wx'})
  const equality = compare(['equality.dx'], 1, cwd)
  assert.match(equality, /expected: false\n    actual: true/)
  assert.match(equality, /expected: 3\n    actual: 5000000000/)
  assert.match(equality, /expected: 0\n    actual: 1/)
  assert.ok(equality.includes('expected: "(Point {x 8})"'))
  assert.ok(equality.includes('actual: "[1 2]"'))
  assert.ok(equality.includes('both values display as "key"'))
  assert.doesNotMatch(equality, /unreachable|FAIL pass/)
  assert.equal(equality.match(/expected:/g).length, 7)
  const guides = '.claude/skills/dx/references'
  compare(['README.md', ...readdirSync(guides).filter(name => name.endsWith('.md')).map(name => join(guides, name))], 0)
  const compile = input => spawnSync('wasmtime', [...features, command, 'tests'], {input, timeout: 10000})
  // Retrying a nested body without new evidence doubles the work at each level.
  let nested = '(array/literal _)'
  for (let i = 0; i < 24; i++) {
    nested = `(if true (lambda [(x i32/T)] ${nested}) (lambda [y] (array/literal _)))`
  }
  const empty = compile('(fn unused [] bool/T true)')
  assert.equal(empty.status, 0, empty.stderr.toString())
  assert.deepEqual(WebAssembly.Module.exports(new WebAssembly.Module(empty.stdout)), [])
  for (const [source, diagnostic] of [
    ['(test "dup" true)\n(test "dup" false)', /2:2: duplicate test 'dup'/],
    ['(test "bad" 1)', /1:13: test expects bool\/T/],
    ['(test "bad" [a b] true)', /expected .*seed/],
    [`(test "nested" (let make ${nested} true))`, /cannot infer array element type/],
    ['(test "   " true)', /expected .*boolean-expression/],
  ]) {
    const result = compile(source)
    assert.ifError(result.error)
    assert.equal(result.status, 1)
    assert.equal(result.stdout.length, 0)
    assert.match(result.stderr.toString(), diagnostic)
  }
}

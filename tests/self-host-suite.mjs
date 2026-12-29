import {compilerFeatures, projectHeap} from '../tools/standalone.mjs'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {globSync, mkdirSync, writeFileSync} from 'node:fs'
import {join, resolve, sep} from 'node:path'
import {fileURLToPath} from 'node:url'

const [input, cwd, ...extra] = process.argv.slice(2)
if (!cwd || extra.length) {
  throw new Error('Usage: node tests/self-host-suite.mjs COMMAND.wasm NEW_DIRECTORY')
}
const command = resolve(input)
mkdirSync(cwd)
checkModules(command)
checkSuites(command, cwd)

function checkSuites(command, cwd) {
  const launcher = fileURLToPath(new URL('../dx', import.meta.url))
  function compare(args, status, dir = process.cwd()) {
    const options = {cwd: dir, encoding: 'utf8'}
    const actual = spawnSync(launcher, ['test', '--compiler', command, ...args], options)
    assert.ifError(actual.error)
    assert.equal(actual.status, status, actual.stderr)
    return status === 0 ? actual.stdout : actual.stderr
  }
  // Discover and run the entire checkout with the candidate.
  const files = globSync('**/*.test.dx', {exclude: ['**/node_modules/**', '**/_build/**']})
  function output(args) {
    const run = spawnSync(launcher, ['test', ...args], {encoding: 'utf8', maxBuffer: 16 * 1024 * 1024})
    assert.ifError(run.error)
    assert.equal(run.status, 0, run.stderr)
    assert.equal(run.stderr, '')
    return run.stdout.trimEnd().split('\n')
  }
  // Execution caches the test bodies and their locations together for listing.
  const candidate = ['--compiler', command]
  const actual = output(candidate)
  const listed = output([...candidate, '--list'])
  const discovered = [...new Set(listed.map(line => line.split(':')[0]))]
  assert.deepEqual(discovered.toSorted(), files.toSorted())
  // Explicit absolute roots must preserve argument order and every test location.
  const roots = [...new Set(files.map(file => file.split(sep)[0]))].sort().reverse()
  const explicit = output([...candidate, '--list', ...roots.map(root => resolve(root))])
  const byRoot = Map.groupBy(listed, line => line.split(':')[0].split(sep)[0])
  assert.deepEqual(explicit, roots.flatMap(root => byRoot.get(root)).map(line => process.cwd() + sep + line))
  const summary = actual.pop()
  assert.equal(summary, `${listed.length} passed, 0 failed, 0 file errors`)
  assert.equal(actual.length, listed.length)
  const suffix = ' (100 cases)'
  for (const [i, line] of listed.entries()) {
    const name = 'ok ' + line.replace(/:(\d+):(\d+) /, ' · ')
    assert.ok(actual[i] === name || actual[i] === name + suffix, line + ' vs ' + actual[i])
  }
  console.log(summary + ' across ' + files.length + ' files in discovery order')
  writeFileSync(join(cwd, 'helper.dx'), '(export/fn ok [] bool/T true) (test "imported" false)', {flag: 'wx'})
  writeFileSync(join(cwd, 'suite.dx'), `(import helper)
(export/memory scratch 1)
(global (mut visits) i32/T 0)
(fn fresh [] bool/T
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
  assert.equal(compare(['--list', '--jobs', '1', 'suite.dx'], 0, cwd), `suite.dx:10:18 isolated
suite.dx:11:28 fresh cases
suite.dx:12:17 false 🙂
suite.dx:14:3 replay
`)
  writeFileSync(join(cwd, 'list-invalid.dx'), '(test "wanted" true)\n(test "other" 42)', {flag: 'wx'})
  assert.match(compare(['--list', '--filter', 'wanted', 'list-invalid.dx'], 1, cwd),
    /list-invalid\.dx:2:15: test expects bool\/T, got i32\/T/)
  const failures = compare(['--cases', '4', 'suite.dx'], 1, cwd)
  assert.match(failures, /suite\.dx:12:17: FAIL false 🙂/)
  assert.match(failures, /case 3 of 4, replay with --seed 2 --cases 1/)
  assert.doesNotMatch(failures, /FAIL isolated|FAIL fresh cases/)
  compare(['--filter', 'fresh', 'suite.dx'], 0, cwd)
  assert.match(compare(['--seed', '2', '--cases', '1', '--filter', 'replay', 'suite.dx'], 1, cwd),
    /case 1 of 1, replay with --seed 2 --cases 1/)
  mkdirSync(join(cwd, 'guide'))
  writeFileSync(join(cwd, 'guide/helper.dx'), '(export/fn ok [] bool/T true)', {flag: 'wx'})
  const guide = 'guide/examples.md'
  writeFileSync(join(cwd, guide), [
    '~~~dx', '(import missing)', '; (test "ignored" false)', '(unfinished', '~~~',
    '~~~dx', '(import helper)', '(test "same" (helper/ok))', '~~~',
    '~~~dx', '(test "same" [seed]', '  (= seed 0))', '~~~',
  ].join('\r\n'), {flag: 'wx'})
  assert.equal(compare(['--list', guide], 0, cwd), guide + ':8:14 same\n' + guide + ':12:3 same\n')
  assert.ok(compare(['--cases', '2', guide], 1, cwd).includes(guide + ':12:3: FAIL same'))
  writeFileSync(join(cwd, 'numbers.dx'), `
(test "wide" (let n (i64/literal "8") (i64/= n (i64/literal "2"))))
(test "single" (f32/= (f32/literal "1.25") (f32/literal "4.5")))
(test "double" (do () (f64/= (f64/literal 1.25) (f64/literal 4.5))))
`, {flag: 'wx'})
  const numbers = compare(['numbers.dx'], 1, cwd)
  assert.match(numbers, /expected: 2\n    actual: 8/)
  assert.equal(numbers.match(/expected: 4\.5\n    actual: 1\.25/g)?.length, 2)
  writeFileSync(join(cwd, 'text.test.dx'), '(import std/text) (test "std" (text/= "a" "a"))', {flag: 'wx'})
  compare(['text.test.dx'], 0, cwd)
  writeFileSync(join(cwd, 'difference.dx'), `(import std/text)
(global (mut visits) i32/T 0)
(fn once [(index i32/T) (value text/T)] text/T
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
(export/struct Key [(id i32/T)])
(export/struct Hidden [(n i32/T)] :derive [e/Eq])
(export/struct Point [(x i32/T)] :derive [e/Eq t/Display])
(global (mut step) i32/T 0)
(export/fn visit [(n i32/T)] unit/T
  (if (= n (global/get step)) (global/set step (+ n 1)) (trap)))
(export/fn make [(n i32/T)] Key (do (visit n) (new Key n)))
(export/fn compare [(a Key) (b Key)] bool/T
  (do (visit 2) (= (get a id) (get b id))))
(export/fn show [(k Key)] text/T
  (do (visit (+ 3 (get k id))) "key"))
(impl e/Eq Key (equal compare))
(impl t/Display Key (display show))
(export/fn same [(a i32/T) (b i32/T)] bool/T false)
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
(export/fn value [(n i32/T)] i32/T (do (visit n) n))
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
}

function checkModules(command) {
  function compile(input) {
    // Reuse Wasmtime's compiled code from the project checks when discovery starts alongside other suites.
    const run = spawnSync('wasmtime', ['-W', compilerFeatures, '-O', projectHeap, command, 'tests'], {input, timeout: 10000})
    assert.ifError(run.error)
    return run
  }
  function check(source, bodies) {
    const result = compile(source)
    assert.equal(result.status, 0, result.stderr.toString())
    const module = new WebAssembly.Module(result.stdout)
    const sections = WebAssembly.Module.customSections(module, 'dx.tests')
    assert.equal(sections.length, 1)
    const ranges = new DataView(sections[0])
    assert.equal(ranges.byteLength, 16 * bodies.length)
    for (const [i, body] of bodies.entries()) {
      const start = source.indexOf(body)
      assert.ok(start >= 0)
      const lines = source.slice(0, start).split(/\r\n?|\n/)
      assert.equal(ranges.getUint32(i * 16, true), start)
      assert.equal(ranges.getUint32(i * 16 + 4, true), start + body.length)
      assert.equal(ranges.getUint32(i * 16 + 8, true), lines.length)
      assert.equal(ranges.getUint32(i * 16 + 12, true), [...lines.at(-1)].length + 1)
    }
    return new WebAssembly.Instance(module).exports
  }
  assert.deepEqual(Object.keys(check('(export/fn unused [] bool/T true)', [])), [])
  const source = '(test "ordinary 🙂" false)\r\n(test "property" [x]\r   (= x -2))'
  const exports = check(source, ['false', '(= x -2)'])
  assert.ok(!Object.hasOwn(exports, 'dx.failure:prefix'))
  const names = Object.keys(exports).filter(name => name.startsWith('dx.test:'))
  assert.deepEqual(names, ['dx.test:ordinary 🙂', 'dx.test:property'])
  const [ordinary, property] = names.map(name => exports[name])
  assert.equal(ordinary.length, 0)
  assert.equal(ordinary(), 0)
  assert.equal(property.length, 1)
  assert.equal(property(-2), 1)
  assert.equal(property(2), 0)

  // Both integer spellings share a failure reader while a nested comparison needs none.
  const bodies = ['(= 1 2)', '(i32/= 3 4)', '(text/= "🙂" "")', '(! (i64/= (i64/literal "5") (i64/literal "6")))']
  const comparisons = check(bodies.map((body, i) => `(test "case ${i}" ${body} ; ignored\r\n)`).join('\r\n'), bodies)
  for (const i of [0, 1]) {
    assert.equal(comparisons[`dx.test:case ${i}`](), 0)
    assert.deepEqual(comparisons['dx.failure:i32'](), [1, 2 * i + 1, 2 * i + 2])
  }
  assert.equal(comparisons['dx.test:case 2'](), 0)
  const [tag, actual, expected] = comparisons['dx.failure:text']()
  assert.equal(tag, 1)
  assert.equal(comparisons['dx.failure:length'](actual), 2)
  assert.equal(comparisons['dx.failure:length'](expected), 0)
  assert.equal(comparisons['dx.test:case 3'](), 1)
  assert.ok(!Object.hasOwn(comparisons, 'dx.failure:i64'))

  // The prefix reader also accepts captured text from another suite with the same packed array layout.
  const prefix = comparisons['dx.failure:prefix']
  assert.equal(prefix(actual, expected, 0), 0)
  assert.equal(prefix(actual, actual, 2), 2)
  const shared = 'a'.repeat(4096)
  const different = `(text/= (read (new m/Box "${shared}🙂")) "${shared}🙃")`
  const other = check(`(namespace words :as m (export/struct Box [(value text/T)]))
(fn read [(box m/Box)] text/T (get box value))
(test "different" ${different})`, [different])
  assert.equal(other['dx.test:different'](), 0)
  const [, left, right] = other['dx.failure:text']()
  assert.equal(comparisons['dx.failure:length'](left), shared.length + 2)
  assert.equal(other['dx.failure:unit'](actual, 1), '🙂'.charCodeAt(1))
  assert.equal(prefix(left, right, shared.length), shared.length)
  assert.equal(prefix(left, right, shared.length + 2), shared.length + 1)
  assert.equal(prefix(left, actual, 2), 0)

  // Retrying a nested body without new evidence doubles the work at each level.
  let nested = '(array/literal _)'
  for (let i = 0; i < 24; i++) {
    nested = `(if true (lambda [(x i32/T)] ${nested}) (lambda [y] (array/literal _)))`
  }
  for (const [source, diagnostic] of [
    ['(test "dup" true)\n(test "dup" false)', /2:2: duplicate test 'dup'/],
    ['(test "bad" 1)', /1:13: test expects bool\/T/],
    ['(test "bad" [a b] true)', /1:2: expected .*seed/],
    ['(test "bad" [seed]\n  seed)', /2:3: test expects bool\/T, got i32\/T/],
    ['(test "dup" [seed] true)\n(test "dup" false)', /2:2: duplicate test 'dup'/],
    [`(test "nested" (let make ${nested} true))`, /cannot infer array element type/],
    ['(test "   " true)', /expected .*boolean-expression/],
    ['(test "\u0085\u00a0\u2003\u202f\u3000" true)', /expected .*boolean-expression/],
  ]) {
    const result = compile(source)
    assert.equal(result.status, 1)
    assert.equal(result.stdout.length, 0)
    assert.match(result.stderr.toString(), diagnostic)
  }
}

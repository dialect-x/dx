import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

import {createCompilerSession} from '../tools/compiler-session.mjs'
import {readFile} from '../tools/check-source.mjs'

const repo = fileURLToPath(new URL('../', import.meta.url))
const cwd = mkdtempSync(join(tmpdir(), 'dx types '))
function run(status, ...args) {
  const r = spawnSync(join(repo, 'dx'), args, {cwd, encoding: 'utf8'})
  assert.equal(r.status, status, r.stdout + r.stderr)
  if (status) assert.equal(r.stdout, '')
  else assert.equal(r.stderr, '')
  return r
}
try {
  const file = 'sample.dx'
  const source = [
    '(import std/pair :as p)',
    '(fn answer [(input i32/T)] i32/T',
    '  (let/* [((step (-> i32/T _)) (lambda [n] (+ input n)))',
    '    (pair (p/make 41 true))]',
    '    (step (get pair first))))',
    '(fn shadow [(x bool/T)] i32/T (let x 42 x))',
    '(fn unpack [] bool/T (let [n flag] (p/make 1 true) flag))',
  ].join('\n')
  writeFileSync(join(cwd, file), source)
  const query = (status, line, column) => run(status, 'type', file, String(line), String(column))
  const compiler = createCompilerSession(readFile)
  const typeAt = (line, column) => compiler.type_at(join(cwd, file), line, column)
  for (const [line, column, type] of [
    [2, 14, 'i32/T'], [3, 14, '(-> i32/T i32/T)'], [3, 41, 'i32/T'],
    [3, 48, 'i32/T'], [4, 7, '(p/T i32/T bool/T)'], [5, 8, '(-> i32/T i32/T)'],
    [6, 14, 'bool/T'], [6, 36, 'i32/T'], [6, 41, 'i32/T'],
    [7, 28, 'i32/T'], [7, 30, 'bool/T'],
  ]) assert.equal(typeAt(line, column), type, line + ':' + column)
  // Anchor queries in live sources to the token under test. Keep literal
  // positions in the fixture above to check the coordinate convention.
  function checkMember(path, fragment, token, expected) {
    const target = join(repo, path)
    const lines = readFileSync(target, 'utf8').split('\n')
    const rows = lines.flatMap((line, i) => line.includes(fragment) ? [i] : [])
    assert.equal(rows.length, 1, fragment)
    const column = lines[rows[0]].indexOf(token)
    assert.ok(column >= 0, token)
    assert.equal(run(0, 'type', target, String(rows[0] + 1), String(column + 1)).stdout, expected + '\n')
  }
  checkMember('tools/find-files.dx', '(Err problem)', 'problem', 'directory/WalkError')
  checkMember('std/fold.dx', '((fold Acc)', 'fold',
    '(-> Self Acc (-> Acc (type/of Foldable Item Self) Acc) Acc)')
  checkMember('std/fold.dx', '(fold array/fold)', 'fold',
    '(-> (array/T E) Acc (-> Acc E Acc) Acc)')
  checkMember('std/fold.dx', '(fold fold-pair)', 'fold',
    '(-> (pair/T E E) Acc (-> Acc E Acc) Acc)')
  for (const column of ['0', '-1', '1.2', '2147483648']) assert.match(query(2, 1, column).stderr, /Usage/)
  assert.equal(run(0, 'type', '-h').stdout, run(0, 'type', '--help').stdout)
  for (const [line, column] of [[1, 2], [3, 17], [8, 1]]) {
    assert.equal(typeAt(line, column), '')
  }
  assert.match(query(1, 3, 17).stderr, /no type/)
  const functions = [
    '(import std/pair :as p)',
    '(import-fn env "host" "env" [i32/T] i32/T)',
    '(fn/private inc [(v i32/T)] i32/T (+ 1 v))',
    '(fn (id A) [(x A)] A x)',
    '(fn (via A) [(x A)] A (id x))',
    '(fn answer [] i32/T',
    '  (let/* [(pair (p/make (inc 40) true))',
    '    (f inc)',
    '    (g inc)',
    '    (h (ref/func inc))]',
    '    (id (env (f (get pair first))))))',
    '(fn shadow [(inc (-> bool/T bool/T))] bool/T (inc true))',
  ].join('\n')
  writeFileSync(join(cwd, file), functions)
  const increment = '(-> i32/T i32/T)'
  for (const [line, column, type] of [
    [2, 12, increment], [2, 24, ''], [3, 13, increment], [3, 2, ''],
    [4, 6, '(-> A A)'], [5, 24, '(-> A A)'], [6, 5, '(-> i32/T)'],
    [7, 26, increment], [8, 8, increment], [9, 8, increment],
    [10, 18, '(FnRef i32/T i32/T)'], [11, 6, increment], [11, 10, increment],
    [12, 5, '(-> (-> bool/T bool/T) bool/T)'], [12, 47, '(-> bool/T bool/T)'],
  ]) assert.equal(typeAt(line, column), type, line + ':' + column)
  assert.equal(query(0, 7, 18).stdout, '(-> i32/T bool/T (p/T i32/T bool/T))\n')
  const choices = [
    '(enum Answer (Yes) (No) (Both bool/T i32/T))',
    '(fn value [] Answer (variant Answer Both true 42))',
    '(fn read [(a Answer)] i32/T (match a ((Both _ n) n) (_ 0)))',
  ]
  writeFileSync(join(cwd, file), choices.join('\n'))
  assert.equal(typeAt(1, choices[0].indexOf('Yes') + 1), '(-> Answer)')
  assert.equal(query(0, 2, choices[1].indexOf('Both') + 1).stdout, '(-> bool/T i32/T Answer)\n')
  assert.equal(typeAt(3, choices[2].indexOf('Both') + 1), '(-> bool/T i32/T Answer)')
  const fields = [
    '(import std/option :as o)',
    '(struct (Entry A) [(mut count i32/T) (item (o/T A) :optional)])',
    '(fn answer [] i32/T',
    '  (let/* [(e (new Entry {item true count 41}))',
    '    (f (with e {count 42}))]',
    '    (do (set e count 1)',
    '      (let {count n} f (+ n (get e count))))))',
    '(fn pun [(item bool/T)] (Entry bool/T)',
    '  (new Entry {count 0 :item}))',
    '(fn fresh [] i32/T',
    '  (let {item value :count} (new Entry {item true count 42}) count))',
  ].join('\n')
  writeFileSync(join(cwd, file), fields)
  for (const [line, column, type] of [
    [2, 25, 'i32/T'], [2, 39, '(o/T A)'], [4, 26, '(o/T bool/T)'],
    [4, 36, 'i32/T'], [5, 17, 'i32/T'], [6, 16, 'i32/T'], [7, 13, 'i32/T'],
    [7, 36, 'i32/T'], [9, 23, 'bool/T'],
    [11, 9, '(o/T bool/T)'], [11, 14, '(o/T bool/T)'], [11, 20, 'i32/T'],
  ]) assert.equal(typeAt(line, column), type, line + ':' + column)
  writeFileSync(join(cwd, file), source + '\n(fn broken [] bool/T 1)')
  assert.equal(query(1, 2, 14).stderr, run(1, 'check', file).stderr)
  assert.match(run(1, 'type', 'missing.dx', '1', '1').stderr, /missing.dx/)
} finally {
  rmSync(cwd, {recursive: true, force: true})
}

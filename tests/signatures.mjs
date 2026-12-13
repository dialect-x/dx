import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {createCompilerSession} from '../tools/compiler-session.mjs'
import {readFile} from '../tools/check-source.mjs'

const dir = mkdtempSync(join(tmpdir(), 'dx signatures '))
const wasm = join(dir, 'lookup.wasm')
const entry = join(dir, 'main.dx')
const compiler = createCompilerSession(readFile)

function query(input, status = 0, {root, file, name = 'f', standard = false} = {}) {
  const result = spawnSync('wasmtime', ['run', '-W', 'gc=y,function-references=y,tail-call=y',
    ...(root ? ['--dir', root + '::.'] : []), wasm, ...(file ? ['--entry', file] : []),
    ...(standard ? ['--std'] : []), 'signature', name], {input, encoding: 'utf8'})
  assert.equal(result.status, status, input + '\n' + result.stderr)
  assert.equal(status ? result.stdout : result.stderr, '')
  return (status ? result.stderr : result.stdout).trimEnd()
}

function bootstrap(input) {
  writeFileSync(entry, input)
  const lines = input.split('\n')
  const row = lines.findIndex(line => /\(fn \(?f /.test(line))
  assert.notEqual(row, -1, input)
  const prefix = lines[row].match(/^(.*\(fn \(?)f /)[1]
  return compiler.type_at(entry, row + 1, [...prefix].length + 1)
}

try {
  execFileSync('./dx', ['build', 'compiler/lookup.dx', '-o', wasm])
  for (const input of [
    '(fn f [] unit/T ())',
    '(fn f [(_ bool/T) (_ i32/T)] unit/T ())',
    '(fn (f A B) [(x A) (g (-> A B))] B (apply g x))',
    '(fn (f T) [(x (array/T (array/T T)))] (array/T (array/T T)) x)',
    '(struct (Box T) [(value T)]) (fn f [(x (Box i64/T))] (Box i64/T) x)',
    '(enum E (X)) (fn f [(x E)] E x)',
    '(namespace lib :as m (struct/opaque T [])) (fn f [(x m/T)] m/T x)',
    '(namespace pkg/n :as m (struct T []) (type/alias (F A) (-> T A))) (fn (f T) [(x (m/F T))] (m/F T) x)',
    '(type/alias (Id A) A) (fn f [(x (Id (Id i32/T)))] i32/T x)',
    '(namespace n :as z (struct T [])) (import n :as a) (fn f [(x z/T)] a/T x)',
    '(fn f [(x (-> i32/T))] (-> i32/T) x)',
  ]) {
    assert.equal(query(input), bootstrap(input), input)
  }

  for (const input of [
    '(fn f [(x i32/T) (x bool/T)] i32/T x)',
    '(fn f [(x i32/T)] Missing x)',
    '(fn f [(x (array/T Missing))] unit/T ())',
    '(namespace n (struct/private T [])) (fn f [(x n/T)] unit/T ())',
  ]) {
    const message = query(input, 1).replace('<stdin>', entry)
    assert.throws(() => bootstrap(input), {message})
  }
  for (const [input, expected, diagnostic] of [
    ['(fn (f T T) [(x T)] T x)', /DuplicateName/, /duplicate type parameter 'T'/],
    ['(struct (Box A) [(v A)]) (fn f [(x Box)] unit/T ())', /WrongArity/, /expects 1 type argument, got 0/],
    ['(fn f [(x (array/T bool/T i32/T))] unit/T ())', /WrongArity/, /expects 1 type argument, got 2/],
    ['(struct/private T []) (fn f [(x T)] T x)', /PrivateTypeInInterface/, /private type in public signature/],
    ['(type/alias A B) (type/alias B A) (fn f [(x A)] A x)', /cyclic type alias/, /cyclic type alias/],
  ]) {
    assert.throws(() => bootstrap(input), expected)
    assert.match(query(input, 1), diagnostic)
  }

  const imported = '(import dep :as d)\n(fn f [(x (d/Vec i32/T))] (array/T i32/T) x)'
  const dep = join(dir, 'dep.dx')
  writeFileSync(dep, '(type/alias (Vec A) (array/T A))', {flag: 'wx'})
  const expected = bootstrap(imported)
  const local = {root: dir, file: 'main.dx'}
  assert.equal(query('', 0, local), expected)
  writeFileSync(dep, '(type/alias (Vec A)\n  (array/T Missing))')
  assert.match(query('', 1, local), /^dep.dx:2:12: unknown type 'Missing'/)

  // Compare signatures in live source trees, including the checker itself.
  for (const [file, name] of [
    ['compiler/signatures.dx', 'check'], ['compiler/symbols.dx', 'lookup'],
    ['std/result.dx', 'map'], ['std/array.dx', 'try-map'], ['std/array.dx', 'map'],
  ]) {
    const path = resolve(file)
    const lines = readFile(path).split('\n')
    const row = lines.findIndex(line => line.startsWith('(fn ' + name + ' ') || line.startsWith('(fn (' + name + ' '))
    assert.notEqual(row, -1, name)
    const signature = compiler.type_at(path, row + 1, lines[row].indexOf(name) + 1)
    assert.equal(query('', 0, {root: '.', file, name, standard: true}), signature, file + ' ' + name)
  }
  assert.match(query('', 1, {standard: true}), /--std requires --entry/)
  assert.match(query('', 1, {root: '.', file: 'compiler/signatures.dx', name: 'check'}),
    /namespace unavailable in input: std\/result/)

  // Header inspection deliberately does not check the function body.
  assert.equal(query('(fn f [] bool/T 1)'), '(-> bool/T)')
  assert.match(query('(fn/private f [] 1)', 1), /written result type/)
  assert.match(query('(fn f [(x (type/of Trait Item A))] A x)', 1), /unsupported type constructor/)
  assert.match(query('(fn (f (A Trait)) [(x A)] A x)', 1), /unsupported generic parameter/)
  assert.match(query('(fn f [(x i32/T :default 1)] i32/T x)', 1), /unsupported parameter/)
} finally {
  rmSync(dir, {recursive: true, force: true})
}

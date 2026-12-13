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

function query(input, status = 0, {root, file, name = 'f', standard = false, kind = 'signature'} = {}) {
  const result = spawnSync('wasmtime', ['run', '-W', 'gc=y,function-references=y,tail-call=y',
    ...(root ? ['--dir', root + '::.'] : []), wasm, ...(file ? ['--entry', file] : []),
    ...(standard ? ['--std'] : []), kind, name], {input, encoding: 'utf8'})
  assert.equal(result.status, status, input + '\n' + result.stderr)
  assert.equal(status ? result.stdout : result.stderr, '')
  return (status ? result.stderr : result.stdout).trimEnd()
}

function bootstrap(input) {
  writeFileSync(entry, input)
  const lines = input.split('\n')
  const row = lines.findIndex(line => /\(fn(?:\/private)? \(?f /.test(line))
  assert.notEqual(row, -1, input)
  const prefix = lines[row].match(/^(.*\(fn(?:\/private)? \(?)f /)[1]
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

  writeFileSync(dep, '(struct T []) (fn id [(x T)] T x)')
  const crossFile = '(import dep :as d)\n(fn f [(x d/T)] d/T (d/id x))'
  const callType = bootstrap(crossFile)
  assert.equal(query('', 0, {...local, kind: 'body'}), callType)
  const wrong = crossFile.replace('(d/id x)', '(d/id true)')
  writeFileSync(entry, wrong)
  const message = query('', 1, {...local, kind: 'body'}).replace('main.dx', entry)
  assert.throws(() => bootstrap(wrong), {message})

  writeFileSync(dep, '(struct T []) (type/alias (Vec A) (array/T A)) (fn (copy A) [(x (Vec A))] (Vec A) x)')
  const generic = bootstrap('(import dep :as d)\n(fn f [(x (array/T d/T))] (d/Vec d/T) (d/copy x))')
  assert.equal(query('', 0, {...local, kind: 'body'}), generic)

  // The callback takes dep's T and returns the caller's T.
  writeFileSync(dep, '(struct T []) (type/alias (Callback A) (-> T A)) (struct (Box B) [(run (Callback B))])')
  const field = bootstrap('(import dep :as d)\n(fn (f T) [(b (d/Box T)) (x d/T)] T (apply (get b run) x))')
  assert.equal(query('', 0, {...local, kind: 'body'}), field)

  const built = bootstrap('(import dep :as d)\n(fn (f A) [(h (-> d/T A))] (d/Box A) (new (d/Box A) h))')
  assert.equal(query('', 0, {...local, kind: 'body'}), built)

  // Compare live declarations and bodies, including the checker itself.
  for (const [file, name, kind = 'signature'] of [
    ['std/array.dx', 'any', 'body'], ['std/array.dx', 'of-iter', 'body'], ['std/list.dx', 'filter', 'body'],
    ['compiler/bodies.dx', 'error', 'body'], ['std/pair.dx', 'make', 'body'],
    ['compiler/bodies.dx', 'arrow', 'body'], ['compiler/sources.dx', 'location', 'body'],
    ['compiler/signatures.dx', 'check'], ['compiler/symbols.dx', 'lookup'],
    ['std/result.dx', 'map'], ['std/array.dx', 'try-map'], ['std/array.dx', 'map', 'body'],
  ]) {
    const path = resolve(file)
    const lines = readFile(path).split('\n')
    const row = lines.findIndex(line => /^\(fn(?:\/private)? \(?([^ ]+) /.exec(line)?.[1] === name)
    assert.notEqual(row, -1, name)
    const signature = compiler.type_at(path, row + 1, lines[row].indexOf(name) + 1)
    assert.equal(query('', 0, {root: '.', file, name, kind, standard: true}), signature, file + ' ' + name)
  }
  assert.match(query('', 1, {standard: true}), /--std requires --entry/)
  assert.match(query('', 1, {root: '.', file: 'compiler/signatures.dx', name: 'check'}),
    /namespace unavailable in input: std\/result/)

  const body = (input, status = 0) => query(input, status, {kind: 'body'})
  for (const input of [
    '(fn f [] bool/T true)',
    '(fn f [] text/T "😀")',
    '(fn f [] unit/T ())',
    '(fn f [] unit/T (do))',
    '(fn f [] i32/T (if false -2147483648 2147483647))',
    '(fn f [] i32/T (if true 1.0 1e3))',
    '(fn/private f [(x i32/T)] i32/T x)',
    '(fn (f A) [(x A)] A x)',
    '(fn (f A) [(x A) (y A) (b bool/T)] A (if b x y))',
    '(fn f [(x i32/T)] bool/T (let/* [(x x) (x true)] x))',
    '(fn f [] i32/T (do (let x 2 x) (let/* [] 3)))',
    '(type/alias Flag bool/T) (fn f [(b Flag)] Flag (if b false b))',
    '(type/alias (Id A) A) (fn (f A) [(x (Id A))] A x)',
    '(namespace m (struct T [])) (import m :as n) (fn f [(x m/T)] n/T x)',
    '(fn f [(x (array/T (-> i32/T bool/T)))] (array/T (-> i32/T bool/T)) x)',
    '(fn f [] i32/T (+ 1 (* 2 3)))',
    '(fn f [(x i32/T)] i32/T (if (i32/= x 0) 0 (f (- x 1))))',
    '(fn f [] bool/T (and (! false) (or (< 1 2) (>= 2 1))))',
    '(fn f [] i32/T (g 1)) (fn/private g [(x i32/T)] i32/T x)',
    '(fn g [] bool/T true) (fn f [] bool/T (let h g (h)))',
    '(fn (f A B) [(x A) (g (-> A B))] B (apply g x))',
    '(type/alias F (-> bool/T bool/T)) (fn f [(g F)] bool/T (g true))',
    '(fn (id A) [(x A)] A x) (fn f [] bool/T (do (id 1) (id true)))',
    '(fn (id A) [(x A)] A x) (fn (f A) [(v A)] A (id (id v)))',
    '(fn (choose A) [(x A) (y A)] A x) (fn f [] text/T (choose "a" "b"))',
    '(fn (g A B) [(h (-> A B)) (v A)] B (h v)) (fn f [(p (-> i32/T bool/T))] bool/T (g p 1))',
    '(struct (Box A) [(x A)]) (fn (open A) [(b (Box A))] A (get b x)) (fn f [(v (Box bool/T))] bool/T (open v))',
    '(fn (g A) [] A (trap)) (fn f [] i32/T (g))',
    '(fn (g A) [] A (trap)) (fn f [] i32/T (+ (g) 1))',
    '(fn (f A) [(x A)] A (if true x (f x)))',
    '(fn (g A) [] A (trap)) (fn f [] i32/T (let x 1 (do x (if true (g) (g)))))',
    '(fn (id A) [(x A)] A x) (fn f [] (-> bool/T bool/T) id)',
    '(fn (id A) [(x A)] A x) (fn f [] bool/T (apply id true))',
    '(fn (id A) [(x A)] A x) (fn (use T) [(x T) (h (-> T T))] T (h x)) (fn f [] bool/T (use true id))',
    '(fn f [(x i32/T)] (-> i32/T) (lambda [] x))',
    '(fn f [] (-> i32/T bool/T bool/T) (lambda [_ _] true))',
    '(fn f [(x i32/T)] (-> i32/T (-> bool/T i32/T)) (lambda [n] (lambda [x] (if x n 0))))',
    '(type/alias (F T) (-> T T)) (fn (f A) [] (F A) (lambda [x] x))',
    '(fn (use A) [(x A) (h (-> A A))] A (h x)) (fn f [] bool/T (use true (lambda [b] (! b))))',
    '(fn (use A B) [(x A) (h (-> A B))] B (h x)) (fn f [] bool/T (let y (use 1 (lambda [n] (< n 2))) y))',
    '(fn (f A) [(xs (array/T A))] A (array/get xs (- (array/length xs) 1)))',
    '(type/alias (Vec T) (array/T T)) (fn f [(xs (Vec bool/T))] bool/T (array/get xs 0))',
    '(struct (Box A) [(mut value A)]) (fn (f T) [(b (Box (Box T)))] T (get (get b value) value))',
    '(struct I [(x i32/T)]) (struct B [(x bool/T)]) (fn f [(i I) (b B)] i32/T (if (get b x) (get i x) 0))',
    '(struct (Box A) [(x A)]) (type/alias Flag (Box bool/T)) (fn f [(b Flag)] bool/T (get b x))',
    '(struct (Table A B) [(fs (array/T (-> B A)))]) (fn (f A B) [(t (Table B A))] (-> A B) (array/get (get t fs) 0))',
    '(struct/private S [(x bool/T)]) (fn/private f [(s S)] bool/T (get s x))',
    '(struct/opaque S [(x i32/T)]) (fn f [(s S)] i32/T (get s x))',
    '(fn f [] bool/T (let h (lambda [(x i32/T)] bool/T (< x 1)) (h 0)))',
    '(fn f [] (-> bool/T i32/T i32/T) (lambda [(b bool/T) n] (if b n 0)))',
    '(fn (f A) [] (-> A A) (lambda [(x A)] A x))',
    '(type/alias (F A) (-> A A)) (fn (f A) [] (F A) (lambda [x] A x))',
    '(struct/private S []) (fn f [] bool/T (do (lambda [(x S)] true) true))',
    '(fn (use A B) [(x A) (h (-> A B))] B (h x)) (fn f [] bool/T (use 1 (lambda [x] bool/T (< x 2))))',
    '(struct Point [(x i32/T)]) (type/alias P Point) (fn f [] P (new P 1))',
    '(struct (Box A) [(x A)]) (fn f [] i32/T (get (new Box 1) x))',
    '(struct (Box A) [(x A)]) (fn (f Box) [(v Box)] Box (get (new Box v) x))',
    '(struct (Tag A) []) (fn f [] (Tag bool/T) (new Tag))',
    '(struct (Box A) [(x A)]) (fn (f T) [(x T)] (Box T) (new (Box T) x))',
    '(struct (R A B) [(x A) (h (-> A B))]) (fn f [] bool/T (let r (new R 1 (lambda [n] (< n 2))) (apply (get r h) (get r x))))',
  ]) assert.equal(body(input), bootstrap(input), input)

  for (const input of [
    '(fn (g A) [(x A) (y A)] A x) (fn f [] i32/T (g 1 true))',
    '(fn (g A) [(x A)] A x) (fn f [] bool/T (g 1))',
    '(fn (g A) [(x A)] A x) (fn f [] bool/T (g))',
    '(fn (g A) [] i32/T 1) (fn f [] i32/T (g))',
    '(fn (g A) [(x (array/T A))] A (trap)) (fn f [] i32/T (g 1))',
    '(fn (g A) [(x A) (y (array/T A))] A x) (fn f [(v (array/T bool/T))] i32/T (g 1 v))',
    '(fn (g A) [(x A)] A x) (fn f [] i32/T (apply g))',
    '(fn (g A) [(x A) (y A)] A x) (fn f [] i32/T (apply g 1 true))',
    '(fn f [] i32/T (+ 1 false))',
    '(fn f [] i32/T (unknown 1))',
    '(fn g [(x i32/T)] i32/T x) (fn f [] i32/T (g true))',
    '(fn g [(x i32/T)] i32/T x) (fn f [] i32/T (g))',
    '(fn f [(g (-> i32/T bool/T))] bool/T (apply g false))',
    '(namespace n (fn/private g [] i32/T 1)) (fn f [] i32/T (n/g))',
    '(struct Point [(x i32/T)]) (fn f [] Point (new Point true))',
    '(struct (Box A) [(x A) (y A)]) (fn f [] unit/T (do (new Box 1 true) ()))',
    '(struct (Tag A) []) (fn f [] unit/T (do (new Tag) ()))',
    '(namespace lib :as d (struct (S A) [(x A)])) (fn f [] (d/S i32/T) (new d/S true))',
    '(struct (Box A) [(x A)]) (fn f [] (Box bool/T) (new (Box bool/T) 1))',
    '(fn f [] bool/T 1)',
    '(fn f [(x i32/T)] bool/T x)',
    '(fn f [] i32/T (if 1 2 3))',
    '(fn f [] bool/T (if true 1 2))',
    '(fn f [] i32/T (if true false 3))',
    '(fn f [] i32/T (if true 1 (if true true 2)))',
    '(fn f [] i32/T (if true 1 (do true false)))',
    '(fn f [] i32/T (if true 1))',
    '(fn f [] i32/T (if true 1 missing))',
    '(fn f [] i32/T (let x x x))',
    '(fn f [] i32/T (do (let x 1 x) x))',
    '(fn f [] i32/T (let/* [(x y) (y 1)] x))',
    '(fn f [(_ i32/T)] i32/T _)',
    '(fn (f A B) [(x A)] B x)',
    '(fn f [(x (array/T bool/T))] (array/T i32/T) x)',
    '(fn f [(x (-> i32/T))] (-> bool/T) x)',
    '(namespace a (struct T [])) (namespace b (struct T [])) (fn f [(x a/T)] b/T x)',
    '(struct S [(x i32/T)]) (fn f [(s S)] bool/T (get s x))',
    '(namespace n (struct/private S [(x i32/T)])) (fn/private f [(s n/S)] i32/T (get s x))',
    '(namespace m :as n (struct (S A) [(value A)])) (fn f [(s (n/S i32/T))] i32/T (get s bad))',
    '(struct S [(value i32/T)]) (fn f [(s S)] i32/T (get s valu))',
    '(struct S [(count i32/T) (court bool/T)]) (fn f [(s S)] i32/T (get s coust))',
    '(struct S [(value i32/T) (mut value bool/T)]) (fn f [(s S)] i32/T (get s value))',
    '(fn f [] bool/T\r\n  (do "😀" missing true))',
    '(fn f [] (-> i32/T bool/T) (lambda [] true))',
    '(fn f [] (-> i32/T bool/T bool/T) (lambda [x] true))',
    '(fn f [] (-> i32/T bool/T bool/T) (lambda [x x] true))',
    '(fn f [] (-> i32/T bool/T) (lambda [x] (! x)))',
    '(fn f [] (-> i32/T bool/T) (lambda [x] x))',
    '(fn f [] (-> bool/T bool/T) (lambda [_] _))',
    '(fn f [] (-> i32/T bool/T) (lambda [(x bool/T)] x))',
    '(fn f [] (-> i32/T bool/T) (lambda [x] i32/T x))',
    '(fn f [] (-> i32/T bool/T) (lambda [x] bool/T x))',
    '(fn f [] (-> i32/T bool/T) (lambda [(x Missing)] true))',
    '(fn f [] (-> i32/T bool/T) (lambda [x] Missing true))',
    '(fn f [] (-> i32/T i32/T bool/T) (lambda [x (x i32/T)] true))',
    '(fn f [] (-> i32/T i32/T bool/T) (lambda [(x i32/T) x] true))',
  ]) {
    const message = body(input, 1).replace('<stdin>', entry)
    assert.throws(() => bootstrap(input), {message}, input)
  }
  // The bootstrap reports these errors without source positions.
  for (const [input, expected, diagnostic] of [
    ['(struct S [(x i32/T :default 0)]) (fn f [] S (new S))', /WrongArity/, /expects 1 field, got 0/],
    ['(struct S []) (fn f [] S (new S 1))', /WrongArity/, /expects 0 fields, got 1/],
    ['(namespace m (struct/opaque T [])) (fn f [] m/T (new m/T))', /OpaqueRecord/, /opaque record 'm\/T'/],
    ['(fn f [] i32/T (get 1 x))', /ExpectedRecord/, /expected a record, got i32\/T/],
    ['(enum E (X)) (fn f [(e E)] i32/T (get e x))', /ExpectedRecord/, /expected a record, got E/],
    ['(namespace n (struct/opaque S [(x i32/T)])) (fn f [(s n/S)] i32/T (get s x))',
      /OpaqueRecord/, /opaque.*n\/S|n\/S.*opaque/i],
    ['(fn f [] i32/T (array/length true))', /ExpectedArray/, /expected an array, got bool\/T/],
    ['(fn f [] i32/T (array/get false 0))', /ExpectedArray/, /expected an array, got bool\/T/],
    ['(fn f [(xs (array/T bool/T))] bool/T (array/get xs true))', /TypeMismatch/, /argument 2 of 'array\/get' expects i32\/T, got bool\/T/],
    ['(fn f [(xs (array/T bool/T))] bool/T (array/get xs))', /WrongArity/, /'array\/get' expects 2 arguments, got 1/],
    ['(fn f [] i32/T (array/length))', /WrongArity/, /'array\/length' expects 1 argument, got 0/],
  ]) {
    assert.throws(() => bootstrap(input), expected)
    assert.match(body(input, 1), diagnostic)
  }
  for (const number of ['1.5', '-2147483649', '2147483648', '1e400']) {
    const input = '(fn f [] i32/T ' + number + ')'
    assert.throws(() => bootstrap(input), /ExpectedI32/)
    assert.match(body(input, 1), /expected an i32\/T literal/)
  }
  assert.equal(body('(fn g [] i32/T false) (fn f [] i32/T (g))'), '(-> i32/T)')
  assert.match(body('(fn (id A) [(x A)] A x) (fn f [] i32/T (let h id (h 1)))', 1), /unsupported generic/)
  assert.match(body('(fn g [] bool/T true) (fn f [(g bool/T)] bool/T (g))', 1), /expected a function/)
  assert.match(body('(fn f [] unit/T (while false ()))', 1), /unsupported expression/)
  // Header inspection deliberately does not check the function body.
  assert.equal(query('(fn f [] bool/T 1)'), '(-> bool/T)')
  assert.match(query('(fn/private f [] 1)', 1), /written result type/)
  assert.match(query('(fn f [(x (type/of Trait Item A))] A x)', 1), /unsupported type constructor/)
  assert.match(query('(fn (f (A Trait)) [(x A)] A x)', 1), /unsupported generic parameter/)
  assert.match(query('(fn f [(x i32/T :default 1)] i32/T x)', 1), /unsupported parameter/)
} finally {
  rmSync(dir, {recursive: true, force: true})
}

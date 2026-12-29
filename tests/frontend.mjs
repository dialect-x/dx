import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {moduleSnapshot} from '../tools/check-source.mjs'
import {createCompiler} from '../tools/in-memory.mjs'

/** Exposes the symbol operations through a separate entry to preserve their nominal types. */
export const symbolFixture = `(import source)
(import symbol)
(import std/result)
(import std/text)
(export/fn collect [(input source/Program)] (result/T symbol/T symbol/Error)
  ; Collecting declarations must leave associated types to the checker.
  (symbol/collect input (lambda [_ _ _ _ _ _] (trap))))
(export/fn lookup [(index symbol/T) (owner text/T) (kind symbol/Kind) (name text/T)] (result/T symbol/Definition symbol/Error)
  (symbol/lookup index owner kind name))
(export/fn program [(entry text/T) (read source/Loader)] source/Program
  (match (source/load entry read) ((Ok p) p) (_ (trap))))
(export/fn unwrap [(r (result/T symbol/T symbol/Error))] symbol/T (match r ((Ok t) t) (_ (trap))))
(export/fn category-at [(n i32/T)] symbol/Kind
  (match n (0 (variant _ Function)) (1 (variant _ Type)) (2 (variant _ Trait)) (_ (variant _ Global))))
(export/fn problem [(e symbol/Error)] text/T
  (match e
    ((InvalidName s at name) (text/format (source/location s at) " invalid " name))
    ((ReservedName s at name purpose) (text/format (source/location s at) " reserved " name " for " purpose))
    ((Duplicate s at name) (text/format (source/location s at) " duplicate " name))
    ((Private name) (text/format "private " name))
    ((Unknown name) (text/format "unknown " name))
    ((MissingScope name) (text/format "missing " name))))
(export/fn status [(r (result/T symbol/T symbol/Error))] text/T (match r ((Ok _) "ok") ((Err e) (problem e))))
(export/fn answer [(r (result/T symbol/Definition symbol/Error))] text/T
  (match r
    ((Ok d) (source/location (get d source) (get (get d token) start)))
    ((Err e) (problem e))))`

/** Checks declarations in the compiler graph and locations in small source files. */
export function symbolCases(compare, sources) {
  compare('compiler/lookup.dx', sources, [
    ['lookup', 0, 'pipeline/check', /^compiler\/pipeline\.dx:/],
    ['symbol', 1, 'Kind', /^compiler\/symbol\.dx:/],
    ['symbol', 1, 'Scope', /^compiler\/symbol\.dx:/],
    ['lookup', 1, 'symbol/Scope', /^private Scope$/],
    ['lookup', 0, 'no-such-function', /^unknown no-such-function$/],
    ['absent', 0, 'check', /^missing absent$/],
  ])
  compare('main.dx', {'main.dx': '(export/fn F [] i32/T 1)\n(export/struct F [])\n(export/trait F (size [Self] i32/T))\n(global F i32/T 2)'}, [
    ['main', 0, 'F', /^main\.dx:1:12$/], ['main', 1, 'F', /^main\.dx:2:16$/],
    ['main', 2, 'F', /^main\.dx:3:15$/], ['main', 3, 'F', /^main\.dx:4:9$/],
  ])
  compare('main.dx', {
    'main.dx': '(import helper :as h)',
    'helper.dx': '; 🙂\r\n(export/fn hi [] i32/T 7)\n(fn secret [] i32/T 0)',
  }, [
    ['main', 0, 'h/hi', /^helper\.dx:2:12$/],
    ['main', 0, 'h/secret', /^private secret$/],
    ['helper', 0, 'secret', /^helper\.dx:3:5$/],
  ])
  compare('main.dx', {'main.dx': '(export/fn data? [] i32/T 1)'}, [], 'main.dx:1:12 invalid data?')
  compare('main.dx', {'main.dx': '(export/fn (if A) [(x A)] A x)'}, [], 'main.dx:1:13 reserved if for a built-in form')
  compare('main.dx', {'main.dx': '(import dep)', 'dep.dx': '(fn get [] i32/T 1)'}, [], 'dep.dx:1:5 reserved get for a built-in form')
  compare('main.dx', {'main.dx': '(export/fn f [] i32/T 1)\n(export/fn f [] i32/T 2)'}, [], 'main.dx:2:12 duplicate f')
}

function emit(project, path, names) {
  const result = project.compile(path, names)
  assert.ifError(result.error)
  return new WebAssembly.Instance(new WebAssembly.Module(result.bytes)).exports
}

function checkSymbols(compiler, host) {
  const sources = moduleSnapshot('compiler')
  const path = 'compiler/index-fixture.dx'
  const project = compiler.snapshot({...sources, [path]: symbolFixture})
  const {pack, unpack} = compiler
  const {program, collect} = emit(project, path, ['program', 'collect'])
  const {status, unwrap, lookup, answer, 'category-at': category} =
    emit(project, path, ['status', 'unwrap', 'lookup', 'answer', 'category-at'])
  symbolCases((entry, inputs, queries, expected = 'ok') => {
    const files = host.files()
    for (const [name, text] of Object.entries(inputs)) host.put(files, pack(name), pack(text))
    const result = collect(program(pack(entry), host['read-files'](files, host.files())))
    assert.equal(unpack(status(result)), expected, entry)
    for (const [owner, kind, name, pattern] of queries) {
      const found = lookup(unwrap(result), pack(owner), category(kind), pack(name))
      assert.match(unpack(answer(found)), pattern, name)
    }
  }, sources)
}

function checkReader(compiler) {
  const path = 'error.dx'
  const project = compiler.snapshot({[path]: `(import std/reader)
(export/fn failure [(input text/T)] reader/Error
  (match (reader/read-one input) ((Err e) e) (_ (trap))))
(export/fn render [(label text/T) (input text/T) (error reader/Error)] text/T
  (reader/format-error label input error))
(export/fn location [(label text/T) (input text/T) (offset i32/T)] text/T
  (reader/location label input offset))
(export/fn diagnostic [(label text/T) (input text/T) (offset i32/T) (message text/T)] text/T
  (reader/diagnostic label input offset message))`})
  const {pack, unpack} = compiler
  const {failure} = emit(project, path, 'failure')
  const {render, location, diagnostic} = emit(project, path, ['render', 'location', 'diagnostic'])
  const file = 'src/🙂/位置.dx'
  const label = pack(file)
  for (const [input, expected] of [
    ['"🌱"  (', '1:6: expected one expression'],
    ['(🙂]', '1:3: unexpected closing delimiter ]'],
    ['; 🌱\r\n  [', '2:3: unclosed delimiter, expected ]'],
    ['\r  :', "2:3: expected a name after ':'"],
    ['\n  "abc', '2:3: invalid string literal'],
    [String.raw`"\q"`, '1:3: invalid string literal'],
  ]) {
    const text = pack(input)
    assert.equal(unpack(render(label, text, failure(text))), file + ':' + expected, input)
  }
  for (const input of ['', 'a🙂b\rc\nd\r\ne', '\r\n; (🙂)\n', 'x'.repeat(100000) + '\n']) {
    const text = pack(input)
    const offsets = input.length > 100 ? [0, 1, input.length - 1, input.length]
      : Array.from({length: input.length + 1}, (_, i) => i)
    for (const at of offsets) {
      const lines = input.slice(0, at).split(/\r\n?|\n/)
      const expected = file + ':' + lines.length + ':' + (1 + [...lines.at(-1)].length)
      const message = at ? 'expected “🙂”' : ''
      assert.equal(unpack(location(label, text, at)), expected)
      assert.equal(unpack(diagnostic(label, text, at, pack(message))), expected + ': ' + message)
    }
  }
}

function checkLambdaInputs(compiler) {
  const path = 'callback.dx'
  const snapshot = input => compiler.snapshot({[path]: input})
  function compare(input, explicit, queries) {
    const project = snapshot(input)
    const annotated = snapshot(explicit)
    for (const [row, column, type] of queries) {
      assert.deepEqual(project.typeAt(path, row, column), {ok: true, type}, input)
    }
    for (const method of ['compile', 'buildCommand']) {
      const actual = project[method](path)
      const expected = annotated[method](path)
      assert.ifError(actual.error)
      assert.ifError(expected.error)
      assert.deepEqual(actual.bytes, expected.bytes, method + ' for ' + input)
    }
    return emit(project, path, 'answer').answer
  }

  const generic = `(import std/pair)
(export/fn (pick A) [(a A)] A
  (apply (lambda [([ok x] (pair/T _ _)) (y _)] (if ok x y))
    (pair/make true a) a))
(export/fn answer [] i32/T (if (pick false) 0 (pick 42)))
(fn main [] unit/T (do (answer) ()))`
  const pick = compare(generic, generic.replace('(pair/T _ _)', '(pair/T bool/T A)').replace('(y _)', '(y A)'),
    [[3, 35, 'bool/T'], [3, 37, 'A'], [3, 44, 'A']])
  assert.equal(pick(), 42)

  const binding = `(import std/pair)
(export/fn (pick A) [(a A)] A
  (let (f (-> (pair/T _ _) _))
    (lambda [[ok x]] (if ok x a))
    (f (pair/make true a))))
(export/fn answer [] i32/T (if (pick false) 0 (pick 42)))
(fn main [] unit/T (do (answer) ()))`
  const signature = '(-> (pair/T bool/T A) A)'
  const bound = compare(binding, binding.replace('(-> (pair/T _ _) _)', signature),
    [[3, 9, signature], [3, 23, 'bool/T'], [3, 25, 'A'], [3, 28, 'A'], [5, 6, signature]])
  assert.equal(bound(), 42)

  const ascribed = `(export/fn answer [] i32/T
  (apply (as (-> _ i32/T) (lambda [x] 42)) 1))
(fn main [] unit/T (do (answer) ()))`
  assert.equal(compare(ascribed, ascribed.replace('_', 'i32/T'), [[2, 18, 'i32/T']])(), 42)

  const local = `(export/fn answer [] i32/T
  (let add (lambda [x] (+ x 1))
    (add 41)))
(fn main [] unit/T (do (answer) ()))`
  const add = compare(local, local.replace('[x]', '[(x i32/T)]'),
    [[2, 8, '(-> i32/T i32/T)'], [2, 21, 'i32/T'], [3, 6, '(-> i32/T i32/T)']])
  assert.equal(add(), 42)

  const captured = `(export/fn (through A B) [(action (-> A B)) (value A)] B (action value))
(export/fn run [(action (-> i32/T i32/T)) (value i32/T :default 41)] i32/T (action value))
(export/fn answer [] i32/T
  (let/* [
    (offset 1)
    (step (lambda [x] (+ x offset)))
    (next step)
    (pick (lambda [ok] (if ok 40 0)))
    (first (through :value true :action (do () pick)))]
    (run :value (through :action next :value first) :action step)))
(fn main [] unit/T (do (answer) ()))`
  const number = '(-> i32/T i32/T)'
  const choose = '(-> bool/T i32/T)'
  const runCaptured = compare(captured, captured.replace('[x]', '[(x i32/T)]').replace('[ok]', '[(ok bool/T)]'),
    [[6, 6, number], [7, 6, number], [7, 11, number], [8, 6, choose], [9, 48, choose],
      [10, 34, number], [10, 61, number]])
  assert.equal(runCaptured(), 42)

  for (const call of ['use', 'apply use']) {
    const receiver = `(export/fn answer [] i32/T
  (let/* [
    (offset 1)
    (step (lambda [n] (+ n offset)))
    (alias step)
    (run (lambda [x (f (-> i32/T i32/T))] (if (ref/same x f) (f 41) 0)))
    (use run)
    (run 0)]
    (${call} alias step)))
(fn main [] unit/T (do (answer) ()))`
    const annotated = receiver.replace('[n]', '[(n i32/T)]').replace('[x ', '[(x ' + number + ') ')
    const column = 7 + call.length
    const invoke = compare(receiver, annotated, [[4, 6, number], [5, 6, number], [6, 19, number],
      [9, column, number], [9, column + 6, number]])
    assert.equal(invoke(), 42)
  }

  for (const call of ['step', 'apply step']) {
    for (const [input, whenFalse, whenTrue] of [
      ['(if flag 41 0)', 1, 42],
      ['(if/likely flag (return 7) 41)', 42, 7],
      ['(if/unlikely flag 41 (trap))', null, 42],
      ['(select 41 0 flag)', 1, 42],
      ['(do () (let step 41 step))', 42, 42],
      ['(match flag (true 41) (false 0))', 1, 42],
      ['(if flag (let x (return 7) false) 41)', 42, 7],
      ['(id (if flag 41 0))', 1, 42],
    ]) {
      const source = `(export/fn (id A) [(x A)] A x)
(export/fn answer [(flag bool/T)] i32/T
  (let step (lambda [n] (+ n 1))
    (+ 0 (${call} ${input}))))
(fn main [] unit/T (do (answer true) ()))`
      const run = compare(source, source.replace('[n]', '[(n i32/T)]'), [[3, 22, 'i32/T']])
      assert.equal(run(1), whenTrue)
      if (whenFalse === null) assert.throws(() => run(0), WebAssembly.RuntimeError)
      else assert.equal(run(0), whenFalse)
    }
  }

  const missing = "cannot infer '_' in lambda parameter type. Replace it with an explicit type"
  for (const [body, column, message] of [
    ['(let f (lambda [(x (option/T _))] x) ())', 48, missing],
    ['(apply (lambda [(_ (option/T _))] ()) (variant _ None))', 48, missing],
    ['(apply (lambda [(_ (option/T _))] ()) (trap))', 48, missing],
    ['(apply (lambda [(_ (array/T _))] ()) (array/literal _))', 47, missing],
    ['(apply (lambda [(_ (immutable-array/T _))] ()) (immutable-array/literal _))', 57, missing],
    ['(apply (lambda [(_ (array/T _))] ()) (array/literal _ (array/literal _)))', 88,
      "cannot infer array element type, replace '_' with an element type"],
    ['(apply (lambda [(_ (pair/T _ bool/T))] ()) (pair/make true 1))', 48,
      'expected bool/T in type argument, got i32/T'],
    ['(apply (lambda [(_ (pair/T bool/T _))] ()) (pair/make 1 true))', 46,
      'expected bool/T in type argument, got i32/T'],
  ]) {
    const project = snapshot('(import std/option) (import std/pair)\n(fn run [] unit/T ' + body + ')')
    const diagnostic = path + ':2:' + column + ': ' + message
    assert.deepEqual(project.check(path), {ok: false, diagnostic})
    assert.equal(project.compile(path).error, diagnostic)
  }
}

if (import.meta.main) {
  const module = new WebAssembly.Module(readFileSync(process.argv[2]))
  const compiler = createCompiler(module, moduleSnapshot('std'))
  checkLambdaInputs(compiler)
  checkReader(compiler)
  checkSymbols(compiler, new WebAssembly.Instance(module).exports)
  console.log('Checked lambda inputs, reader diagnostics and symbol lookup across independent modules')
}

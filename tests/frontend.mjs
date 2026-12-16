import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {moduleSnapshot} from '../tools/check-source.mjs'
import {createCompiler} from '../tools/in-memory.mjs'

/** Exposes the symbol operations through a separate entry to preserve their nominal types. */
export const symbolFixture = `(import source)
(import symbol)
(import std/result)
(import std/text)
(fn collect [(input source/Program)] (result/T symbol/T symbol/Error)
  (symbol/collect input))
(fn lookup [(index symbol/T) (owner text/T) (kind symbol/Kind) (name text/T)] (result/T symbol/Definition symbol/Error)
  (symbol/lookup index owner kind name))
(fn program [(entry text/T) (read source/Loader)] source/Program
  (match (source/load entry read) ((Ok p) p) (_ (trap))))
(fn unwrap [(r (result/T symbol/T symbol/Error))] symbol/T (match r ((Ok t) t) (_ (trap))))
(fn category-at [(n i32/T)] symbol/Kind
  (match n (0 (variant _ Function)) (1 (variant _ Type)) (2 (variant _ Trait)) (_ (variant _ Global))))
(fn problem [(e symbol/Error)] text/T
  (match e
    ((InvalidName s at name) (text/format (source/location s at) " invalid " name))
    ((Duplicate s at name) (text/format (source/location s at) " duplicate " name))
    ((Private name) (text/format "private " name))
    ((Unknown name) (text/format "unknown " name))
    ((MissingScope name) (text/format "missing " name))))
(fn status [(r (result/T symbol/T symbol/Error))] text/T (match r ((Ok _) "ok") ((Err e) (problem e))))
(fn answer [(r (result/T symbol/Definition symbol/Error))] text/T
  (match r
    ((Ok d) (source/location (get d source) (get (get d token) start)))
    ((Err e) (problem e))))`

/** Checks declarations in the compiler graph and locations in small source files. */
export function symbolCases(compare, sources) {
  compare('compiler/lookup.dx', sources, [
    ['lookup', 0, 'pipeline/check', /^compiler\/pipeline\.dx:/],
    ['symbol', 1, 'Kind', /^compiler\/symbol\.dx:/],
    ['lookup', 1, 'symbol/Key', /^private Key$/],
    ['lookup', 0, 'no-such-function', /^unknown no-such-function$/],
    ['absent', 0, 'check', /^missing absent$/],
  ])
  compare('main.dx', {'main.dx': '(fn F [] i32/T 1)\n(struct F [])\n(trait F (size [Self] i32/T))\n(global F i32/T 2)'}, [
    ['main', 0, 'F', /^main\.dx:1:5$/], ['main', 1, 'F', /^main\.dx:2:9$/],
    ['main', 2, 'F', /^main\.dx:3:8$/], ['main', 3, 'F', /^main\.dx:4:9$/],
  ])
  compare('main.dx', {
    'main.dx': '(import helper :as h)',
    'helper.dx': '; 🙂\r\n(fn hi [] i32/T 7)\n(fn/private secret [] i32/T 0)',
  }, [
    ['main', 0, 'h/hi', /^helper\.dx:2:5$/],
    ['main', 0, 'h/secret', /^private secret$/],
    ['helper', 0, 'secret', /^helper\.dx:3:13$/],
  ])
  compare('main.dx', {'main.dx': '(fn (if A) [(x A)] A x)'}, [], 'main.dx:1:6 invalid if')
  compare('main.dx', {'main.dx': '(import dep)', 'dep.dx': '(fn/private get [] i32/T 1)'}, [], 'dep.dx:1:13 invalid get')
  compare('main.dx', {'main.dx': '(fn f [] i32/T 1)\n(fn f [] i32/T 2)'}, [], 'main.dx:2:5 duplicate f')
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
    const result = collect(program(pack(entry), host.loader(files, host.files())))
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
(fn failure [(input text/T)] reader/Error
  (match (reader/read-one input) ((Err e) e) (_ (trap))))
(fn render [(label text/T) (input text/T) (error reader/Error)] text/T
  (reader/format-error label input error))
(fn location [(label text/T) (input text/T) (offset i32/T)] text/T
  (reader/location label input offset))
(fn diagnostic [(label text/T) (input text/T) (offset i32/T) (message text/T)] text/T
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

if (import.meta.main) {
  const module = new WebAssembly.Module(readFileSync(process.argv[2]))
  const compiler = createCompiler(module, moduleSnapshot('std'))
  checkReader(compiler)
  checkSymbols(compiler, new WebAssembly.Instance(module).exports)
  console.log('Checked reader diagnostics and symbol lookup across independent modules')
}

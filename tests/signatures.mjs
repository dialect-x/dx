import {localCompiler} from '../tools/local-compiler.mjs'
import {checkDocument, checkReaderCorpora, malformedSources} from './reader-emission.mjs'
import {emissionGroups} from './command-group.mjs'
import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {isModuleFile, moduleSnapshot, readFile} from '../tools/check-source.mjs'
import {assemble as wasmBytes, commandResult, printWat, validateWasm} from './fixture.mjs'
import {takeCompiler, validateWithWasmtime} from '../tools/standalone.mjs'
import {prepare} from './seed.mjs'
import {symbolCases, symbolFixture} from './frontend.mjs'
import {scalarResult, unary64, conversionCases} from './scalar.mjs'
import {checkVectorEmission} from './vector-emission.mjs'
import {loadAdapter, rebuild} from './rebuild.mjs'
import {checkPropagation as checkPropagationCases} from './propagation.mjs'

const focused = new Map([
  ['--propagation', checkPropagation],
  ['--associated', () => {
    checkProjections()
    checkAssociatedTypes()
  }],
  ['--implementations', () => {
    checkUnusedImplementations()
    checkDefaultMethods()
    checkStaticMethods()
  }],
  ['--views', checkViews],
  ['--derive', () => {
    checkDerivations(textAdapter().pack)
    checkDerivedDisplay()
    checkJsonDerivation()
    checkEnumValues()
  }],
  ['--inference', () => {
    checkAppliedLambdas()
    checkLocalProjections()
    checkReceiverPatterns()
  }],
  ['--patterns', () => {
    checkReferenceCasts()
    checkNullableValues()
    checkNamedBlocks()
    checkBytePatterns()
    checkJumpTables()
    checkWidePatterns()
    checkPackedFields()
  }],
  ['--siblings', checkSiblingInference],
  ['--float', checkFloatingPoint],
  ['--core', checkCore],
  ['--scalar', checkScalarEmission],
  ['--simd', checkVectors],
  ['--memory', checkMemory],
  ['--numeric', () => {
    checkNumericConversions()
    checkMemory()
  }],
  ['--continuations', checkContinuations],
  ['--bindings', () => {
    checkConstructors()
    checkGenericAliases()
    checkParameterPatterns()
    checkBindings()
  }],
  ['--native', () => {
    checkNativeReferences()
    checkNativeResults()
  }],
  ['--host', () => {
    checkHostImports()
    checkExports()
    checkExceptionHandlers()
    checkWasi()
  }],
  ['--nominal', () => {
    const {read} = textAdapter()
    checkNominalTypes()
    checkEnums(read)
    checkRecords(read)
  }],
  ['--forms', () => {
    const {pack, read} = textAdapter()
    checkReader(-2147483648, 2147483647, pack, read)
    checkTypeParams(pack)
  }],
  ['--source', () => {
    const {pack, read} = textAdapter()
    checkSource(pack, read)
  }],
  ['--reader', () => {
    const {pack, read} = textAdapter()
    checkReader(-2147483648, 2147483647, pack, read)
    checkCallbacks(pack, read)
    checkTypeParams(pack)
    checkSource(pack, read)
  }],
  ['--callbacks', () => {
    const {pack, read} = textAdapter()
    checkCallbacks(pack, read)
  }],
  ['--text', () => {
    const {pack, read} = textAdapter()
    checkTextOperations(-2147483648, 2147483647, pack, read)
  }],
  ['--arrays', () => {
    const {pack, read} = textAdapter()
    checkReferenceArrays(pack, read)
    checkIntArrays(-2147483648, 2147483647, read)
  }],
  ['--tables', checkReferenceTables],
  ['--globals', checkGlobals],
])
const args = process.argv.slice(2)
const selected = takeCompiler(args)
const group = args.shift() ?? (selected ? '--types' : '--all')
const quick = args[0] === '--quick'
if (quick) args.shift()
const adapter = args[0] === '--adapter' ? args[1] : null
if (adapter) args.splice(0, 2)
const full = group === '--emit' || group === '--all'
const checks = new Set(['--types', '--items', '--exports', '--emit', '--all', ...focused.keys()])
if (args.length || !checks.has(group) || (quick && !focused.has(group)) ||
    (adapter && (!selected || quick || !emissionGroups.includes(group.slice(2))))) {
  throw new Error('Usage: node tests/signatures.mjs [--compiler FILE.wasm] [' +
    [...checks].join('|') + '] [--quick | --adapter FILE.wasm]')
}
const individual = [...focused.keys()].filter(name => name !== '--reader' && name !== '--numeric')
assert.deepEqual([...emissionGroups].sort(), individual.map(name => name.slice(2)).sort())

const wasm = selected ?? localCompiler()
if (!wasm) throw new Error('Run tools/seed.sh to install the compiler seed')
const compiled = new WebAssembly.Module(readFileSync(wasm))
const work = mkdtempSync(join(tmpdir(), 'dx signatures '))
const dir = join(work, 'fixtures')
const features = ['-W', 'gc=y,function-references=y,tail-call=y']
const entry = join(dir, 'main.dx')
let requests = 0

function bootstrapQuery(input, status = 0, {root, file, name = 'f', standard = false, kind = 'signature'} = {}) {
  requests++
  const args = [...(file ? ['--entry', file] : []), ...(standard ? ['--std'] : []), kind, ...[name].flat()]
  const result = commandResult(compiled, work, args, {preopens: root ? {'.': root} : {}, input})
  assert.equal(result.status, status, input + '\n' + result.stderr)
  assert.equal((status ? result.stdout : result.stderr).length, 0, input)
  if ((kind === 'emit' || kind === 'module') && !status) return result.stdout
  return (status ? result.stderr : result.stdout).toString().trimEnd()
}

let rebuilt
let emitted = 0
function query(input, status = 0, options = {}) {
  const reference = bootstrapQuery(input, status, options)
  if (options.kind !== 'emit') return reference
  emitted++
  if (!rebuilt) return reference
  const {root, file, name = 'f', standard = false} = options
  let result
  if (!file) {
    result = rebuilt.compile({'main.dx': input}, 'main.dx', name, standard)
  } else if (root === '.') {
    result = rebuilt.compileCompilerFile(file, name, standard)
  } else {
    const sources = Object.fromEntries(readdirSync(root)
      .filter(path => path.endsWith('.dx')).map(path => [path, readFile(join(root, path))]))
    result = rebuilt.compile(sources, file, name, standard)
  }
  if (status) {
    // Only the adapter needs a file for stdin, including secondary locations in overlap diagnostics.
    const diagnostic = file ? result.error : result.error?.replace(/(^| at )main\.dx(?=:\d+:\d+\b)/gm, '$1<stdin>')
    assert.equal(diagnostic, reference, input)
    return diagnostic
  }
  assert.ifError(result.error)
  assert.equal(Buffer.compare(result.bytes, reference), 0, `different output for ${file ?? input.slice(0, 120)} (${name})`)
  return Buffer.from(result.bytes)
}

function wasmExports(wat) {
  return new WebAssembly.Instance(new WebAssembly.Module(wasmBytes(wat))).exports
}

function compareEmission(input, cases, {
  name = 'f', standard = false, fromFile = standard, traps = [], rejected = [], read = x => x, results,
} = {}) {
  assert.equal(results?.length, cases.length, input)
  if (fromFile) writeFileSync(entry, input)
  const source = fromFile ? {root: dir, file: 'main.dx'} : {}
  const bytes = query(fromFile ? '' : input, 0, {...source, standard, kind: 'emit', name})
  assert.ok(WebAssembly.validate(bytes), input)
  const module = new WebAssembly.Module(bytes)
  assert.deepEqual(WebAssembly.Module.imports(module), [])
  assert.deepEqual(WebAssembly.Module.exports(module), [{name, kind: 'function'}])
  const actual = new WebAssembly.Instance(module).exports[name]
  assert.equal(actual.length, (cases[0] ?? traps[0] ?? rejected[0]).length)
  for (const [i, args] of cases.entries()) {
    // WasmGC references have no implicit string conversion.
    const value = read(actual(...args))
    assert.equal(value, results[i], input + ' case ' + i)
  }
  for (const args of traps) {
    assert.throws(() => actual(...args), WebAssembly.RuntimeError)
  }
  for (const args of rejected) {
    assert.throws(() => actual(...args), TypeError)
  }
  return bytes
}

function checkScalarMatches(min, max) {
  // Exported booleans accept any nonzero i32, even when returned directly.
  const flags = [[0], [1], [-1], [2], [min], [max]]
  compareEmission('(export/fn f [(b bool/T)] bool/T b)', flags, {results: [0, 1, 1, 1, 1, 1]})
  compareEmission('(export/fn f [(b bool/T)] bool/T (match b (true false) (false true)))', flags, {results: [1, 0, 0, 0, 0, 0]})
  compareEmission('(export/fn f [(b bool/T)] i32/T (match b ((:or true false) 42)))', flags, {results: flags.map(() => 42)})
  const boundaries = [[min], [min + 1], [-2], [-1], [0], [1], [2], [3], [4], [max - 1], [max]]
  compareEmission('(export/fn f [(x i32/T)] bool/T (match x ((:range -2147483648 2147483647) true)))',
    boundaries, {results: boundaries.map(() => 1)})
  compareEmission('(export/fn f [(x i32/T)] i32/T (match x ' +
    '(-2147483648 1) ((:range -2147483647 1) 2) ((:range 1 3) 3) (2147483647 4) (_ 5)))',
    boundaries, {results: [1, 2, 2, 2, 2, 2, 3, 3, 5, 5, 4]})
  // Bind the same name through either alternative.
  // A failing guard falls through to the next arm, and a nonmatching pattern must skip the division entirely.
  compareEmission('(export/fn f [(x i32/T)] i32/T (match x ' +
    '((:or (:as (:range -2 -1) n) (:as (:range 1 3) n)) :when (!= (i32// 20 n) 6) (+ n 100)) ' +
    '((:as _ n) :when (< n 0) (- n 1)) (_ 0)))', boundaries, {results: [max, min, 98, 99, 0, 101, 102, 0, 0, 0, 0]})
  compareEmission('(export/fn f [(x i32/T)] i32/T (match (i32// 1 x) (_ 42)))',
    [[1], [-1]], {results: [42, 42], traps: [[0]]})
  // Even a pure subject must run only once across multiple tests and arms.
  const subject = compareEmission('(fn step [(x i32/T)] i32/T (+ x 1)) ' +
    '(export/fn f [(x i32/T)] i32/T (match (step x) ((:or 1 3) 7) ((:range 4 8) 9) (_ 0)))', boundaries, {results: [0, 0, 0, 0, 7, 0, 7, 9, 9, 0, 0]})
  const wat = printWat(subject)
  assert.equal(wat.match(/\bcall \d+/g)?.length, 1)
  assert.doesNotMatch(wat, /\(array /)
  compareEmission('(export/fn f [(n i32/T)] i32/T (match n (0 7) ((:as _ k) (f (- k 1)))))', [[0], [1], [100000]], {results: [7, 7, 7]})
}

function compileInspector(input, name) {
  writeFileSync(entry, input)
  const bytes = query('', 0, {root: dir, file: 'main.dx', standard: true, kind: 'emit', name})
  return new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
}

function checkReader(min, max, pack, read) {
  // Expose the private scanner functions without duplicating their rules.
  const file = 'std/reader.dx'
  const source = readFile(file)
    .replace('(type/alias Names', '(export/type Names')
    .replace('(struct Frame', '(export/struct Frame')
    .replace('(struct Pending', '(export/struct Pending')
  const inspectors = `
(export/fn failure [(index i32/T)] Error
  (match index
    (0 (variant _ ExtraForm 5))
    (1 (variant _ UnexpectedClose 3 41))
    (2 (variant _ Unclosed 6 93))
    (3 (variant _ InvalidKeyword 0))
    (4 (variant _ UnterminatedString 5))
    (5 (variant _ InvalidString 6))
    (_ (variant _ UnpairedSurrogate 5))))
(export/fn inspect-error [(s text/T) (r (result/T Document Error))] text/T
  (match r ((Ok _) "") ((Err e) (format-error "input" s e))))
(export/fn forms [(r (result/T Document Error)) (written bool/T)] (array/T Form)
  (match r ((Ok doc) (if written (get doc written) (get doc roots))) (_ (trap))))
(export/fn count [(xs (array/T Form))] i32/T (array/length xs))
(export/fn child [(xs (array/T Form)) (i i32/T)] Form (array/get xs i))
(export/fn form-items [(x Form)] (array/T Form)
  (match (get x value) ((Group _ xs) xs) (_ (array/literal Form))))
(export/fn describe-form [(x Form)] text/T
  (text/format (get x start) "/" (get x end) "/"
    (match (get x value)
      ((Group c _) (text/format "group " c))
      ((Keyword s) (text/format "keyword " s))
      ((Symbol s) (text/format "symbol " s))
      ((Text s) (text/format "text " s))
      ((Boolean b) (text/format "boolean " b))
      ((Number token n) (text/format "number " token " " (i64/reinterpret-f64 n)))
      ((Null) "null"))))
(export/fn roots [(s text/T)] (array/T Form)
  (match (read s) ((Ok doc) (get doc roots)) (_ (trap))))
(export/fn parent [(s text/T)] Frame
  (let/* [
    (n (array/length (roots s)))
    (root (new Frame (ref/null Frame) 0 0 0 false))]
    (if (= n 0) root (new Frame (ref/nullable root) n 0 41 false))))
(export/fn items [(s text/T)] Pending
  (let forms (roots s) (new Pending forms (array/length forms) (ref/null Frame) (text/code-unit-length s) (ref/null Names))))
(export/fn describe [(items Pending) (frame Frame)] text/T
  (if (ref/is-null (get frame parent)) (trap)
    (let/* [
      (base (get frame base))
      (n (- (get items size) base))]
      (text/format (get frame start) "/" (get frame close) "/" (get frame fields) "/" n "/"
        (if (= n 0) ""
          (let x (array/get (get items data) base)
            (text/format (get x start) "/" (get x end) "/"
              (match (get x value) ((Keyword name) (text/format ":" name)) ((Symbol name) name) (_ "?")))))))))
(export/fn probe [(c i32/T)] bool/T (separator c))
(export/fn unpack [(v (option/T i32/T))] f64/T
  (match v ((Some n) (f64/from-i32 n)) ((None) (f64/from-i32 0))))
(export/fn present [(v (option/T i32/T))] bool/T (match v ((Some _) true) ((None) false)))
(export/fn other [] (option/T bool/T) (variant _ Some true))
(export/fn mark [(c i32/T)] text/T (delimiter c))
(export/fn scan-atom [(s text/T) (i i32/T)] i32/T (atom-end s i))
(export/fn row [(s text/T) (end i32/T)] i32/T (get (advance s end 0 1 1) line))
(export/fn col [(s text/T) (end i32/T)] i32/T (get (advance s end 0 1 1) column))
(export/fn scan-line [(s text/T) (i i32/T)] i32/T (text/line-end s i))`
  const host = compileInspector(source + inspectors, ['read', 'maybe-i32', 'format-error', 'location', 'diagnostic',
      ...Array.from(inspectors.matchAll(/^\(export\/fn ([^ ]+) /gm), match => match[1])])
  const names = ['read', 'field-context', 'open-group', 'maybe-i32', 'separator', 'delimiter',
    'format-error', 'location', 'diagnostic', 'advance', 'atom-end', 'line-end']
  let fixture = source.replace('(struct Position', '(export/struct Position')
  for (const name of names) fixture = fixture.replace('(fn ' + name + ' ', '(export/fn ' + name + ' ')
  fixture += '\n(export/fn line-end [(s text/T) (i i32/T)] i32/T (text/line-end s i))\n'
  const reader = compileInspector(fixture, names)
  const emit = name => reader[name]
  const parse = emit('read')
  function snapshot(input, result) {
    const error = read(host['inspect-error'](input, result))
    if (error) return error
    const forms = xs => Array.from({length: host.count(xs)}, (_, i) => host.child(xs, i))
    const written = forms(host.forms(result, 1))
    const ids = new Map(written.map((form, i) => [form, i]))
    assert.equal(ids.size, written.length)
    const seen = new Set()
    function visit(form) {
      assert.ok(!seen.has(form), 'each occurrence must have its own identity')
      seen.add(form)
      return [ids.get(form), read(host['describe-form'](form)), forms(host['form-items'](form)).map(visit)]
    }
    return [forms(host.forms(result, 0)).map(visit), written.map(x => read(host['describe-form'](x)))]
  }
  function inspect(source) {
    const input = pack(source)
    const result = snapshot(input, parse(input))
    return result
  }
  checkReaderCorpora(JSON.parse(readFile('tests/scanner-corpus.json')), JSON.parse(readFile('tests/leaf-corpus.json')), inspect)
  for (const source of [
    '', ' ; comment\r\n(foo [1 2] {a true b null} :label false)', '(new Pair {:left :right})',
    '(with base {:x full value :y}) (new {:z}) {:left :right}',
    ...malformedSources, String.raw`"🙂\t\uD83D\uDE00\n\u0042"`,
    '0 -0 -0.0 01 +1 3.5e-2 1e 1e+ 1. 1e400 -1e400 1e-500 5e-324 1.7976931348623157e308',
    '9007199254740993 2.2250738585072014e-308 1.00000000000000011102230246251565404236316680908203125',
    readFile(file),
  ]) {
    checkDocument(source, inspect(source))
  }
  const fields = emit('field-context')
  const group = emit('open-group')
  for (const outer of ['', '|>', '|> value', 'other value']) {
    const frame = host.parent(pack(outer))
    for (const input of ['', 'new', 'new Pair', 'with', 'with base', 'with base extra', '42', 'other']) {
      const contents = pack(outer + ' ' + input)
      const fieldContext = ['new', 'new Pair', 'with base'].includes(input) ||
        (input === 'with' && outer === '|> value')
      assert.equal(fields(host.items(contents), frame), Number(fieldContext), outer + ' / ' + input)
      for (const c of [40, 91, 123]) {
        const at = input.length + 1
        const items = host.items(contents)
        const result = read(host.describe(items, group(items, frame, at, c)))
        const shorthand = c === 123 && fieldContext
        const head = c === 91 ? 'list' : shorthand ? ':fields' : 'map'
        const first = c === 40 ? '0/' : `1/${at}/${at + 1}/${head}`
        assert.equal(result, `${at}/${c === 40 ? 41 : c + 2}/${shorthand}/${first}`, outer + ' / ' + input)
      }
    }
  }
  const integer = emit('maybe-i32')
  for (const n of [min - 1, min, min + 0.5, -1, -0, 0, 0.5, 1, max - 0.5, max, max + 1,
    Infinity, -Infinity, Number.MIN_VALUE, NaN]) {
    const result = integer(n)
    const original = host['maybe-i32'](n)
    const valid = Number.isInteger(n) && n >= min && n <= max
    assert.equal(host.present(result), Number(valid))
    assert.equal(host.unpack(result), valid ? n | 0 : 0)
    assert.equal(host.present(result), host.present(original))
    assert.equal(host.unpack(result), host.unpack(original))
  }
  const accepts = '(import std/option :as o) (export/fn f [(v (o/T i32/T))] bool/T (match v ((Some _) true) (_ false)))'
  const {f: present} = compileInspector(accepts, ['f'])
  assert.equal(present(host['maybe-i32'](42)), 1)
  assert.equal(present(host['maybe-i32'](NaN)), 0)
  assert.throws(() => present(host.other()), TypeError)

  const separator = emit('separator')
  for (let c = 0; c <= 0xffff; c++) {
    const result = separator(c)
    assert.equal(result, Number(/[,\p{White_Space}]/u.test(String.fromCharCode(c))), 'separator ' + c)
  }
  for (const c of [min, -1, 0x10000, max]) {
    assert.equal(separator(c), 0, 'separator ' + c)
  }

  const delimiter = emit('delimiter')
  for (const code of [0, 34, 40, 41, 91, 93, 123, 125, 0xd7ff, 0xe000, 0xffff]) {
    assert.equal(read(delimiter(code)), String.fromCharCode(code), 'delimiter ' + code)
  }
  for (const code of [min, -1, 0xd800, 0xdbff, 0xdc00, 0xdfff, 0x10000, max]) {
    assert.throws(() => host.mark(code), WebAssembly.RuntimeError)
    assert.throws(() => delimiter(code), WebAssembly.RuntimeError)
  }

  const texts = ['', 'abc', '()[]{}";,', 'hi🙂a\u2003b\u00a0c', '\r\n; (🙂)\n', 'a'.repeat(100000) + '\n']
  const format = emit('format-error')
  // Construct each error in another module to check the WasmGC representation.
  const filename = pack('🙂.dx')
  const input = pack('a\r\n🙂x')
  const messages = [
    '2:2: expected one expression', '2:1: unexpected closing delimiter )',
    '2:3: unclosed delimiter, expected ]', "1:1: expected a name after ':'",
    '2:2: invalid string literal', '2:3: invalid string literal',
    '2:2: unpaired UTF-16 surrogate in atom',
  ]
  for (const [i, message] of messages.entries()) {
    const error = host.failure(i)
    const rendered = read(format(filename, input, error))
    assert.equal(rendered, '🙂.dx:' + message)
  }
  const location = emit('location')
  const diagnostic = emit('diagnostic')
  const label = pack('src/🙂/位置.dx')
  const advance = emit('advance')
  const position = wasmExports(`(module
    (type $p (struct (field i32) (field i32)))
    (func (export "row") (param (ref $p)) (result i32) (struct.get $p 0 (local.get 0)))
    (func (export "col") (param (ref $p)) (result i32) (struct.get $p 1 (local.get 0))))`)
  for (const s of [...texts, '\r', '\n', '\r\n', 'a🙂b\rc\nd\r\ne', 'x'.repeat(100000)]) {
    const value = pack(s)
    const ends = s.length > 100 ? [0, 1, s.length - 1, s.length] : Array.from({length: s.length + 1}, (_, i) => i)
    for (const end of ends) {
      const detail = end === 0 ? '' : 'expected “🙂”'
      const message = pack(detail)
      const lines = s.slice(0, end).split(/\r\n?|\n/)
      const column = 1 + [...lines.at(-1)].length
      const where = `src/🙂/位置.dx:${lines.length}:${column}`
      const located = read(location(label, value, end))
      const rendered = read(diagnostic(label, value, end, message))
      assert.equal(located, where)
      assert.equal(rendered, where + ': ' + detail)
      const result = advance(value, end, 0, 1, 1)
      assert.equal(position.row(result), lines.length)
      assert.equal(position.col(result), column)
    }
  }
  for (const kind of ['atom', 'line']) {
    const actual = emit(kind + '-end')
    const reference = host['scan-' + kind]
    for (const s of texts) {
      const value = pack(s)
      const starts = s.length > 100 ? [0, 1, s.length - 1, s.length] : Array.from({length: s.length + 1}, (_, i) => i)
      for (const at of starts) {
        const stop = kind === 'atom' ? /[()[\]{}";,\p{White_Space}]/u : /[\r\n]/
        const relative = s.slice(at).search(stop)
        const result = actual(value, at)
        assert.equal(result, relative < 0 ? s.length : at + relative, kind + ' at ' + at + ' of ' + s.length)
      }
      for (const at of [-1, s.length + 1, max]) {
        assert.throws(() => reference(value, at), WebAssembly.RuntimeError)
        assert.throws(() => actual(value, at), WebAssembly.RuntimeError)
      }
    }
  }
}

function checkFormatting(min, max, pack, read) {
  function compare(source, cases, options = {}) {
    return compareEmission('(import std/text) ' + source, cases, {standard: true, read, ...options})
  }
  const values = [min, min + 1, -1, 0, 1, max - 1, max]
  for (let power = 10; power <= 1e9; power *= 10) {
    for (const n of [power - 1, power, power + 1]) values.push(n, -n)
  }
  const wide = [-(1n << 63n), -42949672960n, -1n, 0n, 1n, 42949672960n, (1n << 63n) - 1n]
  compare('(export/fn f [(n i64/T)] text/T (text/format n "/" -1 "/" n))',
    wide.map(n => [n]), {results: wide.map(n => `${n}/-1/${n}`)})
  const numbers = compare('(export/fn f [(n i32/T)] text/T (text/format n))', values.map(n => [n]),
    {results: values.map(String)})
  assert.doesNotMatch(printWat(numbers), /\(data |\(start |\(array \(mut i32\)/)
  compare('(export/fn f [] text/T (text/format))', [[]], {results: ['']})
  // A text fragment needs a validating tail call while a single number falls through.
  const formatted = compare(`(export/fn f [(n i32/T)] text/T
    (match n (0 (text/format n "!")) (1 (text/format n)) (_ "other")))`,
    [[0], [1], [2]], {results: ['0!', '1', 'other']})
  const formattedWat = printWat(formatted)
  assert.match(formattedWat, /\breturn_call\b/)
  assert.doesNotMatch(formattedWat, /\breturn_call\b[^\n]*\n\s*return\b/)
  compareEmission(`(import std/text)
(global (mut visits) i32/T 0)
(export/struct Count [])
(export/fn show [(c Count)] text/T
  (do (global/set visits (+ 1 (global/get visits))) "one"))
(impl text/Display Count (display show))
(export/fn f [] i32/T
  (text/format (new Count) (return (global/get visits)) (trap)))`, [[], []], {standard: true, results: [1, 2]})
  compare(`(export/global message text/T "hé🙂")
(export/global erased (Nullable eq/T) (eq/of-ref (ref/nullable (global/get message))))
(export/fn f [] text/T (ref/cast text/T (global/get erased)))`, [[]], {results: ['hé🙂']})
  const unchanged = [pack('abc'), pack('\ud800')]
  compare('(export/fn f [(s text/T)] text/T (text/format s))', unchanged.map(s => [s]),
    {read: x => x, results: unchanged})
  compare('(export/fn f [(n i32/T) (b bool/T)] text/T (text/format n ":" b () n))', [[min, 0], [max, -1], [0, 2]],
    {results: [`${min}:false()${min}`, `${max}:true()${max}`, '0:true()0']})
  const joined = compare('(export/fn f [(s text/T) (t text/T)] text/T (text/format s t))',
    [[pack(''), pack('')], [pack('hello'), pack('🙂')], [pack('\ud83d'), pack('\ude42')]],
    {results: ['', 'hello🙂', '🙂'], traps: [
      [pack('\ud800'), pack('a')], [pack(''), pack('\udc00')], [pack('x'), pack('\ud800')],
      [pack('\udfff'), pack('🙂')], [pack('a'), pack('\udfff')], [pack('\udc00'), pack('\udc00')],
      [pack('\ud800\udbff'), pack('\udfff')], [pack('🙂'), pack('\udc00')],
    ]})
  assert.doesNotMatch(printWat(joined), /i32\.(div_s|rem_s)/)
  // Reusing one fragment reaches the signed limit and wraps a full 32-bit sum with small inputs.
  const repeated = compare(`(export/fn f [(n i32/T)] text/T
    (let part (ref/cast text/T (u16-array/repeat 97 n))
      (text/format ${'part '.repeat(1024)})))`, [[1]],
    {results: ['a'.repeat(1024)], traps: [[1 << 21], [1 << 22]]})
  // One overflow branch keeps V8's peak memory low on long argument lists.
  // Check the accumulated sign before allocation since an oversized allocation or copy can also trap.
  const measure = printWat(repeated).split('array.new_default')[0]
  assert.equal(measure.match(/\bunreachable\b/g)?.length, 1)
  assert.match(measure, /i32\.or\s+i32\.const 0\s+i32\.lt_s\s+if\b/)
  compare(`(export/struct Counter [(mut n i32/T)])
    (fn next [(c Counter)] i32/T (do (set c n (+ (get c n) 1)) (get c n)))
    (export/fn f [] text/T
      (let c (new Counter 0)
        (text/format (next c) (text/format (next c)) (next c) (get c n))))`, [[]], {results: ['1233']})
}

function checkPropagation() {
  checkPropagationCases((input, cases, _, results) => compareEmission(input, cases, {standard: true, results}))
}

function checkSource(pack, read) {
  const file = 'compiler/source.dx'
  const sources = Object.fromEntries(readdirSync('compiler')
    .filter(isModuleFile)
    .map(name => ['compiler/' + name, readFile('compiler/' + name)]))
  const fixture = sources[file] + `
(import function-name)
(export/fn names [(source text/T)] text/T (text/join (function-name/collect source) " "))
(export/fn files [] (map/T text/T text/T) (map/create))
(export/fn put [(files (map/T text/T text/T)) (path text/T) (data text/T)] unit/T (map/put files path data))
(export/fn loader [(files (map/T text/T text/T))] Loader
  (lambda [path]
    (match (map/get files path)
      ((Some data) (variant _ Ok data))
      ((None) (variant _ Err "not found")))))
(export/fn describe [(r (result/T Program Error))] text/T
  (match r
    ((Err e) (format-error e))
    ((Ok program)
      (let out (text/builder)
        (do (text/append out (text/format "entry " (get program entry)))
          (array/for-each (get program units) (lambda [unit]
            (let body (get unit body)
              (do
                (text/append out (text/format " | " (get (get unit source) path) " " (get body owner) " "
                  (option/value-or (get body name) "") " " (get body explicit)))
                (array/for-each (get body imports) (lambda [binding]
                  (text/append out (text/format " import " (get binding target) " "
                    (get binding alias) " " (get binding inline) " " (get (get binding form) start)))))
                (array/for-each (get body declarations) (lambda [form]
                  (text/append out (text/format " " (get form start) "-" (get form end)))))))))
          (text/of-builder out))))))
(export/fn failure [(which i32/T) (path text/T) (input text/T)] Error
  (let s (create path input)
    (match which
      (0 (variant _ Read s (variant reader/Error InvalidKeyword 3)))
      (1 (variant _ Module s (variant module/Error Duplicate 3 "name")))
      (2 (variant _ InvalidEntry path))
      (3 (variant _ Unavailable path "missing"))
      (_ (variant _ Import s 3 "dep" "unavailable")))))`
  let host
  {
    const root = mkdtempSync(join(work, 'loader-'))
    cpSync('std', join(root, 'std'), {recursive: true})
    for (const [path, text] of Object.entries(sources)) {
      const name = path.slice('compiler/'.length)
      writeFileSync(join(root, name), path === file ? fixture : text, {flag: 'wx'})
    }
    cpSync('tests/fixtures/function-name.dx', join(root, 'function-name.dx'), {errorOnExist: true, force: false})
    const bytes = query('', 0, {root, file: 'source.dx', standard: true, kind: 'emit',
      name: ['files', 'put', 'loader', 'describe', 'failure', 'names']})
    host = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  }
  const loaderBytes = query('', 0, {root: '.', file, standard: true, kind: 'emit', name: 'load'})
  const loaderModule = new WebAssembly.Module(loaderBytes)
  assert.deepEqual(WebAssembly.Module.imports(loaderModule), [])
  const load = new WebAssembly.Instance(loaderModule).exports.load
  function compareGraph(path, files, standard = false) {
    const table = host.files()
    for (const [name, source] of Object.entries(files)) host.put(table, pack(name), pack(source))
    const args = [pack(path), host.loader(table), Number(standard)]
    const result = read(host.describe(load(...args)))
    return result
  }
  checkGeneratedChecker(pack, read, host, sources)
  checkSymbolIndex(pack, read, host, sources)
  const graph = compareGraph('compiler/lookup.dx', sources)
  assert.match(graph, /^entry lookup /)
  assert.match(graph, /compiler\/module\.dx module /)
  const files = {
    'app/main.dx': '(import dep) (namespace util (import dep)) (module/name "demo") (module/exports explicit)',
    'app/dep.dx': '(import main) (import std/foo :as bar) (export/fn value [] i32/T 42)',
    'std/foo.dx': '(export/fn value [] i32/T 1)',
  }
  const local = 'entry main | app/main.dx main demo true import dep dep false 0 import util util true 13' +
    ' | app/main.dx util  false import dep dep false 29' +
    ' | app/dep.dx dep  false import main main false 0 import std/foo bar false 14 39-68'
  assert.equal(compareGraph('app/main.dx', files), local)
  assert.equal(compareGraph('app/main.dx', files, true), local + ' | std/foo.dx std/foo  false 0-28')
  const columns = {'app/main.dx': '(import "labels.csv" :as data)', 'app/labels.csv': 'a,b\r\n🍋\r\n'}
  assert.equal(compareGraph('app/main.dx', columns), 'app/labels.csv:2:2: expected 2 CSV fields, got 1')
  const settings = {'app/main.dx': '(import "cfg.json" :as cfg)', 'app/cfg.json': '{"port":null}'}
  assert.equal(compareGraph('app/main.dx', settings), 'app/cfg.json:1:9: expected a string, boolean, signed 32-bit integer, finite f64/T number, nonempty object or nonempty array')
  for (const [source, message] of [
    ['(import missing)', '1:1: missing.dx: not found'],
    ['(import ../bad)', '1:1: invalid import'],
    ['(namespace x) (namespace x)', '1:15: duplicate name x'],
    ['(import a :as x) (import b :as x)', '1:18: duplicate name x'],
    ['(module/name "")', '1:1: invalid module name'],
    ['(module/exports bad)', '1:1: invalid module exports'],
    ['🙂 (]', '1:4: unexpected closing delimiter ]'],
  ]) {
    assert.equal(compareGraph('main.dx', {'main.dx': source}), 'main.dx:' + message)
  }
  assert.equal(compareGraph('missing.dx', {}), 'missing.dx: not found')
  assert.equal(compareGraph('../escape.dx', {}), 'expected a relative path to a .dx, .json or .csv file or script: ../escape.dx')
  const bytes = query('', 0, {root: '.', file, standard: true, kind: 'emit', name: 'format-error'})
  const actual = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports['format-error']
  for (const [i, message] of [
    "项目.dx:2:1: expected a name after ':'", '项目.dx:2:1: duplicate name name',
    'expected a relative path to a .dx, .json or .csv file or script: 项目.dx', '项目.dx: missing', '项目.dx:2:1: dep: unavailable',
  ].entries()) {
    const error = host.failure(i, pack('项目.dx'), pack('🙂\nx'))
    assert.equal(read(actual(error)), message)
  }
}

const compilerEntries = ['compiler/lookup.dx', 'compiler/resident-command.dx', 'compiler/dependency.dx', 'compiler/range.dx', 'tools/span.dx', 'compiler/adapter.dx', 'compiler/editor.dx', 'compiler/target-entry.dx', 'compiler/dependency-report.dx', 'compiler/vendor.dx', 'compiler/test-record.dx', 'compiler/test-wrapper.dx']

function checkGeneratedChecker(pack, read, host, sources) {
  const root = mkdtempSync(join(work, 'checker-'))
  cpSync('std', join(root, 'std'), {recursive: true, errorOnExist: true, force: false})
  const adapter = String.raw`
(export/fn report [(path text/T) (read-file source/Loader)] text/T
  (match (source/load path read-file true)
    ((Err e) (source/format-error e))
    ((Ok input)
      (match (pipeline/prepare input "function" "")
        ((Err e) e)
        ((Ok prepared)
          (match (pipeline/check prepared)
            ((Err e) e)
            ((Ok functions) (text/join (array/map functions describe) "\n"))))))))
`
  const table = host.files()
  const inventory = new Map()
  for (const [path, source] of Object.entries(sources)) {
    const file = path.slice('compiler/'.length)
    writeFileSync(join(root, file), file === 'lookup.dx' ? source + adapter : source, {flag: 'wx'})
    const text = pack(source)
    inventory.set(path, read(host.names(text)))
    host.put(table, pack(path), text)
  }
  for (const path of ['tools/span.dx', 'tools/selector-command.dx']) {
    const text = pack(readFile(path))
    inventory.set(path, read(host.names(text)))
    host.put(table, pack(path), text)
  }
  for (const file of readdirSync('std').filter(name => name.endsWith('.dx'))) {
    host.put(table, pack('std/' + file), pack(readFile('std/' + file)))
  }
  const bytes = query('', 0, {root, file: 'lookup.dx', standard: true, kind: 'emit', name: 'report'})
  const module = new WebAssembly.Module(bytes)
  assert.deepEqual(WebAssembly.Module.imports(module), [])
  const report = new WebAssembly.Instance(module).exports.report
  const loader = host.loader(table)
  const checked = new Map()
  for (const path of compilerEntries) {
    const actual = read(report(pack(path), loader))
    const expected = query('', 0, {kind: 'check', name: [], root: '.', file: path, standard: true})
    assert.equal(actual, expected, path)
    for (const line of actual.split('\n')) {
      const split = line.indexOf(' ')
      const key = line.slice(0, split)
      const type = line.slice(split + 1)
      if (checked.has(key)) assert.equal(type, checked.get(key), key)
      checked.set(key, type)
    }
  }
  checkGraphCoverage(inventory, checked)
  for (const bad of ['(export/fn f [] bool/T 1)', '(export/fn f [] i32/T 0) (export/fn f [] i32/T 2)', '🙂 (]']) {
    host.put(table, pack('bad.dx'), pack(bad))
    writeFileSync(join(root, 'bad.dx'), bad)
    assert.equal(read(report(pack('bad.dx'), loader)),
      query('', 1, {kind: 'check', name: [], root, file: 'bad.dx', standard: true}))
  }
}

function checkSymbolIndex(pack, read, files, sources) {
  // Keep source/Program imported on both sides so it carries the same nominal marker.
  const root = mkdtempSync(join(work, 'index-'))
  cpSync('std', join(root, 'std'), {recursive: true, errorOnExist: true, force: false})
  // A separate entry keeps the symbol and signature import cycle under its real names.
  const modules = {}
  for (const [path, contents] of Object.entries(sources)) {
    const file = path.slice('compiler/'.length)
    modules[file.slice(0, -3)] = contents
    writeFileSync(join(root, file), contents, {flag: 'wx'})
  }
  const fixture = symbolFixture
  writeFileSync(join(root, 'index.dx'), fixture, {flag: 'wx'})
  function emit(name) {
    const bytes = query('', 0, {root, file: 'index.dx', standard: true, kind: 'emit', name})
    return new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports[name]
  }
  const host = {answer: emit('answer'), 'category-at': emit('category-at')}
  const program = emit('program')
  // Pass the opaque index between separately emitted modules from the same compiler.
  const statusOf = emit('status')
  const unwrap = emit('unwrap')
  const collect = emit('collect')
  const lookup = emit('lookup')
  function compare(entry, inputs, queries, status = 'ok') {
    const table = files.files()
    for (const [name, input] of Object.entries(inputs)) files.put(table, pack(name), pack(input))
    const args = [pack(entry), files.loader(table)]
    const actual = collect(program(...args))
    assert.equal(read(statusOf(actual)), status)
    for (const [owner, kind, name, pattern] of queries) {
      const key = [pack(owner), host['category-at'](kind), pack(name)]
      const answer = read(host.answer(lookup(unwrap(actual), ...key)))
      assert.match(answer, pattern)
    }
  }
  symbolCases(compare, sources)
}

function checkDerivations(pack) {
  const library = results => ({standard: true, results})
  compareEmission(`(export/fn f [(n i32/T)] i32/T
    (let bytes (byte-array/literal 0 n 128 255)
      (do (byte-array/copy bytes 0 bytes 1 3)
        (byte-array/fill bytes 2 n 2)
        (+ (byte-array/get bytes 0) (+ (byte-array/get-signed bytes 1) (byte-array/get-signed bytes 3))))))`,
    [[0], [127], [128], [-1], [256]], {results: [-128, 126, -128, 126, -128]})
  compareEmission(`(export/fn f [(n i64/T)] i64/T (i64/shift-right-unsigned n (i64/from-i32 32)))`,
    [[0n], [-1n], [1n << 55n]], {results: [0n, 4294967295n, 8388608n]})
  const traits = '(import std/equal :as e) (import std/hash :as h) '
  const keys = traits + `(export/enum Kind (Function) (Type) (Trait) (Global) :derive [e/Eq h/Hash])
    (export/struct Key [(kind Kind) (name text/T)] :derive [e/Eq h/Hash])
    (fn key [(tag i32/T) (s text/T)] Key
      (new Key (match tag (0 (variant _ Function)) (1 (variant _ Type))
        (2 (variant _ Trait)) (_ (variant _ Global))) s)) `
  const tags = [0, 1, 2, 3]
  const names = ['', 'name', '🙂', 'long'.repeat(64)]
  const mix = (acc, value) => (Math.imul(31, acc) + value) | 0
  const hashes = names.map(name => name.split('').reduce((acc, unit) => mix(acc, unit.charCodeAt(0)), 0))
  compareEmission(keys + '(export/fn f [(tag i32/T) (s text/T)] i32/T (h/of (key tag s)))',
    tags.flatMap(i => names.map(s => [i, pack(s)])),
    library(tags.flatMap(tag => hashes.map(hash => mix(tag, hash)))))
  compareEmission(keys + '(export/fn f [(i i32/T) (j i32/T)] bool/T (e/same (key i "X") (key j "X")))',
    [[0, 0], [0, 1], [1, 2], [3, 3]], library([1, 0, 0, 1]))
  const tree = traits + `(export/enum (Tree A) (Empty) (Leaf A) (Branch (Tree A) (Tree A)) :derive [e/Eq h/Hash])
    (fn make [(x i32/T)] (Tree i32/T)
      (if (< x 0) (variant _ Empty)
        (variant _ Branch (variant _ Leaf x) (variant _ Leaf 2)))) `
  const branch = x => mix(mix(2, mix(1, x)), mix(1, 2))
  compareEmission(tree + '(export/fn f [(x i32/T)] i32/T (h/of (make x)))', [[-1], [0], [2147483647]],
    library([0, branch(0), branch(2147483647)]))
  compareEmission(tree + '(export/fn f [(x i32/T) (y i32/T)] bool/T (e/same (make x) (make y)))',
    [[-1, -1], [-1, 1], [1, 1], [1, 2]], library([1, 0, 1, 0]))
  const wide = [1n, -1n, 1n << 42n]
  const wideHashes = wide.map(n => {
    const high = Number(BigInt.asUintN(64, n * 0x9e3779b97f4a7c15n) >> 32n)
    return high ^ (high >>> 16)
  })
  compareEmission(traits + `(export/struct Wide [(x i64/T)] :derive [e/Eq h/Hash])
    (export/fn f [(x i64/T)] i32/T (h/of (new Wide x)))`, wide.map(n => [n]), library(wideHashes))
  compareEmission(traits + `(export/struct Stop [])
    (export/fn fail [(x Stop) (y Stop)] bool/T (trap))
    (impl e/Eq Stop (equal fail))
    (export/struct Pair [(first i32/T) (last Stop)] :derive [e/Eq])
    (export/fn f [(x i32/T)] bool/T (e/same (new Pair x (new Stop)) (new Pair 0 (new Stop))))`,
    [[1]], {...library([0]), traps: [[0]]})
}

function checkNominalTypes() {
  const model = `(namespace model :as m
    (export/struct (Box A) [(n i32/T)])
    (export/enum Status (A) (B) (C) (D))
    (export/enum (Event A) (Empty) (Item A))) `
  const input = model + `(export/fn f [(b (m/Box i32/T))] (m/Event (m/Box i32/T))
    (variant _ Item b))`
  const fixture = model + `
    (export/fn box [] (m/Box i32/T) (new (m/Box i32/T) 42))
    (export/fn optional [] (m/Box (Nullable text/T)) (new (m/Box (Nullable text/T)) 42))
    (export/fn external [] (m/Box (Nullable extern/T)) (new (m/Box (Nullable extern/T)) 43))
    (export/fn plain [] (m/Box text/T) (new (m/Box text/T) 44))
    (export/fn other [] (m/Box bool/T) (new (m/Box bool/T) 42))
    (export/fn read [(e (m/Event (m/Box i32/T)))] i32/T (match e ((Item b) (get b n)) (_ 0)))
    (export/fn status [] m/Status (variant _ D))`
  const host = compileInspector(fixture, ['box', 'optional', 'external', 'plain', 'other', 'read', 'status'])
  const compile = source => new WebAssembly.Instance(new WebAssembly.Module(query(source, 0, {kind: 'emit'}))).exports.f
  const make = compile(input)
  assert.equal(host.read(make(host.box())), 42)
  assert.throws(() => make(host.other()), TypeError)
  const optional = compile(model + '(export/fn f [(box (m/Box (Nullable text/T)))] i32/T (get box n))')
  assert.equal(optional(host.optional()), 42)
  assert.throws(() => optional(host.plain()), TypeError)
  assert.throws(() => optional(host.external()), TypeError)
  const external = compile(model + '(export/fn f [(box (m/Box (Nullable extern/T)))] i32/T (get box n))')
  assert.equal(external(host.external()), 43)
  const flag = compile(model + '(export/fn f [(s m/Status)] bool/T (match s ((D) true) (_ false)))')
  assert.equal(flag(host.status()), 1)
  const long = '(namespace example/really-long-namespace-for-chunking :as m (export/struct T [(n i32/T)])) '
  const producer = long + '(export/fn make [] m/T (new m/T 42))'
  const value = (compileInspector(producer, ['make'])).make()
  assert.equal(compile(long + '(export/fn f [(x m/T)] i32/T (get x n))')(value), 42)
}

function checkEnums(read) {
  const choice = '(export/enum Choice (Empty) (Left i32/T) (Right i32/T) (Name text/T)) '
  compareEmission(choice + `(fn make [(x i32/T)] Choice
    (match x
      (0 (variant Choice Empty))
      (1 (variant Choice Left 5))
      (2 (variant Choice Right 5))
      (_ (variant Choice Name "🙂"))))
    (export/fn f [(x i32/T)] i32/T
      (match (make x)
        ((Left n) (+ n 10))
        ((Right n) (+ n 20))
        ((Name s) (text/code-unit-length s))
        ((Empty) -1)))`, [[0], [1], [2], [3]], {results: [-1, 15, 25, 2]})
  compareEmission(`(export/enum Flag (Off) (On))
    (export/fn f [(b bool/T)] i32/T
      (match (if b (variant Flag On) (variant Flag Off)) ((On) 1) ((Off) 0)))`, [[0], [1]], {results: [0, 1]})
  compareEmission(`(export/enum (Either A) (Left A) (Right A))
    (fn (wrap A) [(v A)] (Either A) (variant (Either A) Left v))
    (export/fn f [(b bool/T)] text/T
      (match (if b (wrap "left") (variant (Either text/T) Right "right"))
        ((:or (Left s) (Right s)) s)))`, [[0], [1]], {read, results: ['right', 'left']})
  compareEmission(`(export/struct Label [(name text/T)])
    (export/enum Inner (Some Label) (None))
    (export/enum Outer (Item Inner) (Empty))
    (export/fn f [(b bool/T)] text/T
      (match (variant Outer Item (if b (variant Inner Some (new Label "value")) (variant Inner None)))
        ((Item (Some {name s})) :when (! (text/= s "")) s)
        (_ "missing")))`, [[0], [1]], {read, results: ['missing', 'value']})
  // Cross the signed heap-index boundary for both the cast and a reference field.
  const cases = Array.from({length: 70}, (_, i) => '(C' + i + ' i32/T)').join(' ')
  compareEmission(`(export/enum Wide ${cases}) (export/struct Holder [(value Wide)])
    (export/fn f [(n i32/T)] i32/T
      (match (get (new Holder (variant Wide C69 n)) value)
        ((C69 x) x)
        (_ 0)))`, [[42]], {results: [42]})
  compareEmission(`(export/enum Loop (End) (Next Loop))
    (export/fn f [(n i32/T)] i32/T
      (match (variant Loop Next (variant Loop End)) ((Next (End)) n) (_ 0)))`, [[42]], {results: [42]})
  compareEmission(choice + '(export/fn f [] bool/T (ref/same (variant Choice Empty) (variant Choice Empty)))', [[]], {results: [0]})
}

function checkRecords(read) {
  const point = '(export/struct Point [(mut x i32/T) (y i32/T :default 7)]) '
  compareEmission(point + '(export/fn f [(x i32/T)] i32/T (get (new Point {x x}) y))', [[5]], {results: [7]})
  compareEmission(point + `(export/fn f [(n i32/T)] i32/T
    (let p (new Point n 9)
      (let q (new Point {y (do (set p x (+ n 1)) n) x (get p x)})
        (- (get q x) (get q y)))))`, [[0], [20], [2147483647]], {results: [1, 1, 1]})
  compareEmission(point + `(export/fn f [(n i32/T)] i32/T
    (let p (new Point n 9)
      (let q (with p {y (do (set p x 99) (get p x))})
        (if (ref/same p q) 0 (+ (get q x) (get q y))))))`, [[0], [-2], [10]], {results: [99, 97, 109]})
  compareEmission(point + `(export/struct (Box A) [(item A)])
    (fn (wrap A) [(x A)] (Box A) (new (Box A) x))
    (export/fn f [(n i32/T)] bool/T
      (let p (new Point n 9)
        (let q (new (Box Point) p)
          (do (set (get q item) x (get (wrap (+ n 1)) item))
            (and (ref/same p (get q item)) (= (get p x) (+ n 1)))))))`, [[-1], [42]], {results: [1, 1]})
  compareEmission('(export/struct Empty []) (export/fn f [] bool/T (ref/same (new Empty) (new Empty)))', [[]], {results: [0]})
  compareEmission(`(export/struct (Box A) [(v A)])
    (export/fn f [(n i32/T)] i32/T
      (get (get (new (Box (Box i32/T)) (new (Box i32/T) n)) v) v))`, [[42]], {results: [42]})
  const layout = compareEmission(point + `(fn pick [(a Point) (b Point)] Point
    (match (get a x) (0 b) (_ a)))
    (export/fn f [(n i32/T)] i32/T
      (let p (if (< n 0) (new Point 1 2) (new Point n 3))
        (get (pick :b (new Point 4 5) :a p) y)))`, [[-1], [0], [1]], {results: [2, 5, 3]})
  const listing = printWat(layout)
  assert.match(listing, /\(struct \(field \(mut i32\)\) \(field i32\)\)/)
  assert.doesNotMatch(listing, /\(array /)
  compareEmission(point + `(export/fn f [] text/T
    (let p (new Point 1 2) (if (= (get p x) 1) "ok" "no")))`, [[]], {read, results: ['ok']})
  // A guard may mutate the subject after the pattern has bound its fields.
  compareEmission(point + `(export/fn f [(n i32/T)] i32/T
    (let p (new Point n 3)
      (match p
        ({x old} :when (do (set p x 77) (> old 0)) old)
        ({x current} current))))`, [[-5], [0], [8]], {results: [77, 77, 8]})
  compareEmission(`(export/struct Pair [(left text/T) (right text/T)])
    (export/fn f [(n i32/T)] i32/T
      (match (new Pair (if (= n 0) "a" "long") "b")
        ((:or {left "a" right s} {left s}) (text/code-unit-length s))))`, [[0], [1]], {results: [1, 4]})
  compareEmission(`(export/struct Row [(a (array/T i32/T)) (b (array/T i32/T))])
    (export/fn f [(n i32/T)] i32/T
      (match (new Row (array/literal i32/T n) (array/literal i32/T 10))
        ((:or {a (:array 0) b xs} {a xs}) (array/get xs 0))))`, [[0], [5]], {results: [10, 5]})
  compareEmission('(export/struct Cycle [(next Cycle)]) (export/fn f [(x Cycle)] Cycle x)', [], {results: [], rejected: [[null]]})
  compareEmission(`(export/struct Item [(names (array/T text/T))])
    (export/fn f [] i32/T
      (let xs (array/literal Item (new Item (array/literal text/T "ok")))
        (array/length (get (array/get xs 0) names))))`, [[]], {results: [1]})
  compareEmission(`(export/enum (Chain A) (End A) (Next (Chain i32/T)))
    (export/fn f [] i32/T
      (match (variant (Chain bool/T) Next (variant (Chain i32/T) End 42))
        ((Next (End x)) x) (_ 0)))`, [[]], {results: [42]})
  assert.match(query('(export/struct (Grow A) [(next (Grow (array/T A)))]) (export/fn f [(x (Grow i32/T))] unit/T ())',
    1, {kind: 'emit'}), /expanding generic layout/)
}

function checkCallbacks(pack, read) {
  const library = {standard: true}
  const strings = ['', '/', 'a/', '/a', 'a//b', '.', '..', 'a/.', '../b', 'std/text', '𝄞/☃',
    'a:b', 'a\\b', 'x\0y', 'a/b/c', 'a'.repeat(200) + '/ok']
  const cases = strings.map(s => [pack(s)])
  compareEmission('(import std/text) (export/fn f [(s text/T)] bool/T (text/contains s "/"))', cases,
    {...library, results: strings.map(s => Number(s.includes('/')))})
  compareEmission(`(import std/text) (export/fn f [(s text/T)] text/T
    (text/join (text/split s "/") "|"))`, cases, {...library, read, results: strings.map(s => s.replaceAll('/', '|'))})

  const file = 'compiler/module.dx'
  const bytes = query('', 0, {root: '.', file, standard: true, kind: 'emit', name: 'valid-path'})
  const module = new WebAssembly.Module(bytes)
  assert.deepEqual(WebAssembly.Module.imports(module), [])
  const valid = new WebAssembly.Instance(module).exports['valid-path']
  for (const [i, [input]] of cases.entries()) {
    const result = valid(input)
    const path = strings[i]
    const accepted = !/[:\\\0]/.test(path) && path.split('/').every(part => !['', '.', '..'].includes(part))
    assert.equal(result, Number(accepted), path)
  }
  assert.equal(valid(pack('x/'.repeat(10000) + 'a')), 1)

  compareEmission(`(import std/array)
    (export/fn f [(target i32/T)] bool/T
      (array/any (array/literal i32/T 1 2 3)
        (lambda [x] (if (= x 3) (trap) (= x target)))))`, [[1], [2]], {...library, results: [1, 1], traps: [[0]]})
  compareEmission(`(fn plus [(x i32/T)] i32/T (+ x 1))
    (export/fn f [(x i32/T)] i32/T
      (let/* [
        (nested (lambda [(y i32/T)] (-> i32/T i32/T) (lambda [z] (+ x (+ y z)))))
        (p (if (< x 0) plus (nested 5)))]
        (+ 1 (p 2))))`, [[-1], [0], [17]], {results: [4, 8, 25]})
  compareEmission(`(export/struct Counter [(mut n i32/T)])
    (export/fn f [] i32/T
      (let/* [
        (c (new Counter 0))
        (bump (lambda [] i32/T (do (set c n (+ 1 (get c n))) (get c n))))]
        (+ (bump) (bump))))`, [[]], {results: [3]})
  compareEmission(`(export/trait Key (value [Self] i32/T))
    (export/struct Box [(n i32/T)])
    (fn unwrap [(box Box)] i32/T (get box n))
    (impl Key Box (value unwrap))
    (fn (key (A Key)) [(x A)] i32/T (method Key value x))
    (export/fn f [(x i32/T)] i32/T (key (new Box x)))`, [[-1], [42]], {results: [-1, 42]})

  const mismatch = `(export/trait Key (value [Self] i32/T))
    (export/fn wrong [(x i32/T)] bool/T true)
    (impl Key i32/T (value wrong))
    (export/fn f [] i32/T (method Key value 1))`
  assert.match(query(mismatch, 1, {kind: 'emit'}), /'wrong' cannot implement 'value'.*expected result i32\/T, got bool\/T/)
  // The inner closure copies a captured binder before the original name is shadowed.
  compareEmission(`(fn save [(f (-> i32/T i32/T))] (-> i32/T i32/T)
      (lambda [x]
        (let saved f
          (let f (lambda [(n i32/T)] i32/T (+ n 1))
            (f (saved x))))))
    (export/fn f [(x i32/T)] i32/T
      (apply (save (lambda [y] (- x y))) 3))`, [[0], [9]], {results: [-2, 7]})
  // A computed target runs exactly once before the argument reads the same field.
  compareEmission(`(export/struct Counter [(mut n i32/T)])
    (fn choose [(c Counter)] (-> i32/T i32/T)
      (do (set c n (+ (get c n) 1)) (lambda [x] (+ x (get c n)))))
    (export/fn f [(n i32/T)] i32/T
      (let c (new Counter n)
        (apply (choose c) (get c n))))`, [[0], [5]], {results: [2, 12]})
  // Exchange closures with the same public signature across module boundaries.
  const source = `(export/fn make [(n i32/T)] (-> i32/T bool/T) (lambda [x] (< x n)))
    (export/fn invoke [(p (-> i32/T bool/T)) (x i32/T)] bool/T (p x))
    (export/fn wrong [] (-> i32/T i32/T) (lambda [x] x))`
  // The marker distinguishes a boolean result from an integer with the same Wasm representation.
  const host = wasmExports(`(module
    (rec
      (type $test (func (param (ref $predicate) i32) (result i32)))
      (type $predicate (sub (struct (field (ref $test)))))
      (type $marker (func (param i32 i64))))
    (type $bound (sub final $predicate (struct (field (ref $test)) (field i32))))
    (func $less (type $test) (param (ref $predicate) i32) (result i32)
      local.get 1 local.get 0 ref.cast (ref $bound) struct.get $bound 1 i32.lt_s)
    (elem declare func $less)
    (func (export "make") (param i32) (result (ref $predicate))
      ref.func $less local.get 0 struct.new $bound)
    (func (export "invoke") (param (ref $predicate) i32) (result i32)
      local.get 0 local.get 1 local.get 0 struct.get $predicate 0 call_ref $test))`)
  function emit(name) {
    const bytes = query(source, 0, {kind: 'emit', name})
    return new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports[name]
  }
  const make = emit('make')
  const invoke = emit('invoke')
  const wrong = emit('wrong')()
  for (const peer of [host]) {
    for (const n of [-1, 0, 1]) {
      const local = make(n)
      const foreign = peer.make(n)
      for (const x of [-1, 0, 1]) {
        assert.equal(invoke(foreign, x), Number(x < n))
        assert.equal(peer.invoke(local, x), Number(x < n))
        assert.equal(invoke(local, x), Number(x < n))
      }
    }
    assert.throws(() => peer.invoke(wrong, 0), TypeError)
  }
  assert.throws(() => invoke(wrong, 0), TypeError)
}

function checkTypeParams(pack) {
  const modules = Object.fromEntries(readdirSync('compiler')
    .filter(isModuleFile)
    .map(name => [name.slice(0, -3), readFile('compiler/' + name)]))
  modules.signature = modules.signature.replace('(fn type-params ', '(export/fn type-params ')
  const fixture = readFile('tests/fixtures/reader-form.dx')
  const host = compileInspector(fixture, ['parse', 'items', 'count', 'child'])
  const root = mkdtempSync(join(work, 'params-'))
  cpSync('std', join(root, 'std'), {recursive: true})
  for (const [name, input] of Object.entries(modules)) writeFileSync(join(root, name + '.dx'), input, {flag: 'wx'})
  const bytes = query('', 0, {root, file: 'signature.dx', standard: true, kind: 'emit', name: 'type-params'})
  const actual = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports['type-params']
  for (const [input, count] of [
    ['Foo', 1], ['()', 0], ['(Box A)', 2], ['(Pair (Box A) B)', 3],
    ['[a b]', 1], ['{x 1}', 1], ['(Tree (Node (Leaf 1)))', 2],
  ]) {
    const form = host.parse(pack(input))
    const children = actual(form)
    assert.equal(host.count(children), count, input)
    if (input.startsWith('(')) assert.equal(children, host.items(form), input)
    else assert.equal(host.child(children, 0), form, input)
  }
}

function checkReferenceArrays(pack, read) {
  for (const [body, results] of [
    ['(array/get (mark xs) (return (global/get visits)))', [1, 2]],
    ['(array/copy (mark xs) 0 (return (global/get visits)) (trap) 1)', [1, 2]],
    ['(array/copy (return (global/get visits)) 0 (mark xs) 0 1)', [0, 0]],
    ['(array/fill (mark xs) 0 (return (global/get visits)) (trap))', [1, 2]],
    ['(array/set (return (global/get visits)) 0 (trap))', [0, 0]],
    ['(byte-array/get (return (global/get visits)) (trap))', [0, 0]],
    ['(array/length (array/new-default bool/T (return (global/get visits))))', [0, 0]],
    ['(array/new-default bool/T (return 42))', [42, 42]],
    ['(array/repeat (array/get (mark xs) 0) (return (global/get visits)))', [1, 2]],
    ['(array/literal bool/T (array/get (mark xs) 0) (return (global/get visits)) (trap))', [1, 2]],
    ['(array/length (array/literal _ (return 42) true (trap)))', [42, 42]],
    ['(array/length (array/repeat (return 42) (trap)))', [42, 42]],
    ['(array/length (array/repeat (if (array/get (mark xs) 0) (trap) (return (global/get visits))) (trap)))', [1, 2]],
    ['(array/length (array/get (array/literal (array/T bool/T) (return 42)) 0))', [42, 42]],
    ['(array/length (array/get (array/literal (array/T bool/T) xs) (return 42)))', [42, 42]],
  ]) {
    compareEmission(`(global (mut visits) i32/T 0)
(fn mark [(xs (array/T bool/T))] (array/T bool/T)
  (do (global/set visits (+ (global/get visits) 1)) xs))
(export/fn f [] i32/T
  (let xs (array/literal bool/T false)
    ${body}))`, [[], []], {results})
  }
  const a = pack('a')
  const b = pack('🙂')
  compareEmission(`(export/fn f [(a text/T) (b text/T) (i i32/T)] text/T
    (let xs (array/repeat a 4)
      (do (array/set xs 1 b)
        (array/fill xs 2 b 2)
        (array/copy xs 1 xs 0 3)
        (array/get xs i))))`, [0, 1, 2, 3].map(i => [a, b, i]), {results: [a, a, b, b], traps: [[a, b, -1], [a, b, 4]]})
  compareEmission(`(export/fn f [(s text/T)] text/T
    (match (array/literal text/T s "tail")
      ((:array "a" x) x)
      ((:array x :rest) x)
      (_ "")))`, [[a], [b]], {read, results: ['tail', '🙂']})
  compareEmission(`(export/struct Node [(children (array/T Node)) (value i32/T)])
    (export/fn f [(n i32/T)] bool/T
      (let leaf (new Node (array/literal Node) n)
        (let root (new Node (array/literal Node leaf) 0)
          (match root ({children (:array child)} (ref/same leaf child)) (_ false)))))`, [[42]], {results: [1]})
  compareEmission(`(export/fn f [(x text/T)] text/T
    (let xs (array/literal text/T x ${'x '.repeat(10000)}"last") (array/get xs 10001)))`, [[b]], {read, results: ['last']})
  compareEmission(`(export/fn f [(b bool/T)] bool/T
    (let xs (array/literal bool/T b false)
      (match xs ((:array x _) x) (_ false))))`, [[0], [1]], {results: [0, 1]})
  compareEmission('(export/fn f [] i32/T (array/length (array/literal unit/T () ())))', [[]], {results: [2]})
  compareEmission('(export/fn f [(x f64/T)] f64/T (array/get (array/literal f64/T x) 0))', [[1.5], [NaN]], {results: [1.5, NaN]})
}

function checkArrayWrites(pack, read) {
  const source = `(export/fn copy [(dst (array/T i32/T)) (i i32/T) (src (array/T i32/T)) (j i32/T) (n i32/T)] unit/T
  (array/copy dst i src j n))
(export/fn fill [(dst (array/T i32/T)) (i i32/T) (n i32/T)] unit/T
  (array/fill dst i -7 n))`
  const bytes = query(source, 0, {kind: 'emit', name: ['copy', 'fill']})
  const actual = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  for (const api of [actual]) {
    const initial = [1, 2, 3, 4]
    const other = [5, 6, 7]
    const edges = [-1, 0, 1, 2, 3, 4, 5, 2147483647]
    const fits = (xs, i, n) => i >= 0 && n >= 0 && i + n <= xs.length
    // A failed bounds check must leave the entire destination unchanged.
    for (const n of edges) for (const i of edges) {
      const filled = pack(...initial)
      const expected = initial.slice()
      if (fits(initial, i, n)) {
        api.fill(filled, i, n)
        expected.fill(-7, i, i + n)
      } else assert.throws(() => api.fill(filled, i, n), WebAssembly.RuntimeError)
      assert.equal(read(filled), expected.join(','), `fill ${i} ${n}`)
      for (const from of [initial, other]) for (const j of edges) {
        const dst = pack(...initial)
        const src = from === initial ? dst : pack(...from)
        const result = initial.slice()
        if (fits(initial, i, n) && fits(from, j, n)) {
          api.copy(dst, i, src, j, n)
          result.splice(i, n, ...from.slice(j, j + n))
        } else assert.throws(() => api.copy(dst, i, src, j, n), WebAssembly.RuntimeError)
        const label = `copy ${i} ${j} ${n} from ${src === dst ? 'self' : 'other'}`
        assert.equal(read(dst), result.join(','), label)
        if (src !== dst) assert.equal(read(src), other.join(','), label)
      }
    }
  }
}

function checkIntArrays(min, max, readText) {
  // Build arrays outside dX to check element width, mutability and reference identity across modules.
  const ints = wasmExports(`(module
    (type $a (array (mut i32)))
    (func (export "make") (param i32) (result (ref $a)) (array.new_default $a (local.get 0)))
    (func (export "put") (param (ref $a) i32 i32) (array.set $a (local.get 0) (local.get 1) (local.get 2)))
    (func (export "get") (param (ref $a) i32) (result i32) (array.get $a (local.get 0) (local.get 1)))
    (func (export "len") (param (ref $a)) (result i32) (array.len (local.get 0))))`)
  function pack(...xs) {
    const value = ints.make(xs.length)
    xs.forEach((x, i) => ints.put(value, i, x))
    return value
  }
  function read(value) {
    return Array.from({length: ints.len(value)}, (_, i) => ints.get(value, i)).join(',')
  }

  const library = {standard: true, results: [42]}
  assert.deepEqual(compareEmission('(import std/vector) (export/fn f [] i32/T 42)', [[]], library),
    compareEmission('(export/fn f [] i32/T 42)', [[]], {results: [42]}))
  compareEmission(`(import std/vector :as v)
    (export/fn f [(i i32/T)] i32/T
      (let xs ((v/create i32/T))
        (do (v/push xs 10) (v/push xs 20) (v/push xs 30) (v/push xs 40)
          (match (v/maybe-get xs i) ((Some n) n) ((None) -1)))))`,
    [[min], [-1], [0], [1], [2], [3], [4], [max]], {standard: true, results: [-1, -1, 10, 20, 30, 40, -1, -1]})
  checkArrayWrites(pack, read)
  for (const type of ['i32/T', 'i64/T', 'f32/T', 'f64/T', 'bool/T', 'unit/T', 'funcref']) {
    const explicit = `(export/fn f [(n i32/T)] (array/T ${type}) (array/new-default ${type} n))`
    const bytes = query(explicit, 0, {kind: 'emit'})
    assert.deepEqual(query(explicit.replace('new-default ' + type, 'new-default _'), 0, {kind: 'emit'}), bytes)
    const listing = printWat(bytes)
    assert.match(listing, /local\.get 0\s+array\.new_default/)
  }
  const inferred = `
(import std/array :as a)
(import std/option :as o)
(export/struct Box [(value i32/T)])
(export/fn f [(n i32/T)] i64/T
  (let/* [
    (items (a/init n (lambda [i] (new Box i))))
    (numbers (a/map items (lambda [box] (get box value))))
    (first (o/value-or (a/find numbers (lambda [x] (> x 0))) 0))]
    (a/fold numbers (i64/from-i32 first) (lambda [total x] (i64/+ total (i64/from-i32 x))))))`
  const specialized = inferred
    .replace('(a/init n', '((a/init Box) n')
    .replace('(a/map items', '((a/map Box i32/T) items')
    .replace('(a/find numbers', '((a/find i32/T) numbers')
    .replace('(a/fold numbers', '((a/fold i32/T i64/T) numbers')
  const inputs = [[0], [1], [4], [100]]
  const options = {standard: true, results: [0n, 0n, 7n, 4951n]}
  assert.deepEqual(compareEmission(inferred, inputs, options), compareEmission(specialized, inputs, options))
  const samples = [[], [1], [1, 2], [0, 3, 9], [4, 0, 7], [5, 6, 7], [0, 0, 8, 9]]
  const matchArray = (arms, results) => compareEmission(
    '(export/fn f [(a (array/T i32/T))] i32/T (match a ' + arms + '))', samples.map(xs => [pack(...xs)]), {results})
  matchArray('((:array) 50) ((:array x) x) ((:array (:range 1 5) y :rest) y) (_ 0)',
    [50, 1, 2, 0, 0, 6, 0])
  matchArray('((:or (:array 0 x y :rest) (:array y 0 x :rest)) :when (> y 0) (- x y)) (_ 99)',
    [99, 99, 99, -6, 3, 99, -8])
  matchArray('((:or (:as (:array 1 :rest) all) (:as (:array 4 :rest) all)) (array/length all)) (_ 0)',
    [0, 1, 2, 0, 3, 0, 0])
  compareEmission('(fn (empty A) [(xs (array/T A) :default (array/literal _))] (array/T A) xs) ' +
    '(export/fn f [] (array/T i32/T) ((empty i32/T)))', [[]], {read, results: ['']})
  const xs = pack(min, 1, max)
  const empty = pack()
  const bytes = compareEmission('(fn (id A) [(x A)] A x) ' +
    '(export/fn f [(a (array/T i32/T))] (array/T i32/T) (id a))', [[xs], [empty]], {results: [xs, empty]})
  const wat = printWat(bytes)
  assert.match(wat, /\(array \(mut i32\)\)/)
  assert.doesNotMatch(wat, /\bi16\b/)
  compareEmission('(export/fn f [(a (array/T i32/T))] i32/T (array/length a))', [[xs], [empty]], {results: [3, 0]})
  compareEmission('(export/fn f [(a (array/T i32/T)) (i i32/T)] i32/T (array/get a i))',
    [[xs, 0], [xs, 2]], {results: [min, max], traps: [[xs, -1], [xs, 3], [empty, 0]]})
  compareEmission('(export/fn f [(x i32/T)] (array/T i32/T) (array/literal i32/T 7 x (+ x 1)))',
    [[min], [max]], {read, results: [`7,${min},${min + 1}`, `7,${max},${min}`]})
  // Cross the engine's array.new_fixed limit with a dynamic initializer.
  compareEmission(`(export/fn f [(x i32/T)] (array/T i32/T) (array/literal i32/T x ${'0 '.repeat(10000)}9))`,
    [[max]], {read, results: [max + ',' + '0,'.repeat(10000) + '9']})
  compareEmission('(export/fn f [(n i32/T)] (array/T i32/T) (array/repeat -9 n))',
    [[0], [1], [129]], {read, results: ['', '-9', Array(129).fill(-9).join(',')], traps: [[-1]]})
  compareEmission('(export/fn f [] bool/T (ref/same (array/literal i32/T) (array/literal i32/T)))', [[]], {results: [0]})
  compareEmission('(export/fn f [(i i32/T)] (array/T i32/T) ' +
    '(let a (array/repeat 0 3) (do (array/set a i 99) a)))',
    [[0], [2]], {read, results: ['99,0,0', '0,0,99'], traps: [[-1], [3]]})
  compareEmission('(export/fn f [(i i32/T) (n i32/T)] (array/T i32/T) ' +
    '(let a (array/literal i32/T 1 2 3 4) (do (array/fill a i -7 n) a)))',
    [[0, 4], [1, 2], [4, 0]], {read, results: ['-7,-7,-7,-7', '1,-7,-7,4', '1,2,3,4'],
      traps: [[-1, 1], [1, 4], [5, 0]]})
  compareEmission('(export/fn f [(i i32/T) (j i32/T) (n i32/T)] (array/T i32/T) ' +
    '(let a (array/literal i32/T 1 2 3 4) (do (array/copy a i a j n) a)))',
    [[0, 1, 3], [1, 0, 3], [4, 4, 0]], {read, results: ['2,3,4,4', '1,1,2,3', '1,2,3,4'],
      traps: [[0, 1, 4], [1, 0, 4], [0, 0, -1]]})

  // Validate only the selected range, before packing each unit into i16.
  const units = pack(-1, 65, 0xd83d, 0xde42, 0xffff, 0x10000)
  compareEmission('(export/fn f [(a (array/T i32/T)) (lo i32/T) (hi i32/T)] text/T ' +
    '(text/from-code-units a lo hi))',
    [[units, 1, 5], [units, 2, 4], [units, 3, 3], [empty, 0, 0]], {
      read: readText, results: ['A🙂\uffff', '🙂', '', ''],
      traps: [[units, 0, 1], [units, 5, 6], [units, 2, 3], [units, 3, 4],
        [units, -1, 0], [units, 4, 2], [units, 6, 7], [pack(0xd800, 65), 0, 2]],
    })
  compareEmission('(export/fn f [(a (array/T i32/T))] text/T ' +
    '(if (= (array/length a) 0) "empty" (text/from-code-units a 0 (array/length a))))',
    [[empty], [pack(65, 66)]], {read: readText, results: ['empty', 'AB']})
}

// The adapter has no state and allocates a fresh array for every input.
let cachedTextAdapter
function textAdapter() {
  if (cachedTextAdapter) return cachedTextAdapter
  const text = wasmExports(`(module
    (type $t (array (mut i16)))
    (func (export "make") (param i32) (result (ref $t)) (array.new_default $t (local.get 0)))
    (func (export "put") (param (ref $t) i32 i32) (array.set $t (local.get 0) (local.get 1) (local.get 2)))
    (func (export "get") (param (ref $t) i32) (result i32) (array.get_u $t (local.get 0) (local.get 1)))
    (func (export "len") (param (ref $t)) (result i32) (array.len (local.get 0))))`)
  function pack(s) {
    const value = text.make(s.length)
    for (let i = 0; i < s.length; i++) text.put(value, i, s.charCodeAt(i))
    return value
  }
  function read(value) {
    return Array.from({length: text.len(value)}, (_, i) => String.fromCharCode(text.get(value, i))).join('')
  }
  cachedTextAdapter = {pack, read}
  return cachedTextAdapter
}

function checkTextOperations(min, max, pack, read) {
  for (const [call, column, expected, actual] of [
    ['join (array/literal i32/T 1) "/"', 57, '(array/T text/T)', '(array/T i32/T)'],
    ['of-i32 true', 59, 'i32/T', 'bool/T'],
    ['of-i64 1', 59, 'i64/T', 'i32/T'],
    ['parse-i32 42', 62, 'text/T', 'i32/T'],
    ['parse-i64 1', 62, 'text/T', 'i32/T'],
  ]) {
    writeFileSync(entry, `(import std/text) (export/fn f [] unit/T (do (text/${call}) ()))`)
    const error = query('', 1, {root: dir, file: 'main.dx', standard: true, kind: 'emit'})
    assert.equal(error, `main.dx:1:${column}: argument 1 of 'text/${call.split(' ')[0]}' expects ${expected}, got ${actual}`)
  }
  checkFormatting(min, max, pack, read)
  compareEmission(`(import std/f32) (export/fn f [(s text/T)] i32/T
    (match (f32/of-text s) ((Some n) (i32/reinterpret-f32 n)) ((None) -1)))`,
    ['-0', '1.5', '5e-10', '1e38', '3.4028234663852886e38', '1e39', '1e-45', 'bad'].map(s => [pack(s)]),
    {standard: true, results: [-2147483648, 1069547520, 805924959, 2123789977, 2139095039, -1, 1, -1]})
  const a = pack('A🙂B')
  const b = pack('A🙂B')
  const c = pack('A🙂C')
  const empty = pack('')
  // Reordered labels need typed spills.
  // The two id specializations and length have the same arity but distinct parameter or result layouts.
  compareEmission([
    '(fn (id A) [(v A)] A v)',
    '(fn size [(s text/T)] i32/T (text/code-unit-length s))',
    '(fn pick [(x text/T) (index i32/T)] i32/T (text/code-unit-at x index))',
    '(export/fn f [(s text/T) (i i32/T)] i32/T',
    '  (let/* [',
    '    (t (id s))',
    '    (n (size t))',
    '    (u (if (< i n) t s))]',
    '    (pick :index (id i) :x u)))',
  ].join('\n'), [[a, 0], [a, 1], [a, 2], [a, 3]], {results: [65, 0xd83d, 0xde42, 66], traps: [[a, -1], [a, 4], [empty, 0]]})
  compareEmission('(export/fn f [(x text/T) (y text/T) (b bool/T)] text/T (if b x y))',
    [[a, b, -1], [a, b, 0]], {results: [a, b]})
  // Bottom can inhabit text even in a reordered spill or an unreachable local.
  for (const input of [
    '(fn g [(s text/T) (n i32/T)] text/T s) (export/fn f [] text/T (g :n 1 :s (trap)))',
    '(export/fn f [] text/T (let x (trap) x))',
    '(export/fn f [] text/T (if true (trap) (trap)))',
    '(export/fn f [] text/T (match true (true (trap)) (false (trap))))',
  ]) compareEmission(input, [], {results: [], traps: [[]]})
  compareEmission('(export/fn f [(x unit/T)] unit/T x)', [[-1], [0], [2]], {results: [0, 0, 0]})
  compareEmission('(fn g [(s text/T :default "abc")] text/T s) ' +
    '(export/fn f [(i i32/T)] text/T (match i (0 (g)) (_ "xyz")))', [[0], [1]], {read, results: ['abc', 'xyz']})
  const pairs = [[a, a], [a, b], [a, c], [a, empty], [empty, pack('')]]
  for (const op of ['text/=', 'ref/same']) {
    compareEmission(`(export/fn f [(x text/T) (y text/T)] bool/T (${op} x y))`, pairs,
      {results: op === 'text/=' ? [1, 1, 0, 0, 1] : [1, 0, 0, 0, 0]})
  }
  compareEmission('(export/fn f [(s text/T)] i32/T (match s ("A🙂B" 1) ("" 2) (_ 3)))',
    [[a], [b], [c], [empty]], {results: [1, 1, 3, 2]})
  compareEmission('(export/fn f [(s text/T) (lo i32/T) (hi i32/T)] text/T (text/slice s lo hi))',
    [[a, 0, 4], [a, 1, 3], [a, 2, 2], [empty, 0, 0]], {
      read, results: ['A🙂B', '🙂', '', ''],
      traps: [[a, -1, 1], [a, 3, 1], [a, 0, 5], [a, 1, 2], [a, 2, 3], [pack('\udc00'), 0, 1]],
    })
  const literal = '🙂a'.repeat(4000)
  const bytes = compareEmission(`(export/fn f [] text/T "${literal}")`, [[]], {read, results: [literal]})
  const f = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.f
  assert.equal(f(), f())
  compareEmission('(export/fn f [] bool/T (ref/same "🙂" "🙂"))', [[]], {results: [1]})
}

function checkScalarOperators() {
  const comparisons = {equal: '=', 'not-equal': '!=', less: '<', greater: '>', 'less-equal': '<=', 'greater-equal': '>='}
  const arithmetic = {add: '+', sub: '-', mul: '*'}
  const integer = {rem: '%', and: '&', or: '|', xor: '^', 'shift-left': '<<', 'shift-right': '>>', 'shift-right-unsigned': '>>>'}
  const functions = []
  const symbols = []
  const cases = new Map()
  for (const type of ['i32', 'i64', 'f32', 'f64']) {
    const integral = type.startsWith('i')
    const pairs = integral ? [[-7, 3], [17, -2], [-1, 33], [0, 1]] :
      [[-0, 0], [-7.25, 3], [NaN, 1], [Infinity, -Infinity]]
    const ops = {...comparisons, div: '/', ...type === 'i32' ? {} : arithmetic, ...integral ? integer : {}}
    for (const [op, symbol] of Object.entries(ops)) {
      const key = type + '-' + op
      const output = op in comparisons ? 'bool' : type
      const fn = name => `(export/fn ${key} [(x ${type}/T) (y ${type}/T)] ${output}/T (${type}/${name} x y))`
      functions.push(fn(op))
      symbols.push(fn(symbol))
      cases.set(key, {type, op: symbol, inputs: type === 'i64' ? pairs.map(pair => pair.map(BigInt)) : pairs})
    }
  }
  const options = {kind: 'emit', name: [...cases.keys()]}
  const input = functions.join('\n')
  const bytes = query(input, 0, options)
  assert.deepEqual(bytes, query(symbols.join('\n'), 0, options))
  const actual = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  for (const [name, {type, op, inputs}] of cases) {
    for (const args of inputs) {
      const value = actual[name](...args)
      assert.equal(value, scalarResult(type, op, ...args), name + ' ' + args)
    }
  }
  compareEmission(`(namespace math :as i64 (export/fn mul [] i32/T 20) (export/fn * [] i32/T 22))
(export/fn f [] i32/T (+ (i64/mul) (i64/*)))`, [[]], {results: [42]})
}

function checkVectors() {
  checkNativeArithmetic()
  // Vectors stay inside Wasm so the host only needs scalar parameters and results.
  const literal = '(v128/literal [255 1 128 3 4 0 6 7 8 11 10 9 12 13 14 254])'
  compareEmission(`(global (mut lanes) v128/T ${literal})
(fn id [(x v128/T :default ${literal})] v128/T x)
(export/fn f [(n i32/T)] i32/T
  (let/* [
    (v (if (i32/is-zero n) (id) (id :x (i8x16/replace-lane (global/get lanes) 15 n))))
    (a (array/new-default v128/T 1))]
    (do
      (array/set a 0 v)
      (global/set lanes (array/get a 0))
      (i32x4/extract-lane (global/get lanes) 3))))`, [[0], [5], [-1]],
    {results: [0xfe0e0d0c | 0, 0x050e0d0c, 0xff0e0d0c | 0]})
  checkVectorEmission((source, name) => {
    const bytes = query(source, 0, {kind: 'emit', name})
    const actual = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    return {actual}
  }, wasmExports)
}

function checkNativeArithmetic() {
  compareEmission(`(import std/i32 :as word)
(import std/i64 :as long)
(import std/v128 :as vec)
(import std/i31 :as small)
(import std/bool :as flag)
(import std/unit :as u)
(export/global base long/T (long/literal "2"))
(fn noop [] u/T ())
(export/fn f [(x word/T) (active flag/T)] long/T
  (let/* [
    (a (small/from-i32 x))
    (v (vec/& (i32x4/splat (word/from-i31 a)) (i32x4/splat 255)))]
    (do
      (noop)
      (if (flag/! active) (global/get base)
        (long/* (global/get base) (long/from-i32 (i32x4/extract-lane v 2)))))))`,
    [[0, 0], [-1, 1], [513, 1]], {standard: true, results: [2n, 510n, 2n]})
  writeFileSync(entry, readFileSync(new URL('./wasm/wide/native.dx', import.meta.url)))
  const bytes = query('', 0, {root: dir, file: 'main.dx', standard: true, kind: 'emit', name: 'run'})
  validateWasm(bytes, 'wide-arithmetic')
  const file = join(work, 'wide-arithmetic.wasm')
  writeFileSync(file, bytes)
  const result = execFileSync('wasmtime', ['run', '-W', 'wide-arithmetic=y', '--invoke', 'run', file],
    {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']})
  assert.equal(result.trim(), '1')
}

function checkNumericConversions() {
  checkVectors()
  checkScalarEmission()
}

function checkScalarEmission() {
  compareEmission(`(fn (choose A) [(x A) (y A) (b bool/T)] A
    (match b (true x) (false y)))
    (export/fn f [(x f64/T) (b bool/T)] f64/T
      (let n (if b x (f64/from-i32 2)) (choose :b b :y x :x n)))`,
    [[NaN, 1], [-0, 1], [0.25, 0], [Infinity, 1]], {results: [NaN, -0, 0.25, Infinity]})
  const min = -2147483648, max = 2147483647
  const pairs = [[min, max], [0, -1], [0, 0], [-1, -1], [-1, 1]]
  for (const op of ['less', 'greater', 'less-equal', 'greater-equal']) {
    compareEmission(`(export/fn f [(x i32/T) (y i32/T)] bool/T (i32/${op}-unsigned x y))`,
      pairs, {results: pairs.map(([x, y]) => scalarResult('i32', op + '-unsigned', x, y))})
  }
  checkWideIntegers()
  checkScalarOperators()
  // The zero comparison must still evaluate its other operand exactly once.
  const hits = compareEmission(`(global (mut ticks) i32/T 0)
(export/fn f [(n i32/T)] i32/T
  (if (= (do (global/set ticks (+ (global/get ticks) 1)) (i32// 3 n)) 0)
    (global/get ticks) 0))`, [[4], [1], [-4]], {results: [1, 0, 3], traps: [[0]]})
  const emitted = printWat(hits)
  assert.match(emitted, /i32\.div_s\s+i32\.eqz\b/)
  // Keep NaN payloads in Wasm until both words have been inspected.
  const words = [[0, 1], [-2147483648, 0], [0x7ff00000, 1], [0x7ff80000, -1], [-524288, 42]]
  const bits = words.map(([hi, lo]) => (BigInt(hi) << 32n) | BigInt(lo >>> 0))
  compareEmission(`(export/fn f [(high i32/T) (low i32/T)] i64/T
  (i64/reinterpret-f64 (f64/from-bits high low)))`, words, {results: bits})
  compareEmission(`(export/fn f [(bits i64/T)] i64/T
  (let x (f64/reinterpret-i64 bits) (i64/from-bits (f64/high-bits x) (f64/low-bits x))))`,
    bits.map(x => [x]), {results: bits})
  compareEmission(`(import std/f64 :as double)
(export/global zero double/T (double/from-bits -2147483648 0))
(export/fn f [(x double/T)] i32/T (double/high-bits (double/add x (global/get zero))))`,
    [[-0], [0], [1.5], [-Infinity]], {standard: true, results: [-2147483648, 0, 0x3ff80000, -1048576]})
  compareEmission('(export/fn f [] i32/T (f64/low-bits (f64/from-bits (return 42) (trap))))', [[]], {results: [42]})
  for (const [op, results] of [
    ['count-leading-zeros', [32, 0, 31, 26, 0]],
    ['count-trailing-zeros', [32, 0, 0, 4, 31]],
    ['count-ones', [0, 32, 1, 2, 1]],
  ]) {
    compareEmission(`(export/fn f [(x i32/T)] i32/T (i32/${op} x))`, [[0], [-1], [1], [48], [-2147483648]], {results})
  }
  for (const [type, literal, override, results] of [
    ['i64/T', '(i64/literal "-9223372036854775808")', '(i64/literal "+9223372036854775807")', [-(1n << 63n), (1n << 63n) - 1n]],
    ['f32/T', '(f32/literal "1.000000059604644775390626")', '(f32/literal "-0")', [1 + 2 ** -23, -0]],
    ['f64/T', '(f64/literal -0.0)', '(f64/literal 1.25)', [-0, 1.25]],
  ]) {
    compareEmission(`
(export/type Scalar ${type})
(fn read [(x Scalar :default ${literal})] Scalar x)
(export/fn f [(override bool/T)] Scalar
  (if override (read :x ${override}) (read)))`, [[0], [1]], {results})
  }

  const functions = []
  const cases = new Map()
  function add(name, from, to, inputs, result, traps = []) {
    const key = name.replace('/', '-')
    functions.push(`(export/fn ${key} [(x ${from}/T)] ${to}/T (${name} x))`)
    cases.set(key, {inputs, result, traps})
  }
  conversionCases(add)
  const input = functions.join('\n')
  const bytes = query(input, 0, {kind: 'emit', name: [...cases.keys()]})
  const actual = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  for (const [name, {inputs, result, traps}] of cases) {
    for (const x of inputs) {
      const value = actual[name](x)
      assert.equal(value, result(x), name + ' ' + x)
    }
    for (const x of traps) {
      assert.throws(() => actual[name](x), WebAssembly.RuntimeError, name + ' ' + x)
    }
  }
}

function checkWideIntegers() {
  const min = -(1n << 63n)
  const max = (1n << 63n) - 1n
  const numbers = [min, min + 1n, -8193n, -65n, -64n, -1n, 0n, 1n, 63n, 64n, 8192n, max]
  const unary = numbers.map(n => [n])
  compareEmission('(export/fn f [(high i32/T) (low i32/T)] i64/T (i64/from-bits high low))',
    [[0, -1], [-1, 0], [-2147483648, 42], [2147483647, -1]],
    {results: [4294967295n, -4294967296n, min + 42n, max]})
  for (const n of numbers) {
    compareEmission(`(export/fn f [] i64/T (i64/literal "${n === max ? '+' : ''}${n}"))`, [[]], {results: [n]})
  }
  for (const op of ['is-zero', 'low-bits', 'count-leading-zeros', 'count-trailing-zeros', 'count-ones',
    'sign-extend-8', 'sign-extend-16', 'sign-extend-32']) {
    const type = op === 'low-bits' ? 'i32/T' : op === 'is-zero' ? 'bool/T' : 'i64/T'
    compareEmission(`(export/fn f [(x i64/T)] ${type} (i64/${op} x))`, unary, {results: numbers.map(n => unary64(op, n))})
  }
  for (const op of ['from-i32', 'from-i32-unsigned']) {
    compareEmission(`(export/fn f [(x i32/T)] i64/T (i64/${op} x))`, [[-2147483648], [-1], [0], [2147483647]],
      {results: op === 'from-i32' ? [-2147483648n, -1n, 0n, 2147483647n] : [2147483648n, 4294967295n, 0n, 2147483647n]})
  }
  const pairs = [[min, max], [max, 1n], [-7n, 3n], [0n, -1n], [min, min], [1n, 64n], [-1n, 65n]]
  const predicates = ['=', '!=', '<', '>', '<=', '>=', 'less-unsigned', 'greater-unsigned',
    'less-equal-unsigned', 'greater-equal-unsigned']
  for (const op of [...predicates, '+', '-', '*', '&', '|', '^', '<<', '>>', '>>>', 'rotate-left',
    'rotate-right', '/', '%', 'div-unsigned', 'rem-unsigned']) {
    const type = predicates.includes(op) ? 'bool/T' : 'i64/T'
    const traps = ['/', '%', 'div-unsigned', 'rem-unsigned'].includes(op) ? [[1n, 0n]] : []
    if (op === '/') traps.push([min, -1n])
    compareEmission(`(export/fn f [(x i64/T) (y i64/T)] ${type} (i64/${op} x y))`, pairs,
      {traps, results: pairs.map(([x, y]) => scalarResult('i64', op, x, y))})
  }

  compareEmission('(export/fn f [(x i32/T)] i32/T (i32/reinterpret-f32 (f32/from-bits x)))',
    [[0], [-2147483648], [0x7fc00001], [0x7f800001]], {results: [0, -2147483648, 0x7fc00001, 0x7f800001]})
  compareEmission(`(export/fn f [(n i32/T)] i64/T
    (let xs (array/new-default i64/T n) (array/get xs 0)))`, [[1], [256]], {traps: [[0]], results: [0n, 0n]})
  compareEmission(`(export/fn f [(x i32/T)] i32/T
    (if (= x 0) 42 (+ 1 (return (f (- x 1))))))`, [[0], [1], [100000]], {results: [42, 42, 42]})

  // Keep NaN payloads inside Wasm across both conversions.
  const payloads = [...numbers, 0x7ff8000000000042n, 0x7ff0000000000001n, -0x7fffffffffffen]
  compareEmission(`(export/struct Box [(bits i64/T)])
    (fn (id A) [(x A)] A x)
    (export/fn f [(bits i64/T)] i64/T
      (let/* [
        (xs (array/literal i64/T (id bits)))
        (box (new Box (array/get xs 0)))]
        (i64/reinterpret-f64 (f64/reinterpret-i64 (get box bits)))))`,
    payloads.map(x => [x]), {results: payloads})
  compareEmission(`(export/fn f [(negative bool/T)] f64/T
    (f64/reinterpret-i64 (if negative
      (i64/literal "-4503599627370496") (i64/literal "9218868437227405312"))))`, [[0], [1]], {results: [Infinity, -Infinity]})
  compareEmission('(import std/f64) (export/fn f [(x f64/T)] bool/T (f64/is-finite x))',
    [[0], [-0], [Number.MAX_VALUE], [Infinity], [-Infinity], [NaN]], {standard: true, results: [1, 1, 1, 0, 0, 0]})
}

function checkConstructors() {
  const contextual = `
(export/enum (Choice A) (Empty) (One A))
(export/struct (Entry A) [(item A) (prior (Choice A))])
(export/fn (identity A) [(x A)] A (as A x))
(export/fn (factory A) [] (-> A A) (lambda [(x A)] A x))
(export/fn (wrap A) [(x A) (keep bool/T)] (Entry (Choice A))
  (new Entry (if keep (variant Choice One x) (variant Choice Empty)) (variant Choice Empty)))
(export/fn f [(n i32/T)] i32/T
  (let/* [
    ((callback (-> i32/T i32/T)) (factory))
    (entry (identity (wrap (callback n) (> n 0))))]
    (match (get entry item) ((One x) x) ((Empty) 0))))`
  const explicit = contextual
    .replace('(as A x)', 'x')
    .replace('new Entry', 'new (Entry (Choice A))')
    .replace('variant Choice One', 'variant (Choice A) One')
    .replace('variant Choice Empty', 'variant (Choice A) Empty')
    .replace('variant Choice Empty', 'variant (Choice (Choice A)) Empty')
    .replace('((callback (-> i32/T i32/T)) (factory))', '(callback ((factory i32/T)))')
  const specialized = compareEmission(contextual, [[42], [-1]], {results: [42, 0]})
  assert.deepEqual(query(explicit, 0, {kind: 'emit'}), specialized)

  const source = '(export/enum (Choice A) (Empty) (One A) (Two A A)) '
  for (const [owner, arm] of [['_', 'Empty'], ['Choice', 'One'], ['(Choice _)', 'Two']]) {
    const args = {Empty: '', One: ' n', Two: ' n 42'}[arm]
    const emit = expr => query(source + '(export/fn f [(n i32/T)] (Choice i32/T) ' + expr + ')', 0, {kind: 'emit'})
    assert.deepEqual(emit(`(apply (variant/fn ${owner} ${arm})${args})`), emit(`(variant ${owner} ${arm}${args})`))
  }
  for (const expr of ['(apply (variant/fn Choice One))', '(apply (variant/fn _ Empty) 42)',
    '(apply (variant/fn Choice One) :item 42)']) {
    const input = source + '(export/fn f [] (Choice i32/T) ' + expr + ')'
    assert.match(query(input, 1, {kind: 'emit'}), /'apply' expects/)
  }
  compareEmission(`
(export/struct (Cell A) [(mut value A)])
(export/fn (read A B) [(getter (-> A B)) (item A)] B (getter item))
(export/fn f [(n i32/T)] i32/T
  (let/* [
    (get-value (lambda [(box (Cell _))] (get box value)))
    (put (lambda [x (box (Cell _))] (set box value x)))
    (number (new Cell 0))
    (flag (new Cell false))]
    (do (put n number)
      (apply put true flag)
      (if (read get-value flag) (get-value number) 0))))`, [[42], [-1]], {results: [42, -1]})
  compareEmission(source + `
(fn (wrap A B) [(x A) (g (-> A B))] B (g x))
(export/fn f [(x i32/T)] i32/T
  (let/* [
    (empty (variant/fn (Choice i32/T) Empty))
    (two (variant/fn (Choice i32/T) Two))
    (value (if (= x 0) (empty)
      (if (< x 0) (wrap x (variant/fn Choice One)) (apply two 50 x))))]
    (match value
      ((Empty) 42)
      ((One n) n)
      ((Two a b) (- a b)))))`, [[0], [-9], [8]], {results: [42, -9, 42]})
  compareEmission(source + `
(fn make [] (-> bool/T (Choice bool/T)) (variant/fn _ One))
(export/fn f [(b bool/T)] bool/T (match (apply (make) b) ((One value) value) (_ false)))`, [[0], [1]], {results: [0, 1]})
  compareEmission(`
(import std/pair)
(import std/option)
(export/fn f [(n i32/T)] i32/T
  (match (variant option/T Some (pair/make n 42))
    ((Some [0 x]) x)
    ((Some [x _]) x)
    ((None) 0)))`, [[0], [23]], {standard: true, results: [42, 23]})
  for (const [name, error] of [['Missing', /unknown case/], ['Two', /->/]]) {
    const bad = source + `(export/fn f [] (-> i32/T (Choice i32/T)) (variant/fn Choice ${name}))`
    assert.match(query(bad, 1, {kind: 'emit'}), error)
  }
}

function checkParameterPatterns() {
  const standard = results => ({standard: true, results})
  compareEmission(`
(import std/pair)
(fn (first A B) [([value _] (pair/T A B))] A value)
(export/fn f [(x i32/T)] i32/T (first (pair/make x true)))`, [[41], [-1]], standard([41, -1]))
  compareEmission(`
(import std/pair :as p)
(export/struct Row [(key i32/T) (value (p/T i32/T (p/T bool/T i32/T)))])
(fn unpack [({:key value [x [_ y]]} Row) (offset i32/T)] i32/T
  (+ (+ key x) (- y offset)))
(export/fn f [(n i32/T)] i32/T (unpack (new Row n (p/make 3 (p/make false 7))) :offset 2))`,
    [[-1], [34]], standard([7, 42]))
  compareEmission(`
(import std/pair)
(fn (invoke A B) [(g (-> A B)) (x A)] B (g x))
(export/fn f [(n i32/T)] i32/T
  (invoke (lambda [[a b]] (+ a b)) (pair/make n 2)))`, [[-3], [40]], standard([-1, 42]))
  compareEmission(`
(export/struct Box [(mut value i32/T)])
(fn capture [({:value} Box)] (-> i32/T) (lambda [] value))
(export/fn f [(x i32/T)] i32/T
  (let/* [
    (box (new Box x))
    (saved (capture box))
    (read (lambda [({:value} Box)] value))]
    (do (set box value 5) (- (saved) (read box)))))`, [[0], [47]], {results: [-5, 42]})
  for (const [input, error] of [
    ['(export/struct R [(x i32/T)]) (export/fn f [({:x} R) (x i32/T)] i32/T x)', /duplicate binding 'x'/],
    ['(export/struct R [(x i32/T)]) (export/fn f [(x i32/T) ({:x} R)] i32/T x)', /duplicate binding 'x'/],
    ['(export/struct R [(x i32/T)]) (export/fn f [({:x} R) ({:x} R)] i32/T x)', /duplicate binding 'x'/],
    ['(namespace n (export/struct/opaque R [(x i32/T)])) (export/fn f [({:x} n/R)] i32/T x)', /opaque record/],
    ['(export/fn f [([x y] i32/T)] i32/T x)', /pattern expects pair/],
  ]) {
    assert.match(query(input, 1, {kind: 'emit'}), error)
  }
  compareEmission(`
(import std/array)
(import std/result)
(fn check [(x i32/T)] (result/T i32/T bool/T)
  (do (try/result (array/try-for-each (array/literal i32/T x)
    (lambda [n] (if (< n 0) (raise true) (variant result/T Ok ())))))
    (variant _ Ok x)))
(export/fn f [(x i32/T)] i32/T (match (check x) ((Ok n) n) ((Err _) 0)))`, [[-1], [42]], standard([0, 42]))
}

function checkBindings() {
  const source = `
(import std/pair :as p)
(export/struct Counter [(mut count i32/T)])
(export/struct Row [(key i32/T) (value (p/T i32/T i32/T))])
(export/fn tick [(c Counter)] Row
  (do (set c count (+ 1 (get c count))) (new Row 4 (p/make 5 6))))
(export/fn f [] i32/T
  (let/* [
    (c (new Counter 0))
    ({:key value [x _]} (tick c))
    ([y [z w]] (p/make x (p/make key (get c count))))]
    (let {:count} c (+ (+ y z) (+ w count)))))`
  compareEmission(source, [[]], {standard: true, results: [11]})
  // Index 128 needs a second LEB byte and must keep its full immediate.
  const params = Array.from({length: 127}, (_, i) => `(n${i} i32/T)`).join(' ')
  const code = compareEmission(`(export/fn f [${params}] i32/T
    (let x (+ n0 1) (let y (+ x 1) (+ y x))))`, [Array(127).fill(20)], {results: [43]})
  const listing = printWat(code)
  assert.match(listing, /local\.tee 127\b/)
  assert.match(listing, /local\.tee 128\b/)
  // Slots 128 and 256 share the first encoded byte but refer to different values.
  const many = Array.from({length: 256}, (_, i) => `(n${i} i32/T)`).join(' ')
  compareEmission(`(export/fn f [${many}] i32/T
    (let x (+ n0 1) (- n128 x)))`, [Array(256).fill(20)], {results: [-1]})
  for (const [pattern, diagnostic] of [
    ['{:key value [key _]}', /duplicate binding/],
    ['{:key value [x]}', /pair pattern expects two entries/],
    ['[x y]', /pattern expects pair\/T/],
    ['{key 42}', /expected a binding name/],
  ]) {
    writeFileSync(entry, source.replace('{:key value [x _]}', pattern))
    assert.match(query('', 1, {kind: 'emit', file: 'main.dx', root: dir, standard: true}), diagnostic)
  }
}

function checkExceptionHandlers() {
  // Identical slots in one recursion group still name different signatures.
  const declarations = `(export/fn/type First (FnRef i32/T []))
(export/fn/type Second (FnRef i32/T []))
(wasm/rec [First Second])`
  const group = '(rec (type $a (func (param i32))) (type $b (func (param i32))))'
  const local = query(`${declarations}
(export/tag first :wasm/type First)
(export/tag second :wasm/type Second)
(export "first" (tag first))
(export "second" (tag second))`, 0, {kind: 'module', name: []})
  const receiver = query(`${declarations}
(export/import/tag received "p" "event" :wasm/type Second)
(export/fn send [] unit/T (throw received 42))`, 0, {kind: 'emit', name: ['send']})
  const foreign = wasmBytes(`(module ${group}
    (import "p" "event" (tag $event (type $b)))
    (func (export "send") i32.const 42 throw $event))`)
  for (const provider of [
    new WebAssembly.Instance(new WebAssembly.Module(local)).exports,
    wasmExports(`(module ${group} (tag (export "first") (type $a)) (tag (export "second") (type $b)))`),
  ]) {
    for (const bytes of [receiver, foreign]) {
      const module = new WebAssembly.Module(bytes)
      assert.throws(() => new WebAssembly.Instance(module, {p: {event: provider.first}}), WebAssembly.LinkError)
      const linked = new WebAssembly.Instance(module, {p: {event: provider.second}})
      assert.throws(() => linked.exports.send(), e => e instanceof WebAssembly.Exception &&
        e.is(provider.second) && !e.is(provider.first) && e.getArg(provider.second, 0) === 42)
    }
  }

  const tagged = query(`(export/tag local [])
(export/import/tag received "provider" "event" [i32/T])
(export "own" (tag local))
(export/fn send [] bool/T (throw received 5))
(export/fn propagate [(e (Nullable exception))] i32/T (rethrow e))`, 0, {kind: 'module', name: []})
  const wat = printWat(tagged)
  assert.match(wat, /\(export "own" \(tag 1\)\)/)
  assert.match(wat, /\bthrow 0\b/)
  assert.match(wat, /\(param exnref\)\s+\(result i32\)\s+local\.get 0\s+throw_ref/)
  const event = new WebAssembly.Tag({parameters: ['i32']})
  const api = new WebAssembly.Instance(new WebAssembly.Module(tagged), {provider: {event}}).exports
  assert.throws(() => api.send(), e =>
    e instanceof WebAssembly.Exception && e.is(event) && !e.is(api.own) && e.getArg(event, 0) === 5)

  const source = `
(export/import/fn read "host" "read" [] i32/T)
(export/import/fn close "host" "close" [] unit/T)
(export/fn recover [] i32/T (try (read) (catch/all 42)))
(export/fn early [] i32/T (try (return (read)) (catch/all 43)))
(export/fn forward [] i32/T
  (try (read) (catch/all [caught] (do (close) (rethrow caught)))))
(export/fn nested [] i32/T (try (forward) (catch/all 44)))
(export/fn fail [] i32/T (try (trap) (catch/all 45)))`
  const name = ['recover', 'early', 'forward', 'nested', 'fail']
  const bytes = query(source, 0, {kind: 'emit', name})
  const error = new WebAssembly.Exception(new WebAssembly.Tag({parameters: ['i32']}), [7])
  const binaries = [bytes]
  for (const binary of binaries) {
    let fail = false
    let closed = 0
    const host = {read() { if (fail) throw error; return 17 }, close() { closed++ }}
    const api = new WebAssembly.Instance(new WebAssembly.Module(binary), {host}).exports
    assert.equal(api.forward(), 17)
    assert.equal(api.early(), 17)
    assert.equal(closed, 0)
    fail = true
    assert.equal(api.recover(), 42)
    assert.equal(api.early(), 43)
    assert.throws(() => api.forward(), caught => caught === error)
    assert.equal(api.nested(), 44)
    assert.equal(closed, 2)
    assert.throws(() => api.fail(), WebAssembly.RuntimeError)
  }
  assert.match(query('(export/fn f [] i32/T (try 1 (catch/all true)))', 1, {kind: 'emit'}), /catch.all handler/)
  assert.match(query('(export/fn f [] i32/T (rethrow 1))', 1, {kind: 'emit'}), /exception/)
}

function checkHostImports() {
  const source = `
(export/import/fn add "host" "加" [i32/T] i32/T)
(export/import/fn alias "host" "加" [i32/T] i32/T)
(export/import/fn flag "host" "flag" [i32/T] bool/T)
(export/import/fn log "host" "log" [i32/T] unit/T)
(export/import/fn unused "other" "dead" [] i64/T)
(export/fn apply-one [(f (-> i32/T i32/T)) (x i32/T)] i32/T (apply f x))
(export/fn run [(n i32/T)] i32/T
  (do (log n) (apply-one add (alias n))))
(export/fn truth [(n i32/T)] bool/T (flag n))
(export/fn literal [] i32/T (text/code-unit-length "🙂"))`
  const name = ['run', 'truth', 'literal', 'log']
  const bytes = query(source, 0, {kind: 'emit', name})
  const module = new WebAssembly.Module(bytes)
  assert.deepEqual(WebAssembly.Module.imports(module).map(i => [i.module, i.name]),
    [['host', '加'], ['host', '加'], ['host', 'flag'], ['host', 'log']])
  const events = []
  const functions = [x => x + 2, x => x * 2]
  const imports = {host: {get 加() { return functions.shift() }, log: x => events.push(x), flag: x => -x}}
  const api = new WebAssembly.Instance(module, imports).exports
  assert.equal(functions.length, 0)
  assert.equal(api.run(20), 42)
  assert.equal(api.truth(3), 1)
  assert.equal(api.truth(0), 0)
  assert.equal(api.literal(), 2)
  assert.equal(api.log(7), undefined)
  assert.deepEqual(events, [20, 7])

  // Force local function references to grow from one to two unsigned LEB128 bytes.
  const many = Array.from({length: 129}, (_, i) => `(export/import/fn h${i} "env" "h${i}" [] i32/T)`)
  const calls = many.map((_, i) => `(h${i})`).join(' ')
  const large = query(many.join('\n') + `(export/fn f [] i32/T (do ${calls}))`, 0, {kind: 'emit'})
  const env = Object.fromEntries(many.map((_, i) => ['h' + i, () => i]))
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(large), {env}).exports.f(), 128)
}

function checkVectorMemory() {
  compareEmission(`(export/passive-data seed [0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15])
(export/fn f [] i32/T
  (let a (array/from-data v128/T seed 0 1)
    (i32x4/extract-lane (array/get a 0) 3)))`, [[]], {results: [0x0f0e0d0c]})
  const operations = [
    ['load-v128', 'load'], ['load8x8-signed', 'load8x8_s'], ['load8x8-unsigned', 'load8x8_u'],
    ['load16x4-signed', 'load16x4_s'], ['load16x4-unsigned', 'load16x4_u'],
    ['load32x2-signed', 'load32x2_s'], ['load32x2-unsigned', 'load32x2_u'],
    ['load8-splat', 'load8_splat'], ['load16-splat', 'load16_splat'], ['load32-splat', 'load32_splat'],
    ['load64-splat', 'load64_splat'], ['load32-zero', 'load32_zero'], ['load64-zero', 'load64_zero'],
  ]
  const instructions = []
  const functions = new Map()
  for (const [op, instruction] of operations) {
    for (const lane of [0, 1]) {
      instructions.push(`(func (export "${op}-${lane}") (param i32) (result i64)
        (call $init (local.get 0))
        (i64x2.extract_lane ${lane} (v128.${instruction} offset=131 align=1 (i32.const 0))))`)
      functions.set(`${op}-${lane}`, `(i64x2/extract-lane (memory/${op} b :align 1 :offset 130 1) ${lane})`)
    }
  }
  for (const width of [8, 16, 32, 64]) {
    const last = 128 / width - 1
    instructions.push(`(func (export "lane-${width}") (param i32) (result i64)
      (call $init (local.get 0))
      (v128.store${width}_lane align=1 ${last} (i32.const 0)
        (v128.load${width}_lane offset=131 ${last} (i32.const 0) (v128.const i32x4 0 0 0 0)))
      (i64.load (i32.const 0)))`)
    functions.set('lane-' + width, `(let v (memory/load${width}-lane b :offset 130 1 (i32x4/splat 0) ${last})
      (do
        (memory/store${width}-lane a :align 1 0 v ${last})
        (i64x2/extract-lane (memory/load-v128 a :align 16 0) 0)))`)
  }
  const source = `(export/memory a 1)
(export/memory b 1)
${[...functions].map(([name, body]) => `(export/fn ${name} [(x i32/T)] i64/T
  (do
    (memory/store-v128 a 0 (i32x4/splat 42))
    (memory/store-v128 b :offset 130 :align 1 1 (i32x4/replace-lane (i32x4/splat x) 3 45))
    ${body}))`).join('\n')}`
  // Use disjoint ranges in a single memory and fold the address into the offset.
  const expected = wasmExports(`(module (memory 1)
    (func $init (param i32)
      (v128.store (i32.const 0) (v128.const i32x4 42 42 42 42))
      (v128.store (i32.const 131) (i32x4.replace_lane 3 (i32x4.splat (local.get 0)) (i32.const 45))))
    ${instructions.join('\n')})`)
  const bytes = query(source, 0, {kind: 'emit', name: [...functions.keys()]})
  const printed = printWat(bytes)
  assert.match(printed, /v128\.store 1 offset=130 align=1/)
  assert.match(printed, /v128\.load32_lane 1 offset=130 3/)
  assert.match(printed, /v128\.store64_lane align=1 1/)
  const actual = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  for (const name of functions.keys()) {
    for (const value of [-1, 0x12345678, -2147483648]) {
      const result = actual[name](value)
      assert.equal(result, expected[name](value), name)
    }
  }
}

function checkMemory64() {
  compareEmission(`(export/memory heap i64/T 1 2)
(export/global base i64/T (i64/literal "4"))
(data heap (i64/+ (global/get base) (i64/literal "1")) [42])
(export/fn f [(p i64/T)] i64/T
  (do
    (memory/store-i64 heap :align 1 :offset 128 p (memory/size heap))
    (i64/+ (memory/load-u8-as-i64 heap p) (memory/load-i64 heap :offset 128 p))))`, [[5n], [6n]], {results: [43n, 1n]})
  compareEmission(`(export/memory heap i64/T 1 2)
(export/fn f [(n i64/T)] i64/T (memory/grow heap n))`, [[0n], [1n], [1n]], {results: [1n, 1n, -1n]})
  compareEmission(`(export/memory narrow 1)
(export/memory wide i64/T 1)
(export/passive-data seed [40 41])
(export/fn f [(p i64/T)] i32/T
  (do
    (memory/init wide seed p 0 2)
    (memory/copy narrow wide 4 p 2)
    (memory/fill wide p 42 (i64/literal "3"))
    (memory/copy wide narrow p 4 2)
    (memory/copy wide wide (i64/literal "10") p (i64/literal "3"))
    (+ (memory/load-byte wide (i64/literal "10")) (memory/load-byte wide (i64/literal "12")))))`,
    [[0n], [8n], [17n]], {results: [82, 82, 82]})
  compareEmission(`(export/memory heap i64/T 1)
(export/fn f [(p i64/T)] i32/T
  (do
    (memory/store-v128 heap p (i32x4/splat 42))
    (i32x4/extract-lane (memory/load32-lane heap p (i32x4/splat 0) 2) 2)))`, [[0n], [13n]], {results: [42, 42]})
  // Adding one to a maximum static offset must trap instead of wrapping to address zero.
  const bytes = query(`(export/memory heap i64/T 1)
(export/memory small 1)
(export/fn wide [(p i64/T)] i32/T (memory/load-byte heap :offset (i64/literal "-1") p))
(export/fn real [(p i64/T)] f64/T (memory/load-f64 heap :align 8 :offset (i64/literal "-1") p))
(export/fn narrow [(p i32/T)] i32/T (memory/load-i32 small :align 2 :offset 4294967295 p))
(export/fn exact [(p i64/T)] i32/T (memory/load-byte heap :offset 9007199254740991 p))`,
    0, {kind: 'emit', name: ['wide', 'real', 'narrow', 'exact']})
  const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  assert.throws(() => api.wide(1n), WebAssembly.RuntimeError)
  assert.throws(() => api.real(1n), WebAssembly.RuntimeError)
  assert.throws(() => api.narrow(1), WebAssembly.RuntimeError)
  const printed = printWat(bytes)
  for (const op of ['i32.load8_u', 'f64.load']) {
    assert.ok(printed.includes(op + ' offset=18446744073709551615'), printed)
  }
  assert.match(printed, /offset=4294967295 align=2\b/)
  assert.match(printed, /offset=9007199254740991\b/)
}

function checkMemoryLimits() {
  // Keep first use in declaration order so local indices agree across the two emitters.
  const source = `(import std/i32 :as word)
(import std/i64 :as long)
(export/import/memory m "env" "bytes" word/T 0 4294967295 :shared :page-size 1)
(export/import/memory d "env" "large" long/T 0 (long/literal "-1") :page-size 1)
(export/memory e i64/T 0 281474976710656)
(export/memory a i32/T 65536 :page-size 65536)
(export/memory b 2147483647 2147483648 :page-size 1 :shared)
(export/memory c 4294967295 :page-size 1)
(export/fn f [] i32/T
  (do
    (memory/size d)
    (memory/size e)
    (+ (+ (memory/size m) (memory/size a)) (+ (memory/size b) (memory/size c)))))`
  writeFileSync(entry, source)
  const bytes = query('', 0, {root: dir, file: 'main.dx', standard: true, kind: 'emit'})
  const limits = `(module
    (import "env" "bytes" (memory 0 4294967295 shared (pagesize 1)))
    (import "env" "large" (memory i64 0 18446744073709551615 (pagesize 1)))
    (memory i64 0 281474976710656)
    (memory 65536 (pagesize 65536))
    (memory 2147483647 2147483648 shared (pagesize 1))
    (memory 4294967295 (pagesize 1)))`
  function memories(input) {
    validateWasm(input, 'custom-page-sizes')
    return printWat(input)
      .split('\n').filter(line => line.includes('(memory '))
  }
  const expected = memories(wasmBytes(limits))
  assert.equal(expected.length, 6)
  assert.deepEqual(memories(bytes), expected)

  const shared = query(`(export/import/memory m "env" "mem" i32/T 1 3 :shared)
(export/memory heap 1 2 :shared)
(export "heap" (memory heap))
(export/fn f [] i32/T
  (do
    (memory/store-byte heap 0 (memory/load-byte m 0))
    (memory/grow heap 1)))`, 0, {kind: 'emit'})
  const module = new WebAssembly.Module(shared)
  const mem = new WebAssembly.Memory({initial: 1, maximum: 3, shared: true})
  new Uint8Array(mem.buffer)[0] = 42
  const api = new WebAssembly.Instance(module, {env: {mem}}).exports
  assert.equal(api.f(), 1)
  assert.equal(api.f(), -1)
  assert.ok(api.heap.buffer instanceof SharedArrayBuffer)
  assert.equal(new Uint8Array(api.heap.buffer)[0], 42)
  const plain = new WebAssembly.Memory({initial: 1, maximum: 3})
  assert.throws(() => new WebAssembly.Instance(module, {env: {mem: plain}}), WebAssembly.LinkError)
}

function checkMemory() {
  checkMemoryLimits()
  checkMemory64()
  for (const bits of [8, 16, 32]) {
    const cases = [0n, -1n, 1n << BigInt(bits - 1), (1n << BigInt(bits)) + 7n]
    const args = cases.flatMap(value => [[value, true], [value, false]])
    const results = cases.flatMap(value => [BigInt.asIntN(bits, value), BigInt.asUintN(bits, value)])
    const input = compareEmission(`(export/memory m 1)
(export/fn f [(value i64/T) (signed bool/T)] i64/T
  (do
    (memory/store-i64-as-i${bits} m 1 value)
    (if signed (memory/load-i${bits}-as-i64 m 1) (memory/load-u${bits}-as-i64 m 1))))`, args, {results})
    const wat = printWat(input)
    for (const op of [`store${bits}`, `load${bits}_s`, `load${bits}_u`]) {
      assert.ok(wat.includes(`i64.${op}`), wat)
    }
  }
  compareEmission(`(export/memory first 1)
(export/memory shared 1 1 :shared)
(export/fn f [(x i32/T)] i32/T
  (do
    (memory/store-byte first 0 42)
    (memory/atomic-store-i32 shared :offset 128 0 x)
    (atomic/fence)
    (+ (memory/atomic-add-i32 shared :align 4 :offset 128 0 1)
      (memory/atomic-load-i32 shared 128))))`, [[0], [42], [2147483647]], {results: [1, 85, -1]})
  compareEmission(`(export/memory m 1 1 :shared)
(export/fn f [] i32/T (memory/atomic-wait-i64 m 0 (return 42) (trap)))`, [[]], {results: [42]})
  checkVectorMemory()
  const packed = compareEmission(`(export/memory a 1)
(export/memory b 1)
(export/fn f [(v i64/T)] i64/T
  (do
    (memory/store-byte a 0 42)
    (memory/store-i64-as-i16 b :align 1 :offset 130 0 v)
    (memory/load-i16-as-i64 b :offset 130 0)))`, [[0n], [-1n], [65537n]], {results: [0n, -1n, 1n]})
  const printed = printWat(packed)
  assert.match(printed, /i64\.store16 1 offset=130 align=1/)
  assert.match(printed, /i64\.load16_s 1 offset=130\s*$/m)
  compareEmission(`(export/type Word i32/T)
(export/passive-data seed [42 0 0 0])
(export/fn f [] i32/T (array/get (array/from-data Word seed 0 1) 0))`, [[]], {results: [42]})
  const source = `
(export/memory a 1 2)
(export/memory b 1)
(export/memory dead 8)
(export "left" (memory a))
(export "right" (memory b))
(export "unused" (memory dead))
(export/fn f [(n i32/T)] i32/T
  (do
    (memory/store-byte a 1 n)
    (memory/store-i32 b 1 n)
    (+ (memory/load-byte a 1) (memory/load-i32 b 1))))
(export/fn grow [(n i32/T)] i32/T (memory/grow a n))
(export/fn size [] i32/T (memory/size a))`
  const module = new WebAssembly.Module(query(source, 0, {kind: 'emit', name: ['f', 'grow', 'size']}))
  const api = new WebAssembly.Instance(module).exports
  assert.equal(api.unused, undefined)
  assert.equal(api.f(511), 766)
  assert.equal(new DataView(api.left.buffer).getUint32(1, true), 255)
  assert.equal(new DataView(api.right.buffer).getUint32(1, true), 511)
  assert.equal(api.size(), 1)
  assert.equal(api.grow(1), 1)
  assert.equal(api.grow(1), -1)
  assert.equal(api.size(), 2)
  assert.match(query(source.replace('1 2', '2 1'), 1, {kind: 'emit'}), /memory maximum below minimum/)
  assert.match(query(source.replace('"left"', '"f"'), 1, {kind: 'emit'}), /duplicate export f/)
  assert.match(query('(export/fn f [] i32/T (memory/size absent))', 1, {kind: 'emit'}), /unknown memory absent/)
  const active = query('(export/memory a 1) (data a 0 [1]) (export/fn f [] i32/T (memory/load-byte a 0))', 0, {kind: 'emit'})
  const initialized = new WebAssembly.Module(active)
  assert.equal(new WebAssembly.Instance(initialized).exports.f(), 1)
  assert.doesNotMatch(printWat(active), /\(start /)
  assert.match(query('(memory a 1) (data a 0 [256]) (export/fn f [] i32/T 1)', 1,
    {kind: 'emit'}), /expected a byte/)
}

function checkWasi() {
  const input = `(import std/cli)
(export/fn main [] unit/T
  (match (cli/read-bytes)
    ((Ok data) (cli/write-bytes data))
    ((Err _) (cli/exit 1))))`
  writeFileSync(entry, input)
  const bytes = query('', 0, {root: dir, file: 'main.dx', standard: true, kind: 'emit', name: 'main'})
  const module = new WebAssembly.Module(bytes)
  assert.deepEqual(WebAssembly.Module.imports(module).map(i => i.name).sort(), ['fd_read', 'fd_write', 'proc_exit'])
  const file = join(work, 'echo.wasm')
  writeFileSync(file, bytes, {flag: 'wx'})
  const data = Buffer.from('hello\0🙂\n')
  const result = spawnSync('wasmtime', [...features, '--invoke', 'main', file], {input: data})
  assert.equal(result.status, 0, result.stderr.toString())
  // Wasmtime prints the returned dX unit after the program output.
  assert.deepEqual(result.stdout, Buffer.concat([data, Buffer.from('0\n')]))
}

function checkGenericAliases() {
  const id = '(export/fn (id A) [(value A)] A value)'
  const direct = compareEmission(id + `
(export/fn f [(n i32/T)] i32/T
  (let/* [
    (keep id)
    (again keep)
    (unused id)
    (id 0)]
    (if (keep :value true) (apply again n) id)))`, [[42], [-3]], {results: [42, -3]})
  const listing = printWat(direct)
  assert.doesNotMatch(listing, /call_ref|ref\.func/)

  compareEmission(id + `
(export/fn receive [(f (-> i32/T i32/T))] (-> i32/T i32/T) f)
(export/fn f [] bool/T
  (let/* [
    (keep id)
    (again keep)
    (stored (receive keep))]
    (and (ref/same stored stored)
      (! (ref/same stored (receive again))))))`, [[]], {results: [1]})
  compareEmission(`
(import std/array :as a)
(export/fn make [(n i32/T)] (a/T i32/T) (a/literal i32/T n))
(export/fn f [(n i32/T)] i32/T
  (let xs (make n)
    (do (a/set xs 0 (+ n (a/length xs))) (a/get xs 0))))`,
    [[-7], [41]], {standard: true, results: [-6, 42]})

  for (const [body, error] of [
    ['(let pass id (let _ pass 42))', /cannot infer/],
    ['(let pass (do id) (pass 42))', /cannot infer/],
    ['(let (pass (-> i32/T i32/T)) id (pass true))', /expects i32/],
    ['(let pass id (apply (ref/func pass) 42))', /unbound name/],
  ]) {
    const input = id + '\n(export/fn f [] i32/T ' + body + ')'
    assert.match(query(input, 1, {kind: 'emit'}), error)
  }
  const bound = `
(export/trait Key (key [Self] i32/T))
(export/fn (read (A Key)) [(x A)] i32/T (method Key key x))
(export/fn f [] i32/T (let score read (score true)))`
  assert.match(query(bound, 1, {kind: 'emit'}), /requires bool\/T to implement Key/)
}

function checkNativeReferences() {
  const generic = `
(fn (identity A) [(x A)] A x)
(export/fn (get-ref A) [(_ A)] (FnRef A A) (ref/func identity))
(export/fn flag [] (FnRef bool/T bool/T) (get-ref true))
(export/fn unit [] (FnRef unit/T unit/T) (get-ref ()))
(export/fn number [] (FnRef i32/T i32/T) (get-ref 0))`
  const refs = query(generic, 0, {kind: 'emit', name: ['flag', 'unit', 'number']})
  const exports = new WebAssembly.Instance(new WebAssembly.Module(refs)).exports
  const implementations = [exports]
  for (const api of implementations) {
    assert.equal(api.flag()(7), 1)
    assert.equal(api.unit()(7), 0)
    assert.equal(api.number()(7), 7)
  }

  const source = `
(export/fn step [(x i32/T)] i32/T (+ x 1))
(fn identity [(x bool/T)] bool/T x)
(export/fn number [] (FnRef i32/T i32/T) (let step 0 (ref/func step)))
(export/fn flag [] (FnRef bool/T bool/T) (ref/func identity))
(export/fn run [(g (FnRef i32/T i32/T))] i32/T (apply g 41))
(export/fn test-flag [(g (FnRef bool/T bool/T))] bool/T (apply g true))`
  const name = ['step', 'number', 'flag', 'run', 'test-flag']
  const bytes = query(source, 0, {kind: 'emit', name})
  const actual = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  // Boolean and integer functions have the same machine signature but different recursion groups.
  const peer = wasmExports(`(module
    (rec
      (type $flag (func (param i32) (result i32)))
      (type $marker (func (param i64 i64))))
    (type $number (func (param i32) (result i32)))
    (func $normalize (type $flag) local.get 0 i32.eqz i32.eqz)
    (func $step (type $number) local.get 0 i32.const 1 i32.add)
    (elem declare func $step $normalize)
    (func (export "number") (result (ref $number)) ref.func $step)
    (func (export "flag") (result (ref $flag)) ref.func $normalize)
    (func (export "run") (param (ref $number)) (result i32)
      i32.const 41 local.get 0 call_ref $number)
    (func (export "test-flag") (param (ref $flag)) (result i32)
      i32.const 1 local.get 0 call_ref $flag))`)
  function exchange(producer, consumer) {
    assert.equal(producer.flag()(7), 1)
    assert.equal(consumer.run(producer.number()), 42)
    assert.equal(consumer['test-flag'](producer.flag()), 1)
    assert.throws(() => consumer.run(producer.flag()), TypeError)
    assert.throws(() => consumer['test-flag'](producer.number()), TypeError)
  }
  const peers = [peer]
  for (const other of peers) {
    exchange(actual, other)
    exchange(other, actual)
  }
  compareEmission(`
(export/struct Box [(read (FnRef Box bool/T)) (value bool/T)])
(fn read [(box Box)] bool/T (get box value))
(export/fn f [(b bool/T)] bool/T
  (let box (new Box (ref/func read) b)
    (! (apply (get box read) box))))`, [[0], [1]], {results: [1, 0]})
  const host = `
(export/import/fn next "host" "next" [i32/T] i32/T)
(export/fn f [] i32/T (apply (ref/func next) 41))`
  const module = new WebAssembly.Module(query(host, 0, {kind: 'emit'}))
  assert.equal(new WebAssembly.Instance(module, {host: {next: x => x + 1}}).exports.f(), 42)
  writeFileSync(entry, '(import std/argument) (export/fn f [] argument/Spec (argument/integer "count"))')
  const options = {root: dir, file: 'main.dx', standard: true, kind: 'emit'}
  assert.match(query('', 1, options), /cannot export a function with checked callback fields or payloads/)
  // Keep the callback inside the module and export the rendered help.
  writeFileSync(entry, '(import std/argument) (export/fn f [] text/T (argument/help "demo" "" (array/literal argument/Spec (argument/integer "count"))))')
  const spec = query('', 0, options)
  assert.match(textAdapter().read(new WebAssembly.Instance(new WebAssembly.Module(spec)).exports.f()), /--count/)
  const wrong = '(export/fn step [] i32/T 1) (export/fn f [] (-> i32/T) (ref/func step))'
  assert.match(query(wrong, 1, {kind: 'emit'}), /FnRef/)
}

function checkExports() {
  compareEmission('(+ 40 2)', [[]], {name: 'main', results: [42]})
  compareEmission('(import std/array) (array/length (array/literal i32/T 1 2))', [[]],
    {name: 'main', standard: true, results: [2]})
  const source = `
(fn step [(x i32/T)] i32/T (+ x 1))
(export/fn second [(x i32/T)] i32/T (step (step x)))
(export/fn first [(x i32/T)] i32/T (step x))
(export/fn flag [(b bool/T)] bool/T b)
(export/fn ignored [(u unit/T)] unit/T u)
(export/fn unused [] i32/T 99)`
  const name = ['first', 'second', 'flag', 'ignored']
  const bytes = query(source, 0, {kind: 'emit', name})
  const module = new WebAssembly.Module(bytes)
  assert.deepEqual(WebAssembly.Module.exports(module).map(item => item.name), name)
  const listing = printWat(bytes)
  assert.equal(listing.match(/^  \(func /gm).length, 5, listing)
  const actual = new WebAssembly.Instance(module).exports
  assert.equal(actual.first(41), 42)
  assert.equal(actual.second(40), 42)
  assert.equal(actual.flag(-9), 1)
  assert.equal(actual.ignored(123), 0)
  for (const [names, diagnostic] of [
    [[], 'expected at least one name'],
    [['first', 'step'], 'private function step'],
    [['first', 'absent'], 'unknown function absent'],
    [['first', 'first'], 'duplicate export first'],
  ]) assert.equal(query(source, 1, {kind: 'emit', name: names}), diagnostic)
}

function checkStaticMethods() {
  const source = `
(export/trait Make (make [i32/T] Self :static) (zero [] Self :static) (read [Self] i32/T))
(export/struct Box [(n i32/T)])
(export/fn make [(n i32/T)] Box (new Box n))
(export/fn zero [] Box (new Box 0))
(export/fn read [(box Box)] i32/T (get box n))
(impl Make Box (make make) (zero zero) (read read))
(export/fn (create (A Make)) [(n i32/T)] A (method/static Make make A n))
(export/fn f [(n i32/T)] i32/T
  (method Make read (if (< n 0) (method/static Make zero Box) ((create Box) n))))`
  compareEmission(source, [[42], [-1]], {results: [42, 0]})
  for (const [expr, diagnostic] of [
    ['(method Make zero (new Box 0))', /use method\/static to call 'zero'/],
    ['(method/static Make read Box)', /use method to call 'read'/],
    ['(method/static Make zero Box 1)', /expects 0 arguments/],
    ['(method/static Make make Box true)', /expects i32\/T/],
    ['(method/static Make zero bool/T)', /to implement Make/],
  ]) {
    const bad = source.replace('(method/static Make zero Box)', expr)
    assert.match(query(bad, 1, {kind: 'emit'}), diagnostic)
  }
  const {pack} = textAdapter()
  const standard = results => ({standard: true, results})
  compareEmission(`
(import std/json :as j)
(import std/result)
(export/fn f [(s text/T)] i32/T
  (match ((j/decode i32/T) (variant j/T Number s)) ((Ok n) n) ((Err _) 0)))`,
    ['42', '-17', '2147483648', '1.5'].map(s => [pack(s)]), standard([42, -17, 0, 0]))
  compareEmission(`
(import std/json :as j)
(import std/result)
(export/struct (Box A) [(value A)] :derive [j/Decode])
(export/struct Data [(mut count i32/T) (box (Box text/T)) (items (array/T text/T))] :derive [j/Decode])
(export/fn f [(s text/T)] i32/T
  (match ((j/read-as Data) s)
    ((Ok d) (+ (get d count) (+ (text/code-unit-length (get (get d box) value)) (array/length (get d items)))))
    ((Err _) -1)))`, [
    '{"count":39,"box":{"value":"a"},"items":["b","c"]}',
    '{"count":39,"box":{},"items":[]}',
    '{"count":39,"box":{"value":"a"},"items":[1]}',
    'null',
  ].map(s => [pack(s)]), standard([42, -1, -1, -1]))
  compareEmission(`
(import std/json)
(import std/result)
(export/struct Node [(children (array/T Node))] :derive [json/Decode])
(export/fn f [(s text/T)] bool/T (result/is-ok ((json/read-as Node) s)))`,
    ['{"children":[]}', '{"children":[{"children":[]}]}', '{"children":[{}]}'].map(s => [pack(s)]), standard([1, 1, 0]))
  compareEmission(`
(import std/json)
(import std/result)
(export/struct Empty [] :derive [json/Decode])
(export/fn f [(s text/T)] bool/T (result/is-ok ((json/read-as Empty) s)))`,
    ['{}', '{"extra":42}', '[]', 'null'].map(s => [pack(s)]), standard([1, 1, 0, 0]))
}

function checkJumpTables() {
  const min = -(2 ** 31)
  const max = 2 ** 31 - 1
  function integers(arms, inputs, results, table) {
    const bytes = compareEmission(`(export/fn f [(n i32/T)] i32/T (match n ${arms}))`, inputs.map(n => [n]), {results})
    const wat = printWat(bytes)
    if (table) {
      assert.match(wat, /br_table/)
      assert.doesNotMatch(wat, /i32\.eq\b/)
    } else assert.doesNotMatch(wat, /br_table/)
  }
  integers('(2 12) (-1 9) (0 10) (_ 42)', [min, -2, -1, 0, 1, 2, 3, max], [42, 42, 9, 10, 42, 12, 42, 42], true)
  integers('((:or -2 0 1) 10) ((:or 2 3) 20) (_ 30)', [-2, -1, 0, 1, 2, 3], [10, 30, 10, 10, 20, 20], true)
  for (const base of [min, max - 2]) {
    integers(`(${base + 2} 8) (${base} 9) (_ 7)`, [base, base + 1, base + 2, base === min ? max : min], [9, 7, 8, 7], true)
  }
  integers(`(${min} 1) (0 2) (${max} 3) (_ 4)`, [min, -1, 0, max], [1, 4, 2, 3], false)
  integers('(0 1) (255 2) (_ 3)', [0, 1, 255], [1, 3, 2], false)
  integers('(0 :when false 1) (0 2) (1 3) (_ 4)', [0, 1, 2], [2, 3, 4], false)
  // A direct return, a tail call and a loop restart already leave the arm.
  const transfers = printWat(compareEmission(`
(fn add [(x i32/T)] i32/T (+ x 1))
(export/fn f [(n i32/T)] i32/T
  (match n (0 (return 42)) (1 (add n)) (2 (f (- n 2))) (_ (trap))))`, [[0], [1], [2]],
    {results: [42, 2, 42], traps: [[3]]}))
  assert.match(transfers, /\bbr_table\b/)
  assert.match(transfers, /\breturn_call\b/)
  assert.doesNotMatch(transfers, /\breturn\s+unreachable\b|\b(?:return_call|br)\b[^\n]*\n\s*br\b/)
  // Validation resumes after the result block even when both arms return an i64.
  compareEmission(`
(export/fn f [(x i32/T)] i64/T
  (do (match x (2 (return (i64/literal "5"))) (_ (return (i64/literal "6")))) (i64/literal "12345")))`,
    [[2], [0]], {results: [5n, 6n]})
  // The labels already enclose the match, even above the limit for distinct arm bodies.
  const exits = Array.from({length: 257}, (_, i) => `(${i} (leave :${i % 2 ? 'outer' : 'inner'} ()))`).join(' ')
  const indices = [min, -1, ...Array.from({length: 258}, (_, i) => i), max]
  const direct = compareEmission(`
(export/fn f [(n i32/T)] i32/T
  (do
    (block :outer unit/T
      (do
        (block :inner unit/T (match n ${exits} (_ (leave :outer ()))))
        (return 42)))
    15))`, indices.map(i => [i]), {
    results: indices.map(i => i >= 0 && i <= 256 && i % 2 === 0 ? 42 : 15),
  })
  const directWat = printWat(direct)
  assert.match(directWat, /local\.get 0\s+br_table\b/)
  assert.doesNotMatch(directWat, /i32\.const 0\b|\bblock \(result|\bdrop\b/)
  assert.equal(directWat.match(/\bblock\b/g)?.length, 2)
  assert.doesNotMatch(directWat, /\bi32\.eq\b|\bif\b/)
  // Exit tables targeting live i32 blocks still pass a zero below the selector.
  const valued = compareEmission(`
(export/fn f [(n i32/T)] i32/T
  (block :outer i32/T
    (+ 42 (block :inner i32/T
      (match n (0 (leave :inner 0)) (_ (leave :outer 0)))))))`, [[0], [1], [-1]], {results: [42, 0, 0]})
  assert.match(printWat(valued), /i32\.const 0\s+local\.get 0\s+br_table\b/)
  compareEmission(`
(export/fn f [(n i32/T)] i32/T
  (block :out i32/T
    (match n
      (0 :when false (leave :out 42))
      (0 (leave :out 7))
      (1 (leave :out (if (= n 1) 19 (trap))))
      (_ (leave :out 42)))))`, [[0], [1], [2]], {results: [7, 19, 42]})
  const sparse = compareEmission(`(export/fn f [(x i32/T)] i32/T
    (match x ((:or 1 256 65536) 42) (_ -1)))`, [[1], [256], [65536], [0]], {results: [42, 42, 42, -1]})
  assert.equal(printWat(sparse).match(/\bbr_if 0\b/g)?.length, 3)
  const loop = compareEmission(`
(export/fn f [(n i32/T)] i32/T
  (match n (1 41) (-1 0) (0 42) (_ (f (- n 2)))))`, [[100000], [99999]], {results: [42, 41]})
  assert.match(printWat(loop), /loop [\s\S]*br_table[\s\S]*local\.set 0\s+br 0\b/)

  const {pack} = textAdapter()
  const labels = '((:or "" "a" "bb" "ccc" "dddd" "eeeee" "ffffff" "ggggggg" "hhhhhhhh" "iiiiiiiii") 1)'
  for (const [middle, table] of [['', true], ['("gap" :when false 3)', false]]) {
    const text = compareEmission('(export/fn f [(s text/T)] i32/T (match s ' + labels + middle +
      ' ("🙂" 2) ("0123456789" 4) (_ 0)))',
      ['', 'a', 'iiiiiiiii', '0123456789', '🙂', '\ud83d', 'gap', 'x'.repeat(18)].map(s => [pack(s)]),
      {results: [1, 1, 1, 4, 2, 0, 0, 0]})
    if (table) assert.match(printWat(text), /array\.len\s+br_table\b/)
    else assert.doesNotMatch(printWat(text), /br_table/)
  }
  // A low-level cast can change the contents of a pooled literal without changing its length.
  const sameLength = compareEmission(`
(export/fn f [(s text/T)] i32/T
  (do
    (u16-array/set (ref/cast u16-array/T "family-a") 7 122)
    (match s
      ("family-a" 1)
      ((:or "family-b" "family-c" "family-d" "family-e" "family-f" "family-g"
        "family-h" "family-i" "family-j" "family-k" "family-l" "family-z") 2)
      (_ 0))))`, ['family-a', 'family-b', 'family-z', 'other'].map(s => [pack(s)]), {results: [0, 2, 1, 0]})
  const sameLengthWat = printWat(sameLength)
  assert.match(sameLengthWat, /array\.len\s+i32\.const 8\s+i32\.ne\s+br_if/)
  assert.doesNotMatch(sameLengthWat, /br_table/)

  const source = `
(export/enum E (A i32/T) (B) (C i32/T) (D))
(export/fn f [(n i32/T)] i32/T
  (let item (if (< n 0) (variant E C n)
    (if (= n 0) (variant E B) (if (= n 1) (variant E D) (variant E A n))))
    (match item ((C x) (- 0 x)) ((D) 4) ((A x) x) `
  for (const end of ['(_ 2)', '((B) 2)']) {
    const bytes = compareEmission(source + end + ')))', [[-3], [0], [1], [7]], {results: [3, 2, 4, 7]})
    assert.match(printWat(bytes), /struct\.get \d+ 0\s+br_table/)
  }
  const nested = compareEmission(source.replace('((C x) (- 0 x))', '((C -3) 3)') + '(_ 2))))',
    [[-3], [-4], [0], [1], [7]], {results: [3, 2, 2, 4, 7]})
  assert.doesNotMatch(printWat(nested), /br_table/)

  const fields = compareEmission(`
(export/enum Row (Pair i32/T i32/T) (Single i32/T))
(export/fn f [(n i32/T)] i32/T
  (let item (if (< n 0) (variant Row Single n) (variant Row Pair 7 n))
    (match item
      ((Pair _ x) :when (> x 0) x)
      ((Pair _ _) 42)
      ((Single _) -1))))`, [[-3], [0], [5]], {results: [-1, 42, 5]})
  const wat = printWat(fields)
  assert.doesNotMatch(wat, /br_table|i32\.and\b/)
  assert.match(wat, /struct\.get \d+ 0\s+i32\.eqz\b/)
  assert.match(wat, /struct\.get \d+ 0\s+i32\.const 1\s+i32\.eq\b/)

  // The same payload checks must survive branch table dispatch without a guard.
  const table = compareEmission(`
(export/enum Row (Pair i32/T i32/T) (Single i32/T) (Empty))
(export/fn f [(n i32/T)] i32/T
  (let item (if (< n 0) (variant Row Single n)
    (if (= n 0) (variant Row Empty) (variant Row Pair 7 n)))
    (match item ((Empty) 0) ((Pair _ x) x) ((Single _) -1))))`, [[-3], [0], [5]], {results: [-1, 0, 5]})
  const dense = printWat(table)
  assert.match(dense, /struct\.get \d+ 0\s+br_table/)
  for (const body of [wat, dense]) assert.doesNotMatch(body, /struct\.get \d+ 1\b/)

  // An alternative can write directly to a shared binding after checking the payload type.
  const shared = compareEmission(`
(export/enum Row (Pair i32/T i32/T) (Single i32/T))
(export/fn f [(n i32/T)] i32/T
  (let item (if (< n 0) (variant Row Single n) (variant Row Pair 7 n))
    (match item ((:or (Pair _ x) (Single x)) x))))`, [[-3], [0], [5]], {results: [-3, 0, 5]})
  // A foreign module can supply Pair fields with the tag of Single.
  for (const body of [wat, dense, printWat(shared)]) {
    assert.match(body, /struct\.get \d+ 2\b/)
    const changed = body.replace(/i32\.const 0(?=\s+i32\.const 7\s+local\.get 0\s+struct\.new)/, 'i32.const 1')
    assert.notEqual(changed, body)
    assert.throws(() => wasmExports(changed).f(5), WebAssembly.RuntimeError)
  }
}

function checkWidePatterns() {
  const min = -(1n << 63n)
  const max = (1n << 63n) - 1n
  const pivot = 9007199254740993n
  const inputs = [min, min + 1n, -1n, 0n, pivot - 1n, pivot, pivot + 1n, max].map(x => [x])
  compareEmission(`(export/fn f [(x i64/T)] i32/T
  (match x
    ((:or (i64/literal "${min}") (i64/literal "${pivot}")) :when (i64/> x (i64/from-i32 0)) 1)
    ((:range (i64/literal "${min}") (i64/literal "-1")) 2)
    ((:range (i64/literal "0") (i64/literal "${max}")) 3)))`, inputs, {results: [2, 2, 2, 3, 3, 1, 3, 3]})
  compareEmission(`(export/fn f [(x i64/T)] bool/T
  (match x
    ((:range (i64/literal "${min + 1n}") (i64/literal "${max}")) true)
    (_ false)))`, inputs, {results: [0, 1, 1, 1, 1, 1, 1, 1]})
  for (const [pattern, diagnostic] of [
    ['(i64/literal "9223372036854775808")', /signed decimal/],
    ['(:range (i64/literal "1") (i64/literal "-1"))', /lower bound exceeds/],
  ]) {
    const input = `(export/fn f [(x i64/T)] i32/T (match x (${pattern} 1) (_ 2)))`
    assert.match(query(input, 1, {kind: 'emit'}), diagnostic)
  }
}

function checkPackedFields() {
  const bytes = compareEmission(`
(export/struct Packet [(mut tag i32/T :packed 8) (size i32/T :packed 16)])
(export/fn f [(x i32/T) (y i32/T)] i32/T
  (let p (new Packet 0 y)
    (do (set p tag x)
      (+ (get p tag) (i32/sign-extend-16 (get p size))))))`,
    [[-1, 65535], [256, 32768], [42, -65536]], {results: [254, -32768, 42]})
  const wat = printWat(bytes)
  assert.match(wat, /\(mut i8\)/)
  assert.match(wat, /\(field i16\)/)
  assert.match(wat, /struct\.get_u/)
  for (const [type, pattern, diagnostic] of [
    ['i32/T :packed 7', '_', /width of 8 or 16/],
    ['bool/T :packed 8', '_', /requires i32\/T/],
    ['i32/T :packed 8 :packed 16', '_', /duplicate :packed/],
    ['i32/T :default 0 :packed 8', '_', /put :packed before :default/],
    ['i32/T :packed 8', '256', /byte pattern from 0 through 255/],
    ['i32/T :packed 16', '(:range 0 65536)', /packed field pattern from 0 through 65535/],
  ]) {
    const input = `(export/struct Row [(x ${type})])
(export/fn f [(row Row)] i32/T (match row ({x ${pattern}} 1) (_ 0)))`
    assert.match(query(input, 1, {kind: 'emit'}), diagnostic)
  }
}

function checkReferenceTables() {
  // A slot above 2^32 must trap even if its low word names a valid entry.
  compareEmission(`
(fn step [(x i32/T)] i32/T (+ x 1))
(export/table slots i64/T funcref 2)
(elements slots (i64/literal "1") [step])
(export/fn f [(p i64/T)] i32/T (table/call slots p [i32/T] i32/T 41))`,
    [[1n]], {results: [42], traps: [[0n], [2n], [4294967297n], [-1n]], rejected: [[1]]})
  compareEmission(`
(import std/pair)
(fn split [(x i32/T)] (pair/T i32/T i64/T) (pair/make x (i64/literal "2")))
(export/table slots i64/T funcref 1)
(elements slots (i64/literal "0") [(ref/values split)])
(export/fn f [(p i64/T)] i32/T
  (let [x y] (table/call-values slots p [i32/T] (pair/T i32/T i64/T) 40)
    (+ x (i64/low-bits y))))`, [[0n]], {standard: true, results: [42], traps: [[4294967296n]]})

  const build = input => new WebAssembly.Module(query(input, 0, {kind: 'module', name: []}))
  const provider = new WebAssembly.Instance(build(`
(export/table slots i64/T funcref 1 2)
(export "callbacks" (table slots))`)).exports
  const consumer = build(`
(export/import/table slots "host" "callbacks" i64/T funcref 1 2)
(export "again" (table slots))
(export/fn grow [] i64/T (table/grow slots (ref/null-func) (i64/literal "1")))`)
  const instance = new WebAssembly.Instance(consumer, {host: provider}).exports
  assert.equal(instance.again, provider.callbacks)
  assert.equal(instance.grow(), 1n)
  assert.equal(provider.callbacks.length, 2n)
  const narrow = new WebAssembly.Table({element: 'anyfunc', initial: 1, maximum: 2})
  assert.throws(() => new WebAssembly.Instance(consumer, {host: {callbacks: narrow}}), WebAssembly.LinkError)

  // Validate the full unsigned range without allocating the table.
  const large = query(`
(export/table huge i64/T funcref (i64/literal "-9223372036854775808") (i64/literal "-1"))
(export "huge" (table huge))`, 0, {kind: 'module', name: []})
  validateWasm(large)
  const layout = printWat(large)
  assert.match(layout, /i64 9223372036854775808 18446744073709551615 funcref/)

  compareEmission(`
(fn step [(x i32/T)] i32/T (+ x 1))
(fn wide [(x i64/T)] i64/T x)
(export/table slots funcref 3)
(elements slots 0 [step wide])
(export/fn f [(slot i32/T)] i32/T (table/call slots slot [i32/T] i32/T 41))`,
    [[0]], {results: [42], traps: [[1], [2], [3], [-1]]})
  for (const type of ['funcref', 'non-null-funcref', '(Nullable (FnRef i32/T i32/T))']) {
    compareEmission(`
(fn identity [(n i32/T)] i32/T n)
(fn next [(n i32/T)] i32/T (+ n 1))
(export/table slots ${type} 1 :init (ref/func identity))
(export/fn f [] i32/T
  (table/call slots
    (do (table/set slots 0 (ref/func identity)) 0)
    [i32/T] i32/T
    (do (table/set slots 0 (ref/func next)) 41)))`, [[], []], {results: [42, 42]})
  }
  compareEmission(`
(global (mut count) i32/T 0)
(fn visit [(n i32/T)] unit/T (global/set count n))
(export/table slots funcref 1)
(elements slots 0 [(ref/values visit)])
(export/fn f [(n i32/T)] i32/T
  (do (table/call slots 0 [i32/T] unit/T n) (global/get count)))`, [[1], [-2], [42]], {results: [1, -2, 42]})
  compareEmission(`
(import std/pair)
(fn split [(n i32/T)] (pair/T bool/T i32/T) (pair/make (> n 0) n))
(export/table slots funcref 1)
(elements slots 0 [(ref/values split)])
(export/fn f [(n i32/T)] i32/T
  (let [positive value] (table/call-values slots 0 [i32/T] (pair/T bool/T i32/T) n)
    (if positive value (- 0 value))))`, [[-2], [0], [42]], {standard: true, results: [2, 0, 42]})
  compareEmission(`
(export/table slots funcref 1)
(export/fn f [(n i32/T)] i32/T
  (table/call slots (if (= n 0) (return 17) 1) [i32/T i32/T] i32/T (return 42) (trap)))`,
    [[0], [1]], {results: [17, 42]})
  compareEmission(`
(export/table slots funcref 1)
(elements slots 0 [f])
(export/fn f [(n i32/T)] i32/T
  (if (= n 0) 42 (table/call slots 0 [i32/T] i32/T (- n 1))))`, [[100000]], {results: [42]})
  for (const expression of [
    '(table/copy slots slots (return 17) (trap) 1)',
    '(table/fill slots (return 17) (trap) 1)',
    '(table/init slots seed (return 17) (trap) 1)',
    '(table/get slots (return 17))',
  ]) {
    compareEmission(`(export/table slots funcref 1) (export/passive-elements seed [])
(export/fn f [] i32/T ${expression})`, [[]], {results: [17]})
  }
  compareEmission(`
(export/type Step (FnRef i32/T i32/T))
(export/fn (identity A) [(value A)] A value)
(fn step [(n i32/T)] i32/T (+ n 1))
(export/global saved Step (ref/func step))
(export/table slots Step 2 :init (ref/func step))
(elements slots 1 [(global/get saved)])
(export/passive-elements entries Step [identity (global/get saved)])
(export/fn f [(x i32/T)] i32/T
  (do (table/init slots entries 0 0 2)
    (+ (apply (table/get slots 0) x) (apply (array/get (array/from-elements entries 1 1) 0) x))))`, [[0], [20]], {results: [1, 41]})

  compareEmission(`
(export/fn (identity A) [(value A)] A value)
(fn step [(n i32/T)] i32/T (+ n 1))
(export/table slots (FnRef i32/T i32/T) 2 :init (ref/func step))
(elements slots 1 [identity])
(export/fn f [(n i32/T)] i32/T
  (+ (apply (table/get slots 0) n) (apply (table/get slots 1) n)))`, [[0], [20]], {results: [1, 41]})

  compareEmission(`
(export/tag first [i32/T i64/T])
(export/tag second [i32/T i64/T])
(export/fn f [(n i32/T)] i32/T
  (try
    (try
      (try (throw first n (i64/literal "2"))
        (catch/ref first [x y caught] (rethrow caught)))
      (catch second [a b] 0))
    (catch first [x y] (+ x (i64/low-bits y)))))`, [[0], [40]], {results: [2, 42]})
  compareEmission(`
(export/tag stop [])
(export/fn f [] i32/T (try (throw stop) (catch stop [] 42)))`, [[]], {results: [42]})
  compareEmission(`
(export/fn private-step [(n i32/T)] i32/T (+ n 1))
(export/type Step (FnRef i32/T i32/T))
(export/global saved Step (ref/func private-step))
(export/table slots Step 3 :init (ref/func private-step))
(export/fn f [(n i32/T)] i32/T
  (do (table/fill slots 1 (global/get saved) 2)
    (apply (table/get slots 2) n)))`, [[1], [41]], {results: [2, 42]})
  for (const [input, error] of [
    ['(export/tag fail [i32/T]) (export/fn f [] i32/T (throw fail false))', /expects i32/],
    ['(export/tag fail [i32/T]) (export/fn f [] i32/T (try 1 (catch fail [] 2)))', /^<stdin>:1:68: 'catch' expects 1 binding, got 0$/],
    ['(export/table slots i31/T 1) (export/fn f [] i32/T 0)', /needs an initializer/],
    ['(export/table t (Nullable i31/T) 1) (elements t 0 [1]) (export/fn f [] i32/T 0)', /constant table initializer/]
  ]) {
    assert.match(query(input, 1, {kind: 'emit'}), error)
  }
}

function checkNativeExchange() {
  const source = readFile('tests/fixtures/native-reference.dx')
  const modules = [compileInspector(source, ['supply', 'consume', 'count'])]
  const peer = wasmExports(`(module
    (rec
      (type $split (func (param i32) (result i32 i64 i32)))
      (type $marker (func (param i32 i32 i32 i64))))
    (global $calls (export "calls") (mut i32) (i32.const 0))
    (func (export "forward") (param (ref $split) i32) (result i32 i64 i32)
      local.get 1 local.get 0 call_ref $split)
    (func (export "split") (type $split)
      global.get $calls i32.const 1 i32.add global.set $calls
      i32.const 7 i64.const 4294967297 local.get 0 i32.const 0 i32.lt_s)
    (func (export "integers") (param i32) (result i32 i64 i32)
      i32.const 7 i64.const 4294967297 i32.const 1)
    (func (export "reordered") (param i32) (result i64 i32 i32)
      i64.const 4294967297 i32.const 7 i32.const 1))`)
  for (const api of modules) {
    const split = api.supply()
    const before = peer.calls.value
    assert.equal(api.count(), 0)
    for (const n of [-2147483648, -1, 0, 2147483647]) {
      assert.deepEqual(peer.forward(split, n), [(n + 1) | 0, BigInt(n), Number(n < 0)])
      assert.equal(api.consume(peer.split, n), n < 0 ? 4294967290n : 4294967304n)
    }
    assert.equal(api.count(), 4)
    assert.equal(peer.calls.value, before + 4)
    for (const wrong of [peer.integers, peer.reordered, null]) {
      assert.throws(() => api.consume(wrong, 1), TypeError)
    }
  }
}

function checkNativeResults() {
  checkNativeExchange()
  for (const [op, results] of [
    ['i32/from-i31', [0, -1, -1073741824, 0, -1]],
    ['i32/from-i31-unsigned', [0, 2147483647, 1073741824, 0, 2147483647]],
  ]) {
    compareEmission(`(export/fn f [(n i32/T)] i32/T (${op} (i31/from-i32 n)))`,
      [[0], [-1], [1073741824], [-2147483648], [2147483647]], {results})
  }
  compareEmission(`
(fn identity [(n i32/T)] i32/T n)
(fn next [(n i32/T)] i32/T (+ n 1))
(export/table functions (FnRef i32/T i32/T) 1 3 :init (ref/func identity))
(export/fn f [(slot i32/T)] i32/T
  (table/call functions
    (do (table/set functions 0 (ref/func identity)) slot)
    [i32/T] i32/T
    (do (table/set functions 0 (ref/func next)) (table/size functions))))`,
    [[0]], {results: [2], traps: [[1], [-1]]})
  compareEmission(`
(global (mut calls) i32/T 0)
(fn visit [(n i32/T)] unit/T (global/set calls (+ n (global/get calls))))
(export/table actions (FnRef i32/T []) 1 :init (ref/values visit))
(export/fn f [(n i32/T)] i32/T
  (do (table/call actions 0 [i32/T] unit/T n)
    (apply (table/get actions 0) n)
    (global/get calls)))`, [[1], [-2], [42]], {results: [2, -2, 82]})
  compareEmission(`
(import std/pair)
(fn split [(n i32/T)] (pair/T i32/T i32/T) (pair/make n 1))
(export/fn f [(n i32/T)] i32/T
  (let/* [
    ([a b] (apply (ref/func split) n))
    ([c d] (apply (ref/values split) n))]
    (+ (+ a b) (+ c d))))`, [[0], [20]], {standard: true, results: [2, 42]})
  const changing = `
(import std/pair)
(export/fn (dup A) [(x A)] (pair/T A A) (pair/make x x))
(export/fn (factory A) [(x A)] (FnRef A [A A]) (ref/values dup))
(export/fn f [] i32/T
  (let p (pair/make 1 2)
    (let [a b] (apply (factory p) p) (get b first))))`
  writeFileSync(entry, changing)
  assert.match(query('', 1, {root: dir, file: 'main.dx', standard: true, kind: 'emit'}),
    /specialization changed the native result slots/)
  for (const [input, error] of [
    ['(export/fn f [(x (FnRef [i32/T]))] i32/T 0)', /without brackets/],
    ['(export/fn f [] i32/T (apply (ref/values f)))', /unit\/T or a result pair/],
    [`(export/fn id [(n i32/T)] i32/T n)
(export/table slots (FnRef i32/T i32/T) 1 :init (ref/func id))
(export/fn f [] i32/T (table/call slots 0 [bool/T] i32/T true))`, /table parameter 1 expects i32\/T, got bool\/T/]
  ]) {
    assert.match(query(input, 1, {kind: 'emit'}), error)
  }
}

function checkViews() {
  compareEmission(`
(import std/display)
(import std/text)
(export/fn f [(n i32/T)] text/T
  (let values (array/literal _ (display/of n) (display/of true))
    (text/format (array/get values 0) (array/get values 1))))`,
    [[0], [-42]], {standard: true, read: textAdapter().read, results: ['0true', '-42true']})
  compareEmission(`
(export/trait Read (read [Self] i32/T) (again [Self] i32/T :default repeat))
(fn (repeat (A Read)) [(x A)] i32/T (method Read read x))
(fn identity [(n i32/T)] i32/T n)
(impl Read i32/T (read identity))
(export/trait/view Reader :of Read :pack pack)
(export/fn f [(n i32/T)] i32/T
  (let/* [
    (count (array/literal _ 0))
    (x (pack (do (array/set count 0 (+ 1 (array/get count 0))) n)))]
    (+ (+ (method Read read x) (method Read again x)) (array/get count 0))))`, [[1], [40]], {results: [3, 81]})
  const counter = `(export/trait Counter (advance [Self i32/T] Self) (value [Self] i32/T))
(export/fn add [(n i32/T) (step i32/T)] i32/T (+ n step))
(export/fn identity [(n i32/T)] i32/T n)
(impl Counter i32/T (advance add) (value identity))
(export/trait/view Packed :of Counter :pack pack)
(export/fn f [(n i32/T)] i32/T
  (method Counter value (method Counter advance (method Counter advance (pack n) 1) 2)))`
  const bytes = query(counter, 0, {kind: 'emit'})
  const {f} = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  for (const n of [39, -3, 2147483647]) assert.equal(f(n), (n + 3) | 0)
  const bound = counter.replace('(method Counter advance (pack n) 1)',
    '(apply (method/bind Counter advance (pack n)) 1)')
  assert.notEqual(bound, counter)
  const applied = query(bound, 0, {kind: 'emit'})
  assert.deepEqual(applied, bytes)
  const referenced = counter.replace('(method Counter advance (pack n) 1)',
    '(apply (method/ref Counter advance Packed) (pack n) 1)')
  assert.notEqual(referenced, counter)
  assert.deepEqual(query(referenced, 0, {kind: 'emit'}), bytes)
  const inferred = referenced.replace('advance Packed)', 'advance _)')
  assert.notEqual(inferred, referenced)
  assert.deepEqual(query(inferred, 0, {kind: 'emit'}), bytes)
  const callback = new WebAssembly.Instance(new WebAssembly.Module(applied)).exports
  for (const n of [39, -3, 2147483647]) assert.equal(callback.f(n), f(n))
  const keep = `(export/trait Keep ((keep A) [Self A] A))
(export/fn (keep A) [(x bool/T) (a A)] A a)
(impl Keep bool/T (keep keep))
(export/fn f [(n i32/T)] i32/T `
  const direct = query(keep + '(method Keep keep true n))', 0, {kind: 'emit'})
  const immediate = query(keep + '(apply (method/bind Keep keep true) n))', 0, {kind: 'emit'})
  assert.deepEqual(immediate, direct)
  assert.deepEqual(query(keep + '(apply (method/ref Keep keep _) true n))', 0, {kind: 'emit'}), direct)
  assert.deepEqual(query(keep + '(apply (method/ref Keep keep bool/T) true n))', 0, {kind: 'emit'}), direct)
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(immediate)).exports.f(42), 42)
  const factory = `(export/trait Make (make [] Self :static))
(export/fn make [] i32/T 42)
(impl Make i32/T (make make))
(export/fn f [] i32/T `
  const made = query(factory + '(apply (method/ref Make make i32/T)))', 0, {kind: 'emit'})
  assert.deepEqual(made, query(factory + '(method/static Make make i32/T))', 0, {kind: 'emit'}))
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(made)).exports.f(), 42)
  writeFileSync(entry, `(import std/option :as o)
(export/trait Path
  (maybe-next [Self] (o/T Self) :default next)
  (open [Self] bool/T)
  (value [Self] i32/T))
(export/fn (next (A Path)) [(x A)] (o/T A)
  (if (method Path open x) (variant _ Some x) (variant _ None)))
(export/fn positive [(n i32/T)] bool/T (> n 0))
(export/fn identity [(n i32/T)] i32/T n)
(impl Path i32/T (open positive) (value identity))
(export/trait/view Cursor :of Path :pack pack)
(export/fn f [(n i32/T)] i32/T
  (let x (pack n)
    (match (method Path maybe-next x)
      ((None) -1)
      ((Some y) (if (ref/same x y) -2 (method Path value y))))))`)
  const optional = query('', 0, {root: dir, file: 'main.dx', standard: true, kind: 'emit'})
  const walk = new WebAssembly.Instance(new WebAssembly.Module(optional)).exports.f
  for (const n of [-1, 0, 1, 42]) assert.equal(walk(n), n > 0 ? n : -1)
  writeFileSync(entry, `(import std/option)
(import std/pair)
(import std/iter)
(export/trait/object Countdown :type Cursor :pack cursor
  (maybe-step [Self] (option/T (pair/T i32/T Self))))
(export/fn step [(n i32/T)] (option/T (pair/T i32/T i32/T))
  (if (<= n 0) (variant _ None)
    (variant _ Some (pair/make n (- n 1)))))
(impl Countdown i32/T (maybe-step step))
(export/fn f [(n i32/T)] i32/T
  (iter/fold (iter/unfold (cursor n) maybe-step) 0 (lambda [sum x] (+ sum x))))`)
  const countdown = query('', 0, {root: dir, file: 'main.dx', standard: true, kind: 'emit'})
  const sum = new WebAssembly.Instance(new WebAssembly.Module(countdown)).exports.f
  for (const n of [-1, 0, 1, 2, 42, 10000]) assert.equal(sum(n), n <= 0 ? 0 : n * (n + 1) / 2)
  writeFileSync(entry, `(import std/option)
(import std/pair)
(import std/iter)
(import std/result)
(export/trait/object Count :type Cursor :pack cursor
  (try-step [Self] (result/T (option/T (pair/T i32/T Self)) i32/T)))
(export/fn step [(n i32/T)] (result/T (option/T (pair/T i32/T i32/T)) i32/T)
  (if (< n 0) (variant _ Err n)
    (variant _ Ok (if (= n 0) (variant _ None)
      (variant _ Some (pair/make n (- n 1)))))))
(impl Count i32/T (try-step step))
(export/fn add [(sum i32/T) (item (result/T i32/T i32/T))] (result/T i32/T i32/T)
  (let n (try/result item) (variant _ Ok (+ sum n))))
(export/fn f [(n i32/T)] i32/T
  (match (iter/try-fold (iter/try-unfold (cursor n) try-step) 0 add)
    ((Ok total) total)
    ((Err error) error)))`)
  const checked = query('', 0, {root: dir, file: 'main.dx', standard: true, kind: 'emit'})
  const fold = new WebAssembly.Instance(new WebAssembly.Module(checked)).exports.f
  for (const n of [-42, 0, 1, 2, 10000]) assert.equal(fold(n), n < 0 ? n : n * (n + 1) / 2)
  for (const [trait, error] of [
    ['(type Item) (read [Self] Item)', /missing associated type/],
    ['(read [Self] (array/T Self))', /Self is only allowed/],
    ['(read [i32/T] i32/T)', /must take Self/]
  ]) {
    const input = `(export/trait Read ${trait})
(export/trait/view Reader :of Read :pack pack)
(export/fn f [] i32/T 42)`
    assert.match(query(input, 1, {kind: 'emit'}), error)
  }
}

function checkDerivedDisplay() {
  const {read} = textAdapter()
  compareEmission(`
(import std/text :as t)
(enum (Tree A) (Empty) (Leaf A) (Branch (Tree A) (Tree A)) :derive [t/Display])
(struct Summary [(tree (Tree i32/T)) (label text/T)] :derive [t/Display])
(export/fn f [(n i32/T)] text/T
  (t/of (new Summary (variant _ Branch (variant _ Leaf n) (variant _ Empty)) "λ")))`,
    [[0], [-2147483648], [42]], {
      standard: true, read,
      results: [0, -2147483648, 42].map(n => `(Summary {tree (Branch (Leaf ${n}) Empty) label λ})`),
    })
  compareEmission(`
(import std/text :as t)
(export/fn f [] bool/T
  (let word (t/from-code-units (array/literal _ 65 66) 0 2)
    (and (t/= (t/slice word 1 2) "B")
      (= (t/code-unit-length word) 2)
      (= (t/code-unit-at word 0) 65))))`, [[]], {standard: true, results: [1]})
  const missing = `(import std/text :as t)
(export/struct Hidden [])
(export/struct Wrap [(data Hidden)] :derive [t/Display])
(export/fn f [] text/T (t/of (new Wrap (new Hidden))))`
  writeFileSync(entry, missing)
  assert.match(query('', 1, {root: dir, file: 'main.dx', standard: true, kind: 'emit'}),
    /data requires .*implement .*Display/)
}

function checkJsonDerivation() {
  const {pack, read} = textAdapter()
  function roundTrip(schema, type, cases) {
    compareEmission(`
(import std/json :as j)
(import std/result)
(import std/text)
${schema}
(export/fn f [(s text/T)] text/T
  (match ((j/read-as ${type}) s)
    ((Ok value) (result/value-or (j/write value) "encode error"))
    ((Err error) (text/of error))))`, cases.map(([input]) => [pack(input)]), {
      standard: true, read, results: cases.map(([, expected]) => expected),
    })
  }
  roundTrip('(export/enum Color (Red) (Blue) :derive [j/Encode j/Decode])', 'Color',
    [
      ['"Red"', '"Red"'],
      ['"Blue"', '"Blue"'],
      ['"blue"', '$: unknown constructor "blue"'],
      ['["Red"]', '$: expected string, got array'],
      ['null', '$: expected string, got null'],
    ])
  const tree = '["Branch",["Leaf",1],["Branch","Empty",["Leaf",2]]]'
  roundTrip(`
(export/enum (Binary A) (Empty) (Leaf A) (Branch (Binary A) (Binary A)) :derive [j/Decode j/Encode])`,
    '(Binary i32/T)', [
      ['"Empty"', '"Empty"'],
      ['["Empty"]', '$: expected string, got array'],
      ['["Leaf",42]', '["Leaf",42]'],
      [tree, tree],
      ['"Leaf"', '$: expected array, got string'],
      ['["Unknown",0]', '$: unknown constructor "Unknown"'],
      ['["Leaf",1,2]', '$: validation failed: "expected 2 array elements, got 3"'],
      ['["Branch","Empty",["Leaf",false]]', '$[2][1]: expected number, got boolean'],
      ['[]', '$[0]: validation failed: "missing array element"'],
      ['[0]', '$[0]: expected string, got number'],
      ['{}', '$: validation failed: "expected a constructor name or tagged array"'],
    ])
  roundTrip(`
(namespace model
  (import std/json :as wire)
  (export/struct/opaque (T A) [(mut id i32/T) (name A)] :derive [wire/Encode wire/Decode]))
(export/enum Item (Missing) (Found (model/T text/T)) :derive [j/Decode j/Encode])`, 'Item', [
    ['["Found",{"name":"yes","id":1}]', '["Found",{"id":1,"name":"yes"}]'],
    ['["Found",{"id":2}]', '$[1]["name"]: missing field'],
    ['["Found",{"id":false,"name":"no"}]', '$[1]["id"]: expected number, got boolean'],
  ])
  roundTrip('(export/struct Empty [] :derive [j/Encode j/Decode])', 'Empty', [
    ['{}', '{}'],
    ['{"extra":1}', '{}'],
    ['null', '$: expected object, got null'],
  ])
}

function checkEnumValues() {
  compareEmission(`
(import std/enum)
(import std/equal)
(namespace model
  (import std/enum :as e)
  (export/enum/opaque (T A) (Idle) (Busy) :derive [e/Values])
  (export/fn busy [(s (T i32/T))] bool/T (match s ((Idle) false) ((Busy) true))))
(export/enum Color (Red) (Blue) (Green) :derive [enum/Values equal/Eq])
(export/fn f [] bool/T
  (let/* [
    (first ((enum/values Color)))
    (second ((enum/values Color)))
    (others (enum/alternatives (variant Color Blue)))
    (flags ((enum/values (model/T i32/T))))]
    (do
      (array/set first 0 (variant Color Green))
      (and (= (array/length second) 3)
        (equal/same (array/get second 0) (variant Color Red))
        (equal/same (array/get second 1) (variant Color Blue))
        (equal/same (array/get second 2) (variant Color Green))
        (= (array/length others) 2)
        (equal/same (array/get others 0) (variant Color Red))
        (equal/same (array/get others 1) (variant Color Green))
        (model/busy (array/get flags 1))))))`, [[]], {standard: true, results: [1]})
  for (const [definition, diagnostic] of [
    ['(export/struct Mode [] :derive [e/Values])', "2:33: cannot derive 'e/Values' on a record"],
    ['(export/enum Mode (Off) (On i32/T) :derive [e/Values])', "2:26: cannot derive 'e/Values' because case 'On' takes a payload"],
  ]) {
    const input = `(import std/enum :as e)
${definition}
(export/fn f [] i32/T (array/length ((e/values Mode))))`
    writeFileSync(entry, input)
    assert.equal(query('', 1, {root: dir, file: 'main.dx', standard: true, kind: 'emit'}), 'main.dx:' + diagnostic)
  }
}

function checkAppliedLambdas() {
  const inferred = `
(export/struct (Mapper A B) [(seed A) (map (-> A B))])
(export/fn make [(offset i32/T)] (-> i32/T (-> i32/T))
  (lambda [x] (lambda [] (return (+ x offset)))))
(export/fn f [(n i32/T)] i32/T
  (let mapper (new Mapper n (lambda [x] (> x 0)))
    (if (apply (get mapper map) n) (apply (apply (make 2) n)) 0)))`
  const annotated = inferred
    .replace('(lambda [x] (lambda []', '(lambda [(x i32/T)] (-> i32/T) (lambda [] i32/T')
    .replace('(lambda [x]', '(lambda [(x i32/T)] bool/T')
  const bytes = compareEmission(inferred, [[40], [-1]], {results: [42, 0]})
  assert.deepEqual(query(annotated, 0, {kind: 'emit'}), bytes)

  compareEmission(`
(export/fn f [(n i32/T)] i32/T
  (let/* [
    (offset n)
    (add (lambda [x] (+ x offset)))
    (step add)
    (add true)
    (offset 2)]
    (if add (apply step offset) 0)))`, [[40], [-2], [2147483647]], {results: [42, 0, -2147483647]})
  compareEmission(`
(export/fn (invoke A B) [(f (-> A B)) (x A)] B (f x))
(export/fn f [(n i32/T)] i32/T
  (let step (lambda [x] (+ n x))
    (invoke step 2)))`, [[40], [0]], {results: [42, 2]})
  compareEmission(`
(export/fn f [(n i32/T)] i32/T
  (let/* [
    (step (lambda [x] (+ n x)))
    (run (lambda [(n i32/T)] (step n)))]
    (run 2)))`, [[40], [0]], {results: [42, 2]})
  compareEmission(`
(export/struct (Box A) [(item A)])
(export/fn f [(n i32/T)] i32/T
  (apply (lambda [({:item} (Box _)) (_ _) (y _)] (+ item y)) (new Box n) true 2))`,
    [[40], [0]], {results: [42, 2]})
  for (const [expression, diagnostic] of [
    ['(apply (lambda [x] x))', /expects 1 argument/],
    ['(apply (lambda [x x] x) 1 2)', /duplicate binding/],
    ['(apply (lambda [x] x) (trap))', /cannot infer/],
    ['(let step (lambda [x] x) (step (do (return 7) 41)))', /cannot infer/],
    ['(apply (lambda [(_ (array/T _))] 0) (array/literal _))', /cannot infer/],
    ['(let f (lambda [x] (+ x 1)) (apply f f))', /cannot infer/],
    ['(let run (lambda [f] (f f)) (run (lambda [(n i32/T)] n)))', /expects i32/],
    ['(let nested (lambda [x] (if x 1 0)) (nested (nested true)))', /expects bool/],
    ['(let twice (lambda [f x] (f (f x))) (twice (lambda [(n i32/T)] (> n 0)) 1))', /expects i32/],
    ['(let f (lambda [x] (+ x 1)) (do (f 1) (f false)))', /expects i32/],
    ['(let f (lambda [x] (+ x 1)) (let f 1 f))', /cannot infer/],
    ['(apply (as (-> bool/T i32/T) (lambda [x] 42)) 1)', /expects bool/],
  ]) {
    const input = '(export/fn f0 [] i32/T ' + expression + ')'
    assert.match(query(input, 1, {kind: 'emit', name: 'f0'}), diagnostic)
  }
}

function checkLocalProjections() {
  const bytes = compareEmission(`
(fn (project A) [(value A)] A
  (let keep (lambda [x] x)
    (if (keep true) (apply keep value) value)))
(export/fn f [(n i32/T)] i32/T
  (let/* [
    (state (array/literal _ n))
    (pick (lambda [x y] x))
    (first pick)]
    (if (first true (array/set state 0 (+ n 1)))
      (project (first (array/get state 0) (array/set state 0 0)))
      0)))`, [[41], [0], [-2]], {results: [42, 1, -1]})
  const listing = printWat(bytes)
  assert.doesNotMatch(listing, /call_ref|ref\.func/)

  compareEmission(`
(export/fn (invoke A B) [(f (-> A B)) (x A)] B (f x))
(export/fn receive [(f (-> bool/T bool/T))] (-> bool/T bool/T) f)
(export/fn f [(n i32/T)] i32/T
  (let/* [
    (keep (lambda [x] x))
    (alias keep)
    (other (lambda [(x bool/T)] x))]
    (if (and (invoke keep true)
      (ref/same (receive keep) (receive alias))
      (! (ref/same (receive keep) (receive other))))
      (invoke :x n :f alias) 0)))`, [[42], [-1]], {results: [42, -1]})

  for (const [expression, diagnostic] of [
    ['(let keep (lambda [x] x) (do (array/literal (-> bool/T bool/T) keep) (keep 1)))', /one signature/],
    ['(let keep (lambda [x] x) (do (keep true) (keep 1) (ref/same keep keep) 0))', /one signature/],
    ['(let read (lambda [x] n) (do (read true) (read 1)))', /expects bool/],
  ]) {
    const input = '(export/fn f [(n i32/T)] i32/T ' + expression + ')'
    assert.match(query(input, 1, {kind: 'emit'}), diagnostic)
  }
}

function checkProjections() {
  const base = `(export/trait Read (type Item) (read [Self] Item))
(export/fn read-int [(x i32/T)] i32/T x)
(impl Read i32/T (type Item i32/T) (read read-int))
(export/fn (fetch (T Read)) [(x T)] (type/of Read Item T) (method Read read x))
`
  compareEmission(base + `(export/fn (forward A (U (Read (Item A)))) [(x U)] A (fetch x))
(export/fn f [] i32/T (forward 42))`, [[]], {results: [42]})
  for (const [source, reason] of [
    [`(export/fn (f T) [(x T)] (type/of Read Item T) (trap))`, "5:40: 'Item' requires T to implement Read"],
    [`(export/fn f [] (type/of Read Unknown i32/T) 1)`, "5:31: unknown associated type 'Unknown'"],
    [`(export/fn f [] (type/of Read Item bool/T) 1)`, "5:31: 'Item' requires bool/T to implement Read"],
    [`(export/fn f [] (type/of Read Item) 1)`, "5:18: expected (type/of Trait Member Receiver)"],
    [`(export/fn (bad (T Read)) [(x T)] i32/T (fetch x))\n(export/fn f [] i32/T (bad 42))`, "5:41: function result expects i32/T, got (type/of Read Item T)"],
  ]) {
    const input = base + source
    checkTraitError(input, reason)
  }
  const conditional = `(export/trait Read (type Item) (read [Self] Item))
(export/trait Mark (mark [Self] bool/T))
(export/fn (take (A Mark)) [(xs (array/T A))] A (array/get xs 0))
(impl Read array/T :params [E] (type Item E) (read take))
(export/fn f [] (type/of Read Item (array/T i32/T)) 42)`
  assert.match(query(conditional, 1, {kind: 'emit'}), /requires .* to implement Read/)
}

function checkReceiverPatterns() {
  compareEmission(`
(export/struct (Box A B) [(x A) (y B)])
(export/trait Pick ((pick V) [Self V] V))
(export/fn (take A V) [(box (Box A A)) (value V)] V value)
(impl Pick (Box A A) :params [A] (pick take))
(export/fn f [(flag bool/T)] i32/T
  (let box (new Box 1 2)
    (if (method Pick pick box flag) (method Pick pick box 42) 0)))`, [[true], [false]], {results: [42, 0]})
  for (const [input, diagnostic] of [
    [`(export/struct (Box A B) [(x A) (y B)])
(export/trait First (first [Self] i32/T))
(export/fn (get-first A) [(v (Box A A))] i32/T 1)
(impl First (Box A A) :params [A] (first get-first))
(export/fn f [] i32/T (method First first (new Box 0 true)))`,
      /requires .*implement First/],
    [`(export/trait Mark (check [Self] bool/T))
(export/trait Use ((use (A Mark)) [Self A] A))
(export/fn (take B) [(x bool/T) (v B)] B v)
(impl Use bool/T (use take))
(export/fn f [] i32/T (method Use use true 1))`,
      /requires i32\/T to implement Mark/],
    [`(export/trait Mark (check [Self] bool/T))
(export/fn positive [(x i32/T)] bool/T (> x 0))
(impl Mark i32/T (check positive))
(export/trait Use ((use A) [Self A] A))
(export/fn (take (A Mark)) [(x bool/T) (v A)] A v)
(impl Use bool/T (use take))
(export/fn f [] i32/T (method Use use true 1))`,
      /'take' cannot implement 'use'.*requires 'A' to implement 'Mark'/],
    [`(export/trait Select (get-value [Self] i32/T))
(export/fn (one A) [(xs (array/T A))] i32/T 1)
(export/fn two [(xs (array/T i32/T))] i32/T 2)
(impl Select array/T (get-value one))
(impl Select (array/T i32/T) (get-value two))
(export/fn f [] i32/T (method Select get-value (array/literal _ 1)))`,
      /overlapping implementations of Select/],
    [`(export/trait Keep ((keep A) [Self A] A :default bad))
(export/fn (bad T A) [(xs T) (a A)] bool/T false)
(impl Keep bool/T)
(export/fn f [] i32/T 2)`,
      /expected result A, got bool\/T/],
    [`(export/trait Pick (type Item) (pick [Self] Item))
(export/struct (Box K V) [(key K) (value V)])
(export/fn (read V K) [(b (Box K V))] V (get b value))
(impl Pick (Box K V) :params [V K] (type Item V) (pick read))
(export/fn f [] i32/T (method Pick pick (new Box true 42)))`,
      /receiver parameters must first appear in :params order/],
  ]) {
    assert.match(query(input, 1, {kind: 'emit'}), diagnostic)
  }
}

function checkReferenceCasts() {
  const model = `
(namespace model
  (export/struct Row [(value i32/T)])
  (export/struct Other [(value i32/T)]))
(fn choose [(flag bool/T)] eq/T
  (if flag (eq/of-ref (new model/Row 42)) (eq/of-ref (new model/Other 41))))`
  compareEmission(model + `
(export/fn f [(flag bool/T)] i32/T
  (get (ref/cast model/Row (choose flag)) value))`, [[true]], {results: [42], traps: [[false]]})
  compareEmission(model + `
(export/fn f [(flag bool/T)] i32/T
  (match (choose flag)
    ((:is model/Row {value n}) n)
    ((:is model/Other {value n}) (- 0 n))
    (_ 0)))`, [[true], [false]], {results: [42, -41]})
  compareEmission(`
(fn next [(x i32/T)] i32/T (+ x 1))
(fn read [(f funcref)] i32/T
  (match f ((:is (FnRef i32/T i32/T) step) (apply step 41)) (null 0) (_ -1)))
(export/fn f [(flag bool/T)] i32/T
  (if flag (read (ref/func next)) (read (ref/null-func))))`, [[true], [false]], {results: [42, 0]})
  for (const [input, diagnostic] of [
    ['(export/struct Row []) (export/fn f [(v eq/T)] bool/T (ref/test Row v))', /invalid cast target/],
    ['(export/fn f [(v eq/T)] bool/T (ref/test (FnRef i32/T) v))', /expected a function reference/],
    ['(export/fn f [(v funcref)] bool/T (ref/test text/T v))', /expected a GC reference/],
    ['(export/fn f [(v eq/T)] bool/T (match v ((:is text/T _) true) ((i31 _) false) ((struct _) false)))', /missing case array/],
    ['(export/fn f [(v eq/T)] bool/T (match v ((array _) true) ((:is text/T _) false) (_ false)))', /unreachable match pattern/],
    ['(export/fn f [(v eq/T)] bool/T (match v ((:is text/T _) true) ((:is text/T _) false) (_ false)))', /unreachable match pattern/],
    ['(export/fn f [(v funcref)] bool/T (match v ((:is (FnRef i32/T) _) true) (null false)))', /missing case non-null/],
    ['(export/fn f [(a (array/T text/T)) (b (array/T (Nullable text/T)))] unit/T (array/copy a 0 b 0 1))', /destination of 'array\/copy' expects text\/T, got \(Nullable text\/T\)/],
    ['(export/fn f [(a (array/T arrayref)) (b (array/T structref))] unit/T (array/copy a 0 b 0 1))', /destination of 'array\/copy' expects arrayref, got structref/],
  ]) {
    assert.match(query(input, 1, {kind: 'emit'}), diagnostic)
  }
}

function checkNullableValues() {
  for (const [arms, count] of [
    ['(null 0) ((non-null _) 1)', 1],
    ['((non-null _) 1) (null 0)', 1],
    ['((non-null n) (i32/from-i31 n)) (null 0)', 1],
    ['(_ 42)', 0],
  ]) {
    const input = query(`(export/fn f [(x (Nullable i31/T))] i32/T (match x ${arms}))`, 0, {kind: 'emit'})
    const wat = printWat(input)
    assert.equal(wat.match(/\bref\.is_null\b/g)?.length ?? 0, count, wat)
  }
  compareEmission(`
(struct Row [(value i32/T)])
(export/fn f [(flag bool/T)] i32/T
  (let row (if flag (ref/nullable (new Row 42)) (ref/null Row))
    (get (ref/require-non-null row) value)))`, [[true]], {results: [42], traps: [[false]]})
  compareEmission(`
(export/fn f [(flag bool/T)] i32/T
  (let value (if flag (ref/nullable "hello") (ref/null text/T))
    (match value (null 0) ((non-null "hello") 1) ((non-null _) 2))))`, [[true], [false]], {results: [1, 0]})
  for (const [expression, diagnostic] of [
    ['(ref/null i32/T)', /expected a GC reference/],
    ['(ref/nullable (ref/null text/T))', /expected a GC reference/],
    ['(ref/require-non-null 42)', /expected a nullable reference/],
    ['(match (ref/null text/T) (null 1))', /missing case non-null/],
    ['(match (ref/null text/T) ((non-null _) 1))', /missing case null/],
    ['(match (ref/null text/T) (null 1) (null 2) (_ 3))', /unreachable match pattern/],
  ]) {
    const input = `(export/fn f [] i32/T ${expression})`
    assert.match(query(input, 1, {kind: 'emit'}), diagnostic)
  }
}

function checkNamedBlocks() {
  for (const [type, instruction] of [
    ['i64/T', /\bselect \(result i64\)/],
    ['(Nullable eq/T)', /\bselect \(result eqref\)/],
  ]) {
    const input = query(`(export/fn f [(x ${type}) (y ${type}) (b bool/T)] ${type} (select x y b))`, 0, {kind: 'emit'})
    assert.match(printWat(input), instruction)
  }
  for (const [expr, results] of [
    ['(block :out (+ 1 (block :inner (if flag (leave :out 42) 5))))', [6, 42]],
    ['(block :out i32/T (+ 1 (block :out (if flag (leave :out 7) 4))))', [5, 8]],
    ['(block :out (if (and flag (leave :out 8)) 1 2))', [2, 8]],
    ['(block :out (do (while flag (leave :out 9)) 3))', [3, 9]],
    ['(array/length (block :out (array/T i32/T) (if flag (leave :out (array/literal _ 1)) (array/literal _))))', [0, 1]],
  ]) {
    compareEmission(`(export/fn f [(flag bool/T)] i32/T ${expr})`, [[false], [true]], {results})
  }
  for (const [expr, diagnostic] of [
    ['(block :out i32/T (apply (lambda [] i32/T (leave :out 7))))', /unknown block label :out/],
    ['(block :b i32/T (block :b bool/T (leave :b 1)))', /leave :b expects bool/],
    ['(block :out i32/T (if false (leave :out 1) true))', /block :out expects i32/],
    ['(block :done (leave :done))', /expects 2 arguments/],
  ]) {
    const input = `(export/fn f [] i32/T ${expr})`
    assert.match(query(input, 1, {kind: 'emit'}), diagnostic)
  }
}

function checkSiblingInference() {
  for (const tag of ['if', 'if/likely', 'if/unlikely']) {
    for (const [a, b] of [['empty', 'full'], ['full', 'empty']]) {
      const arms = {
        empty: '(lambda [(n i32/T)] (return (array/literal _)))',
        full: '(lambda [n] (array/literal _ n))',
      }
      compareEmission(`
(export/fn f [(flag bool/T)] i32/T
  (let make (${tag} flag ${arms[a]} ${arms[b]})
    (array/length (make 42))))`, [[true], [false]], {results: a === 'empty' ? [0, 1] : [1, 0]})
    }
  }
  compareEmission(`
(fn (choose A) [(step (-> A A)) (seed A) (skip i32/T)] A (step seed))
(export/fn f [(flag bool/T)] bool/T
  (let step (lambda [n] (+ n 1))
    (choose step 41 (return flag))))`, [[true], [false]], {results: [1, 0]})
  compareEmission(`
(import std/result :as r)
(fn (choose A E) [(left (-> i32/T (r/T A E))) (right (-> i32/T (r/T A E))) (b bool/T)] (r/T A E)
  (if b (left 42) (right 0)))
(export/fn f [(flag bool/T)] i32/T
  (r/value-or (choose (lambda [n] (variant r/T Ok n)) (lambda [_] (raise false)) flag) 1))`,
  [[true], [false]], {standard: true, results: [42, 1]})
  compareEmission(`
(fn (values A) [(flag bool/T) (x A)] (array/T _)
  (if flag (return (array/literal _)) (array/literal _ x)))
(export/fn f [(b bool/T)] i32/T
  (+ (array/length (values b 1)) (array/length (values b false))))`, [[true], [false]], {results: [0, 2]})
  compareEmission(`
(export/fn f [(flag bool/T)] i32/T
  (let make (if flag
    (lambda [(n i32/T)] (array/literal _))
    (do (lambda [(unused bool/T)] unused)
      (let offset 1 (lambda [(n i32/T)] (array/literal _ (+ n offset))))))
    (array/length (make 42))))`, [[true], [false]], {results: [0, 1]})
  const prior = '(lambda [(n i32/T)] (return (array/literal _)))'
  const conflict = '(lambda [(n bool/T)] (array/literal _ n))'
  for (const choice of [
    `(if true ${prior}\r\n  ${conflict})`,
    `(select ${prior}\n  ${conflict} true)`,
    `(match true (true ${prior}) (false\n  ${conflict}))`,
    `(array/literal _ ${prior}\n  ${conflict})`,
    `(if true (let x 1 ${prior})\n  ${conflict})`,
    `(if true ${prior} (let x 1 (do x\n  ${conflict})))`,
    `(array/literal _ ${prior} (do (lambda [(v i32/T)] v) (let/* [(a 1) (b a)]\n  ${conflict})))`,
  ]) {
    const input = `(export/fn f [] i32/T (let make ${choice} 0))`
    assert.match(query(input, 1, {kind: 'emit'}), /:2:15: expected i32\/T for lambda parameter 1, got bool\/T/)
  }
  for (const [input, diagnostic] of [
    ['(export/fn f [] _ 1)', /unsupported annotation: _/],
    ['(export/fn f [] i32/T (let xs (array/literal (array/T _) (array/literal _ 1) (array/literal _ true)) 42))',
      /in array element 1, expected i32/],
    ['(export/fn f [] i32/T (let xs (array/literal (-> i32/T _) (lambda [(x bool/T)] x)) 1))',
      /expected i32.*for lambda parameter 1/],
    ['(export/fn f [] i32/T (let op (if true (lambda [n] (array/literal _)) (lambda [n] (array/literal _))) 1))',
      /cannot infer the type of lambda parameter/],
    ['(fn a [] _ (b)) (fn b [] _ (a)) (export/fn f [] i32/T (a))',
      /1:10: cannot infer the result type of 'a'\. Replace '_' with an explicit result type/],
    ['(fn a [(b bool/T)] _ (if b (return 1) true)) (export/fn f [] i32/T (a true))',
      /function result expects i32/],
  ]) {
    assert.match(query(input, 1, {kind: 'emit'}), diagnostic)
  }
  for (const [expr, results] of [
    ['(if (if b (+ 1 (return 9)) true) 42 0)', [9, 42]],
    ['(if (and b (return 9)) 1 42)', [9, 42]],
    ['(if (or b (return 9)) 42 1)', [42, 9]],
    ['(select (return 9) (trap) b)', [9, 9]],
    ['(select 42 (return 9) b)', [9, 9]],
    ['(array/get (select (array/literal _ 42) (array/literal _ 1) b) 0)', [42, 1]],
    ['(array/length (if b (do (return 9) (array/literal _ false)) (array/literal _ 1)))', [9, 1]],
    ['(array/length (if b (do (return 9) (array/literal _)) (array/literal _ 1)))', [9, 1]],
  ]) {
    compareEmission('(export/fn f [(b bool/T)] i32/T ' + expr + ')', [[true], [false]], {results})
  }
  for (const [expr, diagnostic] of [
    ['(do (return 9) (+ false 1))', /expects i32/],
    ['(select 1 2)', /expects 3 arguments/],
  ]) {
    const input = '(export/fn f [] i32/T ' + expr + ')'
    assert.match(query(input, 1, {kind: 'emit'}), diagnostic)
  }
  const identity = '(export/fn f [(x i32/T)] i32/T x)'
  const erased = compareEmission('(export/fn f [(x i32/T)] i32/T (as i32/T (as _ x)))', [[42]], {results: [42]})
  assert.deepEqual(erased, query(identity, 0, {kind: 'emit'}))
  compareEmission(`
(export/fn f [(x i32/T)] i32/T
  (let step (as (-> i32/T _) (lambda [y] (+ x y)))
    (step 1)))`, [[0], [41]], {results: [1, 42]})
  const choice = '(export/enum (Choice A B) (Left A) (Right B)) '
  const read = '(match value ((Left x) x) ((Right flag) (if flag 1 0)))'
  for (const [expr, results] of [
    ['(if b (variant Choice Left 42) (variant Choice Right true))', [42, 1]],
    ['(match b (true (variant Choice Right true)) (false (variant Choice Left 42)))', [1, 42]],
    ['(array/get (array/literal _ (variant Choice Right true) (variant Choice Left 42)) (if b 0 1))', [1, 42]],
  ]) {
    compareEmission(choice + '(export/fn f [(b bool/T)] i32/T (let value ' + expr + ' ' + read + '))',
      [[true], [false]], {results})
  }
  compareEmission(`
(export/struct (Entry A B) [(a A) (b B)])
(export/type (Reverse A B) (Entry B A))
(export/fn f [(x i32/T)] i32/T
  (let/* [
    ((entry (Reverse bool/T _)) (new {a x b true}))
    ((step (-> i32/T _)) (lambda [n] (+ n 1)))]
    (step (get entry a))))`, [[0], [41], [2147483647]], {results: [1, 42, -2147483648]})
  for (const [input, diagnostic] of [
    ['(export/fn f [] i32/T (as bool/T 1))', /ascription expects bool/],
    ['(export/fn f [] i32/T (as i32/T))', /expects 2 arguments/],
    ['(export/fn f [] i32/T (let x (as i64/T (return 42)) (+ x 1)))', /expects i32/],
    ['(export/global g i32/T (as _ 1)) (export/fn f [] i32/T 0)', /complete type/],
    ['(export/fn f [] i32/T (array/length (array/literal _ (return 1) (trap))))', /cannot infer array element/],
    [choice + '(export/fn f [] i32/T (array/length (array/literal _ (variant Choice Left 1) ' +
      '(variant Choice Right true) (variant Choice Left false))))', /expects i32/],
    ['(export/fn f [] i32/T (let (xs (array/T _)) (array/literal _) 0))', /cannot infer/],
    ['(export/fn f [] i32/T (let (xs (array/T _)) 42 0))', /cannot infer|expected/],
    ['(export/type (Lost A B) (array/T A)) (export/fn f [] i32/T ' +
      '(let (xs (Lost _ _)) (array/literal _ 42) 0))', /1:77: cannot infer '_' in the type of local 'xs'/],
  ]) {
    assert.match(query(input, 1, {kind: 'emit'}), diagnostic)
  }
}

function checkBytePatterns() {
  const bytes = compareEmission(`
(export/type Data byte-array/T)
(export/fn read [(data Data)] i32/T
  (match data
    ((:bytes _ n :rest) n)
    (_ -1)))
(export/fn f [(x i32/T)] i32/T
  (read (byte-array/repeat 255 x)))`, [[0], [1], [2], [5]], {results: [-1, -1, 255, 255]})
  const listing = printWat(bytes)
  assert.equal(listing.match(/array\.get_u/g)?.length, 1)
  const prefix = '(export/fn f [(xs byte-array/T)] i32/T (match xs '
  for (const [arms, diagnostic] of [
    ['((:bytes) 0) ((:bytes (:range 0 254) :rest) 1)', /missing case \(:bytes 255\)/],
    ['((:bytes (:or (:range 0 255) _)) 1) (_ 0)', /unreachable match pattern/],
    ['((:bytes (:or 1 (:range 2 256))) 1) (_ 0)', /byte pattern from 0 through 255/],
    ['((:bytes (:as -1 n)) n) (_ 0)', /byte pattern from 0 through 255/],
    ['((:bytes 2.5) 1) (_ 0)', /byte pattern from 0 through 255/],
    ['((:bytes :rest x y) 1) (_ 0)', /end of a byte pattern/],
    ['((:array x) x) (_ 0)', /expected an array/],
    ['((:bytes 1) 0) ((:bytes) :when false 0) ((:bytes 1) 1) (_ 0)', /unreachable match pattern/],
    ['((:bytes) 0) ((:bytes 1 :rest) 0) ((:bytes x :rest) :when false x) ' +
      '((:bytes (:or 0 (:range 2 255)) :rest) 1)', /missing case/],
  ]) {
    const input = prefix + arms + '))'
    assert.match(query(input, 1, {kind: 'emit'}), diagnostic)
  }
}

function checkGlobals() {
  const counter = `
(export/type Count i32/T)
(export/global base Count 3)
(export/global limit Count (+ 2 (* (global/get base) 4)))
(export/fn f [(n i32/T)] i32/T
  (do (global/set value (+ (global/get value) n))
    (global/get value)))
(global (mut value) Count (global/get limit))`
  const bytes = compareEmission(counter, [[2], [-1], [2147483647], [1]],
    {results: [16, 15, -2147483634, -2147483633]})
  assert.deepEqual(query(counter + '\n(global unused i32/T 42)', 0, {kind: 'emit'}), bytes)
  compareEmission(`
(export/global initial i64/T (i64/literal "9223372036854775807"))
(global (mut total) i64/T (i64/+ (global/get initial) (i64/literal "1")))
(export/fn f [(n i64/T)] i64/T
  (do (global/set total (i64/- (global/get total) n)) (global/get total)))`, [[0n], [1n], [-2n]],
    {results: [-(1n << 63n), (1n << 63n) - 1n, 1n - (1n << 63n)]})
  for (const [width, words, expected] of [
    [32, '2139095041', 2139095041],
    [64, '-2147483648 0', -(1n << 63n)],
  ]) {
    const program = init => `
(type/alias Float f${width}/T)
(export/global value f${width}/T ${init})
(export/fn f [] i${width}/T (i${width}/reinterpret-f${width} (global/get value)))`
    const plain = program(`(f${width}/from-bits ${words})`)
    const annotated = program(`(as Float (f${width}/from-bits ${words.split(' ').map(w => `(as i32/T ${w})`).join(' ')}))`)
    const bytes = compareEmission(plain, [[]], {results: [expected]})
    assert.deepEqual(query(annotated, 0, {kind: 'emit'}), bytes)
  }
  compareEmission(`
(global (mut rate) f64/T (f64/literal 0.25))
(export/fn f [(n f64/T)] f64/T
  (let previous (global/get rate) (do (global/set rate n) previous)))`, [[-0], [NaN], [0.5]], {results: [0.25, -0, NaN]})
  const {read} = textAdapter()
  compareEmission(`
(import std/text)
(namespace state
  (export/global (mut count) i32/T 1)
  (export/fn advance [] unit/T (global/set count (+ (global/get count) 1))))
(global (mut count) i32/T 9)
(export/fn f [] text/T
  (do (state/advance)
    (text/format "local=" (global/get count) ", other=" (global/get state/count) "!")))`,
    [[], []], {standard: true, read, results: ['local=9, other=2!', 'local=9, other=3!']})
  for (const [declaration, diagnostic] of [
    ['(export/global g i32/T true)', /initializer expects i32/],
    ['(export/global copy i64/T (i64/- (i64/literal "3") (global/get seed))) (export/import/global seed "host" "seed" i32/T)',
      /argument 2 of 'i64\/-' expects i64\/T, got i32\/T/],
    ['(export/global g unit/T ())', /^<stdin>:1:18: expected a scalar or reference global type$/],
    ['(export/global g i32/T (f))', /constant global initializer/],
    ['(export/global g i32/T (global/get later)) (export/global later i32/T 1)', /earlier global/],
    ['(global (mut g) i32/T 1) (export/global h i32/T (global/get g))', /mutable global/],
    ['(export/global g i32/T 1) (export/fn bad [] unit/T (global/set g 0))', /immutable global/],
    ['(global (mut g) i32/T 1) (export/fn bad [] unit/T (global/set g true))', /global\/set.*expects i32/],
    ['(export/global g f32/T (f32/from-bits (+ 1 2)))', /signed i32/],
  ]) {
    const input = declaration + ' (export/fn f [] i32/T 42)'
    assert.match(query(input, 1, {kind: 'emit'}), diagnostic)
  }
}

function checkFloatingPoint() {
  const pairs = [[-1.5, 3], [4, -2.5], [-0, 0], [NaN, 1], [Infinity, Infinity], [2.5, -Infinity]]
  for (const type of ['f32', 'f64']) {
    const literals = type === 'f32'
      ? ['"-0"', '"1.00000005960464477539062500001"', '"1e-45"', '"-1e40"']
      : ['-0.0', '0.1', '5e-324', '1.7976931348623157e308']
    // The long decimal lies just above the midpoint and would round twice through a JS number.
    const constants = type === 'f32'
      ? [-0, 1 + 2 ** -23, 2 ** -149, -Infinity]
      : [-0, 0.1, Number.MIN_VALUE, Number.MAX_VALUE]
    const unary = ['abs', 'neg', 'ceil', 'floor', 'trunc', 'nearest', 'sqrt']
    const binary = ['add', 'sub', 'mul', 'div', 'min', 'max', 'copysign']
    const tests = ['eq', 'ne', 'lt', 'gt', 'le', 'ge']
    const reference = wasmExports(`(module
      ${[...unary, ...binary, ...tests].map(op => `
        (func (export "${op}") (param ${type} ${type}) (result ${tests.includes(op) ? 'i32' : type})
          local.get 0 ${unary.includes(op) ? '' : 'local.get 1'} ${type}.${op})`).join('')}
    )`)
    const numeric = [
      ...literals.map(value => `(${type}/literal ${value})`),
      ...['abs', 'neg', 'ceil', 'floor', 'truncate', 'nearest', 'sqrt'].map(op => `(${type}/${op} x)`),
      ...['+', '-', '*', '/', 'min', 'max', 'copy-sign'].map(op => `(${type}/${op} x y)`),
    ]
    const comparisons = ['=', '!=', '<', '>', '<=', '>='].map(op => `(${type}/${op} x y)`)
    for (const [result, expressions] of [[type, numeric], ['bool', comparisons]]) {
      const arms = expressions.map((expr, i) => `(${i} ${expr})`).join(' ')
      const operations = result === 'bool' ? tests : [...unary, ...binary]
      const results = result === 'bool' ? [] : constants.flatMap(value => pairs.map(() => value))
      for (const op of operations) {
        for (const [x, y] of pairs) results.push(reference[op](x, y))
      }
      compareEmission(`(export/fn f [(n i32/T) (x ${type}/T) (y ${type}/T)] ${result}/T
  (match n ${arms} (_ (trap))))`, expressions.flatMap((_, i) => pairs.map(pair => [i, ...pair])), {results})
    }
  }
  for (const [type, arg] of [['f32', '1'], ['f32', '" 1"'], ['f32', '"01"'], ['f64', '"1"']]) {
    const input = `(export/fn f [] ${type}/T (${type}/literal ${arg}))`
    assert.match(query(input, 1, {kind: 'emit'}), /expected .*literal/)
  }
  const {read} = textAdapter()
  compareEmission(`
(import std/text :as t)
(export/struct Marker [(n i32/T)])
(export/fn show [(marker Marker)] text/T (t/format "[" (get marker n) "]"))
(impl t/Display Marker (display show))
(export/fn (render (A t/Display)) [(item A)] text/T (t/format "<" item ">"))
(export/fn f [(x f32/T) (y f64/T)] text/T
  (t/format (new Marker 42) x "/" y (render (new Marker 17))))`,
    pairs, {
      standard: true, read,
      results: ['-1.5/3', '4/-2.5', '-0/0', 'NaN/1', 'Infinity/Infinity', '2.5/-Infinity']
        .map(value => '[42]' + value + '<[17]>'),
    })
}

function checkTraitError(input, expected) {
  assert.equal(query(input, 1, {kind: 'emit'}), '<stdin>:' + expected, input)
}

function checkDefaultMethods() {
  const header = `
(export/trait Measure (read [Self] i32/T :default fallback))
(export/fn number [(n i32/T)] i32/T n)
(impl Measure i32/T (read number))
(export/fn f [(n i32/T)] i32/T (method Measure read n))`
  compareEmission(header + '\n(export/fn (fallback T) [(x T)] i32/T 0)', [[42], [-1]], {results: [42, -1]})
  for (const [definition, reason] of [
    ['', "unknown function"],
    ['(export/fn fallback [(n i32/T)] i32/T n)', "expected 1 type parameter, got 0"],
    ['(export/trait Other (type Item)) (export/fn (fallback (T Other)) [(x T)] i32/T 0)', "trait 'Measure' does not imply required bound 'Other'"],
    ['(export/fn (fallback T) [(x T)] bool/T true)', "expected result i32/T, got bool/T"],
    ['(export/fn (fallback Receiver) [(x i32/T)] i32/T x)', "expected receiver Receiver, got i32/T"],
    ['(export/fn (fallback T) [(x T) (y T)] i32/T 0)', "expected 1 parameter, got 2"],
  ]) {
    const input = header + '\n' + definition
    checkTraitError(input, "2:51: 'fallback' cannot implement 'read' of trait 'Measure': " + reason)
  }

  const missing = header.replace('(read number)', '').replace(' :default fallback', '')
  assert.match(query(missing, 1, {kind: 'emit'}), /missing method 'read'/)

  const ambiguous = `
(export/trait Left (read [Self] i32/T))
(export/trait Right (read [Self] i32/T))
(export/trait Both :extends Left Right)
(export/fn (value (T Both)) [(x T)] i32/T (method Both read x))
(export/fn f [] i32/T 0)`
  checkTraitError(ambiguous, "5:56: method 'read' is ambiguous in trait 'Both'")
}

function checkMethodTargets() {
  compareEmission(`
(export/type Row (array/T i32/T))
(export/trait Read (read [Self] i32/T))
(export/fn size [(x Row)] i32/T (array/length x))
(impl Read Row (read size))
(export/fn f [] i32/T (method Read read (array/literal _ 1 2 3)))`, [[]], {results: [3]})
  const base = `(export/trait Read (read [Self] i32/T))
(export/fn f [] i32/T 42)
(impl Read i32/T (read target))`
  for (const [target, reason] of [
    ['', "unknown function"],
    ['(export/fn target [] i32/T 1)', "expected 1 parameter, got 0"],
    ['(export/fn target [(x i32/T)] bool/T true)', "expected result i32/T, got bool/T"],
    ['(export/fn target [(x bool/T)] i32/T 42)', "expected receiver i32/T, got bool/T"],
    ['(export/fn (target T) [(x T)] i32/T 42)', "expected 0 type parameters, got 1"],
  ]) {
    const input = base + '\n' + target
    checkTraitError(input, "3:24: 'target' cannot implement 'read' of trait 'Read': " + reason)
  }
  for (const target of [
    '(fn target [(n i32/T)] _ n)',
    '(export/fn target [(n i32/T :default 7)] i32/T n)',
  ]) {
    compareEmission(base.replace('42', '(method Read read 42)') + '\n' + target, [[]], {results: [42]})
  }
}

function checkParentRequirements() {
  const traits = `(export/trait Read (read [Self] i32/T))
(export/trait Access :extends Read)
(export/fn f [] i32/T 42)`
  const child = '(impl Access i32/T)'
  const parent = '(impl Read i32/T (read identity)) (export/fn identity [(x i32/T)] i32/T x)'
  for (const order of [[child, parent], [parent, child]]) {
    compareEmission([traits, ...order].join('\n'), [[]], {results: [42]})
  }
  for (const [declaration, reason] of [
    [child, "4:7: 'Access' requires i32/T to implement Read"],
    [`(export/struct (Box A) [(value A)])
(impl Access Box)
(export/fn (read-box (X Read)) [(box (Box X))] i32/T 0)
(impl Read Box (read read-box))`, "5:7: 'Access' requires A to implement Read\n  required by Read for Box"],
  ]) {
    const input = traits + '\n' + declaration
    checkTraitError(input, reason)
  }
}

function checkFactoryBranches() {
  const factory = `(export/enum (E A B) (Good A) (Bad B))
(export/type (R B A) (E A B))
(export/fn (bad A B) [(b B)] (R B A) (variant _ Bad b))
(export/fn (good A B) [(a A)] (E A B) (variant _ Good a))`
  for (const [arms, results] of [
    ['(if flag (bad false) (good 42))', [42, 0]],
    ['(match flag (true (good 42)) (_ (bad false)))', [0, 42]],
    ['(select (bad false) (good 42) flag)', [42, 0]],
  ]) {
    compareEmission(`${factory}
(export/fn f [(flag bool/T)] i32/T
  (let x ${arms}
    (match x ((Good n) n) ((Bad _) 0))))`, [[0], [1]], {results})
  }
}

function checkTraitDeclarations() {
  compareEmission(`
(export/trait A (type Item))
(export/trait C :extends A (type Item) (read [Self] Item))
(impl A i32/T (type Item bool/T))
(impl C i32/T (type Item i32/T) (read identity))
(export/fn identity [(x i32/T)] i32/T x)
(export/fn f [] i32/T (method C read 42))`, [[]], {results: [42]})
  compareEmission(`
(export/trait Child :extends Parent ((map A) [Self (-> Item A)] A) (create [] Self :static))
(export/trait Parent (type Item))
(export/fn f [] i32/T 42)`, [[]], {results: [42]})
  for (const [decl, diagnostic] of [
    ['(export/trait Read (read [Self] Missing))', /unknown type 'Missing'/],
    ['(export/trait Read (read [i32/T] Self))', /expected a Self receiver/],
    ['(export/trait Read (read [Self] Self) ((read A) [Self A] A))', /duplicate method 'read'/],
    ['(export/trait A :extends B) (export/trait B :extends A)', /cyclic trait requirement/],
    ['(export/trait Read (type Self))', /invalid associated type 'Self'/],
    ['(export/trait Empty)', /expected a trait member or parent/],
    ['(export/trait A (type Item)) (export/trait B (type Item)) (export/trait C :extends A B (read [Self] Item))', /ambiguous associated type 'Item'/],
  ]) {
    const input = decl + '\n(export/fn f [] i32/T 42)'
    assert.match(query(input, 1, {kind: 'emit'}), diagnostic, input)
  }
}

function checkUnusedImplementations() {
  checkTraitDeclarations()
  checkParentRequirements()
  checkMethodTargets()
  const prefix = `(export/struct (Box K V) [(key K) (value V)])
(export/trait Read (type Item))
(export/fn f [] i32/T 42)`
  const generic = '(impl Read (Box A A) :params [A] (type Item A))'
  for (const [other, conflict] of [
    ['(impl Read (Box X (array/T X)) :params [X] (type Item X))', false],
    ['(impl Read (Box X (array/T Y)) :params [X Y] (type Item X))', true],
  ]) {
    for (const pair of [[generic, other], [other, generic]]) {
      const input = [prefix, ...pair].join('\n')
      if (conflict) {
        assert.match(query(input, 1, {kind: 'emit'}), /:5:12: overlapping implementations of Read/)
      } else {
        compareEmission(input, [[]], {results: [42]})
      }
    }
  }
}

function checkAssociatedTypes() {
  // The receiver supplies the callback input after both occurrences of E agree.
  const deferred = `(export/trait Source (type Item) (read [Self] Item))
(export/fn inc [(x i32/T)] i32/T (+ x 1))
(export/fn get-step [(x i32/T)] (-> i32/T i32/T) inc)
(impl Source i32/T (type Item (-> i32/T i32/T)) (read get-step))
(export/fn (pick E (T (Source (Item (-> E E))))) [(use (-> (-> E E) i32/T)) (x T)] i32/T
  (use (method Source read x)))
(export/fn f [] i32/T (pick (lambda [step] (step 41)) 0))`
  compareEmission(deferred, [[]], {results: [42]})
  const conflict = deferred.replace('i32/T (+ x 1)', 'bool/T (> x 1)').replaceAll('(-> i32/T i32/T)', '(-> i32/T bool/T)')
  assert.equal(query(conflict, 1, {kind: 'emit'}),
    "<stdin>:7:24: expected 'Item' of 'Source' to be (-> E E), got (-> i32/T bool/T)")
  const base = `(export/trait Source (type Item) (read [Self] Item))
(export/fn first [(x i32/T)] i32/T x)
(impl Source i32/T (type Item i32/T) (read first))
(export/fn (read-value E (T (Source (Item E)))) [(x T)] E (method Source read x))
(export/fn f [] i32/T (read-value 42))`
  compareEmission(base, [[]], {results: [42]})
  const generic = `(export/trait Source (type Item) (read [Self] Item))
(export/fn (first A) [(xs (array/T A))] A (array/get xs 0))
(impl Source array/T :params [A] (type Item A) (read first))
(export/fn (read-value E (T (Source (Item E)))) [(x T)] E (method Source read x))
(export/fn (forward E (T (Source (Item E)))) [(x T)] E (read-value x))
(export/fn (map-item E (T (Source (Item E)))) [(xs T) (op (-> E E))] E
  (apply op (method Source read xs)))`
  for (const call of ['read-value', '(read-value _ _)', '(read-value i32/T _)', 'forward']) {
    compareEmission(generic + `
(export/fn f [] i32/T (let n (${call} (array/literal i32/T 41)) (+ n 1)))`, [[]], {results: [42]})
  }
  compareEmission(generic + `
(export/fn f [] i32/T
  (let n (map-item (array/literal i32/T 41) (lambda [x] (+ x 1))) n))`, [[]], {results: [42]})
  compareEmission(generic + `
(export/fn (factory E (T (Source (Item E)))) [(op (-> E E))] T (trap))
(export/fn f [] (array/T i32/T) (factory (lambda [x] (+ x 1))))`, [], {results: [], traps: [[]]})
  const lookup = `(import std/lookup)
(import std/map)
(export/fn f [(key i32/T)] bool/T
  (let items ((map/create i32/T bool/T))
    (do (map/put items 1 true)
      (match (lookup/get items key)
        ((Some value) value)
        ((None) false)))))`
  compareEmission(lookup, [[0], [1]], {standard: true, results: [0, 1]})
  const method = `(export/trait Write (type Item) (send [Self Item] Item))
(impl Write i32/T (type Item bool/T) (send send))
(export/fn send [(n i32/T) (b bool/T)] bool/T b)
(export/fn f [] bool/T (method Write send 0 true))`
  compareEmission(method, [[]], {results: [1]})
  assert.match(query(method.replace('send 0 true', 'send 0 1'), 1, {kind: 'emit'}), /expects bool\/T, got i32\/T/)
  assert.match(query(method.replace('(b bool/T)] bool/T b', '(b i32/T)] bool/T true'), 1,
    {kind: 'emit'}), /'send' cannot implement 'send'.*expected parameter 2 of type bool\/T, got i32\/T/)
  const negative = [
    ['(type Item i32/T) ', '', "3:2: missing definition of associated type 'Item'"],
    ['(type Item i32/T)', '(type Item i32/T) (type Item bool/T)', "3:44: duplicate definition of associated type 'Item'"],
    ['(type Item i32/T)', '(type Other i32/T)', "3:26: unknown associated type 'Other'"],
    ['(type Item)', '(type Item) (type Item)', "1:40: duplicate associated type 'Item'"],
    ['(read-value 42)', '((read-value bool/T _) 42)', "5:25: expected 'Item' of 'Source' to be bool/T, got i32/T"],
    ['(Item E)', '(Item E) (Item E)', "4:47: duplicate constraint on associated type 'Item'"],
    ['(Item E)', '(Other E)', "4:38: unknown associated type 'Other'"],
    ['(Item E)', '(Item T)', "4:43: associated type constraint requires an earlier type parameter"],
  ]
  for (const [from, to, reason] of negative) {
    const input = base.replace(from, to)
    checkTraitError(input, reason)
  }
  const ambiguous = base + '\n(impl Source i32/T (type Item i32/T) (read first))'
  assert.match(query(ambiguous, 1, {kind: 'emit'}), /overlapping implementations of Source/)
}

function checkContinuations() {
  const file = join(work, 'continuation.wasm')
  const flags = [...features, '-W', 'stack-switching=y']
  let crossCompiled = 0
  // A continuation can participate in the same recursive group as its callback and a record.
  // Validate this layout even on engines that cannot run stack switching with GC allocation.
  const recursive = query(`(export/struct Node [(next (Nullable (cont/T Node i32/T)))])
(fn step [(node Node)] i32/T 42)
(export/fn f [] i32/T
  (let k (cont/new (ref/func step))
    (cont/resume k (new Node (ref/nullable k)))))`, 0, {kind: 'emit'})
  writeFileSync(file, recursive)
  validateWithWasmtime(file, recursive)
  validateWasm(recursive, 'stack-switching')

  function run(input, trap, modules = {}) {
    for (const [name, source] of Object.entries(modules)) {
      writeFileSync(join(dir, name + '.dx'), source, {flag: 'wx'})
    }
    writeFileSync(entry, input)
    const bytes = query('', 0, {kind: 'emit', name: 'f', standard: true, root: dir, file: 'main.dx'})
    for (const name of Object.keys(modules)) rmSync(join(dir, name + '.dx'))
    validateWasm(bytes, 'stack-switching')
    writeFileSync(file, bytes)
    const result = spawnSync('wasmtime', ['run', ...flags, '--invoke', 'f', file], {encoding: 'utf8'})
    // Wasmtime 48 on ARM64 can compile these modules for x86-64 even when it cannot run them.
    if (process.arch === 'arm64' && result.status === 1 && !result.stdout &&
        result.stderr.trim() === 'Error: the wasm_stack_switching feature is not supported on this compiler configuration') {
      execFileSync('wasmtime', ['compile', ...flags, '--target', 'x86_64-unknown-linux-gnu',
        '-o', file + '.cwasm', file], {stdio: 'pipe'})
      crossCompiled++
    } else if (trap) {
      assert.notEqual(result.status, 0)
      assert.match(result.stderr, trap)
    } else {
      assert.equal(result.status, 0, result.stderr)
      assert.equal(result.stdout.trim(), '42')
    }
    return bytes
  }
  run(`(import std/option :as o)
(fn classify [(v eq/T)] i32/T
  (match v
    ((:is (o/T (FnRef bool/T i32/T)) _) 1)
    ((:is (o/T (FnRef i32/T bool/T)) _) 2)
    ((:is (o/T (-> i32/T bool/T)) _) 3)
    ((:is (o/T (cont/T i32/T bool/T)) _) 4)
    (_ 0)))
(export/fn f [] i32/T
  (+ (* 10 (classify (eq/of-ref (variant (o/T (cont/T i32/T bool/T)) None))))
    (classify (eq/of-ref (variant (o/T (FnRef i32/T bool/T)) None)))))`)
  const pass = query(`(export/import/fn pass "host" "pass" [(cont/T i32/T i32/T)] (Nullable (cont/T i32/T i32/T)))
(export/fn f [(k (cont/T i32/T i32/T))] i32/T (cont/resume (pass k) 42))`, 0, {kind: 'emit'})
  validateWasm(pass, 'stack-switching')
  assert.match(printWat(pass),
    /"host" "pass".*\(param \(ref (\d+)\)\) \(result \(ref null \1\)\)/)
  run(`(import std/cont :as c)
(fn (prefix A B R) [(k (c/T A B R)) (a A)] (c/T B R) (c/bind k a))
(fn (run A) [(k (c/T A A)) (x A)] A (c/resume k x))
(fn pick [(keep bool/T) (x i64/T)] i64/T (if keep x (i64/literal "0")))
(export/fn f [] i32/T
  (i64/low-bits (run (prefix (c/new (ref/func pick)) true) (i64/literal "42"))))`)
  run(`(import dialog :as d)
(export/fn f [] i32/T
  (cont/resume (cont/new (ref/func d/start))
    (:on d/ask [n k] (cont/resume k (i64/from-i32 n)))))`, undefined, {
    dialog: `(export/type Reply i64/T)
(export/tag ask [i32/T] Reply)
(fn (work A) [(value A)] A (do (cont/suspend ask 1) value))
(export/fn start [] i32/T (work 42))`,
  })
  run(`(import worker)
(import events :as e)
(export/fn f [] i32/T
  (cont/resume (cont/new (ref/func worker/work)) (:on e/move :switch)))`, undefined, {
    events: '(export/tag move [] i32/T)',
    worker: `(import events :as ev)
(import std/cont :as c)
(fn peer [(rest (c/T i64/T i32/T))] i32/T (c/resume rest (i64/literal "42")))
(export/fn work [] i32/T (i64/low-bits (c/switch (c/new (ref/func peer)) ev/move)))`,
  })
  const transfer = `(import std/pair)
(export/tag move [] i32/T)
(fn peer [(back (cont/T i64/T bool/T i32/T i32/T))] i32/T
  (cont/resume back (i64/literal "30") true 12))`
  const reply = '(cont/switch (cont/new (ref/func peer)) move)'
  for (const [pattern, result, drops] of [
    ['[a [flag b]]', '(if flag (+ (i64/low-bits a) b) 0)', 0],
    ['[_ _]', '42', 3],
    ['[a _]', '(+ (i64/low-bits a) 12)', 2],
  ]) {
    const bytes = run(`${transfer}
(fn work [] i32/T (let ${pattern} ${reply} ${result}))
(export/fn f [] i32/T (cont/resume (cont/new (ref/func work)) (:on move :switch)))`)
    const wat = printWat(bytes)
    assert.doesNotMatch(wat, /struct\.(new|get)/)
    assert.equal(wat.match(/\bswitch \d+/g)?.length, 1)
    assert.equal(wat.match(/\bdrop\b/g)?.length ?? 0, drops)
  }
  for (const [type, expression, pairs] of [
    ['(pair/T bool/T i32/T)', `(let [_ tail] ${reply} tail)`, 1],
    ['(pair/T i64/T (pair/T bool/T i32/T))', reply, 2],
  ]) {
    writeFileSync(entry, `${transfer}\n(export/fn f [] ${type} ${expression})`)
    const bytes = query('', 0, {kind: 'emit', standard: true, root: dir, file: 'main.dx'})
    validateWasm(bytes, 'stack-switching')
    const wat = printWat(bytes)
    assert.equal(wat.match(/struct\.new/g)?.length, pairs)
    assert.doesNotMatch(wat, /struct\.get/)
  }
  // The switch clause takes no depth and the first matching handler wins.
  const forwarded = run(`(export/tag first [])
(export/tag second [])
(export/tag hand [] i32/T)
(fn work [] i32/T (do (cont/suspend first) 42))
(export/fn f [] i32/T
  (let next (block :done (cont/T i32/T)
    (do
      (block :skip (cont/T i32/T)
        (do (cont/resume (cont/new (ref/func work))
          (:on hand :switch)
          (:on first [k] (leave :done k))
          (:on second [k] (leave :skip k))
          (:on first [k] (leave :skip k))) (trap)))
      (trap)))
    (cont/resume next)))`)
  assert.match(printWat(forwarded), /\(on \d+ switch\) \(on \d+ 1\b.*\(on \d+ 0\b.*\(on \d+ 0\b/)
  // An outer continuation with the same signature still needs the handler body.
  run(`(export/tag pause [])
(fn other [] i32/T 42)
(fn work [] i32/T (do (cont/suspend pause) 0))
(export/fn f [] i32/T
  (let saved (cont/new (ref/func other))
    (let next (block :done (cont/T i32/T)
      (do (cont/resume (cont/new (ref/func work))
        (:on pause [_] (leave :done saved))) (trap)))
      (cont/resume next))))`)
  const namedReplies = run(`(import std/pair)
(export/fn/type Request (FnRef i32/T [i32/T i64/T]))
(export/tag ask :wasm/type Request)

(fn worker [] i32/T
  (let [n extra] (cont/suspend ask 40)
    (+ n (i64/low-bits extra))))

(export/fn f [] i32/T
  (cont/resume (cont/new (ref/func worker))
    (:on ask [n rest] (cont/resume rest n (i64/literal "2")))))`)
  assert.doesNotMatch(printWat(namedReplies), /struct\.(new|get)/)
  const suspended = run(`(import std/pair)
(export/tag ask [i32/T] [i32/T i64/T i32/T])
(fn work [] i32/T (let [first _] (cont/suspend ask 40) first))
(export/fn f [] i32/T
  (cont/resume (cont/new (ref/func work))
    (:on ask [n rest] (cont/resume rest (+ n 2) (i64/literal "7") 8))))`)
  assert.doesNotMatch(printWat(suspended), /struct\.(new|get)/)
  // The last reply can itself be a pair reference rather than two more native slots.
  run(`(import std/pair)
(export/tag ask [] [i32/T (pair/T i32/T i32/T)])
(fn work [(value (pair/T i32/T i32/T))] i32/T
  (let [n existing] (cont/suspend ask)
    (if (ref/same existing value) n 0)))
(export/fn f [] i32/T
  (let value (pair/make 1 2)
    (cont/resume (cont/new (ref/func work)) value
      (:on ask [k] (cont/resume k 42 value)))))`)
  const resumed = run(`(import std/pair)
(fn work [] (pair/T i32/T (pair/T i64/T i32/T))
  (pair/make 42 (pair/make (i64/literal "7") 8)))
(export/fn f [] i32/T (let [first _] (cont/resume (cont/new (ref/values work))) first))`)
  assert.doesNotMatch(printWat(resumed), /struct\.(new|get)/)
  const imported = query(`(export/import/tag ask "worker" "ask" [i32/T] i64/T)
(export/fn f [] i64/T (cont/suspend ask 42))`, 0, {kind: 'emit'})
  validateWasm(imported, 'stack-switching')
  assert.match(printWat(imported),
    /\(import "worker" "ask" \(tag/)
  // Wasmtime 48 cannot execute a switch that replies with a typed function reference.
  const typed = query(`(export/tag handoff [] i32/T)
(fn answer [] i32/T 42)
(fn peer [(back (cont/T (FnRef i32/T) i32/T))] i32/T
  (cont/resume back (ref/func answer)))
(fn work [] i32/T (apply (cont/switch (cont/new (ref/func peer)) handoff)))
(export/fn f [] i32/T
  (cont/resume (cont/new (ref/func work)) (:on handoff :switch)))`, 0, {kind: 'emit'})
  validateWasm(typed, 'stack-switching')
  run(`(import std/pair)
(export/tag handoff [] i32/T)
(fn peer [(back (cont/T i32/T i64/T i32/T))] i32/T
  (cont/resume back 40 (i64/literal "2")))
(fn work [] i32/T
  (let [x y] (cont/switch (cont/new (ref/func peer)) handoff)
    (+ x (i64/low-bits y))))
(export/fn f [] i32/T
  (cont/resume (cont/new (ref/func work)) (:on handoff :switch)))`)
  run(`(export/tag handoff [] i32/T)
(fn peer [(back (cont/T i64/T i32/T))] i32/T
  (cont/resume back (i64/literal "40")))
(fn work [] i32/T
  (+ 2 (i64/low-bits (cont/switch (cont/new (ref/func peer)) handoff))))
(export/fn f [] i32/T
  (cont/resume (cont/new (ref/func work)) (:on handoff :switch)))`)
  run(`(export/tag handoff [] i32/T)
(export/tag pause [i32/T])
(fn peer [(n i32/T) (back (cont/T i32/T))] i32/T n)
(fn work [] i32/T
  (do (cont/switch (cont/new (ref/func peer)) handoff 42) (trap)))
(export/fn f [] i32/T
  (cont/resume (cont/new (ref/func work))
    (:on pause [_ _] (trap))
    (:on handoff :switch)))`)
  run(`(export/tag handoff [] i32/T)
(export/tag pause [i32/T])
(fn work [] i32/T (do (cont/suspend pause 42) (trap)))
(export/fn f [] i32/T
  (cont/resume (cont/new (ref/func work))
    (:on handoff :switch)
    (:on pause [value _] value)))`)
  run(`(export/tag pause [])
(fn work [] i32/T (do (cont/suspend pause) 0))
(export/fn f [] i32/T
  (cont/resume (cont/new (ref/func work))
    (:on pause [rest] (cont/resume-throw-ref rest (ref/null exception)))))`, /null/i)
  run(`(export/tag pause [])
(export/tag failed [i32/T])
(export/tag again [i32/T])
(fn work [] i32/T
  (try (do (cont/suspend pause) 0)
    (catch failed [code] (do (cont/suspend again code) 2))))
(export/fn f [] i32/T
  (cont/resume (cont/new (ref/func work))
    (:on pause [rest]
      (cont/resume-throw rest failed 40
        (:on again [n next] (+ n (cont/resume next)))))))`)
  run(`(export/tag event [i32/T])
(fn work [] i32/T (do (cont/suspend event 42) (trap)))
(export/fn f [] i32/T
  (cont/resume (cont/new (ref/func work))
    (:on event [value _] (return value))))`)
  run(`(export/fn/type Task (FnRef i32/T))
(export/cont/type Job Task)
(export/trait Read (value [Self] i32/T))
(fn work [] i32/T :wasm/type Task 21)
(fn job [] Job (cont/new (ref/func work)))
(fn invoke [(t Task)] i32/T (apply t))
(fn finish [(k Job)] i32/T (cont/resume k))
(impl Read Task (value invoke))
(impl Read Job (value finish))
(fn (read (T Read)) [(x T)] i32/T (method Read value x))
(export/fn f [] i32/T (+ (read (ref/func work)) (read (job))))`)
  // A named continuation can be final even when its callback is open.
  const finalJob = run(`(fn/type Step (FnRef i32/T) :wasm/open)
(cont/type Job Step)
(fn work [] i32/T :wasm/type Step 42)
(fn make [] Job (cont/new (ref/func work)))
(export/fn f [] i32/T (cont/resume (make)))`)
  const finalJobWat = printWat(finalJob)
  assert.match(finalJobWat, /\(sub \(func /)
  assert.doesNotMatch(finalJobWat, /\(sub \(cont /)

  // Selecting only the child retains its unused parent through the heap layout.
  const childJob = run(`(cont/type Root (FnRef i32/T i32/T) :wasm/open)
(cont/type Child (FnRef i32/T i32/T) :wasm/parent Root)
(fn inc [(n i32/T)] i32/T (+ n 1))
(export/fn f [] i32/T (cont/resume (as Child (cont/new (ref/func inc))) 41))`)
  assert.match(printWat(childJob), /\(sub \(cont (\d+)\)\)[\s\S]*\(sub final \d+ \(cont \1\)\)/)

  // Both the callback and the continuation have a declared parent in another module.
  run(`(import jobs)
(fn/type Step (FnRef non-null-funcref (FnRef [])) :wasm/parent jobs/Op)
(cont/type Child Step :wasm/parent jobs/Root)
(fn marker [] unit/T ())
(fn work [(f non-null-funcref)] (FnRef []) :wasm/type Step (ref/values marker))
(fn make [] Child (cont/new (ref/func work)))
(export/fn f [] i32/T
  (let job (as jobs/Root (make))
    (if (ref/test (FnRef []) (cont/resume job (ref/values marker))) 42 0)))`, null, {
    jobs: `(export/fn/type Op (FnRef (FnRef []) non-null-funcref) :wasm/open)
(export/cont/type Root Op :wasm/open)`
  })

  // Each returned continuation refers back to the callback that constructs it.
  run(`(fn/type Head (FnRef Parent) :wasm/open)
(fn/type Step (FnRef Child) :wasm/parent Head)
(cont/type Parent Head :wasm/open)
(cont/type Child Step :wasm/parent Parent)
(wasm/rec [Head Step Parent Child])
(fn next [] Child :wasm/type Step (cont/new (ref/func next)))
(fn rebind [(k Child)] Parent (cont/bind k))
(export/fn f [] i32/T
  (let job (cont/resume (rebind (next)))
    (if (ref/is-null (ref/nullable job)) 0 42)))`)

  // The destination supplies the remaining generic argument and must stay open across a call.
  const boundJob = run(`(import std/pair)
(cont/type Job (FnRef i32/T [i32/T i32/T]) :wasm/open)
(fn (both A B) [(a A) (b B)] (pair/T A B)
  (pair/make a b))
(fn prepare [] Job
  (cont/bind (cont/new (ref/values both)) 40))
(export/fn f [] i32/T
  (let [x y] (cont/resume (prepare) 2)
    (+ x y)))`)
  assert.match(printWat(boundJob), /\(sub \(cont \d+\)\)/)
  // Factory returns a reference to a declaration inside its signature.
  // Restore the result slots before destructuring, handling a suspension or injecting an exception.
  run(`(import std/pair)
(cont/type K (FnRef [i32/T i32/T]))
(fn/type Factory (FnRef K))
(fn work [] (pair/T i32/T i32/T) (pair/make 2 40))
(fn make [] K :wasm/type Factory (cont/new (ref/values work)))
(fn consume [(new-job Factory)] i32/T
  (let [a b] (cont/resume (apply new-job)) (+ a b)))
(export/fn f [] i32/T (consume (ref/func make)))`)
  run(`(export/tag ask [])
(cont/type K (FnRef i32/T) :wasm/open)
(fn/type Factory (FnRef K))
(fn work [] i32/T (do (cont/suspend ask) 42))
(fn make [] K :wasm/type Factory (cont/new (ref/func work)))
(fn consume [(new-job Factory)] i32/T
  (cont/resume (apply new-job) (:on ask [(rest K)] (cont/resume rest))))
(export/fn f [] i32/T (consume (ref/func make)))`)
  run(`(import std/pair)
(export/tag pause [])
(export/tag fail [i32/T])
(cont/type K (FnRef [i32/T i32/T]))
(fn/type Factory (FnRef (Nullable K)))
(fn work [] (pair/T i32/T i32/T)
  (try (do (cont/suspend pause) (trap))
    (catch fail [x] (pair/make x 2))))
(fn make [] (Nullable K) :wasm/type Factory
  (do (cont/resume (cont/new (ref/values work))
    (:on pause [(rest K)] (return (ref/nullable rest)))) (trap)))
(fn consume [(new-job Factory)] i32/T
  (let [a b] (cont/resume-throw (apply new-job) fail 40) (+ a b)))
(export/fn f [] i32/T (consume (ref/func make)))`)
  run(`(fn/type Step (FnRef (Nullable K) i32/T))
(cont/type K Step :wasm/open)
(wasm/rec [Step K])
(fn work [(next (Nullable K))] i32/T :wasm/type Step
  (match next (null 40) ((non-null k) (+ 2 (cont/resume k (ref/null K))))))
(fn make [] K (cont/new (ref/func work)))
(export/fn f [] i32/T (cont/resume (make) (ref/nullable (make))))`)

  // The handler receives a non-null continuation whose argument is narrower than the tag reply.
  run(`(export/tag ask [] non-null-funcref)
(global (mut seen) i32/T 0)
(export/type Back (cont/T (FnRef []) []))
(fn put [] unit/T (global/set seen 42))
(fn work [] unit/T (apply (ref/cast (FnRef []) (cont/suspend ask))))
(fn capture [] Back
  (do
    (cont/resume (cont/new (ref/values work))
      (:on ask [(rest Back)] (return rest)))
    (trap)))
(export/fn f [] i32/T
  (do (cont/resume (capture) (ref/values put)) (global/get seen)))`)
  run(`(export/tag ask [] non-null-funcref)
(fn answer [] i32/T 42)
(fn work [] (FnRef i32/T) (ref/cast (FnRef i32/T) (cont/suspend ask)))
(export/fn f [] i32/T
  (apply (cont/resume (cont/new (ref/func work))
    (:on ask [(k (cont/T (FnRef i32/T) non-null-funcref))]
      (ref/cast (FnRef i32/T) (cont/resume k (ref/func answer)))))))`)
  run(`(global (mut n) i32/T 0)
(export/tag event [i32/T])
(fn work [] unit/T (cont/suspend event 42))
(export/fn f [] i32/T
  (do
    (cont/resume (cont/new (ref/values work))
      (:on event [value rest] (do (global/set n value) (cont/resume rest))))
    (global/get n)))`)
  run(`(export/tag pause [])
(export/tag failed [i32/T])
(fn work [] i32/T
  (try (do (cont/suspend pause) 0) (catch failed [code] code)))
(export/fn f [] i32/T
  (cont/resume (cont/new (ref/func work))
    (:on pause [rest] (cont/resume-throw rest failed 42))))`)
  run(`(export/tag pause [])
(export/tag failed [i32/T])
(fn work [] i32/T
  (try (do (cont/suspend pause) 0) (catch failed [code] code)))
(export/fn f [] i32/T
  (cont/resume (cont/new (ref/func work))
    (:on pause [rest]
      (try (throw failed 42) (catch/ref failed [_ e] (cont/resume-throw-ref rest e))))))`)
  run(`(export/tag yield [i32/T])
(fn work [] i32/T
  (do (cont/suspend yield 40) 2))
(export/fn f [] i32/T
  (cont/resume (cont/new (ref/func work))
    (:on yield [n rest] (+ n (cont/resume rest)))))`)
  run(`(export/tag skip [])
(export/tag ask [i32/T] i32/T)
(fn work [] i32/T (cont/suspend ask 40))
(export/fn f [] i32/T
  (cont/resume (cont/new (ref/func work))
    (:on skip [_] (trap))
    (:on ask [n rest] (cont/resume rest (+ n 2)))
    (:on ask [_ _] (trap))))`)
  run(`(import std/pair)
(export/tag ask [i32/T] [i64/T i32/T])
(fn work [] i32/T
  (let [x y] (cont/suspend ask 40)
    (- (i64/low-bits x) y)))
(export/fn f [] i32/T
  (cont/resume (cont/new (ref/func work))
    (:on ask [n rest] (cont/resume rest (i64/from-i32 (+ n 4)) 2))))`)
  run(`(fn (id A) [(x A)] A x)
(export/fn f [] i32/T (cont/resume (cont/new (ref/func id)) 42))`)
  run(`(import std/cont :as c)
(export/tag ask [i32/T] i32/T)
(fn (choose A) [(first A) (second A)] A
  (if (= (c/suspend ask 40) 42) second first))
(export/fn f [] i32/T
  (let pending (c/bind (c/new (ref/func choose)) 0)
    (c/resume pending 42
      (:on ask [n rest] (c/resume rest (+ n 2))))))`)
  run(`(import std/pair)
(fn (both A B) [(x A) (y B)] (pair/T A B)
  (pair/make x y))
(fn begin-job [] (cont/T i64/T [i32/T i64/T])
  (cont/bind (cont/new (ref/values both)) 40))
(export/fn f [] i32/T
  (let [x y] (cont/resume (begin-job) (i64/literal "2"))
    (+ x (i64/low-bits y))))`)
  run(`(import std/pair)
(fn answer [] i32/T 40)
(fn (both A) [(n A) (f non-null-funcref)] (pair/T (FnRef i32/T) A)
  (pair/make (ref/cast (FnRef i32/T) f) n))
(fn prepare [] (cont/T (FnRef i32/T) [non-null-funcref i32/T])
  (cont/bind (cont/new (ref/values both)) 2))
(export/fn f [] i32/T
  (let [callback n] (cont/resume (prepare) (ref/func answer))
    (+ (apply (ref/cast (FnRef i32/T) callback)) n)))`)
  run(`(fn (id A) [(x A)] A x)
(fn make [] (cont/T i32/T i32/T)
  (cont/bind (cont/new (ref/nullable (ref/func id)))))
(export/fn f [] i32/T (cont/resume (make) 42))`)
  run(`(fn add [(a i32/T) (b i32/T)] i32/T (+ a b))
(export/fn f [] i32/T
  (let k (cont/new (ref/func add))
    (cont/resume (cont/bind k 40) 2)))`)
  run(`(fn (id A) [(x A)] A x)
(fn make [] (cont/T i32/T i32/T) (cont/new (ref/nullable (ref/func id))))
(export/fn f [] i32/T (cont/resume (ref/nullable (make)) 42))`)
  run(`(global (mut total) i32/T 0)
(fn save [(n i32/T)] unit/T (global/set total n))
(export/fn f [] i32/T
  (let (k (cont/T [])) (cont/bind (cont/new (ref/values save)) 42)
    (do (cont/resume k) (global/get total))))`)
  run(`(import std/pair)
(fn (dup A) [(x A)] (pair/T A A) (pair/make x x))
(fn make [] (cont/T i32/T [i32/T i32/T]) (cont/new (ref/values dup)))
(export/fn f [] i32/T
  (let [x y] (cont/resume (make) 21) (+ x y)))`)
  run(`(fn work [] i32/T 42)
(export/fn f [] i32/T
  (let k (cont/new (ref/func work))
    (do (cont/resume k) (cont/resume k))))`, /continuation already consumed/)
  run('(export/fn f [] i32/T (cont/resume (ref/null (cont/T i32/T))))', /null/i)
  run(`(global (mut slot) (Nullable (cont/T i32/T)) (ref/null (cont/T i32/T)))
(fn work [] i32/T 42)
(export/fn f [] i32/T
  (do
    (global/set slot (ref/nullable (cont/new (ref/func work))))
    (cont/resume (global/get slot))))`)
  run(`(fn work [] i32/T 42)
(export/fn f [] i32/T
  (let k (cont/new (ref/func work))
    (do (cont/bind k) (cont/resume k))))`, /continuation already consumed/)
  run(`(global (mut trace) i32/T 0)
(fn mark [(n i32/T)] i32/T
  (do (global/set trace (+ (* 10 (global/get trace)) n)) n))
(fn work [(a i32/T) (b i32/T)] i32/T (global/get trace))
(fn make [] (cont/T i32/T i32/T i32/T)
  (do (mark 4) (cont/new (ref/func work))))
(export/fn f [] i32/T
  (cont/resume (cont/bind (make) (mark 2)) 0))`)
  if (crossCompiled) {
    console.log(`Cross-compiled ${crossCompiled} continuation cases for x86-64 without execution on ARM64`)
  }
}

function checkCore() {
  const min = -2147483648, max = 2147483647
  checkFactoryBranches()
  checkScalarMatches(min, max)
  for (const n of [min, -65, -64, -1, 0, 63, 64, max]) {
    compareEmission(`(export/fn f [] i32/T ${n})`, [[]], {results: [n]})
  }
  const pairs = [[0, 0], [1, -1], [-7, 3], [min, 1], [max, 1], [min, max], [max, max]]
  const comparisons = ['=', '!=', '<', '>', '<=', '>=']
  const binary = op => (x, y) => scalarResult('i32', op, x, y)
  for (const [expr, evaluate] of [
    ...['+', '-', '*'].map(op => [`(${op} x y)`, binary(op)]),
    ['(- (* x 3) (+ y 2))', (x, y) => (3 * x - y - 2) | 0],
    ...['+', '-', '*', '&', '|', '^', '<<', '>>', '>>>', 'rotate-left', 'rotate-right']
      .map(op => [`(i32/${op} x y)`, binary(op)]),
    ['(let/* [(a (+ x y)) (b (- a y))] (- (let x (* a b) x) x))', (x, y) => (Math.imul(x + y, x) - x) | 0],
    ['(if true x y)', x => x], ['(if false x y)', (_, y) => y],
    ...comparisons.flatMap(op => [op, 'i32/' + op].map(name => [
      `(if (${name} x y) 1 2)`, (x, y) => scalarResult('i32', op, x, y) ? 1 : 2,
    ])),
    ['(if (< x y) (let z (- x y) z) (let z (* y x) (+ z 3)))', (x, y) => (x < y ? x - y : Math.imul(y, x) + 3) | 0],
  ]) {
    compareEmission(`(export/fn f [(x i32/T) (y i32/T)] i32/T ${expr})`, pairs,
      {results: pairs.map(([x, y]) => evaluate(x, y))})
  }
  for (const op of ['/', '%', 'div-unsigned', 'rem-unsigned']) {
    const cases = pairs.slice(1)
    const traps = [[1, 0]]
    // Only signed division traps on this overflow.
    // Signed remainder returns zero.
    if (op === '/') traps.push([min, -1])
    else cases.push([min, -1])
    compareEmission(`(export/fn f [(x i32/T) (y i32/T)] i32/T (i32/${op} x y))`, cases, {
      traps, results: cases.map(([x, y]) => scalarResult('i32', op, x, y)),
    })
  }
  compareEmission('(export/fn other [] i32/T 4)\n(export/fn twice [(x i32/T)] i32/T (+ x x))',
    [[0], [-2], [max]], {name: 'twice', fromFile: true, results: [0, -4, -2]})
  compareEmission('(export/fn f [(x i32/T)] i32/T (let _ (if (= x 0) (trap) x) 7))',
    [[1], [-1]], {results: [7, 7], traps: [[0]]})
  compareEmission('(export/fn f [(x i32/T)] i32/T (if (= x 0) 1 (* x (f (- x 1)))))', [[0], [5], [13]], {results: [1, 120, 1932053504]})
  compareEmission([
    '(export/fn f [(n i32/T)] i32/T (if (= n 0) 3 (odd (- n 1))))',
    '(fn odd [(n i32/T)] i32/T (if (! (= n 0)) (let x (- n 1) (f x)) 7))',
  ].join('\n'), [[0], [1], [100000], [100001]], {results: [3, 7, 3, 7]})
  compareEmission([
    '(fn sub [(a i32/T) (b i32/T :default -3)] i32/T (- a b))',
    '(export/fn f [(x i32/T)] i32/T (sub :b (sub x) :a (let y (+ x 1) (* y 2))))',
  ].join('\n'), [[-5], [1], [max]], {results: [-6, 0, 2147483646]})
  compareEmission('(export/fn f [(x i32/T)] i32/T (if (and (!= x 0) (or (< x 0) (> (i32// 42 x) 1))) 7 9))',
    [[0], [-1], [1], [42]], {results: [9, 7, 7, 9]})
  compareEmission('(export/fn f [(x i32/T)] i32/T (do () (i32// 1 x) (+ x 1)))', [[1], [3]], {results: [2, 4], traps: [[0]]})
  const diamond = [
    '(fn left [(x i32/T)] i32/T (sub x 1))',
    '(export/fn f [(x i32/T)] i32/T (- (left x) (right x)))',
    '(fn right [(x i32/T)] i32/T (sub 2 x))',
    '(fn sub [(a i32/T) (b i32/T)] i32/T (- a b))',
  ].join('\n')
  const reachable = compareEmission(diamond, [[min], [-1], [4], [max]], {results: [-3, -5, 5, -5]})
  const withDead = '(fn dead [] text/T "unused")\n' + diamond
  assert.deepEqual(compareEmission(withDead, [[4]], {results: [5]}), reachable)

  // Cross the single-byte boundary in section sizes, counts and local indices.
  const params = Array.from({length: 129}, (_, i) => `(x${i} i32/T)`).join(' ')
  compareEmission(`(export/fn f [${params}] i32/T (- x128 x127))`, [Array.from({length: 129}, (_, i) => i * i)], {results: [255]})
  const locals = Array.from({length: 128}, (_, i) => `(x${i} (+ x ${i}))`).join(' ')
  compareEmission(`(export/fn f [(x i32/T)] i32/T (let/* [${locals}] (+ x127 x0)))`, [[-42], [max]], {results: [43, 125]})
  // Resolve the same spelling in two namespaces and lower the imported body.
  writeFileSync(join(dir, 'math.dx'), '(export/fn step [(x i32/T)] i32/T (- x 7))', {flag: 'wx'})
  writeFileSync(entry, '(import math) (export/fn step [(x i32/T)] i32/T (+ x 1)) (export/fn f [] i32/T (apply (ref/func math/step) (step 48)))')
  const imported = query('', 0, {root: dir, file: 'main.dx', kind: 'emit'})
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(imported)).exports.f(), 42)
  // Specialize one helper at two scalar types and reuse its i32 instance.
  const generic = compareEmission('(fn (id A) [(x A)] A x) ' +
    '(fn (relay A) [(v A)] A (id v)) ' +
    '(export/fn f [(x i32/T)] i32/T (if (relay (< x 0)) (relay x) ((id i32/T) (+ x 1))))',
    [[-1], [0], [max]], {results: [-1, 1, min]})
  const listing = printWat(generic)
  assert.equal(listing.match(/^  \(func /gm)?.length, 5)
  compareEmission('(fn (loop A) [(n i32/T) (v A)] A (if (= n 0) v (loop (- n 1) v))) ' +
    '(export/fn f [(b bool/T)] bool/T (loop 100000 b))', [[0], [1], [-1]], {results: [0, 1, 1]})
  // A failure after writing the first operand must leave stdout empty.
  assert.match(query('(export/fn (g A) [(x A)] i32/T (+ 1 (g (array/literal A x))))\n(export/fn f [] i32/T (g true))', 1, {kind: 'emit'}),
    /^<stdin>:1:37: .*expanding generic call/)
  assert.match(query('(export/fn (g A) [(x A)] i32/T (h (array/literal A x))) ' +
    '(export/fn (h A) [(y A)] i32/T (g y)) (export/fn f [] i32/T (g true))', 1, {kind: 'emit'}), /expanding generic call/)
  compareEmission('(export/fn (id A) [(x A)] A x) ' +
    '(export/fn f [] bool/T (array/get (array/get (id (array/literal (array/T bool/T) (array/literal bool/T true))) 0) 0))', [[]], {results: [1]})
  assert.match(query('(export/fn (f A) [] i32/T 0)', 1, {kind: 'emit'}), /^<stdin>:1:13: .*unsupported generic/)
  compareEmission('(export/fn f [(x i31/T)] i32/T 0)', [[0], [42], [-1]], {results: [0, 0, 0]})
}

// The editor adds inferred effect rows to unannotated callback types.
// Compare the declared shape here and check the rows separately in the editor query groups.
function editorShape(type) {
  return type.replace(/ :effects \[(?:\(row (?:\d+|\(get \d+ [^() ]+\))\) *)*\]/g, '')
}

// Compare declaration queries with the editor path through a complete file.
function declaration(input, status = 0, expectedType) {
  writeFileSync(entry, input)
  const lines = input.split('\n')
  const row = lines.findIndex(line => /\((?:export\/)?fn \(?f /.test(line))
  assert.notEqual(row, -1, input)
  const prefix = lines[row].match(/^(.*\((?:export\/)?fn \(?)f /)[1]
  const column = [...prefix].length + 1
  const result = query('', status, {root: dir, file: 'main.dx', standard: true,
    kind: 'type-at', name: [String(row + 1), String(column)]})
  if (expectedType) assert.equal(result, expectedType)
  return status ? result.replace(/^main\.dx:/, entry + ':') : editorShape(result)
}

function rejectDeclaration(input, message) {
  assert.equal(declaration(input, 1), message, input)
}

const checkTypes = group === '--types' || group === '--all'
try {
  mkdirSync(dir)
  cpSync('std', join(dir, 'std'), {recursive: true, errorOnExist: true, force: false})
  if (group !== '--types') {
    if (adapter) {
      const snapshot = {seed: readFileSync(adapter), sources: moduleSnapshot('compiler'), standardLibrary: moduleSnapshot('std')}
      // The core worker checks both rebuild directions once for the whole suite.
      rebuilt = group === '--core' ? rebuild(snapshot) : loadAdapter(snapshot)
    } else if (!quick && (!selected || full)) {
      rebuilt = rebuild(prepare(wasm, work))
    }
    if (rebuilt && (full || group === '--core')) {
      const plain = `(module/exports explicit)
(export/import/fn value "host" "value" [] i32/T)
(fn sum [] i32/T (+ (value) 2))
(export "answer" sum)`
      const expected = bootstrapQuery(plain, 0, {kind: 'module', name: []})
      const result = rebuilt.compile({'main.dx': plain}, 'main.dx')
      assert.ifError(result.error)
      assert.equal(Buffer.compare(result.bytes, expected), 0, 'different plain module output')
    }
    if (focused.has(group)) focused.get(group)()
    else {
      const selection = full ? emissionGroups : group === '--items'
        ? ['implementations', 'associated', 'inference', 'siblings', 'patterns', 'globals', 'float', 'tables', 'native', 'views', 'derive']
        : ['continuations', 'bindings', 'native', 'host', 'memory', 'forms']
      for (const name of selection) focused.get('--' + name)()
    }
    console.log(!rebuilt
      ? `dX command checked ${emitted} emission requests (skipped self-build comparison)`
      : `dX self-built compiler matched ${emitted} emission requests`)
  }
  if (checkTypes) {
    const before = requests
    checkSignatures()
    console.log(`Checked ${requests - before} signature, body and editor requests`)
  }
} finally {
  rmSync(work, {recursive: true, force: true})
}

function checkGraphCoverage(inventory, remaining) {
  const count = remaining.size
  for (const [file, entries] of inventory) {
    if (!entries) continue
    const owner = file.slice(file.indexOf('/') + 1, -3)
    const names = entries.split(' ')
    const expected = names.map(name => {
      const key = owner + '/' + name
      const type = remaining.get(key)
      assert.ok(remaining.delete(key), key + ' is outside the checked graphs, review compilerEntries')
      return type
    })
    // Resolve each file as its own entry in one batch, including private names.
    const types = query('', 0, {root: '.', file, standard: true, kind: 'signature', name: names})
    assert.deepEqual(types.split('\n'), expected, file)
  }
  // Imported standard functions with explicit effect contracts also enter the checked graph.
  for (const [key, type] of remaining) {
    assert.match(key, /^std\//)
    const slash = key.lastIndexOf('/')
    const file = key.slice(0, slash) + '.dx'
    const name = key.slice(slash + 1)
    assert.equal(query('', 0, {root: '.', file, standard: true, kind: 'signature', name}), type, key)
  }
  console.log(`Matched ${count} checked declarations against per-file signatures`)
}

function checkSignatures() {
  for (const input of [
    '(export/fn f [] unit/T ())',
    '(export/fn f [(x i32/T :default 1)] i32/T x)',
    '(fn f [(s text/T :default "") (u unit/T :default ())] text/T s)',
    '(export/fn f [(_ bool/T) (_ i32/T)] unit/T ())',
    '(export/fn (f A B) [(x A) (g (-> A B))] B (apply g x))',
    '(export/trait Key (value [Self] i32/T)) (export/fn (f (A Key)) [(x A)] A x)',
    '(export/fn (f T) [(x (array/T (array/T T)))] (array/T (array/T T)) x)',
    '(export/struct (Box T) [(value T)]) (export/fn f [(x (Box i64/T))] (Box i64/T) x)',
    '(export/enum E (X)) (export/fn f [(x E)] E x)',
    '(namespace lib :as m (export/struct/opaque T [])) (export/fn f [(x m/T)] m/T x)',
    '(namespace pkg/n :as m (export/struct T []) (export/type (F A) (-> T A))) (export/fn (f T) [(x (m/F T))] (m/F T) x)',
    '(export/type (Id A) A) (export/fn f [(x (Id (Id i32/T)))] i32/T x)',
    '(namespace n :as z (export/struct T [])) (import n :as a) (export/fn f [(x z/T)] a/T x)',
    '(export/fn f [(x (-> i32/T))] (-> i32/T) x)',
  ]) {
    assert.equal(query(input), declaration(input), input)
  }

  for (const input of [
    '(export/fn f [(x i32/T) (x bool/T)] i32/T x)',
    '(export/fn f [(x i32/T :default true)] i32/T x)',
    '(export/fn f [(x i64/T :default (i64/literal "9223372036854775808"))] i64/T x)',
    '(export/fn f [(x f32/T :default (f32/literal "1e+"))] f32/T x)',
    '(export/fn f [(x f64/T :default (f64/literal "1"))] f64/T x)',
    '(export/fn f [(x f32/T :default (f64/literal 1))] f32/T x)',
    '(export/fn f [(x i32/T :default 1) (y i32/T)] i32/T x)',
    '(export/fn f [(x i32/T :default (+ 1 2))] i32/T x)',
    '(export/fn (f A) [(x A :default 1)] A x)',
    '(export/fn f [(x i32/T :default (array/literal _))] i32/T x)',
    '(export/enum E (More bool/T)) (export/fn f [(x E :default (variant _ More))] E x)',
    '(export/fn f [(x bool/T :optional)] bool/T x)',
    '(export/fn f [(x i32/T)] Missing x)',
    '(export/fn f [(x (array/T Missing))] unit/T ())',
    '(namespace n (struct T [])) (export/fn f [(x n/T)] unit/T ())',
  ]) {
    const message = query(input, 1).replace('<stdin>', entry)
    rejectDeclaration(input, message)
  }
  for (const [input, diagnostic] of [
    ['(export/fn (f T T) [(x T)] T x)', /duplicate type parameter 'T'/],
    ['(export/trait A (a [Self] bool/T)) (export/fn (f (X A A)) [(x X)] X x)', /duplicate trait bound 'A'/],
    ['(trait A (a [Self] bool/T)) (export/fn (f (X A)) [(x X)] X x)', /private trait in public signature/],
    ['(export/fn (f (A Missing)) [(x A)] A x)', /unknown trait 'Missing'/],
    ['(export/struct (Box A) [(v A)]) (export/fn f [(x Box)] unit/T ())', /expects 1 type argument, got 0/],
    ['(export/fn f [(x (array/T bool/T i32/T))] unit/T ())', /expects 1 type argument, got 2/],
    ['(struct T []) (export/fn f [(x T)] T x)', /private type in public signature/],
    ['(export/type A B) (export/type B A) (export/fn f [(x A)] A x)', /cyclic type alias/],
  ]) {
    assert.match(declaration(input, 1), diagnostic)
    assert.match(query(input, 1), diagnostic)
  }

  const imported = '(import dep :as d)\n(export/fn f [(x (d/Vec i32/T))] (array/T i32/T) x)'
  const dep = join(dir, 'dep.dx')
  writeFileSync(dep, '(export/type (Vec A) (array/T A))', {flag: 'wx'})
  const expected = declaration(imported)
  const local = {root: dir, file: 'main.dx'}
  assert.equal(query('', 0, local), expected)
  writeFileSync(dep, '(export/type (Vec A)\n  (array/T Missing))')
  assert.match(query('', 1, local), /^dep.dx:2:12: unknown type 'Missing'/)

  writeFileSync(dep, '(export/struct T []) (export/fn id [(x T)] T x)')
  const crossFile = '(import dep :as d)\n(export/fn f [(x d/T)] d/T (d/id x))'
  const callType = declaration(crossFile)
  assert.equal(query('', 0, {...local, kind: 'body'}), callType)
  const wrong = crossFile.replace('(d/id x)', '(d/id true)')
  writeFileSync(entry, wrong)
  const message = query('', 1, {...local, kind: 'body'}).replace('main.dx', entry)
  rejectDeclaration(wrong, message)

  writeFileSync(dep, '(export/struct T []) (export/type (Vec A) (array/T A)) (export/fn (copy A) [(x (Vec A))] (Vec A) x)')
  const generic = declaration('(import dep :as d)\n(export/fn f [(x (array/T d/T))] (d/Vec d/T) (d/copy x))')
  assert.equal(query('', 0, {...local, kind: 'body'}), generic)

  // The callback takes dep's T and returns the caller's T.
  writeFileSync(dep, '(export/struct T []) (export/type (Callback A) (-> T A)) (export/struct (Box B) [(run (Callback B))])')
  const field = declaration('(import dep :as d)\n(export/fn (f T) [(b (d/Box T)) (x d/T)] T (apply (get b run) x))',
    0, '(-> (d/Box T) d/T T :effects [(row (get 0 run))])')
  assert.equal(query('', 0, {...local, kind: 'body'}), field)

  const built = declaration('(import dep :as d)\n(export/fn (f A) [(h (-> d/T A))] (d/Box A) (new (d/Box A) h))')
  assert.equal(query('', 0, {...local, kind: 'body'}), built)

  writeFileSync(dep, '(export/struct T []) (export/type (Callback A) (-> T A)) (export/enum (E B) (Empty) (Run (Callback B)))')
  const variant = declaration('(import dep :as d)\n(export/fn (f T) [(h (-> d/T T))] (d/E T) (variant (d/E T) Run h))')
  assert.equal(query('', 0, {...local, kind: 'body'}), variant)
  const matched = declaration('(import dep :as d)\n(export/fn (f T) [(e (d/E T)) (x d/T) (fallback T)] T ' +
    '(match e ((Run h) (h x)) ((Empty) fallback)))')
  assert.equal(query('', 0, {...local, kind: 'body'}), matched)

  // Resolve standard traits and types through the same aliases as real programs.
  const standardBody = {...local, kind: 'body', standard: true}
  // These declarations must fail even when no function asks for a derived implementation.
  for (const [input, reason] of [
    ['(import std/equal :as e)\n(export/struct Key [] :derive [e/Eq ; e/Typo\r\n   e/Typo])',
      '3:4: cannot derive trait e/Typo'],
    ['(import std/enum :as e)\n(export/enum (Mode A) (Off) (On A) :derive [e/Values])',
      "2:30: cannot derive 'e/Values' because case 'On' takes a payload"],
    ['(import std/equal :as e) (import std/list :as xs) (export/struct Token [])\n' +
      '(export/struct Row [(items (xs/T Token))] :derive [e/Eq])',
      '2:29: cannot derive implementation for Row: field items requires Token to implement e/Eq\n  required by e/Eq for (xs/T Token)'],
    ['(import std/equal :as e) (import std/order :as o) (export/struct OnlyEq [] :derive [e/Eq])\n' +
      '(export/enum Row (A i32/T) (B i32/T OnlyEq) :derive [e/Eq o/Ord])',
      '2:37: cannot derive implementation for Row: field B[2] requires OnlyEq to implement o/Ord'],
  ]) {
    writeFileSync(entry, input)
    const message = query('', 1, {...standardBody, kind: 'check', name: []}).replace('main.dx', '<input>')
    assert.equal(message, '<input>:' + reason)
  }
  const traits = '(import std/equal :as e)\n(import std/hash :as h)\n'
  const hashKey = declarations => traits + declarations + '\n(export/fn f [(x K)] i32/T (h/of x))'
  const box = '(export/struct (Box T) [(x T)] :derive [e/Eq h/Hash])\n'
  const result = '(import std/result)\n'
  const alias = '(import std/result :as r)\n(export/type (R T) (r/T T bool/T))\n'
  const maybe = '(import std/option :as o)\n(export/type (Maybe A) (o/T A))\n'
  const optionalArg = maybe + '(export/fn (maybe A) [(x (Maybe A) :optional)] (Maybe A) x)\n'
  const optional = maybe +
    '(export/struct (Row A) [(mut item (Maybe A) :optional) (count i32/T :default 0)])\n'
  for (const input of [
    '(import std/map)\n(export/fn f [] (map/T text/T bool/T) (map/create))',
    '(import std/set)\n(export/fn f [] (set/T text/T) ((set/create text/T)))',
    '(import std/hash :as h)\n(import std/map)\n(export/fn (f (K h/Hash) V) [] (map/T K V) (map/create))',
    '(import std/hash)\n(import std/equal)\n(export/fn (f (K hash/Hash)) [(x K)] bool/T (equal/same x x))',
    hashKey('(export/struct K [(x text/T)] :derive [h/Hash e/Eq])'),
    hashKey('(export/enum Kind (Function) (Trait) :derive [e/Eq h/Hash])\n' +
      '(export/struct K [(kind Kind) (name text/T)] :derive [e/Eq h/Hash])'),
    hashKey('(export/struct K [(x text/T)] :derive [h/Hash])\n' +
      '(export/fn same [(x K) (y K)] bool/T (text/= (get x x) (get y x)))\n(impl e/Eq K (equal same))'),
    traits + '(export/enum (Tree A) (Leaf A) (Branch (Tree A) (Tree A)) :derive [e/Eq h/Hash])\n' +
      '(export/fn (f (A h/Hash)) [(x (Tree A))] i32/T (h/of x))',
    traits + '(export/struct (Tagged A Tag) [(payload A)] :derive [e/Eq h/Hash])\n' +
      '(export/type (Key T) (Tagged T unit/T))\n(export/fn f [(x (Key text/T))] i32/T (h/of x))',
    traits + '(namespace n (import std/hash :as hash) (import std/equal :as eq) ' +
      '(export/struct/opaque K [(x text/T)] :derive [eq/Eq hash/Hash]))\n(export/fn f [(x n/K)] bool/T (e/same x x))',
    traits + '(export/struct K [(mut x text/T)] :derive [e/Eq])\n(export/fn f [(x K)] bool/T (e/same x x))',
    result + '(export/fn f [] (result/T i32/T bool/T) (raise true))',
    result + '(export/fn f [] (result/T bool/T i32/T) (let x (try/result (variant _ Ok 2)) (variant _ Ok (< x 4))))',
    result + '(export/fn f [] (result/T i32/T bool/T) (if true (raise false) (raise true)))',
    result + '(export/fn f [] (result/T i32/T bool/T) (if true (raise false) (variant _ Ok 3)))',
    result + '(export/fn f [] (result/T bool/T i32/T) (let a (match true (true (raise 2)) (false 0)) (variant _ Ok (= a 0))))',
    result + '(export/fn f [] (result/T i32/T bool/T) (variant _ Ok (try/result (variant _ Ok 1))))',
    alias + '(export/fn (f A) [(x (R A))] (R unit/T) (do (try/result x) (variant _ Ok ())))',
    alias + '(export/fn f [(x (R i32/T))] (R bool/T) (variant _ Ok (< (try/result x) 4)))',
    result + '(export/fn f [(x (result/T i32/T bool/T))] (result/T i32/T text/T) ' +
      '(variant _ Ok (try/result x :map-error (lambda [b] "bad"))))',
    result + '(export/fn f [] (-> (result/T bool/T text/T)) (lambda [] (raise "bad")))',
    maybe + '(export/fn f [(v (Maybe i32/T))] (Maybe bool/T) (variant _ Some (> (try/option v) 0)))',
    maybe + '(export/fn f [] (Maybe i32/T) (variant _ Some (try/option (variant o/T None))))',
    maybe + alias + '(export/fn f [(v (Maybe i32/T))] (R bool/T) (variant _ Ok (= 0 (try/option v :error false))))',
    optionalArg + '(export/fn f [] (o/T bool/T) (maybe))',
    optionalArg + '(export/fn f [] (o/T bool/T) (maybe true))',
    optionalArg + '(export/fn f [] (o/T bool/T) ((maybe bool/T) :x true))',
    optionalArg + '(export/fn f [] (o/T bool/T) (apply maybe (variant (o/T bool/T) None)))',
    optional + '(export/fn f [] (Row bool/T) (new {}))',
    optional + '(export/fn f [] bool/T (let r (new Row {item true}) (o/value-or (get r item) false)))',
    optional + '(export/fn f [(x (o/T bool/T))] (Row bool/T) (new Row x 1))',
    optional + '(export/fn f [(x (o/T bool/T)) (r (Row bool/T))] (Row bool/T) (with r {item x}))',
    '(import std/option :as o)\n(export/struct (Task A) [(callback (o/T (-> A bool/T)) :optional) (input A)])\n' +
      '(export/fn f [] i32/T (get (new Task {callback (lambda [x] (< x 1)) input 0}) input))',
  ]) {
    const expected = declaration(input)
    assert.equal(query('', 0, standardBody), expected, input)
  }
  for (const input of [
    '(import std/map)\n(export/fn (f K) [] (map/T K bool/T) (map/create))',
    '(import std/set)\n(export/fn f [] (set/T unit/T) ((set/create unit/T)))',
    '(import std/hash :as h)\n(import std/equal)\n(export/fn (f (K equal/Eq)) [(x K)] i32/T (h/of x))',
    hashKey('(export/struct K [(x unit/T)] :derive [e/Eq h/Hash])'),
    hashKey('(export/enum K (A) (B bool/T unit/T) :derive [e/Eq h/Hash])'),
    hashKey('(export/struct R [] :derive [e/Eq])\n(export/struct K [(x R)] :derive [e/Eq h/Hash])'),
    hashKey('(export/struct K [(x text/T)] :derive [e/Eq])'),
    hashKey('(export/trait Hash (hash [Self] i32/T)) (export/struct K [(x text/T)] :derive [e/Eq Hash])'),
    traits + '(export/trait Hash (hash [Self] i32/T))\n(export/struct K [(x text/T)] :derive [e/Eq h/Hash])\n' +
      '(export/fn (g (A Hash)) [(x A)] i32/T 1)\n(export/fn f [(x K)] i32/T (g x))',
    result + '(export/fn f [] i32/T (raise 1))',
    result + '(export/fn f [(x (result/T bool/T i32/T))] (result/T bool/T text/T) (variant _ Ok (try/result x :map-error)))',
    result + '(export/fn f [(x (result/T bool/T i32/T))] (result/T bool/T text/T) (variant _ Ok (try/result x :bad 0)))',
    result + '(export/fn f [] (result/T i32/T bool/T) (raise 1))',
    result + '(export/fn f [] (result/T i32/T bool/T) (try/result 1))',
    result + '(export/fn f [(x (result/T i32/T bool/T))] i32/T (try/result x))',
    result + '(export/fn f [(x (result/T i32/T bool/T))] (result/T i32/T text/T) (variant _ Ok (try/result x)))',
    result + '(export/fn f [] (result/T i32/T bool/T) (variant _ Ok (apply (lambda [] i32/T (raise true)))))',
    result + '(export/fn f [(x (result/T bool/T i32/T))] (-> (result/T bool/T text/T)) (lambda [] (variant _ Ok (try/result x))))',
    result + '(export/fn f [(x (result/T i32/T bool/T))] (result/T i32/T text/T) (variant _ Ok (try/result x :map-error 1)))',
    result + '(export/fn f [(x (result/T i32/T bool/T))] (result/T i32/T text/T) ' +
      '(variant _ Ok (try/result x :map-error (lambda [b] true))))',
    maybe + '(export/fn f [(x (Maybe i32/T))] i32/T (try/option x))',
    maybe + '(export/fn f [] (Maybe i32/T) (variant _ Some (try/option 1)))',
    maybe + alias + '(export/fn f [(v (Maybe i32/T))] (R i32/T) (variant _ Ok (try/option v :error 1)))',
    maybe + alias + '(export/fn f [(v (Maybe i32/T))] (Maybe i32/T) (variant _ Some (try/option v :error false)))',
    maybe + '(export/fn f [(v (Maybe i32/T))] (Maybe i32/T) (variant _ Some (try/option v :bad false)))',
    optionalArg + '(export/fn f [] (o/T bool/T) ((maybe bool/T) 1))',
    optionalArg + '(export/fn f [] (o/T bool/T) (apply maybe true))',
    optional + '(export/fn f [] (Row bool/T) (new Row {item 1}))',
    optional + '(export/fn f [(r (Row i32/T))] (Row i32/T) (with r {item 1}))',
  ]) {
    writeFileSync(entry, input)
    const message = query('', 1, standardBody).replace('main.dx', entry)
    rejectDeclaration(input, message)
  }

  // The self-hosted checker also identifies the field inside the nested box.
  for (const [input, reason] of [
    [hashKey(box + '(export/struct K [(x (Box unit/T))] :derive [e/Eq h/Hash])'),
      ':4:23: cannot derive implementation for K: field x requires unit/T to implement e/Eq\n' +
      '  required by e/Eq for (Box unit/T)'],
    [traits + box + '(export/fn (f T) [(x (Box T))] i32/T (h/of x))',
      ":4:39: 'h/of' requires T to implement h/Hash\n  required by h/Hash for (Box T)"],
  ]) {
    assert.equal(declaration(input, 1), entry + reason + ' (field x)')
    assert.equal(query('', 1, standardBody), 'main.dx' + reason + ' (field x)')
  }

  for (const [input, diagnostic] of [
    [hashKey('(export/struct K [(x text/T)] :derive [h/Hash])'),
      /requires K to implement e\/Eq/],
    [hashKey('(export/struct K [(mut x text/T)] :derive [e/Eq h/Hash])'),
      /cannot derive hashing for K: mutable field x/],
  ]) {
    assert.match(declaration(input, 1), diagnostic)
    assert.match(query('', 1, standardBody), diagnostic)
  }

  const graph = {kind: 'check', name: []}
  assert.equal(query('(+ 40 2)', 0, graph), 'main (-> i32/T)')
  assert.match(query('(main)', 1, graph), /:1:2: unbound name 'main'/)
  assert.equal(query('(export/fn f [] i32/T 1) (namespace n (fn p [] bool/T true))', 0, graph),
    'f (-> i32/T)\nn/p (-> bool/T)')
  assert.match(query('(export/fn f [] i32/T 1) (namespace n (fn p [] bool/T 1))', 1, graph),
    /function result expects bool\/T, got i32\/T/)
  assert.equal(query('', 1, {kind: 'check'}), 'check takes no names or --from')
  assert.equal(query('', 1, {kind: 'body', name: []}), 'expected at least one name')
  const groups = new Map()
  for (const [file, name, kind = 'signature'] of [
    ['std/array.dx', 'init-rest', 'body'], ['std/array.dx', 'clone', 'body'],
    ['std/array.dx', 'any', 'body'], ['std/array.dx', 'of-iter', 'body'], ['std/list.dx', 'filter', 'body'],
    ['std/list.dx', 'empty', 'body'], ['std/list.dx', 'prepend', 'body'],
    ['std/option.dx', 'filter', 'body'], ['std/list.dx', 'fold', 'body'],
    ['std/list.dx', 'head', 'body'], ['std/option.dx', 'value-or', 'body'], ['std/result.dx', 'map', 'body'],
    ['tests/fields.test.dx', 'config', 'body'], ['tests/optional-fields.test.dx', 'missing', 'body'],
    ['std/array.dx', 'try-init-rest', 'body'], ['std/array.dx', 'try-init', 'body'],
    ['std/pair.dx', 'make', 'body'],
    ['compiler/signature.dx', 'underlying'], ['compiler/function.dx', 'check'], ['compiler/symbol.dx', 'lookup'],
    ['std/result.dx', 'map'], ['std/array.dx', 'try-map'], ['std/array.dx', 'map', 'body'],
  ]) {
    const key = file + ':' + kind
    if (!groups.has(key)) groups.set(key, {file, kind, names: []})
    groups.get(key).names.push(name)
  }
  for (const {file, kind, names} of groups.values()) {
    const path = resolve(file)
    const lines = readFile(path).split('\n')
    const expected = names.map(name => {
      const row = lines.findIndex(line => /^\((?:export\/)?fn \(?([^ ]+) /.exec(line)?.[1] === name)
      assert.notEqual(row, -1, name)
      const column = lines[row].indexOf(name) + 1

      return editorShape(query('', 0, {root: '.', file, standard: true,
        kind: 'type-at', name: [String(row + 1), String(column)]}))
    })
    const answers = query('', 0, {root: '.', file, name: names, kind, standard: true})
    assert.deepEqual(answers.split('\n'), expected, file + ' ' + names.join(' '))
  }
  const pair = '(export/fn a [] i32/T 1) (export/fn b [] bool/T true)'
  assert.equal(query(pair, 0, {kind: 'body', name: ['b', 'a', 'b']}), '(-> bool/T)\n(-> i32/T)\n(-> bool/T)')
  assert.equal(query(pair, 1, {kind: 'body', name: ['a', 'missing']}), 'unknown function missing')
  assert.match(query('', 1, {standard: true}), /--std requires --entry/)
  assert.match(query('', 1, {root: '.', file: 'compiler/function.dx', name: 'check'}),
    /namespace unavailable in input: std\/result/)

  const body = (input, status = 0) => query(input, status, {kind: 'body'})
  const host = '(export/import/fn h "env" "h" [i32/T] bool/T) (export/fn f [] bool/T '
  assert.match(body('(export/import/fn f "env" "f" [bool/T] i32/T)', 1), /:1:19: imported function has no body/)
  const defaults = '(fn g [(x i32/T) (y bool/T :default true)] i32/T x) '
  const empty = '(export/fn (empty A) [(xs (array/T A) :default (array/literal _))] (array/T A) xs) '
  const nested = expr => '(export/fn (empty A) [] (array/T A) (array/literal _)) ' +
    '(export/fn (id A) [(x A)] A x) (export/fn (pick A) [(x A) (y A)] A x) (export/fn f [] (array/T i32/T) ' + expr + ')'
  // Keep the initializer independent of the enclosing result when testing sibling inference.
  const branch = (expr, tail = '(do x v)') =>
    '(export/enum (E A) (Some A) (None)) (export/fn f [(v (E i32/T))] (E i32/T) (let x ' + expr + ' ' + tail + '))'
  // Returning the local directly supplies a context even when the other arm exits.
  body(nested('(let x (pick (empty) (trap)) x)'))
  body(nested('(let x (if true (empty) (array/literal i32/T)) x)'))
  body(branch('(if true (variant _ Some 1) (trap))', 'x'))
  const pick = args => '(export/fn pick [(x i32/T) (flag bool/T) (y i32/T :default 1)] i32/T (if flag x y)) ' +
    '(export/fn f [] i32/T (pick ' + args + '))'
  const keyTrait = '(export/trait Key (value [Self] i32/T)) '
  const bounded = keyTrait + '(export/fn (id (A Key)) [(x A)] A x) '
  const match = arms => '(export/enum E (Empty) (Pair i32/T bool/T)) (export/fn f [(e E)] i32/T (match e ' + arms + '))'
  const string = arms => '(export/fn f [(s text/T)] i32/T (match s ' + arms + '))'
  const tagged = arms => '(export/enum E (A text/T bool/T)) (export/fn f [(e E)] i32/T (match e ' + arms + '))'
  const integer = arms => '(export/fn f [(n i32/T)] i32/T (match n ' + arms + '))'
  const rowMatch = arms => '(export/struct Row [(ok bool/T) (n i32/T)]) (export/fn f [(r Row)] i32/T (match r ' + arms + '))'
  const arrayMatch = arms => '(export/fn f [(xs (array/T bool/T))] i32/T (match xs ' + arms + '))'
  const reordered = arms => '(export/enum E (A i32/T bool/T) (B bool/T i32/T)) (export/fn f [(e E)] i32/T (match e ' + arms + '))'
  for (const input of [
    '(export/fn f [(x i32/T)] i32/T (i32/>>> (i32/^ (i32/<< x 2) (i32/| x 7)) 1))',
    defaults + '(export/fn f [] i32/T (g 1))',
    defaults + '(export/fn f [] i32/T (g 1 false))',
    defaults + '(export/fn f [] i32/T (apply g 1 false))',
    defaults + '(export/fn f [] (-> i32/T bool/T i32/T) g)',
    empty + '(export/fn f [] (array/T bool/T) (empty))',
    empty + '(export/fn f [] (array/T bool/T) ((empty bool/T)))',
    '(export/struct (Box T) [(value T)]) (export/fn (map A) [(h (-> (Box A)))] (Box A) (h)) ' +
      '(export/fn f [] (Box i32/T) (let r (map (lambda [] (new {value 1}))) r))',
    '(export/enum (E A) (Some A) (None)) (export/fn (run A B) [(x A) (h (-> A (E B)))] (E B) (h x)) ' +
      '(export/fn f [] (E i32/T) (let y (run 1 (lambda [x] (if true (variant _ None) (variant _ Some x)))) y))',
    host + '(h 1))',
    '(export/fn f [(x f64/T)] i64/T (i64/reinterpret-f64 x))',
    nested('(id (id (empty)))'),
    nested('(let x (pick (empty) (array/literal i32/T 1)) x)'),
    nested('(pick (empty) (trap))'),
    branch('(if true (variant _ Some 1) v)'),
    branch('(if true (if false (variant _ None) (trap)) v)'),
    branch('(match true (true (variant _ Some 1)) (_ v))'),
    '(export/fn f [] (array/T i32/T) (let x (if true (array/literal _) (array/literal i32/T 1)) x))',
    '(export/fn f [] (array/T i32/T) (let x (match false (true (array/literal _)) (_ (array/literal i32/T))) x))',
    '(namespace n (export/enum/opaque E (End)) (export/fn g [(x E :default (variant _ End))] E x)) (export/fn f [] n/E (n/g))',
    pick(':flag true :x 1'),
    pick(':flag true 1 :x 2'),
    '(export/fn (g A B) [(h (-> A B)) (x A)] B (h x)) (export/fn f [] bool/T (g :x 1 :h (lambda [x] (< x 2))))',
    '(export/enum E (End)) (export/fn f [(x E)] bool/T (ref/same x (variant _ End)))',
    '(export/fn f [(x (array/T bool/T))] bool/T (ref/same x (array/literal _)))',
    bounded + '(export/struct K []) (export/fn v [(x K)] i32/T 0) (impl Key K (value v)) (export/fn f [(x K)] K (id x))',
    bounded + '(export/fn v [(x i32/T)] i32/T x) (impl Key i32/T (value v)) (export/fn f [] i32/T (id 1))',
    bounded + '(export/trait Child :extends Key (label [Self] text/T)) (export/fn (f (T Child)) [(x T)] T ((id T) x))',
    rowMatch('({n value ok true} value) ({ok false} 0)'),
    rowMatch('({:ok :n} :when ok n) ({} 0)'),
    rowMatch('((:as {ok true} row) (get row n)) ({n value} value)'),
    '(export/struct (Box T) [(value T)]) (export/type (Wrap A) (Box A)) ' +
      '(export/fn (f A) [(box (Wrap A))] A (match box ({value x} x)))',
    arrayMatch('((:array) 0) ((:array true :rest) 1) ((:array false :rest) 2)'),
    arrayMatch('((:array b) :when b 1) ((:array _) 2) ((:array _ _ :rest) 3) ((:array) 0)'),
    arrayMatch('((:as (:array _ :rest) all) (array/length all)) ((:array) 0)'),
    arrayMatch('((:array :rest) 1)'),
    '(export/struct Row [(n i32/T)]) (export/fn f [(xs (array/T Row))] i32/T (match xs ((:array {n value} :rest) value) (_ 0)))',
    '(export/fn (id A) [(x A)] A x) (export/fn f [] bool/T ((id bool/T) true))',
    '(export/fn (id A) [(x A)] A x) (export/fn (f A) [(x A)] A ((id A) x))',
    '(export/fn (id A) [(x A)] A x) (export/fn f [] bool/T ((id _) true))',
    '(export/fn (pick A B) [(x A) (y B)] B y) (export/fn f [] bool/T ((pick i32/T _) 1 true))',
    '(export/fn (id A) [(x A)] A x) (export/fn f [] (array/T bool/T) ((id (array/T _)) (array/literal bool/T true)))',
    '(export/fn (id A) [(x A)] A x) (export/fn f [] (-> bool/T i32/T) ((id (-> _ _)) (lambda [(b bool/T)] 1)))',
    '(export/fn f [(g (-> i32/T i32/T))] i32/T ((g) 1))',
    '(export/fn f [] i64/T (i64/literal "+9223372036854775807"))',
    '(export/fn f [] i64/T (i64/literal "-9223372036854775808"))',
    string('((:or "" "." "..") 1) (_ 0)'),
    string('("run" :when false 1) ((:or "run" "exec") 2) (_ 0)'),
    string('((:as "x" name) (text/code-unit-length name)) (_ 0)'),
    tagged('((A "x" _) 1) ((A _ true) 2) ((A _ false) 3)'),
    tagged('((A (:or "a" "b") true) 1) ((A "b" false) 2) (_ 0)'),
    '(export/struct (S A) [(mut x A)]) (export/fn (f A) [(s (S A)) (n A)] unit/T (set s x n))',
    '(export/struct S [(mut cb (-> i32/T i32/T))]) (export/fn f [(s S)] unit/T (set s cb (lambda [x] x)))',
    integer('((:range -2147483648 2147483647) 1)'),
    integer('((:or (:range -2147483648 -1) (:range 0 2147483647)) 1)'),
    integer('(-2147483648 1) ((:range -2147483647 2147483646) 2) (2147483647 3)'),
    integer('((:range 1 4) 1) ((:range 4 8) 2) (_ 3)'),
    integer('((:as (:range 0 0) x) :when (= x 0) x) (0 2) (_ 0)'),
    match('((Empty) 0) ((Pair (:range -2147483648 0) _) 1) ((Pair (:range 1 2147483647) _) 2)'),
    match('((Pair (:range 0 2) true) 1) ((Pair (:range 2 4) false) 2) ((Pair 1 false) 3) (_ 0)'),
    reordered('((:or (A x flag) (B flag x)) :when flag x) ((:or (A x _) (B _ x)) x)'),
    match('((:or (Pair x true) (Pair x _)) x) ((Empty) 0)'),
    match('((Pair x (:or true false)) x) ((Empty) 0)'),
    '(export/fn f [(b bool/T)] i32/T (match b ((:or true false) 1)))',
    '(export/enum Side (L i32/T) (R i32/T)) (export/enum E (Box Side Side)) (export/fn f [(e E)] i32/T ' +
      '(match e ((Box (L _) (L _)) 1) ((Box (:or (L x) (R x)) (:or (L y) (R y))) (+ x y))))',
    match('((Pair x flag) :when flag x) ((Pair x _) :when (< x 0) 1) ((Pair _ _) 2) ((Empty) 0)'),
    match('(_ :when false 0) ((Empty) 1) (_ 2)'),
    '(export/enum (E A B) (Pair A B) (Empty)) (export/type (M A B) (E B A)) ' +
      '(export/fn (f T) [(e (M bool/T T)) (x bool/T) (y T)] T (match e ((Pair x _) x) (_ (if x y y))))',
    '(export/enum/opaque E (X)) (export/fn f [(e E)] bool/T (match e ((X) true)))',
    '(namespace n (export/enum/opaque E (X))) (export/fn f [(e n/E)] i32/T (match e (_ 0)))',
    '(export/fn f [] bool/T true)',
    '(export/fn f [] text/T "😀")',
    '(export/fn f [] unit/T ())',
    '(export/fn f [] unit/T (do))',
    '(export/fn f [] i32/T (if false -2147483648 2147483647))',
    '(export/fn f [] i32/T (if true 1.0 1e3))',
    '(fn f [(x i32/T)] i32/T x)',
    '(export/fn (f A) [(x A)] A x)',
    '(export/fn (f A) [(x A) (y A) (b bool/T)] A (if b x y))',
    '(export/fn f [(x i32/T)] bool/T (let/* [(x x) (x true)] x))',
    '(export/fn f [] i32/T (do (let x 2 x) (let/* [] 3)))',
    '(export/type Flag bool/T) (export/fn f [(b Flag)] Flag (if b false b))',
    '(export/type (Id A) A) (export/fn (f A) [(x (Id A))] A x)',
    '(namespace m (export/struct T [])) (import m :as n) (export/fn f [(x m/T)] n/T x)',
    '(export/fn f [(x (array/T (-> i32/T bool/T)))] (array/T (-> i32/T bool/T)) x)',
    '(export/fn f [] i32/T (+ 1 (* 2 3)))',
    '(export/fn f [(x i32/T)] i32/T (if (i32/= x 0) 0 (f (- x 1))))',
    '(export/fn f [] bool/T (and (! false) (or (< 1 2) (>= 2 1))))',
    '(export/fn f [] i32/T (g 1)) (fn g [(x i32/T)] i32/T x)',
    '(export/fn g [] bool/T true) (export/fn f [] bool/T (let h g (h)))',
    '(export/fn (f A B) [(x A) (g (-> A B))] B (apply g x))',
    '(export/type F (-> bool/T bool/T)) (export/fn f [(g F)] bool/T (g true))',
    '(export/fn (id A) [(x A)] A x) (export/fn f [] bool/T (do (id 1) (id true)))',
    '(export/fn (id A) [(x A)] A x) (export/fn (f A) [(v A)] A (id (id v)))',
    '(export/fn (choose A) [(x A) (y A)] A x) (export/fn f [] text/T (choose "a" "b"))',
    '(export/fn (g A B) [(h (-> A B)) (v A)] B (h v)) (export/fn f [(p (-> i32/T bool/T))] bool/T (g p 1))',
    '(export/struct (Box A) [(x A)]) (export/fn (open A) [(b (Box A))] A (get b x)) (export/fn f [(v (Box bool/T))] bool/T (open v))',
    '(export/fn (g A) [] A (trap)) (export/fn f [] i32/T (g))',
    '(export/fn (g A) [] A (trap)) (export/fn f [] i32/T (+ (g) 1))',
    '(export/fn (f A) [(x A)] A (if true x (f x)))',
    '(export/fn (g A) [] A (trap)) (export/fn f [] i32/T (let x 1 (do x (if true (g) (g)))))',
    '(export/fn (id A) [(x A)] A x) (export/fn f [] (-> bool/T bool/T) id)',
    '(export/fn (id A) [(x A)] A x) (export/fn f [] bool/T (apply id true))',
    '(export/fn (id A) [(x A)] A x) (export/fn (use T) [(x T) (h (-> T T))] T (h x)) (export/fn f [] bool/T (use true id))',
    '(export/fn f [(x i32/T)] (-> i32/T) (lambda [] x))',
    '(export/fn f [] (-> i32/T bool/T bool/T) (lambda [_ _] true))',
    '(export/fn f [(x i32/T)] (-> i32/T (-> bool/T i32/T)) (lambda [n] (lambda [x] (if x n 0))))',
    '(export/type (F T) (-> T T)) (export/fn (f A) [] (F A) (lambda [x] x))',
    '(export/fn (use A) [(x A) (h (-> A A))] A (h x)) (export/fn f [] bool/T (use true (lambda [b] (! b))))',
    '(export/fn (use A B) [(x A) (h (-> A B))] B (h x)) (export/fn f [] bool/T (let y (use 1 (lambda [n] (< n 2))) y))',
    '(export/fn (f T) [] (array/T T) (array/literal T))',
    '(export/type (Vec T) (array/T T)) (export/fn (f T) [] (Vec T) (array/literal _))',
    '(export/fn f [] i32/T (array/get (array/literal _ 1 2) 0))',
    '(export/fn f [] i32/T (array/length (array/literal _ (array/literal _) (array/literal i32/T 1))))',
    '(export/fn f [] i32/T (array/length (array/literal _ (lambda [x] x) (lambda [(n i32/T)] n))))',
    '(export/fn f [] (array/T (array/T bool/T)) (array/literal _ (array/literal _) (array/literal bool/T true)))',
    '(export/fn f [] (array/T (-> i32/T i32/T)) (array/repeat (lambda [x] x) 3))',
    '(export/fn (pick A) [(a (array/T A)) (x A)] A x) (export/fn f [] i32/T (let n (pick (array/literal _) 2) n))',
    '(export/fn (id A) [(a A)] A a) (export/fn f [] (array/T i32/T) (id (array/literal _)))',
    '(export/fn f [(xs (array/T (-> i32/T i32/T)))] unit/T (array/set xs 0 (lambda [x] x)))',
    '(export/fn f [(xs (array/T bool/T))] unit/T (array/fill xs 0 true 3))',
    '(export/fn f [(xs (array/T bool/T))] unit/T (array/copy xs 0 (array/literal _) 0 0))',
    '(export/fn (f A) [(xs (array/T A))] A (array/get xs (- (array/length xs) 1)))',
    '(export/type (Vec T) (array/T T)) (export/fn f [(xs (Vec bool/T))] bool/T (array/get xs 0))',
    '(export/struct (Box A) [(mut value A)]) (export/fn (f T) [(b (Box (Box T)))] T (get (get b value) value))',
    '(export/struct I [(x i32/T)]) (export/struct B [(x bool/T)]) (export/fn f [(i I) (b B)] i32/T (if (get b x) (get i x) 0))',
    '(export/struct (Box A) [(x A)]) (export/type Flag (Box bool/T)) (export/fn f [(b Flag)] bool/T (get b x))',
    '(export/struct (Table A B) [(fs (array/T (-> B A)))]) (export/fn (f A B) [(t (Table B A))] (-> A B) (array/get (get t fs) 0))',
    '(struct S [(x bool/T)]) (fn f [(s S)] bool/T (get s x))',
    '(export/struct/opaque S [(x i32/T)]) (export/fn f [(s S)] i32/T (get s x))',
    '(export/fn f [] bool/T (let h (lambda [(x i32/T)] bool/T (< x 1)) (h 0)))',
    '(export/fn f [] (-> bool/T i32/T i32/T) (lambda [(b bool/T) n] (if b n 0)))',
    '(export/fn (f A) [] (-> A A) (lambda [(x A)] A x))',
    '(export/type (F A) (-> A A)) (export/fn (f A) [] (F A) (lambda [x] A x))',
    '(struct S []) (export/fn f [] bool/T (do (lambda [(x S)] true) true))',
    '(export/fn (use A B) [(x A) (h (-> A B))] B (h x)) (export/fn f [] bool/T (use 1 (lambda [x] bool/T (< x 2))))',
    '(export/struct Point [(x i32/T)]) (export/type P Point) (export/fn f [] P (new P 1))',
    '(export/struct (Box A) [(x A)]) (export/fn f [] i32/T (get (new Box 1) x))',
    '(export/struct (Box A) [(x A)]) (export/fn (f Box) [(v Box)] Box (get (new Box v) x))',
    '(export/struct (Tag A) []) (export/fn f [] (Tag bool/T) (new Tag))',
    '(export/struct (Box A) [(x A)]) (export/fn (f T) [(x T)] (Box T) (new (Box T) x))',
    '(export/struct (R A B) [(x A) (h (-> A B))]) (export/fn f [] bool/T (let r (new R 1 (lambda [n] (< n 2))) (apply (get r h) (get r x))))',
    '(export/struct S []) (export/fn f [] S (new S {}))',
    '(export/struct S [(mut x i32/T) (ok bool/T)]) (export/fn f [(x i32/T)] S (new S {ok true :x}))',
    '(export/struct S [(x i32/T :default 1) (y bool/T)]) (export/fn f [] S (new S {y false}))',
    '(export/struct (R A B) [(x A) (y B)]) (export/fn f [(y bool/T)] i32/T (get (new R {:y x 1}) x))',
    '(export/struct (Box A) [(x A)]) (export/fn (f T) [(x T)] (Box T) (new (Box T) {:x}))',
    '(export/struct S [(x i32/T)]) (export/fn f [(s S)] S (with s {}))',
    '(export/struct (Box A) [(x A) (mut y bool/T)]) (export/fn (f T) [(s (Box T)) (x T)] (Box T) (with s {y true :x}))',
    '(export/struct S [(x i32/T) (h (-> i32/T bool/T))]) (export/fn f [(s S)] S (with s {h (lambda [v] (< v 2))}))',
    '(export/struct (S A) [(xs (array/T A) :default (array/literal _))]) (export/fn f [] (S bool/T) (new {}))',
    '(export/enum Color (Red) (Blue)) (export/fn f [] Color (variant Color Red))',
    '(export/enum/opaque E (X) (Pair i32/T bool/T)) (export/type P E) (export/fn f [] E (variant P Pair 1 true))',
    '(export/enum (E A) (Some A)) (export/fn f [] unit/T (do (variant E Some true) ()))',
    '(export/enum (E A) (Some A) (None)) (export/fn (f T) [(x T)] (E T) (if true (variant _ Some x) (variant E None)))',
    '(export/enum (E A) (Some A)) (export/type (M X) (E X)) (export/fn f [] (M bool/T) (variant M Some true))',
    '(export/struct (S T) [(e (M T) :default (variant _ None))]) (export/type (M A) (E A)) (export/enum (E T) (Some T) (None)) (export/fn f [] (S bool/T) (new {}))',
    '(export/fn (g A B) [(h (-> A B)) (x A)] B (h x)) (export/fn f [] bool/T (g (lambda [x] (< x 1)) 0))',
    '(export/enum (E A) (First) (More A (E A))) (export/fn f [] (E i32/T) (variant _ More 1 (variant _ First)))',
    '(export/enum (E A B) (X A B)) (export/fn f [] (E i32/T bool/T) (variant (E _ bool/T) X 1 false))',
    '(export/enum (E A B) (X A B)) (export/fn f [] unit/T (do (variant (E i32/T _) X 1 false) ()))',
    '(export/struct (Pair A B) [(a A) (b B)]) (export/fn f [] bool/T (get (new (Pair _ bool/T) 1 true) b))',
    '(namespace n (export/enum/opaque E (X)) (export/struct S [(x E :default (variant _ X))])) (export/fn f [] n/S (new n/S {}))',
    '(export/fn f [(b bool/T)] i32/T (match b (true 1) (false 0)))',
    '(export/enum E (X bool/T bool/T)) (export/fn f [(e E)] i32/T (match e ((X true _) 1) ((X _ true) 2) ((X false false) 3)))',
    '(export/enum E (X) (Y)) (export/enum F (F E)) (export/fn f [(v F)] i32/T (match v ((F (X)) 1) ((F (Y)) 2)))',
    '(export/enum E (X i32/T)) (export/fn f [(e E)] E (match e ((:as (X n) both) :when (< n 1) both) (_ e)))',
  ]) assert.equal(body(input), declaration(input), input)

  for (const input of [
    defaults + '(export/fn f [] i32/T (g))',
    defaults + '(export/fn f [] i32/T (g 1 true false))',
    defaults + '(export/fn f [] i32/T (g 1 2))',
    defaults + '(export/fn f [] i32/T (apply g 1))',
    defaults + '(export/fn f [] i32/T (let h g (h 1)))',
    empty + '(export/fn f [] unit/T (do (empty) ()))',
    host + '(h false))',
    host + '(h :x 0))',
    host + '(h))',
    nested('(pick (empty) (array/literal bool/T true))'),
    nested('(let x (pick (empty) (trap)) (id x))'),
    nested('(id (pick (empty)))'),
    // Unresolved inner calls should be retried only when a slot was filled.
    nested('(do ' + '(id '.repeat(24) + '(empty)' + ')'.repeat(24) + ' (array/literal i32/T))'),
    nested('(let x (if true (empty) (array/literal i32/T)) (id x))'),
    branch('(if true (variant _ Some true) v)'),
    branch('(if true (variant _ Some 1) (trap))'),
    pick(':flag true :x true'),
    pick(':flag true false :x 1'),
    pick(':foo :y 1'),
    pick(':nope true'),
    pick('1 :x 2'),
    pick(':y 3 :x 1'),
    pick(':x 1'),
    pick(':flag true :x 2 1'),
    bounded + '(export/fn f [] i32/T (id 1))',
    bounded + '(export/fn f [] (-> bool/T bool/T) id)',
    bounded + '(export/fn (f T) [(x T)] T ((id T) x))',
    '(namespace n ' + bounded + ') ' + keyTrait + '(export/fn (f (K Key)) [(x K)] K (n/id x))',
    rowMatch('({ok true n _} 1) ({n _ ok true} 2) (_ 0)'),
    rowMatch('({ok a ok b} 1)'),
    rowMatch('({n a ok a} 1)'),
    rowMatch('({okk true} 1) (_ 0)'),
    rowMatch('({ok true} 1)'),
    '(export/struct S [(x bool/T) (y bool/T)]) (export/fn f [(v S)] i32/T (match v ({x true y true} 1) ({x false} 2)))',
    '(export/struct S [(x bool/T)]) (export/enum E (P S bool/T)) (export/fn f [(v E)] i32/T (match v ((P {} true) 1)))',
    '(export/enum E (P (array/T bool/T) bool/T)) (export/fn f [(v E)] i32/T (match v ((P (:array :rest) true) 1)))',
    arrayMatch('((:array _ :rest) 1) ((:array true) 2) (_ 0)'),
    arrayMatch('((:array :rest tail extra) 1) (_ 0)'),
    arrayMatch('((:array a a) 1) (_ 0)'),
    arrayMatch('((:array) 0)'),
    arrayMatch('((:array _ :rest) 1)'),
    arrayMatch('((:array) 0) ((:array true :rest) 1)'),
    '(export/fn (id A) [(x A)] A x) (export/fn f [] bool/T ((id) true))',
    '(export/fn (id A) [(x A)] A x) (export/fn f [] bool/T ((id Unknown) true))',
    '(export/fn (id A) [(x A)] A x) (export/fn f [] bool/T ((id (array/T _)) true))',
    '(export/fn (id A) [(x A)] A x) (export/fn f [] bool/T ((id (-> _ _)) true))',
    '(export/fn (id A) [(x A)] A x) (export/fn f [] bool/T ((id (array/T (array/T _))) (array/literal bool/T true)))',
    '(export/fn (id A) [(x A)] A x) (export/fn f [] bool/T ((id bool/T) 1))',
    '(export/fn (id A) [(x A)] A x) (export/fn f [] bool/T ((id Missing Missing)))',
    '(export/fn (id A) [(x A)] A x) (export/fn f [] bool/T ((id Missing Missing) true))',
    '(export/fn (k A B) [(x A)] A x) (export/fn f [] bool/T ((k _ _) true))',
    '(export/fn (k A) [] i32/T 1) (export/fn f [] i32/T ((k (array/T _))))',
    '(export/fn f [(id (-> bool/T bool/T))] bool/T ((id bool/T) true))',
    '(export/fn f [] bool/T ((missing bool/T) true))',
    '(export/fn f [] f64/T (f64/reinterpret-i64 true))',
    '(export/fn f [] i32/T (i32/truncate-saturating-f64 1))',
    '(export/fn f [] bool/T (f64/= 1 1))',
    string('("x" 1) (_ :when true 2)'),
    string('((:or "a" "\\u0061") 1) (_ 2)'),
    string('("🌕" 1) ("🌕" 2) (_ 0)'),
    string('((:or "a" "b") 1) ("a" :when true 2) (_ 0)'),
    tagged('((A "x" _) 1) ((A _ true) 2)'),
    tagged('((A "x" true) 1) ((A "x" false) 2) ((A "x" _) 3) (_ 0)'),
    '(export/struct S [(x i32/T)]) (export/fn f [(s S)] unit/T (set s x 1))',
    '(export/struct S [(mut count i32/T) (court i32/T)]) (export/fn f [(s S)] unit/T (set s coust 1))',
    '(export/struct S [(mut count i32/T) (court i32/T)]) (export/fn f [(s S)] unit/T (set s cort 1))',
    '(export/struct (S A) [(x A)]) (export/fn f [(s (S bool/T))] unit/T (set s x false))',
    '(export/struct S [(mut x i32/T)]) (export/fn f [(s S)] unit/T (set s y 1))',
    '(export/struct S [(mut x i32/T)]) (export/fn f [(s S)] i32/T (set s x 1))',
    integer('((:range -2147483648 2147483646) 1)'),
    integer('((:range -2147483648 0) 1) ((:range 1 2147483647) 2) (_ 0)'),
    integer('((:range 0 1) 1) ((:range 2 3) 2) ((:range 0 3) 3) (_ 4)'),
    integer('((:or (:range 1 3) 3) 0) (_ 1)'),
    integer('((:range -2147483648 2147483647) :when false 0)'),
    match('((Empty) 0) ((Pair (:range -2147483648 0) _) 1)'),
    match('((Pair (:range 0 2) true) 1) ((Pair (:range 2 4) false) 2) ((Pair 2 _) 3) (_ 0)'),
    '(export/fn f [] (array/T i32/T) (array/literal i32/T true))',
    '(export/fn f [] i32/T (array/get (array/literal _ 2 true) 0))',
    '(export/fn f [] (array/T bool/T) (array/literal _ true 2))',
    '(export/fn f [] i32/T (array/literal _ 1))',
    '(export/fn f [] i32/T (array/length (array/literal _)))',
    '(export/fn f [] i32/T (array/length (array/literal _ (array/literal _) 3)))',
    '(export/fn f [] (array/T bool/T) (array/repeat 1 2))',
    reordered('((:or (A x _) (B x _)) 0)'),
    reordered('((:or (A x _) (B _ y)) 0)'),
    reordered('((:or (A _ _) (B flag x)) 0)'),
    reordered('((:or (A x _) (B _ x)) :when true x)'),
    match('((Empty) 0) ((:as (Empty) item) 1) (_ 2)'),
    match('((Empty) 0) ((:or (Empty) (Pair _ _)) :when true 1) (_ 2)'),
    match('((:or (Pair x _) (Pair y _)) 0) (_ 1)'),
    match('((Pair _ true) 1) ((Pair _ (:or true false)) 2) ((Empty) 3)'),
    match('((:or (Pair _ true) (Empty)) 0)'),
    '(export/fn f [(b bool/T)] i32/T (match b ((:or true true) 1) (_ 0)))',
    match('((Empty) 1) ((Empty) 2) (_ 0)'),
    match('((Pair _ _) 0) ((Pair x _) :when true x) (_ 1)'),
    match('((Empty) 1) ((Pair x _) x) (_ 0)'),
    match('(_ 0) ((Empty) 1)'),
    match('((Empty) 1)'),
    match('((Pair x flag) :when flag x) ((Empty) 1)'),
    match('(_ :when true 1)'),
    match('((Pair x _) x) (_ true)'),
    match('((Empty) true) (_ 0)'),
    match('((Empty) true) (_ false)'),
    match('((Pair x _) :when x x) (_ 0)'),
    match('((Pair x) x) (_ 0)'),
    match('((Empty x) 1) (_ 0)'),
    match('((Emty) 1) (_ 0)'),
    match('((Pair x x) 1) (_ 0)'),
    match('((Pair x _) x) (_ x)'),
    match('((Pair _ _) _) (_ 0)'),
    '(export/enum (E A) (X A) (Y)) (export/type (M T) (E T)) (export/fn f [(e (M bool/T))] i32/T (match e ((Y) 1)))',
    '(export/fn (g A) [(x A) (y A)] A x) (export/fn f [] i32/T (g 1 true))',
    '(export/fn (g A) [(x A)] A x) (export/fn f [] bool/T (g 1))',
    '(export/fn (g A) [(x A)] A x) (export/fn f [] bool/T (g))',
    '(export/fn (g A) [] i32/T 1) (export/fn f [] i32/T (g))',
    '(export/fn (g A) [(x (array/T A))] A (trap)) (export/fn f [] i32/T (g 1))',
    '(export/fn (g A) [(x A) (y (array/T A))] A x) (export/fn f [(v (array/T bool/T))] i32/T (g 1 v))',
    '(export/fn (g A) [(x A)] A x) (export/fn f [] i32/T (apply g))',
    '(export/fn (g A) [(x A) (y A)] A x) (export/fn f [] i32/T (apply g 1 true))',
    '(export/fn f [] i32/T (+ 1 false))',
    '(export/fn f [] i32/T (unknown 1))',
    '(export/fn g [(x i32/T)] i32/T x) (export/fn f [] i32/T (g true))',
    '(export/fn g [(x i32/T)] i32/T x) (export/fn f [] i32/T (g))',
    '(export/fn f [(g (-> i32/T bool/T))] bool/T (apply g false))',
    '(namespace n (fn g [] i32/T 1)) (export/fn f [] i32/T (n/g))',
    '(export/struct Point [(x i32/T)]) (export/fn f [] Point (new Point true))',
    '(export/struct (Box A) [(x A) (y A)]) (export/fn f [] unit/T (do (new Box 1 true) ()))',
    '(export/struct (Tag A) []) (export/fn f [] unit/T (do (new Tag) ()))',
    '(namespace lib :as d (export/struct (S A) [(x A)])) (export/fn f [] (d/S i32/T) (new d/S true))',
    '(export/struct (Box A) [(x A)]) (export/fn f [] (Box bool/T) (new (Box bool/T) 1))',
    '(export/struct S [(mut x i32/T) (y bool/T :default true)]) (export/fn f [] S (new S {}))',
    '(export/struct S [(x i32/T)]) (export/fn f [(x i32/T)] S (new S {x 1 :x}))',
    '(export/struct S [(x i32/T)]) (export/fn f [(x i32/T) (s S)] S (with s {:x x 1}))',
    '(export/struct S [(count i32/T) (court bool/T)]) (export/fn f [] S (new S {coust 1 court true}))',
    '(export/struct S [(count i32/T) (court bool/T)]) (export/fn f [(count i32/T) (s S)] S (with s {:count coust true}))',
    '(export/struct S [(value i32/T)]) (export/fn f [(s S)] S (with s {valu 1 value 2}))',
    '(export/struct S [(x i32/T)]) (export/fn f [] S (new S {x false}))',
    '(export/struct S [(x i32/T)]) (export/fn f [(x bool/T) (s S)] S (with s {:x}))',
    '(export/struct S [(x i32/T)]) (export/fn f [] S (new S {x (if true 1 false)}))',
    '(export/struct S [(x i32/T)]) (export/fn f [(s S)] S (with s {x (+ 1 false)}))',
    '(export/struct (Box A) [(x A) (y A)]) (export/fn f [] unit/T (do (new Box {y true x 1}) ()))',
    '(namespace lib :as d (export/struct (S A) [(x A)])) (export/fn f [(s (d/S i32/T))] (d/S i32/T) (with s {x false}))',
    '(namespace lib :as d (export/struct (S A) [(x A)])) (export/fn f [] (d/S i32/T) (new d/S {x false}))',
    '(export/struct S [(count i32/T)]) (export/fn f [(coun i32/T)] S (new S {:coun}))',
    '(export/struct S [(x i32/T)]) (export/fn f [] S (new S {:x}))',
    '(export/struct S [(x bool/T :default 0)]) (export/fn f [] S (new S {}))',
    '(export/struct (Box A) [(x A :default 1)]) (export/fn f [] (Box i32/T) (new {}))',
    '(export/struct S [(x i32/T :optional)]) (export/fn f [] S (new S {}))',
    '(export/enum E (Some bool/T)) (export/fn f [] E (variant E Som true))',
    '(export/enum E (Some bool/T)) (export/fn f [] E (variant E Some))',
    '(export/enum E (None)) (export/fn f [] E (variant E None true))',
    '(export/enum (E A) (Some A)) (export/fn f [] (E bool/T) (variant _ Some 1))',
    '(export/enum (E A) (X A A)) (export/fn f [] unit/T (do (variant E X true 1) ()))',
    '(export/enum (E A) (X)) (export/fn f [] unit/T (do (variant E X) ()))',
    '(export/fn f [] bool/T (variant _ X))',
    '(export/fn f [] unit/T (do (variant _ X) ()))',
    '(export/enum E (X i32/T)) (export/struct S [(e E :default (variant _ X))]) (export/fn f [] S (new {}))',
    '(export/enum E (X)) (export/struct S [(e E :default (variant _ Y))]) (export/fn f [] S (new {}))',
    '(export/struct S [(e i32/T :default (variant _ X))]) (export/fn f [] S (new {}))',
    '(export/enum (E A B) (X A)) (export/fn f [] unit/T (do (variant (E i32/T _) X 1) ()))',
    '(export/enum (E A) (X A)) (export/fn f [] (E bool/T) (variant (E _) X 1))',
    '(export/enum E (Alpha)) (export/struct S [(x E :default (variant _ Alpa))]) (export/fn f [] S (new S {}))',
    '(export/enum E (X bool/T bool/T)) (export/fn f [(e E)] i32/T (match e ((X true _) 1) ((X _ true) 2)))',
    '(export/enum E (X bool/T bool/T)) (export/fn f [(e E)] i32/T (match e ((X true _) 1) ((X _ true) 2) ((X true true) 3) (_ 4)))',
    '(export/enum E (X bool/T)) (export/fn f [(e E)] i32/T (match e ((X true) 1) ((X false) 0) (_ 2)))',
    '(export/enum E (X) (Y)) (export/enum F (F E)) (export/fn f [(v F)] i32/T (match v ((F (X)) 1)))',
    '(export/enum E (X i32/T)) (export/fn f [(e E)] i32/T (match e ((:as (X x) x) x)))',
    '(export/fn f [(b bool/T)] i32/T (match b))',
    match('((Pair x _) x) ((Pair _ _) 0)'),
    '(export/fn f [] bool/T 1)',
    '(export/fn f [(x i32/T)] bool/T x)',
    '(export/fn f [] i32/T (if 1 2 3))',
    '(export/fn f [] bool/T (if true 1 2))',
    '(export/fn f [] i32/T (if true false 3))',
    '(export/fn f [] i32/T (if true 1 (if true true 2)))',
    '(export/fn f [] i32/T (if true 1 (do true false)))',
    '(export/fn f [] i32/T (if true 1))',
    '(export/fn f [] i32/T (if true 1 missing))',
    '(export/fn f [] i32/T (let x x x))',
    '(export/fn f [] i32/T (do (let x 1 x) x))',
    '(export/fn f [] i32/T (let/* [(x y) (y 1)] x))',
    '(export/fn f [(_ i32/T)] i32/T _)',
    '(export/fn (f A B) [(x A)] B x)',
    '(export/fn f [(x (array/T bool/T))] (array/T i32/T) x)',
    '(export/fn f [(x (-> i32/T))] (-> bool/T) x)',
    '(namespace a (export/struct T [])) (namespace b (export/struct T [])) (export/fn f [(x a/T)] b/T x)',
    '(export/struct S [(x i32/T)]) (export/fn f [(s S)] bool/T (get s x))',
    '(namespace n (struct S [(x i32/T)])) (fn f [(s n/S)] i32/T (get s x))',
    '(namespace m :as n (export/struct (S A) [(value A)])) (export/fn f [(s (n/S i32/T))] i32/T (get s bad))',
    '(export/struct S [(value i32/T)]) (export/fn f [(s S)] i32/T (get s valu))',
    '(export/struct S [(count i32/T) (court bool/T)]) (export/fn f [(s S)] i32/T (get s coust))',
    '(export/struct S [(value i32/T) (mut value bool/T)]) (export/fn f [(s S)] i32/T (get s value))',
    '(export/fn f [] bool/T\r\n  (do "😀" missing true))',
    '(export/fn f [] (-> i32/T bool/T) (lambda [] true))',
    '(export/fn f [] (-> i32/T bool/T bool/T) (lambda [x] true))',
    '(export/fn f [] (-> i32/T bool/T bool/T) (lambda [x x] true))',
    '(export/fn f [] (-> i32/T bool/T) (lambda [x] (! x)))',
    '(export/fn f [] (-> i32/T bool/T) (lambda [x] x))',
    '(export/fn f [] (-> bool/T bool/T) (lambda [_] _))',
    '(export/fn f [] (-> i32/T bool/T) (lambda [(x bool/T)] x))',
    '(export/fn f [] (-> i32/T bool/T) (lambda [x] i32/T x))',
    '(export/fn f [] (-> i32/T bool/T) (lambda [x] bool/T x))',
    '(export/fn f [] (-> i32/T bool/T) (lambda [(x Missing)] true))',
    '(export/fn f [] (-> i32/T bool/T) (lambda [x] Missing true))',
    '(export/fn f [] (-> i32/T i32/T bool/T) (lambda [x (x i32/T)] true))',
    '(export/fn f [] (-> i32/T i32/T bool/T) (lambda [(x i32/T) x] true))',
  ]) {
    const message = body(input, 1).replace('<stdin>', entry)
    rejectDeclaration(input, message)
  }
  // Check labeled arguments in written order.
  for (const [input, written] of [
    ['(export/fn (g A) [(x A) (y A)] A x) (export/fn f [] bool/T (g :y true :x 1))',
      ":1:74: argument :x of 'g' expects bool/T, got i32/T"],
    ['(export/fn g [(x i32/T) (y bool/T)] i32/T x) (export/fn f [] i32/T (g :y 1 :x true))',
      ":1:74: argument :y of 'g' expects bool/T, got i32/T"],
  ]) {
    assert.equal(body(input, 1), '<stdin>' + written)
    rejectDeclaration(input, entry + written)
  }
  for (const [input, diagnostic] of [
    ['(export/fn f [] i32/T (text/code-unit-at "abc" true))', /argument 2 .* expects i32\/T, got bool\/T/],
    ['(export/fn f [] text/T (text/slice 1 0 1))', /argument 1 .* expects text\/T, got i32\/T/],
    ['(export/fn f [] text/T (text/from-code-units (array/literal bool/T true) 0 1))', /expects .*i32\/T.*got .*bool\/T/],
    ['(export/fn f [] i32/T (text/code-unit-length))', /expects 1 argument, got 0/],
    ['(export/fn f [] i64/T (i64/literal "9223372036854775808"))', /signed decimal/],
    ['(export/fn f [] i64/T (i64/literal "+-2"))', /signed decimal/],
    ['(export/fn f [] i64/T (i64/literal 1))', /quoted decimal/],
    ['(export/struct S [(mut x i32/T)]) (export/fn f [(s S)] unit/T (set s x false))', /field 'x' expects i32\/T, got bool\/T/],
    ['(export/fn f [] unit/T (set 1 x 1))', /expected a record, got i32\/T/],
    [integer('((:range 2 1) 1) (_ 0)'), /lower bound exceeds upper bound/],
    [integer('((:range 0 1.5) 1) (_ 0)'), /expected an i32\/T literal/],
    [integer('(-2147483649 1) (_ 0)'), /expected an i32\/T literal/],
    [integer('(2147483648 1) (_ 0)'), /expected an i32\/T literal/],
    ['(export/struct S [(x i32/T :default 0)]) (export/fn f [] S (new S))', /expects 1 field, got 0/],
    ['(export/struct S []) (export/fn f [] S (new S 1))', /expects 0 fields, got 1/],
    ['(export/fn f [] bool/T (variant bool/T X))', /expected an enum.*bool\/T/i],
    ['(namespace n (export/enum/opaque E (X))) (export/fn f [] n/E (variant n/E X))', /opaque.*n\/E/i],
    ['(namespace n (export/enum/opaque E (X))) (export/fn f [(e n/E)] i32/T (match e ((X) 0)))', /opaque.*n\/E/i],
    ['(namespace n (export/enum/opaque E (X))) (export/struct S [(e n/E :default (variant _ X))]) (export/fn f [] S (new {}))', /opaque.*n\/E/i],
    ['(namespace m (export/struct/opaque T [])) (export/fn f [] m/T (new m/T))', /opaque record 'm\/T'/],
    ['(export/fn f [] i32/T (with 1 {}))', /expected a record, got i32\/T/],
    ['(namespace m (export/struct/opaque T [])) (export/fn f [(s m/T)] m/T (with s {}))', /opaque record 'm\/T'/],
    ['(export/fn f [] i32/T (get 1 x))', /expected a record, got i32\/T/],
    ['(export/enum E (X)) (export/fn f [(e E)] i32/T (get e x))', /expected a record, got E/],
    ['(namespace n (export/struct/opaque S [(x i32/T)])) (export/fn f [(s n/S)] i32/T (get s x))', /opaque.*n\/S|n\/S.*opaque/i],
    ['(export/fn f [] (array/T i32/T) (array/repeat 1 true))', /argument 2 of 'array\/repeat' expects i32\/T, got bool\/T/],
    ['(export/fn f [] (array/T i32/T) (array/repeat 1))', /expects 2 arguments, got 1/],
    ['(export/fn f [] unit/T (array/set 1 0 true))', /expected an array, got i32\/T/],
    ['(export/fn f [(a (array/T bool/T))] unit/T (array/set a false true))', /argument 2 .* expects i32\/T, got bool\/T/],
    ['(export/fn f [(a (array/T bool/T))] unit/T (array/set a 0 1))', /argument 3 .* expects bool\/T, got i32\/T/],
    ['(export/fn f [(a (array/T bool/T))] unit/T (array/fill a 0 true false))', /argument 4 .* expects i32\/T, got bool\/T/],
    ['(export/fn f [(a (array/T bool/T))] unit/T (array/copy a 0 1 0 0))', /expected an array, got i32\/T/],
    ['(export/fn f [(a (array/T bool/T)) (b (array/T i32/T))] unit/T (array/copy a 0 b 0 0))', /destination of 'array\/copy' expects bool\/T, got i32\/T/],
    ['(export/fn f [] i32/T (array/length true))', /expected an array, got bool\/T/],
    ['(export/fn f [] i32/T (array/get false 0))', /expected an array, got bool\/T/],
    ['(export/fn f [(xs (array/T bool/T))] bool/T (array/get xs true))', /argument 2 of 'array\/get' expects i32\/T, got bool\/T/],
    ['(export/fn f [(xs (array/T bool/T))] bool/T (array/get xs))', /'array\/get' expects 2 arguments, got 1/],
    ['(export/fn f [] bool/T (ref/same 1 1))', /expected a GC reference, got i32\/T/],
    ['(export/fn (f A) [(x A)] bool/T (ref/same x x))', /expected a GC reference, got A/],
    ['(export/struct A []) (export/struct B []) (export/fn f [(x A) (y B)] bool/T (ref/same x y))', /expects A, got B/],
    ['(export/fn f [] i32/T (array/length))', /'array\/length' expects 1 argument, got 0/],
  ]) {
    assert.match(declaration(input, 1), diagnostic)
    assert.match(body(input, 1), diagnostic)
  }
  for (const number of ['1.5', '-2147483649', '2147483648', '1e400']) {
    const input = '(export/fn f [] i32/T ' + number + ')'
    assert.match(declaration(input, 1), /expected an i32\/T literal/)
    assert.match(body(input, 1), /expected an i32\/T literal/)
  }
  assert.equal(body('(export/fn g [] i32/T false) (export/fn f [] i32/T (g))'), '(-> i32/T)')
  assert.equal(body('(export/fn (id A) [(x A)] A x) (export/fn f [] i32/T (let h id (h 1)))'), '(-> i32/T)')
  assert.match(body('(export/fn g [] bool/T true) (export/fn f [(g bool/T)] bool/T (g))', 1), /expected a function/)
  assert.equal(body('(export/fn f [] unit/T (while false ()))'), '(-> unit/T)')
  assert.match(body('(export/fn f [] unit/T (while 0 ()))', 1), /argument 1 of 'while'/)
  assert.match(body('(export/fn f [] unit/T (while false 1))', 1), /argument 2 of 'while'/)
  assert.match(body('(export/fn f [] unit/T (return false))', 1), /argument 1 of 'return'/)
  assert.match(body('(export/fn f [] (array/T text/T) (array/new-default text/T 2))', 1), /defaultable/)
  // Header inspection deliberately does not check the function body.
  assert.equal(query('(export/fn f [] bool/T 1)'), '(-> bool/T)')
  assert.match(query('(fn f [] 1)', 1), /written result type/)
  assert.match(query('(export/fn f [(x (type/of Trait Item A))] A x)', 1), /unknown trait 'Trait'/)
}

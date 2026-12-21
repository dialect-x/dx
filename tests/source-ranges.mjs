import {localCompiler} from '../tools/local-compiler.mjs'
import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdtempSync, readdirSync, readFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {toolModule} from '../tools/standalone.mjs'
import {rangesOf, standaloneReader} from '../tools/reader.mjs'
import {transfer} from '../tools/transfer.mjs'

const seed = process.env.DX_COMPILER || localCompiler()
const compiler = standaloneReader(seed)

const dir = mkdtempSync(join(tmpdir(), 'dx-ranges-'))
const wasm = join(dir, 'ranges.wasm')
function run(input, ...args) {
  const result = spawnSync('wasmtime', ['run', '-W', 'gc=y,function-references=y,tail-call=y', wasm, ...args],
    {input, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024})
  if (result.error) throw result.error
  return result
}

function inspect(source, ...args) {
  const result = run(source, ...args)
  assert.equal(result.status, 0, result.stderr)
  return JSON.parse(result.stdout)
}

function compare(label, source) {
  const expected = rangesOf(compiler, label, source)
  const ranges = inspect(source)
  assert.equal(ranges.length, expected.length, label)
  for (const [index, range] of expected.entries()) {
    assert.deepEqual(ranges[index], range, label + ' range ' + index)
  }
  return ranges.length
}

try {
  execFileSync('./dx', ['build', 'compiler/range.dx', '-o', wasm])

  // Retaining a document must prevent further writes through either input handle.
  {
    const reader = toolModule(seed, resolve('compiler/span.dx'))
    const batches = []
    const api = new WebAssembly.Instance(reader, {reader: {
      ranges(count) { batches.push(count) }, hit() {}, contains() { assert.fail() }, argument() { assert.fail() },
    }}).exports
    const input = api['text-buffer'](1)
    const name = api['text-buffer'](1)
    const page = new DataView(api.memory.buffer)
    page.setUint16(0, 97, true)
    for (const field of [input, name]) api['copy-units'](field, 0, 1)
    const [parsed, view, units, skip] = api.document(input, name, 'a', null, 1, 0)
    assert.deepEqual([view, units, skip], [null, 1, 0])
    assert.equal(api.units(api['document-error'](parsed)), 0)
    page.setUint16(0, 41, true)
    for (const field of [input, name]) {
      assert.throws(() => api['copy-units'](field, 0, 1), WebAssembly.RuntimeError)
    }
    assert.equal(api.memory.buffer.byteLength, 65536)
    assert.throws(() => api.memory.grow(1), RangeError)

    const {inputText, readText} = transfer(api)
    // Null reuses the input while empty text replaces the entire file or reports no insertions.
    const edit = (name, text) => {
      const result = api[name](inputText(text), inputText('input.dx'))
      assert.equal(api.units(api['edit-error'](result)), 0)
      return api['edit-source'](result)
    }
    assert.equal(edit('format-file', '(x)'), null)
    assert.equal(edit('repair', '(x)'), null)
    assert.equal(readText(edit('format-file', ' \t')), '')
    assert.equal(readText(edit('repair-edits', '(x)')), '')
    assert.equal(compiler.format('input.dx', ' \t'), '')
    assert.equal(compiler.repair('input.dx', '(x)', true), '')

    // A complete page must be delivered exactly once even at the end of the file.
    for (const [count, expected] of [[0, []], [8192, [8192]], [8193, [8192, 1]]]) {
      const source = 'λ '.repeat(count)
      const result = api.ranges(inputText(source), inputText('input.dx'))
      assert.equal(api.units(api['edit-error'](result)), 0)
      assert.equal(readText(api['edit-source'](result)), '')
      assert.deepEqual(batches.splice(0), expected)
      assert.deepEqual(compiler.form_ranges('input.dx', source),
        Array.from({length: count}, (_, i) => [2 * i, 2 * i + 1]))
    }
  }

  // The host can supply units that no UTF-8 source file can contain.
  // A source and its label must never complete one another's surrogate pair.
  for (const method of ['form_ranges', 'document', 'format', 'repair']) {
    assert.throws(() => compiler[method]('input.dx', 'x\r\n;🙂\ud800\nok'),
      {name: 'Error', message: 'input.dx:2:3: unpaired UTF-16 surrogate'})
    assert.throws(() => compiler[method]('bad\udc00', 'ok'),
      {name: 'Error', message: '<label>:1:4: unpaired UTF-16 surrogate'})
    assert.throws(() => compiler[method]('\udc00', 'x\ud800'),
      {name: 'Error', message: '<label>:1:1: unpaired UTF-16 surrogate'})
  }
  const invalid = '(replace (atom a) "x\udc00")'
  for (const read of [() => compiler.compileRequest(invalid), () => compiler.command(['--json', invalid, 'a.dx'])]) {
    assert.throws(read, {name: 'Error', message: '<selector>:1:21: unpaired UTF-16 surrogate'})
  }
  assert.throws(() => compiler.document('input.json', '"🙂\udfff"'),
    {name: 'Error', message: 'input.json: unpaired UTF-16 surrogate at offset 3'})
  assert.throws(() => compiler.document('\ud800', 'null'),
    {name: 'Error', message: '<label>:1:1: unpaired UTF-16 surrogate'})

  // Split a valid pair at the edge of a transfer page in both input and output.
  const prefix = ';'.padEnd(32767, '.') + '🙂\r\n'
  const label = 'p'.repeat(32767) + '𐐷.dx'
  const source = prefix + '(λ x)'
  const {roots} = compiler.document(label, source)
  const offset = prefix.length
  assert.deepEqual(compiler.form_ranges(label, source),
    [[offset + 1, offset + 2], [offset + 3, offset + 4], [offset, offset + 5]])
  assert.equal(compiler.format(label, source), source)
  assert.equal(compiler.format(label, prefix + '  (λ x)'), source)
  assert.throws(() => compiler.form_ranges(label, prefix + ')'),
    {message: label + ':2:1: unexpected closing delimiter )'})
  const replace = compiler.compileRequest(prefix + '(replace (atom x) "🙂")')
  const patch = compiler.matches(replace, {source, label, roots}, true, 'details')
  assert.equal(patch.updated, prefix + '(λ "🙂")')
  assert.deepEqual(patch.nodes, [{path: label, line: 2, column: 4, start: offset + 3, end: offset + 4,
    text: 'x', replacement: '"🙂"'}])

  const preview = compiler.matches(replace, {source, label, roots}, false, 'preview', true)
  const summary = []
  assert.equal(preview.render(text => summary.push(text)), 1)
  assert.deepEqual(summary, [label + ':2:4: x => "🙂"'])
  const sourceOnly = compiler.matches(replace, {source, label, roots}, true, 'source')
  assert.deepEqual(sourceOnly, {count: 1, nodes: [], updated: patch.updated})
  const rows = []
  const word = 'x'.repeat(32767) + '🙂'
  const filter = compiler.compileRequest('(any (atom absent) (atom ' + word + '))')
  assert.equal(filter.skipped('other'), true)
  assert.equal(filter.skipped(word), false)
  assert.equal(filter.skipped(word.slice(1)), true)
  assert.equal(filter.skipped(source, roots), false)
  const {roots: fresh} = compiler.document(label, source)
  assert.equal(filter.skipped(source, fresh), true)
  assert.equal(compiler.compileRequest('(replace (atom absent) x)').skipped(source, roots), true)
  assert.equal(compiler.matches(filter, {source, label, roots}, false, 'details').count, 0)
  const query = compiler.compileRequest('(form λ)')
  assert.equal(compiler.spans(query, {roots}, true, row => rows.push(row)), 1)
  assert.deepEqual(rows, [`(span ${JSON.stringify(label)} ${offset} ${offset + 5})`])

  // Exercise both sides of the slicing threshold inside one overlapping match.
  const inner = [511, 512, 513].map(size => '(f ' + 'x'.repeat(size - 4) + ')')
  const original = '(outer ' + inner.join(' ') + ')'
  const document = compiler.document('p', original)
  const listing = compiler.matches(compiler.compileRequest('(form)'), document, false, 'preview', true)
  const chunks = []
  assert.equal(listing.render(chunk => chunks.push(chunk)), 4)
  const expected = [original, ...inner].map(form => 'p:1:' + (original.indexOf(form) + 1) + ': ' + form)
  assert.equal(chunks.join('\n'), expected.join('\n'))

  const nested = '; ]\r\n(😀 ["a\\"b" -0])'
  const written = [[6, 8], [10, 16], [17, 19], [9, 20], [5, 21]]
  assert.deepEqual(rangesOf(compiler, 'nested', nested), written)
  assert.deepEqual(inspect(nested), written)
  assert.deepEqual(inspect(nested, '--values'), [
    [5, 21, 'group', 40, 2], [6, 8, 'symbol', '😀'],
    [9, 20, 'group', 91, 3], [9, 10, 'symbol', 'list'],
    [10, 16, 'text', 'a"b'], [17, 19, 'number', '-0', '-9223372036854775808'],
  ])
  assert.deepEqual(inspect('[😀 😀]', '--values'), [
    [0, 7, 'group', 91, 3], [0, 1, 'symbol', 'list'], [1, 3, 'symbol', '😀'], [4, 6, 'symbol', '😀'],
  ])
  assert.deepEqual(inspect('(new {:x})', '--values').slice(-3), [
    [5, 6, 'keyword', 'fields'], [6, 8, 'symbol', 'x'], [6, 8, 'symbol', 'x'],
  ])
  compare('sugar', '[] {} (new {:x}) (with p {a :key :b}) (with {:map 2}) (new T x {:k 1})')
  compare('atoms', 'same same :same ::other :true true false null null? (new Foo {:x :y})')
  compare('numbers', '0 -0 -0.0 1.20e+2 1e400 -1e400 -1e-400 5e-324 9007199254740993 ' +
    '1.7976931348623157e308 2.2250738585072014e-308 01 -01 +1 .5 1. 1e+ - 0xff')
  const decimals = Array.from({length: 701}, (_, i) => (i % 2 ? '-' : '') +
    '1.234567890123456789e' + (i - 350))
  compare('generated', decimals.map(n => '(new {x [' + n + '] :y})').join(' ; number\n'))
  compare('empty', ', ; [ignored]')
  compare('mixed', 'a, (😀 [a,a] {:key 1}) ;} ""\r\n[]\u2003true\u0085null\r;end\rx')
  compare('strings', String.raw`"a\";]" "\\" "\uD83D\uDE00" "😀"`)
  compare('deep', '('.repeat(4096) + 'x' + ')'.repeat(4096))
  for (const [source, diagnostic] of [
    [')', '1:1: unexpected closing delimiter )'],
    ['(😀]', '1:3: unexpected closing delimiter ]'],
    ['[\r\n {x', '2:2: unclosed delimiter, expected }'],
    ['(new Foo {:true})', "1:11: expected a name after ':'"],
    ['😀 :', "1:3: expected a name after ':'"],
    ['"\\uD800"', '1:2: invalid string literal'],
    ['"\\uDC00"', '1:2: invalid string literal'],
    ['"a😀\\q"', '1:5: invalid string literal'],
    ['a\rb\r\n😀\n𐐷}', '4:2: unexpected closing delimiter }'],
    ['"abc', '1:1: invalid string literal'],
    ['"\\q"', '1:3: invalid string literal'],
  ]) {
    assert.throws(() => compiler.form_ranges('<stdin>', source), {message: '<stdin>:' + diagnostic})
    const result = run(source)
    assert.equal(result.status, 1)
    assert.equal(result.stdout, '')
    assert.equal(result.stderr, '<stdin>:' + diagnostic + '\n')
  }

  const folders = ['compiler', 'std', 'tools', 'app', 'tests', 'tests/fixtures']
  for (const folder of folders) {
    const files = readdirSync(folder).filter(file => file.endsWith('.dx')).sort()
    // Batch Wasmtime launches by directory, keeping each file independently readable.
    const source = files.map(file => {
      const path = join(folder, file)
      const text = readFileSync(path, 'utf8')
      compiler.form_ranges(path, text)
      return text
    }).join('\n')
    console.log(folder, files.length, 'files,', compare(folder, source), 'ranges')
  }
} finally {
  rmSync(dir, {recursive: true, force: true})
}

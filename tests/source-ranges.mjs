import {localCompiler} from '../tools/local-compiler.mjs'
import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdtempSync, readdirSync, readFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {rangesOf, standaloneReader} from '../tools/reader.mjs'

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

import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {compileStandalone} from '../tools/standalone.mjs'

const [compiler, ucd] = process.argv.slice(2)
assert(compiler && ucd, 'Usage: node verify/unicode.mjs COMPILER.wasm UCD_DIRECTORY')
assert.equal(process.versions.unicode, '17.0', 'Use a Node runtime with Unicode 17.0 for character, casing and normalization checks')
const dir = mkdtempSync(join(tmpdir(), 'dx-unicode-'))
try {
  process.env.DX_CACHE_DIR = join(dir, 'cache')
  execFileSync('tools/unicode.sh', [resolve(ucd)], {env: {...process.env, DX_COMPILER: resolve(compiler)}})
  const file = join(ucd, 'CaseFolding.txt')
  const expected = new Map()
  for (const [, key, sequence] of readFileSync(file, 'utf8').matchAll(/^([A-F0-9]+); [CF]; ([A-F0-9 ]+);/gm)) {
    expected.set(parseInt(key, 16), String.fromCodePoint(...sequence.split(' ').map(s => parseInt(s, 16))))
  }
  assert.equal(expected.size, 1585)

  const path = join(dir, 'probe.dx')
  const compile = (...names) => compileStandalone(resolve(compiler), path, 'emit', {names})
  const base = '(fn value [] i32/T 42)\n'
  writeFileSync(path, base, {flag: 'wx'})
  const original = compile('value')
  writeFileSync(path, '(import std/unicode)\n(import std/grapheme)\n' + base)
  assert.deepEqual(compile('value'), original)
  console.log('Identical unused import build in bytes:', original.length)
  const properties = {
    'is-letter': /\p{Letter}/u,
    'is-digit': /\p{Decimal_Number}/u,
    'is-whitespace': /\p{White_Space}/u,
    'is-scalar': /\P{Surrogate}/u,
  }
  writeFileSync(path, [
    '(import std/character)',
    base,
    ...Object.keys(properties).map(name => `(fn ${name} [(c i32/T)] bool/T (character/${name} c))`),
  ].join('\n'))
  assert.deepEqual(compile('value'), original)
  const categories = new WebAssembly.Instance(new WebAssembly.Module(compile(...Object.keys(properties)))).exports
  for (const [name, pattern] of Object.entries(properties)) {
    for (let code = 0; code <= 0x10ffff; code++) {
      const expected = Number(pattern.test(String.fromCodePoint(code)))
      if (categories[name](code) !== expected) assert.fail(name + ' at U+' + code.toString(16).toUpperCase())
    }
    console.log('Verified', name, 'over every code point')
  }
  const basic = compile('is-scalar', 'is-whitespace').length
  const digits = compile('is-digit').length
  const letters = compile('is-letter').length
  const both = compile('is-digit', 'is-letter').length
  assert(basic < digits && digits < letters && letters < both, 'Character tables should link independently')
  console.log('Character probe sizes in bytes:', {basic, digits, letters, both})

  const forms = ['nfd', 'nfc', 'nfkd', 'nfkc']
  const conversions = ['fold-case', 'uppercase', 'lowercase', ...forms]
  const predicates = forms.map(form => 'is-' + form)
  const names = [...conversions, ...predicates, 'boundaries']
  writeFileSync(path, [
    '(import std/unicode)',
    '(import std/grapheme)',
    '(import std/iter)',
    '(memory scratch 1)',
    '(export "memory" (memory scratch))',
    '(fn/private send [(s text/T) (i i32/T)] i32/T',
    '  (if (= i (text/code-unit-length s)) i',
    '    (do',
    '      (memory/store-i16 scratch (* i 2) (text/code-unit-at s i))',
    '      (send s (+ i 1)))))',
    // Preserve unpaired surrogates through the test bridge instead of validating them on entry.
    '(fn/private receive [(data u16-array/T) (i i32/T)] text/T',
    '  (if (= i (u16-array/length data)) (ref/cast text/T data)',
    '    (do',
    '      (u16-array/set data i (memory/load-u16 scratch (* i 2)))',
    '      (receive data (+ i 1)))))',
    '(fn boundaries [(n i32/T)] i32/T',
    '  (let s (receive (u16-array/repeat 0 n) 0)',
    '    (iter/fold (grapheme/boundaries s) 0 (lambda [i offset]',
    '      (do (memory/store-i32 scratch (* i 4) offset) (+ i 1))))))',
    ...conversions.flatMap(name => [
      `(fn ${name} [(n i32/T)] i32/T`,
      `  (send (unicode/${name} (receive (u16-array/repeat 0 n) 0)) 0))`,
    ]),
    ...predicates.flatMap(name => [
      `(fn ${name} [(n i32/T)] bool/T`,
      `  (unicode/${name} (receive (u16-array/repeat 0 n) 0)))`,
    ]),
  ].join('\n'))
  const all = compile(...names)
  const api = new WebAssembly.Instance(new WebAssembly.Module(all)).exports
  const memory = Buffer.from(api.memory.buffer)
  function call(name, input) {
    assert.equal(memory.write(input, 'utf16le'), input.length * 2)
    return api[name](input.length)
  }
  function convert(name, input) {
    const end = call(name, input) * 2
    assert(end <= memory.length)
    return memory.toString('utf16le', 0, end)
  }
  function checkForm(form, input, target, context) {
    assert.equal(convert(form, input), target, form + context)
    assert.equal(call('is-' + form, input), Number(input === target), 'is-' + form + context)
  }
  const sizes = {}
  for (const name of names) {
    const size = compile(name).length
    assert(size < all.length)
    sizes[name] = size
    console.log(name, size, 'bytes')
  }
  assert(sizes.nfd < sizes.nfc && sizes.nfkd < sizes.nfkc, 'Decomposition should omit composition tables')
  for (const form of ['nfd', 'nfkd']) {
    assert(sizes['is-' + form] < sizes[form], form + ' predicate should omit decomposition tables')
  }
  assert(sizes.nfc < sizes.nfkd, 'Even canonical composition should be smaller than compatibility decomposition')
  for (const s of ['', 'a\ud800Σ', 'a\udc00Σ', 'AΣ\ud800B', 'ﬃ\ud800Ａ\u030a\udc00①',
    '𐐀Σ\u{E0100}A', 'A' + '\u0345'.repeat(8192) + 'Σ',
    ...[29, 30, 31, 64].map(n => 'z' + '\u0301'.repeat(n) + '\uff9e')]) {
    for (const form of forms) checkForm(form, s, s.normalize(form.toUpperCase()), ' on boundary input')
    assert.equal(convert('lowercase', s), s.toLowerCase())
    assert.equal(convert('uppercase', s), s.toUpperCase())
  }
  for (let start = 0; start < 0x110000; start += 2048) {
    if (start === 0xd800) continue
    let source = '', result = '', contexts = ''
    for (let i = start; i < start + 2048; i++) {
      const character = String.fromCodePoint(i)
      source += character
      contexts += ' ' + character + 'Σ AΣ' + character + 'A'
      result += expected.get(i) ?? character
    }
    for (const form of forms) {
      const target = source.normalize(form.toUpperCase())
      checkForm(form, source, target, ' at block ' + start)
      checkForm(form, target, target, ' idempotence at block ' + start)
    }
    for (const [name, target] of [
      ['fold-case', result], ['uppercase', source.toUpperCase()], ['lowercase', source.toLowerCase()],
    ]) {
      assert.equal(convert(name, source), target, name + ' at block ' + start)
      assert.equal(convert(name, target), target, name + ' idempotence at block ' + start)
    }
    assert.equal(convert('lowercase', contexts), contexts.toLowerCase(), 'Sigma contexts at block ' + start)
  }
  console.log('Verified all Unicode scalars, idempotence and sigma contexts')
  const breaks = readFileSync(join(ucd, 'GraphemeBreakTest.txt'))
  assert.equal(createHash('sha256').update(breaks).digest('hex'),
    'e2d134d2c52919bace503ebb6a551c1855fe1a1faec18478c78fff254a1793ec')
  let cases = 0
  for (const line of breaks.toString().split('\n')) {
    const data = line.split('#', 1)[0].trim()
    if (!data) continue
    const expected = []
    let input = ''
    for (const item of data.split(/\s+/)) {
      if (item === '÷') expected.push(input.length)
      else if (item !== '×') input += String.fromCodePoint(parseInt(item, 16))
    }
    const length = call('boundaries', input)
    assert.deepEqual(Array.from({length}, (_, i) => memory.readInt32LE(i * 4)), expected, data)
    cases++
  }
  assert.equal(cases, 766)
  console.log('Verified grapheme break vectors:', cases)
  const vectors = readFileSync(join(ucd, 'NormalizationTest.txt'))
  assert.equal(createHash('sha256').update(vectors).digest('hex'),
    '5019ffd530751a741900c849c0e010332f142a3612234639bd200b82138a87db')
  let count = 0
  for (const line of vectors.toString().split('\n')) {
    if (!/^[0-9A-F]/.test(line)) continue
    const columns = line.split(';').slice(0, 5).map(field =>
      String.fromCodePoint(...field.trim().split(' ').map(code => parseInt(code, 16))))
    columns.forEach((source, i) => {
      const context = ' column ' + (i + 1) + ' of ' + line
      checkForm('nfd', source, columns[i < 3 ? 2 : 4], context)
      checkForm('nfc', source, columns[i < 3 ? 1 : 3], context)
      checkForm('nfkd', source, columns[4], context)
      checkForm('nfkc', source, columns[3], context)
    })
    count++
  }
  console.log('Verified normalization vectors:', count)
} finally {
  rmSync(dir, {recursive: true, force: true})
}

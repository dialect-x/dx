import assert from 'node:assert/strict'
import {checkDecimal} from './decimal.mjs'
import {foreignText} from './utf8.mjs'

function levenshtein(a, b) {
  const rows = Array.from({length: a.length + 1}, (_, i) => [i])
  rows[0] = Array.from({length: b.length + 1}, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1,
        rows[i - 1][j - 1] + Number(a[i - 1] !== b[j - 1]))
    }
  }
  return rows[a.length][b.length]
}

export function checkTextFields(compile, work) {
  checkDecimal(compile)
  // Pass isolated surrogate units from the host.
  const pack = foreignText(work)
  const trie = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/radix-trie :as t)
(fn check [(high text/T) (low text/T) (pair text/T)] bool/T
  (let tree (t/create)
    (and
      (t/insert tree high)
      (t/insert tree low)
      (t/contains tree high)
      (t/contains tree low)
      (! (t/contains tree pair 1))
      (= (array/length (t/prefixes tree pair)) 0)
      (t/insert tree pair)
      (t/contains tree pair)
      (= (array/length (t/prefixes tree pair)) 1))))
`))).exports
  for (const pair of ['🍋', '🙂', '𝄞']) {
    assert.equal(trie.check(pack(pair[0]), pack(pair[1]), pack(pair)), 1)
  }

  const cases = [
    ['', ':'], ['', ''], ['abc', ''], ['A🙂e\u0301', ''], ['abc', 'abcd'],
    ['abc', ':'], [':a::b:', ':'], ['🙂🙂x🙂', '🙂'], ['aaaaa', 'aa'],
    ['abababacababac', 'ababac'], ['a\0b\0', '\0'],
  ]
  const lineCases = [
    ['', []], ['abc', ['abc']], ['\r\n', ['']], ['\n\r', ['', '']],
    ['\r\n\r\n', ['', '']], ['A🙂\rB\n\r\nC', ['A🙂', 'B', '', 'C']],
    ['last\r', ['last']], ['x\ny\n', ['x', 'y']], ['x\u2028y', ['x\u2028y']],
  ]
  const onceCases = [
    ['key=value=more', '=', ['key', 'value=more']], ['=value', '=', ['', 'value']],
    ['key=', '=', ['key', '']], ['aaaa', 'aa', ['', 'aa']], ['none', '=', null],
    ['🙂🟡x🟡', '🟡', ['🙂', 'x🟡']], ['abc', '', ['', 'abc']], ['', '', ['', '']],
  ]
  const wordCases = [
    ['', []], [' \r\t\n', []],
    ['  🙂e\u0301\t\tβ\u00a0x  z ', [['🙂e\u0301', 2, 5], ['β\u00a0x', 7, 10], ['z', 12, 13]]],
    ['a\vb\fc', [['a', 0, 1], ['b', 2, 3], ['c', 4, 5]]],
  ]
  const strings = [...new Set(['|', ...wordCases.flatMap(([s, words]) => [s, ...words.map(([value]) => value)]), ...onceCases.flatMap(([s, sep, pair]) => [s, sep, ...(pair ?? [])]), ...lineCases.flatMap(([s, lines]) => [s, ...lines]), ...cases.flatMap(([s, sep]) => {
    const fields = sep ? s.split(sep) : [...s]
    return [s, sep, ...fields, fields.join('|')]
  })])]
  const literals = strings.map((s, i) => `(${i} ${JSON.stringify(s)})`).join(' ')
  const source = `(import std/text)
    (import std/iter)
    (struct Tick [(mut value i32/T)])
    (fn advance [(x Tick)] Tick
      (do (set x value (+ (get x value) 10)) x))
    (fn render [(x Tick)] text/T
      (do (set x value (+ 1 (get x value))) (text/of (get x value))))
    (impl text/Display Tick (display render))
    (fn formatted [] bool/T
      (let x (new Tick 0)
        (and (text/= (text/format) "")
          (text/= (text/format true) "true")
          (text/= (text/format "🙂" (advance x) "," x "," (advance x) ":" (get x value)) "🙂11,12,23:23")
          (text/= (text/format (array/literal i32/T 1 2) false) "[1 2]false"))))
    (fn early [] text/T (text/format "before" (return "stop") (trap)))
    (fn stopped [] bool/T (text/= (early) "stop"))
    (fn words [(s text/T)] (iter/T text/Word) (text/words s))
    (fn check-next [(it (iter/T text/Word)) (expected text/T) (start i32/T) (end i32/T)] bool/T
      (match (iter/next it)
        ((None) (= start -1))
        ((Some w) (and (= (get w start) start) (= (get w end) end) (text/= (get w value) expected)))))
    (fn literal [(i i32/T)] text/T (match i ${literals} (_ "")))
    (fn fields [(s text/T) (sep text/T)] (array/T text/T) (text/split s sep))
    (fn once [(s text/T) (sep text/T) (left text/T) (right text/T)] i32/T
      (match (text/split-once s sep)
        ((None) -1)
        ((Some fields) (if (and (text/= left (get fields first)) (text/= right (get fields second))) 1 0))))
    (import std/result)
    (type/alias Stream (iter/T (result/T text/T i32/T)))
    (fn stream [(s text/T) (i i32/T)] Stream
      (text/try-lines (iter/of-array (array/literal (result/T text/T i32/T)
        (variant result/T Ok (text/slice s 0 i))
        (variant result/T Ok "")
        (variant result/T Ok (text/slice s i (text/code-unit-length s)))))))
    (fn pull [(source Stream)] (Nullable text/T)
      (match (iter/next source)
        ((None) (ref/null text/T))
        ((Some (Ok s)) (ref/nullable s))
        ((Some (Err _)) (trap))))
    (fn lines [(s text/T)] (array/T text/T) (text/lines s))
    (fn length [(items (array/T text/T))] i32/T (array/length items))
    (fn field [(items (array/T text/T)) (i i32/T)] text/T (array/get items i))
    (fn join [(items (array/T text/T)) (sep text/T)] text/T (text/join items sep))
    (fn builder [] text/Builder (text/builder))
    (fn append [(out text/Builder) (part text/T)] unit/T (text/append out part))
    (fn units [(out text/Builder)] i32/T (text/builder-length out))
    (fn snapshot [(out text/Builder)] text/T (text/of-builder out))
    (fn bounded [(out text/Builder)] bool/T (text/= (text/builder-prefix out 2) "AA"))
    (fn full-builder [] text/Builder
      (let/* [(out (text/builder))
        (block (text/from-code-units (array/repeat 65 65536) 0 65536))]
        (do
          (iter/for-each (iter/range 0 32767) (lambda [_] (text/append out block)))
          (text/append out (text/slice block 0 65535))
          out)))
    (fn distance [(a text/T) (b text/T)] i32/T (text/levenshtein a b))
    (fn near [(a text/T) (b text/T)] bool/T (text/one-edit-apart a b))
    (fn same [(a text/T) (b text/T)] bool/T (text/= a b))
    (fn slice [(s text/T) (start i32/T) (end i32/T)] text/T (text/slice-code-units s start end))
    (fn scan [(s text/T) (unit i32/T) (at i32/T)] i32/T (text/scan-to-unit s unit at))
    (fn many [(n i32/T)] i32/T
      (let/* [(s (text/from-code-units (array/repeat 58 n) 0 n))
        (fields (text/split s ":"))]
        (if (text/= s (text/join fields ":")) (array/length fields) -1)))`
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source))).exports
  const raw = '\udc00a🙂\ud800'
  const input = pack(raw)
  for (let start = 0; start <= raw.length; start++) {
    for (let i = 0; i < raw.length; i++) {
      const offset = raw.indexOf(raw[i], start)
      assert.equal(api.scan(input, raw.charCodeAt(i), start), offset < 0 ? raw.length : offset)
    }
    for (let end = start; end <= raw.length; end++) {
      assert.equal(api.same(api.slice(input, start, end), pack(raw.slice(start, end))), 1)
    }
  }
  for (const at of [-2147483648, -1, raw.length + 1, 2147483647]) {
    assert.throws(() => api.scan(input, 97, at), WebAssembly.RuntimeError)
  }
  for (const [start, end] of [[-1, -1], [-1, 2], [2, 1], [0, 6], [6, 6], [0, 2147483647]]) {
    assert.throws(() => api.slice(input, start, end), WebAssembly.RuntimeError)
  }
  // Generate edits by position, including pairs that share a high or low surrogate.
  const alphabet = ['a', 'b', '🍋', '🍊', '𐍋']
  let words = ['']
  for (let n = 0; n < 3; n++) words = ['', ...words.flatMap(s => alphabet.map(c => s + c))]
  const packed = new Map(words.map(s => [s, pack(s)]))
  for (const [word, a] of packed) {
    const chars = [...word]
    const edits = new Set()
    for (let i = 0; i <= chars.length; i++) {
      const edit = (count, insert) => edits.add(chars.toSpliced(i, count, ...insert).join(''))
      for (const symbol of alphabet) edit(0, [symbol])
      if (i === chars.length) break
      edit(1, [])
      for (const symbol of alphabet) edit(1, [symbol])
      if (i + 1 < chars.length) edit(2, [chars[i + 1], chars[i]])
    }
    edits.delete(word)
    for (const [other, b] of packed) {
      const label = JSON.stringify([word, other])
      assert.equal(api.near(a, b), Number(edits.has(other)), label)
      assert.equal(api.distance(a, b), levenshtein(chars, [...other]), label)
    }
  }
  const long = 'ab'.repeat(50000)
  assert.equal(api.near(pack(long), pack(long + '🍋')), 1)
  assert.equal(api.near(pack(long), pack('🍋' + long)), 1)
  assert.equal(api.distance(pack(long), pack('a')), long.length - 1)
  assert.equal(api.formatted(), 1)
  assert.equal(api.stopped(), 1)
  const literal = s => api.literal(strings.indexOf(s))
  const builder = api.builder()
  assert.equal(api.same(api.snapshot(builder), literal('')), 1)
  assert.equal(api.units(builder), 0)
  api.append(builder, literal('🙂'))
  const saved = api.snapshot(builder)
  api.append(builder, literal(''))
  api.append(builder, literal('🟡'))
  api.append(builder, literal('x'))
  api.append(builder, literal('🟡'))
  assert.equal(api.units(builder), 7)
  assert.equal(api.same(saved, literal('🙂')), 1)
  assert.equal(api.same(api.snapshot(builder), literal('🙂🟡x🟡')), 1)
  assert.equal(api.same(api.snapshot(api.builder()), literal('')), 1)
  const full = api['full-builder']()
  api.append(full, literal(''))
  assert.equal(api.units(full), 2147483647)
  assert.equal(api.bounded(full), 1)
  assert.throws(() => api.append(full, literal('x')), WebAssembly.RuntimeError)
  assert.equal(api.units(full), 2147483647)
  for (const [s, expected] of wordCases) {
    const words = api.words(literal(s))
    for (const [value, start, end] of expected) {
      assert.equal(api['check-next'](words, literal(value), start, end), 1)
    }
    for (let i = 0; i < 2; i++) assert.equal(api['check-next'](words, literal(''), -1, -1), 1)
  }
  for (const [s, sep] of cases) {
    const expected = sep ? s.split(sep) : [...s]
    const fields = api.fields(literal(s), literal(sep))
    assert.equal(api.length(fields), expected.length)
    expected.forEach((value, i) => assert.equal(api.same(api.field(fields, i), literal(value)), 1))
    assert.equal(api.same(api.join(fields, literal(sep)), literal(s)), 1)
    assert.equal(api.same(api.join(fields, literal('|')), literal(expected.join('|'))), 1)
  }
  for (const [s, sep, pair] of onceCases) {
    assert.equal(api.once(literal(s), literal(sep), literal(pair?.[0] ?? ''), literal(pair?.[1] ?? '')), pair ? 1 : -1)
  }
  for (const [s, expected] of lineCases) {
    for (let split = 0; split <= s.length; split++) {
      if (!s.slice(0, split).isWellFormed()) continue
      const stream = api.stream(literal(s), split)
      for (const line of expected) assert.equal(api.same(api.pull(stream), literal(line)), 1)
      assert.equal(api.pull(stream), null)
      assert.equal(api.pull(stream), null)
    }
    const lines = api.lines(literal(s))
    assert.equal(api.length(lines), expected.length)
    expected.forEach((line, i) => assert.equal(api.same(api.field(lines, i), literal(line)), 1))
  }
  assert.equal(api.many(50_000), 50_001)
}

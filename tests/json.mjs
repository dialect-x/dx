import assert from 'node:assert/strict'
import {foreignText} from './utf8.mjs'

export function checkJson(compile, work) {
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/json :as j)
(struct (Record A) [(label text/T) (values (array/T A)) (ready bool/T)] :derive [j/Encode])
(fn encoded [(s text/T) (n i32/T)] j/T
  (j/of (new Record s (array/literal i32/T n 0) (< n 0))))
(fn quote [(s text/T)] text/T (j/quote s))
(fn read [(s text/T)] text/T
  (match (j/read-string s) ((Ok value) value) ((Err _) (trap))))
(fn error [(s text/T)] i32/T
  (match (j/read-string s) ((Ok _) -1) ((Err at) at)))
(fn number [(s text/T)] text/T
  (match (j/read-number s) ((Ok value) value) ((Err _) (trap))))
(fn number-error [(s text/T)] i32/T
  (match (j/read-number s) ((Ok _) -1) ((Err at) at)))
(fn value [(s text/T)] j/T (match (j/read s) ((Ok v) v) ((Err _) (trap))))
(fn value-error [(s text/T)] i32/T (match (j/read s) ((Err at) at) ((Ok _) -1)))
(fn lookup [(v j/T) (key text/T)] (Nullable j/T)
  (match (j/field v key) ((None) (ref/null j/T)) ((Some value) (ref/nullable value))))
(fn compact [(v j/T)] text/T (match (j/write v) ((Ok s) s) ((Err _) (trap))))
(fn write-error [(v j/T)] i32/T
  (match (j/write v) ((Err (InvalidNumber at)) at) ((Err (Cycle)) -2) ((Ok _) -1)))
(fn number-value [(token text/T)] j/T (variant j/T Number token))
(fn string-value [(s text/T)] j/T (variant j/T String s))
(fn repeated [(v j/T)] j/T (variant j/T Array (array/literal j/T v v)))
(fn cycle [] j/T
  (let/* [(items (array/literal j/T (variant j/T Null)))
    (wrapper (variant j/T Array items))
    (member (new j/Member "back" wrapper))]
    (do (array/set items 0 (variant j/T Object (array/literal j/Member member))) wrapper)))
(fn kind [(v j/T)] i32/T
  (match v ((Null) 0) ((Bool b) (if b 1 2)) ((String _) 3) ((Number _) 4) ((Array _) 5) ((Object _) 6)))
(fn payload [(v j/T)] text/T (match v ((String s) s) ((Number n) n) (_ (trap))))
(fn member [(v j/T) (i i32/T)] j/Member (match v ((Object xs) (array/get xs i)) (_ (trap))))
(fn key [(m j/Member)] text/T (get m key))
(fn field [(m j/Member)] j/T (get m value))
(fn size [(v j/T)] i32/T (match v ((Array xs) (array/length xs)) ((Object xs) (array/length xs)) (_ (trap))))
(fn item [(v j/T) (i i32/T)] j/T (match v ((Array xs) (array/get xs i)) (_ (trap))))
(fn length [(s text/T)] i32/T (text/code-unit-length s))
(fn unit [(s text/T) (i i32/T)] i32/T (text/code-unit-at s i))`))).exports
  const makeText = foreignText(work)
  const unpack = text => Array.from({length: api.length(text)}, (_, i) => String.fromCharCode(api.unit(text, i))).join('')
  function unpackValue(value) {
    switch (api.kind(value)) {
      case 0: return null
      case 1: return true
      case 2: return false
      case 3: return unpack(api.payload(value))
      case 4: return Number(unpack(api.payload(value)))
      case 5: return Array.from({length: api.size(value)}, (_, i) => unpackValue(api.item(value, i)))
      case 6: return Object.fromEntries(Array.from({length: api.size(value)}, (_, i) => {
        const member = api.member(value, i)
        return [unpack(api.key(member)), unpackValue(api.field(member))]
      }))
    }
  }
  for (const [label, n] of [['', 0], ['quote "\n\u0000', -1], ['🙂', 2147483647], ['Ω', -2147483648]]) {
    const expected = {label, values: [n, 0], ready: n < 0}
    const tree = api.encoded(makeText(label), n)
    assert.deepEqual(unpackValue(tree), expected)
    assert.equal(unpack(api.compact(tree)), JSON.stringify(expected))
  }
  for (const source of ['null', ' true ', 'false', '{}', '{ "x" : [{"🙂": null}], "__proto__": 4 }', ' [ ] ', '123', '"hi"',
    '[null, true, [false, [], 0, [1, 2]], "a🙂", "\\u0042"]']) {
    assert.deepEqual(unpackValue(api.value(makeText(source))), JSON.parse(source))
  }
  const duplicates = api.value(makeText('{"a":1,"\\u0061":2}'))
  assert.equal(api.lookup(duplicates, makeText('a')), api.field(api.member(duplicates, 0)))
  assert.equal(api.lookup(duplicates, makeText('A')), null)
  const fields = api.value(makeText('{"x":false,"🙂":null}'))
  assert.equal(api.kind(api.lookup(fields, makeText('🙂'))), 0)
  for (const source of ['null', 'false', '42', '"x"', '[]', '{}']) {
    assert.equal(api.lookup(api.value(makeText(source)), makeText('x')), null)
  }
  assert.equal(api.size(duplicates), 2)
  for (let i = 0; i < 2; i++) {
    const member = api.member(duplicates, i)
    assert.equal(unpack(api.key(member)), 'a')
    assert.equal(unpack(api.payload(api.field(member))), String(i + 1))
  }
  const exact = api.value(makeText('[-0.0000E+9999,9007199254740993]'))
  assert.equal(unpack(api.payload(api.item(exact, 0))), '-0.0000E+9999')
  assert.equal(unpack(api.payload(api.item(exact, 1))), '9007199254740993')
  for (const [source, offset] of [
    ['', 0], ['t', 1], ['truX', 3], ['nul ', 3], ['false!', 5], ['[', 1],
    ['[1, ]', 4], ['[,]', 1], ['[1  2]', 4], ['[[1]', 4], ['[]]', 2],
    ['[null,,false]', 6], ['[1.e2]', 3], ['["🙂",x]', 6], ['{x:1}', 1], ['{"x" 1}', 5], ['{"x":}', 5],
    ['{"x":1,}', 7], ['{"x":1 "y":2}', 7], ['{"x":[]', 7], ['[{"x":1],2]', 7],
  ]) assert.equal(api['value-error'](makeText(source)), offset, source)
  const depth = 12000
  let nested = api.value(makeText('['.repeat(depth) + 'true' + ']'.repeat(depth)))
  for (let i = 0; i < depth; i++) nested = api.item(nested, 0)
  assert.equal(api.kind(nested), 1)
  let object = api.value(makeText('{"k":'.repeat(depth) + 'false' + '}'.repeat(depth)))
  for (let i = 0; i < depth; i++) object = api.field(api.member(object, 0))
  assert.equal(api.kind(object), 2)
  assert.equal(api.size(api.value(makeText('[' + 'null,'.repeat(depth) + 'null]'))), depth + 1)

  for (const [source, compact] of [
    [' null ', 'null'], ['[ true, false, [], {} ]', '[true,false,[],{}]'],
    [' { "x": 1.00, "\\u0078" : [-0E+03,9007199254740993] }', '{"x":1.00,"x":[-0E+03,9007199254740993]}'],
    [String.raw`{"\"":"\t\uD83D\uDE42"}`, String.raw`{"\"":"\t🙂"}`],
  ]) {
    const encoded = api.compact(api.value(makeText(source)))
    assert.equal(unpack(encoded), compact)
    assert.deepEqual(JSON.parse(compact), JSON.parse(source))
    assert.equal(unpack(api.compact(api.value(encoded))), compact)
  }
  for (const source of ['['.repeat(depth) + 'true' + ']'.repeat(depth),
    '{"x":'.repeat(depth) + 'null' + '}'.repeat(depth), '[' + '0,'.repeat(depth) + '-0]']) {
    const encoded = api.compact(api.value(makeText(source)))
    assert.equal(unpack(encoded), source)
    assert.equal(unpack(api.compact(api.value(encoded))), source)
  }
  for (const [token, offset] of [['', 0], [' 1', 0], ['1 ', 1], ['01', 1], ['2e+', 3], ['3,4', 1]]) {
    assert.equal(api['write-error'](api.repeated(api['number-value'](makeText(token)))), offset)
  }
  assert.equal(api['write-error'](api.cycle()), -2)
  assert.equal(unpack(api.compact(api.repeated(api.value(makeText('[0]'))))), '[[0],[0]]')
  assert.equal(unpack(api.compact(api['string-value'](makeText('\ud800')))), JSON.stringify('\ud800'))

  const allUnits = Array.from({length: 65536}, (_, i) => String.fromCharCode(i)).join('')
  for (const input of ['', 'a"b\\c', '\b\t\n\f\r\0', 'α🙂/\u2028', '\ud800x\udfff', '🙂'.repeat(20000), allUnits.slice(0, 0xd800) + allUnits.slice(0xe000), allUnits]) {
    const result = api.quote(makeText(input))
    const encoded = unpack(result)
    assert.equal(encoded, JSON.stringify(input))
    assert.equal(JSON.parse(encoded), input)
    if (input.isWellFormed()) assert.equal(unpack(api.read(result)), input)
  }

  for (const encoded of [
    ' \t\r\n"abc"\n ', String.raw`"\"\\\/\b\f\n\r\t"`,
    String.raw`"\u0000\uABcD\uD83d\uDE42"`, '"🙂"',
    JSON.stringify(Array.from({length: 32}, (_, i) => String.fromCharCode(i)).join('')),
  ]) {
    assert.equal(unpack(api.read(makeText(encoded))), JSON.parse(encoded))
  }
  // Adjacent escaped and raw units can form, or break, a surrogate pair.
  const pieces = ['a', '/', '"', '\x01', '\ud800', '\udc00', '🙂',
    String.raw`\\`, String.raw`\/`, String.raw`\n`, String.raw`\q`,
    String.raw`\u00`, String.raw`\ud800`, String.raw`\udc00`]
  for (const first of pieces) {
    for (const second of pieces) {
      const encoded = '"' + first + second + '"'
      let expected
      try { expected = JSON.parse(encoded) } catch (error) {
        assert.ok(error instanceof SyntaxError)
      }
      const input = makeText(encoded)
      const offset = api.error(input)
      assert.equal(api['value-error'](input), offset)
      if (typeof expected === 'string' && expected.isWellFormed()) {
        assert.equal(offset, -1)
        assert.equal(unpack(api.read(input)), expected)
        const member = api.member(api.value(makeText('{' + encoded + ':' + encoded + '}')), 0)
        assert.equal(unpack(api.key(member)), expected)
        assert.equal(unpack(api.payload(api.field(member))), expected)
      } else {
        assert.ok(offset >= 0 && offset <= encoded.length, JSON.stringify(encoded))
      }
    }
  }
  for (const [encoded, at] of [
    ['', 0], [' \t', 2], ['null', 0], ['\v"x"', 0], ['"abc', 4], ['"abc\\', 5],
    [String.raw`"\x"`, 2], [String.raw`"\u00q0"`, 5], [String.raw`"\u00`, 5],
    ['"\n"', 1], ['"🙂" x', 5], ['""\u00a0', 2], [String.raw`"\uD800"`, 1],
    [String.raw`"a\uD800x"`, 2], [String.raw`"\uDC00"`, 1],
    [String.raw`"\uD800\uDBFF"`, 1], [String.raw`"\ud800\u00q0"`, 1], [String.raw`"\ud800`, 1], ['"\udfff"', 1],
  ]) assert.equal(api.error(makeText(encoded)), at, JSON.stringify(encoded))

  for (const token of ['0', '-0', '7', '-307', '0.00', '-0.0100', '1E+003', '9e-0009',
    '9007199254740993', '1e9999', '1'.repeat(50000)]) {
    assert.equal(typeof JSON.parse(token), 'number')
    for (const input of [token, ' \t' + token + '\r\n']) {
      assert.equal(unpack(api.number(makeText(input))), token)
    }
  }
  for (const [input, at] of [
    ['', 0], ['   ', 3], ['-', 1], ['+1', 0], ['.5', 0], ['00', 1], [' -01', 3],
    ['1.', 2], ['1.e3', 2], ['1e', 2], ['1E+', 3], ['1e--1', 3], ['0x10', 1],
    ['1  2', 3], ['1\u00a0', 1], ['\t١', 1], ['1🙂', 1], ['Infinity', 0], ['NaN', 0],
  ]) {
    assert.throws(() => JSON.parse(input), SyntaxError)
    assert.equal(api['number-error'](makeText(input)), at, input)
  }
}

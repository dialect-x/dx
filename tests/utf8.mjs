import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'

const client = `(import std/result)
(import std/utf8)
(import std/url)
(import std/iter)
(import std/option)
(import std/text)
(fn from-array [(xs (array/T i32/T))] (iter/T i32/T) (iter/of-array xs))
(fn collect-error [(it (iter/T i32/T))] i32/T (error-at (text/of-iter it)))
(fn round-trip [(s text/T)] bool/T
  (match (text/of-iter (iter/of-text s)) ((Ok rebuilt) (text/= rebuilt s)) ((Err _) false)))
(fn scalars [(s text/T)] (iter/T i32/T) (iter/of-text s))
(fn pull [(it (iter/T i32/T))] i32/T (option/value-or (iter/next it) -1))
(fn scalar-at [(s text/T) (at i32/T)] i32/T (option/value-or (text/scalar-at s at) -1))
(fn units [(n i32/T)] (array/T i32/T) (array/repeat 0 n))
(fn put-unit [(a (array/T i32/T)) (i i32/T) (v i32/T)] unit/T (array/set a i v))
(fn text-of [(a (array/T i32/T))] text/T (text/from-code-units a 0 (array/length a)))
(fn length-of [(s text/T)] i32/T (text/code-unit-length s))
(fn unit-at [(s text/T) (i i32/T)] i32/T (text/code-unit-at s i))
(fn bytes-of [(n i32/T)] byte-array/T (byte-array/repeat 0 n))
(fn put-byte [(a byte-array/T) (i i32/T) (v i32/T)] unit/T (byte-array/set a i v))
(fn byte-at [(a byte-array/T) (i i32/T)] i32/T (byte-array/get a i))
(fn byte-count [(a byte-array/T)] i32/T (byte-array/length a))
(fn (error-at T) [(r (result/T T i32/T))] i32/T (match r ((Ok _) -1) ((Err at) at)))
(fn encode-error [(s text/T)] i32/T (error-at (utf8/encode s)))
(fn encoded-length [(s text/T)] i64/T
  (match (utf8/encoded-length s) ((Ok n) n) ((Err at) (i64/from-i32 (- -1 at)))))
(fn query-error [(s text/T)] i32/T
  (match (url/read-query s) ((Err (InvalidText at)) at) (_ -1)))
(fn query-value-error [(s text/T)] i32/T
  (match (url/write-query (array/literal url/Field (new url/Field "x" s)))
    ((Err (InvalidValue 0 at)) at) (_ -1)))
(fn range-error [(b byte-array/T) (start i32/T) (end i32/T)] i32/T (error-at (utf8/decode-range b start end)))
(fn scalar-count [(b byte-array/T)] i32/T
  (match (utf8/scalar-count b) ((Ok count) count) ((Err at) (- -1 at))))
(fn decode-error [(b byte-array/T)] i32/T (error-at (utf8/decode b)))
(fn encoded [(s text/T)] byte-array/T (result/value-or (utf8/encode s) (byte-array/repeat 0 0)))
(fn decoded [(b byte-array/T)] text/T (result/value-or (utf8/decode b) ""))`

function toText(api, s) {
  const units = api.units(s.length)
  for (let i = 0; i < s.length; i++) api['put-unit'](units, i, s.charCodeAt(i))
  return api['text-of'](units)
}

function toBytes(api, bytes) {
  const b = api['bytes-of'](bytes.length)
  for (let i = 0; i < bytes.length; i++) api['put-byte'](b, i, bytes[i])
  return b
}

// Native dX constructors validate UTF-16.
// A Wasm embedding can supply arbitrary packed i16 elements through the same text ABI.
export function foreignText(work) {
  const wat = join(work, 'foreign-text.wat'), wasm = join(work, 'foreign-text.wasm')
  writeFileSync(wat, `(module (type $s (array (mut i16)))
    (func (export "make") (param i32) (result (ref $s)) (array.new_default $s (local.get 0)))
    (func (export "put") (param (ref $s) i32 i32) (array.set $s (local.get 0) (local.get 1) (local.get 2))))`)
  execFileSync('wasm-tools', ['parse', wat, '-o', wasm])
  const api = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(wasm))).exports
  return s => {
    const value = api.make(s.length)
    for (let i = 0; i < s.length; i++) api.put(value, i, s.charCodeAt(i))
    return value
  }
}

export function checkUtf8(compileBoth, work) {
  const unchecked = foreignText(work)
  const encoder = new TextEncoder()
  const decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true})
  const builds = compileBoth(client)
  for (const [writer, reader] of [builds, [...builds].reverse()]) {
    function checkText(s) {
      const input = toText(writer, s)
      assert.equal(reader['round-trip'](input), 1)
      const cursor = reader.scalars(input)
      for (const char of s) assert.equal(reader.pull(cursor), char.codePointAt(0))
      assert.equal(reader.pull(cursor), -1)
      assert.equal(reader.pull(cursor), -1)
      assert.equal(writer['encode-error'](input), -1)
      const b = writer.encoded(input)
      const bytes = Uint8Array.from({length: reader['byte-count'](b)}, (_, i) => reader['byte-at'](b, i))
      assert.deepEqual(bytes, encoder.encode(s))
      assert.equal(reader['encoded-length'](input), BigInt(bytes.length))
      assert.equal(reader['decode-error'](b), -1)
      assert.equal(reader['scalar-count'](b), [...s].length)
      const output = reader.decoded(b)
      const reference = decoder.decode(bytes)
      assert.equal(writer['length-of'](output), reference.length)
      for (let i = 0; i < reference.length; i++)
        assert.equal(writer['unit-at'](output, i), reference.charCodeAt(i))
    }
    checkText('')
    checkText('\uFEFF\0café🙂')
    const mixed = toText(writer, '🙂A')
    const first = reader.scalars(mixed), second = reader.scalars(mixed)
    assert.equal(reader.pull(first), 0x1f642)
    assert.equal(reader.pull(first), 65)
    assert.equal(reader.pull(second), 0x1f642)
    for (const [at, expected] of [[-1, -1], [0, 0x1f642], [1, -1], [2, 65], [3, -1]]) {
      assert.equal(reader['scalar-at'](mixed, at), expected)
    }
    for (const invalid of [-2147483648, -1, 0xd800, 0xdfff, 0x110000, 2147483647]) {
      const xs = writer.units(5)
      for (const [i, scalar] of [65, 0x1f642, 0, invalid, 90].entries()) writer['put-unit'](xs, i, scalar)
      const input = reader['from-array'](xs)
      assert.equal(reader.pull(input), 65)
      assert.equal(reader['collect-error'](input), 2)
      assert.equal(reader.pull(input), 90)
    }
    const malformed = reader.scalars(unchecked('A\ud800x'))
    assert.equal(reader.pull(malformed), 65)
    assert.throws(() => reader.pull(malformed), WebAssembly.RuntimeError)
    // Compare every Unicode scalar with the host codecs in stack-stressing runs.
    for (let base = 0; base < 0x110000; base += 8192) {
      const points = []
      for (let cp = base; cp < base + 8192; cp++)
        if (cp < 0xd800 || cp > 0xdfff) points.push(cp)
      checkText(String.fromCodePoint(...points))
    }
    for (const [s, at] of [['\ud800',0], ['\udfff',0], ['a\udc00',1], ['🙂\ud800x',2],
      ['x\ud800\ud800\udfff',1], ['a\ud800\udfff\udfff',3]]) {
      assert.equal(writer['encode-error'](unchecked(s)), at)
      assert.equal(reader['encoded-length'](unchecked(s)), BigInt(-1 - at))
      assert.equal(reader['query-error'](unchecked('a=1&x=' + s)), 6 + at)
      assert.equal(writer['query-value-error'](unchecked(s)), at)
    }

    const subrange = toBytes(writer, [255, 194, 162, 255])
    for (const [start, end, expected] of [[1, 3, -1], [1, 2, 1], [2, 3, 2],
      [4, 4, -1], [-2, 2, -2], [5, 5, 5], [3, 2, 2], [1, 5, 5]])
      assert.equal(reader['range-error'](subrange, start, end), expected)
    const prefix = encoder.encode('é🙂')
    for (const bad of [[0x80],[0xbf],[0xc0,0x80],[0xc1,0xbf],[0xc2],[0xdf,0x7f],
      [0xe0,0x9f,0xbf],[0xed,0xa0,0x80],[0xee,0x90],[0xe2,0x82,0x41],
      [0xf0,0x8f,0xbf,0xbf],[0xf4,0x90,0x80,0x80],[0xf5,0x80,0x80,0x80],
      [0xf0],[0xf0,0x90],[0xf0,0x90,0x80],[0xf1,0x80,0x80,0xff],[0xff]]) {
      assert.throws(() => decoder.decode(Uint8Array.from(bad)), TypeError)
      for (const before of [[], prefix]) {
        const bytes = toBytes(writer, [...before, ...bad])
        assert.equal(reader['decode-error'](bytes), before.length)
        assert.equal(reader['scalar-count'](bytes), -1 - before.length)
      }
    }
  }
  console.log('dX UTF-8 codecs matched host results for every Unicode scalar and reported malformed input offsets')
}

export function checkStreamingUtf8(compile) {
  const binary = compile(client + `
(import std/pair)
(fn make [] utf8/Decoder (utf8/decoder))
(fn lossy [(b byte-array/T)] text/T (utf8/decode-lossy b))
(fn split [(head byte-array/T) (tail byte-array/T)] text/T
  (let/* [
    (parts (iter/of-array (array/literal byte-array/T head tail)))
    (eof (byte-array/repeat 0 0))
    (chunks (utf8/read-lossy-chunks (lambda [] (result/T byte-array/T i32/T)
      (variant _ Ok (option/value-or (iter/next parts) eof)))))]
    (match (iter/fold-results chunks "" (lambda [out part] (text/format out part)))
      ((Ok s) s)
      (_ (trap)))))
(fn/private feed [(d utf8/Decoder) (b byte-array/T)] (pair/T i64/T text/T)
  (match (utf8/decode-chunk d b)
    ((Ok s) (pair/make (i64/from-i32 -1) s))
    ((Err problem) (pair/make (get problem offset) (get problem prefix)))))
(export/values "feed" feed)
(fn finish [(d utf8/Decoder)] i64/T
  (match (utf8/finish d) ((Ok _) (i64/from-i32 -1)) ((Err at) at)))`)
  const api = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
  const encoder = new TextEncoder()
  const feed = (d, bytes) => api.feed(d, toBytes(api, bytes))
  const text = s => Array.from({length: api['length-of'](s)}, (_, i) =>
    String.fromCharCode(api['unit-at'](s, i))).join('')
  const lossy = new TextDecoder('utf-8', {ignoreBOM: true})
  function checkLossy(raw, packed, label) {
    const expected = lossy.decode(raw)
    assert.equal(text(api.lossy(packed)), expected, label)
    for (let i = 1; i < raw.length; i++) {
      const head = toBytes(api, raw.subarray(0, i))
      const tail = toBytes(api, raw.subarray(i))
      assert.equal(text(api.split(head, tail)), expected, `${label} split at ${i}`)
    }
  }
  // Compare the earliest rejection with a strict streaming decoder before signaling EOF.
  function checkPrefix(bytes) {
    const decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true})
    const raw = Uint8Array.from(bytes)
    let expected
    try {
      expected = decoder.decode(raw, {stream: true})
    } catch (error) {
      if (error.code !== 'ERR_ENCODING_INVALID_ENCODED_DATA') throw error
    }
    const state = api.make()
    const packed = toBytes(api, bytes)
    const [status, part] = api.feed(state, packed)
    const label = bytes.map(b => b.toString(16)).join(' ')
    checkLossy(raw, packed, label)
    assert.equal(status, expected === undefined ? 0n : -1n, label)
    assert.equal(text(part), expected ?? '', label)
    assert.equal(api.finish(state), expected ? -1n : 0n, label)
  }
  for (let lead = 0; lead <= 255; lead++) {
    checkPrefix([lead])
    if (lead >= 0xc2 && lead <= 0xf4) {
      for (let second = 0; second <= 255; second++) checkPrefix([lead, second])
    }
  }
  // Every possible third and fourth byte must leave the next valid character intact.
  for (const prefix of [[0xe0, 0xa0], [0xed, 0x9f], [0xf0, 0x90], [0xf4, 0x8f], [0xf0, 0x90, 0x80], [0xf4, 0x8f, 0xbf]]) {
    for (let byte = 0; byte <= 255; byte++) {
      const raw = Uint8Array.of(...prefix, byte, 65)
      checkLossy(raw, toBytes(api, raw), raw.join(' '))
    }
  }
  // Try every partition of each character, including one-byte chunks.
  for (const scalar of ['\0', '¢', '€', '🙂', '\u0800', '\ud7ff', '\ue000', '\u{10ffff}']) {
    const bytes = encoder.encode(scalar)
    for (let mask = 0; mask < 2 ** (bytes.length - 1); mask++) {
      const d = api.make()
      let start = 0
      for (let i = 0; i < bytes.length; i++) {
        if (i + 1 !== bytes.length && !(mask & (1 << i))) continue
        const chunk = toBytes(api, bytes.slice(start, i + 1))
        const [status, part] = api.feed(d, chunk)
        assert.equal(status, -1n)
        assert.equal(text(part), i + 1 === bytes.length ? scalar : '')
        api['put-byte'](chunk, 0, 255)
        assert.equal(text(feed(d, [])[1]), '')
        start = i + 1
      }
      assert.equal(api.finish(d), -1n)
    }
  }
  const d = api.make()
  assert.equal(text(feed(d, [97, 0xf0, 0x9f])[1]), 'a')
  assert.equal(text(feed(d, [0x99, 0x82, 98])[1]), '🙂b')
  const valid = encoder.encode('a🙂終')
  const damaged = Uint8Array.from([...valid, 0xff, 98])
  for (let split = 0; split <= valid.length; split++) {
    const state = api.make()
    const [first, head] = feed(state, damaged.slice(0, split))
    assert.equal(first, -1n)
    const [offset, prefix] = feed(state, damaged.slice(split))
    assert.equal(offset, BigInt(valid.length))
    assert.equal(text(head) + text(prefix), 'a🙂終')
    const [again, repeated] = feed(state, [65])
    assert.equal(again, offset)
    assert.equal(text(repeated), '')
  }
  for (const invalid of [[0xff], [0xc0], [0xf5], [0xe0, 0x80], [0xed, 0xa0],
    [0xf4, 0x90], [0xf0, 0x8f], [0xe2, 65], [0xf1, 128, 65]]) {
    const state = api.make()
    feed(state, encoder.encode('a🙂'))
    for (let i = 0; i < invalid.length; i++)
      assert.equal(feed(state, [invalid[i]])[0], i + 1 === invalid.length ? 5n : -1n)
    assert.equal(feed(state, [65])[0], 5n)
    assert.equal(api.finish(state), 5n)
  }
  for (const tail of [[0xc2], [0xe2], [0xe2, 0x82], [0xf0, 0x9f, 0x99]]) {
    const state = api.make()
    assert.equal(feed(state, [97, ...tail])[0], -1n)
    assert.equal(api.finish(state), 1n)
    assert.equal(api.finish(state), 1n)
    assert.equal(feed(state, [128])[0], 1n)
  }
}

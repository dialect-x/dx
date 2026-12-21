import assert from 'node:assert/strict'

/** Checks the aliased codec's type boundary and compares streaming and whole inputs. */
export function checkBase64(compile) {
  assert.throws(() => compile(`(import std/base64 :as codec)
(fn bad [] text/T (codec/encode "abc"))`), /argument 1 of 'codec\/encode' expects byte-array\/T, got text\/T/)
  const program = compile(`(import std/base64 :as codec)
(import std/result)
(type/alias Part (result/T byte-array/T codec/ChunkError))
(fn decoder [] codec/Decoder (codec/decoder))
(fn push [(d codec/Decoder) (a (array/T i32/T))] Part
  (codec/decode-chunk d (text/from-code-units a 0 (array/length a))))
(fn output [(r Part)] byte-array/T
  (match r ((Ok data) data) ((Err problem) (get problem prefix))))
(fn problem [(r Part)] (Nullable codec/Error)
  (match r ((Ok _) (ref/null codec/Error)) ((Err e) (ref/nullable (get e error)))))
(fn finish [(d codec/Decoder)] (Nullable codec/Error)
  (match (codec/finish-decode d) ((Ok _) (ref/null codec/Error)) ((Err e) (ref/nullable e))))
(fn whole [(a (array/T i32/T))] (Nullable codec/Error)
  (match (codec/decode (text/from-code-units a 0 (array/length a)))
    ((Ok _) (ref/null codec/Error)) ((Err e) (ref/nullable e))))
(fn kind [(e codec/Error)] i32/T
  (match e ((InvalidCharacter _) 1) ((InvalidPadding _) 2) ((UnexpectedEnd _) 3) ((NonzeroBits _) 4)))
(fn offset [(e codec/Error)] i64/T
  (match e ((:or (InvalidCharacter n) (InvalidPadding n) (UnexpectedEnd n) (NonzeroBits n)) n)))
(fn buffer [(n i32/T)] byte-array/T (byte-array/repeat 0 n))
(fn put [(b byte-array/T) (i i32/T) (v i32/T)] unit/T (byte-array/set b i v))
(fn read [(b byte-array/T) (i i32/T)] i32/T (byte-array/get b i))
(fn size [(b byte-array/T)] i32/T (byte-array/length b))
(fn encode [(b byte-array/T)] text/T (codec/encode b))
(fn encoded-length [(b byte-array/T)] i32/T (codec/encoded-length b))
(fn encode-into [(b byte-array/T) (out byte-array/T) (at i32/T)] unit/T (codec/encode-into b out at))
(fn length [(s text/T)] i32/T (text/code-unit-length s))
(fn unit-at [(s text/T) (i i32/T)] i32/T (text/code-unit-at s i))
(fn units [(n i32/T)] (array/T i32/T) (array/new-default i32/T n))
(fn set-unit [(a (array/T i32/T)) (i i32/T) (v i32/T)] unit/T (array/set a i v))
(fn decode [(a (array/T i32/T))] (Nullable byte-array/T)
  (match (codec/decode (text/from-code-units a 0 (array/length a)))
    ((Ok bytes) (ref/nullable bytes))
    ((Err _) (ref/null byte-array/T))))`)
  const api = new WebAssembly.Instance(new WebAssembly.Module(program)).exports
  function unitsOf(s) {
    const units = api.units(s.length)
    for (let i = 0; i < s.length; i++) api['set-unit'](units, i, s.charCodeAt(i))
    return units
  }
  function decode(s) {
    return api.decode(unitsOf(s))
  }
  function issue(error) {
    const names = [null, 'InvalidCharacter', 'InvalidPadding', 'UnexpectedEnd', 'NonzeroBits']
    return error === null ? null : [names[api.kind(error)], api.offset(error)]
  }
  function stream(chunks) {
    const state = api.decoder()
    const output = []
    for (const chunk of chunks) {
      const part = api.push(state, unitsOf(chunk))
      const bytes = api.output(part)
      for (let i = 0; i < api.size(bytes); i++) output.push(api.read(bytes, i))
      const error = api.problem(part)
      if (error !== null) {
        assert.deepEqual(issue(api.finish(state)), issue(error))
        break
      }
    }
    return [Buffer.from(output), issue(api.finish(state))]
  }
  function splits(s, prefix, error = null) {
    assert.deepEqual(issue(api.whole(unitsOf(s))), error, s)
    const expected = [prefix, error]
    for (let i = 0; i <= s.length; i++) {
      assert.deepEqual(stream([s.slice(0, i), '', s.slice(i)]), expected, `${s} split at ${i}`)
    }
    assert.deepEqual(stream([...s]), expected, s)
  }
  for (const s of ['', 'Zg==', 'Zm8=', 'Zm9v', 'Zm9vYg==', 'Zm9vYmE=', '+///']) {
    splits(s, Buffer.from(s, 'base64'))
  }
  for (const [suffix, kind, at] of [
    ['A', 'UnexpectedEnd', 5n], ['Zg', 'UnexpectedEnd', 6n], ['Zg=', 'UnexpectedEnd', 7n],
    ['Zm8', 'UnexpectedEnd', 7n], ['Zh==', 'NonzeroBits', 5n], ['Zm9=', 'NonzeroBits', 6n],
    ['Zg=x', 'InvalidPadding', 7n], ['=', 'InvalidPadding', 4n], ['A=', 'InvalidPadding', 5n],
    ['A!', 'InvalidCharacter', 5n], ['A A', 'InvalidCharacter', 5n], ['é', 'InvalidCharacter', 4n],
  ]) {
    splits('Zm9v' + suffix, Buffer.from('foo'), [kind, at])
  }
  splits('Zm9vZg==A', Buffer.from('foof'), ['InvalidPadding', 8n])
  splits('Zm9vZm8==', Buffer.from('foofo'), ['InvalidPadding', 8n])
  function check(input) {
    const bytes = api.buffer(input.length)
    for (const [i, byte] of input.entries()) api.put(bytes, i, byte)
    const expected = input.toString('base64')
    if (input.length > 256) {
      assert.deepEqual(stream(expected.match(/.{1,997}/g)), [input, null])
    }
    assert.equal(api['encoded-length'](bytes), expected.length)
    const packed = api.buffer(expected.length + 1)
    api['encode-into'](bytes, packed, 1)
    assert.equal(api.read(packed, 0), 0)
    for (let i = 0; i < expected.length; i++) assert.equal(api.read(packed, i + 1), expected.charCodeAt(i))
    const encoded = api.encode(bytes)
    assert.equal(api.length(encoded), expected.length)
    for (let i = 0; i < expected.length; i++) assert.equal(api['unit-at'](encoded, i), expected.charCodeAt(i))
    const result = decode(expected)
    assert.equal(api.size(result), input.length)
    for (const [i, byte] of input.entries()) assert.equal(api.read(result, i), byte)
  }
  for (let i = 0; i < 256; i++) check(Buffer.from([i]))
  for (const n of [0, 2, 3, 4, 255, 256, 257, 65537]) {
    check(Buffer.from(Array.from({length: n}, (_, i) => (73 * i + 19) & 255)))
  }
  const input = api.buffer(4)
  const out = api.buffer(8)
  assert.throws(() => api['encode-into'](input, input, 0), WebAssembly.RuntimeError)
  assert.throws(() => api['encode-into'](api.buffer(0), out, 9), WebAssembly.RuntimeError)
  for (const offset of [-0x80000000, -1, 1, 0x7fffffff]) {
    assert.throws(() => api['encode-into'](input, out, offset), WebAssembly.RuntimeError)
    for (let i = 0; i < api.size(out); i++) assert.equal(api.read(out, i), 0)
  }
  // Node accepts noncanonical forms.
  // Only a spelling that survives decoding and re-encoding unchanged is valid for the strict codec.
  for (const digit of 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=?!') {
    for (const s of [`A${digit}==`, `AB${digit}=`, `ABC${digit}`, `AA=${digit}`, `AA==${digit}`]) {
      assert.equal(decode(s) !== null, Buffer.from(s, 'base64').toString('base64') === s, s)
    }
  }
}

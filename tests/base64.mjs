import assert from 'node:assert/strict'

export function checkBase64(compile) {
  const program = compile(`(import std/base64 :as codec)
(fn buffer [(n i32/T)] bytes/T (bytes/repeat 0 n))
(fn put [(b bytes/T) (i i32/T) (v i32/T)] unit/T (bytes/set b i v))
(fn read [(b bytes/T) (i i32/T)] i32/T (bytes/get b i))
(fn size [(b bytes/T)] i32/T (bytes/length b))
(fn encode [(b bytes/T)] text/T (codec/encode b))
(fn length [(s text/T)] i32/T (text/code-unit-length s))
(fn unit-at [(s text/T) (i i32/T)] i32/T (text/code-unit-at s i))
(fn units [(n i32/T)] (array/T i32/T) (array/new-default i32/T n))
(fn set-unit [(a (array/T i32/T)) (i i32/T) (v i32/T)] unit/T (array/set a i v))
(fn decode [(a (array/T i32/T))] (Nullable bytes/T)
  (match (codec/decode (text/from-code-units a 0 (array/length a)))
    ((Ok bytes) (ref/nullable bytes))
    ((Err _) (ref/null bytes/T))))`)
  const api = new WebAssembly.Instance(new WebAssembly.Module(program)).exports
  function decode(s) {
    const units = api.units(s.length)
    for (let i = 0; i < s.length; i++) api['set-unit'](units, i, s.charCodeAt(i))
    return api.decode(units)
  }
  function check(input) {
    const bytes = api.buffer(input.length)
    for (const [i, byte] of input.entries()) api.put(bytes, i, byte)
    const expected = input.toString('base64')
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
  // Node accepts noncanonical forms. Only a spelling that survives
  // decoding and re-encoding unchanged is valid for the strict codec.
  for (const digit of 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=?!') {
    for (const s of [`A${digit}==`, `AB${digit}=`, `ABC${digit}`, `AA=${digit}`, `AA==${digit}`]) {
      assert.equal(decode(s) !== null, Buffer.from(s, 'base64').toString('base64') === s, s)
    }
  }
}

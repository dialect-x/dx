import {checkLeb128} from './leb128.mjs'
import assert from 'node:assert/strict'

/** Checks packed patterns, byte encodings and field access. */
export function checkByteFields(compile) {
  checkByteSuffixes(compile)
  checkBytePatterns(compile)
  checkPackedPatterns(compile)
  checkLeb128(compile)
  for (const endian of ['le', 'be']) checkOrder(compile, endian)
}

function checkByteSuffixes(compile) {
  const bytes = compile(`
(fn size [(n i32/T)] i32/T
  (match (byte-array/repeat 255 n)
    ((:bytes 255 :rest tail) (byte-array/length tail))
    (_ -1)))
(fn copy [] i32/T
  (let xs (byte-array/literal 0 255 128)
    (match xs
      ((:bytes 0 :rest tail)
        (do (byte-array/set tail 0 1)
          (+ (byte-array/get xs 1) (byte-array/get tail 1))))
      (_ -1))))`)
  const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  assert.deepEqual([0, 1, 2, 9].map(api.size), [-1, 0, 1, 8])
  assert.equal(api.copy(), 383)
}

function checkBytePatterns(compile) {
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(`
    (fn classify [(n i32/T)] i32/T
      (match (byte-array/literal n)
        ((:bytes) -1)
        ((:bytes (:or 0 255) :rest) 0)
        ((:bytes (:as (:range 1 127) x) :rest) (- 0 x))
        ((:bytes (:as (:range 128 254) x) :rest) x)))`))).exports
  for (let n = 0; n <= 255; n++) {
    assert.equal(api.classify(n), n === 0 || n === 255 ? 0 : n < 128 ? -n : n)
  }
}

function checkPackedPatterns(compile) {
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(`
    (struct Header [(mut tag i32/T :packed 8) (size i32/T :packed 16)])
    (fn make [(n i32/T)] Header (new Header n n))
    (fn read-tag [(h Header)] i32/T
      (match h
        ({tag (:or 0 255)} -1)
        ({tag (:as (:range 1 254) n)} n)))
    (fn read-size [(h Header)] i32/T
      (match h
        ({size (:as (:range 0 32767) n)} n)
        ({size (:as (:range 32768 65535) n)} (- 0 n))))`))).exports
  // Exercise every stored value, including writes that must discard high bits.
  for (let n = 0; n <= 65535; n++) {
    const header = api.make(n - 65536)
    const tag = n & 255
    assert.equal(api['read-tag'](header), tag === 0 || tag === 255 ? -1 : tag)
    assert.equal(api['read-size'](header), n < 32768 ? n : -n)
  }
}

function checkOrder(compile, endian) {
  const little = endian === 'le'
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(`
    (import std/byte-array)
    (import std/option)
    (fn make [(n i32/T)] byte-array/T (byte-array/create n))
    (fn put [(b byte-array/T) (i i32/T) (n i32/T)] unit/T (byte-array/set b i n))
    (fn byte-at [(b byte-array/T) (i i32/T)] i32/T (byte-array/get b i))
    (fn write16 [(b byte-array/T) (i i32/T) (v i32/T)] bool/T (byte-array/write-i16-${endian} b i v))
    (fn write32 [(b byte-array/T) (i i32/T) (v i32/T)] bool/T (byte-array/write-i32-${endian} b i v))
    (fn write64 [(b byte-array/T) (i i32/T) (v i64/T)] bool/T (byte-array/write-i64-${endian} b i v))
    (fn read64 [(b byte-array/T) (i i32/T) (fallback i64/T)] i64/T
      (option/value-or (byte-array/read-i64-${endian} b i) fallback))
    (fn/private result [(v (option/T i32/T))] i64/T
      (match v ((Some n) (i64/from-i32 n)) ((None) (i64/literal "4294967296"))))
    (fn u16 [(b byte-array/T) (i i32/T)] i64/T (result (byte-array/read-u16-${endian} b i)))
    (fn i16 [(b byte-array/T) (i i32/T)] i64/T (result (byte-array/read-i16-${endian} b i)))
    (fn get32 [(b byte-array/T) (i i32/T)] i32/T (byte-array/get-i32-${endian} b i))
    (fn read32 [(b byte-array/T) (i i32/T)] i64/T (result (byte-array/read-i32-${endian} b i)))`))).exports
  const pattern = Uint8Array.of(0, 0xff, 0x80, 0, 0xff, 0xff, 0xff, 0xff)
  const view = new DataView(pattern.buffer)
  for (let length = 0; length <= pattern.length; length++) {
    const b = api.make(length)
    for (let i = 0; i < length; i++) api.put(b, i, pattern[i])
    for (const [read, width, method] of [[api.u16, 2, 'getUint16'], [api.i16, 2, 'getInt16'], [api.read32, 4, 'getInt32']]) {
      for (const i of [-2147483648, -3, -2, -1, ...pattern.keys(), length, 2147483646, 2147483647]) {
        const fits = i >= 0 && i + width <= length
        assert.equal(read(b, i), fits ? BigInt(view[method](i, little)) : 4294967296n)
        if (width === 4) {
          if (fits) assert.equal(api.get32(b, i), view.getInt32(i, little))
          else assert.throws(() => api.get32(b, i), WebAssembly.RuntimeError)
        }
      }
    }
    for (const [write, width, method] of [[api.write16, 2, 'setInt16'], [api.write32, 4, 'setInt32']]) {
      for (const offset of [-2147483648, -1, ...pattern.keys(), length, 2147483647]) {
        for (const value of [0, -1, 0x12345678, -32768, -2147483648, 2147483647]) {
          const expected = pattern.slice(0, length)
          expected.forEach((byte, i) => api.put(b, i, byte))
          const fits = offset >= 0 && offset + width <= length
          assert.equal(write(b, offset, value), Number(fits))
          if (fits) {
            const encoded = new DataView(expected.buffer)
            encoded[method](offset, value, little)
            if (width === 2) {
              assert.equal(api.i16(b, offset), BigInt(encoded.getInt16(offset, little)))
              assert.equal(api.u16(b, offset), BigInt(encoded.getUint16(offset, little)))
            } else {
              assert.equal(api.read32(b, offset), BigInt(value))
            }
          }
          assert.deepEqual(expected.map((_, i) => api['byte-at'](b, i)), expected)
        }
      }
    }
  }
  const wide = api.make(10)
  const expected = new Uint8Array(10).fill(0xab)
  expected.forEach((v, i) => api.put(wide, i, v))
  const wideView = new DataView(expected.buffer)
  for (const offset of [0, 1, 2, 3, -1, 2147483647, -2147483648]) {
    const fits = offset >= 0 && offset + 8 <= expected.length
    for (const value of [0n, -1n, 0x123456789abcdef0n, -9007199254740993n, -(1n << 63n), (1n << 63n) - 1n]) {
      assert.equal(api.write64(wide, offset, value), Number(fits))
      if (fits) wideView.setBigInt64(offset, value, little)
      assert.deepEqual(expected.map((_, i) => api['byte-at'](wide, i)), expected)
      for (const fallback of [0n, -1n]) {
        assert.equal(api.read64(wide, offset, fallback), fits ? wideView.getBigInt64(offset, little) : fallback)
      }
    }
  }

}

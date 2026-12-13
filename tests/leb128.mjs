import assert from 'node:assert/strict'

export function checkLeb128(compile) {
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/leb128 :as leb)
(import std/pair)
(import std/result)
(fn make [(n i32/T)] byte-array/T (byte-array/repeat 165 n))
(fn put [(b byte-array/T) (i i32/T) (v i32/T)] unit/T (byte-array/set b i v))
(fn byte [(b byte-array/T) (i i32/T)] i32/T (byte-array/get b i))
(fn size [(v i32/T)] i32/T (leb/size-u32 v))
(fn encode [(v i32/T)] byte-array/T (leb/encode-u32 v))
(fn length [(b byte-array/T)] i32/T (byte-array/length b))
(fn/private failure [(e leb/Error)] (pair/T i32/T i32/T)
  (match e
    ((InvalidRange start limit) (pair/make -1 start))
    ((UnexpectedEnd at) (pair/make -2 at))
    ((TooLong at) (pair/make -3 at))
    ((Overflow at) (pair/make -4 at))))
(fn/private read [(b byte-array/T) (at i32/T) (limit i32/T)] (pair/T i32/T i32/T)
  (match (leb/read-u32 b at limit)
    ((Ok n) (pair/make (get n end) (get n value)))
    ((Err e) (failure e))))
(fn/private write [(b byte-array/T) (at i32/T) (limit i32/T) (v i32/T)] (pair/T i32/T i32/T)
  (match (leb/write-u32 b at limit v)
    ((Ok end) (pair/make end 0))
    ((Err e) (failure e))))
(export/values "read" read)
(export/values "write" write)
(fn size64 [(v i64/T)] i32/T (leb/size-u64 v))
(fn encode64 [(v i64/T)] byte-array/T (leb/encode-u64 v))
(fn/private wide-result [(r (result/T leb/Word64 leb/Error))] (pair/T i32/T i64/T)
  (match r
    ((Ok n) (pair/make (get n end) (get n value)))
    ((Err e) (let [code pos] (failure e) (pair/make code (i64/from-i32 pos))))))
(fn/private read64 [(b byte-array/T) (at i32/T) (limit i32/T)] (pair/T i32/T i64/T)
  (wide-result (leb/read-u64 b at limit)))
(fn/private signed [(b byte-array/T) (at i32/T) (limit i32/T) (width i32/T)] (pair/T i32/T i64/T)
  (wide-result (match width
    (32 (leb/read-s32 b at limit))
    (33 (leb/read-s33 b at limit))
    (64 (leb/read-s64 b at limit))
    (_ (trap)))))
(export/values "signed" signed)
(fn signed-size [(v i64/T)] i32/T (leb/size-s64 v))
(fn signed-encode [(v i64/T)] byte-array/T (leb/encode-s64 v))
(fn/private signed-write [(b byte-array/T) (at i32/T) (limit i32/T) (v i64/T)] (pair/T i32/T i32/T)
  (match (leb/write-s64 b at limit v)
    ((Ok end) (pair/make end 0))
    ((Err e) (failure e))))
(export/values "signed-write" signed-write)
(fn/private write64 [(b byte-array/T) (at i32/T) (limit i32/T) (v i64/T)] (pair/T i32/T i32/T)
  (match (leb/write-u64 b at limit v)
    ((Ok end) (pair/make end 0))
    ((Err e) (failure e))))
(export/values "read64" read64)
(export/values "write64" write64)`))).exports
  const bytes = b => Array.from({length: api.length(b)}, (_, i) => api.byte(b, i))
  // The byte patterns are independent of the encoder under test.
  for (const [value, expected] of [
    [0, [0]], [127, [127]], [128, [128, 1]], [16383, [255, 127]],
    [16384, [128, 128, 1]], [624485, [0xe5, 0x8e, 0x26]], [2097151, [255, 255, 127]],
    [2097152, [128, 128, 128, 1]], [268435455, [255, 255, 255, 127]],
    [268435456, [128, 128, 128, 128, 1]], [2147483647, [255, 255, 255, 255, 7]],
    [-2147483648, [128, 128, 128, 128, 8]], [-1, [255, 255, 255, 255, 15]],
  ]) {
    assert.equal(api.size(value), expected.length)
    assert.deepEqual(bytes(api.encode(value)), expected)
    const end = 1 + expected.length
    const b = api.make(end + 1)
    for (let limit = 1; limit < end; limit++) {
      assert.deepEqual(api.write(b, 1, limit, value), [-2, limit])
      assert.deepEqual(bytes(b), Array(end + 1).fill(165))
    }
    assert.deepEqual(api.write(b, 1, end, value), [end, 0])
    assert.deepEqual(bytes(b), [165, ...expected, 165])
    for (let limit = 1; limit < end; limit++) assert.deepEqual(api.read(b, 1, limit), [-2, limit])
    assert.deepEqual(api.read(b, 1, end + 1), [end, value])
  }
  const padded = api.make(7)
  for (let i = 1; i <= 4; i++) api.put(padded, i, i === 1 ? 129 : 128)
  for (let last = 0; last < 256; last++) {
    api.put(padded, 5, last)
    assert.deepEqual(api.read(padded, 1, 7),
      last >= 128 ? [-3, 5] : last >= 16 ? [-4, 5] : [6, (last << 28) | 1])
  }
  const original = bytes(padded)
  for (const [at, limit] of [[-1, 1], [3, 2], [0, 8], [8, 8], [0, 2147483647], [-2147483648, 7]]) {
    assert.deepEqual(api.read(padded, at, limit), [-1, at])
    assert.deepEqual(api.write(padded, at, limit, 1), [-1, at])
    assert.deepEqual(api.read64(padded, at, limit), [-1, BigInt(at)])
    assert.deepEqual(api.write64(padded, at, limit, -1n), [-1, at])
    assert.deepEqual(api['signed-write'](padded, at, limit, -1n), [-1, at])
    for (const width of [32, 33, 64]) assert.deepEqual(api.signed(padded, at, limit, width), [-1, BigInt(at)])
    assert.deepEqual(bytes(padded), original)
  }

  const wide = new Set([0n, 1n, 0x123456789abcdef0n, (1n << 64n) - 1n])
  for (let shift = 7n; shift < 64n; shift += 7n) {
    for (const delta of [-1n, 0n, 1n]) wide.add((1n << shift) + delta)
  }
  for (const unsigned of wide) {
    const expected = []
    let n = unsigned
    while (n >= 128n) {
      expected.push(Number(n % 128n) + 128)
      n /= 128n
    }
    expected.push(Number(n))
    const value = BigInt.asIntN(64, unsigned)
    assert.equal(api.size64(value), expected.length)
    assert.deepEqual(bytes(api.encode64(value)), expected)
    const end = 3 + expected.length
    const b = api.make(end + 1)
    for (let limit = 3; limit < end; limit++) {
      assert.deepEqual(api.write64(b, 3, limit, value), [-2, limit])
      assert.deepEqual(bytes(b), Array(end + 1).fill(165))
    }
    assert.deepEqual(api.write64(b, 3, end, value), [end, 0])
    assert.deepEqual(bytes(b), [165, 165, 165, ...expected, 165])
    for (let limit = 3; limit < end; limit++) assert.deepEqual(api.read64(b, 3, limit), [-2, BigInt(limit)])
    assert.deepEqual(api.read64(b, 3, end), [end, value])
    assert.deepEqual(api.read64(b, 3, end + 1), [end, value])
  }
  const ten = api.make(12)
  for (let i = 1; i < 10; i++) api.put(ten, i, i === 1 ? 129 : 128)
  for (let last = 0; last < 256; last++) {
    api.put(ten, 10, last)
    assert.deepEqual(api.read64(ten, 1, 12), last >= 128 ? [-3, 10n] :
      last > 1 ? [-4, 10n] : [11, BigInt.asIntN(64, (BigInt(last) << 63n) | 1n)])
  }
  for (const width of [32, 33, 64]) {
    const bound = 1n << BigInt(width - 1)
    const values = new Set([-bound, bound - 1n, -624485n, -1n, 0n, 1n, 624485n])
    for (let edge = 64n; edge < bound; edge *= 128n) {
      for (const delta of [-1n, 0n, 1n]) {
        values.add(edge + delta)
        values.add(-edge + delta)
      }
    }
    for (const value of values) {
      let size = 1
      while (BigInt.asIntN(size * 7, value) !== value) size++
      const digits = BigInt.asUintN(size * 7, value)
      const expected = Array.from({length: size}, (_, i) =>
        Number((digits >> BigInt(7 * i)) & 127n) + (i + 1 < size ? 128 : 0))
      assert.equal(api['signed-size'](value), size)
      assert.deepEqual(bytes(api['signed-encode'](value)), expected)
      const b = api.make(size + 2)
      assert.deepEqual(api['signed-write'](b, 1, size, value), [-2, size])
      assert.deepEqual(bytes(b), Array(size + 2).fill(165))
      assert.deepEqual(api['signed-write'](b, 1, size + 1, value), [size + 1, 0])
      assert.deepEqual(bytes(b), [165, ...expected, 165])
      for (let cut = 1; cut <= size; cut++) assert.deepEqual(api.signed(b, 1, cut, width), [-2, BigInt(cut)])
      assert.deepEqual(api.signed(b, 1, size + 2, width), [size + 1, value])
    }
    const count = Math.ceil(width / 7)
    const b = api.make(count + 2)
    for (let i = 1; i < count; i++) api.put(b, i, 128)
    for (let last = 0; last < 256; last++) {
      api.put(b, count, last)
      const value = BigInt.asIntN(7 * count, BigInt(last) << BigInt(7 * (count - 1)))
      const expected = last >= 128 ? [-3, BigInt(count)] :
        value < -bound || value >= bound ? [-4, BigInt(count)] : [count + 1, value]
      assert.deepEqual(api.signed(b, 1, count + 2, width), expected)
    }
  }
}

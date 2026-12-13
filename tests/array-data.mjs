import assert from 'node:assert/strict'

export function checkArrayData(compile) {
  const dataModule = new WebAssembly.Module(compile(`
(import pkg/blobs :as blobs)
(passive-data seed [7])
(fn make [(offset i32/T) (n i32/T)] byte-array/T (byte-array/from-data blobs/seed offset n))
(fn patch [(out byte-array/T) (to i32/T) (from i32/T) (n i32/T)] unit/T
  (byte-array/init-data blobs/seed out to from n))
(fn local [(out byte-array/T)] unit/T (byte-array/init-data seed out 0 0 1))
(fn drop [] unit/T (data/drop blobs/seed))
(fn byte [(out byte-array/T) (i i32/T)] i32/T (byte-array/get out i))
(fn size [(out byte-array/T)] i32/T (byte-array/length out))
(fn early [] i32/T (byte-array/length (byte-array/from-data blobs/seed (return 42) (trap))))`,
    new Map([['pkg/blobs', '(passive-data seed [11 22 255])']]), ['make', 'patch', 'local', 'drop', 'byte', 'size', 'early']))
  const data = new WebAssembly.Instance(dataModule).exports
  const slice = data.make(1, 2)
  const copy = data.make(1, 2)
  assert.equal(data.byte(slice, 1), 255)
  data.local(slice)
  assert.equal(data.byte(slice, 0), 7)
  assert.equal(data.byte(copy, 0), 22)
  data.patch(slice, 1, 0, 1)
  assert.equal(data.byte(slice, 1), 11)
  assert.equal(data.size(data.make(3, 0)), 0)
  assert.equal(data.early(), 42)
  for (const [start, n] of [[3, 1], [4, 0], [-1, 1], [0, -1]]) {
    assert.throws(() => data.make(start, n), WebAssembly.RuntimeError)
  }
  assert.throws(() => data.patch(slice, 1, 0, 2), WebAssembly.RuntimeError)
  assert.throws(() => data.patch(slice, 0, 2, 2), WebAssembly.RuntimeError)
  assert.equal(data.byte(slice, 0), 7)
  data.drop()
  const fresh = new WebAssembly.Instance(dataModule).exports
  assert.equal(fresh.byte(fresh.make(0, 1), 0), 11)
  assert.equal(data.byte(copy, 1), 255)
  assert.throws(() => data.make(0, 1), WebAssembly.RuntimeError)
  assert.throws(() => data.patch(slice, 0, 0, 1), WebAssembly.RuntimeError)
  assert.equal(data.size(data.make(0, 0)), 0)
  data.patch(slice, 2, 0, 0)

  const numericLayouts = [
    ['i32', 4, 'getInt32'], ['i64', 8, 'getBigInt64'],
    ['f32', 4, 'getFloat32'], ['f64', 8, 'getFloat64'],
  ]
  const raw = Uint8Array.of(99, 1, 2, 3, 4, 5, 6, 240, 191, 0, 0, 0, 128, 0, 0, 0, 128)
  const view = new DataView(raw.buffer)
  const numericData = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import samples/data :as samples)
(fn drop [] unit/T (data/drop samples/source))
(fn early [] i32/T (array/init-data samples/source (return 42) (trap) (trap) (trap)))
${numericLayouts.map(([type]) => `
(fn make-${type} [(start i32/T) (n i32/T)] (array/T ${type}/T) (array/from-data ${type}/T samples/source start n))
(fn patch-${type} [(a (array/T ${type}/T)) (at i32/T) (from i32/T) (n i32/T)] unit/T
  (array/init-data samples/source a at from n))
(fn get-${type} [(a (array/T ${type}/T)) (i i32/T)] ${type}/T (array/get a i))`).join('\n')}`,
    new Map([['samples/data', `(passive-data source [${raw.join(' ')}])`]]),
    ['drop', 'early', ...numericLayouts.flatMap(([type]) => [`make-${type}`, `patch-${type}`, `get-${type}`])]))).exports
  const savedNumbers = []
  for (const [type, width, read] of numericLayouts) {
    const make = numericData[`make-${type}`]
    const get = numericData[`get-${type}`]
    const count = (raw.length - 1) / width
    const array = make(1, count)
    for (let i = 0; i < count; i++) {
      assert.equal(get(array, i), view[read](1 + width * i, true))
    }
    const patch = numericData[`patch-${type}`]
    patch(array, 1, 0, 1)
    assert.equal(get(array, 1), view[read](0, true))
    const snapshot = () => Array.from({length: count}, (_, i) => get(array, i))
    const before = snapshot()
    for (const [to, from, n] of [[count - 1, 0, 2], [0, 2, count], [-1, 0, 1], [0, 0, -1]]) {
      assert.throws(() => patch(array, to, from, n), WebAssembly.RuntimeError)
      assert.deepEqual(snapshot(), before)
    }
    patch(array, count, raw.length, 0)
    savedNumbers.push(() => assert.equal(get(array, 0), view[read](1, true)))
    make(raw.length, 0)
    for (const [offset, length] of [[2, count], [1, count + 1], [raw.length + 1, 0], [-1, 0], [0, -1]]) {
      assert.throws(() => make(offset, length), WebAssembly.RuntimeError)
    }
  }
  assert.equal(numericData.early(), 42)
  numericData.drop()
  for (const check of savedNumbers) check()
  assert.throws(() => numericData['make-i64'](0, 1), WebAssembly.RuntimeError)
}

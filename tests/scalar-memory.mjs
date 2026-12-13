import assert from 'node:assert/strict'

/** Checks scalar memory access against little-endian bytes supplied by the host. */
export function checkScalarMemory(moduleBinaries) {
  const layouts = [
    ['i32', 1, 'byte', 'byte-signed', 'byte'],
    ['i32', 2, 'i16', 'i16', 'u16'],
    ['i32', 4, 'i32', 'i32'],
    ['i64', 1, 'i64-as-i8', 'i8-as-i64', 'u8-as-i64'],
    ['i64', 2, 'i64-as-i16', 'i16-as-i64', 'u16-as-i64'],
    ['i64', 4, 'i64-as-i32', 'i32-as-i64', 'u32-as-i64'],
    ['i64', 8, 'i64', 'i64'],
    ['f32', 4, 'f32', 'f32'],
    ['f64', 8, 'f64', 'f64'],
  ]
  const names = ['overflow', 'stop-read', 'stop-write']
  const functions = layouts.map(([type, width, store, load, unsigned]) => {
    names.push('write-' + store, 'read-' + load)
    if (unsigned) names.push('read-' + unsigned)
    return `
(fn write-${store} [(p i32/T) (v ${type}/T)] unit/T (memory/store-${store} heap :offset 129 :align ${width} p v))
(fn read-${load} [(p i32/T)] ${type}/T (memory/load-${load} heap :align 1 :offset 129 p))
${unsigned ? `(fn read-${unsigned} [(p i32/T)] ${type}/T (memory/load-${unsigned} heap :offset 129 p))` : ''}`
  }).join('\n')
  const input = `(import/memory heap "host" "heap" 1)
(fn overflow [] i32/T (memory/load-byte heap :offset 4294967295 1))
(fn stop-read [] bool/T (memory/load-f32 heap :offset 128 (return true)))
(fn stop-write [] i32/T (memory/store-i64 heap :align 4 1 (return 7)))
${functions}`
  for (const bytes of moduleBinaries(input, names)) {
    const heap = new WebAssembly.Memory({initial: 1})
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes), {host: {heap}}).exports
    const buffer = new Uint8Array(heap.buffer)
    assert.throws(api.overflow, WebAssembly.RuntimeError)
    assert.equal(api['stop-read'](), 1)
    assert.equal(api['stop-write'](), 7)
    for (const [type, width, store, load, unsigned] of layouts) {
      const write = api['write-' + store]
      const read = api['read-' + load]
      const wide = type === 'i64'
      const number = n => wide ? n : Number(n)
      const last = buffer.length - width - 129
      for (const p of [0, last]) {
        const address = p + 129
        buffer.fill(85, address - 1, address + width + 1)
        if (type.startsWith('f')) {
          for (const value of [-0, 1.25, -Infinity, NaN]) {
            write(p, value)
            const view = new DataView(heap.buffer)
            assert.equal(view['getFloat' + width * 8](address, true), value)
            assert.equal(read(p), value)
          }
        } else {
          const value = -0x1234567801020304n
          const input = wide ? value : BigInt.asIntN(32, value)
          write(p, number(input))
          for (let i = 0; i < width; i++) {
            assert.equal(buffer[address + i], Number((input >> BigInt(i * 8)) & 255n))
          }
          assert.equal(read(p), number(BigInt.asIntN(width * 8, input)))
          if (unsigned) assert.equal(api['read-' + unsigned](p), number(BigInt.asUintN(width * 8, input)))
        }
        assert.equal(buffer[address - 1], 85)
        if (p !== last) assert.equal(buffer[address + width], 85)
      }
      const tail = buffer.slice(-width)
      for (const p of [last + 1, -1]) {
        assert.throws(() => read(p), WebAssembly.RuntimeError)
        assert.throws(() => write(p, number(0n)), WebAssembly.RuntimeError)
      }
      assert.deepEqual(buffer.slice(-width), tail)
    }
  }
}

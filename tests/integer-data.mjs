import assert from 'node:assert/strict'

/** Compares active and passive integer runs with independently encoded bytes. */
export function checkIntegerData(moduleBinaries) {
  const parts = ['7', '"é"']
  const expected = [7, 195, 169]
  for (const width of [8, 16, 32, 64]) {
    const max = (1n << BigInt(width)) - 1n
    const min = -(1n << BigInt(width - 1))
    const laneCount = 128 / width
    const unsigned = width === 64 ? `"+${max}"` : String(max)
    const signed = width === 64 ? `"${min}"` : String(min)
    const lanes = Array.from({length: laneCount}, (_, i) => i % 2 ? unsigned : signed)
    const values = width === 64 ? ['"9007199254740993"', '-9007199254740991', '9007199254740991'] : ['-1']
    parts.push(`(:i${width})`, `(:i${width} ${values.join(' ')})`, `(:i${width}x${laneCount} ${lanes.join(' ')})`)
    for (const value of [...values, ...lanes]) {
      const bits = BigInt(value.replaceAll('"', ''))
      for (let i = 0; i < width; i += 8) expected.push(Number((bits >> BigInt(i)) & 255n))
    }
  }
  const data = '[' + parts.join(' ') + ']'
  const size = expected.length
  const input = `(memory heap 1)
(export "heap" (memory heap))
(data heap 1 ${data})
(passive-data seed ${data})
(fn copy [] unit/T (memory/init heap seed ${size + 1} 0 ${size}))`
  for (const bytes of moduleBinaries(input, ['copy'])) {
    const {heap, copy} = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    copy()
    assert.deepEqual([...new Uint8Array(heap.buffer, 0, size * 2 + 2)], [0, ...expected, ...expected, 0])
  }
}

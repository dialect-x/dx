import assert from 'node:assert/strict'
import {Worker} from 'node:worker_threads'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'

const atomicUpdates = ['sub', 'and', 'or', 'xor', 'exchange']
const packedAtomics = [
  [32, 8, 'load-byte', 'store-byte'], [32, 16, 'load-u16', 'store-i16'],
  [64, 8, 'load-u8-as-i64', 'store-i64-as-i8'],
  [64, 16, 'load-u16-as-i64', 'store-i64-as-i16'],
  [64, 32, 'load-u32-as-i64', 'store-i64-as-i32'],
]
/** Checks atomic operations across instances and workers against JavaScript Atomics. */
export async function checkAtomicMemory(compile, width) {
  const provider = compile(`
(memory heap ${width}/T 1 2 :shared)
(export "heap" (memory heap))`)
  const {heap} = new WebAssembly.Instance(new WebAssembly.Module(provider)).exports
  assert.ok(heap.buffer instanceof SharedArrayBuffer)
  const updates = atomicUpdates.flatMap(op => [32, 64].map(bits =>
    `(fn ${op}${bits} [(p ${width}/T) (n i${bits}/T)] i${bits}/T (memory/atomic-${op}-i${bits} c/heap p n))`))
  const packed = packedAtomics.map(([bits, storage, load, store]) => `
(fn read${bits}x${storage} [(p ${width}/T)] i${bits}/T (memory/atomic-${load} c/heap p))
(fn write${bits}x${storage} [(p ${width}/T) (x i${bits}/T)] unit/T (memory/atomic-${store} c/heap p x))`)
  const packedUpdates = packedAtomics.flatMap(([bits, storage]) => {
    const suffix = `u${storage}-as-i${bits}`
    const cell = `${bits}x${storage}`
    return [
      ...['add', ...atomicUpdates].map(op =>
        `(fn ${op}${cell} [(p ${width}/T) (n i${bits}/T)] i${bits}/T (memory/atomic-${op}-${suffix} c/heap p n))`),
      `(fn compare${cell} [(p ${width}/T) (e i${bits}/T) (n i${bits}/T)] i${bits}/T (memory/atomic-compare-exchange-${suffix} c/heap p e n))`,
    ]
  })
  const client = new WebAssembly.Module(compile(`
(import shared/cells-${width} :as c)
${updates.join('\n')}
${packed.join('\n')}
${packedUpdates.join('\n')}
(fn wait32 [(p ${width}/T) (e i32/T) (t i64/T)] i32/T (memory/atomic-wait-i32 c/heap p e t))
(fn wait64 [(p ${width}/T) (e i64/T) (t i64/T)] i32/T (memory/atomic-wait-i64 c/heap p e t))
(fn signal [(p ${width}/T) (n i32/T)] i32/T (memory/atomic-notify c/heap p n))
(fn fence [] unit/T (atomic/fence))
(fn add32 [(p ${width}/T) (n i32/T)] i32/T (memory/atomic-add-i32 c/heap p n))
(fn add64 [(p ${width}/T) (n i64/T)] i64/T (memory/atomic-add-i64 c/heap p n))
(fn compare32 [(p ${width}/T) (old i32/T) (n i32/T)] i32/T (memory/atomic-compare-exchange-i32 c/heap p old n))
(fn compare64 [(p ${width}/T) (old i64/T) (n i64/T)] i64/T (memory/atomic-compare-exchange-i64 c/heap p old n))
(fn write32 [(p ${width}/T) (x i32/T)] unit/T (memory/atomic-store-i32 c/heap p x))
(fn read32 [(p ${width}/T)] i32/T (memory/atomic-load-i32 c/heap p))
(fn write64 [(p ${width}/T) (x i64/T)] unit/T (memory/atomic-store-i64 c/heap p x))
(fn read64 [(p ${width}/T)] i64/T (memory/atomic-load-i64 c/heap p))`,
    new Map([[`shared/cells-${width}`, `(import/memory heap "env" "heap" ${width}/T 1 2 :shared)`]])))
  const writer = new WebAssembly.Instance(client, {env: {heap}}).exports
  const reader = new WebAssembly.Instance(client, {env: {heap}}).exports
  const address = width === 'i64' ? BigInt : Number
  reader.fence()
  assert.equal(reader.signal(address(0), 1), 0)
  for (const [wait, zero, other] of [['wait32', 0, 1], ['wait64', 0n, 1n]]) {
    assert.equal(reader[wait](address(0), other, 0n), 1)
    assert.equal(reader[wait](address(0), zero, 0n), 2)
    assert.throws(() => reader[wait](address(1), zero, 0n), WebAssembly.RuntimeError)
    const worker = new Worker(`
      const {workerData, parentPort} = require('node:worker_threads')
      const {client, heap, wait, pointer, zero} = workerData
      const api = new WebAssembly.Instance(client, {env: {heap}}).exports
      parentPort.postMessage('ready')
      require('node:assert/strict').equal(api[wait](pointer, zero, 5000000000n), 0)
    `, {eval: true, execArgv: [], workerData: {client, heap, wait, pointer: address(0), zero}})
    try {
      await Promise.all([
        once(worker, 'exit').then(([code]) => assert.equal(code, 0)),
        (async () => {
          await once(worker, 'message')
          const deadline = Date.now() + 5000
          while (reader.signal(address(0), 1) === 0) {
            assert.ok(Date.now() < deadline, 'worker did not enter the wait')
            await delay(1)
          }
        })(),
      ])
    } finally {
      await worker.terminate()
    }
  }
  for (const [bits, value, replacement, View] of [
    [32, -123456789, 42, Int32Array], [64, 9007199254740993n, -42n, BigInt64Array],
  ]) {
    const span = bits / 8
    const pos = heap.buffer.byteLength - span
    const cells = new View(heap.buffer)
    writer['write' + bits](address(pos), value)
    assert.equal(reader['read' + bits](address(pos)), value)
    assert.equal(Atomics.load(cells, pos / span), value)
    Atomics.store(cells, pos / span, replacement)
    assert.equal(reader['read' + bits](address(pos)), replacement)
    const one = bits === 32 ? 1 : 1n
    const maximum = bits === 32 ? 2147483647 : 9223372036854775807n
    const minimum = -maximum - one
    const p = address(pos)
    assert.equal(writer['compare' + bits](p, value, maximum), replacement)
    assert.equal(reader['compare' + bits](p, replacement, maximum), replacement)
    assert.equal(writer['add' + bits](p, one), maximum)
    assert.equal(Atomics.load(cells, pos / span), minimum)
    assert.equal(reader['compare' + bits](p, minimum, replacement), minimum)
    const reference = new View(new SharedArrayBuffer(span))
    for (const op of atomicUpdates) {
      for (const [before, operand] of [[minimum, one], [value, replacement], [maximum, value]]) {
        Atomics.store(reference, 0, before)
        writer['write' + bits](p, before)
        const old = Atomics[op](reference, 0, operand)
        assert.equal(reader[op + bits](p, operand), old, op)
        assert.equal(writer['read' + bits](p), Atomics.load(reference, 0), op)
      }
    }
    writer['write' + bits](p, replacement)
    for (const bad of [pos - 1, pos + span]) {
      assert.throws(() => writer['add' + bits](address(bad), one), WebAssembly.RuntimeError)
      assert.throws(() => reader['compare' + bits](address(bad), value, replacement), WebAssembly.RuntimeError)
      assert.throws(() => writer['write' + bits](address(bad), value), WebAssembly.RuntimeError)
      assert.throws(() => reader['read' + bits](address(bad)), WebAssembly.RuntimeError)
    }
    assert.equal(Atomics.load(cells, pos / span), replacement)
  }
  for (const [bits, storage] of packedAtomics) {
    const span = storage / 8
    const offset = 3 * span
    const data = new Uint8Array(heap.buffer, 0, 32)
    data.fill(0xa5)
    const write = writer[`write${bits}x${storage}`]
    const read = reader[`read${bits}x${storage}`]
    const pattern = 0x12345678fedcba98n
    write(address(offset), bits === 64 ? pattern : Number(BigInt.asIntN(32, pattern)))
    const low = BigInt.asUintN(storage, pattern)
    assert.equal(read(address(offset)), bits === 64 ? low : Number(low))
    const expected = new Uint8Array(32).fill(0xa5)
    for (let i = 0; i < span; i++) expected[offset + i] = Number((low >> BigInt(8 * i)) & 255n)
    assert.deepEqual(data, expected)
    const View = {8: Uint8Array, 16: Uint16Array, 32: Uint32Array}[storage]
    const reference = new View(new SharedArrayBuffer(span))
    const wide = bits === 64 ? BigInt : Number
    const value = 2 ** storage - 2
    const operand = 0x1_0000_0003
    for (const op of ['add', ...atomicUpdates, 'compare']) {
      const fn = writer[`${op}${bits}x${storage}`]
      const inputs = op === 'compare'
        ? [[value + 2 ** storage, operand], [value - 1, operand]]
        : [[operand], [-1]]
      for (const args of inputs) {
        data.fill(0xa5)
        write(address(offset), wide(value))
        Atomics.store(reference, 0, value)
        const old = Atomics[op === 'compare' ? 'compareExchange' : op](reference, 0, ...args)
        assert.equal(fn(address(offset), ...args.map(wide)), wide(old))
        expected.fill(0xa5)
        expected.set(new Uint8Array(reference.buffer), offset)
        assert.deepEqual(data, expected)
      }
      const invalid = span > 1 ? offset + 1 : heap.buffer.byteLength
      assert.throws(() => fn(address(invalid), ...inputs[0].map(wide)), WebAssembly.RuntimeError)
      assert.deepEqual(data, expected)
    }
    if (span > 1) {
      assert.throws(() => write(address(offset + 1), bits === 64 ? 0n : 0), WebAssembly.RuntimeError)
      assert.throws(() => read(address(offset + 1)), WebAssembly.RuntimeError)
      assert.deepEqual(data, expected)
    }
  }
  if (width === 'i32') {
    assert.throws(() => new WebAssembly.Instance(client, {
      env: {heap: new WebAssembly.Memory({initial: 1, maximum: 2})},
    }), WebAssembly.LinkError)
  }
}

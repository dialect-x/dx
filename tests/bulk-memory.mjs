import assert from 'node:assert/strict'

export function checkBulkMemory(moduleBinaries) {
  // An index above 127 requires a multibyte immediate, independently of pooled text.
  const segments = Array.from({length: 128}, (_, i) => `(data heap ${i} [])`).join(' ')
  const source = `(import/memory heap "env" "bytes" 1)
    (data heap 1 [77])
    (fn copy [(dest i32/T) (src i32/T) (n i32/T)] unit/T (memory/init heap seed dest src n))
    (fn drop-seed [] unit/T (data/drop seed))
    (fn quit [] i32/T (memory/init heap seed 1 (return 42) (trap)))
    (fn label [] i32/T (text/code-unit-at "Ω" 0))
    (start boot)
    (fn boot [] unit/T (do (text/code-unit-length "Dx") (memory/init heap seed 2 1 2)))
    ${segments} (passive-data seed [10 20 30 40])`
  for (const bytes of moduleBinaries(source, ['copy', 'drop-seed', 'quit', 'label'])) {
    const mod = new WebAssembly.Module(bytes)
    const make = () => {
      const memory = new WebAssembly.Memory({initial: 1})
      return [new WebAssembly.Instance(mod, {env: {bytes: memory}}).exports, new Uint8Array(memory.buffer)]
    }
    const [api, view] = make()
    assert.deepEqual(Array.from(view.slice(0, 5)), [0, 77, 20, 30, 0])
    assert.equal(api.label(), 937)
    assert.equal(api.quit(), 42)
    assert.equal(api.copy(1, 0, 4), 0)
    assert.deepEqual(Array.from(view.slice(1, 5)), [10, 20, 30, 40])
    api.copy(65536, 4, 0)
    for (const args of [[1, 2, 3], [65535, 0, 2], [1, -1, 0], [1, 0, -1]]) {
      assert.throws(() => api.copy(...args), WebAssembly.RuntimeError)
    }
    assert.equal(view[65535], 0)
    assert.deepEqual(Array.from(view.slice(1, 5)), [10, 20, 30, 40])
    assert.equal(api['drop-seed'](), 0)
    api['drop-seed']()
    api.copy(65536, 0, 0)
    assert.throws(() => api.copy(1, 0, 1), WebAssembly.RuntimeError)
    assert.throws(() => api.copy(1, 1, 0), WebAssembly.RuntimeError)
    const [other, fresh] = make()
    other.copy(10, 3, 1)
    assert.equal(fresh[10], 40)
  }
  for (const bytes of moduleBinaries('(fn discard [] unit/T (data/drop s)) (passive-data s [])', ['discard'])) {
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.equal(api.discard(), 0)
  }
  const bulkClient = '(memory heap 1)' + bulkFunctions + `
    (fn read [(p i32/T)] i32/T (memory/load-byte heap p))
    (global (mut trace) i32/T 0)
    (fn events [] i32/T (global/get trace))
    (fn/private mark [(digit i32/T) (v i32/T)] i32/T
      (do (global/set trace (+ (* (events) 10) digit)) v))
    (fn ordered [] unit/T (memory/copy heap heap (mark 1 0) (mark 2 1) (mark 3 1)))
    (fn stop-first [] i32/T (memory/fill heap (return 41) (mark 8 0) (mark 9 1)))
    (fn stop-middle [] i32/T (memory/copy heap heap (mark 4 0) (return 42) (mark 9 1)))
    (fn stop-last [] i32/T (memory/fill heap (mark 5 0) (mark 6 0) (return 43)))
    (fn failing [] unit/T (memory/fill heap (mark 1 65536) (mark 2 0) (mark 3 1)))`
  for (const bytes of moduleBinaries(bulkClient, ['copy', 'fill', 'read', 'events', 'ordered', 'stop-first', 'stop-middle', 'stop-last', 'failing'])) {
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    const prefix = () => Array.from({length: 8}, (_, i) => api.read(i))
    for (let i = 0; i < 8; i++) api.fill(i, i + 1, 1)
    assert.equal(api.copy(2, 0, 6), 0)
    assert.deepEqual(prefix(), [1, 2, 1, 2, 3, 4, 5, 6])
    api.copy(0, 2, 6)
    assert.deepEqual(prefix(), [1, 2, 3, 4, 5, 6, 5, 6])
    assert.equal(api.fill(1, -2, 4), 0)
    api.fill(65535, 511, 1)
    api.copy(65536, 65536, 0)
    api.fill(65536, 23, 0)
    assert.deepEqual(prefix(), [1, 254, 254, 254, 254, 6, 5, 6])
    const before = prefix()
    for (const args of [[65535, 0, 2], [0, 65535, 2], [0, 1, -1], [-1, 0, 0], [0, -1, 0]]) {
      assert.throws(() => api.copy(...args), WebAssembly.RuntimeError)
    }
    for (const args of [[65535, 0, 2], [0, 0, -1], [65537, 0, 0]]) {
      assert.throws(() => api.fill(...args), WebAssembly.RuntimeError)
    }
    assert.deepEqual(prefix(), before)
    assert.equal(api.read(65535), 255)
    api.ordered()
    assert.equal(api.events(), 123)
    assert.equal(api['stop-first'](), 41)
    assert.equal(api['stop-middle'](), 42)
    assert.equal(api['stop-last'](), 43)
    assert.equal(api.events(), 123456)
    assert.equal(api.read(0), 254)
    assert.throws(() => api.failing(), WebAssembly.RuntimeError)
    assert.equal(api.events(), 123456123)
  }
}

export const bulkFunctions = `
    (fn copy [(d i32/T) (s i32/T) (n i32/T)] unit/T (memory/copy heap heap d s n))
    (fn fill [(d i32/T) (v i32/T) (n i32/T)] unit/T (memory/fill heap d v n))`

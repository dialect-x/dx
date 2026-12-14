import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'

/** Checks table defaults before local initialization and segment values after it. */
export function checkConstants(compile) {
  checkSegmentOrder(compile)
  const provider = execFileSync('wasm-tools', ['parse'], {input: `(module
    (type $row (struct))
    (type $items (array i32))
    (global (export "row") (ref struct) (struct.new $row))
    (global (export "items") (ref array) (array.new_default $items (i32.const 2))))`})
  const {row, items} = new WebAssembly.Instance(new WebAssembly.Module(provider)).exports
  const module = new WebAssembly.Module(compile(`
(import/global row "m" "row" structref)
(import/global items "m" "items" arrayref)
(import/global seed "m" "seed" i32/T)
(global alias structref (global/get row))
(global (mut slot) (Nullable eq/T) (ref/nullable (eq/of-ref (global/get alias))))
(global n i32/T 14)
(table fixed i31/T 2 :init (i31/from-i32 (i32/- (global/get seed) 1)))
(elements fixed 1 [(i31/from-i32 (* 3 (global/get n)))])
(table cells (Nullable eq/T) 2 :init (ref/nullable (eq/of-ref (global/get row))))
(passive-elements patch arrayref [(global/get items)])
(fn read [(i i32/T)] i32/T (i32/from-i31 (table/get fixed i)))
(fn cell [(i i32/T)] (Nullable eq/T) (table/get cells i))
(fn update [] unit/T (table/init cells patch 1 0 1))
(fn swap [(x (Nullable eq/T))] (Nullable eq/T)
  (let old (global/get slot) (do (global/set slot x) old)))`))
  for (const seed of [43, -1, -2147483648]) {
    const api = new WebAssembly.Instance(module, {m: {seed, row, items}}).exports
    assert.equal(api.read(0), Number(BigInt.asIntN(31, BigInt(seed) - 1n)))
    assert.equal(api.read(1), 42)
    assert.equal(api.cell(1), row.value)
    api.update()
    assert.equal(api.cell(0), row.value)
    assert.equal(api.cell(1), items.value)
    assert.equal(api.swap(null), row.value)
    assert.equal(api.swap(items.value), null)
    assert.equal(api.swap(null), items.value)
  }
  const exception = compile(`
(import/global seed "m" "seed" exception)
(table saved exception 1 :init (global/get seed))
(export "saved" (table saved))`)
  assert.equal(WebAssembly.validate(exception), true)
}

function checkSegmentOrder(compile) {
  const library = `(memory bytes 1)
(data bytes 0 [11 12])
(passive-data patch [13])
(table slots funcref 2)
(fn before [] i32/T 11)
(elements slots 0 [before before])`
  const app = `(import library :as lib)
(passive-data patch [44])
(data lib/bytes 0 [42])
(fn after [] i32/T 42)
(elements lib/slots 0 [after])
(fn apply-patches [] unit/T
  (do
    (memory/init lib/bytes lib/patch 2 0 1)
    (memory/init lib/bytes patch 3 0 1)))
(export "slots" (table lib/slots))
(export "bytes" (memory lib/bytes))`
  const module = new WebAssembly.Module(compile(app, new Map([['library', library]])))
  const api = new WebAssembly.Instance(module).exports
  assert.equal(api.slots.get(0)(), 42)
  assert.equal(api.slots.get(1)(), 11)
  api['apply-patches']()
  assert.deepEqual([...new Uint8Array(api.bytes.buffer, 0, 4)], [42, 12, 13, 44])
}

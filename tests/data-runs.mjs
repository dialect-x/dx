import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'

/** Compares scalar and vector data runs with instructions assembled from WAT. */
export function checkDataRuns(compile) {
  const singles = ['0.2', '-0', '1.000000059604644775390625',
    '1.000000059604644775390625000001', '1e-45', '-inf', 'nan', '-nan:0x1', 'nan:0x7FFFFF']
  const doubles = ['0.2', '-0', '5e-324', 'inf', '-nan', 'nan:0x123456789abcd', '-nan:0xFFFFFFFFFFFFF']
  const singleRun = singles.map(s => /^[+-]?(nan|inf)/.test(s) ? s : JSON.stringify(s))
  const binary = compile(`
    (memory heap 1)
    (export "heap" (memory heap))
    (data heap 1 [(:f32 ${singleRun.join(' ')})])
    (passive-data seed [(:f64 ${doubles.join(' ')})])
    (export "copy" copy)
    (fn/private copy [] unit/T (memory/init heap seed ${1 + 4 * singles.length} 0 ${8 * doubles.length}))`)
  const {heap, copy} = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
  copy()
  const expected = []
  let offset = 1
  for (const [width, literals] of [[32, singles], [64, doubles]]) {
    for (const literal of literals) {
      expected.push(`(f${width}.store (i32.const ${offset}) (f${width}.const ${literal}))`)
      offset += width / 8
    }
  }
  const wat = `(module (memory (export "memory") 1) (func $init ${expected.join(' ')}) (start $init))`
  const reference = execFileSync('wasm-tools', ['parse', '-'], {input: wat})
  const {memory} = new WebAssembly.Instance(new WebAssembly.Module(reference)).exports
  const length = 1 + 4 * singles.length + 8 * doubles.length
  assert.deepEqual(new Uint8Array(heap.buffer, 0, length), new Uint8Array(memory.buffer, 0, length))

  const vectors = [
    ['i8x16', '0 1 2 3 4 5 6 7 8 9 10 11 12 13 -128 255'],
    ['i16x8', '-32768 1 2 3 4 5 6 65535'],
    ['i32x4', '-2147483648 2 3 4294967295'],
    ['i64x2', '9007199254740993 18446744073709551615'],
    ['f32x4', '0.2 -0 inf -nan:0x1'],
    ['f64x2', '-inf 0.2'],
  ]
  const groups = vectors.map(([shape, literals]) => {
    const lanes = literals.split(' ').map(s => {
      if (shape === 'i64x2' || (shape === 'f32x4' && !s.includes('inf') && !s.includes('nan'))) {
        return JSON.stringify(s)
      }
      return s
    })
    return `(:${shape} ${lanes.join(' ')})`
  })
  const mixed = compile(`
    (memory m 1)
    (export "m" (memory m))
    (passive-data seed ["é" ${groups.join(' ')} "🦀"])
    (export "init" init)
    (fn/private init [] unit/T (memory/init m seed 0 0 102))`)
  const {m, init} = new WebAssembly.Instance(new WebAssembly.Module(mixed)).exports
  init()
  const stores = vectors.map(([shape, literals], i) =>
    `(v128.store (i32.const ${2 + 16 * i}) (v128.const ${shape} ${literals}))`)
  const vectorWat = `(module (memory (export "m") 1)
    (data (i32.const 0) "é") (data (i32.const 98) "🦀")
    (func $init ${stores.join(' ')}) (start $init))`
  const vectorReference = execFileSync('wasm-tools', ['parse', '-'], {input: vectorWat})
  const expectedMemory = new WebAssembly.Instance(new WebAssembly.Module(vectorReference)).exports.m
  assert.deepEqual(new Uint8Array(m.buffer, 0, 102), new Uint8Array(expectedMemory.buffer, 0, 102))
}

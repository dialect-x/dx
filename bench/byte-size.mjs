// Include the data section, its count and the exported function in every size.
import assert from 'node:assert/strict'
import {createCompiler} from '../tools/in-memory.mjs'
import {adapter} from './compiler.mjs'

const compiler = createCompiler(adapter())
const entry = 'byte-size.dx'
const sizes = []
for (const count of [1, 2, 6, 7, 12, 13, 32, 128, 10000, 10001]) {
  const row = {count}
  for (const [name, value] of [
    ['small', i => i % 64],
    ['wide', i => 64 + i % 64],
    ['mixed', i => i % 256],
    ['repeated', () => 255],
  ]) {
    const items = Array.from({length: count}, (_, i) => value(i)).join(' ')
    const source = `(fn buffer [] byte-array/T (byte-array/literal ${items}))
(export "buffer" buffer)
(fn main [] unit/T ())`
    const {bytes: wasm, error} = compiler.buildCommand({[entry]: source}, entry)
    assert.ok(wasm, error)
    const {buffer} = new WebAssembly.Instance(new WebAssembly.Module(wasm)).exports
    assert.notEqual(buffer(), buffer())
    row[name] = wasm.length
  }
  sizes.push(row)
}
console.table(sizes)

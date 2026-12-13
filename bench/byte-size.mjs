// Include the data section, its count and the exported function in every size.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {resolve} from 'node:path'
import {createCompilerSession} from '../tools/compiler-session.mjs'

const compiler = createCompilerSession(() => { throw new Error('Unexpected external import') })
const entry = resolve('_build/byte-size.dx')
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
    const input = compiler.compile_command(entry, `(fn buffer [] byte-array/T (byte-array/literal ${items}))
(export "buffer" buffer)
(fn main [] unit/T ())`)
    const wasm = execFileSync('wasm-tools', ['strip', '-d', '^name$', '-'], {input})
    const {buffer} = new WebAssembly.Instance(new WebAssembly.Module(wasm)).exports
    assert.notEqual(buffer(), buffer())
    row[name] = wasm.length
  }
  sizes.push(row)
}
console.table(sizes)

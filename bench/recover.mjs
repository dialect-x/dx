import {command} from './compiler.mjs'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdtempSync, readFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {buildReader} from '../tools/wasm-to-dx.mjs'

const count = 600
const indices = Array.from({length: count}, (_, i) => i)
const functions = indices.map(i =>
  `(func $f${i} (export "sum${i}") (param i32) (result i32) local.get 0 i32.const ${i} i32.add)`)
const expected = [
  ...indices.map(i => `(fn/private f${i} [(p0 i32/T)] i32/T\n  (i32/+ p0 ${i}))`),
  ...indices.map(i => `(export "sum${i}" f${i})`),
].join('\n')

const work = mkdtempSync(join(tmpdir(), 'dx-recover-bench-'))
try {
  const file = join(work, 'input.wasm')
  execFileSync('wasm-tools', ['parse', '-', '-o', file], {input: '(module ' + functions.join('\n') + ')'})
  const wasm = readFileSync(file)
  const api = new WebAssembly.Instance(buildReader(command())).exports
  const input = api.buffer(wasm.length)
  wasm.forEach((byte, index) => api.put(input, index, byte))
  const names = api.labels(0)
  const samples = []
  let result
  for (let i = -40; i < 45; i++) {
    const start = performance.now()
    const [error, source] = api.recover(input, names)
    const elapsed = performance.now() - start
    assert.equal(error, 0)
    if (i >= 0) samples.push(elapsed)
    result = source
  }
  const source = Array.from({length: api.units(result)}, (_, i) =>
    String.fromCharCode(api['unit-at'](result, i))).join('')
  assert.equal(source, expected)
  console.log(JSON.stringify({
    functions: count, wasm_bytes: wasm.length, source_bytes: Buffer.byteLength(source),
    sha256: createHash('sha256').update(source).digest('hex'),
    median_ms: samples.toSorted((a, b) => a - b)[22], samples_ms: samples,
  }))
} finally {
  rmSync(work, {recursive: true, force: true})
}

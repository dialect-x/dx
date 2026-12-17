import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createCompiler} from '../tools/in-memory.mjs'

const adapters = process.argv.slice(2)
if (!adapters.length) throw new Error('Usage: node bench/definition-batch.mjs ADAPTER.wasm ...')
const cases = adapters.flatMap(adapter => {
  const compiler = createCompiler(new WebAssembly.Module(readFileSync(adapter)))
  return [0, 10000].map(lines => {
    const input = '; 0123456789 🙂\r\n'.repeat(lines) + '(fn foo [(x i32/T)] i32/T (do ' + 'x '.repeat(128) + '))'
    const offsets = [...input.matchAll(/\bx\b/g)].slice(1).map(hit => hit.index)
    assert.equal(offsets.length, 128)
    return {compiler, adapter, lines, input, offsets, samples: []}
  })
})

// Rebuild each snapshot so every timed batch includes the first lookup and misses the reply cache.
const entry = 'sample.dx'
for (let round = 0; round < 13; round++) {
  for (const {compiler, lines, input, offsets, samples} of cases) {
    const project = compiler.snapshot({[entry]: input})
    assert.deepEqual(project.check(entry), {ok: true})
    const start = performance.now()
    const result = project.definitionsAtOffsets(entry, offsets)
    const elapsed = performance.now() - start
    assert.deepEqual(result, {ok: true, definitions: Array(128).fill(entry + ':' + (lines + 1) + ':11')})
    if (round >= 4) samples.push(elapsed)
  }
  cases.reverse()
}
console.log(JSON.stringify(cases.reverse().map(({adapter, lines, samples}) => ({
  adapter, lines, median_ms: samples.toSorted((a, b) => a - b)[4], samples_ms: samples,
}))))

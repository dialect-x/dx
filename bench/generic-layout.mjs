import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createCompiler} from '../tools/in-memory.mjs'

const adapters = process.argv.slice(2)
if (!adapters.length) throw new Error('Usage: node bench/generic-layout.mjs ADAPTER.wasm ...')
const compilers = adapters.map(path => createCompiler(new WebAssembly.Module(readFileSync(path))))
const entry = 'layout.dx'
const size = 500

function fixture(shape, count) {
  const lines = ['(enum (Wrap A) (Box A))']
  for (let i = 0; i < count; i++) {
    const next = shape === 'shared' ? count : i + 1
    const target = shape === 'independent' ? 'Leaf' + i : 'G' + next
    const arg = shape === 'plain' || (shape === 'single' && i > 0) ? 'A' : '(Wrap A)'
    lines.push(`(enum (G${i} A) (Item (${target} ${arg})))`)
    if (shape === 'independent') lines.push(`(enum (${target} A) (End A))`)
  }
  if (shape !== 'independent') {
    const end = shape === 'cycle' ? '(G0 A)' : 'A'
    lines.push(`(enum (G${count} A) (End ${end}))`)
  }
  return {[entry]: lines.join('\n')}
}

for (const [shape, count] of [['chain', 8], ['shared', size], ['independent', size],
  ['plain', size], ['single', size], ['chain', size], ['cycle', size]]) {
  const sources = fixture(shape, count)
  const expected = shape === 'cycle'
    ? {ok: false, diagnostic: `${entry}:2:21: expanding generic layout for 'G1'`}
    : {ok: true}
  const times = adapters.map(() => [])
  for (let round = 0; round < 24; round++) {
    for (let j = 0; j < compilers.length; j++) {
      const i = (round + j) % compilers.length
      const start = performance.now()
      const result = compilers[i].snapshot(sources).check(entry)
      const elapsed = performance.now() - start
      assert.deepEqual(result, expected)
      if (round >= 9) times[i].push(elapsed)
    }
  }
  const median_ms = times.map(samples => samples.toSorted((a, b) => a - b)[7])
  console.log(JSON.stringify({shape, count, adapters, median_ms}))
}

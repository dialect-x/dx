// Compare the same command compiler workload with and without a baseline binary.
import assert from 'node:assert/strict'
import {command} from './compiler.mjs'
import {compileStandalone} from '../tools/standalone.mjs'
import {constants, copyFileSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

const samples = Number(process.argv[2] ?? 7)
assert.ok(Number.isInteger(samples) && samples > 0 && samples % 2 === 1)
const current = command()
const compilers = process.argv[3] ? [process.argv[3], current] : [current]
const work = mkdtempSync(join(tmpdir(), 'dx-positions-'))
const rows = []
try {
  // Keep build-directory differences and concurrent rebuilds out of the samples.
  const snapshots = compilers.map((binary, index) => {
    const snapshot = join(work, index + '.wasm')
    copyFileSync(binary, snapshot, constants.COPYFILE_EXCL)
    return snapshot
  })
  for (const count of [500, 2000, 8000, 16000]) {
    const file = join(work, count + '.dx')
    const source = '(fn divide [(x i32/T)] i32/T (i32// 42 x))\n(fn main [] unit/T\n  (do\n' +
      '    (divide 1)\n'.repeat(count) + '    ()))'
    writeFileSync(file, source, {flag: 'wx'})
    const timings = compilers.map(() => [])
    let expected
    for (let round = 0; round <= samples; round++) {
      const order = [...compilers.keys()]
      if (round % 2) order.reverse()
      for (const i of order) {
        const start = performance.now()
        const result = compileStandalone(snapshots[i], file, 'mapped-build')
        if (round) timings[i].push(performance.now() - start)
        if (expected) {
          assert.ok(result.equals(expected), 'command output changed')
        } else {
          const {positions, wasm} = JSON.parse(result)
          assert.ok(WebAssembly.validate(Buffer.from(wasm, 'base64')))
          const lines = positions.filter(row => row[4] === 4).map(row => row[3])
          assert.deepEqual(lines, Array.from({length: count}, (_, index) => index + 3))
          expected = result
        }
      }
    }
    const medianMs = timings.map(t => t.slice().sort((a, b) => a - b)[samples >> 1])
    rows.push({count, medianMs, timings})
  }
  console.log(JSON.stringify({samples, compilers, rows}, null, 2))
} finally {
  rmSync(work, {recursive: true, force: true})
}

// Compare the same command compiler workload with and without a baseline binary.
import assert from 'node:assert/strict'
import {command} from './compiler.mjs'
import {compileStandalone, compilerFrames, toolModule} from '../tools/standalone.mjs'
import {sourceMap} from '../tools/source-map.mjs'
import {constants, copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {SourceMap} from 'node:module'
import {fileURLToPath} from 'node:url'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

const samples = Number(process.argv[2] ?? 7)
assert.ok(Number.isInteger(samples) && samples > 0 && samples % 2 === 1)
const current = command()
const reader = toolModule(current, fileURLToPath(new URL('../tools/source-map.dx', import.meta.url)))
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
          // Decode markers through the same dX reader as a mapped build, outside the timed request.
          const [wasm, names, markers] = compilerFrames(result, 3, 'mapped build')
          assert.ok(WebAssembly.validate(wasm))
          const output = join(work, count + '.wasm')
          sourceMap(reader, wasm, JSON.parse(names), markers, name => join(work, name), output)
          const map = new SourceMap(JSON.parse(readFileSync(output + '.map')))
          const lines = []
          for (let i = 0; i < wasm.length; i++) {
            const row = map.findEntry(0, i)
            if (row?.generatedColumn === i && row.originalColumn === 4) lines.push(row.originalLine)
          }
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

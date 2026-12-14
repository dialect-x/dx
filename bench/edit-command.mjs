// Time one body edit with the launcher and verify each sample against a fresh build.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {performance} from 'node:perf_hooks'
import {fileURLToPath} from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const work = mkdtempSync(join(tmpdir(), 'dx-edit-'))
process.env.DX_CACHE_DIR = join(work, 'cache')
const entry = join(work, 'main.dx')
const leaf = join(work, 'step0.dx')
const output = join(work, 'command.wat')
const entryKey = createHash('sha256').update(entry).digest('hex')
const record = join(process.env.DX_CACHE_DIR, 'dx-commands-v1', entryKey + '.json')
const rows = {fresh: [], incremental: []}

function build() {
  execFileSync(join(root, 'dx'), ['build', entry, '--format', 'wat', '-o', output])
}
function edit(value) {
  writeFileSync(leaf, `(fn value [] i32/T ${value})`)
}
try {
  writeFileSync(entry, '(import step63) (import std/cli) (import std/text) (fn main [] unit/T (cli/println (text/of-i32 (step63/value))))')
  for (let i = 1; i < 64; i++) {
    writeFileSync(join(work, `step${i}.dx`), `(import step${i - 1}) (fn value [] i32/T (+ 1 (step${i - 1}/value)))`)
  }
  for (let i = 0; i < 12; i++) {
    let expected
    for (const mode of i % 2 ? ['incremental', 'fresh'] : ['fresh', 'incremental']) {
      edit(i + 100)
      build()
      edit(i)
      if (mode === 'fresh') rmSync(record)
      const start = performance.now()
      build()
      const elapsed = performance.now() - start
      const wat = readFileSync(output)
      if (expected) assert.deepEqual(wat, expected)
      expected = wat
      if (i >= 2) rows[mode].push(elapsed)
    }
  }
  const summary = Object.fromEntries(Object.entries(rows).map(([mode, samples]) => {
    const sorted = samples.toSorted((a, b) => a - b)
    return [mode, {median_ms: (sorted[4] + sorted[5]) / 2, samples_ms: samples}]
  }))
  console.log(JSON.stringify(summary, null, 2))
} finally {
  rmSync(work, {recursive: true, force: true})
}

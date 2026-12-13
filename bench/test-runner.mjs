// Compare identical suites without touching the checkout's sources or cache.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {appendFileSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

const samples = Number(process.argv[2] ?? 3)
assert.ok(Number.isSafeInteger(samples) && samples > 0 && samples % 2 === 1)
const root = fileURLToPath(new URL('../', import.meta.url))
const work = mkdtempSync(join(tmpdir(), 'dx-test-bench-'))
const configurations = [1, 4]
const rows = new Map(configurations.map(jobs => [jobs, [[], [], []]]))
let expected

function measure(jobs) {
  const start = performance.now()
  const {status, stdout, stderr} = spawnSync('./dx', ['test', '--jobs', String(jobs)], {
    cwd: work, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
  })
  const elapsed = performance.now() - start
  assert.equal(status, 0, stderr)
  assert.match(stdout, /\d+ passed, 0 failed, 0 file errors/)
  expected ??= stdout
  assert.equal(stdout, expected)
  return elapsed
}

try {
  for (const item of ['dx', 'moon.mod', 'src', 'std', 'tools', 'tests', '.mooncakes']) {
    if (item === '.mooncakes' && !existsSync(join(root, item))) continue
    cpSync(join(root, item), join(work, item), {recursive: true})
  }
  const checker = join(work, 'src/cmd/check_session/check.mbt')
  const source = readFileSync(checker, 'utf8')
  const marker = 'invalid dependencies'
  assert.ok(source.includes(marker))
  // Build once before timing.
  // Vary a diagnostic outside the tests' path to change the checker binary without changing the expected output.
  measure(4)
  for (let i = 0; i < samples; i++) {
    for (const jobs of configurations) {
      const [compiler, warm, edit] = rows.get(jobs)
      writeFileSync(checker, source.replace(marker, marker + ' ' + jobs + '-' + i))
      compiler.push(measure(jobs))
      warm.push(measure(jobs))
      appendFileSync(join(work, 'tests/argument.test.dx'), '\n; benchmark edit\n')
      edit.push(measure(jobs))
    }
    configurations.reverse()
  }
  console.log(expected.trimEnd().split('\n').at(-1))
  console.log('Median milliseconds over', samples, 'runs')
  console.log('jobs  compiler-edit  unchanged  test-edit')
  for (const [jobs, phases] of rows) {
    console.log(jobs, ...phases.map(values => Math.round(values.sort((a, b) => a - b)[Math.floor(samples / 2)])))
  }
} finally {
  rmSync(work, {recursive: true, force: true})
}

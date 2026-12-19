// Compare identical suites without touching the checkout's sources or cache.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {appendFileSync, cpSync, globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {copyForEdits} from '../tests/editable-copy.mjs'

const samples = Number(process.argv[2] ?? 3)
assert.ok(Number.isSafeInteger(samples) && samples > 0 && samples % 2 === 1)
const configurations = process.argv.length > 3 ? process.argv.slice(3).map(Number) : [1, 4]
assert.ok(configurations.every(n => Number.isInteger(n) && n > 0 && n <= 2147483647),
  'Expected positive worker counts in the dx test range')
assert.equal(new Set(configurations).size, configurations.length, 'Expected distinct worker counts')
const root = fileURLToPath(new URL('../', import.meta.url))
const work = mkdtempSync(join(tmpdir(), 'dx-test-bench-'))
// The same diagnostic edit in another run produces the same Wasm bytes.
// Keep engine code from an earlier invocation out of the compiler-edit measurement.
const home = join(work, '.home')
const env = {...process.env, HOME: home, DX_CACHE_DIR: join(work, '.cache'),
  XDG_CACHE_HOME: join(home, '.cache'), XDG_CONFIG_HOME: join(home, '.config')}
delete env.DX_COMPILER
const rows = new Map(configurations.map(jobs => [jobs, [[], [], []]]))
let expected

function suites(cwd) {
  return globSync('**/*.test.dx', {cwd, exclude: ['**/node_modules/**', '**/_build/**']}).sort()
}

function measure(jobs) {
  const start = performance.now()
  const {status, stdout, stderr} = spawnSync('./dx', ['test', '--jobs', String(jobs)], {
    cwd: work, env, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
  })
  const elapsed = performance.now() - start
  assert.equal(status, 0, stderr)
  assert.match(stdout, /\d+ passed, 0 failed, 0 file errors/)
  expected ??= stdout
  assert.equal(stdout, expected)
  return elapsed
}

try {
  mkdirSync(home)
  for (const item of ['dx', 'std', 'tools', 'pkg', 'app', 'verify']) {
    cpSync(join(root, item), join(work, item), {recursive: true})
  }
  mkdirSync(join(work, 'lib'))
  writeFileSync(join(work, 'lib/dx.wasm'), readFileSync(join(root, 'lib/dx.wasm')), {flag: 'wx'})
  copyForEdits(join(root, 'compiler'), join(work, 'compiler'), ['lookup.dx'])
  copyForEdits(join(root, 'tests'), join(work, 'tests'), ['argument.test.dx'])
  const files = suites(root)
  assert.deepEqual(suites(work), files, 'Benchmark copy must include every discovered test file')
  const checker = join(work, 'compiler/lookup.dx')
  const source = readFileSync(checker, 'utf8')
  const marker = 'expected at least one name'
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
  console.log(expected.trimEnd().split('\n').at(-1), 'across', files.length, 'files')
  console.log('Median milliseconds over', samples, samples === 1 ? 'run' : 'runs')
  console.log('jobs  compiler-edit  unchanged  test-edit')
  for (const [jobs, phases] of rows) {
    console.log(jobs, ...phases.map(values => Math.round(values.sort((a, b) => a - b)[Math.floor(samples / 2)])))
  }
} finally {
  rmSync(work, {recursive: true, force: true})
}

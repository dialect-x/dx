import {command} from './compiler.mjs'
import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {cpus} from 'node:os'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {parseArgs} from 'node:util'

const cwd = fileURLToPath(new URL('../', import.meta.url))
const workloads = [
  {name: 'single', args: ['-l', 'cli/println', 'app/greet.dx']},
  {name: 'repository', args: ['-l', '(fn']},
  {name: 'compiler-rows', args: ['(fn', 'compiler']},
  {name: 'repository-rows', args: ['(fn']},
]
const {values} = parseArgs({options: {profile: {type: 'boolean'}, compiler: {type: 'string'}}})
const compiler = values.compiler === undefined ? command() : resolve(values.compiler)
const flags = ['--compiler', compiler]
const maxBuffer = 16 * 1024 * 1024
function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = sorted.length / 2
  return (sorted[mid - 1] + sorted[mid]) / 2
}
function run({args}) {
  return execFileSync('./dx', ['search', ...flags, ...args], {cwd, maxBuffer, encoding: 'utf8'})
}
for (const job of workloads) {
  job.expected = run(job)
  job.samples = []
}
for (let i = 0; i < 12; i++) {
  for (const job of workloads) {
    const start = performance.now()
    const output = run(job)
    job.samples.push(performance.now() - start)
    assert.equal(output, job.expected)
  }
  workloads.reverse()
}
// Compare the launcher with direct execution of the same JS entry point.
// Keep profile instrumentation out of the ordinary end-to-end samples.
function stages(args, expected) {
  const samples = {launcher: [], serial: []}
  for (let i = 0; i < 6; i++) {
    for (const key of i % 2 ? ['serial', 'launcher'] : ['launcher', 'serial']) {
      const [command, ...prefix] = key === 'launcher' ? ['./dx', 'search'] : [process.execPath, 'tools/search.mjs', '']
      const start = performance.now()
      const run = spawnSync(command, [...prefix, ...flags, ...args], {
        cwd, maxBuffer, encoding: 'utf8', env: {...process.env, DX_SEARCH_PROFILE: '1'},
      })
      const total = performance.now() - start
      assert.ifError(run.error)
      assert.equal(run.status, 0, run.stderr)
      assert.equal(run.stdout, expected)
      samples[key].push({...JSON.parse(run.stderr), total})
    }
  }
  const summary = {}
  for (const [key, rows] of Object.entries(samples)) {
    summary[key] = Object.fromEntries(Object.keys(rows[0]).map(k => [k, median(rows.map(row => row[k]))]))
  }
  return summary
}
const results = workloads.map(({name, args, expected, samples}) => ({
  name, args, [args.includes('-l') ? 'paths' : 'rows']: expected.trimEnd().split('\n').length,
  bytes: Buffer.byteLength(expected),
  sha256: createHash('sha256').update(expected).digest('hex'),
  medianMs: median(samples), samplesMs: samples,
  stageMediansMs: values.profile ? stages(args, expected) : undefined,
}))
console.log(JSON.stringify({
  cpu: cpus()[0].model, node: process.version,
  compiler, results,
}, null, 2))

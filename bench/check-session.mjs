import assert from 'node:assert/strict'
import {spawn, spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {basename, join} from 'node:path'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'

const dx = fileURLToPath(new URL('../dx', import.meta.url))
const workloads = {
  '--wasm': ['tools/wasm-to-dx.dx', '(byte-array/repeat 0 size)', n => `(byte-array/repeat ${n} size)`],
  '--payments': ['app/json-total.dx', '(get item cents)', n => `(+ (get item cents) ${n})`],
}
const workload = Object.hasOwn(workloads, process.argv[2]) && workloads[process.argv[2]]
assert.ok(process.argv.length === (workload ? 3 : 2), 'Usage: node bench/check-session.mjs [--wasm|--payments]')
const work = mkdtempSync(join(tmpdir(), 'dx-check-edits-'))
const file = join(work, 'main.dx')
const leaf = workload ? file : join(work, 'step0.dx')
const client = workload ? readFileSync(new URL('../' + workload[0], import.meta.url), 'utf8') : ''
function edit(value) {
  if (workload) {
    const [path, body, replacement] = workload
    assert.equal(client.split(body).length, 2, 'Update the edit site in ' + path)
    writeFileSync(file, client.replace(body, value === 'false' ? value : replacement(value)))
  } else {
    writeFileSync(leaf, `(fn value [] i32/T ${value})`)
  }
}
if (!workload) {
  writeFileSync(file, '(import std/text) (import step63) (fn main [] text/T (text/of-i32 (step63/value)))')
  for (let i = 1; i < 64; i++) {
    writeFileSync(join(work, `step${i}.dx`), `(import step${i - 1}) (fn value [] i32/T (+ 1 (step${i - 1}/value)))`)
  }
}
edit(0)
const start = performance.now()
function session(args) {
  const proc = spawn(dx, ['check', ...args, '--stdio', file], {stdio: ['pipe', 'pipe', 'inherit']})
  const closed = once(proc, 'close')
  const replies = createInterface({input: proc.stdout})[Symbol.asyncIterator]()
  async function check() {
    proc.stdin.write('check\n')
    const {value, done} = await replies.next()
    assert.equal(done, false, 'checker exited before replying')
    return JSON.parse(value)
  }
  return {proc, closed, check}
}
const current = session([])
const baseline = process.env.DX_BASELINE ? session(['--compiler', process.env.DX_BASELINE]) : null
function single() {
  const result = spawnSync(dx, ['check', file], {encoding: 'utf8'})
  assert.equal(result.stdout, '')
  const diagnostic = result.stderr.replace(/^Blocking waiting for file lock [^\n]*\n/gm, '').trimEnd()
  if (result.status === 0) {
    assert.equal(diagnostic, '')
    return {ok: true}
  }
  assert.equal(result.status, 1, diagnostic)
  assert.ok(diagnostic.includes(leaf), diagnostic)
  return {ok: false, diagnostic}
}
const samples = {session: [], single: [], unchanged: [], unchangedInvalid: []}
const edits = {valid: {session: [], single: []}, invalid: {session: [], single: []}}
if (baseline) {
  samples.baseline = []
  edits.valid.baseline = []
  edits.invalid.baseline = []
}
try {
  assert.deepEqual(await current.check(), {ok: true})
  const first = performance.now() - start
  if (baseline) assert.deepEqual(await baseline.check(), {ok: true})
  const modes = baseline ? ['session', 'baseline', 'single'] : ['session', 'single']
  for (let i = 0; i < 18; i++) {
    const invalid = i % 3 === 1
    edit(invalid ? 'false' : i + 1)
    const responses = {}
    for (const mode of i % 2 ? modes : modes.toReversed()) {
      const begin = performance.now()
      responses[mode] = mode === 'single' ? single() : await (mode === 'session' ? current : baseline).check()
      const elapsed = performance.now() - begin
      assert.equal(responses[mode].ok, !invalid)
      if (i >= 3) {
        samples[mode].push(elapsed)
        edits[invalid ? 'invalid' : 'valid'][mode].push(elapsed)
      }
    }
    assert.deepEqual(responses.session, responses.single)
    if (baseline) assert.deepEqual(responses.baseline, responses.single)
    const begin = performance.now()
    assert.deepEqual(await current.check(), responses.single)
    if (i >= 3) samples[invalid ? 'unchangedInvalid' : 'unchanged'].push(performance.now() - begin)
  }
  for (const {proc, closed} of [current, baseline].filter(Boolean)) {
    proc.stdin.end()
    assert.deepEqual(await closed, [0, null])
  }
  function median(values) {
    const sorted = values.toSorted((a, b) => a - b)
    return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2
  }
  const editMedians = group => Object.fromEntries(modes.map(mode => [mode + '_ms', median(group[mode])]))
  console.log(JSON.stringify({
    workload: workload ? basename(workload[0], '.dx') : 'import-chain',
    valid_edit: editMedians(edits.valid), invalid_edit: editMedians(edits.invalid),
    first_session_ms: first, session_ms: median(samples.session),
    single_ms: median(samples.single), unchanged_ms: median(samples.unchanged),
    unchanged_invalid_ms: median(samples.unchangedInvalid), samples}, null, 2))
} finally {
  current.proc.kill()
  baseline?.proc.kill()
  rmSync(work, {recursive: true, force: true})
}

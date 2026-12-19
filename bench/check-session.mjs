import assert from 'node:assert/strict'
import {spawn, spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {basename, join} from 'node:path'
import {protocolLines} from '../tools/standalone-session.mjs'
import {fileURLToPath} from 'node:url'
import {copyForEdits} from '../tests/editable-copy.mjs'

const dx = fileURLToPath(new URL('../dx', import.meta.url))
const large = process.argv[2] === '--large'
const fallback = '(option/value-or (line-index/maybe-offset (source/lines file) line column) '
const position = ['compiler/position.dx', fallback + '-1', n => fallback + `-${n + 1}`, fallback + 'false']
const workloads = {
  '--large': position,
  '--position': position,
  '--wasm': ['tools/wasm-to-dx.dx', '(array/repeat "" count)', n => `(array/repeat "${n}" count)`],
  '--payments': ['app/json-total.dx', '(get item cents)', n => `(+ (get item cents) ${n})`],
}
const unsaved = process.argv[2] === '--unsaved'
const mode = unsaved ? '--payments' : process.argv[2]
const workload = Object.hasOwn(workloads, mode) && workloads[mode]
let revision
assert.ok(process.argv.length === (workload ? 3 : 2), 'Usage: node bench/check-session.mjs [--wasm|--payments|--unsaved|--large|--position]')
const work = mkdtempSync(join(tmpdir(), 'dx-check-edits-'))
const file = join(work, large ? 'compiler/lookup.dx' : workload === position ? position[0] : 'main.dx')
const leaf = large ? join(work, position[0]) : workload ? file : join(work, 'step0.dx')
const client = workload ? readFileSync(new URL('../' + workload[0], import.meta.url), 'utf8') : ''
function edit(value) {
  if (workload) {
    const [path, body, replacement, invalid = 'false'] = workload
    assert.equal(client.split(body).length, 2, 'Update the edit site in ' + path)
    const next = client.replace(body, value === 'false' ? invalid : replacement(value))
    if (unsaved) revision = next
    else writeFileSync(leaf, next)
  } else {
    writeFileSync(leaf, `(fn value [] i32/T ${value})`)
  }
}
function session(args) {
  const proc = spawn(dx, ['check', ...args, '--stdio', file], {stdio: ['pipe', 'pipe', 'inherit']})
  const closed = once(proc, 'close')
  const replies = protocolLines(proc.stdout)
  async function check() {
    proc.stdin.write(unsaved ? 'check-source ' + JSON.stringify(revision) + '\n' : 'check\n')
    const {value, done} = await replies.next()
    assert.equal(done, false, 'checker exited before replying')
    return JSON.parse(value)
  }
  return {proc, closed, check}
}
function single() {
  const result = spawnSync(dx, ['check', unsaved ? '-' : file], {input: revision, encoding: 'utf8'})
  assert.equal(result.stdout, '')
  const diagnostic = result.stderr.replace(/^Blocking waiting for file lock [^\n]*\n/gm, '').trimEnd()
  if (result.status === 0) {
    assert.equal(diagnostic, '')
    return {ok: true}
  }
  assert.equal(result.status, 1, diagnostic)
  assert.ok(diagnostic.includes(unsaved ? '<stdin>:' : leaf), diagnostic)
  return {ok: false, diagnostic: unsaved ? diagnostic.replace(/^<stdin>:/, file + ':') : diagnostic}
}
const samples = {session: [], single: [], unchanged: [], unchangedInvalid: []}
const edits = {valid: {session: [], single: []}, invalid: {session: [], single: []}}
if (process.env.DX_BASELINE) {
  samples.baseline = []
  samples.baselineUnchanged = []
  samples.baselineUnchangedInvalid = []
  edits.valid.baseline = []
  edits.invalid.baseline = []
}
let current, baseline
try {
  if (workload === position) {
    copyForEdits(new URL('../compiler/', import.meta.url), join(work, 'compiler'), [basename(workload[0])])
  } else if (mode === '--wasm') {
    writeFileSync(join(work, 'recovery.dx'), readFileSync(new URL('../tools/recovery.dx', import.meta.url)), {flag: 'wx'})
  } else if (!workload) {
    writeFileSync(file, '(import std/text) (import step63) (fn main [] text/T (text/of-i32 (step63/value)))')
    for (let i = 1; i < 64; i++) {
      writeFileSync(join(work, `step${i}.dx`), `(import step${i - 1}) (fn value [] i32/T (+ 1 (step${i - 1}/value)))`)
    }
  }
  if (unsaved) writeFileSync(file, client, {flag: 'wx'})
  edit(0)
  const start = performance.now()
  current = session([])
  if (process.env.DX_BASELINE) baseline = session(['--compiler', process.env.DX_BASELINE])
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
    for (const checker of [current, baseline].filter(Boolean)) {
      const group = checker === current ? 'unchanged' : 'baselineUnchanged'
      const begin = performance.now()
      const answer = await checker.check()
      const elapsed = performance.now() - begin
      assert.deepEqual(answer, responses.single)
      if (i >= 3) samples[group + (invalid ? 'Invalid' : '')].push(elapsed)
    }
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
  // A collection can move between the three edits, so total each cycle before taking the median.
  const cycles = Object.fromEntries(modes.map(mode => {
    const values = samples[mode]
    const totals = []
    for (let i = 0; i < values.length; i += 3) totals.push(values[i] + values[i + 1] + values[i + 2])
    return [mode, totals]
  }))
  console.log(JSON.stringify({
    workload: unsaved ? 'unsaved-json-total' : large ? 'compiler' : workload ? basename(workload[0], '.dx') : 'import-chain',
    edit_cycle: editMedians(cycles), valid_edit: editMedians(edits.valid), invalid_edit: editMedians(edits.invalid),
    recovery_edit: Object.fromEntries(modes.map(mode => [
      mode + '_ms', median(samples[mode].filter((_, i) => i % 3 === 2)),
    ])),
    first_session_ms: first, session_ms: median(samples.session),
    single_ms: median(samples.single), unchanged_ms: median(samples.unchanged),
    unchanged_invalid_ms: median(samples.unchangedInvalid),
    ...(baseline && {baseline_unchanged_ms: median(samples.baselineUnchanged),
      baseline_unchanged_invalid_ms: median(samples.baselineUnchangedInvalid)}),
    samples}, null, 2))
} finally {
  current?.proc.kill()
  baseline?.proc.kill()
  rmSync(work, {recursive: true, force: true})
}

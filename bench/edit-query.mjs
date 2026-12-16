import assert from 'node:assert/strict'
import {spawn, spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createInterface} from 'node:readline'
import {parseArgs} from 'node:util'
import {bootstrapHeap, compilerArgs} from '../tools/standalone.mjs'

const {values: {compound}, positionals} = parseArgs({
  allowPositionals: true, options: {compound: {type: 'boolean', default: false}},
})
const [compiler, baseline] = positionals
assert.ok(compiler && positionals.length <= 2, 'Usage: node bench/edit-query.mjs [--compound] COMMAND.wasm [BASELINE.wasm]')
const root = mkdtempSync(join(tmpdir(), 'dx-edit-query-'))
const layout = {root, file: 'lookup.dx'}
function args(image) {
  // Match the compiler checkout's heap in the disposable copy.
  const [run, ...rest] = compilerArgs(image, layout, 'session')
  return [run, '-O', bootstrapHeap, ...rest]
}

function session(image, name) {
  const proc = spawn('wasmtime', args(image), {stdio: ['pipe', 'pipe', 'inherit']})
  const closed = once(proc, 'close')
  const replies = createInterface({input: proc.stdout})[Symbol.asyncIterator]()
  const samples = {check: [], type: [], calls: []}
  async function request(query, group) {
    const start = performance.now()
    proc.stdin.write(query + '\n')
    const {value, done} = await replies.next()
    if (group) samples[group].push(performance.now() - start)
    assert.equal(done, false, 'checker exited before replying')
    return value
  }
  return {name, request, samples, proc, closed}
}

function median(values) {
  const sorted = values.toSorted((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

const sessions = []
try {
  cpSync(new URL('../compiler/', import.meta.url), root, {recursive: true})
  const dependency = join(root, 'position.dx')
  const original = readFileSync(dependency, 'utf8')
  const site = compound ? 'UTF-16 offset outside source' : '(if (>= at (text/code-unit-length s)) -1'
  assert.equal(original.split(site).length, 2, 'Update position.dx edit site')
  const entry = readFileSync(join(root, layout.file), 'utf8')
  const marker = '(match query\n    ((Function) "fn")'
  assert.equal(entry.split(marker).length, 2, 'Update lookup/spelling query site')
  const line = entry.slice(0, entry.indexOf(marker)).split('\n').length
  const type = `type ${line} 10`
  const definition = `definition ${line} 10`
  const calls = 'calls --bindings'
  sessions.push(session(compiler, 'current'))
  if (baseline) sessions.push(session(baseline, 'baseline'))
  for (const worker of sessions) assert.deepEqual(JSON.parse(await worker.request('check')), {ok: true})
  for (let i = 0; i < 6; i++) {
    const edit = compound ? site + ' ' + i : site.slice(0, -1) + (i + 2)
    writeFileSync(dependency, original.replace(site, edit))
    const queries = i % 2 ? ['check', calls, type, definition] : ['check', type, definition, calls]
    const fresh = spawnSync('wasmtime', args(compiler), {input: queries.join('\n') + '\n', encoding: 'utf8'})
    assert.equal(fresh.status, 0, fresh.stderr)
    const expected = fresh.stdout.trimEnd().split('\n')
    assert.equal(expected.length, queries.length)
    for (const reply of expected) assert.ok(JSON.parse(reply).ok, reply)
    assert.equal(JSON.parse(expected[queries.indexOf(type)]).type, 'Query')
    assert.ok(JSON.parse(expected[queries.indexOf(definition)]).definition)
    assert.ok(JSON.parse(expected[queries.indexOf(calls)]).calls)
    for (const worker of i % 4 < 2 ? sessions : sessions.toReversed()) {
      for (const [slot, query] of queries.entries()) {
        const group = slot < 2 ? query.split(' ')[0] : undefined
        assert.equal(await worker.request(query, group), expected[slot])
      }
    }
  }
  for (const {name, samples, proc, closed} of sessions) {
    proc.stdin.end()
    assert.deepEqual(await closed, [0, null])
    const medians = Object.fromEntries(Object.entries(samples).map(([key, values]) => [key, median(values)]))
    console.log(JSON.stringify({name, compound, medians_ms: medians, samples_ms: samples}))
  }
} finally {
  for (const {proc} of sessions) proc.kill()
  await Promise.allSettled(sessions.map(worker => worker.closed))
  rmSync(root, {recursive: true, force: true})
}

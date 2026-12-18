import assert from 'node:assert/strict'
import {spawn, spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {protocolLines} from '../tools/standalone-session.mjs'
import {parseArgs} from 'node:util'
import {bootstrapHeap, compilerArgs} from '../tools/standalone.mjs'
import {copyForEdits} from '../tests/editable-copy.mjs'

const sites = {
  gap: '(fn/private offset ',
  offset: '(option/value-or (line-index/maybe-offset (source/lines file) line column) -1',
  'validate-offset': 'UTF-16 offset outside source',
  'spelling-at': 'expected a written symbol at this position',
  record: '(variant _ Ok previous)',
}
const {values: {site, multiple, files}, positionals} = parseArgs({
  allowPositionals: true, options: {site: {type: 'string', default: 'offset'}, multiple: {type: 'boolean'}, files: {type: 'boolean'}},
})
const [compiler, baseline] = positionals
assert.ok(compiler && (!multiple || site === 'offset') && positionals.length <= 2 && Object.hasOwn(sites, site),
  `Usage: node bench/edit-query.mjs [--files] [--multiple | --site ${Object.keys(sites).join('|')}] COMMAND.wasm [BASELINE.wasm]`)
const work = mkdtempSync(join(tmpdir(), 'dx-edit-query-'))
const root = join(work, 'compiler')
const layout = {root, file: 'lookup.dx'}
function args(image) {
  // Match the compiler checkout's heap in the disposable copy.
  return compilerArgs(image, layout, 'session', [], {heap: bootstrapHeap})
}

function session(image, name) {
  const proc = spawn('wasmtime', args(image), {stdio: ['pipe', 'pipe', 'inherit']})
  const closed = once(proc, 'close')
  const replies = protocolLines(proc.stdout)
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
  copyForEdits(new URL('../compiler/', import.meta.url), root, files ? ['position.dx', 'revision.dx'] : ['position.dx'])
  const dependency = join(root, 'position.dx')
  const original = readFileSync(dependency, 'utf8')
  const markerText = sites[site]
  assert.equal(original.split(markerText).length, 2, `Update position/${site} edit site`)
  const second = sites['spelling-at']
  if (multiple) assert.equal(original.split(second).length, 2, 'Update position/spelling-at edit site')
  const revision = join(root, 'revision.dx')
  const before = files && readFileSync(revision, 'utf8')
  const increment = '(+ width 1)'
  if (files) assert.equal(before.split(increment).length, 2, 'Update revision/common-prefix edit site')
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
    let edit = markerText + ' ' + i
    if (site === 'gap') edit = `; Offset 🙂 ${i}\r\n` + markerText
    if (site === 'offset') edit = markerText.slice(0, -1) + (i + (multiple ? 20 : 2))
    if (site === 'record') edit = `(let cached${i} previous (variant _ Ok cached${i}))`
    const changed = original.replace(markerText, edit)
    writeFileSync(dependency, multiple ? changed.replace(second, second + ' ' + i) : changed)
    if (files) writeFileSync(revision, before.replace(increment, `(+ width (let step${i} 1 step${i}))`))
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
    console.log(JSON.stringify({name, site: multiple ? 'multiple' : site, files: files ? 2 : 1, medians_ms: medians, samples_ms: samples}))
  }
} finally {
  for (const {proc} of sessions) proc.kill()
  await Promise.allSettled(sessions.map(worker => worker.closed))
  rmSync(work, {recursive: true, force: true})
}

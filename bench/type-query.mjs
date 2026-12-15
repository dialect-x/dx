import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'
import {parseArgs} from 'node:util'
import {moduleSnapshot} from '../tools/check-source.mjs'
import {createCompiler} from '../tools/in-memory.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const {values: {adapter, offsets, large, check}} = parseArgs({options: {
  adapter: {type: 'string'}, offsets: {type: 'boolean'}, large: {type: 'boolean'}, check: {type: 'boolean'},
}})
const entry = large ? 'compiler/position.dx' : 'tools/find-files.dx'
const source = readFileSync(resolve(root, entry), 'utf8')

// Resolve each fixture outside the timing loop so edits above it cannot move the query.
function locate(fragment, name, type) {
  const start = source.indexOf(fragment)
  assert.ok(start >= 0 && start === source.lastIndexOf(fragment), fragment)
  assert.ok(fragment.includes(name), name)
  const at = start + fragment.indexOf(name)
  const lines = source.slice(0, at).split(/\r\n|\r|\n/)
  const column = [...lines.at(-1)].length + 1
  const hits = []
  let offset = at
  for (const scalar of name) {
    const position = offsets ? '--offset ' + offset : lines.length + ' ' + (column + hits.length)
    hits.push({position, type, offset})
    offset += scalar.length
  }
  return hits
}
const [firstName, secondName, ...others] = large ? [
  locate('(written (get (get input document)', 'written', '(array/T reader/Form)'),
  locate('(starts (array/map forms', 'starts', '(array/T i32/T)'),
  locate('(target (array/get answers', 'target', 'text/T'),
  locate('(name (try/result (spelling-at', 'name', 'text/T'),
] : [
  locate('(Err problem)', 'problem', 'directory/WalkError'),
  locate('(suffixes (array/T text/T))', 'suffixes', '(array/T text/T)'),
  locate('list-files [(first bool/T)', 'first', 'bool/T'),
  locate('(root text/T)', 'root', 'text/T'),
]
const visits = [firstName[2], ...others.map(hits => hits[0])]
function session() {
  if (adapter) {
    const module = new WebAssembly.Module(readFileSync(resolve(adapter)))
    process.chdir(root)
    const project = createCompiler(module, moduleSnapshot('std')).snapshot(moduleSnapshot(entry.split('/')[0]))
    return {
      query(position) {
        if (position === null) return project.check(entry)
        if (Array.isArray(position)) return project.typesAtOffsets(entry, position)
        if (offsets) return project.typeAtOffset(entry, Number(position.split(' ')[1]))
        const [line, column] = position.split(' ').map(Number)
        return project.typeAt(entry, line, column)
      },
    }
  }
  const proc = spawn('./dx', ['check', '--stdio', entry], {
    cwd: root, stdio: ['pipe', 'pipe', 'inherit'],
  })
  const closed = once(proc, 'close')
  const lines = createInterface({input: proc.stdout})[Symbol.asyncIterator]()
  return {
    async query(position) {
      if (Array.isArray(position)) position = '--offsets ' + position.join(' ')
      proc.stdin.write(position === null ? 'check\n' : 'type ' + position + '\n')
      const {value} = await lines.next()
      return JSON.parse(value)
    },
    close() {
      proc.stdin.end()
      return closed
    },
  }
}
let checker
async function measure(position, type) {
  const start = performance.now()
  checker ??= session()
  const reply = await checker.query(position)
  const elapsed = performance.now() - start
  assert.deepEqual(reply, {ok: true, type})
  return elapsed
}
function median(samples) {
  const sorted = samples.sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)].toFixed(4)
}
try {
  if (check) {
    const start = performance.now()
    checker = session()
    const result = await checker.query(null)
    const elapsed = performance.now() - start
    assert.deepEqual(result, {ok: true})
    console.log('Check including startup (ms)', elapsed.toFixed(2))
  }
  const revisited = [], repeated = [], firstPass = []
  for (let round = 0; round < 7; round++) {
    for (const {position, type} of visits) {
      const first = await measure(position, type)
      const second = await measure(position, type)
      if (round === 0) firstPass.push(first)
      if (round >= 2) {
        revisited.push(first)
        repeated.push(second)
      }
    }
  }
  // Walk unqueried columns in two identifiers so the position cache cannot satisfy these requests.
  // Keep the same source and dependencies.
  const fresh = []
  const hits = [...firstName, ...secondName].filter(hit => !visits.includes(hit))
  for (const hit of hits) fresh.push(await measure(hit.position, hit.type))
  if (offsets) {
    // Rotate the input order to keep every batch out of the whole-request cache.
    const batches = []
    for (let i = 0; i < hits.length; i++) {
      const ordered = hits.slice(i).concat(hits.slice(0, i))
      const positions = ordered.map(hit => hit.offset)
      const start = performance.now()
      const reply = await checker.query(positions)
      batches.push(performance.now() - start)
      assert.deepEqual(reply, {ok: true, types: ordered.map(hit => hit.type)})
    }
    console.log('Individual requests total', fresh.reduce((a, b) => a + b, 0).toFixed(4), 'ms')
    console.log('One batch of', hits.length, 'positions median', median(batches), 'ms')
  }
  console.log('Uncached position median', median(fresh), 'ms')
  console.log(check ? 'First visits after check (ms)' : 'First visit including startup (ms)', firstPass.map(ms => ms.toFixed(2)))
  console.log('Median of 15 warm queries in', entry)
  console.log('Revisited position', median(revisited), 'ms')
  console.log('Same position', median(repeated), 'ms')
} finally {
  await checker?.close?.()
}

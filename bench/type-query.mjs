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
const {values: {adapter}} = parseArgs({options: {adapter: {type: 'string'}}})
const entry = 'tools/find-files.dx'
function session() {
  if (adapter) {
    const module = new WebAssembly.Module(readFileSync(resolve(adapter)))
    process.chdir(root)
    const project = createCompiler(module, moduleSnapshot('std')).snapshot(moduleSnapshot('tools'))
    return {
      query(position) {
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
      proc.stdin.write('type ' + position + '\n')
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
  const revisited = [], repeated = [], firstPass = []
  for (let round = 0; round < 7; round++) {
    for (const [position, type] of [
      ['9 13', 'directory/WalkError'], ['13 20', 'bool/T'], ['14 33', 'text/T'],
    ]) {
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
  for (const [line, start, name, type] of [
    [9, 11, 'problem', 'directory/WalkError'],
    [13, 34, 'suffixes', '(array/T text/T)'],
  ]) {
    for (let i = 0; i < name.length; i++) {
      const position = line + ' ' + (start + i)
      if (position !== '9 13') fresh.push(await measure(position, type))
    }
  }
  console.log('Uncached position median', median(fresh), 'ms')
  console.log('First visit including startup (ms)', firstPass.map(ms => ms.toFixed(2)))
  console.log('Median of 15 warm queries in tools/find-files.dx')
  console.log('Revisited position', median(revisited), 'ms')
  console.log('Same position', median(repeated), 'ms')
} finally {
  await checker?.close?.()
}

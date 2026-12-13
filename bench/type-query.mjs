import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const proc = spawn('./dx', ['check', '--stdio', 'tools/find-files.dx'], {
  cwd: root, stdio: ['pipe', 'pipe', 'inherit'],
})
const closed = once(proc, 'close')
const lines = createInterface({input: proc.stdout})[Symbol.asyncIterator]()
async function measure(position, type) {
  const start = performance.now()
  proc.stdin.write('type ' + position + '\n')
  const {value} = await lines.next()
  const elapsed = performance.now() - start
  assert.deepEqual(JSON.parse(value), {ok: true, type})
  return elapsed
}
function median(samples) {
  const sorted = samples.sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)].toFixed(2)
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
  proc.stdin.end()
  await closed
}

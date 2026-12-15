import assert from 'node:assert/strict'
import {execFileSync, spawn} from 'node:child_process'
import {once} from 'node:events'
import {createInterface} from 'node:readline'

const expressions = Array.from({length: 12}, (_, i) => '(let x ' + i + ' (+ 1 (* x x)))')
const start = performance.now()
for (const [i, expression] of expressions.entries()) {
  assert.equal(execFileSync('./dx', ['eval', expression], {encoding: 'utf8'}), 1 + i * i + ' : i32/T\n')
}
const fresh = (performance.now() - start) / expressions.length
const launch = performance.now()
const child = spawn('./dx', ['eval', '--stdio'], {stdio: ['pipe', 'pipe', 'inherit']})
const closed = once(child, 'close')
const replies = createInterface({input: child.stdout})[Symbol.asyncIterator]()
try {
  let first
  for (const [i, expression] of expressions.entries()) {
    child.stdin.write(expression + '\n')
    const {value} = await replies.next()
    assert.deepEqual(JSON.parse(value), {ok: true, type: 'i32/T', value: String(1 + i * i)})
    if (!i) first = performance.now()
  }
  const warm = (performance.now() - first) / (expressions.length - 1)
  console.log('Mean fresh process %s ms, first reply %s ms, mean resident round trip %s ms',
    fresh.toFixed(2), (first - launch).toFixed(2), warm.toFixed(2))
} finally {
  child.stdin.end()
  assert.deepEqual(await closed, [0, null])
}

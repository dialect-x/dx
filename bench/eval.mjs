import assert from 'node:assert/strict'
import {execFileSync, spawn} from 'node:child_process'
import {once} from 'node:events'
import {createInterface} from 'node:readline'

const args = process.argv.slice(2)
const imported = args[0] === '--import' && args[1] === 'std/path'
const options = imported ? args.slice(2) : args
const typeOnly = options.length === 1 && options[0] === '--type'
if (options.length && !typeOnly && (options.length !== 2 || options[0] !== '--timeout' || !/^[1-9][0-9]*$/.test(options[1]))) {
  throw new Error('Usage: node bench/eval.mjs [--import std/path] [--type | --timeout MS]')
}
const expressions = Array.from({length: 251}, (_, i) => imported
  ? `(path/resolve "src/lib" "../main${i}.dx")`
  : '(let x ' + i + ' (+ 1 (* x x)))')
const type = imported ? 'text/T' : 'i32/T'
const display = i => imported ? JSON.stringify(`src/main${i}.dx`) : String(1 + i * i)
const samples = expressions.slice(0, 12)
const start = performance.now()
for (const [i, expression] of samples.entries()) {
  const expected = (typeOnly ? type : display(i) + ' : ' + type) + '\n'
  assert.equal(execFileSync('./dx', ['eval', ...args, expression], {encoding: 'utf8'}), expected)
}
const fresh = (performance.now() - start) / samples.length
const launch = performance.now()
const child = spawn('./dx', ['eval', ...args, '--stdio'], {stdio: ['pipe', 'pipe', 'inherit']})
const closed = once(child, 'close')
const replies = createInterface({input: child.stdout})[Symbol.asyncIterator]()
try {
  const times = []
  let first
  for (const [i, expression] of expressions.entries()) {
    const sent = performance.now()
    child.stdin.write(expression + '\n')
    const {value} = await replies.next()
    assert.deepEqual(JSON.parse(value), typeOnly ? {ok: true, type} : {ok: true, type, value: display(i)})
    const received = performance.now()
    if (i === 0) first = received
    else times.push(received - sent)
  }
  times.sort((a, b) => a - b)
  const warm = times.reduce((total, sample) => total + sample, 0) / times.length
  const p95 = times[Math.ceil(0.95 * times.length) - 1]
  console.log('Mean fresh process %s ms, first reply %s ms, mean resident round trip %s ms (p95 %s ms)',
    fresh.toFixed(2), (first - launch).toFixed(2), warm.toFixed(2), p95.toFixed(2))
} finally {
  child.stdin.end()
  assert.deepEqual(await closed, [0, null])
}

import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'

async function inspect(input, end, status, expected) {
  const child = spawn('./dx', ['run', 'examples/http.dx'], {timeout: 30000})
  const closed = once(child, 'close')
  let output = '', errors = ''
  child.stdout.setEncoding('utf8').on('data', chunk => { output += chunk })
  child.stderr.setEncoding('utf8').on('data', chunk => { errors += chunk })
  if (end) child.stdin.end(input)
  else child.stdin.write(input)
  assert.deepEqual(await closed, [status, null], errors || 'expected completion without waiting for EOF')
  assert.equal(output, status ? '' : expected)
  assert.equal(errors, status ? expected : '')
}

const head = 'POST /upload HTTP/1.1\r\nHost: localhost\r\nContent-Length: 5000\r\n\r\n'
// Keep the pipe open across multiple reads to catch accidental EOF dependencies.
await inspect(head + 'x'.repeat(5000), false, 0, 'POST /upload 5000 bytes\n')
await inspect(head + 'x', true, 1, 'incomplete request\n')
await inspect('GET / HTTP/1.1\r\nHost: x\r\nHost: y\r\n\r\n', false, 1, 'invalid or unsupported request\n')

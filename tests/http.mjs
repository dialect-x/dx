import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'

async function inspect(input, end, status, expected, ...args) {
  const child = spawn('./dx', ['run', 'examples/http.dx', ...args], {timeout: 30000})
  const closed = once(child, 'close')
  const output = []
  let errors = ''
  child.stdout.on('data', chunk => output.push(chunk))
  child.stderr.setEncoding('utf8').on('data', chunk => { errors += chunk })
  if (end) child.stdin.end(input)
  else child.stdin.write(input)
  assert.deepEqual(await closed, [status, null], errors || 'expected completion without waiting for EOF')
  assert.deepEqual(Buffer.concat(output), Buffer.from(status ? '' : expected))
  assert.equal(errors, status ? expected : '')
}

const head = 'POST /upload HTTP/1.1\r\nHost: localhost\r\nContent-Length: 5000\r\n\r\n'
// Keep the pipe open across multiple reads to catch accidental EOF dependencies.
await inspect(head + 'x'.repeat(5000), false, 0, 'POST /upload 5000 bytes\n')
await inspect(head + 'x', true, 1, 'incomplete request\n')
await inspect('GET / HTTP/1.1\r\nHost: x\r\nHost: y\r\n\r\n', false, 1, 'invalid or unsupported request\n')

const body = Buffer.alloc(5000)
for (let i = 0; i < body.length; ++i) body[i] = i % 256
const response = Buffer.from('HTTP/1.1 200 OK\r\nContent-Length: 5000\r\nConnection: close\r\nContent-Type: application/octet-stream\r\n\r\n')
const suffix = Buffer.from('GET /next HTTP/1.1\r\nHost: x\r\n\r\n')
await inspect(Buffer.concat([Buffer.from(head), body, suffix]), false, 0,
  Buffer.concat([response, body]), '--echo')
await inspect(Buffer.concat([Buffer.from(head.replace('POST', 'HEAD')), body]), false, 0,
  response, '--echo')
await inspect(head + 'x', true, 1, 'incomplete request\n', '--echo')

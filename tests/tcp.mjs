// Exercise the native host with ephemeral loopback ports and no DNS.
import assert from 'node:assert/strict'
import {execFile, execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {createServer} from 'node:net'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {promisify} from 'node:util'

const work = mkdtempSync(join(tmpdir(), 'dx tcp '))
const run = promisify(execFile)
const responder = join(work, 'responder.wasm')
const sockets = new Set()
const requests = []
const address = '127.0.0.1'
let connections = 0
let mode = 'echo'

function accept(socket) {
  connections++
  sockets.add(socket)
  socket.on('error', error => assert.ok(['ECONNRESET', 'EPIPE'].includes(error.code), error))
  socket.on('close', () => sockets.delete(socket))
  const chunks = []
  socket.on('data', chunk => chunks.push(chunk))
  socket.on('end', () => {
    const data = Buffer.concat(chunks)
    if (mode === 'binary') {
      if (!data.length) return socket.end()
      if (data.length === 1) return socket.end(Buffer.alloc(65537))
      if (data.length === 2) return
      assert.deepEqual(data, Buffer.alloc(65536, 255))
      return socket.end(data)
    }
    if (mode.startsWith('http-')) {
      const split = data.indexOf('\r\n\r\n')
      assert.ok(split > 0)
      const body = data.subarray(split + 4)
      const head = data.subarray(0, split).toString()
      assert.ok(head.startsWith(`POST /rpc HTTP/1.1\r\nHost: 127.0.0.1:${server.address().port}\r\n`))
      assert.ok(head.includes('\r\nContent-Type: application/json\r\n'))
      assert.ok(head.endsWith('Content-Length: ' + body.length))
      assert.deepEqual(JSON.parse(body), {jsonrpc: '2.0', method: 'echo', params: ['hi 🙂'], id: 1})
      const json = mode === 'http-json' ? '{' : JSON.stringify({jsonrpc: '2.0', id: 1, result: ['hi 🙂']})
      const length = Buffer.byteLength(json)
      const response = `HTTP/1.1 200 OK\r\nContent-Length: ${length}\r\n`
      if (mode === 'http-status') return socket.end('HTTP/1.1 503 Unavailable\r\nContent-Length: 0\r\n\r\n')
      if (mode === 'http-duplicate') return socket.end(response + 'Content-Length: ' + length + '\r\n\r\n' + json)
      if (mode === 'http-short') return socket.end(response + '\r\n' + json.slice(0, -1))
      if (mode === 'http-extra') return socket.end(response + '\r\n' + json + ' ')
      const fields = {
        'http-ok': 'cOnTeNt-TyPe: Application/JSON; Charset="Utf-8"\r\n',
        'http-json': 'Content-Type: application/json\r\n',
        'http-missing': '',
        'http-repeated': 'Content-Type: application/json\r\ncontent-type: application/json\r\n',
        'http-combined': 'Content-Type: application/json, text/plain\r\n',
        'http-charset': 'Content-Type: application/json; charset=latin1\r\n',
        'http-other': 'Content-Type: application/jsonp\r\n',
      }
      assert.ok(Object.hasOwn(fields, mode))
      return socket.end(response + fields[mode] + '\r\n' + json)
    }
    const request = JSON.parse(data)
    assert.deepEqual(request, {jsonrpc: '2.0', method: 'echo', params: ['hi 🙂'], id: 1})
    requests.push(request)
    if (mode === 'responder') {
      const reply = execFileSync('wasmtime', [responder], {input: data, timeout: 5000})
      return socket.end(reply)
    }
    if (mode === 'stall') return
    if (mode === 'trickle') {
      // A timeout reset by each read would accept this late but otherwise valid reply.
      let writes = 0
      const timer = setInterval(() => {
        if (++writes < 60) return socket.write(' ')
        clearInterval(timer)
        socket.end(JSON.stringify({jsonrpc: '2.0', id: 1, result: request.params}))
      }, 10)
      socket.on('close', () => clearInterval(timer))
      return
    }
    if (mode === 'invalid') return socket.end(Buffer.of(255))
    const reply = JSON.stringify({jsonrpc: '2.0', id: mode === 'wrong' ? 2 : 1, result: request.params})
    socket.write(reply.slice(0, 12))
    setImmediate(() => socket.end(reply.slice(12)))
  })
}

async function check(program, args, status = 0, output = '', error = '') {
  const result = await run(program, args, {timeout: 60000}).catch(e => e)
  if (result instanceof Error && !Number.isInteger(result.code)) throw result
  assert.equal(result.code ?? 0, status, result.message)
  assert.equal(result.stdout, output)
  if (error instanceof RegExp) assert.match(result.stderr, error)
  else assert.equal(result.stderr, error)
}

const server = createServer({allowHalfOpen: true}, accept)
const other = createServer({allowHalfOpen: true}, accept)
try {
  for (const listener of [server, other]) {
    listener.listen(0, address)
    await once(listener, 'listening')
  }
  const port = String(server.address().port)
  const alternate = String(other.address().port)
  const grant = ['--allow-connect', address + ':' + port]
  const source = 'support/app/request.dx'
  const call = [source, port, 'hi 🙂']
  const denied = number => 'requires --allow-connect 127.0.0.1:' + number + '\n'
  const success = 'hi 🙂\n'
  if (process.env.DX_COMPILER) {
    const bounded = join(work, 'bounded.dx')
    writeFileSync(bounded, `(import std/tcp)
(fn bounded [(payload byte-array/T)] unit/T :effects []
  (do (tcp/exchange-loopback ${port} payload) ()))`, {flag: 'wx'})
    await check('./dx', ['check', bounded], 1, '',
      /cannot verify :effects \[\]: bounded -> tcp\/exchange-loopback -> tcp\/exchange -> dx_tcp_v1\.exchange/)
  }
  for (const invalid of ['localhost:42', '127.0.0.2:42', '127.0.0.1:0', '127.0.0.1:01', '127.0.0.1:65536']) {
    await check('./dx', ['run', '--allow-connect', invalid, ...call], 2, '', /--allow-connect requires/)
  }
  await check('./dx', ['run', ...grant, ...grant, ...call], 2, '', /--allow-connect requires/)
  await check('./dx', ['build', ...grant, source, '-o', join(work, 'portable.wasm')], 2, '', /Configure grants/)
  await check('./dx', ['run', ...call], 1, '', denied(port))
  await check('./dx', ['run', ...grant, source, alternate, 'hi 🙂'], 1, '', denied(alternate))
  assert.equal(connections, 0)
  // Bypass the library checks to verify that the host itself enforces the limits.
  const raw = join(work, 'raw.dx')
  writeFileSync(raw, `(import/fn exchange "dx_tcp_v1" "exchange" [i32/T i32/T i32/T] i32/T)
(memory buffer 1 1)
(export "dx_tcp_memory" (memory buffer))
(fn main [] unit/T
  (if (and
    (= (exchange ${alternate} 0 1) -1)
    (= (exchange ${Number(port) + 65536} 0 1) -2)
    (= (exchange ${port} -1 1000) -2)
    (= (exchange ${port} 65537 1000) -3)
    (= (exchange ${port} 0 30001) -2)) () (trap)))`, {flag: 'wx'})
  await check('./dx', ['run', '--source-map', ...grant, raw])
  const missing = join(work, 'missing.dx')
  writeFileSync(missing, `(import/fn exchange "dx_tcp_v1" "exchange" [i32/T i32/T i32/T] i32/T)
(fn main [] unit/T (if (= (exchange ${port} 0 1000) -2) () (trap)))`, {flag: 'wx'})
  await check('./dx', ['run', ...grant, missing])
  assert.equal(connections, 0)
  await check('./dx', ['run', ...grant, ...call], 0, success)
  await check('./dx', ['run', ...call], 1, '', denied(port))
  assert.equal(connections, 1)
  const client = join(work, 'client')
  await check('./dx', ['build', ...grant, source, '--format', 'native', '-o', client])
  await check(client, [alternate, 'hi 🙂'], 1, '', denied(alternate))
  assert.equal(connections, 1)
  await check('./dx', ['build', 'support/app/jsonrpc.dx', '-o', responder])
  mode = 'responder'
  await check(client, [port, 'hi 🙂', '--timeout', '10000'], 0, success)
  for (const [scenario, message] of [
    ['wrong', 'unexpected reply ID or result'], ['invalid', 'invalid UTF-8 reply'],
    ['stall', 'exchange timed out'], ['trickle', 'exchange timed out'],
  ]) {
    mode = scenario
    await check(client, [port, 'hi 🙂', '--timeout', '150'], 1, '', message + '\n')
  }
  assert.equal(requests.length, 6)

  assert.equal(connections, 6)
  const beforeHttp = connections
  mode = 'http-ok'
  await check('./dx', ['run', ...grant, ...call, '--http'], 0, success)
  await check('./dx', ['run', ...call, '--http'], 1, '', denied(port))
  assert.equal(connections - beforeHttp, 1)
  const failures = [
    ['http-status', 'HTTP status 503'],
    ['http-duplicate', 'invalid HTTP reply'],
    ['http-short', 'invalid HTTP reply'],
    ['http-extra', 'invalid HTTP reply'],
    ['http-missing', 'missing HTTP Content-Type'],
    ['http-repeated', 'repeated HTTP Content-Type'],
    ['http-combined', 'invalid HTTP Content-Type'],
    ['http-charset', 'expected UTF-8 JSON'],
    ['http-other', 'expected application/json'],
    ['http-json', 'invalid JSON reply'],
  ]
  for (const [scenario, error] of failures) {
    mode = scenario
    await check(client, [port, 'hi 🙂', '--http'], 1, '', error + '\n')
  }

  assert.equal(connections - beforeHttp, 1 + failures.length)
  const beforeBinary = connections
  // Repeated successes and failures must close the descriptor before returning to dX.
  mode = 'binary'
  const fixture = join(work, 'binary.dx')
  const binary = join(work, 'binary')
  writeFileSync(fixture, `(import std/tcp :as socket)
(fn repeat [(n i32/T)] unit/T
  (if (= n 0) ()
    (let size (match (i32/% n 3) (0 65536) (1 1) (_ 2))
      (do
        (match (socket/exchange-loopback ${port} (byte-array/repeat 255 size) (if (= size 2) 50 2000))
          ((Ok data) (if (and (= size 65536) (= (byte-array/length data) size)
            (= (byte-array/get data 65535) 255)) () (trap)))
          ((Err (ReplyLimit)) (if (= size 1) () (trap)))
          ((Err (Timeout)) (if (= size 2) () (trap)))
          (_ (trap)))
        (repeat (- n 1))))))
(fn main [] unit/T
  (do
    (match (socket/exchange-loopback ${port} (byte-array/repeat 0 65537))
      ((Err (RequestLimit)) ()) (_ (trap)))
    (match (socket/exchange-loopback ${port} (byte-array/repeat 0 0) 0)
      ((Err (InvalidArgument)) ()) (_ (trap)))
    (match (socket/exchange-loopback ${port} (byte-array/repeat 0 0))
      ((Ok reply) (if (= (byte-array/length reply) 0) () (trap))) (_ (trap)))
    (repeat 96)))`, {flag: 'wx'})
  await check('./dx', ['build', ...grant, fixture, '--format', 'native', '-o', binary])
  await check('bash', ['-c', 'ulimit -n 32 && exec "$1"', 'tcp', binary])
  assert.equal(connections - beforeBinary, 97)
} finally {
  for (const socket of sockets) socket.destroy()
  server.close()
  other.close()
  rmSync(work, {recursive: true, force: true})
}

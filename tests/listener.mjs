// Run a dX listener on a temporary loopback port and wait for its readiness callback.
import assert from 'node:assert/strict'
import {execFile, spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {createConnection, createServer} from 'node:net'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createInterface} from 'node:readline'
import {promisify} from 'node:util'

const work = mkdtempSync(join(tmpdir(), 'dx listener '))
const run = promisify(execFile)
const host = '127.0.0.1'
const server = 'examples/serve.dx'
const client = 'examples/request.dx'
const active = new Set()

async function check(program, args, status = 0, output = '', error = '') {
  const result = await run(program, args, {timeout: 60000}).catch(e => e)
  if (result instanceof Error && !Number.isInteger(result.code)) throw result
  assert.equal(result.code ?? 0, status, result.message)
  assert.equal(result.stdout, output)
  if (error instanceof RegExp) assert.match(result.stderr, error)
  else assert.equal(result.stderr, error)
}

function start(program, args) {
  const proc = spawn(program, args, {timeout: 60000, stdio: ['ignore', 'pipe', 'pipe']})
  active.add(proc)
  const lines = createInterface({input: proc.stdout})[Symbol.asyncIterator]()
  let errors = ''
  proc.stderr.setEncoding('utf8').on('data', chunk => { errors += chunk })
  const closed = once(proc, 'close').then(([code, signal]) => {
    active.delete(proc)
    return {code, signal}
  })
  return {
    async ready(message) {
      const {value} = await lines.next()
      assert.equal(value, message, errors || 'missing readiness message')
    },
    async finish(status = 0, message = '') {
      const result = await closed
      assert.deepEqual(result, {code: status, signal: null}, errors)
      assert.equal(errors, message)
      assert.ok((await lines.next()).done)
    },
  }
}

async function exchange(port, bytes, end = true) {
  const socket = createConnection({host, port})
  socket.setTimeout(5000, () => socket.destroy(new Error('peer did not close')))
  const chunks = []
  try {
    if (end) socket.end(bytes)
    else socket.write(bytes)
    for await (const chunk of socket) chunks.push(chunk)
    return Buffer.concat(chunks)
  } finally {
    socket.destroy()
  }
}

const reserve = createServer()
const occupied = createServer()
try {
  for (const socket of [reserve, occupied]) {
    socket.listen(0, host)
    await once(socket, 'listening')
  }
  const port = String(reserve.address().port)
  const other = String(occupied.address().port)
  const endpoint = host + ':' + port
  const grant = ['--allow-listen', endpoint]
  const connect = ['--allow-connect', endpoint]
  const ready = 'listening on ' + endpoint
  const denied = port => 'requires --allow-listen 127.0.0.1:' + port + '\n'
  const service = join(work, 'service')
  const request = join(work, 'request')
  // Exercise host validation without the library or CLI argument parser.
  const raw = join(work, 'raw.dx')
  writeFileSync(raw, `(import/fn listen "dx_tcp_v1" "listen" [i32/T i32/T i32/T] i32/T)
(fn main [] unit/T
  (if (and (= (listen ${port} 0 1000) -2)
    (= (listen ${port} 1025 1000) -2)
    (= (listen ${port} 1 0) -2)
    (= (listen ${port} 1 30001) -2)
    (= (listen ${other} 1 100) -1)) () (trap)))`, {flag: 'wx'})
  await check('./dx', ['run', '--source-map', ...grant, raw])
  await check('./dx', ['run', ...connect, server, port], 1, '', denied(port))
  await check('./dx', ['run', ...grant, client, port, 'test'], 1, '', 'requires --allow-connect ' + endpoint + '\n')
  await check('./dx', ['run', ...grant, server, other], 1, '', denied(other))
  await check('./dx', ['run', ...grant, ...grant, server, port], 2, '', /--allow-listen requires/)
  await check('./dx', ['run', '--allow-listen', '0.0.0.0:42', server, '42'], 2, '', /--allow-listen requires/)
  await check('./dx', ['build', ...grant, server, '-o', service], 2, '', /Configure grants/)
  await check('./dx', ['run', ...grant, server, port], 1, '', /^TCP error [0-9]+\n$/)
  await check('./dx', ['build', ...grant, server, '--format', 'native', '-o', service])
  await check('./dx', ['build', ...connect, client, '--format', 'native', '-o', request])
  await check(service, [other], 1, '', denied(other))
  if (process.env.DX_COMPILER) {
    for (const [source, expected] of [[server, ['accept', 'close', 'listen', 'reply']], [client, ['exchange']]]) {
      const file = join(work, source === server ? 'listen.wasm' : 'connect.wasm')
      await check('./dx', ['build', source, '-o', file])
      const imports = WebAssembly.Module.imports(new WebAssembly.Module(readFileSync(file)))
      assert.deepEqual(imports.filter(i => i.module === 'dx_tcp_v1').map(i => i.name).sort(), expected)
    }
  }
  reserve.close()
  await once(reserve, 'close')
  const script = start('./dx', ['run', ...grant, server, port, '--count', '2'])
  await script.ready(ready)
  await check(request, [port, 'dX 🙂'], 0, 'dX 🙂\n')
  const note = '{"jsonrpc":"2.0","method":"echo","params":["notification"]}'
  assert.equal((await exchange(port, note)).length, 0)
  await script.finish()
  await check('./dx', ['run', server, port], 1, '', denied(port))

  const native = start(service, [port, '--count', '2'])
  await native.ready(ready)
  await check(request, [port, 'again'], 0, 'again\n')
  const invalid = JSON.parse(await exchange(port, '{'))
  assert.equal(invalid.error.code, -32700)
  await native.finish()

  // Rebind inside the same Wasm instance so process exit cannot hide a leaked socket.
  const fixture = join(work, 'repeat.dx')
  const repeat = join(work, 'repeat')
  writeFileSync(fixture, `(import std/cli)
(import std/tcp)
(import std/result)
(fn handle [(data byte-array/T)] (result/T byte-array/T i32/T)
  (match (byte-array/length data)
    (1 (raise 7))
    (2 (variant _ Ok (byte-array/repeat 0 65537)))
    (_ (variant _ Ok data))))
(fn run [(budget i32/T)] i32/T
  (match (tcp/serve-loopback ${port} handle :timeout-ms budget :ready (lambda [] (cli/println "ready")))
    ((Ok _) 0)
    ((Err (Handler 7)) 1)
    ((Err (Transport (ReplyLimit))) 2)
    ((Err (Transport (RequestLimit))) 3)
    ((Err (Transport (Timeout))) 4)
    (_ (trap))))
(fn main [] unit/T
  (if (and (= (run 2000) 1) (= (run 2000) 2) (= (run 2000) 3)
    (= (run 300) 4) (= (run 150) 4) (= (run 2000) 0)) () (trap)))`, {flag: 'wx'})
  await check('./dx', ['build', ...grant, fixture, '--format', 'native', '-o', repeat])
  const retry = start(repeat, [])
  for (const size of [1, 2, 65537]) {
    await retry.ready('ready')
    assert.equal((await exchange(port, Buffer.alloc(size))).length, 0)
  }
  await retry.ready('ready')
  assert.equal((await exchange(port, 'unfinished', false)).length, 0)
  await retry.ready('ready')
  await retry.ready('ready')
  const full = Buffer.alloc(65536, 255)
  assert.deepEqual(await exchange(port, full), full)
  await retry.finish()
} finally {
  for (const proc of active) proc.kill()
  if (reserve.listening) reserve.close()
  occupied.close()
  rmSync(work, {recursive: true, force: true})
}

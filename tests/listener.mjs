// Run a dX listener on a temporary loopback port and wait for its readiness callback.
import assert from 'node:assert/strict'
import {execFile, spawn, spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {request as httpRequest} from 'node:http'
import {createConnection, createServer} from 'node:net'
import {tmpdir} from 'node:os'
import {basename, join} from 'node:path'
import {createInterface} from 'node:readline'
import {setTimeout as delay} from 'node:timers/promises'
import {promisify} from 'node:util'

const work = mkdtempSync(join(tmpdir(), 'dx listener '))
const run = promisify(execFile)
const host = '127.0.0.1'
const server = 'examples/serve.dx'
const httpServer = 'examples/http-server.dx'
const inspector = 'examples/http.dx'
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

function start(program, args, stdin = 'ignore') {
  const proc = spawn(program, args, {timeout: 60000, stdio: [stdin, 'pipe', 'pipe']})
  active.add(proc)
  const lines = createInterface({input: proc.stdout})[Symbol.asyncIterator]()
  let errors = ''
  proc.stderr.setEncoding('utf8').on('data', chunk => { errors += chunk })
  const closed = once(proc, 'close').then(([code, signal]) => {
    active.delete(proc)
    return {code, signal}
  })
  return {
    input: proc.stdin,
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

function echo(port, body, path = '/upload', expected = body) {
  return checkHttp(port, 'POST', path, body, 200, expected)
}

async function checkHttp(port, method, path, body, status, expected, headers = {}) {
  const req = httpRequest({host, port, method, path, agent: false,
    headers: {'Content-Length': body.length, ...headers}})
  req.setTimeout(5000, () => req.destroy(new Error('HTTP response timed out')))
  const response = once(req, 'response')
  try {
    req.flushHeaders()
    req.write(body.subarray(0, 13))
    req.end(body.subarray(13))
    const [res] = await response
    const chunks = []
    for await (const chunk of res) chunks.push(chunk)
    assert.equal(res.statusCode, status)
    assert.equal(res.headers.connection, 'close')
    assert.equal(res.headers['content-length'], status === 204 ? undefined : String(expected.length))
    assert.deepEqual(Buffer.concat(chunks), expected)
    return res.headers
  } finally {
    req.destroy()
  }
}

async function exchange(port, bytes, end = true, trickle = false) {
  const socket = createConnection({host, port})
  socket.setTimeout(5000, () => socket.destroy(new Error('peer did not close')))
  const chunks = []
  let timer
  try {
    if (end) socket.end(bytes)
    else socket.write(bytes)
    if (trickle) timer = setInterval(() => socket.write('x'), 50)
    for await (const chunk of socket) chunks.push(chunk)
    return Buffer.concat(chunks)
  } finally {
    clearInterval(timer)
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
  const replayCommand = join(work, 'replay.wasm')
  await check('./dx', ['build', inspector, '-o', replayCommand])
  const replayImports = WebAssembly.Module.imports(new WebAssembly.Module(readFileSync(replayCommand)))
  assert.ok(replayImports.every(i => i.module !== 'dx_tcp_v1'))
  if (process.env.DX_COMPILER) {
    // Opting into recovery must not grant any host calls made by the callback.
    const effects = join(work, 'effects.dx')
    const bounded = `(import std/tcp)
(import std/result)
(import/fn log "host" "log" [] unit/T)
(export/fn echo [(data byte-array/T)] (result/T byte-array/T i32/T) (variant _ Ok data))
(export/fn listen [] (result/T unit/T (tcp/ServeError i32/T))
  :effects [tcp/listen tcp/accept tcp/read-chunk tcp/reply tcp/close]
  (tcp/serve-loopback 9000 echo :count 2 :on-peer-error (lambda [_ _] (log))))`
    writeFileSync(effects, bounded, {flag: 'wx'})
    await check('./dx', ['check', effects], 1, '', /cannot verify :effects .*listen -> log -> host\.log/)
    writeFileSync(effects, bounded.replace('tcp/close]', 'tcp/close log]'))
    await check('./dx', ['check', effects])
    for (const [source, expected] of [[server, ['accept', 'close', 'listen', 'read', 'reply']], [client, ['exchange']]]) {
      const file = join(work, basename(source, '.dx') + '.wasm')
      await check('./dx', ['build', source, '-o', file])
      const imports = WebAssembly.Module.imports(new WebAssembly.Module(readFileSync(file)))
      assert.deepEqual(imports.filter(i => i.module === 'dx_tcp_v1').map(i => i.name).sort(), expected)
    }
  }
  reserve.close()
  await once(reserve, 'close')
  const script = start('./dx', ['run', ...grant, server, port, '--count', '3'])
  await script.ready(ready)
  await check(request, [port, 'dX 🙂'], 0, 'dX 🙂\n')
  const note = '{"jsonrpc":"2.0","method":"echo","params":["notification"]}'
  assert.equal((await exchange(port, note)).length, 0)
  const select = params => ({jsonrpc: '2.0', id: 7, method: 'dx/select', params})
  const query = JSON.stringify(select(['(inside (form export/fn f) (atom x))', '; 🙂\n(export/fn f x "x" x) (export/fn g x)']))
  const spans = {jsonrpc: '2.0', id: 7, result: [[18, 19], [24, 25]]}
  assert.deepEqual(JSON.parse(await exchange(port, query)), spans)
  await script.finish()
  await check('./dx', ['run', server, port], 1, '', denied(port))

  const patch = JSON.stringify({jsonrpc: '2.0', id: 9, method: 'dx/patch',
    params: ['(patch (replace (atom y) x) (replace (atom x) y))', '(f x y)']})
  const patched = {jsonrpc: '2.0', id: 9, result: {replacements: ['x', 'y'], edits: [[3, 4, 1], [5, 6, 0]]}}
  const native = start(service, [port, '--count', '4'])
  await native.ready(ready)
  await check(request, [port, 'again'], 0, 'again\n')
  const invalid = JSON.parse(await exchange(port, '{'))
  assert.equal(invalid.error.code, -32700)
  const badQueries = [[], ['(atom x)', 1], ['(bad)', 'x'], ['(atom x)', '('], [' '.repeat(1025), 'x']]
  const batch = badQueries.map((params, id) => ({...select(params), id}))
  batch.push(select(['(atom absent)', 'x']))
  const repliesById = JSON.parse(await exchange(port, JSON.stringify(batch)))
  for (const {id} of batch.slice(0, -1)) assert.equal(repliesById.find(r => r.id === id).error.code, -32602)
  assert.deepEqual(repliesById.find(r => r.id === 7).result, [])
  assert.deepEqual(JSON.parse(await exchange(port, patch)), patched)
  await native.finish()

  // A partial document spends one connection without contaminating the next request.
  const resumed = start(service, [port, '--count', '2', '--timeout', '750'])
  await resumed.ready(ready)
  assert.equal((await exchange(port, '{"jsonrpc":', false)).length, 0)
  assert.deepEqual(JSON.parse(await exchange(port, query)), spans)
  await resumed.finish(0, 'peer timed out\n')

  if (process.platform === 'linux') {
    // Linux rarely reports a client that left the queue, so abort the first connection at the system call.
    const source = join(work, 'aborted.c')
    const library = join(work, 'aborted.so')
    writeFileSync(source, `#define _GNU_SOURCE
#include <dlfcn.h>
#include <errno.h>
#include <sys/socket.h>
#include <unistd.h>
int accept4(int fd, struct sockaddr *address, socklen_t *size, int flags) {
  static int calls;
  int (*next)(int, struct sockaddr *, socklen_t *, int) = dlsym(RTLD_NEXT, "accept4");
  int peer = next(fd, address, size, flags);
  if (peer < 0 || calls++) return peer;
  close(peer);
  errno = ECONNABORTED;
  return -1;
}
`, {flag: 'wx'})
    await check(process.env.CC || 'cc', ['-shared', '-fPIC', source, '-o', library, '-ldl'])
    // The loader splits LD_PRELOAD at spaces, so name the library relative to the working directory.
    const aborted = start('env', ['-C', work, 'LD_PRELOAD=./aborted.so', service, port, '--count', '1', '--timeout', '5000'])
    await aborted.ready(ready)
    const reply = await exchange(port, query).catch(error => {
      assert.equal(error.code, 'ECONNRESET')
      return ''
    })
    assert.equal(reply.length, 0, 'the first connection was not aborted')
    assert.deepEqual(JSON.parse(await exchange(port, query)), spans)
    await aborted.finish()
  }

  // Replay identical bytes without a socket grant before starting the listener's accept timer.
  function rpcPost(message) {
    const bytes = Buffer.from(message)
    const head = `POST /rpc HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nContent-Length: ${bytes.length}\r\n\r\n`
    return Buffer.concat([Buffer.from(head), bytes])
  }
  const invalidUtf8 = rpcPost([255])
  const selection = rpcPost(query)
  const simultaneous = rpcPost(patch)
  const edit = rpcPost(JSON.stringify({jsonrpc: '2.0', method: 'dx/replace', id: 8,
    params: ['(atom x)', '(add x x)', ' value ; skip']}))
  const expectedRpc = new Map([
    [selection, spans],
    [edit, {jsonrpc: '2.0', id: 8, result: {spans: [[5, 6], [7, 8]], replacement: 'value'}}],
    [simultaneous, patched],
  ])
  const missingType = 'POST /rpc HTTP/1.1\r\nHost: localhost\r\nContent-Length: 2\r\n\r\n{}'
  const samples = [
    'GET /query?tag=x%20y&tag=z HTTP/1.1\r\nHost: localhost\r\n\r\n',
    'HEAD /query?x=1 HTTP/1.1\r\nHost: localhost\r\n\r\n',
    'GET /query?name=%FF HTTP/1.1\r\nHost: localhost\r\n\r\n',
    Buffer.concat([Buffer.from('POST / HTTP/1.1\r\nHost: localhost\r\nContent-Length: 3\r\n\r\n'), Buffer.from([0, 255, 1])]),
    rpcPost('{"jsonrpc":"2.0","method":"echo","params":["🙂"],"id":9007199254740993}'),
    rpcPost(note),
    selection,
    edit,
    simultaneous,
    rpcPost('{'),
    invalidUtf8,
    missingType,
  ]
  const replies = samples.map(input => {
    const replay = spawnSync('wasmtime', ['run', '-W', 'gc=y,function-references=y,tail-call=y', replayCommand, '--mode', 'replay'], {input, timeout: 30000})
    assert.equal(replay.status, 0, replay.stderr.toString())
    assert.equal(replay.stderr.length, 0)
    if (expectedRpc.has(input)) {
      const [headers, body] = replay.stdout.toString().split('\r\n\r\n')
      assert.match(headers, /^HTTP\/1\.1 200 OK/)
      assert.deepEqual(JSON.parse(body), expectedRpc.get(input))
    }
    if (input === invalidUtf8) {
      assert.equal(replay.stdout.toString(), 'HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\nConnection: close\r\n\r\n')
    }
    if (input === missingType) {
      assert.equal(replay.stdout.toString(), 'HTTP/1.1 415 Unsupported Media Type\r\nContent-Length: 0\r\nConnection: close\r\n\r\n')
    }
    return replay.stdout
  })
  const web = start('./dx', ['run', ...grant, httpServer, port, '--count', String(11 + samples.length)])
  await web.ready(ready)
  await check(request, [port, 'HTTP 🙂', '--http'], 0, 'HTTP 🙂\n')
  for (const [i, input] of samples.entries()) assert.deepEqual(await exchange(port, input), replies[i])
  // The host must read and write several pages even when TCP coalesces the writes.
  const body = Buffer.alloc(1048576)
  for (let i = 0; i < body.length; ++i) body[i] = i % 251
  await echo(port, body)
  const fields = 'k=a%26b&k=c+d&empty&unicode=%e2%9c%93&x=%2b'
  await echo(port, Buffer.alloc(0), '/query?' + fields, Buffer.from(new URLSearchParams(fields).toString()))
  await echo(port, Buffer.from('untouched'), '/query%3Fx=1')
  const post = 'POST / HTTP/1.1\r\nHost: localhost\r\nContent-Length: '
  for (const [input, end, status] of [
    [post + '4\r\n\r\nabc', true, 400],
    [post + '1048577\r\n\r\n', false, 413],
    [post + '42\r\nExpect: 100-continue\r\n\r\n', false, 417],
    ['GET /query?name=%FF HTTP/1.1\r\nHost: localhost\r\n\r\n', false, 400],
    [post + '1\r\nContent-Length: 2\r\n\r\n', false, 400],
    ['GET / HTTP/1.1\r\nX: ' + 'x'.repeat(16384), false, 431],
  ]) {
    const response = await exchange(port, input, end)
    assert.ok(response.toString().startsWith('HTTP/1.1 ' + status + ' '))
    assert.ok(response.toString().endsWith('Connection: close\r\n\r\n'))
  }
  await echo(port, Buffer.alloc(0))
  await web.finish()

  const slow = start('./dx', ['run', ...grant, httpServer, port, '--timeout', '320'])
  await slow.ready(ready)
  // A fresh timeout per read would let the peer complete a 20-byte body after a second.
  assert.equal((await exchange(port, post + '20\r\n\r\n', false, true)).length, 0)
  await slow.finish(1, 'listener timed out\n')

  // The first peer leaves a body unfinished. The second must get a new reader and deadline.
  const resume = start('./dx', ['run', ...grant, httpServer, port, '--count', '2', '--timeout', '500'])
  await resume.ready(ready)
  assert.equal((await exchange(port, post + '10\r\n\r\npartial', false)).length, 0)
  await echo(port, Buffer.from('fresh'))
  await resume.finish(0, 'peer timed out\n')

  // Each request uses a fresh connection to the same two bounded subscriptions.
  const changes = [
    ['POST', '/changes', 202, {input: 'src/🙂.dx'}],
    ['POST', '/changes', 503, {input: 'try.dx', blocked: '/lint, /test'}],
    ['GET', '/lint', 200, {expected: 'src/🙂.dx', id: '/lint/1'}],
    ['GET', '/test', 200, {expected: 'src/🙂.dx', id: '/test/1'}],
    ['DELETE', '/test', 204, {id: '/test/1'}],
    ['DELETE', '/test', 404, {id: '/test/1'}],
    ['POST', '/changes', 503, {input: 'next.dx', blocked: '/lint'}],
    ['GET', '/lint', 200, {expected: 'src/🙂.dx', id: '/lint/1'}],
    ['POST', '/lint', 204, {id: '/lint/1'}],
    ['POST', '/changes', 202, {input: 'next.dx'}],
    ['PUT', '/test', 204],
    ['DELETE', '/test', 409, {id: '/test/1'}],
    ['GET', '/test', 204],
    ['POST', '/lint', 409, {id: '/lint/1'}],
    ['GET', '/lint', 200, {expected: 'next.dx', id: '/lint/2'}],
    ['POST', '/lint', 204, {id: '/lint/2'}],
    ['GET', '/lint', 204],
    ['POST', '/changes', 202, {input: 'src/🙂.dx'}],
    ['DELETE', '/test', 409, {id: '/test/1'}],
    ['GET', '/test', 200, {expected: 'src/🙂.dx', id: '/test/3'}],
    ['GET', '/lint', 200, {expected: 'src/🙂.dx', id: '/lint/3'}],
    ['POST', '/lint', 204, {id: '/lint/3'}],
    ['POST', '/changes', 503, {input: 'blocked.dx', blocked: '/test'}],
    ['DELETE', '/test', 204, {id: '/test/3'}],
    ['POST', '/changes', 202, {input: 'blocked.dx'}],
    ['GET', '/lint', 200, {expected: 'blocked.dx', id: '/lint/4'}],
    ['DELETE', '/lint', 204],
    ['POST', '/changes', 503, {input: 'no-readers.dx'}],
  ]
  const feed = start('./dx', ['run', ...grant, 'examples/change-feed.dx', port, '--count', String(changes.length + 1)])
  await feed.ready(ready)
  const partial = 'POST /changes HTTP/1.1\r\nHost: localhost\r\nContent-Length: 4\r\n\r\nabc'
  assert.match((await exchange(port, partial)).toString(), /^HTTP\/1\.1 400 /)
  for (const [method, path, status, {input = '', expected = '', id, blocked} = {}] of changes) {
    const headers = id && method !== 'GET' ? {'Change-Id': id} : {}
    const reply = await checkHttp(port, method, path, Buffer.from(input), status, Buffer.from(expected), headers)
    assert.equal(reply['cache-control'], 'no-store')
    assert.equal(reply['change-blocked-by'], blocked)
    assert.equal(reply['change-id'], method === 'GET' ? id : undefined)
  }
  await feed.finish()

  // Rebind inside the same Wasm instance so process exit cannot hide a leaked socket.
  const fixture = join(work, 'repeat.dx')
  const repeat = join(work, 'repeat')
  writeFileSync(fixture, `(import std/cli)
(import std/tcp)
(import std/result)
(import std/option)
(export/fn step [(size i32/T) (chunk byte-array/T)] (result/T (option/T byte-array/T) i32/T)
  (if (or (= size 0) (> (byte-array/length chunk) 0)) (variant _ Ok (variant _ None))
    (variant _ Ok (variant _ Some (byte-array/repeat 42 size)))))
(export/fn stream [(size i32/T)] i32/T
  (match (tcp/serve-chunks-loopback ${port} (lambda [] size) step
    :timeout-ms 5000 :ready (lambda [] (cli/println "stream")))
    ((Ok _) 0)
    ((Err (Transport (InvalidArgument))) 1)
    ((Err (Transport (ReplyLimit))) 2)
    ((Err (Transport (RequestLimit))) 3)
    (_ (trap))))
(export/fn handle [(data byte-array/T)] (result/T byte-array/T i32/T)
  (match (byte-array/length data)
    (1 (raise 7))
    (2 (variant _ Ok (byte-array/repeat 0 65537)))
    (_ (variant _ Ok data))))
(export/fn delayed [(data byte-array/T)] (result/T byte-array/T i32/T)
  (do
    (if (= (byte-array/length data) 1)
      (do
        (cli/println "handler")
        (try/result (cli/read-bytes))
        ()) ())
    (variant _ Ok data)))
(export/fn recover [(budget i32/T)] i32/T
  (match (tcp/serve-loopback ${port} delayed :count 3 :timeout-ms budget
    :ready (lambda [] (cli/println "recover"))
    :on-peer-error (lambda [error remaining]
      (match error ((Timeout) (cli/println remaining)) (_ (trap)))))
    ((Ok _) 0)
    ((Err (Transport (Timeout))) 4)
    (_ (trap))))
(export/fn handler-error [] bool/T
  (match (tcp/serve-loopback ${port}
    (lambda [_] (raise (variant tcp/Error Timeout))) :count 2 :timeout-ms 2000
    :ready (lambda [] (cli/println "handler-error"))
    :on-peer-error (lambda [_ _] (trap)))
    ((Err (Handler (Timeout))) true) (_ false)))
(export/fn reset-step [(_ unit/T) (chunk byte-array/T)] (result/T (option/T byte-array/T) i32/T)
  (if (= (byte-array/length chunk) 0)
    (variant _ Ok (variant _ Some (byte-array/literal 42)))
    (do (cli/println "chunk") (variant _ Ok (variant _ None)))))
(export/fn reset-peer [] bool/T
  (match (tcp/serve-chunks-loopback ${port} (lambda [] ()) reset-step :count 2 :timeout-ms 2000
    :ready (lambda [] (cli/println "reset"))
    :on-peer-error (lambda [error remaining]
      (match error ((Disconnected) (cli/println remaining)) (_ (trap)))))
    ((Ok _) true) (_ false)))
(export/fn run [(budget i32/T) (count i32/T :default 1)] i32/T
  (match (tcp/serve-loopback ${port} handle :count count :timeout-ms budget :ready (lambda [] (cli/println "ready")))
    ((Ok _) 0)
    ((Err (Handler 7)) 1)
    ((Err (Transport (ReplyLimit))) 2)
    ((Err (Transport (RequestLimit))) 3)
    ((Err (Transport (Timeout))) 4)
    (_ (trap))))
(fn main [] unit/T
  (if (and (= (run 2000) 1) (= (run 2000) 2) (= (run 2000) 3)
    (= (run 300 2) 4) (= (run 150) 4)
    (= (recover 150) 4) (= (recover 500) 0) (handler-error) (reset-peer) (= (run 2000) 0)
    (= (stream 0) 1) (= (stream 1064961) 2) (= (stream 1) 3) (= (stream 1064960) 0)) () (trap)))`, {flag: 'wx'})
  await check('./dx', ['build', ...grant, fixture, '--format', 'native', '-o', repeat])
  const retry = start(repeat, [], 'pipe')
  for (const size of [1, 2, 65537]) {
    await retry.ready('ready')
    assert.equal((await exchange(port, Buffer.alloc(size))).length, 0)
  }
  await retry.ready('ready')
  assert.equal((await exchange(port, 'unfinished', false)).length, 0)
  await retry.ready('ready')
  // No peer arrives during the first recovery run. An accept timeout still ends the run.
  await retry.ready('recover')
  await retry.ready('recover')
  assert.equal((await exchange(port, 'partial', false)).length, 0)
  await retry.ready('2')
  // Block inside the handler until the original exchange deadline has expired.
  const expired = exchange(port, 'x')
  await retry.ready('handler')
  await delay(600)
  retry.input.end('release')
  assert.equal((await expired).length, 0)
  await retry.ready('1')
  assert.deepEqual(await exchange(port, 'fresh'), Buffer.from('fresh'))
  // A handler can return its own Timeout value without causing a transport retry.
  await retry.ready('handler-error')
  assert.equal((await exchange(port, 'x')).length, 0)
  await retry.ready('reset')
  const abandoned = createConnection({host, port})
  try {
    await once(abandoned, 'connect')
    abandoned.write('x')
    // Wait for the peer to be accepted and a read to complete before forcing a reset.
    await retry.ready('chunk')
    abandoned.resetAndDestroy()
    await retry.ready('1')
  } finally {
    abandoned.destroy()
  }
  assert.deepEqual(await exchange(port, ''), Buffer.of(42))
  await retry.ready('ready')
  const full = Buffer.alloc(65536, 255)
  assert.deepEqual(await exchange(port, full), full)
  const limit = 1048576 + 16384
  for (const size of [0, 0, limit + 1]) {
    await retry.ready('stream')
    assert.equal((await exchange(port, Buffer.alloc(size))).length, 0)
  }
  await retry.ready('stream')
  assert.deepEqual(await exchange(port, Buffer.alloc(limit)), Buffer.alloc(limit, 42))
  await retry.finish()
} finally {
  for (const proc of active) proc.kill()
  if (reserve.listening) reserve.close()
  occupied.close()
  rmSync(work, {recursive: true, force: true})
}

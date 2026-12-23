import assert from 'node:assert/strict'
import {foreignText} from './utf8.mjs'

export function checkProcess(compile, work) {
  const pack = foreignText(work)
  const mod = new WebAssembly.Module(compile(`
(import std/process)
(import std/result)
(fn feed [(n i32/T) (limit i32/T)] i32/T
  (let data (byte-array/repeat 0 n)
    (do
      (if (> n 0) (byte-array/set data (- n 1) 255) ())
      (match (process/capture-input "/bin/x" (array/literal text/T "" "λ") data limit)
        ((Ok out) (byte-array/get (get out stdout) 0))
        ((Err (InvalidArgument)) -2)
        ((Err (OutputLimit)) -4)
        (_ -1)))))
(fn/private status [(r (result/T process/Status process/Error))] i32/T
  (match r
    ((Ok (Exited code)) code)
    ((Ok (Signaled signal)) (+ 1000 signal))
    ((Err (Denied)) -1)
    ((Err (InvalidArgument)) -2)
    ((Err (TooLarge)) -3)
    ((Err (OutputLimit)) -4)
    ((Err (Host n)) (- 0 (+ 1000 n)))))
(fn run [(path text/T) (arg text/T)] i32/T
  (status (process/run path (array/literal text/T arg "" "λ"))))
(fn shell [(script text/T) (arg text/T)] i32/T
  (status (process/shell script (array/literal text/T arg))))
(fn capture [(limit i32/T)] (result/T process/Output process/Error)
  (process/capture "/bin/x" (array/literal text/T "abc") limit))
(fn capture-shell [(limit i32/T)] (result/T process/Output process/Error)
  (process/capture-shell "pwd" (array/literal text/T) limit))
(fn state [(r (result/T process/Output process/Error))] i32/T
  (match r
    ((Ok output) (status (variant (result/T process/Status process/Error) Ok (get output status))))
    ((Err e) (status (variant (result/T process/Status process/Error) Err e)))))
(fn byte-at [(r (result/T process/Output process/Error)) (i i32/T)] i32/T
  (match r ((Ok output) (byte-array/get (get output stdout) i)) (_ (trap))))
(fn many [(n i32/T)] i32/T
  (status (process/run "/bin/x" (array/repeat "" n))))`))
  // Standalone modules retain every declared import from std/process.
  assert.deepEqual(WebAssembly.Module.imports(mod), ['run', 'capture'].map(name =>
    ({module: 'dx_process_v1', name, kind: 'function'})))
  const requests = []
  let calls = 0, response = 0, args, reported = 3
  const api = new WebAssembly.Instance(mod, {dx_process_v1: {run(size, limit) {
    calls++
    const bytes = Buffer.from(api.dx_process_memory.buffer, 0, size)
    assert.equal(bytes.at(-1), 0)
    args = bytes.toString('utf8', 0, size - 1).split('\0')
    if (limit >= 0) {
      assert.ok(api.dx_process_memory.buffer.byteLength >= 4 + limit)
      const data = Buffer.from(api.dx_process_memory.buffer)
      data.writeUInt32LE(reported)
      data.set([0, 255, 10], 4)
    } else assert.equal(limit, -1)
    return response
  }, capture(size, limit, length) {
    const buffer = Buffer.from(api.dx_process_memory.buffer)
    assert.deepEqual(buffer.subarray(0, size), Buffer.from('/bin/x\0\0λ\0'))
    assert.ok(buffer.length >= Math.max(size + length, 4 + limit))
    const input = Buffer.alloc(length)
    if (length) input[length - 1] = 255
    assert.deepEqual(buffer.subarray(size, size + length), input)
    requests.push(length)
    buffer.writeUInt32LE(1)
    buffer[4] = 193
    return 0
  }}}).exports
  assert.equal(api.feed(2, -1), -2)
  assert.equal(api.feed(2, 2147483644), -2)
  assert.equal(api.feed(0, 1), 193)
  assert.equal(api.feed(262144, 1), 193)
  assert.equal(api.feed(3, 0), -4)
  assert.deepEqual(requests, [0, 262144, 3])
  const path = pack('/bin/x')
  assert.equal(api.run(pack('relative'), pack('x')), -2)
  assert.equal(api.run(path, pack('a\0b')), -2)
  assert.equal(api.run(pack('/bin/x\0y'), pack('')), -2)
  assert.equal(api.run(path, pack('\ud800')), -2)
  assert.equal(api.many(4096), -3)
  assert.equal(calls, 0)
  const arg = '🙂'.repeat(20000)
  assert.equal(api.run(path, pack(arg)), 0)
  assert.deepEqual(args, ['/bin/x', arg, '', 'λ'])
  assert.equal(api.shell(pack('echo "$1"'), pack('x; echo y')), 0)
  assert.deepEqual(args, ['/bin/sh', '-c', 'echo "$1"', 'dx', 'x; echo y'])
  assert.equal(api.many(4095), 0)
  assert.equal(args.length, 4096)
  for (const [code, expected] of [[-1, -1], [-258, -1002], [255, 255], [271, 1015]]) {
    response = code
    assert.equal(api.run(path, pack('x')), expected)
  }
  const before = calls
  assert.equal(api.state(api.capture(-1)), -2)
  assert.equal(api.state(api.capture(2147483647)), -2)
  assert.equal(calls, before)
  response = 37
  const first = api.capture(200000)
  assert.equal(api.state(first), 37)
  assert.deepEqual(args, ['/bin/x', 'abc'])
  assert.equal(api.state(api['capture-shell'](3)), 37)
  assert.deepEqual(args, ['/bin/sh', '-c', 'pwd', 'dx'])
  reported = 4
  assert.equal(api.state(api.capture(3)), -4)
  response = -4
  assert.equal(api.state(api.capture(100)), -4)
  response = -1
  assert.equal(api.state(api.capture(100)), -1)
  assert.deepEqual([0, 1, 2].map(i => api['byte-at'](first, i)), [0, 255, 10])
}

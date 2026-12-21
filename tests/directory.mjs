import assert from 'node:assert/strict'

function expose(module, wasi) {
  for (const {module: owner, name} of WebAssembly.Module.imports(module)) {
    assert.equal(owner, 'wasi_snapshot_preview1')
    if (!(name in wasi)) wasi[name] = () => assert.fail(name)
  }
  return new WebAssembly.Instance(module, {wasi_snapshot_preview1: wasi}).exports
}

function record(next, name, type = 4) {
  const bytes = Buffer.from(name)
  const header = Buffer.alloc(24)
  header.writeBigUInt64LE(next)
  header.writeUInt32LE(bytes.length, 16)
  header[20] = type
  return Buffer.concat([header, bytes])
}

// A metadata lookup must leave the entire path intact while the host writes the status.
function checkPathKind(compile) {
  const module = new WebAssembly.Module(compile(`
(import std/cli)
(import std/directory)
(fn run [(mode i32/T)] i32/T
  (let path (match mode
    (2 (ref/cast text/T (u16-array/repeat 97 70000)))
    (3 (ref/cast text/T (u16-array/literal 55296)))
    (_ "sub/🙂"))
    (match (if (= mode 1) (cli/path-kind-at 7 path :follow true) (cli/path-kind-at 9 path))
      ((Ok (Directory)) 1)
      ((Ok (File)) 2)
      ((Ok (Symlink)) 3)
      ((Ok (Other code)) (+ 4 code))
      ((Err code) (- 0 code)))))`))
  let calls = 0, mode = 0, type = 0, error = 0
  const wasi = {
    path_filestat_get(dir, lookup, ptr, length, out) {
      calls++
      assert.deepEqual([dir, lookup], mode === 1 ? [7, 1] : [9, 0])
      assert.equal(out % 8, 0)
      const data = Buffer.from(api.memory.buffer)
      data.fill(255, out, out + 64)
      data[out + 16] = type
      assert.equal(data.toString('utf8', ptr, ptr + length), mode === 2 ? 'a'.repeat(70000) : 'sub/🙂')
      return error
    },
  }
  const api = expose(module, wasi)
  for (; type < 256; type++) {
    assert.equal(api.run(mode), ({3: 1, 4: 2, 7: 3})[type] ?? 4 + type)
  }
  type = 4
  for (mode = 1; mode <= 2; mode++) assert.equal(api.run(mode), 2)
  error = 44
  assert.equal(api.run(0), -44)
  assert.equal(api.run(3), -25)
  assert.equal(calls, 259)
}

/** Checks path metadata and paged directory reads with a controlled WASI host. */
export function checkDirectory(compile) {
  checkPathKind(compile)
  const module = new WebAssembly.Module(compile(`
(import std/cli)
(import std/directory)
(fn run [(root i32/T)] i32/T
  (match (if (= root 3) (cli/read-directory "sub") (cli/read-directory-at root "sub"))
    ((Ok entries) (array/length entries))
    ((Err (Io code)) (- 0 code))
    ((Err (InvalidUtf8 _)) -100)
    ((Err (Malformed _)) -101)
    ((Err (TooLarge)) -102)))`))
  const pageSize = 65536 - 16
  let api, closed, pending, openError, closeError, granted
  const wasi = {
    path_open(dir, lookup, ptr, len, flags, rights, inherited, fdflags, out) {
      assert.deepEqual([dir, lookup, flags, rights, inherited, fdflags], [granted, 0, 2, 16384n, 0n, 0])
      assert.equal(Buffer.from(api.memory.buffer, ptr, len).toString(), 'sub')
      if (openError) return openError
      new DataView(api.memory.buffer).setUint32(out, 5, true)
      return 0
    },
    fd_readdir(fd, ptr, capacity, cookie, out) {
      const [expected, data, size = pageSize] = pending.shift()
      assert.deepEqual([fd, cookie, capacity], [5, expected, size])
      if (typeof data === 'number') return data
      if (data) new Uint8Array(api.memory.buffer, ptr, capacity).set(data)
      new DataView(api.memory.buffer).setUint32(out, data?.length ?? capacity + 1, true)
      return 0
    },
    fd_close(fd) { assert.equal(fd, 5); closed++; return closeError },
  }
  api = expose(module, wasi)
  function check(result, reads, open = 0, close = 0, root = 3) {
    granted = root
    pending = reads
    openError = open
    closeError = close
    closed = 0
    assert.equal(api.run(root), result)
    assert.equal(pending.length, 0)
    assert.equal(closed, open ? 0 : 1)
  }
  const eof = Buffer.alloc(0)
  check(-8, [], 8)
  check(-8, [], 8, 0, 77)
  check(1, [[0n, record(1n, 'a')]], 0, 0, 4)
  check(-10, [[0n, 10]], 0, 9, 4)
  check(-9, [[0n, eof]], 0, 9)
  check(-10, [[0n, 10]], 0, 9)
  check(-100, [[0n, record(1n, [255])]], 0, 9)
  check(-101, [[0n, null]])
  check(0, [[0n, Buffer.concat([record(1n, '.', 3), record(2n, '..', 3)])]])
  const cookie = (1n << 63n) + 17n
  const last = record(2n, '🙂')
  // Cut the last entry at every boundary, including inside its UTF-8 name.
  for (let cut = 0; cut < last.length; cut++) {
    const first = record(cookie, 'a'.repeat(pageSize - 24 - cut))
    const page = Buffer.concat([first, last.subarray(0, cut)])
    check(2, [[0n, page], [BigInt.asIntN(64, cookie), last]])
  }
  const full = record(4n, 'x'.repeat(pageSize - 24))
  check(-100, [[0n, full], [4n, record(5n, [0xf0, 0x9f])]], 0, 9)
  check(-101, [[0n, full], [4n, last.subarray(0, 23)]])
  assert.equal(api.memory.buffer.byteLength, 65536)
  // A partial record can fill the next page too, so retry it from the same cookie after growing.
  const long = record(7n, 'a'.repeat(70000))
  check(1, [[0n, long.subarray(0, pageSize)], [0n, long, long.length], [7n, eof, long.length]])
  const start = Buffer.concat([record(3n, 'first'), long]).subarray(0, pageSize)
  check(2, [[0n, start], [3n, long.subarray(0, pageSize)], [3n, long, long.length], [7n, eof, long.length]])
}

import assert from 'node:assert/strict'

function record(next, name, type = 4) {
  const bytes = Buffer.from(name)
  const header = Buffer.alloc(24)
  header.writeBigUInt64LE(next)
  header.writeUInt32LE(bytes.length, 16)
  header[20] = type
  return Buffer.concat([header, bytes])
}

export function checkDirectory(compile) {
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
      const [expected, data, size = 4096] = pending.shift()
      assert.deepEqual([fd, cookie, capacity], [5, expected, size])
      if (typeof data === 'number') return data
      if (data) new Uint8Array(api.memory.buffer, ptr, capacity).set(data)
      new DataView(api.memory.buffer).setUint32(out, data?.length ?? capacity + 1, true)
      return 0
    },
    fd_close(fd) { assert.equal(fd, 5); closed++; return closeError },
  }
  for (const {name} of WebAssembly.Module.imports(module)) {
    if (!(name in wasi)) wasi[name] = () => assert.fail(name)
  }
  api = new WebAssembly.Instance(module, {wasi_snapshot_preview1: wasi}).exports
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
    const first = record(cookie, 'a'.repeat(4096 - 24 - cut))
    const page = Buffer.concat([first, last.subarray(0, cut)])
    check(2, [[0n, page], [BigInt.asIntN(64, cookie), last]])
  }
  const long = record(7n, 'a'.repeat(70000))
  check(1, [[0n, long.subarray(0, 4096)], [0n, long, long.length], [7n, eof, long.length]])
}

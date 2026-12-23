import assert from 'node:assert/strict'

export function checkScopedFile(compile) {
  // Each write can use one scratch page after the WASI header.
  const page = 65520
  const total = page + 7
  const source = `
(import std/cli)
(import std/result)
(import/fn callback "test" "callback" [] i32/T)
(fn/private use [(f cli/File)] (result/T i32/T i32/T)
  (let n (callback)
    (if (< n 0) (variant result/T Err (- 0 n)) (variant result/T Ok n))))
(fn run [] i32/T
  (match (cli/with-open-read "file" use) ((Ok n) n) ((Err e) (- 0 e))))
(fn alias [] cli/File
  (match (cli/with-open-read "file" (lambda [(f cli/File)] (result/T cli/File i32/T) (variant result/T Ok f)))
    ((Ok f) f) ((Err _) (trap))))
(fn read-status [(f cli/File)] i32/T
  (match (cli/read-file f) ((Ok _) 0) ((Err e) e)))
(fn/private length [(data (result/T byte-array/T cli/ByteReadError))] i32/T
  (match data
    ((Ok bytes) (byte-array/length bytes))
    ((Err (Io e)) (- 0 e))
    ((Err (InputLimit)) -1000)))
(fn whole [(limit i32/T)] i32/T
  (length (cli/read-file-bytes "file" limit)))
(fn exact [] i32/T
  (length (cli/read-file-bytes-at 9 "asset" 4097 :follow false)))
(fn/private step [(n i64/T) (b byte-array/T)] (result/T i64/T i32/T)
  (let status (callback)
    (if (< status 0) (variant result/T Err (- 0 status))
      (variant result/T Ok (i64/+ (i64/* n (i64/from-i32 10)) (i64/from-i32 (byte-array/length b)))))))
(fn fold [] i64/T
  (match (cli/fold-file "file" (i64/from-i32 1) step)
    ((Ok n) n) ((Err e) (i64/from-i32 (- 0 e)))))
(fn/private fill [(bytes byte-array/T) (i i32/T)] byte-array/T
  (if (= i (byte-array/length bytes)) bytes
    (do (byte-array/set bytes i i) (fill bytes (+ i 1)))))
; Compares a byte pattern with the asset after an optional one-byte change.
(fn compare [(size i32/T) (change i32/T) (save i32/T)] i32/T
  (let bytes (fill (byte-array/repeat 0 size) 0)
    (do
      (if (< change 0) () (byte-array/set bytes change (+ change 1)))
      (match (if (= save 0)
        (cli/file-equals-at 9 "asset" bytes :follow false)
        (let saved (cli/file-content bytes)
          (do
            ; A later mutation of the caller's array must not change the comparison.
            (if (= size 0) () (byte-array/set bytes 0 255))
            (cli/file-matches-at 9 "asset" saved :follow false))))
        ((Ok same) (if same 1 0))
        ((Err code) (- 0 code))))))
; Decodes the asset from one open descriptor and retains its original bytes.
(fn capture [] cli/FileSnapshot
  (match (cli/read-file-snapshot-at 9 "asset" :follow false)
    ((Ok data) data)
    (_ (trap))))
; Makes the decoded value observable separately from comparisons.
(fn units [(data cli/FileSnapshot)] i32/T
  (text/code-unit-length (get data text)))
; Reads one decoded code unit from the same snapshot.
(fn unit [(data cli/FileSnapshot) (i i32/T)] i32/T
  (text/code-unit-at (get data text) i))
; Compares with another read after the original descriptor was closed.
(fn matches [(data cli/FileSnapshot)] i32/T
  (match (cli/file-matches-at 9 "asset" (get data saved) :follow false)
    ((Ok same) (if same 1 0))
    ((Err code) (- 0 code))))
; Distinguishes an I/O failure from an absolute UTF-8 byte offset.
(fn failure [] i64/T
  (match (cli/read-file-snapshot-at 9 "asset" :follow false)
    ((Err (Io code)) (i64/from-i32 (- 0 code)))
    ((Err (InvalidUtf8 at)) at)
    (_ (trap))))
(fn/private payload [] byte-array/T (fill (byte-array/repeat 0 ${total}) 0))
(fn write [] i32/T
  (match (cli/write-file "file" (payload)) ((Ok _) 0) ((Err e) e)))
(fn replace [(dir i32/T)] i32/T
  (match (if (= dir 3) (cli/replace-file "sub/δ" (payload)) (cli/replace-file-at dir "sub/δ" (payload)))
    ((Ok _) 0)
    ((Err (Create e)) (+ 100 e))
    ((Err (Save e)) (+ 200 e))
    ((Err (Rename e)) (+ 300 e))
    ((Err (Cleanup (Rename e) code)) (+ (* e 100) code))
    (_ (trap))))
(fn stdout [] cli/Writer (cli/stdout))
(fn send [(w cli/Writer)] i32/T
  (match (cli/write-chunk w (payload)) ((Ok _) 0) ((Err e) e)))
(fn writer-alias [] cli/Writer
  (match (cli/with-open-write "file" (lambda [(w cli/Writer)] (result/T cli/Writer i32/T)
    (variant result/T Ok w))) ((Ok w) w) ((Err _) (trap))))
(fn empty-write [(w cli/Writer)] i32/T
  (match (cli/write-chunk w (byte-array/repeat 0 0)) ((Ok _) 0) ((Err e) e)))
(fn/private write-parts [(w cli/Writer)] (result/T i32/T i32/T)
  (do (try/result (cli/write-chunk w (byte-array/repeat 65 2)))
    (try/result (cli/write-chunk w (byte-array/repeat 0 0)))
    (try/result (cli/write-chunk w (byte-array/repeat 66 3)))
    (let n (callback)
      (if (< n 0) (variant result/T Err (- 0 n)) (variant result/T Ok n)))))
(fn parts [] i32/T
  (match (cli/with-open-write "file" write-parts) ((Ok n) n) ((Err e) (- 0 e))))
(fn create [] i32/T
  (match (cli/with-create-new "file" write-parts) ((Ok n) n) ((Err e) (- 0 e))))
(fn early-close [] i32/T
  (match (cli/with-open-read "file" cli/close-file) ((Ok _) 0) ((Err e) e)))`
  const module = new WebAssembly.Module(compile(source))
  const tag = new WebAssembly.Tag({parameters: ['i32']})
  const exception = new WebAssembly.Exception(tag, [123])
  let api, mode = 'success', openError = 0, closeError = 0
  const events = []
  const reads = []
  let asset
  const writes = []
  let readAt = 0, written = 0, scopedWrite = false, writeFlags = 9
  const output = []
  const path = (ptr, size) => new TextDecoder().decode(new Uint8Array(api.memory.buffer, ptr, size))
  let renameError = 0, cleanupError = 0, replacement = 3
  const wasi = {
    path_rename(dir, ptr, size, dest, name, length) {
      assert.deepEqual([dir, path(ptr, size), dest, path(name, length)], [replacement, 'sub/δ.dx-stage', replacement, 'sub/δ'])
      events.push('rename')
      return renameError
    },
    path_unlink_file(dir, ptr, size) {
      assert.deepEqual([dir, path(ptr, size)], [replacement, 'sub/δ.dx-stage'])
      events.push('unlink')
      return cleanupError
    },
    path_open(dir, flags, ptr, len, oflags, rights, inherited, fdflags, out) {
      events.push('open')
      if (writeFlags === 5 && !scopedWrite) {
        assert.deepEqual([dir, flags, path(ptr, len)], [replacement, 0, 'sub/δ.dx-stage'])
      } else if (mode === 'exact' || mode === 'compare') {
        assert.deepEqual([dir, flags, path(ptr, len)], [9, 0, 'asset'])
      } else if (mode === 'whole') {
        assert.deepEqual([dir, flags, path(ptr, len)], [3, 1, 'file'])
      }
      assert.equal(oflags, (scopedWrite || mode === 'write') ? writeFlags : 0)
      assert.equal(rights, (scopedWrite || mode === 'write') ? 64n : 2n)
      if (openError) return openError
      new DataView(api.memory.buffer).setUint32(out, 4, true)
      return 0
    },
    fd_read(fd, iov, count, nread) {
      assert.equal(fd, 4)
      assert.equal(count, 1)
      assert.ok(reads.length)
      const n = reads.shift()
      events.push('read')
      if (n < 0) return -n
      const view = new DataView(api.memory.buffer)
      if (mode === 'compare') {
        assert.ok(n <= view.getUint32(iov + 4, true))
        const bytes = new Uint8Array(api.memory.buffer, view.getUint32(iov, true), n)
        if (asset) {
          bytes.set(asset.subarray(readAt, readAt + n))
          readAt += n
        } else {
          for (let i = 0; i < n; i++) bytes[i] = readAt++
        }
      }
      view.setUint32(nread, n, true)
      return 0
    },
    fd_write(fd, iov, count, out) {
      assert.equal(fd, mode === 'stdout' ? 1 : 4)
      assert.equal(count, 1)
      events.push('write')
      const view = new DataView(api.memory.buffer)
      const start = view.getUint32(iov, true)
      const size = view.getUint32(iov + 4, true)
      if (scopedWrite) {
        output.push(...new Uint8Array(api.memory.buffer, start, size))
        view.setUint32(out, size, true)
        return 0
      }
      assert.equal(start, 16 + written % page)
      assert.equal(size, Math.min(page - written % page, total - written))
      assert.ok(writes.length)
      const n = writes.shift()
      if (n < 0) return -n
      if (n <= size) {
        const bytes = new Uint8Array(api.memory.buffer, start, n)
        assert.ok(bytes.every((byte, i) => byte === ((written + i) & 255)))
        written += n
      }
      view.setUint32(out, n, true)
      return 0
    },
    fd_close(fd) { assert.equal(fd, 4); events.push('close'); return closeError },
  }
  // std/cli imports its WASI functions as a group.
  // Fail on any unexpected call.
  for (const {module: owner, name} of WebAssembly.Module.imports(module)) {
    if (owner === 'wasi_snapshot_preview1' && !(name in wasi)) wasi[name] = () => assert.fail(name)
  }
  api = new WebAssembly.Instance(module, {wasi_snapshot_preview1: wasi, test: {
    callback() {
      events.push('callback')
      if (mode === 'throw') throw exception
      return mode === 'error' ? -17 : 42
    },
  }}).exports
  const occurred = (...expected) => assert.deepEqual(events.splice(0), expected)
  openError = 44
  assert.equal(api.run(), -44)
  occurred('open')
  openError = 0
  for (closeError of [0, 29]) {
    mode = 'success'
    assert.equal(api.run(), closeError ? -29 : 42)
    occurred('open', 'callback', 'close')
    mode = 'error'
    assert.equal(api.run(), -17)
    occurred('open', 'callback', 'close')
    mode = 'throw'
    assert.throws(() => api.run(), error => error === exception)
    occurred('open', 'callback', 'close')
    assert.equal(api['early-close'](), closeError)
    occurred('open', 'close')
  }
  closeError = 0
  const escaped = api.alias()
  occurred('open', 'close')
  assert.equal(api['read-status'](escaped), 8)
  occurred()
  mode = 'exact'
  reads.push(4096, 1, 0)
  assert.equal(api.exact(), 4097)
  occurred('open', 'read', 'read', 'read', 'close')
  mode = 'compare'
  function compare(size, counts, expected, change = -1) {
    for (const save of [0, 1]) {
      readAt = 0
      reads.push(...counts)
      assert.equal(api.compare(size, change, save), expected)
      occurred('open', ...counts.map(() => 'read'), 'close')
    }
  }
  openError = 44
  for (const save of [0, 1]) {
    assert.equal(api.compare(0, -1, save), -44)
    occurred('open')
  }
  openError = 0
  compare(0, [0], 1)
  compare(0, [1], 0)
  for (const n of [...Array.from({length: 96}, (_, i) => i + 1), 255, 256, 257, 4095, 4096]) {
    compare(n, [n, 0], 1)
    compare(n, [n], 0, 0)
    compare(n, [n], 0, n - 1)
  }
  // Exercise each byte of the eight-block comparison and the following tail.
  for (let i = 0; i < 145; i++) compare(145, [145], 0, i)
  for (let i = 1; i < 16; i++) {
    compare(257, [i, 257 - i, 0], 1)
    compare(257, [i, 257 - i], 0, 128 + i)
  }
  // A full first read can compare the entire scratch page or detect an extra byte.
  compare(page, [page, 0], 1)
  compare(page, [page], 0, page - 1)
  compare(page - 1, [page], 0)
  compare(page + 1, [page, 1, 0], 1)
  compare(page + 1, [page, 1], 0, page)
  // A short first read leaves an unaligned offset for the next complete scratch page.
  compare(page, [1, page - 1, 0], 1)
  compare(page + 1, [1, page, 0], 1)
  compare(page + 1, [1, page], 0, page)
  compare(page + 2, [1, page, 1, 0], 1)
  compare(page + 2, [1, page, 1], 0, page + 1)
  compare(4097, [4096, 1, 0], 1)
  compare(4097, [4096, 1], 0, 4096)
  compare(4097, [4096, 1, 1], 0)
  compare(9, [1, 2, 3, 3, 0], 1)
  compare(9, [3, 4], 0, 4)
  compare(9, [3, 4, 0], 0)
  closeError = 29
  compare(9, [1, -5], -5)
  compare(9, [9, 0], -29)
  compare(9, [9], -29, 8)
  closeError = 0
  function readAsset(bytes, counts, action) {
    asset = bytes
    readAt = 0
    reads.push(...counts)
    const value = action()
    occurred('open', ...counts.map(() => 'read'), 'close')
    return value
  }
  for (let n = 0; n < 65; n++) {
    const bytes = Uint8Array.from({length: n}, (_, i) => i)
    const data = readAsset(bytes, n ? [n, 0] : [0], api.capture)
    assert.equal(api.units(data), n)
    assert.equal(readAsset(bytes, [...bytes].map(() => 1).concat(0), () => api.matches(data)), 1)
  }
  // Split the first block at each byte and compare across a different split.
  for (let split = 1; split < 16; split++) {
    const bytes = Uint8Array.from({length: 273}, (_, i) => i % 128)
    const saved = readAsset(bytes, [split, bytes.length - split, 0], api.capture)
    assert.equal(readAsset(bytes, [16 - split, bytes.length - 16 + split, 0], () => api.matches(saved)), 1)
    // The same changed bit in two blocks must survive the combined comparison.
    bytes[split] ^= 32
    bytes[split + 112] ^= 32
    assert.equal(readAsset(bytes, [bytes.length], () => api.matches(saved)), 0)
  }
  // Split a block, a four-byte scalar at the end of a decoder read and another at the end of a saved page.
  const sample = 'a'.repeat(4095) + '🙂' + 'é' + 'b'.repeat(12282) + '🙂' + 'z'.repeat(4097)
  const bytes = new TextEncoder().encode(sample)
  const saved = readAsset(bytes, [3, 4093, 1, 4096, 4096, 4096, 4096, 3, 0], api.capture)
  // A single comparison read crosses the 16 KiB boundary between saved pages.
  assert.equal(readAsset(bytes, [bytes.length, 0], () => api.matches(saved)), 1)
  assert.equal(api.units(saved), sample.length)
  for (let i = 0; i < sample.length; i++) assert.equal(api.unit(saved, i), sample.charCodeAt(i))
  for (const index of [0, 2, 3, 7, 8, 4095, 4096, 4097, 8191, 8192, 16383, 16384, 16385, bytes.length - 1]) {
    bytes[index] ^= 128
    assert.equal(readAsset(bytes, index < 1 ? [1] : [1, bytes.length - 1], () => api.matches(saved)), 0)
    bytes[index] ^= 128
  }
  assert.equal(readAsset(bytes, [1, bytes.length - 1, 0], () => api.matches(saved)), 1)
  assert.equal(readAsset(bytes, [1, bytes.length - 2, 0], () => api.matches(saved)), 0)
  assert.equal(readAsset(bytes, [4096, 1, 0], api.failure), 4095n)
  openError = 44
  assert.equal(api.failure(), -44n)
  occurred('open')
  openError = 0
  closeError = 29
  assert.equal(readAsset(bytes, [3, -5], api.failure), -5n)
  assert.equal(readAsset(bytes, [3, 0], api.failure), -29n)
  assert.equal(readAsset(bytes, [4096, 0], api.failure), 4095n)
  closeError = 0
  mode = 'whole'
  assert.equal(api.whole(-1), -1000)
  occurred()
  openError = 20
  assert.equal(api.whole(10), -20)
  occurred('open')
  openError = 0
  for (const [limit, counts, close, expected] of [
    [0, [0], 0, 0], [0, [1], 0, -1000], [5, [2, 1, 2, 0], 0, 5],
    [4096, [4096, 1], 29, -1000], [10, [1, -5], 29, -5], [10, [1, 0], 29, -29],
  ]) {
    closeError = close
    reads.push(...counts)
    assert.equal(api.whole(limit), expected)
    occurred('open', ...counts.map(() => 'read'), 'close')
  }
  closeError = 0
  mode = 'success'
  reads.push(2, 3, 0)
  assert.equal(api.fold(), 123n)
  occurred('open', 'read', 'callback', 'read', 'callback', 'read', 'close')
  reads.push(0)
  assert.equal(api.fold(), 1n)
  occurred('open', 'read', 'close')
  closeError = 29
  reads.push(-5)
  assert.equal(api.fold(), -5n)
  occurred('open', 'read', 'close')
  mode = 'error'
  reads.push(1)
  assert.equal(api.fold(), -17n)
  occurred('open', 'read', 'callback', 'close')
  // A borrowed writer survives a failed write and never opens or closes a file.
  mode = 'stdout'
  const stdout = api.stdout()
  assert.equal(api['empty-write'](stdout), 0)
  occurred()
  for (const [counts, expected] of [
    [[42, -51], 51], [[0], 29], [[page + 1], 29], [[0xffffffff], 29],
    [[page - 1, 2], 29], [[page, 3, 0], 29], [[page, 3, -51], 51],
    [[100, page - 100, 1, 6], 0],
  ]) {
    written = 0
    writes.push(...counts)
    assert.equal(api.send(stdout), expected)
    occurred(...counts.map(() => 'write'))
  }
  mode = 'write'
  for (const [counts, close, expected] of [
    [[100, page - 100, 7], 0, 0], [[page, 7], 5, 5], [[page, 2, -51], 5, 51],
    [[0], 0, 29], [[page, 8], 0, 29],
  ]) {
    written = 0
    closeError = close
    writes.push(...counts)
    assert.equal(api.write(), expected)
    occurred('open', ...counts.map(() => 'write'), 'close')
  }
  writeFlags = 5
  openError = 20
  assert.equal(api.replace(3), 120)
  occurred('open')
  openError = 0
  for (const [counts, close, rename, cleanup, expected, after] of [
    [[page, 7], 0, 0, 0, 0, ['rename']],
    [[page, 1, -51], 5, 0, 0, 251, ['unlink']],
    [[page, 7], 5, 0, 0, 205, ['unlink']],
    [[page, 7], 0, 44, 0, 344, ['rename', 'unlink']],
    [[page, 7], 0, 44, 29, 4429, ['rename', 'unlink']],
  ]) {
    written = 0
    closeError = close
    renameError = rename
    cleanupError = cleanup
    for (replacement of [3, 9]) {
      written = 0
      writes.push(...counts)
      assert.equal(api.replace(replacement), expected)
      occurred('open', ...counts.map(() => 'write'), 'close', ...after)
    }
  }
  writeFlags = 9
  scopedWrite = true
  closeError = 0
  const writer = api['writer-alias']()
  occurred('open', 'close')
  assert.equal(api['empty-write'](writer), 8)
  occurred()
  for (const [run, flags] of [[api.parts, 9], [api.create, 5]]) {
    writeFlags = flags
    openError = 20
    assert.equal(run(), -20)
    occurred('open')
    openError = 0
    for (closeError of [0, 29]) {
      for (mode of ['success', 'error', 'throw']) {
        if (mode === 'throw') assert.throws(run, error => error === exception)
        else assert.equal(run(), mode === 'error' ? -17 : closeError ? -29 : 42)
        occurred('open', 'write', 'write', 'callback', 'close')
        assert.deepEqual(output.splice(0), [65, 65, 66, 66, 66])
      }
    }
  }
}

import assert from 'node:assert/strict'

export function checkStdinLines(compile) {
  const source = `(import std/cli)
    (import std/result)
    (import std/iter)
    (import std/csv)
    (type/alias Chunks (iter/T (result/T text/T cli/TextReadError)))
    (type/alias Rows (iter/T (result/T csv/Row (csv/ReadError cli/TextReadError))))
    (fn lines [] Chunks (cli/stdin-lines))
    (fn chunks [] Chunks (cli/stdin-chunks))
    (fn rows [] Rows (csv/try-rows (cli/stdin-chunks)))
    (fn/private input-error [(error cli/TextReadError)] i64/T
      (match error
        ((Io errno) (i64/from-i32 (- 0 errno)))
        ((InvalidUtf8 at) (i64/- (i64/from-i32 -100) at))))
    (fn pull [(source Chunks)] i64/T
      (match (iter/next source)
        ((None) (i64/from-i32 0))
        ((Some (Err error)) (input-error error))
        ((Some (Ok text)) (do (cli/print text) (i64/from-i32 (text/code-unit-length text))))))
    (fn row [(source Rows)] i64/T
      (match (iter/next source)
        ((None) (i64/from-i32 0))
        ((Some (Err (Input _ error))) (input-error error))
        ((Some (Err (Syntax _ at))) (i64/- (i64/from-i32 -1000) at))
        ((Some (Ok fields)) (do (cli/println (csv/write-row fields)) (i64/from-i32 1)))))
    (import/fn visit "test" "visit" [] unit/T)
    (fn/private step [(count i32/T) (line text/T)] (result/T i32/T text/T)
      (do (visit) (if (text/= line "STOP") (variant result/T Err "stopped")
        (do (cli/println line) (variant result/T Ok (+ count 1))))))
    (fn/private status [(outcome (result/T i32/T (cli/LineError text/T)))] i64/T
      (match outcome
        ((Ok n) (i64/from-i32 n))
        ((Err (Io e)) (i64/from-i32 (- 0 e)))
        ((Err (Consumer reason)) (if (text/= reason "stopped") (i64/from-i32 -1) (trap)))
        ((Err (InvalidUtf8 at)) (i64/- (i64/from-i32 -100) at))))
    (fn run [] i64/T (status (cli/fold-stdin-lines 0 step)))
    (fn file [] i64/T (status (cli/fold-file-lines "lines" 0 step)))
    (fn binary [(limit i32/T)] i32/T
      (match (cli/read-stdin-bytes limit)
        ((Ok data) (do (cli/write-bytes data) (byte-array/length data)))
        ((Err (InputLimit)) -1000)
        ((Err (Io errno)) (- 0 errno))))
    (fn whole [(from-file bool/T)] i64/T
      (match (if from-file (cli/read-file-text "source") (cli/read-stdin-text))
        ((Ok contents) (do (cli/print contents) (i64/from-i32 (text/code-unit-length contents))))
        ((Err (Io e)) (i64/from-i32 (- 0 e)))
        ((Err (InvalidUtf8 at)) (i64/- (i64/from-i32 -100) at))))`
  const mod = new WebAssembly.Module(compile(source))
  const input = [], output = []
  let api, fd = 0, opened = 0, closed = 0, openError = 0, closeError = 0, exception
  const wasi = {
    path_open(dir, flags, ptr, len, oflags, rights, inherited, fdflags, out) {
      assert.equal(dir, 3)
      opened++
      if (openError) return openError
      new DataView(api.memory.buffer).setUint32(out, fd, true)
      return 0
    },
    fd_close(handle) { assert.equal(handle, fd); closed++; return closeError },
    fd_read(handle, iov, count, size) {
      assert.equal(handle, fd)
      assert.equal(count, 1)
      assert.ok(input.length, 'unexpected read')
      const part = input.shift()
      if (typeof part === 'number') return part
      const memory = new DataView(api.memory.buffer)
      const capacity = memory.getUint32(iov + 4, true)
      const data = typeof part === 'function' ? part(capacity) : part
      assert.ok(data.length <= capacity)
      new Uint8Array(api.memory.buffer, memory.getUint32(iov, true), data.length).set(data)
      memory.setUint32(size, data.length, true)
      return 0
    },
    fd_write(fd, iov, count, size) {
      assert.equal(fd, 1)
      assert.equal(count, 1)
      const memory = new DataView(api.memory.buffer)
      const length = memory.getUint32(iov + 4, true)
      output.push(Buffer.from(new Uint8Array(api.memory.buffer, memory.getUint32(iov, true), length)))
      memory.setUint32(size, length, true)
      return 0
    },
  }
  for (const {module: owner, name} of WebAssembly.Module.imports(mod)) {
    if (owner === 'wasi_snapshot_preview1' && !(name in wasi)) wasi[name] = () => assert.fail(name)
  }
  api = new WebAssembly.Instance(mod, {wasi_snapshot_preview1: wasi, test: {visit() { if (exception) throw exception }}}).exports
  function check(chunks, result, lines) {
    input.push(...chunks)
    assert.equal(fd === 0 ? api.run() : api.file(), BigInt(result))
    assert.deepEqual(input, [])
    assert.equal(Buffer.concat(output.splice(0)).toString('utf8'), lines.map(s => s + '\n').join(''))
  }
  const eof = Buffer.alloc(0)
  function binary(limit, reads, status, expected = eof) {
    input.push(...reads)
    assert.equal(api.binary(limit), status)
    assert.deepEqual(input, [])
    assert.deepEqual(Buffer.concat(output.splice(0)), expected)
  }
  binary(-1, [], -1000)
  binary(0, [eof], 0)
  // Exercise zero and high bytes, full pages returned in short reads and every partial word.
  const page = 65536 - 16
  const packed = Buffer.alloc(2 * page + 3)
  for (let i = 0; i < packed.length; i++) packed[i] = i
  const pages = [packed.subarray(0, 1), packed.subarray(1, 4096), packed.subarray(4096, page),
    packed.subarray(page, 2 * page)]
  for (let n = 0; n <= 3; n++) {
    const tail = n ? [packed.subarray(2 * page, 2 * page + n)] : []
    const length = 2 * page + n
    binary(length, [...pages, ...tail, eof], length, packed.subarray(0, length))
  }
  binary(2147483647, [...pages, 29], -29)
  binary(2 * page, [...pages, capacity => {
    assert.equal(capacity, 1)
    return packed.subarray(-1)
  }], -1000)
  binary(3, [capacity => {
    assert.equal(capacity, 4)
    return packed.subarray(0, 4)
  }], -1000)
  function stream(create, pull, reads, expected) {
    // An unexpected read (including during construction or after a failure) fails in fd_read.
    const cursor = create()
    for (const [result, text = '', n = 1] of expected) {
      input.push(...reads.splice(0, n))
      assert.equal(pull(cursor), BigInt(result))
      assert.deepEqual(input, [])
      assert.deepEqual(Buffer.concat(output.splice(0)), Buffer.from(text))
    }
    assert.deepEqual(reads, [])
    assert.equal(pull(cursor), 0n)
    assert.equal(pull(cursor), 0n)
  }
  const lines = (reads, expected) => stream(api.lines, api.pull, reads, expected)
  lines([eof], [[0]])
  lines([Buffer.from('one\ntwo\r'), Buffer.from('\nthree'), eof],
    [[3, 'one'], [3, 'two', 0], [5, 'three', 2]])
  lines([Buffer.from('x\r'), 29], [[1, 'x'], [-29]])
  lines([Buffer.from('incomplete'), 29], [[-29, '', 2]])
  lines([Buffer.concat([Buffer.from('ok\nignored'), Buffer.from([0xff])])],
    [[2, 'ok'], [-110, '', 0]])
  const chunks = (reads, expected) => stream(api.chunks, api.pull, reads, expected)
  chunks([eof], [[0]])
  chunks([Buffer.from('first'), 29], [[5, 'first'], [-29]])
  const emoji = Buffer.from('🙂')
  for (let i = 1; i < emoji.length; i++) {
    const head = emoji.subarray(0, i)
    chunks([head, emoji.subarray(i), eof], [[2, '🙂', 2], [0]])
    chunks([Buffer.concat([emoji, head]), eof], [[2, '🙂'], [-104]])
    chunks([Buffer.concat([emoji, head]), Buffer.from('!')], [[2, '🙂'], [-104]])
    chunks([head, 29], [[-29, '', 2]])
  }
  chunks([Buffer.from([65, 0xff])], [[1, 'A'], [-101, '', 0]])
  // A pending decoding error belongs to its cursor, even when another reader consumes the next bytes from the same descriptor.
  const damagedReader = api.chunks(), otherReader = api.chunks()
  input.push(Buffer.from([65, 0xff]), Buffer.from('B'))
  assert.equal(api.pull(damagedReader), 1n)
  assert.equal(api.pull(otherReader), 1n)
  assert.equal(Buffer.concat(output.splice(0)).toString(), 'AB')
  assert.equal(api.pull(damagedReader), -101n)
  assert.equal(api.pull(damagedReader), 0n)
  input.push(eof)
  assert.equal(api.pull(otherReader), 0n)
  assert.deepEqual(input, [])
  const rows = (reads, expected) => stream(api.rows, api.row, reads, expected)
  const damaged = Buffer.concat([Buffer.from('🙂\r\npartial'), Buffer.from([0xff])])
  for (let split = 0; split < damaged.length; split++) {
    const cursor = api.rows()
    if (split) input.push(damaged.subarray(0, split))
    input.push(damaged.subarray(split))
    assert.equal(api.row(cursor), 1n)
    assert.equal(Buffer.concat(output.splice(0)).toString(), '🙂\n')
    assert.equal(api.row(cursor), -100n - BigInt(damaged.length - 1))
    assert.equal(api.row(cursor), 0n)
    assert.deepEqual(input, [])
    assert.deepEqual(output, [])
  }
  for (const tail of ['partial', 'a,', '"open', '"closed"']) {
    rows([Buffer.from('ok\n' + tail), 29], [[1, 'ok\n'], [-29]])
    rows([Buffer.from('ok\n' + tail), Buffer.from([0xff])], [[1, 'ok\n'], [-103 - tail.length]])
  }
  rows([Buffer.from('abc'), Buffer.from([0xf0]), eof], [[-103, '', 3]])
  rows([Buffer.from('ok\r\na"')], [[1, 'ok\n'], [-1005, '', 0]])
  rows([Buffer.from('ok\nlast'), eof], [[1, 'ok\n'], [1, 'last\n']])
  check([eof], 0, [])
  const sample = Buffer.from('\r\nA🙂\rB\n\n終')
  for (let i = 1; i < sample.length; i++) {
    check([sample.subarray(0, i), sample.subarray(i), eof], 5, ['', 'A🙂', 'B', '', '終'])
  }
  check([...sample].map(n => Buffer.from([n])).concat(eof), 5, ['', 'A🙂', 'B', '', '終'])
  const long = Buffer.alloc(4096, 97)
  check([...Array(32).fill(long), Buffer.from('\r'), eof], 1, ['a'.repeat(32 * 4096)])
  check([Buffer.from('ok\r\nunfinished'), 29], -29, ['ok'])
  check([Buffer.from([10, 0xf0]), Buffer.from([0x9f]), eof], -101, [''])
  check([Buffer.from([97, 13, 10, 0xe0, 0x80, 10])], -103, ['a'])
  check([Buffer.from([10, 0xf0]), Buffer.from([10])], -101, [''])
  check([Buffer.from('yes\nSTOP\n')], -1, ['yes'])
  check([Buffer.concat([Buffer.from('STOP\r'), Buffer.from([0xff])])], -1, [])
  check([Buffer.from('STOP'), eof], -1, [])
  assert.equal(opened, 0)
  assert.equal(closed, 0)
  fd = 4
  openError = 44
  check([], -44, [])
  assert.equal(closed, 0)
  openError = 0
  for (closeError of [0, 29]) {
    const before = closed
    check([sample, eof], closeError ? -29 : 5, ['', 'A🙂', 'B', '', '終'])
    check([Buffer.from('ok\nx'), 5], -5, ['ok'])
    check([Buffer.from([10, 0xff])], -101, [''])
    check([Buffer.from('STOP\n')], -1, [])
    check([Buffer.concat([Buffer.from('STOP\r'), Buffer.from([0xff])])], -1, [])
    exception = new WebAssembly.Exception(new WebAssembly.Tag({parameters: []}), [])
    input.push(Buffer.from('x\n'))
    assert.throws(() => api.file(), e => e === exception)
    exception = undefined
    assert.equal(closed, before + 6)
  }
  assert.equal(opened, closed + 1)
  function whole(chunks, result, expected = '') {
    const before = closed
    input.push(...chunks)
    assert.equal(api.whole(fd !== 0), BigInt(result))
    assert.deepEqual(input, [])
    assert.deepEqual(Buffer.concat(output.splice(0)), Buffer.from(expected))
    assert.equal(closed - before, Number(fd !== 0 && openError === 0))
  }
  closeError = 0
  const contents = '\uFEFFa\r\nb\rc\n\n🙂\0終\r\n'
  const data = Buffer.from(contents)
  for (fd of [0, 4]) {
    whole([eof], 0)
    for (let i = 1; i < data.length; i++) {
      whole([data.subarray(0, i), data.subarray(i), eof], contents.length, contents)
    }
    whole([Buffer.from('one'), Buffer.from(' two'), eof], 7, 'one two')
    whole([...Array(32).fill(long), eof], 131072, 'a'.repeat(131072))
    whole([Buffer.from('ok'), Buffer.from([0xff])], -102)
    whole([Buffer.from('ok'), Buffer.from([0xe2, 0x82]), eof], -102)
    whole([Buffer.from('ok'), 5], -5)
    // Exercise every byte lane, the last short word and the entire ASCII range.
    const ascii = Buffer.from(Array.from({length: 128}, (_, i) => i))
    for (let n = 97; n <= 128; n++) {
      const block = ascii.subarray(0, n)
      whole([block, eof], n, block.toString())
      for (let i = n - 32; i < n; i++) {
        const malformed = Buffer.from(block)
        malformed[i] = 0x80
        whole([long, malformed], -100 - long.length - i)
      }
    }
    // The first ASCII byte after a mixed segment can expose a truncated scalar.
    for (const size of [223, 224, 225, 4096]) {
      const mixed = Buffer.alloc(size, 65)
      emoji.copy(mixed)
      mixed[31] = 0xe2
      whole([long, mixed], -100 - long.length - 31)
      mixed[32] = 0x82
      mixed[33] = 0xac
      whole([mixed, eof], mixed.toString().length, mixed.toString())
      whole([mixed, Buffer.from([0xff])], -100 - size)
    }
    // A leading ASCII byte cannot continue a split scalar.
    const lead = Buffer.from([0xf0, 0x9f])
    whole([long, lead, long], -100 - long.length)
    whole([long, lead, Buffer.from([0x99, 0x82, 65]), ascii, lead, eof], -100 - long.length - 5 - ascii.length)
    whole([Buffer.from('終.'), long, Buffer.from([0xff])], -104 - long.length)
    whole([Buffer.from('🙂'), ascii, lead, 17], -17)
  }
  openError = 44
  whole([], -44)
  openError = 0
  closeError = 29
  whole([data, eof], -29)
  whole([Buffer.from([0xff])], -100)
  whole([5], -5)
}

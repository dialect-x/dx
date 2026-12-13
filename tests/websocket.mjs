import {foreignText} from './utf8.mjs'
import assert from 'node:assert/strict'

export function checkWebSocket(compile, work) {
  const mod = new WebAssembly.Module(compile(`
(import std/websocket :as ws)
(import std/byte-array)
(import std/option)
(import std/result)
(import std/text)
(fn connection [(server bool/T)] ws/Closing
  (ws/closing (if server (variant ws/Role Server) (variant ws/Role Client))))
(fn change [(s ws/Closing) (op i32/T) (code i32/T)] (result/T ws/CloseStep ws/CloseError)
  (let payload (if (= code 0) (variant ws/ClosePayload NoStatus) (variant ws/ClosePayload Status code "x"))
    (ws/close-step s
      (match op
        (0 (variant ws/CloseEvent RequestClose payload))
        (1 (variant ws/CloseEvent PeerClose payload))
        (2 (variant ws/CloseEvent CloseSent))
        (3 (variant ws/CloseEvent SendFailed))
        (4 (variant ws/CloseEvent Eof))
        (_ (variant ws/CloseEvent Timeout))))))
(fn transition [(r (result/T ws/CloseStep ws/CloseError))] ws/CloseStep
  (match r ((Ok step) step) (_ (trap))))
(fn rejected-code [(r (result/T ws/CloseStep ws/CloseError))] i32/T
  (match r ((Err (BadCode n)) n) (_ (trap))))
(fn closing-next [(s ws/CloseStep)] ws/Closing (get s next))
(fn stop [(s ws/CloseStep)] bool/T (get s stop-writes))
(fn send-body [(s ws/CloseStep)] byte-array/T
  (match (get s action) ((SendClose b) b) (_ (trap))))
(fn action [(s ws/CloseStep)] i32/T
  (match (get s action)
    ((NoAction) 0)
    ((SendClose _) 1)
    ((Release (Complete _)) 2)
    ((Release (Aborted (WriteFailed) _)) 3)
    ((Release (Aborted (UnexpectedEof) _)) 4)
    ((Release (Aborted (TimedOut) _)) 5)))
(fn peer [(s ws/CloseStep)] i32/T
  (match (get s action)
    ((Release (Complete (Status n _))) n)
    ((Release (Complete (NoStatus))) 0)
    ((Release (Aborted _ (Some (Status n _)))) n)
    ((Release (Aborted _ (Some (NoStatus)))) 0)
    (_ -1)))
(fn close-read [(b byte-array/T)] (result/T ws/ClosePayload ws/CloseError)
  (ws/read-close b))
(fn close-write [(code i32/T) (reason text/T)] (result/T byte-array/T ws/CloseError)
  (ws/write-close (variant ws/ClosePayload Status code reason)))
(fn empty-close [] byte-array/T
  (match (ws/write-close (variant ws/ClosePayload NoStatus))
    ((Ok b) b)
    (_ (trap))))
(fn/private issue [(e ws/CloseError)] i32/T
  (match e
    ((BadCode _) -1)
    ((BadSize _) -2)
    ((ReasonTooLong) -3)
    ((BadUtf8 at) (- -100 at))
    ((BadText at) (- -200 at))))
(fn close-result [(r (result/T byte-array/T ws/CloseError))] i32/T
  (match r ((Ok _) 0) ((Err e) (issue e))))
(fn encoded-close [(r (result/T byte-array/T ws/CloseError))] byte-array/T
  (match r ((Ok b) b) (_ (trap))))
(fn close-code [(r (result/T ws/ClosePayload ws/CloseError))] i32/T
  (match r
    ((Ok (NoStatus)) 0)
    ((Ok (Status code _)) code)
    ((Err e) (issue e))))
(fn close-reason [(r (result/T ws/ClosePayload ws/CloseError))] text/T
  (match r ((Ok (Status _ s)) s) (_ (trap))))
(fn reason-size [(s text/T)] i32/T (text/code-unit-length s))
(fn reason-unit [(s text/T) (i i32/T)] i32/T (text/code-unit-at s i))
(fn close-data [(c ws/Chunk)] (result/T ws/ClosePayload ws/CloseError)
  (match (get c payload)
    ((CloseData value) (variant result/T Ok value))
    (_ (trap))))
(fn receiver [(limit i64/T)] ws/Receiver
  (match (ws/receiver limit) ((Ok s) s) (_ (trap))))
(fn begin [(s ws/Receiver) (h ws/Header)] (result/T ws/Receiver ws/ReceiveError)
  (ws/begin-frame s h))
(fn ready [(r (result/T ws/Receiver ws/ReceiveError))] ws/Receiver
  (match r ((Ok s) s) (_ (trap))))
(fn/private problem [(e ws/ReceiveError)] i64/T
  (match e
    ((InvalidText n) n)
    ((OversizedControlPayload) (i64/from-i32 -8))
    ((InvalidClose e) (i64/from-i32 (+ -1000 (issue e))))
    ((ExcessPayload _ _) (i64/from-i32 -2))
    ((ExpectedHeader) (i64/from-i32 -3))
    ((IncompleteFrame n) (i64/- (i64/from-i32 -10) n))
    ((IncompleteMessage) (i64/from-i32 -4))
    ((Order (MessageTooLarge _ _)) (i64/from-i32 -5))
    ((Order (AfterClose)) (i64/from-i32 -6))
    ((Order _) (i64/from-i32 -7))))
(fn started [(r (result/T ws/Receiver ws/ReceiveError))] i64/T
  (match r ((Err e) (problem e)) (_ (i64/from-i32 -1))))
(fn finish [(s ws/Receiver)] i64/T
  (match (ws/finish s) ((Err e) (problem e)) (_ (i64/from-i32 -1))))
(fn feed [(s ws/Receiver) (b byte-array/T)] (result/T ws/Chunk ws/ReceiveError) (ws/receive s b))
(fn received [(r (result/T ws/Chunk ws/ReceiveError))] i64/T
  (match r ((Err e) (problem e)) (_ (i64/from-i32 -1))))
(fn chunk [(r (result/T ws/Chunk ws/ReceiveError))] ws/Chunk
  (match r ((Ok c) c) (_ (trap))))
(fn resume [(c ws/Chunk)] ws/Receiver (get c next))
(fn remaining [(c ws/Chunk)] i64/T (get c remaining))
(fn kind [(c ws/Chunk)] i32/T
  (match (get c payload)
    ((TextChunk _ end) (if end 129 1))
    ((BinaryChunk _ end) (if end 130 2))
    ((PingData _) 137)
    ((PongData _) 138)
    ((CloseData _) 136)
    ((PendingControl) 0)))
(fn contents [(c ws/Chunk)] byte-array/T
  (match (get c payload)
    ((BinaryChunk b _) b)
    ((PingData b) b)
    ((PongData b) b)
    (_ (trap))))
(fn/private value [(c ws/Chunk)] text/T
  (match (get c payload) ((TextChunk s _) s) (_ (trap))))
(fn units [(c ws/Chunk)] i32/T (text/code-unit-length (value c)))
(fn unit-at [(c ws/Chunk) (i i32/T)] i32/T (text/code-unit-at (value c) i))
(fn init [(limit i64/T)] (result/T ws/Messages ws/MessageError) (ws/messages limit))
(fn invalid [(r (result/T ws/Messages ws/MessageError))] bool/T
  (match r ((Err (InvalidMessageLimit)) true) (_ false)))
(fn initial [(r (result/T ws/Messages ws/MessageError))] ws/Messages
  (match r ((Ok s) s) (_ (trap))))
(fn advance [(s ws/Messages) (h ws/Header)] (result/T ws/Step ws/MessageError)
  (ws/advance s h))
(fn oversized-control [(n i64/T)] ws/Header
  (new ws/Header true (variant ws/Opcode Ping) n (variant option/T None) 2))
(fn negative [] ws/Header
  (new ws/Header true (variant ws/Opcode Text) (i64/from-i32 -1) (variant option/T None) 2))
(fn next [(r (result/T ws/Step ws/MessageError))] ws/Messages
  (match r ((Ok step) (get step next)) (_ (trap))))
(fn event [(r (result/T ws/Step ws/MessageError))] i32/T
  (match r
    ((Ok step)
      (match (get step part)
        ((Data kind _ final)
          (+ (if final 128 0) (match kind ((TextMessage) 1) ((BinaryMessage) 2))))
        ((Control (Ping)) 137)
        ((Control (Pong)) 138)
        ((Control (Close)) 136)
        (_ (trap))))
    ((Err (UnexpectedContinuation)) -1)
    ((Err (ExpectedContinuation)) -2)
    ((Err (MessageTooLarge _ _)) -3)
    ((Err (AfterClose)) -4)
    ((Err (NegativeLength)) -5)
    (_ (trap))))
(fn total [(r (result/T ws/Step ws/MessageError))] i64/T
  (match r
    ((Ok step) (match (get step part) ((Data _ n _) n) (_ (trap))))
    ((Err (MessageTooLarge used _)) used)
    (_ (trap))))
(fn rejected [(r (result/T ws/Step ws/MessageError))] i64/T
  (match r ((Err (MessageTooLarge _ length)) length) (_ (trap))))
(fn make [(n i32/T)] byte-array/T (byte-array/create n))
(fn put [(b byte-array/T) (i i32/T) (n i32/T)] unit/T (byte-array/set b i n))
(fn byte-at [(b byte-array/T) (i i32/T)] i32/T (byte-array/get b i))
(fn count [(b byte-array/T)] i32/T (byte-array/length b))
(fn write [(client bool/T) (key i32/T) (first i32/T) (length i64/T)] (result/T byte-array/T ws/HeaderError)
  (ws/write-header
    (if client (variant ws/Sender FromClient key) (variant ws/Sender FromServer))
    (>= first 128)
    (match (i32/& first 15)
      (0 (variant ws/Opcode Continuation))
      (1 (variant ws/Opcode Text))
      (2 (variant ws/Opcode Binary))
      (8 (variant ws/Opcode Close))
      (9 (variant ws/Opcode Ping))
      (10 (variant ws/Opcode Pong))
      (_ (trap)))
    length))
(fn written [(r (result/T byte-array/T ws/HeaderError))] byte-array/T
  (match r ((Ok data) data) (_ (trap))))
(fn error [(r (result/T byte-array/T ws/HeaderError))] i32/T
  (match r ((Err e) (status (variant (result/T ws/Header ws/HeaderError) Err e))) (_ 0)))
(fn mask [(key i32/T) (pos i32/T) (chunk byte-array/T)] ws/Masked (ws/mask-chunk key pos chunk))
(fn output [(m ws/Masked)] byte-array/T (get m data))
(fn position [(m ws/Masked)] i32/T (get m next))
(fn read [(server bool/T) (b byte-array/T) (limit i64/T)] (result/T ws/Header ws/HeaderError)
  (ws/read-header (if server (variant ws/Role Server) (variant ws/Role Client)) b limit))
(fn status [(r (result/T ws/Header ws/HeaderError))] i32/T
  (match r
    ((Ok _) 0)
    ((Err (Incomplete n)) n)
    ((Err (InvalidLimit)) -1)
    ((Err (ReservedBits)) -2)
    ((Err (UnknownOpcode n)) (- -100 n))
    ((Err (FragmentedControl)) -3)
    ((Err (WrongMask)) -4)
    ((Err (OversizedControl)) -5)
    ((Err (InvalidCloseLength)) -6)
    ((Err (InvalidLength)) -7)
    ((Err (NonMinimalLength)) -8)
    ((Err (TooLarge _)) -9)))
(fn length [(r (result/T ws/Header ws/HeaderError))] i64/T
  (match r ((Ok h) (get h length)) ((Err (TooLarge n)) n) (_ (trap))))
(fn header [(r (result/T ws/Header ws/HeaderError))] ws/Header
  (match r ((Ok h) h) (_ (trap))))
(fn size [(h ws/Header)] i32/T (get h size))
(fn key [(h ws/Header)] i64/T
  (match (get h mask) ((Some k) (i64/from-i32 k)) ((None) (i64/literal "4294967296"))))
(fn first [(h ws/Header)] i32/T
  (+ (if (get h final) 128 0)
    (match (get h opcode)
      ((Continuation) 0) ((Text) 1) ((Binary) 2)
      ((Close) 8) ((Ping) 9) ((Pong) 10))))`))
  assert.deepEqual(WebAssembly.Module.imports(mod), [])
  const api = new WebAssembly.Instance(mod).exports
  const max = (1n << 63n) - 1n
  function input(bytes) {
    const b = api.make(bytes.length)
    bytes.forEach((v, i) => api.put(b, i, v))
    return b
  }
  function output(b) {
    return Buffer.from(Array.from({length: api.count(b)}, (_, i) => api['byte-at'](b, i)))
  }
  function read(bytes, server = false, limit = max) {
    return api.read(server, input(bytes), limit)
  }
  const status = (...args) => api.status(read(...args))
  for (const server of [false, true]) {
    for (const first of [0, 1, 2, 128, 129, 130, 136, 137, 138]) {
      for (const n of [0n, 1n, 2n, 125n, 126n, 65535n, 65536n, 0x123456789abcdefn, max]) {
        if ((first >= 136 && n > 125n) || (first === 136 && n === 1n)) continue
        const end = n < 126n ? 2 : n <= 65535n ? 4 : 10
        const frame = Buffer.alloc(end + (server ? 4 : 0))
        frame[0] = first
        frame[1] = (server ? 128 : 0) + (end === 2 ? Number(n) : end === 4 ? 126 : 127)
        if (end === 4) frame.writeUInt16BE(Number(n), 2)
        if (end === 10) frame.writeBigUInt64BE(n, 2)
        if (server) frame.writeUInt32BE(0x89abcdef, end)
        const written = api.written(api.write(server, 0x89abcdef, first, n))
        assert.deepEqual(output(written), frame)
        assert.equal(api.status(api.read(server, written, n)), 0)
        for (let i = 0; i < frame.length; i++) {
          const needed = i < 2 ? i + 1 : i < end ? end : frame.length
          assert.equal(status(frame.subarray(0, i), server, n), needed)
        }
        for (const input of [frame, Buffer.concat([frame, Buffer.of(0xff, 0xff)])]) {
          const result = read(input, server, n)
          assert.equal(api.status(result), 0)
          assert.equal(api.length(result), n)
          const header = api.header(result)
          assert.equal(api.size(header), frame.length)
          assert.equal(api.first(header), first)
          assert.equal(api.key(header), server ? -1985229329n : 4294967296n)
        }
        assert.equal(status(frame, !server), -4)
        if (n > 0n) {
          const rejected = read(frame.subarray(0, end), server, n - 1n)
          assert.equal(api.status(rejected), -9)
          assert.equal(api.length(rejected), n)
        }
      }
    }
  }
  assert.equal(status([], false, -1n), -1)
  for (const bit of [16, 32, 64]) assert.equal(status([128 | bit]), -2)
  for (const code of [3, 4, 5, 6, 7, 11, 12, 13, 14, 15]) {
    assert.equal(status([128 | code]), -100 - code)
  }
  for (const code of [8, 9, 10]) {
    assert.equal(status([code]), -3)
    for (const tag of [126, 127]) assert.equal(status([128 | code, tag]), -5)
  }
  assert.equal(status([136, 1]), -6)
  assert.equal(status([129, 127, 128]), -7)
  assert.equal(status([129, 126, 0, 125]), -8)
  assert.equal(status([129, 127, 0, 0, 0, 0, 0, 0, 255, 255]), -8)
  assert.equal(api.key(api.header(read([129, 128, 0, 0, 0, 0], true))), 0n)
  for (const client of [true, false]) {
    const error = (first, n) => api.error(api.write(client, 0, first, n))
    assert.equal(error(129, -1n), -7)
    assert.equal(error(136, 1n), -6)
    for (const code of [8, 9, 10]) {
      assert.equal(error(code, 0n), -3)
      assert.equal(error(128 | code, 126n), -5)
      assert.equal(error(128 | code, max), -5)
    }
  }
  const encode = (key, first, n) => output(api.written(api.write(true, key, first, n)))
  assert.deepEqual(encode(0, 129, 0n), Buffer.from('818000000000', 'hex'))
  const key = 0x37fa213d
  const hello = Buffer.from('Hello')
  const wire = Buffer.from('818537fa213d7f9f4d5158', 'hex')
  const prefix = encode(key, 129, 5n)
  function mask(chunks, key) {
    let pos = 0
    return Buffer.concat(chunks.map(chunk => {
      const original = input(chunk)
      const masked = api.mask(key, pos, original)
      assert.deepEqual(output(original), chunk)
      pos = (pos + chunk.length) % 4
      assert.equal(api.position(masked), pos)
      return output(api.output(masked))
    }))
  }
  for (let i = 0; i <= hello.length; i++) {
    const split = b => [b.subarray(0, i), Buffer.alloc(0), b.subarray(i)]
    assert.deepEqual(Buffer.concat([prefix, mask(split(hello), key)]), wire)
    assert.deepEqual(mask(split(wire.subarray(6)), key), hello)
  }
  const large = Buffer.alloc(65537, 0xa5)
  const expected = large.map((v, i) => v ^ [0x89, 0xab, 0xcd, 0xef][i % 4])
  assert.deepEqual(mask([large], 0x89abcdef), expected)

  // Use independent wire headers to test the state carried across frames.
  function start(limit) {
    return api.initial(api.init(limit))
  }
  function step(state, bytes, expected, total, rejected) {
    const result = api.advance(state, api.header(read(bytes)))
    assert.equal(api.event(result), expected)
    if (total !== undefined) assert.equal(api.total(result), total)
    if (rejected !== undefined) assert.equal(api.rejected(result), rejected)
    if (expected >= 0) return api.next(result)
  }
  assert.equal(api.invalid(api.init(-1n)), 1)
  assert.equal(api.event(api.advance(start(1n), api.negative())), -5)
  const idle = start(5n)
  for (const code of [0, 128]) step(idle, [code, 0], -1)
  step(idle, [129, 6], -3, 0n, 6n)
  for (const kind of [1, 2]) {
    const open = step(idle, [kind, 3], kind, 3n)
    for (const code of [1, 2, 129, 130]) step(open, [code, 0], -2)
    const ping = step(open, [137, 125], 137)
    const more = step(ping, [0, 1], kind, 4n)
    const pong = step(more, [138, 0], 138)
    step(pong, [128, 2], -3, 4n, 2n)
    const done = step(pong, [128, 1], kind + 128, 5n)
    step(done, [128, 0], -1)
    step(done, [129, 5], 129, 5n)
    // Reuse the same original state for a different valid sequence.
    step(open, [128, 2], kind + 128, 5n)
    const closed = step(open, [136, 2], 136)
    for (const code of [128, 129, 130, 136, 137, 138]) step(closed, [code, 0], -4)
  }
  const empty = step(start(0n), [1, 0], 1, 0n)
  step(empty, [128, 1], -3, 0n, 1n)
  step(step(empty, [137, 1], 137), [128, 0], 129, 0n)
  const huge = [127, 127, 255, 255, 255, 255, 255, 255, 255]
  const full = step(start(max), [2, ...huge], 2, max)
  step(full, [0, 1], -3, max, 1n)
  step(full, [128, ...huge], -3, max, max)
  step(full, [128, 0], 130, max)

  const initial = api.receiver(12n)
  assert.equal(api.started(api.begin(initial, api['oversized-control'](max))), -8n)
  function begin(s, bytes, expected = -1n) {
    const header = api.header(read(bytes, bytes[1] >= 128))
    const result = api.begin(s, header)
    assert.equal(api.started(result), expected)
    if (expected === -1n) return api.ready(result)
  }
  function feed(s, bytes, kind, expected, left = 0) {
    const result = api.feed(s, input(bytes))
    assert.equal(api.received(result), -1n)
    const c = api.chunk(result)
    assert.equal(api.kind(c), kind)
    assert.equal(api.remaining(c), BigInt(left))
    if (kind === 136) {
      checkClose(api['close-data'](c), ...expected)
    } else if (kind === 0) {
      assert.ok(left > 0)
    } else if (typeof expected === 'string') {
      const text = Array.from({length: api.units(c)}, (_, i) => String.fromCharCode(api['unit-at'](c, i))).join('')
      assert.equal(text, expected)
    } else assert.deepEqual(output(api.contents(c)), Buffer.from(expected))
    return api.resume(c)
  }
  const error = (s, bytes) => api.received(api.feed(s, input(bytes)))
  assert.equal(error(initial, []), -3n)
  begin(initial, [128, 0], -7n)
  begin(initial, [129, 13], -5n)
  const helloFrame = begin(initial, prefix)
  assert.equal(api.finish(helloFrame), -15n)
  for (let split = 0; split < 5; split++) {
    const partial = feed(helloFrame, wire.subarray(6, 6 + split), 1, 'Hello'.slice(0, split), 5 - split)
    begin(partial, [137, 0], BigInt(-15 + split))
    assert.equal(error(partial, wire), -2n)
    const end = feed(partial, wire.subarray(6 + split), 129, 'Hello'.slice(split))
    assert.equal(api.finish(end), -1n)
  }
  // Independent masking with a fresh key on each frame, even across a scalar.
  const scalar = Buffer.from('🙂')
  for (let i = 1; i < scalar.length; i++) {
    const a = [0x11, 0x12, 0x13, 0x14]
    const b = [0x81, 0x82, 0x83, 0x84]
    const first = [65, ...scalar.subarray(0, i)]
    const last = [...scalar.subarray(i), 66]
    const partial = feed(begin(initial, [1, 128 + first.length, ...a]),
      first.map((v, j) => v ^ a[j]), 1, 'A')
    assert.equal(api.finish(partial), -4n)
    const ping = feed(begin(partial, [137, 129, 1, 2, 3, 4]), [254], 137, [255])
    const pong = feed(begin(ping, [138, 128, ...a]), [], 138, [])
    const pending = begin(pong, [128, 128 + last.length, ...b])
    assert.equal(error(pending, [b[0]]), 1n)
    assert.equal(error(begin(pong, [128, 128, ...b]), []), 1n)
    const done = feed(pending, last.map((v, j) => v ^ b[j]), 129, '🙂B')
    assert.equal(error(begin(done, [129, 1]), [255]), 0n)
    assert.equal(api.finish(done), -1n)
  }
  const part = feed(begin(initial, [2, 1]), [255], 2, [255])
  begin(part, [128, 12], -5n)
  const binary = feed(begin(part, [128, 2]), [0], 2, [0], 1)
  const done = feed(binary, [128], 130, [128])
  const emptyText = feed(begin(done, [129, 0]), [], 129, '')
  const emptyBinary = feed(begin(emptyText, [130, 0]), [], 130, [])
  const closed = feed(begin(emptyBinary, [136, 0]), [], 136, [0])
  begin(closed, [129, 0], -6n)
  assert.equal(api.finish(closed), -1n)
  assert.equal(error(begin(initial, [129, 4]), [65, 66, 0xf0, 0x9f]), 2n)
  const big = begin(api.receiver(max), [130, ...huge])
  feed(big, [7], 2, [7], max - 1n)

  function checkClose(result, code, reason) {
    assert.equal(api['close-code'](result), code)
    if (code > 0) {
      const value = api['close-reason'](result)
      const decoded = Array.from({length: api['reason-size'](value)}, (_, i) =>
        String.fromCharCode(api['reason-unit'](value, i))).join('')
      assert.equal(decoded, reason)
    }
  }
  const pack = foreignText(work)
  const writeClose = (code, reason) => api['close-write'](code, pack(reason))
  const readClose = bytes => api['close-read'](input(bytes))
  function validClose(code, reason) {
    const expected = Buffer.concat([Buffer.of(code >>> 8, code & 255), Buffer.from(reason)])
    const result = writeClose(code, reason)
    assert.equal(api['close-result'](result), 0)
    assert.deepEqual(output(api['encoded-close'](result)), expected)
    checkClose(readClose(expected), code, reason)
    return expected
  }
  assert.deepEqual(output(api['empty-close']()), Buffer.alloc(0))
  checkClose(readClose([]), 0)
  checkClose(readClose([3]), -2)
  checkClose(readClose(Buffer.alloc(126)), -2)
  for (const code of [1000, 1001, 1002, 1003, 1007, 1008, 1009, 1010, 1011, 1012, 1013, 1014, 3000, 3999, 4000, 4999]) {
    validClose(code, '')
  }
  for (const code of [-1, 0, 999, 1004, 1005, 1006, 1015, 1016, 2000, 2999, 5000, 65535, 66536]) {
    assert.equal(api['close-result'](writeClose(code, '')), -1)
    if (code >= 0 && code <= 65535) checkClose(readClose([code >>> 8, code & 255]), -1)
  }
  validClose(1000, 'a'.repeat(123))
  const longest = validClose(4000, '€'.repeat(41))
  let reading = begin(initial, [136, 125])
  for (let i = 0; i < longest.length - 1; i++) {
    reading = feed(reading, [longest[i]], 0, null, longest.length - i - 1)
  }
  feed(reading, [longest.at(-1)], 136, [4000, '€'.repeat(41)])
  assert.equal(api['close-result'](writeClose(1000, 'a'.repeat(124))), -3)
  assert.equal(api['close-result'](writeClose(1000, '🙂'.repeat(31))), -3)
  assert.equal(api['close-result'](writeClose(1000, 'a\ud800')), -201)
  checkClose(readClose([3, 232, 65, 0xf0, 0x9f]), -103)
  checkClose(readClose([3, 232, 0xff]), -102)
  const body = validClose(1000, 'bye 🙂')
  const closeKey = [0xaf, 0x20, 0x80, 0x01]
  const masked = body.map((v, i) => v ^ closeKey[i % 4])
  const closing = begin(initial, [136, 128 + body.length, ...closeKey])
  for (let i = 0; i < body.length; i++) {
    const pending = feed(closing, masked.subarray(0, i), 0, null, body.length - i)
    const end = feed(pending, masked.subarray(i), 136, [1000, 'bye 🙂'])
    assert.equal(api.finish(end), -1n)
    begin(end, [137, 0], -6n)
  }
  const short = feed(begin(initial, [136, 3]), [3], 0, null, 2)
  assert.equal(error(short, [232, 255]), -1102n)
  assert.equal(error(short, [237, 65]), -1001n)
  feed(short, [232, 65], 136, [1000, 'A'])
  for (const opcode of [137, 138]) {
    const partial = feed(begin(initial, [opcode, 3]), [1, 2], 0, null, 1)
    feed(partial, [3], opcode, [1, 2, 3])
    feed(partial, [4], opcode, [1, 2, 4])
  }

  const request = 0, peer = 1, sent = 2, failed = 3, eof = 4, timeout = 5
  function change(state, event, code = 0, action = 0, status = -1, stop = false) {
    const step = api.transition(api.change(state, event, code))
    assert.equal(api.stop(step), Number(stop))
    assert.equal(api.action(step), action)
    assert.equal(api.peer(step), status)
    if (action === 1) {
      const expected = code === 0 || (event === peer && code === 1010) ? [] :
        [code >>> 8, code & 255, ...(event === request ? [120] : [])]
      assert.deepEqual(output(api['send-body'](step)), Buffer.from(expected))
    }
    return api['closing-next'](step)
  }
  for (const server of [true, false]) {
    const open = api.connection(server)
    assert.equal(api['rejected-code'](api.change(open, request, 1005)), 1005)
    if (server) assert.equal(api['rejected-code'](api.change(open, request, 1010)), 1010)
    change(open, eof, 0, 4, -1, true)
    const local = change(open, request, 1000, 1, -1, true)
    change(local, request, 1001)
    change(local, failed, 0, 3)
    change(local, timeout, 0, 5)
    const waiting = change(local, sent)
    change(waiting, sent)
    change(waiting, eof, 0, 4)
    change(waiting, timeout, 0, 5)
    for (const code of [0, 1001, 1010]) {
      const incoming = change(open, peer, code, 1, -1, true)
      const simultaneous = change(local, peer, code)
      const both = [change(waiting, peer, code, server ? 2 : 0, server ? code : -1)]
      for (const pending of [incoming, simultaneous]) {
        const same = change(change(pending, peer, 1003), request, 1000)
        change(same, failed, 0, 3, code)
        change(same, eof, 0, 4, code)
        change(same, timeout, 0, 5, code)
        both.push(change(same, sent, 0, server ? 2 : 0, server ? code : -1))
      }
      for (const state of both) {
        for (const last of [eof, timeout]) {
          const released = change(state, last, 0, server ? 0 : 2, server ? -1 : code)
          for (const event of [request, peer, sent, failed, eof, timeout]) change(released, event)
        }
      }
    }
  }
}

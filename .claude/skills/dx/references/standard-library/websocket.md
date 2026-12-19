# WebSocket frames and closing handshake

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Glossary](../../../../../docs/glossary.md)

Import `std/websocket :as ws`.
Call `(ws/read-header (variant ws/Role Server) data (i64/from-i32 65536))` to inspect the start of a `byte-array/T` buffer at a server accepting frames up to 64 KiB.
The role names the receiver.
A server requires a masked frame and a client requires an unmasked frame.

Match the returned `(result/T ws/Header ws/HeaderError)` as follows.

- `(Ok h)` gives `size` in bytes (i32), `length` in payload bytes (i64), `final` (bool), `opcode` and `mask`.
  The payload starts at `size`.
  It can be absent, partial or followed by more frames.
  A present mask holds the four key bytes as an i32 in network order, including when all four bytes are zero.
- `(Err (Incomplete n))` means the next parsing step needs n bytes total from the frame start.
  Retain the prefix and retry.
  A header occupies at most 14 bytes.
- `(Err (InvalidLimit))` means the caller supplied a negative limit.
  `(Err (TooLarge length))` reports a declared length above the limit, even before a masking key arrives.
  Check this limit before reserving space for a payload.

The reader follows [RFC 6455 §5](https://www.rfc-editor.org/rfc/rfc6455.html#section-5) with no extensions.
Opcodes are `Continuation`, `Text`, `Binary`, `Close`, `Ping` and `Pong`.
Wire errors are `ReservedBits`, `UnknownOpcode code`, `WrongMask`, `FragmentedControl`, `OversizedControl`, `InvalidCloseLength` (one byte), `InvalidLength` (high bit set) and `NonMinimalLength`.
The reader leaves the input untouched.
It checks one header only.
Use `ws/advance` to check continuation ordering.
Text validity and the close handshake require further processing.

## Writing and masking frames

`(ws/write-header sender final opcode length)` returns `(result/T byte-array/T ws/HeaderError)`.
Supply `(variant ws/Sender FromServer)` for unmasked output or `(variant ws/Sender FromClient key)` for masked output.
The client adapter supplies a fresh unpredictable i32 key for each frame as required by [RFC 6455 §5.3](https://www.rfc-editor.org/rfc/rfc6455.html#section-5.3).
The codec has no randomness or I/O imports.

The writer returns just the header, using the shortest length encoding.
The i64 length counts payload bytes.
Negative lengths yield `InvalidLength`.
Both directions reject fragmented or oversized control frames and a one-byte Close payload.

For masked frames, start at position zero.
`(ws/mask-chunk key position chunk)` returns a `ws/Masked` value.
Its `data` field contains fresh bytes and `next` is the next key index modulo four.
Keep the same key and pass `next` to the next chunk of this frame.
Empty chunks preserve the position.
Reset at every frame, including continuations.
The same operation unmasks incoming bytes.
Unmasked payloads pass through unchanged.

## Tracking fragmented messages

Use `(ws/messages limit)` once per receiving direction.
It returns `(result/T ws/Messages ws/MessageError)`.
The inclusive i64 limit counts payload bytes across one data message, independently of the per-frame limit passed to `ws/read-header`.
Zero allows empty messages.
A negative limit yields `InvalidMessageLimit`.

Pass each validated header to `(ws/advance state header)`.
On `Ok step`, process `(get step part)` and use `(get step next)` for the next frame.
This operation reads no payload and leaves the previous state intact.

- `(Data kind total final)` preserves `TextMessage` or `BinaryMessage` across continuations.
  The i64 total includes the current frame.
  A final part completes the message and resets the count for the next one.
- `(Control (Ping))` and `(Control (Pong))` preserve the current message and consume none of its allowance.
- `(Control (Close))` discards any pending message and ends this direction.
  Further frames yield `AfterClose`.

For example, a nonfinal text frame of three bytes, a Ping and a final continuation of two bytes produce `(Data (TextMessage) 3 false)`, `(Control (Ping))` and `(Data (TextMessage) 5 true)`.
See [RFC 6455 §5.4](https://www.rfc-editor.org/rfc/rfc6455.html#section-5.4).

`UnexpectedContinuation` means no message was open.
`ExpectedContinuation` rejects a second data message while one is open.
`(MessageTooLarge used length)` reports the prior count and incoming size separately so even a sum beyond signed i64 is representable.
A manually constructed header with a negative length yields `NegativeLength`.
A protocol error should end processing of the offending stream.

## Receiving payload chunks

1. Create a receiver with `(ws/receiver message-limit)`.
   It returns `(result/T ws/Receiver ws/MessageError)`.
   Keep one receiver per direction.
2. Pass each header from `ws/read-header` to `(ws/begin-frame state header)`.
   This checks ordering and cumulative size with `ws/advance`.
   It returns the receiver for the payload or a `ReceiveError`.
3. Call `(ws/receive state bytes)` with at most the remaining bytes in the frame.
   For an empty frame, pass an empty buffer once.
   On `Ok chunk`, carry `(get chunk next)` forward.
   A zero i64 `remaining` means the frame is complete.
   Only then begin another header.
4. At EOF, `(ws/finish state)` checks for an unfinished frame or message.
   This checks framing only.
   A complete close handshake has separate requirements.

For data frames, match `(get chunk payload)` on `(TextChunk text end)` or `(BinaryChunk bytes end)`.
The flag marks the last chunk of the whole message.
A text chunk can be empty while a UTF-8 scalar is pending.
The receiver unmasks before decoding.
Mask position resets for each frame.
Unmasked binary chunks reuse the input buffer.
Clone those bytes before reusing that storage.

For control frames, `PendingControl` means more bytes are needed.
The receiver buffers up to 125 bytes, then delivers exactly one `(PingData bytes)`, `(PongData bytes)` or `(CloseData payload)`.
Ping and Pong leave a partial text scalar intact.
A new header with an oversized control length is rejected by `read-header`.
The receiver also checks this bound for manually constructed headers and reports `OversizedControlPayload`.

The receiver preserves its previous state.
`utf8/clone` makes an independent decoder snapshot so even a failed decode cannot change an earlier receiver.
Errors include `(Order error)`, `ExpectedHeader`, `(IncompleteFrame remaining)`, `IncompleteMessage`, `(ExcessPayload remaining supplied)` and `(InvalidText offset)`.
The text offset is the zero-based i64 byte index of the invalid or truncated scalar in the message.
Discard the message on error, including previously emitted text.

## Close payloads

Call `(ws/read-close data)` with a complete unmasked Close body, excluding the header.
It returns `(result/T ws/ClosePayload ws/CloseError)`.
Match `NoStatus` for an empty body or `(Status code reason)` for a two-byte big-endian code and a possibly empty UTF-8 reason.
For example, bytes `03 e8` mean `(Status 1000 "")`.
An empty body has a different meaning.
When using `ws/receive`, the receiver does this decoding and wraps any error in `(InvalidClose error)`.

`(ws/write-close (variant ws/ClosePayload Status 1000 "done"))` returns the unmasked bytes in `Ok`.
Use the resulting byte count with `ws/write-header` and apply the client mask if needed.
`(variant ws/ClosePayload NoStatus)` encodes as zero bytes.
A reason may occupy at most 123 UTF-8 bytes.
The writer rejects oversized reasons without truncation.

The base codec accepts 1000–1003, 1007–1014 and 3000–4999.
The last range includes application and private codes.
The codec does not check ownership of individual registrations or endpoint-specific policy.
It excludes reserved local indicators such as 1005, 1006 and 1015.
See [RFC 6455 §5.5.1](https://www.rfc-editor.org/rfc/rfc6455.html#section-5.5.1), [§7.4](https://www.rfc-editor.org/rfc/rfc6455.html#section-7.4) and the [IANA registry](https://www.iana.org/assignments/websocket/websocket.xhtml#close-code-number).

Errors are `(BadSize bytes)` for one byte or over 125, `(BadCode code)`, `(BadUtf8 byte-offset)` measured from the start of the Close body including the code, `(BadText unit-offset)` measured in UTF-16 units of a malformed host-supplied reason and `ReasonTooLong`.
Use the closing handshake below to coordinate replies and transport shutdown.

## Closing handshake

Use `(ws/closing role)` once per open connection.
Call `(ws/close-step state event)` for each event and carry the returned step's `next` state forward.
The result is `(result/T ws/CloseStep ws/CloseError)`.
A rejected local payload leaves the current state usable.
The transition performs no I/O.

- Send `RequestClose payload` to initiate shutdown.
  Supply `PeerClose payload` only after receiving a validated `CloseData`.
  A peer-first reply echoes the status code without its reason.
  For no status or client-only code 1010 the reply is empty.
  A server cannot request code 1010.
- When `stop-writes` is true, stop accepting application data.
  A `SendClose bytes` action supplies the unmasked body.
  Build the header, mask for a client and report `CloseSent` only after writing the whole frame.
  Report `SendFailed` on failure.
  Repeated requests and simultaneous peer shutdown cannot produce a second send.
- The adapter supplies `Eof` and `Timeout`.
  Once both Close frames are confirmed the server releases immediately.
  The client waits for EOF or its shutdown deadline and then releases.
  Both cases yield `Release (Complete peer)`.
  Before both frames are confirmed, transport loss, failed send and deadline expiry produce `Release (Aborted failure peer-option)`.
  The failure is `UnexpectedEof`, `WriteFailed` or `TimedOut`.
  The first received status is preserved, including an explicit `NoStatus`.
- On `Release`, dispose of transport resources once.
  Later events yield `NoAction`.
  Adapters own deadlines and cancellation.
  See [RFC 6455 §5.5.1](https://www.rfc-editor.org/rfc/rfc6455.html#section-5.5.1).

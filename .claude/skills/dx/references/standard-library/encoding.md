# Base64, source maps, LEB128 and UTF-8

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Glossary](../../../../../docs/glossary.md)

`base64/maybe-digit` takes one UTF-16 code unit and returns its value from 0 through 63 in `Some`, or `None` for padding or any other character outside the alphabet.
Use `base64/digit-or` to supply an integer fallback when reading many digits.
The [source map decoder](../../../../../std/source-map.dx) uses −1 so that a valid zero stays distinct from an invalid digit.

`base64/encode` converts `byte-array/T` to text using the standard alphabet with `+` and `/`.
It pads the final group with `=` as needed and adds no line breaks.
For a byte destination, reserve `(base64/encoded-length data)` bytes and call `(base64/encode-into data out offset)`.
It writes the same ASCII digits and padding, trapping before the first write if the offset is negative or the complete range does not fit.
The size calculation traps if the encoded length exceeds the signed i32 range.
`base64/decode` returns `(result/T byte-array/T base64/Error)`.
It requires canonical padding and rejects whitespace, the URL-safe alphabet and nonzero unused bits.

```dx
(import std/base64)
(import std/utf8)

(test "Base64 digit zero stays distinct from padding"
  (and
    (= (base64/digit-or (text/code-unit-at "A" 0) -1) 0)
    (= (base64/digit-or (text/code-unit-at "=" 0) -1) -1)))

(test "Base64 fills a quoted field"
  (let/* [
    (data (byte-array/literal 0 255))
    (out (byte-array/repeat 34 (+ 2 (base64/encoded-length data))))
    (_ (base64/encode-into data out 1))]
    (match (utf8/decode out)
      ((Ok field) (text/= field "\"AP8=\""))
      (_ false))))

(test "binary data survives Base64"
  (let encoded (base64/encode (byte-array/literal 0 255))
    (and (text/= encoded "AP8=")
      (match (base64/decode encoded)
        ((Ok data) (and (= (byte-array/get data 0) 0) (= (byte-array/get data 1) 255)))
        ((Err _) false)))))
```

Errors carry a zero-based `i64/T` offset in UTF-16 code units from the start of the input.
`InvalidCharacter` points to an unknown digit.
`InvalidPadding` points to a misplaced `=`, a missing second `=` replaced by another character, or the first character after padding.
`UnexpectedEnd` gives the input length when another character was required.
`NonzeroBits` points to the digit containing bits that padding would discard.

To encode a stream, create a `base64/encoder`, concatenate the text returned by each `base64/encode-chunk` call and append `base64/finish-encode`.
The encoder copies up to two pending bytes so callers can reuse the input buffer.
Finishing pads the final group and resets the encoder.

```dx
(import std/base64)

(test "Base64 padding waits for the final chunk"
  (let state (base64/encoder)
    (and (text/= (base64/encode-chunk state (byte-array/literal 102)) "")
      (text/= (base64/encode-chunk state (byte-array/literal 111 111 98)) "Zm9v")
      (text/= (base64/finish-encode state) "Yg=="))))
```

For incremental decoding, pass each piece of text to `base64/decode-chunk` with the same `base64/decoder`.
The decoder holds at most one incomplete group, even when the two padding characters arrive separately.
Empty chunks are allowed.
Call `base64/finish-decode` at end of input to check for an incomplete group.
Success resets the state and offset for another stream.

Each successful chunk returns the bytes from complete groups.
On failure, `base64/ChunkError` contains the `error` and a `prefix` of complete groups from that call.
Earlier chunks are never repeated.
Further calls return the original error with an empty prefix.
Create a new decoder after a failure.

```dx
(import std/base64)

(test "two padding characters can arrive separately"
  (let d (base64/decoder)
    (and
      (match (base64/decode-chunk d "Zg=")
        ((Ok data) (= (byte-array/length data) 0))
        (_ false))
      (match (base64/decode-chunk d "=")
        ((Ok data) (= (byte-array/get data 0) 102))
        (_ false))
      (match (base64/finish-decode d) ((Ok _) true) (_ false)))))
```

See the [stdin command](https://github.com/dialect-x/app/blob/main/app/base64.dx).
Run `tests/run-wasm.sh base64` to compare against an independent implementation and `tests/commands.sh formats` for the script and compiled command.

## Wasm source map segments

Import [std/source-map](../../../../../std/source-map.dx) to build the `mappings` field of a Wasm source map.
Start with `source-map/create`.
Pass absolute positions to `try-map` in nondecreasing order of byte offset from the start of the module.
The other three numbers are the index in the map’s `sources` array, the line and the UTF-16 column.
All start at zero.

```dx
(import std/source-map :as sm)
(import std/result)

(test "map bytes 16 through 19 to the start of the second line"
  (let m (sm/create)
    (and
      (result/is-ok (sm/try-map m 16 0 1 0))
      (result/is-ok (sm/try-unmap m 20))
      (text/= (sm/mappings m) "gBACA,I"))))
```

`try-unmap` begins a gap.
The next mapped segment still encodes its original position relative to the preceding mapped segment.
Both operations return `(result/T unit/T sm/Error)`.
A negative or decreasing byte offset gives `InvalidOffset` with the previous and requested offsets.
Negative source coordinates give `InvalidLocation` with the requested source index, line and column.
Both failures leave the encoder unchanged.

`mappings` returns a text snapshot.
Appending another mapping or gap leaves earlier snapshots unchanged.
For large maps, take the snapshot after the final update so the [encoder](../../../../../bench/workloads.md#source-map-encoding) only copies the digits once.
The [build tool](../../../../../tools/source-map.dx) uses this encoder for [source maps](../commands/wasm.md#source-maps).
The host supplies the source paths and writes the JSON sidecar.

Use `sm/try-decode` to build a reusable `sm/Index` from the mappings string.
`sm/maybe-lookup` returns the source location for a generated byte or `None` when the byte is unmapped.
Use `sm/maybe-segment` to find where the current mapping or gap starts.
It returns the last segment at or before the requested byte, even for a gap.
An empty map or a byte before the first marker gives `None`.
Both functions use binary search on the decoded index.

Use `sm/segments` for a fresh iterator over every decoded `sm/Segment` in order.
Its `offset` is the generated byte position and its `location` is `None` for a gap.
When offsets repeat, only the last segment at that offset affects lookup.
The [call position check](../../../../../bench/position-check.dx) uses `sm/effective-segments` to visit the last segment at each distinct offset, including gaps.

```dx
(import std/source-map :as sm)

(test "look up a byte in a mapped range and the first byte after it"
  (match (sm/try-decode "gBACA,I")
    ((Ok index)
      (and
        (match (sm/maybe-segment index 15) ((None) true) (_ false))
        (match (sm/maybe-segment index 19) ((Some {offset 16}) true) (_ false))
        (match (sm/maybe-lookup index 19)
          ((Some {source 0 line 1 column 0}) true)
          (_ false))
        (match (sm/maybe-lookup index 20) ((None) true) (_ false))
        (match (sm/maybe-segment index 21) ((Some {offset 20 location (None)}) true) (_ false))))
    ((Err _) false)))
```

The decoder accepts the single generated line and one-field or four-field segments that dX emits.
Coordinates range from 0 through 2147483647.
`sm/DecodeError` gives the zero-based UTF-16 offset in the mappings string for a bad digit, incomplete or redundant encoding, overflow, decreasing byte offset or extra field.
Resolve the source index against the sidecar’s `sources` array.
See [the lookup command](../commands/wasm.md#looking-up-a-backtrace).

## LEB128

Import [std/leb128](../../../../../std/leb128.dx).
Each reader takes `data at limit` and returns a result with either a record containing `value` and the next offset `end`, or a `leb128/Error`.
Unsigned values use all bits of the carrier, so `-1` represents the largest unsigned value.
Signed reads extend the sign to 64 bits.

| Reader | Success record | Value | Maximum bytes | Allowed final byte at maximum length |
| --- | --- | --- | --- | --- |
| `read-u32` | `leb128/U32` | `i32/T` | 5 | 0–15 |
| `read-u64` | `leb128/Word64` | `i64/T` | 10 | 0–1 |
| `read-s32` | `leb128/Word64` | `i64/T` | 5 | 0–7 or 120–127 |
| `read-s33` | `leb128/Word64` | `i64/T` | 5 | 0–15 or 112–127 |
| `read-s64` | `leb128/Word64` | `i64/T` | 10 | 0 or 127 |

Reads accept padding within the width.
A continuation bit in the last permitted byte yields `TooLong`.
An invalid terminating byte yields `Overflow`.
Both carry the offending byte's absolute offset.

For each of `u32`, `u64` and `s64`, use the corresponding suffix in these calls.

| Call | Result |
| --- | --- |
| `(leb128/size-u32 value)` | Shortest encoded length. |
| `(leb128/encode-u32 value)` | Fresh `byte-array/T` containing that encoding. |
| `(leb128/write-u32 data at limit value)` | `(result/T i32/T leb128/Error)` containing the next byte offset. A failed write leaves the buffer unchanged. |

Use the signed 64-bit writer for sign-extended s32 and s33 values.
Check the narrower range before writing.
Offsets are absolute and `limit` is exclusive.
Supply `0 <= at <= limit <= (byte-array/length data)`.
A bad range returns `InvalidRange at limit`.
Missing input or output space returns `UnexpectedEnd limit`.

```dx
(import std/leb128)

(test "three-byte integer"
  (let data (leb128/encode-u32 624485)
    (match (leb128/read-u32 data 0 (byte-array/length data))
      ((Ok n) (and (= (get n value) 624485) (= (get n end) 3)))
      (_ false))))
```

See the [consecutive fields example](../../../../../tests/leb128.test.dx) and [independent byte vectors](../../../../../tests/wasm/bytes/variable.dx).

## UTF-8

Import `std/utf8` to convert between UTF-16 text and packed `byte-array/T`.
`(utf8/encoded-length value)` returns `(result/T i64/T i32/T)` without allocating an output buffer.
The byte count can exceed the signed i32 length of a single packed array.
`(utf8/encode value)` returns `(result/T byte-array/T i32/T)` and traps if the byte count exceeds the signed i32 range.
`(utf8/decode data)` returns `(result/T text/T i32/T)`.
`(utf8/scalar-count data)` validates the same bytes and returns `(result/T i32/T i32/T)` without building text.
Use `(utf8/scalar-count-range data start end)` for a half-open byte range.
It reports an invalid bound or the original byte offset of a malformed sequence, even when the range starts in the middle of the buffer.
For example, the UTF-8 encoding of `"a🙂"` contains five bytes and two Unicode scalars.

```dx
(import std/utf8)

(test "UTF-8 byte counts include the full supplementary scalar"
  (match (utf8/encoded-length "a🙂")
    ((Ok bytes) (i64/= bytes (i64/from-i32 5)))
    (_ false)))
```

Use `(utf8/encode-range value start end)` for a half-open range of UTF-16 code units.
It checks `start`, then `end` and then the selected text.
An error reports the invalid bound or the unpaired surrogate's offset in the original string.
For example, a range can skip malformed text outside its bounds but cannot include half of a supplementary scalar.

```dx
(import std/utf8)

(test "encode an interior UTF-16 range"
  (and
    (match (utf8/encode-range "a🙂b" 1 3)
      ((Ok (:bytes 240 159 153 130)) true)
      (_ false))
    (match (utf8/encode-range "a🙂b" 2 3)
      ((Err 2) true)
      (_ false))))
```

Use `(utf8/encode-into value out at)` to append to a packed buffer.
It returns `Ok` with the next byte offset, so the caller can append another string without measuring or copying it first.
Every error leaves the buffer unchanged.
An offset outside zero through the buffer length gives `InvalidOffset`.
An unpaired surrogate gives `InvalidText` with its UTF-16 offset, even if the buffer is short.
For valid text, `ShortBuffer` reports the required byte count as an i64, excluding the starting offset.

```dx
(import std/utf8)

(test "two writes share a buffer and leave the framing bytes alone"
  (let out (byte-array/repeat 255 8)
    (and
      (match (utf8/encode-into "id=" out 1)
        ((Ok next)
          (match (utf8/encode-into "語" out next)
            ((Ok 7) true)
            (_ false)))
        (_ false))
      (match out ((:bytes 255 105 100 61 232 170 158 255) true) (_ false)))))
```

Encoding and measuring text report the zero-based UTF-16 offset of the first unpaired surrogate.
dX text constructors already enforce surrogate pairing, but a Wasm host can supply malformed text.
Strict decoding and counting scalars report the zero-based byte offset of the first malformed sequence, including a truncated final sequence.
Use `utf8/decode-lossy` when replacement characters are acceptable.
It replaces each maximal subpart of a malformed sequence with one U+FFFD and resumes at the next byte.
Both decoders preserve a leading U+FEFF and embedded NULs.

```dx
(import std/text)
(import std/utf8)

(test "lossy decoding keeps the character after a truncated prefix"
  (text/= (utf8/decode-lossy (byte-array/literal 226 130 65)) "�A"))
```

```lisp
(import std/utf8)
(match (utf8/encode "🙂")
  ((Ok data) (byte-array/length data))
  ((Err at) at))
```

This expression returns 4.
Both directions validate and size the result before allocating its storage.
[dX implementation](../../../../../std/utf8.dx)

## Streaming UTF-8

For a caller that feeds buffers directly, see [decoding UTF-8 chunks](../commands/streams.md#decoding-utf-8-chunks).
For [Unicode normalization](unicode.md#unicode-normalization), collect the logical text first because a combining mark can arrive in the next chunk.

Use `(utf8/try-chunks source)` to decode an `(iter/T (result/T byte-array/T E))`.
Empty buffers may appear anywhere, even inside a scalar.
Only iterator exhaustion signals EOF.
For a synchronous reader, `(utf8/read-chunks read)` takes a callback of type `(-> (result/T byte-array/T E))`.
Here an empty successful read signals EOF.
The caller owns and closes the input.

Both return `(iter/T (result/T text/T (utf8/ReadError E)))`.
Construction is lazy.
A pull reads until it has nonempty text, an error or EOF.
A malformed sequence yields any valid prefix first, then one `InvalidUtf8` with the absolute i64 byte offset of the first invalid sequence.
A truncated final scalar reports its starting offset.
A source failure yields `Io` with the original error, even during a split scalar.
After an error or EOF, further pulls return `None` without reading.
See the [stream tests](../../../../../tests/utf8-stream.test.dx).

Use `(utf8/read-lossy-chunks read)` to replace malformed input while reading the same callback.
It returns `(iter/T (result/T text/T E))` and preserves the source error unchanged.
Split scalars decode as if the bytes were supplied together to `utf8/decode-lossy`.
An incomplete final scalar produces one replacement character at EOF.
A source failure ends the stream immediately, including when a scalar is incomplete.
Wrap the chunks in `text/try-lines` to read lines without splitting a scalar or a CRLF pair across buffers.

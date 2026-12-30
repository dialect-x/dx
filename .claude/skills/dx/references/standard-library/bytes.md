# Packed bytes, compression and checksums

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Glossary](../../../../../docs/glossary.md)

Use `byte-array/literal` to allocate a fresh byte buffer from any number of i32 expressions.
Each expression runs once, left to right.

```dx
(test "byte literals keep the low eight bits"
  (let buffer (byte-array/literal 511 256 -128)
    (and (= (byte-array/get buffer 0) 255)
      (= (byte-array/get-signed buffer 0) -1)
      (= (byte-array/get buffer 1) 0)
      (= (byte-array/get-signed buffer 2) -128)
      (= (byte-array/length (byte-array/literal)) 0))))
```

`byte-array/T` is a mutable WasmGC array with one i8 storage element per byte.
`(byte-array/repeat value length)` initializes all elements.
`(byte-array/set data index value)` and `(byte-array/fill data start value count)` store the low eight bits of the i32 value.
`byte-array/get` returns an i32 from 0 to 255 and `byte-array/get-signed` returns an i32 from −128 to 127.
`byte-array/length` counts bytes.
`(byte-array/copy dest to src from count)` permits overlapping ranges.
Invalid primitive accesses trap.
Ordinary `(array/T i32/T)` and `byte-array/T` have separate source and heap types.

Import `std/equal` to compare two mutable byte arrays by their current contents.
`(equal/same left right)` checks the lengths and stops at the first different byte.
Use `(ref/same left right)` to check whether two names refer to the same buffer.

Import `std/byte-array` to find or count a byte without decoding the buffer.
`(byte-array/index-of data value at)` returns the first matching index at or after `at`, which defaults to zero.
A missing byte, a start outside the buffer or a value outside 0 through 255 gives `None`.
`(byte-array/count data value)` compares the unsigned bytes with `value` and returns zero outside 0 through 255.

```dx
(import std/byte-array)

(test "byte search skips a binary prefix and returns an absolute offset"
  (match (byte-array/index-of (byte-array/literal 10 0 255 10) 10 1)
    ((Some i) (= i 3))
    (_ false)))

(test "line feeds in binary data count independently of carriage returns"
  (= (byte-array/count (byte-array/literal 0 10 255 13 10) 10) 2))
```

```lisp
(import std/byte-array)
(let data (byte-array/create 2)
  (do (byte-array/set data 0 255)
    (option/value-or (byte-array/maybe-get data 0) 0)))
```

`(byte-array/of-array items)` copies the low eight bits of each i32 into a fresh buffer.
Later mutations of either input or output are independent.
For checked input, the [UTF-8 decoder](../../../../../tests/fixtures/cli/utf8-decode.dx) uses `command/rest-integers` to reject values outside 0 through 255 before packing.

Use `(byte-array/pack-range-into items start end out at)` to write the low bytes of an integer array directly into an existing buffer.
The source range includes `start` and excludes `end`.
Both ranges are checked before the first write and an invalid range traps.
An empty range can start at the end of either buffer.

```dx
(import std/byte-array)
(import std/equal)

(test "packing a payload preserves its length byte and terminator"
  (let/* [
    (items (array/literal i32/T 42 -1 256 513 99))
    (frame (byte-array/literal 3 0 0 0 10))]
    (do
      (byte-array/pack-range-into items 1 4 frame 1)
      (equal/same frame (byte-array/literal 3 255 0 1 10)))))
```

`byte-array/create` zero-fills the buffer.
`byte-array/maybe-get` returns `None` for an invalid index.
`(byte-array/slice data start end)` copies the half-open range and returns `None` for an invalid range.
`byte-array/clone` copies the whole buffer.
[dX library](../../../../../std/byte-array.dx)

Use the `-le` suffix for little-endian fields or `-be` for big-endian fields in network byte order.
All the following field operations support both suffixes with the same types and bounds checks.

For a GC-backed `byte-array/T` buffer, import `std/byte-array` and call `byte-array/read-u16-le`, `byte-array/read-i16-le`, or `byte-array/read-i32-le` with the buffer and a byte offset.
Each returns `(option/T i32/T)`.
Offsets can be unaligned.
A negative offset or an incomplete field returns `None`.
After checking a complete block, use `byte-array/get-i32-le` or `byte-array/get-i32-be` to read a signed 32-bit word without allocating an option.
These getters accept unaligned offsets and trap if any of the four bytes is out of bounds.
Write a field with `(byte-array/write-i16-le data offset value)` or `(byte-array/write-i32-le data offset value)`.
Both take an i32 value and return a bool.
The 16-bit write stores the low 16 bits, which either 16-bit reader can interpret.
For an eight-byte field, `byte-array/read-i64-le` returns `(option/T i64/T)` and `byte-array/write-i64-le` accepts an i64.
Both preserve all 64 bits.
A write returns `true` when the whole field fits.
On an invalid range it returns `false` and leaves every byte untouched.

## Hexadecimal bytes

Use `hex/encode` for two lowercase digits per byte or pass `:uppercase true`.
The decoder accepts either case and rejects separators, prefixes and whitespace.
Use `(hex/digit-or unit -1)` to read a digit from 0 through 15 with a caller-selected fallback for other inputs.
`hex/maybe-digit` recognizes one ASCII hexadecimal digit by UTF-16 code unit.

`hex/read-u64` reads an unsigned integer from a nonempty run of hexadecimal digits through the end of the string.
The optional `start` is a zero-based UTF-16 offset, so `(hex/read-u64 "0xff" 2)` reads `ff`.
The result carries all 64 bits in an `i64/T`.
A missing or invalid digit gives `Malformed` even if the preceding digits overflow.
A complete value above `ffffffffffffffff` gives `Overflow`.

```dx
(import std/hex)
(import std/text)

(test "hex preserves leading zero bytes"
  (match (hex/decode "000faC")
    ((Ok data) (text/= (hex/encode data :uppercase true) "000FAC"))
    (_ false)))
```

For streams, create a `hex/decoder` and pass it to `hex/decode-chunk` with each piece of text.
The decoder keeps an unmatched high digit and emits complete bytes.
On error the `prefix` field contains the complete bytes from that chunk.
The `error` field identifies the first invalid character by zero-based UTF-16 offset across chunks.
Call `hex/finish-decode` to detect an odd digit count at EOF.
It resets the decoder on success.
A failed decoder retains the error and subsequent chunks yield an empty prefix.

## Checksums and compressed data

Call `crc32/checksum` or `adler32/checksum` for a byte array.
For chunks, pass the previous result to `update`, starting with 0 for IEEE CRC-32 and 1 for Adler-32.
The result holds the unsigned checksum bits in an `i32/T`.
Both modules expose `update-range previous data start end` for a half-open slice and return `None` for invalid bounds.
Use `byte-array/concat chunks :limit n` to join buffers after checking their total length.

```dx
(import std/byte-array)
(import std/crc32)
(import std/deflate)

(test "an empty final block fits a zero-byte budget"
  (match (deflate/decode (byte-array/literal 3 0) 0)
    ((Ok data) (= (crc32/checksum data) 0))
    (_ false)))
```

Use `deflate/encode`, `gzip/encode` or `zlib/encode` with a byte array and a maximum encoded length.
The limit includes headers and checksums.
A negative limit yields `InvalidLimit` and insufficient space yields `OutputLimit`.
The writer chooses between fixed Huffman coding and stored blocks, preferring stored blocks on a tie.
Gzip emits a single member with no filename and a zero timestamp.

```dx
(import std/gzip)

(test "a minimal gzip member fits in twenty bytes"
  (match (gzip/encode (byte-array/literal) 20)
    ((Ok member) (= (byte-array/length member) 20))
    (_ false)))
```

Call `deflate/decode`, `zlib/decode` or `gzip/decode` with compressed bytes and a nonnegative output byte limit.
Each returns a result containing all decoded bytes or a format-specific error.
The limit applies to the combined output of all gzip members.
It bounds the result size, and temporary buffers can require additional memory.
All three reject trailing bytes including padding.

For an embedded raw stream use `deflate/decode-prefix data start end limit`.
Its result contains `data` and the absolute byte offset `next` where the enclosing format resumes.
Use `deflate/decode-range` with the same arguments to require exact consumption.
Both accept `:window` from 1 through 32768 to bound back-reference distances.
The decoder rejects dynamic alphabets declaring reserved distance symbols 30 or 31.
The zlib reader enforces the advertised window and reports `DictionaryRequired` with the dictionary identifier when a preset dictionary is requested.

## ZIP archives

Use `std/zip` for a collection of named byte arrays in memory.
Pass an array of `zip/Entry` values and the maximum archive size to `zip/encode`.
The budget includes both headers for each entry, both copies of its UTF-8 name and the end record.
Output is deterministic in input order with fixed permissions and a timestamp of 1980-01-01 at midnight.
The writer uses raw DEFLATE only when smaller than the source.
Pass `:compress false` to store all bytes directly.

```dx
(import std/zip)

(test "a ZIP keeps the name and bytes of a local document"
  (let files (array/literal _ (new zip/Entry "note/hello.txt" (byte-array/literal 100 88)))
    (match (zip/encode files 256)
      ((Ok archive)
        (match (zip/decode archive 2 :max-entries 1)
          ((Ok (:array {name "note/hello.txt" data (:bytes 100 88)})) true)
          (_ false)))
      (_ false))))
```

Pass the maximum total uncompressed size to `zip/decode`.
The optional `:max-entries` defaults to 4,096 and counts empty directories.
The reader checks the directory, local headers and declared sizes before expanding entries.
It verifies the actual bytes against each length and CRC-32 and returns all entries in central directory order.
The byte limits cover output and separate work buffers require additional memory.
Bound the size of the input separately when reading files or streams.

The supported [ZIP format](https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT) uses a single disk, classic offsets and at most 65,534 entries.
The reader handles stored and DEFLATE data, optional signed or unsigned data descriptors, comments and ordinary extra fields.
Metadata is discarded when reading.
ZIP64, encryption, split archives, executable prefixes and Unix symlink records are unsupported.

Use unique relative paths separated by `/`.
A trailing slash denotes an empty directory entry.
The reader accepts ASCII names and names marked as UTF-8.
The library rejects empty segments, `.`, `..`, backslashes, colons and ASCII control characters.
Names are compared exactly, without case folding or Unicode normalization.
The library performs no filesystem operations.
When mapping names to local files, apply the destination's rules for collisions and links separately.

## SHA-256

`sha256/digest` takes a byte array and returns a new 32-byte digest.
`sha256/hex` hashes the same input and returns 64 lowercase hexadecimal digits.
Both leave the input unchanged.
Encode text explicitly so the digest covers the intended bytes.

```dx
(import std/sha256)
(import std/text)
(import std/utf8)

(test "hash UTF-8 bytes"
  (match (utf8/encode "abc")
    ((Ok bytes)
      (text/= (sha256/hex bytes) "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"))
    (_ false)))
```

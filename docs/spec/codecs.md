# Packed bytes, text and stream I/O

[Specification](../../spec.md) · [Standard library](index.md#standard-library) · [Glossary](../glossary.md)

The [text library](../../std/text.dx) supplies `text/prefix-code-units` for a UTF-16 budget.
It backs up one unit only when the cut would split a surrogate pair.
[Text tests](../../tests/text.test.dx) cover isolated units, complete pairs and both extremes of the signed limit.
The [source proof](../../verify/text-prefix.md) checks bounds and maximality over arbitrary UTF-16 input.

`text/repeat` copies the source’s UTF-16 units in order, including unpaired surrogates.
Zero copies produce empty text and one copy returns the source.
A negative count or a result exceeding 2,147,483,647 units traps before allocation.
The [implementation](../../std/text.dx) doubles the filled prefix of a single buffer and copies only the remaining units on the final step.

The [command library](../../std/cli.dx) reads a UTF-8 [file snapshot](../../.claude/skills/dx/references/commands/streams.md) from one descriptor, returning decoded text and the original bytes for exact comparisons.
The [file tests](../../tests/wasm/scoped-file/reader.dx) vary the sizes of successive reads and check malformed sequences, changed bytes and I/O failures.

[Open file line iterators](../../.claude/skills/dx/references/commands/streams.md) borrow the file and check the handle on each read.
The [paste command](../../tests/fixtures/cli/paste.dx) uses `iter/try-zip-longest` to pair these lines and stops on the first error without waiting for the right stream when the left fails.
Run `tests/commands.sh --native paste lines` for [pipe and file checks](../../tests/commands/paste.sh) including [handle lifetime](../../tests/fixtures/file-lines.dx).

When reading a whole file or standard input, the [command library](../../std/cli.dx) tests groups of 32 bytes with four 64-bit loads.
It widens ASCII runs directly into UTF-16 and feeds mixed regions to the streaming decoder.
An ASCII byte cannot continue a multibyte sequence, so the reader checks for incomplete input before each direct copy.
The decoder's offsets include skipped bytes when reported to callers.
The [input tests](../../tests/wasm/stdin/check.dx) cover every byte lane, shorter suffixes, split UTF-8 sequences and host read errors after skipped blocks.

The [UTF-8 encoder](../../std/utf8.dx) counts complete groups of four ASCII code units at the start of a string.
It validates the rest before allocating the output or writing to a [caller’s buffer](../../.claude/skills/dx/references/standard-library/encoding.md#utf-8).
`utf8/encode-into` checks the destination offset first and the available space last.
It returns the next byte offset on success and leaves the destination unchanged on failure.
An invalid surrogate retains its original UTF-16 offset.
For `utf8/encode-range`, both bounds refer to the original text.
Only the selected half-open range must be well formed, so a surrogate cannot pair with a unit outside the range.
Strict decoding fills a fresh packed UTF-16 buffer after validating the byte range.
`utf8/decode-lossy` emits one U+FFFD for each maximal subpart of an ill-formed sequence as described in [Unicode §3.9.6](https://www.unicode.org/versions/Unicode17.0.0/core-spec/chapter-3/).
Both decoders preserve a leading byte order mark and embedded NULs.
The [stream tests](../../tests/utf8-stream.test.dx) check original error offsets and independence from the input bytes.

The [ASCII helpers](../../std/ascii.dx) trim space and codes 9 through 13 at either or both ends of text.
Trimming and letter case conversion preserve all non-ASCII UTF-16 units, including unpaired surrogates from a host.
The Unicode table generator and documentation tools share the same trimming rules.

[Text joins and builder snapshots](../../std/text.dx) copy fragments directly into packed UTF-16 storage.
Splits, replacements, line readers and indentation preserve unpaired units from host text.
An empty separator keeps each valid surrogate pair together.
The [text tests](../../tests/text.test.dx) exercise isolated units and surrogate pairs formed across chunk boundaries.
`text/slice-code-units` preserves every selected unit even when a boundary splits a surrogate pair.
The checked primitives `text/slice` and `text/from-code-units` still require valid UTF-16.

The [text module](../../std/text.dx) uses `text/format` for both signed integer widths.
Conversions and `Display` share the emitter’s packed decimal writer.
[Decimal tests](../../tests/decimal.test.dx) cover the signed limits, powers of ten and generated bit patterns.

[Base64 encoding](../../std/base64.dx) writes ASCII units into a fresh packed array and returns the finished text without copying.
Use `base64/digit-or` for a single code unit with an integer fallback or `base64/maybe-digit` for an optional six-bit value.
Both reject padding and characters outside the standard alphabet.
The resident compiler uses `base64/encoded-length` and `base64/encode-into` to write the padded ASCII field directly into each test, build, module or evaluation reply.
The [Base64 driver](../../tests/wasm/base64/check.dx) compares complete and streamed encodings with an [independent six-bit window](../../tests/wasm/base64/reference.dx).
The [buffer checks](../../tests/wasm/base64/traps.wast) ensure an invalid destination range traps before the first write.
The [stream tests](../../tests/base64.test.dx) check that reusing the input buffer and encoding more chunks leave earlier results intact.

[Streaming UTF-8](../../.claude/skills/dx/references/standard-library/encoding.md#streaming-utf-8) accepts a synchronous read callback or a fallible byte iterator.
The CLI supplies the descriptor read and owns file cleanup.
The decoder preserves source errors and reports an invalid sequence once after any valid prefix.
Run `tests/run-wasm.sh utf8` to check the [streaming decoder](../../tests/wasm/utf8/check.dx) without Node.
The driver checks every first byte and every second byte after a legal multibyte lead against independent byte ranges.
The [exchange checks](../../tests/wasm/utf8/exchange.dx) pass every Unicode scalar between two instances in both directions and compare UTF-8 and UTF-16 digits independently.
A malformed prefix fails immediately even when it is shorter than the indicated sequence length.

[Base64](../../.claude/skills/dx/references/standard-library/encoding.md) supports canonical padded encoding and strict decoding in one call or incrementally.
The [command](https://github.com/dialect-x/app/blob/main/app/base64.dx) encodes stdin without a newline.
Use `-d` for all-or-nothing decoding or `-d --stream` to emit complete groups before the input ends.
Base64 errors carry an absolute UTF-16 offset of type `i64/T`.
Use `finish-encode` and `finish-decode` for the two stream directions.

The [UTF-16 library](../../.claude/skills/dx/references/standard-library/packed.md#utf-16-code-units) validates packed code units before copying a buffer to text or text to a mutable buffer.
It reports unpaired surrogates in original slot coordinates.
`utf16/is-well-formed` checks text without allocating and returns false for any unpaired surrogate.
The [byte stream decoder](../../.claude/skills/dx/references/standard-library/packed.md#utf-16-bytes-and-streams) accepts either byte order and reports absolute byte offsets across chunk boundaries.

Run `tests/run-wasm.sh packed-refs` to check text and byte storage against [independently declared packed arrays](../../tests/wasm/packed-refs/host.wast).
The [dX checks](../../tests/wasm/packed-refs/check.dx) distinguish element width and mutability even on empty arrays and compare reference identity after indirect calls and exception handling.

The [16-bit array library](../../.claude/skills/dx/references/standard-library/packed.md#packed-16-bit-arrays) supports checked reads, independent clones and checked slices in slot units.
One import alias covers the type, built-in operations and library functions.

## Command streams

The [CLI library](../../std/cli.dx) lends a `Writer` for standard output through `cli/stdout`.
The [copy command](../../tests/fixtures/cli/copy.dx) uses the same streaming loop for a file and standard output and exits with the first I/O error.
The [writer tests](../../tests/wasm/scoped-file/writer.dx) exercise partial writes, invalid counts and reuse after a failed write.

The [CLI byte reader](../../std/cli.dx) combines short reads in a scratch page before copying complete pages into the result.
A whole-stream read of oversized stdin consumes one byte beyond the limit and leaves all later bytes for the next read.
The [stream tests](../../tests/wasm/stdin/check.dx) cover partial words, page boundaries, exact limits and failures after complete pages.
The [dX host](../../tests/wasm/stdin/host.dx) supplies only the reads allowed for each cursor step and verifies output bytes, buffer capacities and descriptor lifetimes.
Run `tests/run-wasm.sh stdin` to exercise both file and standard input paths without Node.

Run `tests/run-wasm.sh directory` to check [paged directory reads](../../tests/wasm/directory/check.dx) and [path metadata](../../tests/wasm/directory/stat.dx) through the same [WASI adapter](../../tests/wasm/wasi.wast).
The host splits the last entry at every byte, checks the full 64-bit resume cookie and verifies that a larger buffer retries the same entry.
The metadata check writes the result before reading the path to detect overlapping buffers.

The [CLI byte writer](../../std/cli.dx) fills the first scratch page before writing the next slice.
It retries only the unwritten suffix and reports a host error on invalid progress.
The [file tests](../../tests/wasm/scoped-file/writer.dx) exercise short writes, partial failures and path restoration during replacement.

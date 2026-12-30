# Checksums and compression

[Specification](../../spec.md) · [Standard library](index.md#standard-library) · [Glossary](../glossary.md)

The [DEFLATE decoder](../../std/deflate.dx) builds its fixed Huffman table with two array fills.
[Boundary checks](../../tests/deflate.test.dx) exercise all four ranges of literal and length symbols and [recovery tests](../../tests/gc-recovery.mjs) round-trip the decoder and its output limit.

The [binary library guide](../../.claude/skills/dx/references/standard-library/bytes.md#checksums-and-compressed-data) covers incremental IEEE CRC-32 and Adler-32, bounded raw DEFLATE and the gzip and zlib wrappers.
The raw DEFLATE reader supports stored, fixed and dynamic blocks.
The writer searches up to eight candidates per position in a 32 KiB window and emits a fixed Huffman block when it beats stored blocks.
It splits stored blocks at 65,535 bytes.
The gzip and zlib writers produce deterministic output and include framing in the byte limit.
Gzip validates optional header checksums, member lengths and CRC-32 across concatenated members.
Zlib checks the advertised window and Adler-32 and reports unsupported preset dictionaries.
Run the [application compression checks](https://github.com/dialect-x/app/blob/main/tests/compression.sh) to compare generated streams, check limits and verify that invalid input produces no partial output.

[ZIP archives](../../.claude/skills/dx/references/standard-library/bytes.md#zip-archives) use named byte arrays and a separate limit for the number of entries.
The reader checks local records, central directory entries and optional trailing descriptors before decompressing any file.
The deterministic writer stores each file directly or uses a smaller raw DEFLATE representation.
Run `./dx test tests/zip-read.test.dx tests/zip-write.test.dx` to check both directions and their byte limits.

# Packed arrays, host transfers and traversal

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Glossary](../../../../../docs/glossary.md)

Import `std/transfer` and write `(export "memory" (memory transfer/page))` to share one fixed 64 KiB page with the host.
Transfers start at byte zero in the page.
The offset and count refer to elements of the dX buffer.
Copy the data out before reusing the page.

Use `transfer/byte-buffer` and `transfer/read-bytes` to receive up to 65,536 bytes per page.
Use `transfer/word-buffer` and `transfer/read-words` for up to 16,384 signed 32-bit words in little-endian order.
Use `transfer/read-units` to receive up to 32,768 little-endian UTF-16 units into a `u16-array/T`.
For output, pair `transfer/byte-count` with `transfer/write-bytes` or `transfer/unit-count` with `transfer/write-text`.
Text uses little-endian UTF-16 and a page holds up to 32,768 code units, including a possible trailing high surrogate.

For a complete text input, allocate `transfer/text-buffer` with its total length in UTF-16 code units.
Call `transfer/read-text` for each page and then `transfer/seal-text` to share the packed storage as text without copying.
Sealing preserves unpaired surrogates and makes later writes through the input handle trap.
Call `(utf16/is-well-formed source)` after sealing so a pair can span two pages.

## Packed 16-bit arrays

Use `u16-array/T` for mutable 16-bit slots in the self-hosted compiler.
Import `std/u16-array` for the library helpers.
An alias such as `(import std/u16-array :as units)` names both the library and its built-in operations.
The built-in operations also work directly under `u16-array` without an import.
Construct an array with `(units/literal 1 65535)` or `(units/repeat 0 count)`.
Read with `units/get` for zero extension or `units/get-signed` for sign extension to `i32/T`.
Both operations read the same bits.

`units/set` and `units/fill` store the low 16 bits.
`units/length` counts slots and `units/copy` supports overlapping ranges of the same storage width.
For `(units/from-data segment offset count)` and `(units/init-data segment target start offset count)`, the segment offset counts bytes while the target index and count refer to 16-bit slots.
Data is little-endian.

For mutable buffers, `units/maybe-get` returns an unsigned value in `Some` or `None` for an invalid index.
Use `(units/clone xs)` for an independent copy of the whole buffer.
Use `(units/slice xs start end)` for an optional copy of the half-open range of slots from `start` to `end`.
Equal bounds within the buffer or at its end give an empty buffer.
Negative, reversed or past-end bounds give `None`.

The checker distinguishes arrays from text.
[Wasm casts](../wasm-interop/references.md#packed-references-across-modules) see the same layout for both.
See the [packed array tests](../../../../../tests/standalone/u16-array.test.dx) for examples.

## UTF-16 code units

Import `std/utf16` to convert between text and mutable `u16-array/T` buffers.
The [UTF-16 tests](../../../../../tests/standalone/utf16.test.dx) cover valid pairs, isolated surrogates and independent copies.
For a [decoder test](../../../../../verify/hex.test.dx) that must supply any code unit, use `(ref/cast text/T (u16-array/literal unit))` in the fixture.
`text/from-code-units` would trap on an isolated surrogate before calling the decoder.

Use `utf16/is-well-formed` when you only need to know whether text contains an unpaired surrogate.
It scans without allocating and accepts empty text.

```dx
(import std/text)
(import std/utf16)

(test "a code unit slice can split a valid pair"
  (and
    (utf16/is-well-formed "a🙂")
    (! (utf16/is-well-formed (text/slice-code-units "a🙂" 0 2)))
    (! (utf16/is-well-formed (text/slice-code-units "a🙂" 2 3)))))
```

- `utf16/encode` returns a fresh buffer of code units.
- `utf16/decode` returns a text snapshot of the whole buffer.
- `utf16/decode-range` reads a half-open slot range.
- `utf16/scalar-count` counts Unicode scalars without copying the buffer.

These four operations return a result with the first unpaired surrogate’s zero-based slot index on failure.
For an error offset in text, call `(utf16/scalar-count (ref/cast u16-array/T source))`.
For a range, invalid bounds take precedence and the first invalid bound is returned.
Indices refer to the original buffer, even when a pair straddles a range boundary.
An empty range succeeds anywhere within the bounds.
A leading U+FEFF is a character like any other.
Use [raw 16-bit arrays](#packed-16-bit-arrays) for data that may contain arbitrary bit patterns.

## UTF-16 bytes and streams

Pass `(variant utf16/Order Little)` or `(variant utf16/Order Big)` to select byte order.
Neither operation inserts, strips or interprets a byte-order mark.

- `(utf16/encode-bytes value order)` returns bytes or the first code unit index that cannot be encoded.
- `(utf16/decode-bytes data order)` returns text or the byte offset of the first malformed or incomplete sequence.

Use `(utf16/decoder order)` for a stream and call `(utf16/decode-chunk decoder chunk)` for each fragment.
A successful call returns complete scalars and retains at most a high surrogate and one byte.
The decoder never retains the caller’s buffer.
An empty fragment leaves the decoder unchanged.
Use `utf16/clone` to branch from a partial input.

On failure, `ChunkError.prefix` contains the valid text from that call and `ChunkError.offset` is the absolute 64-bit byte offset of the malformed sequence.
Further calls return the same error offset with an empty prefix.
Call `utf16/finish` after the last chunk to detect a dangling byte or high surrogate.

## Immutable packed arrays

Use `immutable-byte-array/T` for immutable 8-bit slots or `immutable-u16-array/T` for immutable 16-bit slots.
Both intrinsic namespaces provide `literal`, `repeat`, `from-data`, `length`, `get` and `get-signed`.
Import one with `(import std/immutable-byte-array :as octets)` or use the full name.
A literal accepts up to 10,000 elements.
For larger inputs use a passive data segment.

The ordinary `byte-array` and `u16-array` read operations also accept immutable inputs of the same width.
For example, `(byte-array/get-signed (immutable-byte-array/literal 255) 0)` returns `-1`.
Use `byte-array/copy` or `u16-array/copy` to copy slots into a mutable destination of the same width.
A reference cast cannot make immutable slots writable.
See the [cast and copy tests](../../../../../tests/standalone/immutable-packed-array.test.dx).

## Array traversal

Use `(array/map items transform)` for a fresh array of transformed values.
Use `(array/map-indexed items transform)` when each call also needs the element’s original position.
The callback receives the zero-based index before the element.
Both operations read each slot just before the call, so later reads see writes to those slots.
The [source map reader](../../../../../tools/source-map.dx) uses `map-indexed` to keep frame numbers when several requests have the same offset.

`(array/filter items keep)` returns a fresh array of the elements for which `keep` returns true.
It preserves order, duplicate elements and reference identity.
The predicate runs once per slot from left to right.
It sees changes to later slots.
`(array/filter-indexed items keep)` also passes the original zero-based index before the element.
Use `iter/filter` when consumption should be lazy.

Use `(array/partition items keep)` when you need both sides of a filter.
The first array holds matches and the second holds the remaining elements, each in input order.
The predicate runs once per element and sees writes to later slots.
Both arrays have fresh slots even when one side is empty.

```dx
(import std/array)

(test "separate failing status codes without losing their order"
  (let [failed passed] (array/partition (array/literal _ 200 503 404 204) (lambda [code] (>= code 400)))
    (and
      (match failed ((:array 503 404) true) (_ false))
      (match passed ((:array 200 204) true) (_ false)))))
```

`(array/filter-map items transform)` calls `transform` once per slot in index order.
It collects the contents of `Some` and skips `None` in a single traversal.
All three filters reserve space as they find matches, so a sparse result uses space proportional to the number of retained items.
For example, `(array/filter-map (array/literal _ "42" "?" "-7") text/parse-i32)` yields an array containing `42` and `-7`.
Use `iter/filter-map` for a lazy stream.

Use [`array/try-map-indexed`](results.md#collecting-results) to transform each element with its original index and stop at the first error.

Use `array/fold` to visit elements from left to right with `(step accumulator item)`.
Use `array/fold-right` to visit them from right to left with `(step item accumulator)`.
Both read each slot just before the call and return the initial value for an empty array.

To put an array in front of a work list, fold from the right with `list/prepend`.
The first element becomes the next item to process and the original list is shared.

```dx
(import std/array)
(import std/list)

(test "visit imports before the remaining work"
  (let rest (list/prepend "main" (list/empty))
    (match (array/fold-right (array/literal _ "config" "server") rest list/prepend)
      ((Link "config" (Link "server" tail)) (ref/same tail rest))
      (_ false))))
```

Use `array/for-each` for a unit-returning callback and `array/try-for-each` for a callback returning `(result/T unit/T E)`.
Both read slots in ascending order, so a change to a later slot is visible when the traversal reaches it.
`array/try-fold` takes the accumulator first in its callback.
Both fallible operations stop at the first error and return it unchanged.

Use `array/count-if` to count matching elements without building a filtered array.
It reads each slot once in index order and returns zero for an empty array.
For example, `(array/count-if (array/literal _ 1 2 3 2) (lambda [x] (= x 2)))` returns `2`.
Use [`fold/count-if`](folds.md) when the same function accepts several collection types.

`array/any` stops on the first true predicate.
`array/all` stops on the first false predicate.
For empty input they return false and true respectively, without calling the predicate.
See the [traversal tests](../../../../../tests/array-traversal.test.dx) and [array callback inference](../types/callback-choice.md#partially-known-callback-results).

```dx
(import std/array)
(import std/result :as r)

(test "stop at the first negative amount"
  (let total (array/try-fold (array/literal _ 10 -2 -3) 0
    (lambda [sum n]
      (if (< n 0) (raise n) (variant r/T Ok (+ sum n)))))
    (match total ((Err -2) true) (_ false))))
```

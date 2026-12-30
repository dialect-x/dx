# Lookahead and buffered streams

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Glossary](../../../../../docs/glossary.md)

Import `std/lookahead` for single-item lookahead.
`(lookahead/of-iter items)` creates a `(lookahead/T Item)` at the source’s current position.
Its first `peek` pulls from the source and caches the option.
Subsequent peeks return that same option.
`lookahead/next` returns the buffered item once, or pulls one item if needed.
Both operations return `None` after exhaustion.
If the source yields A, B, C, peeking A and then pulling directly from the source yields B to the direct caller.
The next two wrapper reads yield A and C.

Use `(lookahead/take-while cursor accept)` for a lazy iterator over the matching prefix.
Creating it leaves the cursor untouched.
Each pull starts at the shared cursor’s current position.
After the first rejection or end of input, the iterator stays exhausted even if another caller advances the cursor.

Use `(lookahead/skip-while cursor accept)` to consume a matching prefix and return unit.
The predicate runs once per inspected item until it rejects one or the cursor ends.
The first rejected item remains buffered.
For example, `(lookahead/skip-while tokens (lambda [ch] (or (= ch 32) (= ch 9))))` skips spaces and tabs.

Use `(lookahead/next-if cursor predicate)` to consume a matching token.
For example, `(lookahead/next-if tokens (lambda [ch] (and (<= 48 ch) (<= ch 57))))` yields `Some ch` for an ASCII decimal digit.
A comma yields `None` and stays buffered, so the caller can match it with a second predicate.
The predicate runs once per attempt on a present item and never on exhaustion.
If the predicate itself advances the cursor, the outer call preserves the new cursor position.

Use `(iter/range start end)` for a lazy sequence of signed i32 values.
For example, `(array/of-iter (iter/range -2 2))` collects `-2, -1, 0, 1`.
Equal or reversed bounds yield no items.
A cursor stores its current index and exclusive upper bound, so taking a prefix needs constant cursor storage regardless of the interval’s length.

Use `(iter/of-text value)` to visit Unicode scalar values in order.
For example, `"A🙂"` yields 65 and 128578.
A cursor reads one scalar per pull and traps if it reaches an unpaired surrogate in host-supplied text.
For indexed access, `(text/scalar-at value offset)` takes a UTF-16 code-unit offset and returns an option.
A negative or past-end offset, the second half of a surrogate pair, or an unpaired surrogate yields `None`.

`(text/of-iter items)` returns `(result/T text/T i32/T)`.
It accepts scalars from U+0000 through U+10FFFF excluding surrogate values.
A failure consumes the invalid item and returns its zero-based position since collection began.
One supplementary scalar counts as one item.

Use `(iter/of-byte-array data)` to visit packed bytes in index order.
It returns an `(iter/T i32/T)` and reads each byte as an unsigned value from 0 through 255.
Each cursor starts at index zero and shares the underlying storage.
For a byte parser, `(lookahead/of-iter (iter/of-byte-array data))` buffers one byte at a time.
Writing to a slot after a peek leaves the buffered byte intact.

Use `iter/of-vector` to traverse a vector in insertion order.
Each cursor records its own position and the length at creation in constant time and space.
Pulling reads the next item from the vector.
Appends never extend an existing cursor, even if the backing array grows.
Mutations to a shared element are visible through either reference.

```dx
(import std/iter)
(import std/vector)
(import std/equal)

(test "a vector cursor stops at the original length"
  (let/* [
    (xs (vector/of-iter (iter/range 1 4)))
    (items (iter/of-vector xs))]
    (do (vector/push xs 4)
      (equal/same (vector/of-iter items)
        (vector/of-iter (iter/range 1 4))))))
```

Use `(iter/of-array items)` to visit an array in increasing index order.
Each cursor has its own position and reads the current array slot at pull time.
A write to an unread slot is visible on a later pull.

Use `(iter/for-each items visit)` to run a callback of type `(-> Item unit/T)` on each remaining item.
For a callback returning `(result/T unit/T E)`, use `iter/try-for-each`.
It returns `Ok ()` on exhaustion (including an empty cursor) or the first callback error.
The failing item is consumed.
Later items remain available from the cursor.
See the [integer-reading script](../../../../../tests/fixtures/cli/read-integers.dx) for an example using a record as the error type.

Use `(iter/enumerate source)` for an iterator of `(pair/T i32/T Item)`.
The first item pulled through this iterator gets index zero, even if the source has already yielded items.
Each subsequent item advances the index using ordinary i32 addition.
It assigns one index per Unicode scalar when used with `iter/of-text`.
Taking a prefix leaves the rest of the source available.

Use `(iter/zip left right)` for a lazy cursor of pairs or `(iter/zip-with left right combine)` for a cursor of combined values.
Construction leaves both inputs untouched.
Each pull reads left first, then right, and calls `combine` once if both yielded.
If left ends, right stays in place.
If right ends, the last unpaired left value has already been consumed.
Either event exhausts the zipped cursor, so repeated pulls leave the inputs in place.

Use `iter/zip-longest` to keep trailing items when the inputs have different lengths.
Each pair contains two options and has at least one `Some`.
A present item that is itself `None` appears as `Some None`.
The cursor pulls left before right and stops reading each input on its first `None`.

```dx
(import std/array)
(import std/iter)

(test "a missing label leaves the last number in place"
  (let labels (iter/of-array (array/literal _ "first"))
    (match (array/of-iter (iter/zip-longest (iter/range 1 3) labels))
      ((:array [(Some 1) (Some "first")] [(Some 2) (None)]) true)
      (_ false))))
```

Use `iter/try-zip-longest` when both streams yield results with the same error type.
It yields successful pairs of options and stops after the first error.
A left failure leaves the right cursor untouched for that row.
A right failure consumes any left item already pulled for the row.
See the [line joining example](../../../../../docs/guide/filters.md#join-two-inputs-by-line).

`(iter/scan items initial step)` yields the accumulator after each input.
For example, `(iter/scan (iter/range 1 4) 10 (lambda [sum n] (+ sum n)))` yields 11, 13 and 16.
An empty source yields nothing.
Each scan keeps its own accumulator and pulls from the source’s current position.
The callback takes the accumulator first and the input item second.
Their types can differ.

`(iter/fold cursor initial step)` consumes the remaining items from the current position.
The step receives the accumulator followed by the item.
An exhausted cursor returns the initial value.
`(iter/find cursor keep)` returns the first matching item as `Some` and leaves the cursor immediately after it.
An unsuccessful search exhausts the cursor and returns `None`.
`iter/find-index` consumes the same prefix and returns the matching position.
Each call counts from zero at the cursor’s current position with the same i32 addition as `iter/enumerate`.

Use `(iter/any cursor predicate)` to ask whether any remaining item matches and `(iter/all cursor predicate)` to ask whether every remaining item matches.
The predicate runs once per item visited.
For example, on a cursor over `2, 5, 8`, `(iter/any cursor (lambda [x] (> x 3)))` returns `true` after visiting 5.
The next pull yields 8.
An empty cursor gives `false` for `any` and `true` for `all` without calling the predicate.

Use `(iter/try-fold cursor initial step)` when a fold can fail.
The step takes the accumulator and the next item and returns `(result/T Acc E)`.
An empty cursor yields `Ok initial`.
On the first `Err`, the fold returns the error and leaves the cursor immediately after the item that caused it.
A later `iter/next` resumes there.

`(iter/take cursor count)` creates a lazy cursor that yields at most `count` items.
A zero or negative count leaves the source untouched.
`(list/of-iter cursor)` collects the remaining items in pull order.
For example, `(list/of-iter (iter/take cursor 3))` collects up to three items and leaves the next item available from `cursor`.

Both `(iter/map cursor transform)` and `(iter/filter cursor keep)` are lazy.
Constructing either adapter leaves the source untouched.
A pull through a map transforms one available item.
A pull through a filter tests successive items until it finds a match or reaches the end.
The adapters consume the supplied cursor, so direct pulls from it affect what the adapter sees next.

Use `iter/distinct` to keep the first occurrence of each hashable item in source order.
Use `iter/distinct-by` with a key function to keep one item per hashable key.
Both are lazy and retain one key per distinct value encountered so far.
Take care with unbounded inputs because a pull may scan arbitrarily many duplicates.

```dx
(import std/array)
(import std/iter)
(import std/text)

(test "distinct word lengths retain the first word for each length"
  (let words (iter/of-array (array/literal text/T "one" "two" "four" "six"))
    (match (array/of-iter (iter/distinct-by words (lambda [word] (text/code-unit-length word))))
      ((:array "one" "four") true)
      (_ false))))
```

Use `(array/of-iter cursor)` to collect the remaining items into a fresh fixed-length array in pull order.
It consumes the cursor once, including any lazy map or filter, and an exhausted cursor yields an empty array.
For example, `(array/of-iter (iter/take cursor 3))` leaves the fourth item available from the original cursor.

# Text operations and formatting

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Glossary](../../../../../docs/glossary.md)

Use `text/one-edit-apart` for spelling hints.
It accepts exactly one insertion, deletion, substitution or adjacent swap of Unicode scalars.
For example, `(text/one-edit-apart "a🍋b" "ab🍋")` is true.
Equal strings return false and the comparison does no normalization or case folding.
It scans in linear time with constant auxiliary space.

Use `text/levenshtein` for the minimum number of scalar insertions, deletions and substitutions.
For example, `(text/levenshtein "a🍋b" "ab🍋")` returns 2 because swapping two scalars requires two edits.
Equal text returns zero.
For distinct inputs, malformed UTF-16 traps even in a shared prefix or suffix.
The algorithm skips common ends at scalar boundaries and updates up to 64 columns at once.
It stores one row for the shorter remaining span in UTF-16 units, plus a fixed table of masks.
Its worst-case running time grows with the product of the input lengths.

Import `std/text` for `text/Builder`.
Create one with `(text/builder)`, append fragments with `(text/append out fragment)` and call `(text/of-builder out)` for the accumulated immutable text.
Use `(text/builder-length out)` for the UTF-16 code-unit count without taking a snapshot.
Use `(text/builder-prefix out limit)` for a bounded snapshot without joining the full text.
It follows `text/prefix-code-units` across fragment boundaries, including a surrogate pair split between appends.
A snapshot preserves every UTF-16 unit, including an unpaired surrogate at a fragment boundary.
Later appends leave previous snapshots unchanged.
An append that would exceed 2,147,483,647 code units traps before modifying the builder.
Appending empty text has no effect.

JSON-style string literals have source type `text/T`.
Text is immutable.
The compiler stores each distinct live decoded literal once per module instance as a non-null WasmGC reference to a packed i16 array.

`(text/code-unit-length "A🙂")` returns 3.
`(text/code-unit-at "A🙂" 1)` returns 55357, the unsigned value of the leading surrogate.
Indices and results use i32.
Negative and past-end indices trap.
Reader offsets use these same UTF-16 units.

`(text/slice value start end)` copies a half-open range of UTF-16 units.
`(text/from-code-units units start end)` copies the same range from an `(array/T i32/T)` into independent text.
Both trap on invalid bounds or an unpaired surrogate within the selected range.
Before slicing an untrusted fixed-width text field, verify that the cut falls on a scalar boundary.
Test a supplementary character spanning the expected delimiter position.
To test arbitrary stream boundaries, split encoded bytes with `byte-array/slice` and feed them to `utf8/try-chunks`.
Construction also traps on a selected unit outside 0 through 65535.
An empty range yields empty text.
Later writes to the input array leave the text intact.

Use `text/slice-code-units` from `std/text` when a scanner or editor must retain every UTF-16 unit from a host.
It copies the same half-open range as `text/slice` and traps on invalid bounds.
It preserves isolated surrogates and permits either end of the range to cut a pair.
For example, `(text/slice-code-units "A🙂" 1 2)` contains just the leading surrogate.

Use `(text/prefix-code-units source limit)` for the longest prefix within a UTF-16 budget that keeps valid surrogate pairs together.
Isolated units remain intact.
The result is empty for a nonpositive limit.

```console
$ ./dx eval --import std/text '(text/prefix-code-units "A🙂b" 2)'
"A" : text/T
```

To exercise malformed host text directly in dX, use a fresh packed buffer such as `(ref/cast text/T (u16-array/literal 55296))` in a [reader test](../../../../../tests/reader.test.dx).
For host integration tests, pass an unpaired surrogate from a [separate dX module](../../../../../tests/wasm/utf8/exchange.dx) with `(ref/cast text/T (u16-array/literal 55296))`.

Commands can compute a literal's length, an in-bounds read with a literal index and equality between two literals during compilation.
This also works through immutable local aliases and captures.
A dynamic index still reads the actual text.
Invalid indices still trap at runtime.
A [literal text match](../types/match.md) can also omit comparisons.
When no remaining code needs the text, the command omits its data and initialization.

```dx
(test "text operations use UTF-16 code units"
  (let s "A🙂"
    (and (= (text/code-unit-length s) 3)
      (= (text/code-unit-at s 1) 55357)
      (= (text/code-unit-at s 2) 56898)
      (text/= s "A\ud83d\ude42"))))
```

`(text/try-lines chunks)` transforms an `(iter/T (result/T text/T E))` into a lazy cursor of lines with the same error type.
Empty chunks are ignored.
LF, CR and CRLF terminate lines, including when an empty chunk separates CR from LF.
Line readers preserve every other UTF-16 unit, including surrogate pairs split between chunks.
Input errors discard any partial line and terminate the cursor after yielding the original error once.
For stdin, `(cli/stdin-lines)` composes this operation with `cli/stdin-chunks`.

Use `(text/line-end source at)` to find the UTF-16 offset of the next CR or LF at or after `at`.
It returns the code unit length if the rest of the text contains neither.
For `"🙂\r\nx"` the result is 2 from offset 0 and 3 from offset 3.

Use `(text/lines source)` to split text at LF, CRLF or CR.
Each terminator ends one line, including an empty one.
Empty input yields an empty array.
A final unterminated line is included.

Use `(text/dedent source)` to remove the longest exact sequence of leading spaces and tabs common to all nonblank lines.
A tab matches only another tab.
Use `(text/indent source prefix)` to prepend literal text to each nonblank line.
Use `(text/reindent source prefix)` to replace the shared margin in one operation.
All three preserve CR, LF, CRLF and the absence of a final newline.
Lines made entirely of spaces and tabs stay unchanged and do not constrain the common margin.
Other Unicode whitespace counts as content.
The [reindent command](https://github.com/dialect-x/app/blob/main/app/reindent.dx) applies `text/reindent` to UTF-8 stdin.

```dx
(import std/text)

(test "quote a block without losing its relative indentation"
  (text/= (text/reindent "    a\r\n      b\n\n" "> ")
    "> a\r\n>   b\n\n"))
```

Use `(text/scan-to-unit source 61)` to find the first equals sign or return the UTF-16 length if absent.
An optional start includes the unit at that offset, so `(text/scan-to-unit "a=b=c" 61 2)` returns 3.
A negative start or one past the length traps.
The scan compares individual code units, including unpaired surrogates, without retaining general substring search.

Use `(text/scan-back-to-unit source 47 end)` to find the start of the last path component before a UTF-16 boundary.
It returns the offset just after the last slash strictly before `end`, or zero if there is no such slash.
For example, `(text/scan-back-to-unit "a/b/c" 47 3)` returns 2 and `(text/scan-back-to-unit "a/b/c" 47 4)` returns 4.
A negative end or one past the length traps.

Use `(text/split-once source separator)` to obtain an `(option/T (pair/T text/T text/T))`.
A match keeps everything before and after the first separator, including empty fields.
An empty separator matches the start and gives `Some` containing `""` and the whole source.
An absent separator gives `None`.

Use `(text/split source separator)` for a fresh `(array/T text/T)` of fields.
Nonempty separators preserve empty fields and match without overlap.
A single UTF-16 unit uses a direct scan while longer separators share one prefix table across fields.
An empty separator splits by Unicode scalar value and keeps each unpaired surrogate in a separate field.
For example, splitting `"A🙂"` on `""` gives two fields.
Use `(text/repeat source count)` to concatenate copies of one string without building an array of strings.
A zero count returns empty text.
A negative count or a result exceeding 2,147,483,647 UTF-16 code units traps.

Use `(text/join fields separator)` to put a separator between successive fields.
Joining the split fields with the original separator reconstructs the input.
Use `text/join-iter` to consume the remaining fields of a finite iterator.
It keeps nonempty fragments in a builder until it constructs the final text.
Empty fields still count when placing separators.
Literal splitting, replacement and joining preserve the UTF-16 units outside each match, even if a host supplies only half of a surrogate pair as the separator.

```dx
(import std/array)
(import std/iter)
(import std/text)

(test "repeat a label"
  (text/= (text/repeat "🙂." 3) "🙂.🙂.🙂."))

(test "join remaining lines after a header"
  (let lines (iter/of-array (array/literal _ "header" "one" "" "three"))
    (text/= (text/join-iter (iter/skip lines 1) "\n") "one\n\nthree")))
```

Use `(text/replace source search replacement)` to substitute nonoverlapping literal matches from left to right.
An empty search returns the original text and an empty replacement deletes each match.
For example, `(text/replace "aaaaa" "aa" "x")` returns `"xxa"`.
See the [file editing command](../../../../../tests/fixtures/cli/replace.dx) for preview and write modes.

Import `std/text` for `text/starts-with`, `text/ends-with`, `text/contains`, `text/index-of` and `text/last-index-of`.
Each takes the source followed by the search text.
`index-of` returns the first UTF-16 code-unit offset as `Some`, or `None` for a miss.
For `index-of`, an empty search matches at zero.
Comparisons are exact and case-sensitive.
Substring search takes linear time in the combined input length.
For `index-of`, `contains` and `split-once`, longer needles can skip groups of impossible starts and need a prefix table only for overlapping candidates.
For example, `(text/index-of "🙂caaaa!" "aaa")` returns `(Some 3)` because the emoji takes two UTF-16 units and the first match starts just after the `c`.
For the same inputs, `text/last-index-of` returns `(Some 4)` because overlapping matches count.
An empty needle matches at the end for `last-index-of`.

Use `(text/matches-at source literal at)` to check one UTF-16 offset without copying a substring.
For example, `(text/matches-at "🙂caaaa!" "aaa" 4)` returns `true`.
An empty literal matches every offset from zero through the source length.
A negative start or a match that would extend beyond the source returns `false`.

Use `text/index-of-from` to resume a search without copying a suffix.
The start is inclusive and the result is an absolute UTF-16 offset.
For example, `(text/index-of-from "🙂caaaa!" "aaa" :at 4)` returns `(Some 4)`.
An empty needle matches at the supplied offset.
A negative start or one beyond the source length traps.
For a nonempty needle, resume one unit past the last start to include overlaps or advance by the needle length to skip them.

Import `std/text` and use `(text/format "line " line ", column " column)` to assemble one text value.
The form evaluates each argument once, left to right, and renders it before evaluating the next one.
A single text argument passes through directly.
Other values must implement `text/Display`.
With several fragments the compiler validates the combined UTF-16 text and traps on an unpaired surrogate.
A pair split between two fragments is valid.
Use `text/join` or a builder to preserve malformed input while testing a parser.
A missing implementation points at the offending argument.
There is no implicit separator or newline.
`(text/format)` returns empty text.
This is a variadic call form.
Use `text/of` as a unary callback.
The [integer reader](../../../../../tests/fixtures/cli/read-integers.dx) uses formatting for its error messages.

Use `(text/of value)` for display text.
Both integer widths use signed decimal.
Booleans use `"true"` and `"false"`.
A text value passes through directly.
A type can supply its own representation.
For example, after `(struct Count [(value i32/T)])`, define `(fn describe [(n Count)] text/T (text/of (get n value)))` and `(impl text/Display Count (display describe))`.
Then `(text/of (new Count 42))` returns `"42"`.

Unit displays as `()`.
A pair displays as `(Pair 42 true)` when its components are 42 and true.
Both component types must implement `text/Display`.

Import `std/display` to keep different displayable types in one collection.
For example, `(cli/println (array/literal display/T (display/of true) (display/of 42) (display/of "λ")))` prints `[true 42 λ]`.
Packing evaluates the argument once and captures the value.
Each call to `text/of` or `cli/println` renders it again.
A packed mutable record reflects its current fields.
[dX implementation](../../../../../std/display.dx)

Arrays display their elements once each in index order.
For example, `(text/of (array/literal i32/T 3 7))` produces `"[3 7]"`.
Empty arrays display as `[]`, and nested arrays retain each level of brackets.

Lists and vectors display as `(list 1 2)` and `(vector 1 2)`.
Empty values display as `(list)` and `(vector)`.
Each element needs `text/Display` and renders once in order.
If a formatter pushes another element onto the vector, it appears on the next display.

```dx
(import std/list)
(import std/vector)
(import std/text)

(test "display lists inside a vector"
  (let rows ((vector/create (list/T i32/T)))
    (do (vector/push rows (list/prepend 42 (list/empty)))
      (vector/push rows (list/empty))
      (text/= (text/of rows) "(vector (list 42) (list))"))))
```

Optional values display as `None` or `(Some value)`.
Results display as `(Ok value)` or `(Err error)`.
Each payload type must implement `text/Display`.
Display calls the formatter only for the payload present at runtime.
Text payloads appear verbatim, including spaces and newlines.

Use `(text/words source)` to pull tokens separated by ASCII whitespace as an `(iter/T text/Word)`.
Each word has a `value` field containing its text and zero-based `start` and exclusive `end` fields measured in Unicode scalar values from the start of the input.
Each tab counts as one scalar.
An unpaired UTF-16 unit stays in the word and counts as one position.
Adjacent ASCII whitespace produces no empty tokens.
For example, `"🙂  x"` yields spans [0, 1) and [3, 4).
`text/slice` takes UTF-16 offsets, so use the word’s `value` field for its spelling.

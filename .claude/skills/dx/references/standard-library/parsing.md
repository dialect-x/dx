# Trees, parser combinators and S-expressions

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Glossary](../../../../../docs/glossary.md)

For a [directory walk](../commands/directories.md#walking-a-directory), use `directory/walk` with a listing function and optional descent predicate.
Pass that stream to `directory/read-files` to associate each typed read result with its path and retain listing errors.

`(iter/of-tree root children)` returns a lazy preorder traversal.
The callback takes one item and returns a fresh `(iter/T Item)` of its children.
Pulling the root does no expansion.
Each later pull expands the previously yielded node, then takes the next item from the stack of sibling cursors.
Sibling order follows the child iterator.
The traversal keeps one cursor per active level.
Shared nodes are revisited.
Use a graph for cyclic data.

## Typed parser combinators

Import `std/parser` as `p`.
A `(p/T A)` reads text and produces an `A`.
Build a grammar once and reuse it with `p/run`, which requires complete input and returns `(result/T A p/Error)`.
Errors carry a zero-based UTF-16 `offset`, an `expected` label and a `fatal` flag.

Use `p/pair` for unlike fields and destructure the nested result in one lambda.
Use `p/left`, `p/right` and `p/between` to discard punctuation.
Here the key is text, the digit is a Unicode scalar and the marker is optional text.

```dx
(import std/ascii)
(import std/parser :as p)

(struct Field [(key text/T) (value i32/T) (marked bool/T)])

(test "read a marked field"
  (let/* [
    (key (p/take-while1 "key" (lambda [c] (and (>= c 97) (<= c 122)))))
    (value (p/right (p/literal "=") (p/satisfy "digit" ascii/is-digit)))
    (fields (p/pair key (p/pair value (p/optional (p/literal "!")))))
    (field (p/map fields (lambda [[name [digit flag]]]
      (new Field name (- digit 48) (match flag ((Some _) true) (_ false))))))]
    (match (p/run field "size=4!")
      ((Ok {key "size" value 4 marked true}) true)
      (_ false))))
```

Use `p/combine` to pass two results straight to a constructor without building an intermediate pair.
For example, [the tagged tree reader](../../../../../std/sexp.dx) joins a tag and an array of children with `(p/combine (p/right ws tag) (p/many child) (variant/fn T Node))`.
Use `p/recursive` to build a grammar once with a reference to itself or `p/defer` for delayed construction on each visit.
Each use of a recursive reference, deferred parser or dynamically selected parser shares a limit of 128 nested calls.
The guard runs before the next dynamic builder and sequential items reuse the same budget.

Use `p/and-then` when the next parser depends on a value just read.
The callback runs only after success and the selected parser starts at the next unread scalar.
An ordinary failure still allows backtracking to the start of the whole sequence.
Here a colon commits to a payload of the declared length.

```dx
(import std/parser :as p)

(test "two length-prefixed fields"
  (let/* [
    (length (p/left (p/natural 64) (p/literal ":")))
    (field (p/and-then length (lambda [n] (p/commit (p/take n)))))
    (count (p/left (p/natural 8) (p/literal ";")))
    (batch (p/and-then count (lambda [n] (p/repeat field n))))]
    (match (p/run batch "2;1:🍋3:a:b")
      ((Ok (:array "🍋" "a:b")) true)
      (_ false))))
```

`p/natural` reads ASCII decimal digits including leading zeros and fails at the first digit above the inclusive limit, which defaults to 2147483647.
`p/take` counts Unicode scalars, so a supplementary character counts as one even though it advances the UTF-16 offset by two.
`p/repeat` takes an item parser and an exact count and requires each item to consume input.
Both accept zero and avoid preallocating from an untrusted count.
Negative limits and counts are fatal configuration errors.

Use `p/take-bounded` to read adjacent fields without a delimiter.
Both bounds count matching Unicode scalars, including supplementary characters as one each.
The parser stops at the maximum even if more input would match.
If fewer than the minimum match, the error points to the first missing scalar.
Negative or reversed bounds are fatal.

```dx
(import std/ascii)
(import std/parser :as p)
(import std/pair)

(test "separate a two-letter prefix and four decimal digits"
  (let code (p/pair
    (p/take-bounded 2 2 "uppercase letter" (lambda [c] (and (>= c 65) (<= c 90))))
    (p/take-bounded 4 4 "digit" ascii/is-digit))
    (and
      (match (p/run code "AB0012") ((Ok ["AB" "0012"]) true) (_ false))
      (match (p/run code "AB001") ((Err {offset 5 expected "digit" fatal false}) true) (_ false)))))
```

`p/or-else` retries at the original offset and reports the farther failure, favoring the first on ties.
Use `p/commit` around the rest of a production once its opening token has matched.
Fatal failures propagate through alternatives, optional parsing and repetition.
`p/many` and `p/separated` collect homogeneous arrays and reject successful items or separators that consume no input.
A separator requires another item.
`p/peek` checks without consuming, `p/capture` keeps the consumed text and `p/verify` checks the result against a predicate.

Use `p/longest` for overlapping tokens such as `=` and `==`.
It tries both branches at the same offset unless the first fails fatally, so keep callbacks free of side effects.
A fatal error in either branch wins even over a success.
Otherwise the longer success wins, or the farther error if both fail.
Ties favor the first branch.

Use `p/label` to replace a recoverable expectation at the starting offset.
A deeper mismatch keeps its original expectation.
To name a required token, put the label inside `p/commit` so that it takes effect before the failure becomes fatal.

```dx
(import std/parser :as p)

(test "recognize overlapping operators and explain missing ones"
  (let op (p/label (p/longest (p/literal "=") (p/literal "==")) "an assignment or equality operator")
    (and
      (match (p/run op "==") ((Ok "==") true) (_ false))
      (match (p/run op "?")
        ((Err {offset 0 expected "an assignment or equality operator" fatal false}) true)
        (_ false)))))
```

Use `(p/located parser)` to retain the decoded value and its original spelling without copying the input.
The result `(p/Located A)` holds `value`, `start` and `end`.
Offsets count UTF-16 code units from zero and exclude the end position.
Wrapping a lookahead gives an empty range because it consumes nothing.
Putting `p/located` inside `p/peek` instead keeps the range the inner parser would consume.

```dx
(import std/parser :as p)
(import std/text)

(test "keep the numeric value and the original digits"
  (let source "🙂=007"
    (match (p/run (p/right (p/literal "🙂=") (p/located (p/natural))) source)
      ((Ok {value 7 start a end b}) (text/= (text/slice source a b) "007"))
      (_ false))))
```

Wrap an existing scanner with `(p/token "number" json/try-read-number-at)` or `(p/token "string" json/try-read-string-at)`.
A scanner takes the original source and absolute offset and returns either a value paired with the next offset or a failure offset.
The wrapper checks that the scanned span contains complete Unicode scalars.
The JSON scanners start directly on the token and leave whitespace and delimiters to the surrounding grammar.

## S-expression adapters

Import `std/sexp`.
A `sexp/T` is a quoted `(String text)` or a tagged `(Node tag items)` with an array of children.
This data representation deliberately covers a subset of dX syntax.
Use `sexp/try-read` to parse one tree with optional surrounding whitespace and JSON string escapes.
Use `sexp/try-read-many` to parse zero or more whitespace-separated trees in order, including multiline records.
Once a non-whitespace character starts a record, a malformed record fails the entire batch with a fatal error.
Use `sexp/try-read-located` or `sexp/try-read-many-located` for a `(parser/Located sexp/T)` per top-level value.
Each range includes the original quotes or parentheses and excludes surrounding whitespace.
Nested values remain ordinary trees.
A malformed record rejects the batch with an offset into the original input.
Separate each child from the preceding tag or child with whitespace.
The reader accepts up to 128 child edges and reports a `parser/Error` on failure.
Use `sexp/children` for immediate children and `sexp/walk` for preorder.
`sexp/write` returns `(result/T text/T sexp/Error)`.
A tag starts with an ASCII letter or underscore and continues with those characters, digits, hyphens or slashes.
The names true, false and null are reserved.
An invalid tag yields `InvalidTag tag`.
Put external keys and values in string leaves to preserve quoting.

`sexp/of-json` maps a `json/T` to `(result/T sexp/T sexp/Error)`.
Objects preserve member order and duplicates.
Numbers keep their exact token spelling as a quoted leaf.
For example, `{"x":1.0,"x":[null,true]}` becomes `(object (field "x" (number "1.0")) (field "x" (array (nil) (bool "true"))))`.
Both conversion and writing return `TooDeep` if the output tree exceeds depth 128, counting the root at zero and including field nodes and leaves.
The lazy walker itself has no depth limit or cycle detection.

`sexp/json-view` takes JSON text and returns the printed S-expression without a trailing newline.
It returns `(result/T text/T text/T)` with a UTF-16 offset for invalid JSON or a diagnostic if the tree exceeds the depth limit.
The [JSON command](../../../../../tools/json-sexp.dx) and `dx select` share this conversion.

Use `sexp/markdown-view` to [query a Markdown section](../commands/markdown.md).
It nests headings by level and returns the rendered text directly.

Use `sexp/csv-view` to inspect [CSV records](markup.md#csv) with the same [selectors](../commands/search.md#inspecting-data-files).
Each record becomes a row and each field stays text.
The reader can distinguish a blank row from a row with one empty field.

```dx
(import std/sexp)

(test "CSV views keep empty rows distinct from empty fields"
  (match (sexp/csv-view "id\r\n0012\r\n\r\n\"\"")
    ((Ok "(csv (row \"id\") (row \"0012\") (row) (row \"\"))") true)
    (_ false)))
```

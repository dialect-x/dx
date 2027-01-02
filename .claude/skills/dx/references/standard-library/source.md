# Text prefixes, revisions, source positions and comments

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Glossary](../../../../../docs/glossary.md)

Use `std/radix-trie` to find stored keys that start a query, such as routing prefixes or tokens.
For example, a query for `"/api/v2/list"` can match the stored key `"/api/"`.
Use `trie/completions` for the reverse lookup when the user has typed only `"/ap"`.
For a few keys, a linear scan with `text/starts-with` can be faster.

```dx
(import std/iter)
(import std/radix-trie :as trie)

(test "choose the most specific route"
  (let routes (trie/of-iter (iter/of-array (array/literal _ "/" "/api/" "/api/v2/")))
    (and
      (! (trie/contains routes "/api/v2/list"))
      (match (trie/completions routes "/ap" 4)
        ((:array "/api/" "/api/v2/") true)
        (_ false))
      (match (trie/preview routes 2)
        ((:array "/" "/api/") true)
        (_ false))
      (match (trie/maybe-longest-prefix routes "/api/v2/list")
        ((Some "/api/v2/") true)
        (_ false))
      (match (trie/prefixes routes "GET /api/v2/list" :offset 4)
        ((:array "/" "/api/" "/api/v2/") true)
        (_ false))
      (trie/remove routes "/api/v2/")
      (match (trie/maybe-longest-prefix routes "/api/v2/list")
        ((Some "/api/") true)
        (_ false))
      (= (trie/remove-prefix routes "/ap") 1)
      (= (trie/size routes) 1)
      (trie/contains routes "/"))))
```

Start with `trie/create` or consume a stream of keys with `trie/of-iter`.
`trie/insert` mutates the index and returns true only when `trie/size` increases.
`trie/remove` returns true only when it removes an exact key, including the empty key.
Removing `"/api/"` leaves `"/"` and `"/api/v2/"` in the index if they were present.
Use `(trie/remove-prefix routes "/api/")` to remove that key and every route below it.
It returns the number of distinct keys removed.
The prefix may end inside a compressed edge.
An empty prefix clears the whole index, including the empty key.
You can insert a removed key again.
`trie/contains` tests exact membership.
`trie/maybe-shortest-prefix` and `trie/maybe-longest-prefix` return a stored key or `None`.
`trie/prefixes` returns a fresh array ordered from shortest to longest.
The empty key matches every valid starting position, including the end of the query.

All four queries accept an optional zero-based UTF-16 offset.
Matching starts at that position and exact membership checks the whole suffix.
An offset outside the text or inside a surrogate pair produces no match.
Matching is case-sensitive and performs no normalization.
The [lookup benchmark](../../../../../bench/workloads.md#stored-prefix-lookup) compares repeated longest-prefix queries with a linear scan.

Use `(trie/completions routes prefix limit)` to get the first `limit` stored keys that begin with the entire prefix.
The prefix may end inside a compressed edge.
An exact match comes first, followed by its extensions in Unicode scalar order.
An isolated surrogate sorts by its code unit and matches only the same isolated unit.
An empty prefix starts at the root and a nonpositive limit gives an empty array.
Each visited branch scans all its child keys.
For a short result, [partial sorting](ordering.md) selects the earliest branches before descending.

Use `(trie/preview routes limit)` to inspect up to `limit` distinct keys without querying a specific path.
The snapshot lists stored prefixes before their extensions and leaves sibling order unspecified.
It visits at most `max(64, limit)` nodes including the root and bounds each branch scan with `map/preview-values`.
A sparse or deep trie can yield fewer keys or none.
A nonpositive limit gives an empty array.

## Reading source revisions

Use [`reader/read`](../../../../../std/reader.dx) for a single parse.
Use `(reader/read-for-symbol source "name")` for the roots and a `found` flag when one written symbol determines whether to inspect a file further.
A keyword, comment, quoted string or implicit group head does not count as a symbol.
Use `reader/read-filtered` to keep selected forms in closing order while checking the entire input.
Use `reader/read-open-groups` on a source prefix to inspect the groups that still need closing delimiters, innermost first.
Each group ends at the prefix length and contains only completed children, including implicit heads.
A mismatched closer or an unfinished string remains a reader error.
See [signature help](../../../../../docs/spec/editor-reuse.md#signature-help-in-unfinished-calls) for a cursor lookup that uses these groups.
Use `(reader/read-atoms source "0x2a")` for every written occurrence of that exact atom in source order.
It excludes quoted text, comments and alternative spellings such as `42` or `0x2A`.
Use `":x"` to include the written keyword in `(new Box {:x})`.
A search for `"x"` skips the implicit field operands.
For a search within forms named by two atoms, `(reader/read-candidates source "fn" "check" keep)` can skip unrelated groups.
The predicate must still check each candidate because the reader can fall back to a full scan.
Use `reader/snapshot` when editing the same source repeatedly.
Pass `:share-symbols true` on the first snapshot to allow repeated symbols to share values without merging written occurrences.
Pass the last successful snapshot to the next call and inspect the result with `reader/document`.
The document contains the root forms and the written occurrences in closing order, with offsets in UTF-16 code units.
Treat the arrays and all nested forms as read-only because multiple snapshots can share them.
A failed read leaves the old snapshot usable.

Use `reader/reparsed-root before after` to narrow a comparison to one top-level group.
A `Some` result gives its zero-based index.
All other roots have the same spelling and order, though positions can move and the group itself can be unchanged.
This also works across consecutive edits to one group, including branches from the same snapshot.
For `None`, compare the complete documents.

```dx
(import std/reader)

(test "a repaired revision can reuse the last complete parse"
  (match (reader/snapshot "(a)(b)(c)")
    ((Ok old)
      (and
        (match (reader/snapshot "(a)(b (c)" :previous (variant _ Some old))
          ((Err (Unclosed 3 41)) true)
          (_ false))
        (match (reader/snapshot "(a)(d)(c)" :previous (variant _ Some old))
          ((Ok updated)
            (and
              (match (reader/reparsed-root old updated) ((Some 1) true) (_ false))
              (match (get (reader/document updated) written)
                ((:array _ _ {start 4 value (Symbol "d")} _ _ _) true)
                (_ false))))
          (_ false))))
    (_ false)))
```

## Source formatting

Use `formatter/try-format` to normalize a dX source string without file access.
It aligns continuations with the opening line, puts sequential bindings and their body on separate lines and orders declaration modifiers.
It keeps shebangs, comments, strings and existing line endings.
Inserted lines use the first line ending in the source or LF when the source has none.

Use `formatter/try-format-forms` after inserting several declarations on one line.
It starts each adjacent top-level form on a new line when the gap is empty or contains only spaces and tabs.
It keeps commas, comments and existing line breaks between forms.
The default formatter and `dx fmt` leave adjacent forms together.

Use `formatter/format-examples` on [Markdown](markdown.md) to format the bodies of closed `dx` and `lisp` fences.
It accepts incomplete fragments and returns the original string when the formatting is unchanged.
Use `formatter/try-format-file label source` to select Markdown examples for a case-insensitive `.md` suffix and strict dX formatting for all other labels.
The function works entirely on the supplied text.

Use `formatter/try-repair` to insert missing closing delimiters without reformatting.
Use `formatter/try-repair-edits` to get a source-ordered array of `formatter/Insertion` values.
Each value groups the `closers` proposed at one original UTF-16 `offset`.
Use `formatter/try-repair-report` for the text shown by `dx fix --edits`.
Readable input passes through unchanged.
The reader verifies the proposed text before returning it.
Review the [repair rules](../commands/patch.md#repairing-missing-closers) before applying a change.

```dx
(import std/formatter)
(import std/result)
(import std/text)

(test "close an expression before its comment"
  (match (formatter/try-repair "(+ 1 2 ; sum")
    ((Ok source) (text/= source "(+ 1 2) ; sum"))
    (_ false)))

(test "list missing delimiters before a comment"
  (match (formatter/try-repair-edits "(+ 1 (* 2 3 ; total")
    ((Ok (:array {offset 11 closers "))"})) true)
    (_ false)))

(test "format a compact sequential binding"
  (match (formatter/try-format "(let/* [(x 1)] x)")
    ((Ok source) (text/= source "(let/* [\n  (x 1)]\n  x)"))
    (_ false)))

(test "separate declarations and keep nested calls together"
  (match (formatter/try-format-forms "(import std/text)(fn size [] i32/T (text/code-unit-length \"dx\"))")
    ((Ok source) (text/= source "(import std/text)\n(fn size [] i32/T (text/code-unit-length \"dx\"))"))
    (_ false)))
```

An error carries a zero-based UTF-16 `offset` and a `message`.
Use `reader/diagnostic` with the original source to display a file name, line and Unicode scalar column.
Pass `:strict false` to `formatter/try-format` for partial documentation examples that can contain unmatched delimiters.
Formatting checks delimiter balance and quote termination but leaves escape validation and typing to the compiler.

## Planning an import

Use [`import-edit/plan`](../../../../../std/import-edit.dx) to place a file-level import in the original source.
Pass a module path and optionally a local name, as in `(import-edit/plan source "store/price" :alias "p")`.
The result contains `Some` with one insertion, `None` if that binding already exists or an error for invalid input or a name conflict.
Pass `:only-new true` for automatic suggestions to skip a module already imported under another name.
Each insertion records a UTF-16 offset in `at` and the exact `text` to insert there.
Apply it with `(import-edit/insert source edit)` to the same revision.
For several possible paths, use `(import-edit/alternatives source targets)` to parse the file once.
Each result pairs a target with an independent edit against the original source.
Choose one edit and check it before writing.
The planner reads the direct import and namespace headers with `declaration/maybe-import`.
It never opens other files.
Check the revised source against its dependencies before publishing it, as [`dx fix --import`](../commands/patch.md#add-a-checked-import) does.

## Source positions

For one column lookup, `(line-index/column-at source offset)` scans back to the start of the line and returns its one-based Unicode scalar column.
For repeated queries on one text, build an index with `line-index/create` from [`std/line-index`](../../../../../std/line-index.dx).
Use `line-index/size` to count lines, including the empty line after a final line break.
Even empty text has one line.
Use `(line-index/maybe-at index line)` to get the starting UTF-16 offset of a zero-based line or `None` for an out-of-range line.
Both operations take constant time after indexing.
Use `line-index/position` to convert a UTF-16 offset to a one-based line and Unicode scalar column.
Use `line-index/maybe-offset` for the reverse operation.
Use `line-index/utf16-position` for source maps, where lines and columns start at zero and columns count UTF-16 code units.
Use `(line-index/is-editor-boundary source offset)` to check a UTF-16 offset directly without an index.
Use `line-index/maybe-utf16-offset` for editor positions at character boundaries within a line.
It rejects positions inside CRLF or a surrogate pair and columns past the end of the line.
At either [split offset](../../../../../verify/editor-boundary.md#bounded-coordinate-model), converting the diagnostic position back with `line-index/maybe-offset` gives the offset just past both units.
In foreign text each unpaired surrogate occupies one column.

Use `text-change/replace-at` when you already know the absolute UTF-16 offsets.
The start is inclusive and the end is exclusive.
Use the same offset twice to insert text or an empty replacement to delete a range.

```dx
(import std/text-change)

(test "replace both UTF-16 units of the seedling"
  (match (text-change/replace-at "a🌱\r\nb" 1 3 "ok")
    ((Some "aok\r\nb") true)
    (_ false)))
```

The result is `None` for reversed or out-of-bounds offsets, a cut inside a surrogate pair or CRLF or a result longer than 2,147,483,647 units.
An edit can join previously isolated units.
Check subsequent offsets against the new text.

Pass an array of [text changes](../../../../../std/text-change.dx) to `text-change/try-apply` to update a document.
Each `Edit` replaces a half-open range between two zero-based `line-index/Position` values in the current text.
A `Replace` changes the entire document.
For nearby edits in order the scanner can resume at an earlier edit’s start if it is still a valid boundary.
Moving backwards or joining a surrogate pair or CRLF across that start causes a fresh scan.
When successive edits stay inside newly inserted text, dX can apply them there before copying the surrounding document once.
If a join could change a boundary or the range leaves that text, the scanner retries the edit on the complete document.
Edits preserve isolated surrogate units outside the changed range.
When an edit joins two units into a pair, a subsequent edit must leave the pair intact or replace both units together.
The first invalid edit returns its zero-based array index without publishing partial text.
For example, the offset after a single emoji on the second line of `"a\r\n🙂"` is 5.
The diagnostic position is line 2, column 2 and the source map position is line 1, column 2.

## Module comments

Use `comment/maybe-header` from `std/comment` to read a detached [module overview](../language/syntax.md#documentation-comments).
The `markdown` field retains tags, fences and indentation after stripping the marker and one optional space from each comment.
The `end` field points just past the last comment line in UTF-16 units.
Use `comment/maybe-replace-header` to update an existing overview.
It comments every replacement line and preserves the remaining source.
An unchanged body preserves the exact original text.
A missing or attached header returns `None`.

Use `comment/declarations` to get top-level forms in source order.
Use `comment/maybe-declaration-at` with a UTF-16 offset to find a declaration inside an export wrapper or inline namespace.
Each `Declaration` includes its delimiters in the half-open UTF-16 range `[start, end)`.
The optional `leading` and `tail` blocks start on the first semicolon and exclude the last line ending.
The scanner skips quoted delimiters and comments inside forms and stops at malformed top-level input.
Use the compiler to validate syntax.

Use `comment/examples` to locate runnable [documentation examples](../commands/tests.md#testing-source-examples).
Each `Example` holds a half-open range of one-based source lines, excluding the marker and fences.
`comment/maybe-example-source` returns the module with the example bodies exposed at their original columns and line endings normalized to LF.
Pass `:preserve-endings true` when offsets must address the original buffer, including CRLF line breaks.
Pass `:offsets POINTS` to expose the whole suite only when at least one UTF-16 offset is on a marked code line.
It returns `None` for an invalid UTF-16 boundary, an offset outside the examples or a source without marked examples.

Use `comment/fields` with the opening delimiter's UTF-16 offset to inspect the direct children of a grouped form.
Each field spans a single atom, quoted string or nested group.
The source reader skips separators and comments and returns an empty array for a mismatched group or invalid opening offset.
Use `(comment/fields source start :limit 3)` to inspect a function's head, name and parameter list without rescanning the body.
A limited read stops at the last requested child and leaves the suffix unchecked.
Use the default when you need the entire group checked.

Use `comment/for-each-public` to read public signatures in source order without checking types or following imports.
The visitor receives a `Declaration`, the bare name as a `Field` and an array of signature fields.
The fields omit function bodies, opaque layouts, initializers and segment contents.
For `(global (mut count) i32/T 0)`, the name is `count` and the signature fields are `global`, `(mut count)` and `i32/T`.
Filter by name or leading Markdown before formatting.
Pass fields from the same source to `comment/compact-fields` to remove comments and normalize the spacing between tokens.
Add parentheses if you want to display the whole signature.

Pass the opening semicolon's offset to `comment/maybe-replace-block`.
It preserves the exact surrounding text, reuses indentation and keeps each existing line separator.
An unrelated offset or multiline tail replacement returns `None`.
Read fresh ranges after an edit.

```dx
(import std/comment)
(import std/text)

(test "format the public signature of a generic function"
  (let/* [
    (source "(export/fn (copy T) [ (x T) ] T x)")
    (out (text/builder))]
    (do
      (comment/for-each-public source (lambda [_ _ fields]
        (text/append out (text/format "(" (comment/compact-fields source fields) ")"))))
      (text/= (text/of-builder out) "(export/fn (copy T) [(x T)] T)"))))

(test "rewrite a tail note without affecting the form"
  (match (comment/maybe-replace-block "(x) ; Short." 4 "Longer.")
    ((Some "(x) ; Longer.") true)
    (_ false)))
```

The separate [documentation library](https://github.com/dialect-x/pkg/tree/main/stable/tooling/documentation) locates Markdown fences, tags and executable examples.

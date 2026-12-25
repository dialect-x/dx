# Structural queries and selector sessions

[Documentation](../../../../../docs/index.md) · [Commands and scripts](../commands.md) · [Glossary](../../../../../docs/glossary.md)

Import [`std/selector`](../../../../../std/selector.dx) for read-only queries on source text.
Compile a query once with `selector/try-parse`.
For a single query, use `(selector/try-select-source query label source)` to get matching forms in source order.
`selector/maybe-head` returns the written atom at the head of a parenthesized form.
`selector/maybe-name` finds the name after that head, including the first atom of a generic name.
Simple atom and form queries can discard unrelated roots while reading.
A syntax error anywhere in the source still returns a diagnostic.

For multiple queries on plain source, use `selector/try-read` and reuse the document until the source changes.
Use `(selector/source doc)` to get the exact text that the UTF-16 offsets refer to, even after previewing a replacement.
For mixed input or a limited cache, use [prepared inputs](#prepared-inputs).
Queries using `(atom WORD)`, `(text "VALUE")`, `(form HEAD ...)` or [complete forms](select.md) such as `(exact (f x))` with an unquoted head can share a token index.
Text queries use the decoded value, including the empty string.
Use `(text)` to scan for every string regardless of its value.
The same index supports combinations with `any`, `inside`, `child` and `enclosing`.
The first such query scans the document and the second builds the index.
For a cursor position, `(selector/maybe-at doc offset)` returns the innermost written form or `None`.
It searches the sorted end offsets and walks parent links when the cursor falls in a gap.
Use `(selector/path doc offset)` to collect all written ancestors and the innermost form in a fresh array, outermost first.
Both queries skip synthetic reader nodes.
A top-level gap yields an empty path.

```dx
(import std/selector)
(import std/text)

(test "extract a call using its original spelling"
  (let source "(fn f [] i32/T (+ 1 2))"
    (match (selector/try-parse "(form +)")
      ((Err _) false)
      ((Ok query)
        (match (selector/try-select-source query "sample.dx" source)
          ((Ok (:array form)) (text/= (text/slice-code-units source (get form start) (get form end)) "(+ 1 2)"))
          (_ false))))))
```

`selector/try-select` returns unique spans in source order with half-open UTF-16 offsets.
Use `selector/try-select-forms` for the corresponding parsed forms and treat their nested arrays as read-only.
For a batch of inputs, `selector/required-token` gives a literal substring that must occur in each matching document.
An empty token permits every input.
Use `selector/required-tokens` to check both the head and the written name before matching a declaration.
For a parsed request, `selector/required-token-groups` takes its action and returns groups of literal substrings.
When calling `selector/try-select-source` once per file, pass `:single-use true` to `selector/required-token-groups` so a single atom scan can handle misses during validation.
Keep the default for cached inputs.
A short `any` can supply several groups for one selector or edit clause.
For example, `(any (form fn first) (form fn last))` can skip a file containing other functions when neither name occurs.
Use `(selector/may-match groups (lambda [word] (text/contains source word)))` to test those groups against the current source.
When `(selector/prefer-index doc action)` is true, run the structural query on the indexed document without scanning the source for literals.
Skip an input only if every group lacks at least one token.
A positive `:expect` gives an empty group so the reader can report a count mismatch even when nothing matches.
Use `(selector/try-skip-source groups label source)` to check the literals and validate the syntax of a skipped input.
On `(Ok false)`, run the selector to check the source and find matches.
Use `selector/view-kind` to recognize an explicit data file and check its generated S-expression for literals.
The library supports structural selectors and [table queries](search.md).
All three selection functions return `Err` when a table query encounters a missing or ambiguous schema, an unknown field or a malformed row.
File filters remain a command operation.
Run `./dx run tools/select-span.dx '(form fn)' < app/hello.dx` to print one `start:end` pair per match.

For lower-level syntax access, [`reader/read`](../../../../../std/reader.dx) exposes parsed roots and written forms in closing order.
Use the written forms for source tools so bracket sugar introduces no extra tokens.
Use `(reader/read-roots source)` to walk the same top-level forms and their children without storing a second array of written occurrences.
For large sources with repeated names, `:share-symbols true` allows equal symbols to share storage while each occurrence keeps its own form and span.
Use `(reader/read-filtered source keep)` to retain only the written forms that satisfy a predicate.
The predicate sees each completed form in closing order, even if a later form fails to parse.
Treat forms and their nested arrays as read-only.
Use `reader/read-one` to accept at most one root.
It returns `None` for comments and separators alone and reports `ExtraForm` at the start of a second root, even if that form is incomplete.

Use `reader/read-one-document` for the same root limit when you also need written occurrences and their UTF-16 spans.

## Prepared inputs

Import [`std/selector-input`](../../../../../std/selector-input.dx) as `input` to query plain source, [JSON and CSV](search.md#inspecting-data-files) or [Markdown](markdown.md) with one API.
Call `(input/try-prepare path raw :groups groups :room remaining)` with the literal groups for the first request.
An `Ok` result contains the prepared `input`, a `skip` flag for that request only and an optional `units` count.
On a miss, the reader validates the source and defers building a tree until a later query can match.

Call `input/try-select-forms` for a possible match and `input/try-replace-many` for a patch preview.
Selection and preview can still report syntax errors when the input did not fit.
Read match offsets against `input/source` and use `input/position` for one-based lines and scalar columns.
A lowercase `.json`, `.csv` or `.md` suffix selects a read-only rendering.
Its `input/label` ends in `#sexp` and `input/path` keeps the original name.
Pass `:locate-original true` to `input/try-prepare` to index original JSON and CSV positions.
For a selected form, `(input/original-range input form)` returns an optional half-open UTF-16 range in the raw text.
Generated tags have no original range.

Keep the input for later requests only when the path and contents are unchanged and `units` is `Some`.
Pass a negative `:room` to disable retention.
The cache counts UTF-16 units in the raw text and any rendering, including its final newline.
The separate `:limit` counts UTF-8 bytes in the rendering including that newline.
The returned source omits the added newline.

## Selector sessions

Start `./dx select --stdio FILE...` for repeated queries over the same paths.
Send one S-expression per line and read one JSON reply per request.
For example, this batch finds call sites, shows the enclosing functions and previews a rename.

```sh
./dx select --stdio compiler std <<'EOF'
(atom reader/read)
(enclosing (form fn/private) (atom reader/read))
(replace (atom reader/read) reader/parse)
EOF
```

The dX selector keeps each explicitly named directory open until the session ends.
This works with the checkout or a selected compiler without Node.
You can mix directories with individual files and repeat paths in argument order.
Each request reads current file contents and returns one diagnostic without partial matches if any input fails.
The next request can still succeed after an edit.

Use `./dx select --stdio DIR -- PATH ...` to grant the dX command one directory and query paths inside it.
For example, these two lookups share one parsed file.

```sh
printf '%s\n' '(form fn scalar-at)' '(atom high)' | ./dx select --stdio std -- text.dx
```

Each path after `--` must be relative to the grant.
Use `.` to walk the directory and keep the usual [file selection rules](select.md).
The command preserves argument order and repeats, checks each path on each request and skips symlinks encountered in a walk.
An unreadable path or a path naming a final symlink returns `Cannot read PATH`.
A source must contain valid UTF-8.
For individual files, use `./dx select --stdio FILE ...` to avoid granting access to their parent directories.
The launcher takes a fresh private copy of each requested regular file before reading its contents.
A missing file or final symlink produces a diagnostic for that request.
A later request sees a replacement regular file at the same path.
For repeated queries over files in a trusted directory, `--stdio DIR -- PATH ...` avoids these copies.

A successful reply contains `{"ok":true,"matches":[...]}` with the same records as `--json`.
No matches gives an empty array.
An error returns `{"ok":false,"diagnostic":"..."}` without partial matches and leaves the session available for the next query.
Close stdin to exit.
Use one-shot mode for `--write`, `--source`, `--check`, `--forms`, multiline queries or reading source text from `-`.

A session keeps one reader generation.
It enumerates directories and reads selected sources again on each request.
Structural matches and table lookups reuse the same indexed dX document.
A narrow query can validate a source without keeping a syntax tree when a required token is absent.
The first later query that could match builds the tree for reuse.
The session compares all bytes before reusing a validated source or parsed tree.
Unchanged files skip UTF-8 decoding and a same-length edit or a repaired file takes effect immediately.
The cache retains at most 1,024 paths and 8,388,608 UTF-16 code units, counting both input and converted text for JSON, CSV and Markdown views.
Files beyond either limit still participate without evicting earlier entries in the scan.
The reader handles these files as single queries and builds an index only when the query needs one.
A completed scan releases paths that disappeared from its scope.
Restart the process to pick up changes to the compiler or reader.

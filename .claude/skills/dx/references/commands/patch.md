# Applying patches and repairing missing closers

[Documentation](../../../../../docs/index.md) · [Commands and scripts](../commands.md) · [Glossary](../../../../../docs/glossary.md)

```sh
./dx select '(replace (inside (form fn main) (atom cli/println)) cli/eprintln)' app/hello.dx
```

`(replace SELECTOR FORM)` previews a literal substitution for every match.
FORM can be a single atom, string or group.
Use a [rewrite](rewrite.md) to insert the match or any of its children into a template.
`(remove SELECTOR)` deletes the exact span of every match.
A removal leaves surrounding whitespace and comments intact and fails if it would join two tokens or expose a new `#!` header.

```sh
printf '%s\n' '(f x (old 1))' | ./dx select --source '(remove (form old))' -
# (f x )
```

Add `--write` before the query to apply it to one regular file.
The tool rejects overlapping hits, token merges, malformed syntax and writes through links.
It reparses the result before replacing the file.
Outside matched ranges, comments, indentation and line endings stay intact.
Use `--source` with one regular file or `-` to print the entire revised source instead of match records.
The command preserves line endings and adds no final newline.
It cannot be combined with `--write`, `--json`, `--forms` or `--spans`.

Use `--check` with one regular file or stdin to preview only patches that pass type checking.
Add `--write` to apply the checked text atomically.
The compiler checks all edits together under the original file name, so a patch can repair an existing type error.
Add `--workspace DIR` for sibling library dependencies as with `dx check`.
Checked stdin has access to standard imports and needs `--workspace DIR` for local imports.
A type error exits with status 2, writes the diagnostic to stderr and leaves both stdout and the file untouched.
No matches still exit with status 1 without checking the file.
Omit `--check` for data or incomplete programs.
Run `./dx fmt --check FILE` separately to verify formatting.

Group one or more `replace`, `rewrite` or `remove` clauses under `patch` to match every rule against the original document.
This lets you swap tokens without an intermediate name.

```sh
printf '%s\n' '(pair left right)' | ./dx select --json '(patch (replace (atom left) right) (replace (atom right) left))' -
```

Matches appear in source order with original UTF-16 offsets and the replacement for that occurrence.
By default each clause may match any number of forms, including zero.
Add `:expect N` to any edit clause to require exactly `N` distinct matches in the original document.
For example, rename two uses only when the new spelling is absent.

```sh
printf '%s\n' '(pair left left)' | ./dx select --source '(patch (replace (atom left) right :expect 2) (remove (atom right) :expect 0))' -
# (pair right right)
```

The count must be a nonnegative decimal integer that fits in `i32/T`.
A mismatch rejects the entire patch for that document before type checking or writing.
The diagnostic names the one-based edit number, expected count and actual count.
A successful `:expect 0` contributes no edits, so a command with no matches still exits with status 1.
Duplicate or nested targets, invalid forms and token merges reject the entire patch before writing.
Use source selectors with the same file scope for every rule.
Table projections and ordinary source selectors can occur in the same patch.
Use `--stdio` for repeated previews or `--write` with a single regular file for an atomic replacement.

Use `selector/try-replace` for single-form replacements in a dX program.
It takes a compiled query, a document and text containing one form.
It discards comments and whitespace surrounding that form and keeps its exact internal spelling.
The result contains the new `source`, the original `matches` in source order and the exact `replacement` form.
Pass `:limit n` to reject a result longer than `n` UTF-16 units before joining or reparsing the edited text.
The limit also applies to an unchanged document when there are no matches.
The original document remains reusable.
Read the edited text into a new document if a later rule should match the result of an earlier edit.

```dx
(import std/selector)
(import std/result)
(import std/text)

(fn/private rename [(source text/T)] (result/T selector/Patch text/T)
  (let/* [
    (doc (try/result (selector/try-read "sample.dx" source)))
    (query (try/result (selector/try-parse "(inside (form fn f) (atom x))")))]
    (selector/try-replace query doc "value")))

(test "rename written tokens in one function"
  (match (rename "(fn f [(x i32/T)] i32/T x) ; x")
    ((Ok {source updated matches (:array _ _)})
      (text/= updated "(fn f [(value i32/T)] i32/T value) ; x"))
    (_ false)))
```

This edit matches token spelling and does not resolve shadowed bindings.

For simultaneous edits, pass an array of `selector/Rule` values to `selector/try-replace-many`.
Use a `Literal` with the written replacement form or `Remove` to delete matches.
Parse a [rewrite](rewrite.md) with `selector/try-parse-patch` to obtain a `Rewrite` with its compiled template.
The optional `expect` field on a rule takes the required count in named construction.
The result contains the final `source` and an array of `edits` with the original form, trimmed replacement and zero-based rule index.
The optional `:limit` applies to the combined result.

```dx
(import std/selector)
(import std/result)

(fn/private swap [(source text/T)] (result/T selector/Batch text/T) :effects []
  (let/* [
    (doc (try/result (selector/try-read "sample.dx" source)))
    (left (try/result (selector/try-parse "(atom left)")))
    (right (try/result (selector/try-parse "(atom right)")))]
    (selector/try-replace-many
      (array/literal selector/Rule
        (new selector/Rule {query left replacement (variant _ Literal "right") expect 1})
        (new selector/Rule {query right replacement (variant _ Literal "left") expect 1}))
      doc)))

(test "swap two original tokens in one patch"
  (match (swap "(pair left right)")
    ((Ok {source "(pair right left)" edits (:array {rule 0} {rule 1})}) true)
    (_ false)))
```

For an unsaved buffer, call the [JSON-RPC command](../../../../../app/jsonrpc.dx) with `dx/select` and parameters `[selector, source]` or `[[selector1, selector2], source]`.
The latter reads the document once and returns a separate list of spans for every selector.
For example, `[["(path 1)", "(path 3)"], "(f x)"]` returns `[[[0,5],[1,2]],[[0,5],[3,4]]]`.
An invalid query fails the entire request.

Use `dx/replace` with positional strings `[selector, source, replacement]` to preview edits.
It returns `{spans, replacement}` with half-open UTF-16 spans in ascending order and the replacement stripped of surrounding trivia.
Apply those spans in reverse order to the same buffer version.
The service checks syntax without running the supplied code or writing to disk.

Call `dx/patch` with `[expression, source]` to preview a simultaneous patch.
The result contains a table of `replacements` and the `edits` in source order.
Each edit is `[start, end, index]` with an exclusive end and a zero-based replacement index.
The first slot for each rule follows rule order even when the rule has no matches.
A removal or unmatched rewrite contributes an empty string.
Each additional match of a rewrite appends its expanded replacement in source order.
Apply edits right to left and discard a response if the document version changed.
The service accepts up to 32 rules, 1,024 UTF-16 units per selector, 4,096 units for the entire expression and 65,536 total matches.
Both the original and edited documents must fit in 65,536 units.
A malformed patch, overlap or exceeded limit returns `-32602` without partial edits.

Use `selector/try-parse-patch` for the same syntax in a script.
Table queries work on unsaved buffers in `dx/select`, `dx/replace` and `dx/patch`.
These single-document operations reject file scopes.

```dx
(import std/selector)
(import std/result)

(fn/private preview [(expression text/T) (source text/T)] (result/T selector/Batch text/T) :effects []
  (let/* [
    (rules (try/result (selector/try-parse-patch expression)))
    (doc (try/result (selector/try-read "buffer" source)))]
    (selector/try-replace-many rules doc)))

(test "compile an unsaved buffer patch"
  (match (preview "(patch (remove (form debug)) (replace (atom x) y))" "(f x (debug))")
    ((Ok {source "(f y )" edits (:array {rule 1} {rule 0 replacement ""})}) true)
    (_ false)))
```

Use `selector/try-parse-request` to compile the full `dx select` syntax in a tool that handles files.
The returned `selector/Request` has an optional exact basename in `file` and an `action` of `Files`, `Select query` or `Replace rules`.
The parser reads no files.
Apply the filter before loading documents, skip the contents for `Files` and use `selector/try-select-forms` or `selector/try-replace-many` for the other actions.
All clauses in a patch must agree on the file filter.

```dx
(import std/selector)

(test "prepare a rename for matching source files"
  (match (selector/try-parse-request "(replace (inside (file \"item.dx\") (atom old)) fresh)")
    ((Ok {file (Some "item.dx") action (Replace (:array {replacement (Literal "fresh")}))}) true)
    (_ false)))
```

## Repairing missing closers

Use `./dx fix --edits FILE` for a short list of proposed insertions.
The line and Unicode scalar column refer to the original file.
An empty list means the source already parses.
If the repair fails, the command reports the error without printing partial edits.

```sh
printf '%s' '(+ 1 (* 2 3 ; total' | ./dx fix --edits -
```

The result is `<stdin>:1:12: insert '))'`.
`./dx fix FILE` prints the proposed source from [formatter/try-repair](../standard-library/source.md#source-formatting).
The installed command previews regular files and stdin with a bundled dX tool.
A checkout uses the seed by default so a broken compiler entry can itself be repaired.
If the preview command fails to build, the launcher passes the original input to the source reader.
It uses two-space indentation and inserts closing delimiters before a recognized top-level declaration or at EOF, ahead of any trailing comment.
A `test` form at column one with a quoted name on the same line starts a new declaration.
An unquoted argument or a qualified call such as `test/helper` does not establish a boundary.
It leaves readable source alone.
It can also insert a missing `)` immediately before `]` when the last pair in a `let/*` binding list has exactly two children.
It refuses other mismatched closers, unterminated strings and inconsistent indentation.
The reader verifies the proposal but cannot infer the intended expression boundary in general.
Review it before running `./dx fix --write FILE`.
Use `./dx fix -` to read dX from stdin and print the proposal without writing a file.

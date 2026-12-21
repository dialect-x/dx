# Structural edits in dX and JSON-RPC

[Documentation](../../../../../docs/index.md) · [Command index](../commands.md) · [Patch syntax](patch.md) · [Glossary](../../../../../docs/glossary.md)

## Replace one form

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

## Apply a patch

For simultaneous edits, pass an array of `selector/Rule` values to `selector/try-replace-many`.
Use a `Literal` with the written replacement form or `Remove` to delete matches.
Parse a [rewrite or splice](rewrite.md#insert-sibling-forms) with `selector/try-parse-patch` to obtain a `Rewrite` with its compiled template.
The optional `expect` field on a rule takes the required count in named construction.
The result contains the final `source` and an array of `edits` with the original form, rendered replacement and zero-based rule index.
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

## Preview an unsaved buffer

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
A removal, unmatched rewrite or unmatched splice contributes an empty string.
Each additional match of a rewrite or splice appends its expanded replacement in source order.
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

## Compile a file query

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

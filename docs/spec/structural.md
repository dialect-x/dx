# Structural queries and atomic patches

[Specification](../../spec.md) · [Reader and developer tools](index.md#reader-and-developer-tools) · [Glossary](../glossary.md)

Use `(name (form fn))` to query public function name atoms in one pass, including generic declarations.
The outer `name` selector accepts queries that return groups, including enclosing scopes.
It shares name extraction with named form matches and the CLI’s structural metadata.
[Unsaved checker queries](../../tests/check-session.mjs) preserve the original atom offsets and checked patches change only the selected tokens.

A [rewrite range](../../.claude/skills/dx/references/commands/rewrite.md#keep-a-run-of-arguments) copies the original spelling from the first selected child through the last.
The [selector](../../std/selector.dx) resolves both paths against the same parent and checks the copied boundaries in the revised document.
The [editing tests](../../tests/select.mjs) compare single-file and JSON-RPC results for variadic calls.

Resident sessions accept `patch` with one or more `replace`, `rewrite`, `splice` or `remove` clauses on disk or after `check-source JSON`.
Each preview reuses the indexed entry for selection and checks all edits together with the original library resolver.
A preview shares validated source text and parsed imports and uses a separate incremental checking pass.
Only successful replies whose reads all belong to the original snapshot enter the session cache.
New imports are loaded again on every preview until the original graph also watches them.
The response contains the complete revised source on success or a diagnostic on failure.
The original snapshot stays available after either outcome.

Resident checker sessions accept `rename POSITION NAME` on saved and unsaved entries.
By default a successful reply contains the full revised text in `source`.
With `rename --edits POSITION NAME`, the reply contains the [replacement and original spans](../../.claude/skills/dx/references/commands/types.md) in `edits`.
Both forms leave the file and current revision unchanged.
The compiler replays the edit with the prepared graph’s namespace resolver and dependency texts.
Both saved and unsaved previews reject binding capture even if the types agree.

`dx select --source` writes the complete patched text to stdout for a single file or stdin.
It emits nothing on no match or failure and can type-check a revision with `--check` before printing it.
`dx fix -` and `dx fmt -` let a script repair delimiters and format dX without writing intermediate files.
The installed command checks pipe source through repair, rename, patching, formatting and checking.
The [repair pass](../../std/formatter.dx) recognizes a column-one `test` with a quoted name as a new declaration.
The [formatter tests](../../tests/formatter.test.dx) distinguish a named test from an ordinary call and preserve intervening comments.

Use `dx select --check` to validate a structural patch before previewing it or `--check --write` to apply it to one file.
The compiler checks the complete revision under the entry’s own name with its original import resolution.
Use `--workspace DIR` to grant access to sibling libraries.
Add [`--find-library` or `--as-module`](commands.md#finding-the-library-for-a-nested-entry) to use the enclosing library for a named entry.
The original file can contain a type error that the patch repairs.
A failed check produces no edit records and leaves the file unchanged.
Use [`--against ENTRY`](commands.md#checking-a-change-to-an-imported-module) to check a saved caller and `--test SUITE.dx` to run a saved suite before writing a module.
Pass the edited file itself to `--test` to run its proposed tests and examples.
Use `--against-module` and `--test-module` when a caller needs its own library import name.
Repeat the options to check more callers with the same patch.

[Structural queries](../../.claude/skills/dx/references/commands/select.md) accept `any` at one step, including the scope of an enclosing query.
Use `./dx select --forms '(any (form fn/private nested-use) (form fn/private stores-input))' compiler/effect.dx` to inspect related declarations together.
A patch edits each matched span once and semantic queries accept alternatives that all return atoms.
The [selector tests](../../tests/selector.test.dx) compare generated choices with independent queries and exercise deeply nested alternatives.

The CLI uses `selector/try-parse-request` to allow a shared file filter and JSON-RPC uses `selector/try-parse-patch` for a single document.
Editors can send an unsaved buffer to `dx/patch` and replay the returned edits in reverse source order.

[Structural patches](../../.claude/skills/dx/references/commands/patch.md) apply several edits to one original document.
A [rewrite](../../.claude/skills/dx/references/commands/rewrite.md) can reuse the original match and children selected by signed index paths in any order.
The selector library sorts all matches by source offset, rejects overlapping targets and reparses the combined result once.
A rewrite must produce a single form.
A [splice](../../.claude/skills/dx/references/commands/rewrite.md#insert-sibling-forms) inserts the contents of a nonempty bracketed template, including its original separators and comments.
The [patch API](../../.claude/skills/dx/references/commands/patch-api.md) checks the boundaries of each capture and both edges of the replacement.
A splice can lift a captured range of children into the enclosing group.
`dx select` and its resident session preview the same edits in source order.

[`selector/path`](../../.claude/skills/dx/references/commands/selectors.md) and `(path N)` return written forms from the root through the innermost form covering offset N.
Use [`dx select --spans`](../../.claude/skills/dx/references/commands/select.md) to stream compact S-expressions without repeating nested source text.
The [selector tests](../../tests/select.mjs) compare multiple paths in one JSON-RPC request with individual lookups.

[`selector/maybe-at`](../../.claude/skills/dx/references/commands/selectors.md) and the [`(at N)` selector](../../.claude/skills/dx/references/commands/select.md) find the innermost written form at a zero-based UTF-16 offset.
They reuse the closing order of the reader and the document’s parent links.
When a tool already has offsets, `selector/try-at-offsets` builds the same query as a single `at` or an `any` of several `at` patterns.
It requires a nonempty array of nonnegative offsets and copies the input.
A direct choice of points looks up each position in the document index and returns each matched form once in source order.
Point queries compose with structural filters, enclosing queries and patch previews.
Run `./dx test --cases 1000 tests/selector.test.dx` to compare every position in generated documents with a linear scan.

The [enclosing selector](../../.claude/skills/dx/references/commands/select.md) returns the nearest matching group for each occurrence in source order.
It works on declarations, manifest targets and other written forms without resolving symbol identity.

[Selector sessions](../../.claude/skills/dx/references/commands/selectors.md#selector-sessions) reuse the dX reader and unchanged source trees across queries and patch previews.
The [session checks](../../tests/select.mjs) compare fresh and resident results across edits, syntax errors, repairs and removals.

[Structural queries in dX](../../.claude/skills/dx/references/commands/selectors.md) reuse the compiler’s [reader](../../std/reader.dx).
The [selector library](../../std/selector.dx) indexes a document once and returns written source spans for each compiled query.
[Command comparisons](../../tests/select.mjs) check exact ranges against written forms and reconstruct edits from previews.

The standalone command uses the same matcher for source queries, patch previews and replacement targets.
It retains indexed documents in WasmGC across session requests.
[Structural editing](../../.claude/skills/dx/references/commands/patch.md) uses `selector/try-replace-many` to reject overlaps and check the boundaries of each edited range after reparsing.
Use `selector/try-replace-many-detailed` to identify both sites of an overlap without selecting the targets again.
The first conflicting pair follows source order, preserving rule order for duplicate targets.
Each site records the zero-based rule index and a half-open UTF-16 span in the original document.
Pass the document and error to `selector/format-edit-error` for the same diagnostic as `selector/try-replace-many`.
The host handles file filters, permission checks, concurrent edits and atomic file replacement.
The [command checks](../../tests/select.mjs) verify that the complete source transformation passes `:effects []`.

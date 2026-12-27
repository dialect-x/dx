# Reading forms, imports and declarations

[Documentation](../../../../../docs/index.md) · [Compiler testing](../migration.md) · [Glossary](../../../../../docs/glossary.md)

When matching checked locals to source, test both construction and destructuring with record shorthand.
A single keyword expands to separate tokens for the field and the local.
Use the original span and spelling to recognize this expansion, then join reads by checked binder identity.
Generated temporaries can share offsets.

For [call snapshots](../../../dx/references/commands/analysis.md#call-snapshots), read `body/Argument.slot` for the destination and `omitted` for provenance.
The argument array preserves evaluation order and appends defaults whose forms belong to the defining file.
Test a named call that reverses two slots and compare omission with explicitly passing the default value.

When joining analysis reports, verify the entry path and revision before resolving any IDs.
Reuse the entry token index so identity checks see the same form objects.
Test with a different revision whose offsets still fit and with two shadowed locals initialized by separate calls to the same function.
Run `./dx test support/flow-lint.test.dx` for both cases.
When resolving an immutable function alias for a call snapshot, use the checked binder token and retain the alias read in the binding report.
Test a captured alias, a shadowed name and a choice with an unknown alternative.
Use a dX script with `./dx run --read-dir` for a command that reads the snapshot and opens source files.
To time an already built command with the same input, pass a private directory to the runtime explicitly.

During [self-hosting](../../../../../spec.md#self-hosting), run `tests/commands.sh span-pages` after scanner or reader changes.
Run `tests/commands.sh range-values` for standalone offsets, values and diagnostics.
Run `tests/commands.sh --compiler FILE.wasm span-corpus` to compare the editing API with the range command.
Both consume the same parser, so keep independent expected spans and values for mixed Unicode, escapes and synthetic heads.
Run `tests/commands.sh --compiler FILE.wasm forms-emission` for the reader, source positions and type parameter identity.
When private scanner signatures or frame types change, update the [reader fixture](../../../../../tests/signatures.mjs) and its direct Wasm calls together.
Check both the written sequence and the expanded tree because one shorthand keyword yields two distinct symbols with the same span.
Compare references directly when an operation must return an existing form or group array.
Use `source-emission` for graph loading, symbol lookup and the generated checker.
Keep compiler and standard library sources fixed during this comparison, including with `--source --quick`.
It compares a captured graph with per-file signatures read later from disk.
If an edit overlapped a mismatch, rerun against one revision before changing expected signatures.
Run `node tests/signatures.mjs --compiler FILE.wasm --reader` for both groups and callbacks.
Compare both views of the [dX reader](../../../../../std/reader.dx).
Use the `written` field of `reader/Document` for child-first spans and check whole top-level forms for expanded trees.
When retiring a host method, trace its callbacks through [the reader module](../../../../../tools/span.dx) and exercise each remaining output mode.
For example, `--forms` receives offset pairs through `reader.ranges` while detailed matches use `reader.hit`.
Testing atoms separately misses context-dependent field shorthand.
Compare numeric bits including signed zero.
Keep synthetic heads out of the range stream.
For malformed input, put a non-BMP character before a bad delimiter to distinguish UTF-16 offsets from scalar diagnostic columns.
Check the failure status and empty stdout as well as the error.

## Imports, dependency graphs and declarations

For a declaration by name, use [dX lookup](../lookup/declarations.md) on stdin or with a local entry and read grant.
Test the source loader with a counting callback, a diamond that closes a cycle and an inline namespace whose imports need a first visit after registration.
Include generic heads and a forward import in a sibling namespace.

For dependency impact, pass the changed namespaces together in one traversal, as in `./dx run --read-dir std compiler/dependency.dx --prefix std --reverse std/json std/csv`.
When a local edit rechecks many declarations, inspect the import cycle with `./dx run --read-dir compiler compiler/dependency.dx --component signature`.
Add `--direct --reverse` to see which direct callers share the cycle and repeat the query after changing imports.
For a known file, pass it directly or scope a directory query with `(inside (file "NAME.dx") SELECTOR)` to skip parsing unrelated files.
See [directory and data queries](../../../dx/references/commands/search.md#directory-and-data-queries).

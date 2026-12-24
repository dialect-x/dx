# Reader output and declaration lookup

[Specification](../../spec.md) · [Reader and developer tools](index.md#reader-and-developer-tools) · [Glossary](../glossary.md)

## Current reader

The [dX reader](../../std/reader.dx) returns a document with two views.
`written` holds one form per source range, children before parents.
`roots` holds the expanded trees.
Brackets introduce `list`.
Braces introduce `map` or `:fields` according to the enclosing expression.
A field pun produces two symbol occurrences sharing the keyword’s span.
Synthetic heads point to the opening delimiter.
Numbers carry both the original lexeme and its binary64 value.
Invalid JSON number spellings such as `01` remain symbols.

Run `./dx run compiler/range.dx < std/reader.dx` to inspect half-open UTF-16 ranges.
Add `--values` after the filename for the expanded tree in parent-first order.
Each JSON row starts with the start offset, end offset and kind.
Groups include the opening code unit and child count.
Numbers include the lexeme and the signed decimal representation of the 64 bits as a string.
Diagnostics count Unicode scalar columns from one and treat CRLF as one line break.

Run `tests/commands.sh range-values` to [check written ranges, expanded forms, numeric bits and diagnostics](../../tests/commands/range-values.sh) without Node.
Run `tests/commands.sh source-ranges` to compare the command with the reader host across repository sources.
Reader acceptance alone does not establish that a program type checks.

## Source modules and lookup

[Module collection](../../compiler/module.dx) separates the entry module and inline namespaces.
Each owns its debug name, explicit export setting, import bindings and declarations.
Repeated imports remain separate occurrences.
Bindings and declarations retain the original reader forms in source order within each collection.

The [declaration index](../../compiler/symbol.dx) keeps a name table for each declaration kind that appears in a scope.
Functions, types, traits, globals, memories, data segments, element segments, tables and tags can all [share one spelling](../../compiler/symbol.test.dx).
The [derived hash](enums.md) of each declaration kind selects its table directly.
A lookup leaves absent tables empty, so queries can reuse a scope from an earlier edit.
The index retains the original name tokens.
[Lookup](../../compiler/lookup.dx) resolves local and alias-qualified names on stdin or in the local import graph.
Only the first slash separates an import alias from its member, so `whole//` names `/` when `whole` is an alias for `std/i32`.
If the prefix is unbound, lookup tries the complete spelling in the local scope.
Pass several names to share a source graph and declaration index.
Answers appear in argument order after every query succeeds.
The [source loader](../../compiler/source.dx) accepts a read callback, tracks each module’s physical source and visits shared dependencies once.
With `--entry` and `--std` it follows standard library imports under the directory grant.
Pass `--library` to the standalone command to resolve imports through `dx.lib` beside the entry file.
See [lookup commands](../../.claude/skills/dx-compiler/references/lookup/declarations.md).

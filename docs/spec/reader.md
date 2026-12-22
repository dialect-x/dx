# Reading and reusing source forms

[Specification](../../spec.md) · [Reader and developer tools](index.md#reader-and-developer-tools) · [Glossary](../glossary.md)

The [source loader](../../compiler/source.dx) resumes a [reader snapshot](../../std/reader.dx) after a complete group in an unchanged prefix.
When one group changes width, the reader checks the entire following text at its new offset.
It reuses the suffix only if exactly one complete group ends at that boundary.
The unchanged first root and root count preserve the context for field shorthand and pipeline stages.

At the same offset the reader can reuse complete forms.
At a different offset it reuses leaf values and rebuilds occurrences in closing order so each parent refers to the new children.
The [reader tests](../../tests/reader.test.dx) check shifted spans, field shorthand and edits where a token, comment or string crosses the boundary.
The [source tests](../../compiler/source.test.dx) check that reused syntax still receives fresh declaration identities after a file changes.

A snapshot records which group it reparsed and the identity of the revision where consecutive edits to that group began.
This identity retains no earlier syntax tree.
The [revision planner](../../compiler/revision.dx) can compare just that group when the checked baseline started the edits or changed the same group from the same starting revision.
A different group, unrelated read or detached root array requires the usual comparison of all forms.
The planner still checks every changed header, import and nested namespace.
The [revision tests](../../compiler/revision.test.dx) compare edits on two branches of a source cache.

The [source reader](../../std/reader.dx) reuses closed group frames during a parse.
The [reader tests](../../tests/reader.test.dx) cover field labels, mismatched closers and source positions after indentation.

The [source loader](../../compiler/source.dx) skips the occurrence index for dependencies in one-shot builds.
For a large dependency it keeps a bounded table of short symbol values for the duration of the read.
A match requires the same spelling in every UTF-16 unit.
Each occurrence keeps its own form and source span.
The compiler also enables symbol sharing on a first snapshot, which indexes written occurrences for editor queries.
The table expires after that parse.
Subsequent edits can still reuse complete forms from the previous snapshot.

For a standard import, `reader/read-for-symbol` can detect the written symbol `compile` while collecting the roots.
The [source loader](../../compiler/source.dx) uses this result to skip searching the syntax of files that have no [build-time expressions](compile.md).
A cache collision cannot supply or erase a hit.
The [reader tests](../../tests/reader.test.dx) cover colliding names, synthetic field labels and malformed input after a match.

The [reader](../../std/reader.dx) scans past an already checked initial character while retaining full validation for UTF-16 surrogate pairs.
[Source tests](../../compiler/source.test.dx) check entry positions and promotion of a cached dependency to the entry file.

The [source reader](../../std/reader.dx) classifies a complete `0x` token with one or more ASCII hexadecimal digits as a number.
It preserves the spelling and unsigned magnitude through `0xffffffff` and reports `HexOverflow` at the token start above that limit.
An invalid digit leaves the whole token a symbol, even after a prefix that would overflow.
The same classification applies to shorthand binding names and validation without a document.

The reader recognizes a lone minus as a symbol and single decimal digits directly.
It reports an unpaired surrogate in an atom at its original offset and shares the JSON scanner for string literals.
An unfinished string still takes precedence over invalid escapes until its closing quote arrives.
The [reader tests](../../tests/reader.test.dx) preserve the original UTF-16 spans around decoded strings.
The [pipeline tests](../../compiler/pipeline.test.dx) check that an escaped surrogate paired with a raw unit in foreign text leaves later error locations intact.
[Position queries](../../compiler/position.dx) reject the boundary inside a surrogate pair and allow either side of an isolated unit.
[Local renames](../../compiler/rename.dx) and [structural edits](../../std/selector.dx) preserve the original UTF-16 units in comments and string spellings.
Clause selectors compare the written strings, so different escapes for the same scalar can match different queries.

The [source reader](../../std/reader.dx) keeps pending children in one growable array.
Each open group remembers its starting index so a closing delimiter can replace just that suffix with the completed group.
The [reader tests](../../tests/reader.test.dx) check child identity across array growth and shorthand fields in nested pipelines.
`reader/read-one` skips collecting the separate list of written occurrences.

The [source cache](../../compiler/source.dx) reuses collected namespaces for identical text at the same path and owner when neither load uses a custom resolver.
A fresh editor check can share declaration scopes for those units under the same entry.
The [revision planner](../../compiler/revision.dx) separately invalidates checked bodies throughout the reverse import closure, including cycles.
The [source](../../compiler/source.test.dx) and [revision tests](../../compiler/revision.test.dx) check changes to owners, resolvers, standard helpers and host permissions.

The self-hosted compiler uses direct loops for lexical lookup, heap layout lookup and hashing the immediate arguments of a type.
The [identity encoder](../../compiler/identity.dx) distinguishes standard owners by their separator and omits the leading `std/` from each such path.
See [nominal record identity](../../verify/abi.md#nominal-record-identity) for the byte format and compatibility with older modules.
The [binary writer](../../compiler/binary.dx) copies callback markers and expands each byte of a public nominal marker into four Wasm parameters.
Modules and commands can number distinct marker chunks locally when their only exports are scalar functions and linear memories.
The generated test table also permits local numbering when its functions have scalar slots and their assigned signatures have no parent or other declared group members.
Source code cannot address this table.
Numeric and boolean failure readers return a scalar tag and two scalar operands.
They permit local numbering unless the resolved signature belongs to a recursive group with other declared members or has a parent.
Text failure readers and their length, code unit and common prefix helpers also permit local numbering when every reference uses the standalone mutable 16-bit array interned for text.
Declared arrays with the same element layout can carry nominal markers and do not qualify by shape alone.
A reader whose signature exposes recursive siblings still keeps full markers, as do user tables.
Local numbering also requires that the module import no globals, tags or tables and pass no references across function imports.
The writer follows each exported alias to its final slot and treats a command’s last export as the scalar entry wrapper.
A local scalar export with an assigned signature permits local numbering when the signature has only scalar slots, no parent, no other declared group members and no reference marker.
Fixed boolean and unit markers do not depend on local type numbers.
Without an assigned signature, a match between the encoded function type and an interned recursive signature keeps full markers.
An unrelated recursive function type can stay private.
An imported scalar function whose resolved type has siblings or a parent keeps full markers because its Wasm identity includes those types.
[Command checks](../../tests/command-reachability.mjs) link callbacks through both direct and nested groups and reject a matching layout from a different owner.
A user-defined scalar signature with no results in a mixed recursion group also keeps the full encoding because it could match a local marker.
[Layout tests](../../compiler/pipeline.test.dx) check that imported specializations with the same shallow hash stay distinct while aliases reuse the original type.

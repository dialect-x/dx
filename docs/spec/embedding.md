# In-memory compiler and transfers

[Specification](../../spec.md) · [Iteration and execution](index.md#iteration-and-execution) · [Glossary](../glossary.md)

An [in-memory compiler](../guide/embedding.md) snapshot reports host access by function name or structural selector.

The in-memory adapter exposes `detailsAtOffsets` and `selectDetails` on both the compiler and its snapshots.
Both use the same dX queries as the CLI and preserve workspace-relative definition paths.
An invalid offset leaves the last successful checking pass intact.

The [in-memory compiler](../../compiler/adapter.dx) exchanges sources, signed offsets and results through one fixed 64 KiB page.
It reads 32,768 UTF-16 units or 16,384 signed offsets per full page.
The [transfer tests](../../tests/in-memory.mjs) split a pair across pages and reject writes through a sealed input handle.
The [binding](../../tools/in-memory.mjs) preserves raw UTF-16 replies and owns the bytes returned from each build.
The adapter retains paths and source text across related snapshots.
A dX caller that constructs text from packed units must leave those units unchanged once it supplies the text.
Rebuild an older adapter with `tools/bootstrap.sh --module OUTPUT.wasm COMMAND.wasm` before using it as a seed.

The in-memory adapter accepts sequential document changes via [snapshot.withChanges](../guide/embedding.md).
The pure [text change API](../../std/text-change.dx) checks each half-open range in the preceding revision using zero-based UTF-16 positions.
For one edit with absolute UTF-16 offsets, use [`text-change/replace-at`](../../.claude/skills/dx/references/standard-library/source.md) without building a line index.
Both forms refuse a cut inside CRLF or a surrogate pair and check the signed length limit before allocating.
Each ranged edit copies the retained prefix, replacement and suffix directly into one packed buffer.
An isolated surrogate from foreign text occupies one column and an edit may join two isolated units into a pair.

Whole replacements reset the document and invalid ranges fail the batch without affecting the previous snapshot.
A snapshot and its descendants share one syntax cache for the last successfully loaded source graph.
Checks and builds reuse parsed documents only when both the path and text agree.
A failed load leaves the last complete graph available for recovery.
Related editor snapshots also share one independently prepared baseline with the same reuse rules as the resident checker.
When the plain source loader retains the entry document and every resolved unit, the [editor](../../compiler/pipeline.dx) can reuse that entire baseline.
This avoids rechecking a program after an edit outside its import graph.
After an undo, a reparsed file can also match the baseline by its path, exact text, namespaces and resolved imports.
The editor keeps only the current independent baseline even when an older revision returns.

Edits to free functions, type aliases, tests, plain record fields and plain enum cases can reuse checked functions outside the changed files and their reverse imports.
Field and case edits require an unchanged written header without generic parameters or modifiers such as `:derive`.
If an affected namespace contains a `wasm/rec` group, a field or case edit requires independent preparation.

The loader keeps each file’s inline namespaces together and the planner compares their declarations in source order.
A single reverse traversal from all edited files visits shared importers once.
The checker compares written forms in order and ignores comments and separators between declarations at file or namespace scope.
A changed declaration count, header, type alias, test, field list or case list requires ordinary checking of the affected units.
So does an edit to a function with an inferred result.
The checker expands packed traits before testing for reuse and builds the final symbol index once on a successful edit.
After a successful recording the editor can retain one summary of changed headers, eligible declaration identities and entry specialization.
This summary can support later isolated checks without becoming a source of checked bodies or emission metadata.

When the same graph returns, the editor still checks exports because a previous cursor query may have skipped them.
A subsequent plain module or cacheable command can request a full recording for the current graph and symbol index.
When a planned edit lacks a current recording or usable prior build, the checker can reuse independent function bodies before or after verifying the edit.
It invalidates changed namespaces and their importers before comparing declaration identities.
The build checks exports, excludes passes with predicted call targets and retains no new baseline above the cache limit.
Replacing the independent snapshot clears the summary.
Plain module builds from related adapter snapshots use the same revision planner with a separate baseline.
The adapter retains one independent successful check without call target predictions.
It separately saves a copy of the last successful plain module and the source graph loaded for that build.
After reading the entry and its dependencies again, the adapter can return a new copy when the paths, imports and text still match.
A failed build leaves the previous result available for a matching request.
Selected exports and commands bypass this result.
A planned edit can reuse standard library bodies reached by that check and type declarations whose import closure is unchanged.
The [module checks](../../compiler/revision.test.dx) compare fresh bytes and diagnostics after changing callback arguments and standard helpers.
The [snapshot benchmark](../../bench/edits.md#in-memory-document-edits) measures a full edit and check with standard imports.
Each ranged edit currently rebuilds the line index for its input.

Each compiler source builds its [line index](../../std/line-index.dx) on demand.
A resident checker reuses the index with the parsed document while the path and text are unchanged.
The same index supplies one-based Unicode scalar positions for diagnostics and zero-based UTF-16 positions for source maps.
The index checks neighboring entries before falling back to binary search for distant positions.
Both coordinate systems use the same row lookup.
Line starts need no column conversion and scalar columns match UTF-16 columns throughout a document with no surrogate pairs.
The [definition benchmark](../../bench/locations.md#batched-definition-locations) checks repeated lookups after a long comment prefix.

## Build-time exchange

An embedding host can enable [build-time evaluation](compile.md) by calling `begin-evaluation` on a workspace before starting a build.
Use `compile-module`, `compile-selected` or `build-command` on the same workspace for every pass.
A failed pass with an empty `evaluation-request` has an ordinary diagnostic.
A nonempty response contains a JSON header for a pending computation.
Its `kind` describes the exported value.
For [floating-point results](compile.md#floating-point-values), the temporary module exports the bits as a signed integer of the same width.

For [text results](compile.md#text-values), `value` returns a non-null reference to a WasmGC array of mutable `i16` elements.
The [Wasmtime wrapper](../../tools/scalar-text.wat) calls it once and returns the length followed by 128 zero-padded unsigned units.
The [binding](../guide/embedding.md#evaluate-build-time-values) supplies only the used units in brackets.
Even the longest answer fits in 769 ASCII characters.
The [compiler](../../compiler/compile-request.dx) checks the length, spelling and range of each answer before inserting the literal.

Copy the module from `evaluation-wasm`, evaluate it in isolation and pass the header's ID, a success flag and the result or diagnostic to `supply-evaluation`.
A mismatched or repeated ID returns false and leaves the pending request in place.
After an accepted answer, read `evaluation-request` again.
Supply the remaining answers in order until the header is empty, then repeat the build.
A failed or malformed answer cancels the rest of that group.
The next build reports the failure at its source location.

Independent computations can share one pass.
The compiler closes a batch when the next computation needs an earlier result or queued module bytes reach 8 MiB.
Since each module fits in 1 MiB, the pending Wasm occupies less than 9 MiB.

The [request ID](../../compiler/compile-request.dx) covers the source snapshot, file, offset, result kind and module digest.
A changed input invalidates the exchange.
Begin a new exchange for a separate build, including a retry after a reported failure.

The [JavaScript binding](../../tools/in-memory.mjs) handles these steps for an [evaluator callback](../guide/embedding.md#evaluate-build-time-values).
The [exchange tests](../../compiler/compile-exchange.test.dx) cover partial batches, invalid edits, early errors and plain module cache hits.

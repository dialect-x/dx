# Incremental checks after edits

[Specification](../../spec.md) · [Iteration and execution](index.md#iteration-and-execution) · [Glossary](../glossary.md)

[Incremental checks](../../compiler/revision.test.dx) now handle generic functions and declarations with effect and priority clauses.
[Session tests](../../tests/check-session.mjs) compare expanding generic calls, undeclared host effects and repairs against fresh compiler instances.
The [generic editor benchmark](../../bench/editor.md#generic-function-positionrecord) dropped from 1,074 to 129 ms per edit at the median.

Public body edits now [recheck every importer](../../compiler/revision.test.dx) while retaining independent functions.
[Session checks](../../tests/check-session.mjs) verify that adding a host call updates inferred effects and invalidates a caller with a narrower bound.
The median check after editing [a public function in the compiler](../../bench/editor.md#public-function-positionspelling-at) fell from 1,054 to 123 ms.

Private body edits now support [compound results](../../compiler/revision.test.dx) including nested options and returned callbacks.
This extends the signature check to 707 more private functions in the compiler, before dependency checks.
On the [compound result benchmark](../../bench/editor.md#diagnostic-in-positionvalidate-offset), the median check fell from 987 to 120 ms.

The resident checker now shares recorded positions across [checks and queries](../../compiler/revision.test.dx) after eligible edits.
On the [compiler workload](../../bench/editor.md#earlier-editor-measurements), median latency after a check fell from 1,400 to 14 ms for the first type query and from 1,629 to 163 ms for the first call report.
All replies matched fresh sessions.

The resident checker now [reuses independent function bodies](../../compiler/revision.test.dx) across eligible private edits.
In a [paired compiler benchmark](../../bench/editor.md#editor-check-latency) against `ebe1155`, median valid edits fell from 1,454 to 218 ms, invalid edits from 1,716 to 149 ms and repairs from 1,513 to 248 ms.
Both sessions agreed with fresh checks on every revision.
These local measurements used Wasmtime 48.0.11 on Linux x86-64 during concurrent tests.

Each namespace now indexes preferred aliases and each match resolves its subject’s enum constructors once on demand.
A [paired compiler benchmark](../../bench/editor.md#editor-check-latency) against `2c52914` reduced median valid edits from 2,118 to 1,227 ms, invalid edits from 1,740 to 1,154 ms and repairs from 2,173 to 1,250 ms.
Repeats stayed near 8 ms and both sessions agreed with fresh checks throughout.
Concurrent tests affected these local timings.
[Heap tuning](../../bench/heap.md#compiler-heap-sizing) also covers checks and sessions on the two compiler entry files in this checkout.

The [large editor benchmark](../../bench/editor.md#editor-check-latency) now edits an imported compiler module while checking `lookup.dx`.
On Linux x86-64 with Wasmtime 48.0.11, the median repeated type error fell from 1,959 ms at `fc2e596` to 8.6 ms after caching validation on the prepared graph.
An unchanged success took 7.7 ms.
Valid edits took 1,780 ms, invalid edits took 1,632 ms and repairs took 1,791 ms at the median.
Both resident checkers agreed with a fresh command on all revisions.
These local timings include concurrent test activity.

The [resident project checks](../../tests/check-session.mjs) switch a dependency between two loaded providers by editing only a manifest.
They compare the resulting direct and inferred type errors with a fresh check and verify recovery after restoring the original binding.
Run [`tests/commands.sh libraries`](../../tests/commands/libraries.sh) to keep one checker open across manifest edits, lockfile changes and source replacements.
The test compares its replies with fresh commands, including a provider switch that changes only one dependency binding.
The [dependency checks](../../tests/commands/deps.sh) share an opaque type across a diamond even when its defining library contains a namespace cycle.

[Library reports](../../compiler/library.test.dx) remain readable as dX data when the workspace moves and dependency declarations change order.
[Manifest](../../compiler/manifest.test.dx) and [lockfile](../../compiler/lock.test.dx) tests check relative HTTPS paths and prevent pinned providers from granting repository access or adding editable dependencies.

Resident command and module builds reuse validated syntax and prepared declarations.
The [build session checks](../../tests/build-session.mjs) compare bytes and source paths with one-shot builds, reorder imports and verify publication after errors.
The [build benchmark](../../bench/build-session.sh) measures both modes with a standalone compiler and an optional baseline.

The resident checker reuses decoded text and parsed documents for unchanged files across edits.
The [source tests](../../compiler/source.test.dx) exercise syntax identity, changed namespace resolution, eviction and repair.
The [edit benchmark](../../bench/check-session.sh) can compare two standalone sessions against fresh one-shot checks with `DX_BASELINE`.

The self-hosted session validates exact file bytes before reusing prepared declarations or replies.
The [file comparison](../../std/cli.dx) reads up to 4 KiB first and then fills the remaining scratch page on long matches.
It stops on a mismatch and reads at most one byte beyond the expected length.
[Scoped file tests](../../tests/wasm/scoped-file/reader.dx) cover short reads, a partial last group of bytes, an extra byte and read or close errors.
The [query benchmark](../../bench/query-session.sh) measures first visits and repeated requests separately.
Use `node tests/check-session.mjs --compiler FILE.wasm --reuse` to compare mixed queries with fresh sessions across edits.

The [payment benchmark](../../bench/builds.md#structured-text-and-dependency-edits) now checks library edits against an independent result.
One-shot source checkout builds, checks and runs select the current compiler inside the same Node process that invokes it.

## Unread names in editor checks

The [language server](../../plugins/vscode/README.md#find-unread-names-before-saving) can report unread locals and parameters in the open document and in a workspace check.
The option defaults to off.
When enabled, each source entry uses the compiler's [binding report](../../compiler/editor.dx) in place of a separate validation pass.
A compiler error takes precedence over warnings for that entry.
Project metadata still follows the ordinary check path.

During one workspace check, loose entries and library modules in the same folder can [share validation of independent imported functions](sessions.md#project-checks).
The compiler checks the entry itself and its tests even when an earlier file imported it.
It records reusable names only after producing the complete binding report.
A changed import or an ineligible graph falls back to the ordinary checks.
The [workspace comparison](../../bench/editor.md#comparing-loose-files-and-a-library) includes a broken import and its repair with and without a library manifest.

A bundled standard file keeps its full module name when opened as an editor document.
For example, the import cycle from `std/iter` through `std/array` returns to the same iterator type.
Only registered library URIs select this mode.
A workspace file named `std/iter.dx` keeps its separate project identity.
The [editor checks](../../plugins/vscode/tests/runtime.test.mjs) prepare each bundled module and the [server tests](../../plugins/vscode/tests/lsp.test.mjs) compare references from both ends of a call.

For a [loose module](bindings.md) with a missing direct import, the compiler requests candidate imports before asking the host for a directory listing.
A request ending in `/` asks for direct filenames only.
The host includes unsaved callers and limits the search to the current trusted folder.
Workspace checks and renames reuse their existing list of project files.
Creating or removing a caller can change the answer, so the editor tracks each directory it consulted as well as each file.
The [standalone server test](../../plugins/vscode/tests/lsp.test.mjs) also checks a new caller on disk without a file notification.

The [protocol adapter](../../support/editor-protocol.dx) verifies that the snapshot matches the document, including its line endings.
It converts half-open UTF-16 spans to LSP ranges and marks each `unused-local` warning as unnecessary.
The name `_` is exempt.
A use of a different binding with the same name does not count as a read.

A quick fix replaces the unread name in a direct `let` or `let/*` binding with `_`.
The compiler supplies the [binding origin](bindings.md) so a pattern like `(let left right last)` in a match arm is never treated as a local declaration.
The edit leaves the initializer, type annotation and surrounding whitespace unchanged.
Parameters keep their names because callers can use argument labels.

For a quick fix the server matches one requested warning to its current diagnostic.
Request `source.fixAll.dx`, `source.fixAll` or `source` in `context.only` to fix every eligible name in the open buffer.
This action uses the whole current snapshot even when the cursor is outside a warning or the client sends no diagnostics.
Ordinary quick fix requests stay scoped to the selected warning.

Both actions take their ranges from the [analysis library](../../support/vendor/analysis/lint.dx).
The server rechecks all edits in each proposal together with the current imports before returning one versioned document change.
It omits the action if no names qualify or the result fails to check.
[Worker tests](../../plugins/vscode/tests/runtime.test.mjs) change an import without a file notification and change the open buffer while a read is in progress.
Clients without versioned edits still receive diagnostics.

Changing the option cancels an unfinished workspace check, clears cached reports for closed files and schedules live checks again.
The next completed workspace check publishes the new reports together and counts warnings separately.
The [worker tests](../../plugins/vscode/tests/runtime.test.mjs) suspend a dependency read across this change.

## Unit and encoding warnings

Turn on [`dx.lint.flow`](../../plugins/vscode/README.md#trace-units-and-repeated-encoding) to check annotated inputs in an open buffer or a workspace scan.
Both flow rules start disabled.
The compiler visits the entry once for calls, local reads and binding origins.
It includes the version 2 binding rows needed for Quick Fixes in the internal report.
The public [call snapshot](bindings.md) keeps the same version 1 rows.
A check with only `dx.lint.unusedLocals` skips call collection.

The [editor adapter](../../support/editor-lint.dx) checks the entry identity, its open text and the digest of each referenced file.
The [shared analysis package](https://github.com/dialect-x/pkg/blob/06ab39f734096d6f573568812ee2eff1eedc91aecd25910957abe53c4bb38615/incubator/tooling/analysis/README.md#checking-typed-annotations) reads annotations from the same declarations as `dx lint --rule flow`.
Each rule gets its own [visit budget](bindings.md#flow-analysis).
Only proven mismatches and repeated encodings produce flow warnings.
Incomplete inputs remain available through `dx lint --rule flow --explain`.

The producer range carries `unit-mismatch` or `double-encoding`.
Clients supporting `relatedInformation` get the result annotation, ordered intermediate locations, consumer and parameter annotation.
A repeated call to the same encoder links to its shared tag once.
The host resolves imported paths to project or bundled library URIs before the prepared revision caches the report.
The editor and `dx lint --explain` use the same [messages and source order](../../support/flow-trace.dx).
Both number parameters from one.
Terminal links count lines and Unicode scalar columns from one.
Editor links count lines and UTF-16 characters from zero.
The compact CLI and wire reports keep zero-based slots and half-open UTF-16 offsets.
A warning never changes compilation or offers a conversion automatically.

An invalid annotation stops flow checks for the entry and leaves unread name checks available.
Live diagnostics link from the open caller to the offending tag in an import.
The range starts at `@` and excludes the line break, even with CRLF, indentation or a fenced copy of the tag.
A duplicate selects the later tag.
A workspace check groups the same `flow-annotation` warning once at its defining file.
The workspace index counts the encoded warnings, annotation locations and trace links against its size limit.
Changes to either setting invalidate cached reports and cancel unfinished scans.
The [standalone server tests](../../plugins/vscode/tests/lsp.test.mjs) cover independent settings, edited imports and closed callers.
Both [extension hosts](../../plugins/vscode/tests/editor.ts) compare warning locations, local reads and receiving calls against the same unsaved CLI input.

## Missing imports

The [editor reader](../../compiler/editor-import.dx) recognizes the head of a qualified call in a function or test body.
It shares the signature help check for open declaration headers and the [insertion planner](../../std/import-edit.dx) used by [`dx fix --import`](../../.claude/skills/dx/references/commands/patch.md#add-a-checked-import).
For `price/cost`, the server tries `price` and `std/price` independently.
In a library it also checks exposed paths ending in `/price` from the [project and its direct dependencies](../../compiler/library.dx).
It uses each dependency's nickname and sorts these additional paths by their written names.
Discovery reads the project's resolved manifests without walking unrelated directories or following transitive dependencies for suggestions.
A binding named `price` rules out every candidate.
A module imported under another name rules out only that path.
The planner reads the caller once for all the alternative insertions.

The server reads available modules through the same project and open buffers used for navigation.
It offers only exported functions and keeps each provider when the names match.
The [completion encoder](../../support/editor-protocol.dx) validates the member replacement and import insertion against the original UTF-16 snapshot.
The server includes the path in the item detail and in the label description when the client supports it.
An unfinished call may need its closing delimiters before the file checks.

A Quick Fix needs a current dX error at the requested range and a client that supports versioned document changes.
The editor checks the revised caller with the chosen import before offering the edit.
The [server tests](../../plugins/vscode/tests/lsp.test.mjs) cover stale diagnostics, conflicting aliases and unsaved declarations.
The [extension host tests](../../plugins/vscode/tests/editor.ts) compare both kinds of edit with the CLI preview and navigate from the unsaved buffer.

## Signature help in unfinished calls

The [editor](../../plugins/vscode/README.md#check-a-call-as-you-type) requests the enclosing direct call at a UTF-16 cursor.
The [reader](../../std/reader.dx) returns the open groups of the source prefix with their completed children.
The [call locator](../../compiler/editor-call.dx) appends a placeholder after the cursor and requires it to survive as a distinct argument at the expected offset.
Quoted text, comments and declaration headers cannot supply that argument.
When the cursor is already at the end of the input, the same open groups supply any missing closing delimiters for the temporary entry.
No lookup edits the document or runs the expression.

Lookup respects the selected import graph, aliases and private declarations.
It checks the function header independently of the unfinished arguments.
The [argument planner](../../compiler/call.dx) numbers the receiver of a pipeline first and assigns labels using the same rules as an ordinary call.
An invalid prefix suppresses the hint.
The server discards the result if the entry or its imports change while it is waiting.

Typing `:` requests the unused argument labels at that position.
The server replaces the word with a temporary value so a bare colon and an existing label can use the same lookup.
The planner checks arguments before the cursor once and tries each available label against the following arguments.
A later positional argument must still fit the slot after that label.
An unnamed parameter cannot supply a label.
The completion edit replaces the entire word, including any suffix after the cursor.

On a complete call the compiler also connects each label to its [parameter definition](positions.md).
The [editor](../../compiler/editor-symbol.dx) looks up the corresponding parameter in the unsaved declaration for hover and references.
Parameters stay out of the document outline.
Hover shows the written parameter, its type at the call and its own `@param` description.

The [protocol adapter](../../support/editor-protocol.dx) attaches matching parameter documentation outside code fences.
The [signature library](../../support/vendor/lsp/signature.dx) checks the spans of the displayed parameters before sending the reply.
A client that advertises label offsets gets a half-open UTF-16 range for each parameter.
Other clients receive its text.
The [compiler tests](../../compiler/editor-call.test.dx) exercise incomplete calls and the [language server tests](../../plugins/vscode/tests/lsp.test.mjs) cover both client capabilities.

## Parameter names at positional arguments

[Parameter hints](../../plugins/vscode/README.md#insert-an-argument-label) use the checked body of the open entry.
The [compiler](../../compiler/editor-hint.dx) takes the parameter slot from each supplied argument and the insertion point from the original expression.
This preserves the start of a nested call even if the checker adds an optional wrapper.
For a function with defaulted parameters `a`, `b`, `c` and `d`, the second argument of `(f :c 1 2)` belongs to `d`.
Inserting `:b` instead can change the result without causing a type error.

The compiler checks the callee's identity against the written head or explicit specialization.
It skips the implicit pipeline receiver, omissions, named arguments and [slots without labels](../../.claude/skills/dx/references/language/arguments.md).
A function value can resolve to a declaration for call hierarchy while still requiring positional arguments.
Only insertion points inside the requested half-open UTF-16 range are returned.
Adjacent forms get a separating space when the hint is accepted.

The [language server](../../plugins/vscode/src/project.ts) combines ordinary sites with calls from [marked examples](tests.md).
A broken example does not remove hints in ordinary code.
The [LSP library](../../support/vendor/lsp/inlay-hint.dx) checks all positions against the original document before sending any insertions.
Each hint carries a single zero-width edit.
A change during an import read invalidates the pending request.
Clients that support `workspace/inlayHint/refresh` receive a refresh when a setting or dependency affects a previously requested document.

**Add argument labels** groups the same insertions into one versioned edit for the innermost call containing the selection.
The reader supplies the written form before the compiler checks whether its head can accept labels.
This keeps a fully labeled or indirect call from redirecting the action to an enclosing call.
An explicit specialization selects its call and a pipeline stage selects only its written inputs.
The server checks the proposed buffer with the same example imports before returning the edit.
It skips the refactor during automatic requests without a kind filter.

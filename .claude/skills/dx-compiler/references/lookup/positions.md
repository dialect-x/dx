# Checking position queries

[Documentation](../../../../../docs/index.md) · [Compiler inspection](../lookup.md) · [Glossary](../../../../../docs/glossary.md)

Use `snapshot.withChanges(path, changes)` to branch a workspace from sequential editor changes.
Compare both diagnostics and emitted bytes with a fresh snapshot in `tests/editor.mjs`.
Use `source/parse-count` after a load to distinguish parsing from import resolution in `compiler/pipeline.test.dx`.
The count includes a failed parse even when the cache keeps the last complete graph.
Use `bench/snapshot-edit.sh BEFORE.wasm AFTER.wasm` to measure an edit followed by a check with standard imports.
For [prepare-editor](../../../../../docs/guide/compiler.md), check the previous answers after a rejected batch and the new locations after a successful edit to an import.
Repeat the [edit benchmark](../../../../../bench/edits.md#in-memory-document-edits) with `--extra-files 16384` to expose work proportional to the whole workspace.
Use the same nominal record on both sides of a Wasm import that returns multiple callbacks.
The [snapshot driver](../../../../../bench/snapshot-edit.dx) uses `std/pair` and exercises both callbacks across modules.
Use the pinned seed without `--candidate` for bootstrap checks if compiler dependencies changed since the command was built.

For a [mapped file](../../../../../compiler/content.dx), query a quoted name by selector, UTF-16 offset and line and character coordinates.
Include a supplementary character before an error to distinguish UTF-16 offsets from character columns.
Check the [source map](../../../../../tests/launcher.mjs) independently because a generated operation can point past its header even when the definition is correct.
After a successful check, break an imported file and compare the full diagnostic path with a cold check and a `check --stdio` session.
When adding an extension, check grouped suffixes such as `dx|json|csv` in both the host and launcher.

For direct calls, use the checked argument slot and include interrupted calls from the omitted operands.
Keep the label and value independent in `:x x`.
Test a reordered call, an omitted default and one generic optional parameter used at two types.

Check explicit labels and shorthand together when changing constructor queries.
Report the stored field type before the payload so the payload wins when the two spans coincide.
Check the definition independently because shorthand still refers to the field.

Build the adapter with `./dx build --module compiler/adapter.dx -o ADAPTER.wasm` and run `node tests/editor.mjs ADAPTER.wasm "$(node tools/local-compiler.mjs)"` to compare replies with the current command.
Use `project.check(entry)` for whole-program validation even when `project.typeAt(entry, line, column)` or `project.definitionAt(entry, line, column)` succeeds.
An invalid export can leave the requested symbol resolvable.
Keep their replies separate while sharing checked bodies through `position/record`.
Call `symbol/finish-recording` before publishing a successful pass because saved signature contexts can still refer to the original recording.
Share a completed signature with a local call only when lookup in the declaring namespace selects the same definition.
Keep synthetic test and expression entry points out of the callee cache.
Copy the signature’s mutable callback flags before checking each body and test both declaration orders with `./dx test --filter 'local calls share signatures' compiler/program.test.dx`.
Check `symbol/report-count` before and after querying a helper with an aliased callback field.
Compare its type from both sides of an opaque record’s namespace when changing projection inference.
Validate explicit exports before saving a whole-program result even if a position query has already populated the cache.
Keep that result on the prepared graph so a failed check can serve repeated checks without blocking independent cursor queries.
Run `./dx test compiler/pipeline.test.dx` to check both request orders and failed checks.
For declarations that bind a host label to a source name, test cursor queries on both tokens in `compiler/position.test.dx`.
Check an invalid dependency after a successful query and compare emitted bytes with and without an unused dependency export.
Run `node tests/in-memory.mjs ADAPTER.wasm` to check eviction, library settings and recovery.
Pass a selector atom’s original start to `project.typeAtOffset(entry, start)` or `project.definitionAtOffset(entry, start)`.
Both use the adapter’s `query-offset` export and share the same checked lookup with line and column requests.
For multiple positions, pass a nonempty array to `project.typesAtOffsets(entry, offsets)` or `project.definitionsAtOffsets(entry, offsets)`.
Compare each element with an individual query on the same snapshot and check invalidation after edits with `tests/editor.mjs`.
Use `project.selectTypes(entry, selector)` or `project.selectDefinitions(entry, selector)` to resolve selected atoms without reading the source twice.
Use `project.detailsAtOffsets(entry, offsets)` or `project.selectDetails(entry, selector)` for paired fields from the same checked graph.
Compare `matches` with the resident `type --with-definition` reply after normalizing workspace paths.
Check invalid input followed by a different valid request so a cached reply cannot hide a lost snapshot.
Use `project.referencesAt(entry, line, column)`, `project.referencesAtOffset(entry, offset)` or `project.selectReferences(entry, selector)` for one binding.
Compare hits with independent definition queries on same-spelling symbols in the entry and exclude unresolved locations.
For [rename previews](../../../../../compiler/rename.dx), track local binder offsets independently of the definition displayed by the editor.
A shorthand keyword can point to a field and refer to a local at the same time.
When lowering erases a local or multiple aliases share one specialization, retain the written binder through `symbol/refer` with `:local true`.
Check the declaration, alias initializer and specialized calls in a fresh pass and after replay.
Exercise the rename preview in both directions with `./dx test compiler/rename.test.dx` and `node tests/editor.mjs ADAPTER.wasm COMMAND.wasm`.
Check both spellings after adjusting for replacement lengths and test capture in both directions with equal types.
For unsaved source use `project.renameAt(entry, line, column, name)`, `project.renameAtOffset(entry, offset, name)` or `project.renameSelected(entry, selector, name)`.
Use the snapshot that supplied the anchor and discard a preview if the revision has changed.
Compare the exact source and diagnostics against the CLI after the snapshot request so the on-disk source cannot supply the answer.
Keep the reader document from the entry before namespace and trait expansion.
Cache its parent index on the prepared graph so edits invalidate it with the symbol table.
Compare the resulting spans and answers with `dx select --json` and `--offsets` on a fixed revision.
Use `bench/type-query.sh --adapter ADAPTER.wasm` to measure unseen positions separately from cached replies.
Keep the position cache tied to the exact prepared program and symbol index.
Editor lookups retain one successful checking pass and replay source reports onto fresh cursors.
Preserve reports for aliases, inferred placeholders and other symbols that disappear from checked bodies.
Compare mixed type and definition requests with independent one-shot checks on those cases.
Use `symbol/focus` to resolve a cursor without appending reports to the saved pass.
Check for an active recording before matching the cursor array.
Use the nullable result of `symbol/cursors-at` to skip rendering when no cursor overlaps the token.
A recording starts with no cursors and a focused lookup has one cursor without a direct report counter.
Exercise both paths with `./dx test --filter 'definition reports distinguish' compiler/symbol.test.dx`.
Use `symbol/for-pass` for unrelated checks that need fresh inference state.

Share resolved type constructors only within the symbol table that resolved their names.
Check the current namespace, spelling, arity, shadowing and visibility before reuse.
Build each occurrence with the current arguments and token and report its definition again.
Use `./dx test --filter "repeated type names" compiler/signature.test.dx` for collisions, display names and replacement declarations.

Only reuse fields or cases of declarations without type arguments after checking visibility.
Keep the display namespace and storage mode in the key.
A recording may share a closed declaration that produced only nonlocal definition reports within its own source span.
Append those reports in their original order on each hit until `symbol/finish-recording`.
Skip sharing if a report reached another declaration or included an inferred answer.
Direct cursors still exclude their entire file and focused cursors bypass sharing.
Use `./dx test --filter "closed members" compiler/program.test.dx` to check these boundaries.
Compare a sequence of requests on one snapshot with fresh snapshots and the resident checker, including inferred private results after a full check.

Use `./dx test compiler/position.test.dx` for the focused checks.
Run `tests/commands.sh --compiler dx.wasm type-query` to check types, source locations and missing answers.
For an edited standard module, copy the launcher and tools beside the test library so the standalone launcher recognizes it as installed.
An unrelated project directory named `std` must remain local.
Compare `./dx definition --compiler dx.wasm examples/hello.dx 6 6` with the same command without the compiler flag.
The standalone `effects NAME [NAME ...]` query resolves every function in the entry namespace through `pipeline/effects` before tracing any of them.
Share the body cache across roots in `effect/reports` and start a fresh traversal for each root to preserve independent paths.
Use `program/dependency` for validated standard bodies when the checked pass carries a dependency cache.
Test the body identity across same-width edits that switch a callback from a pure function to an import.
Change the helper itself as well and compare the subsequent report with a fresh session.
For `effects --select QUERY`, intersect matches with the written document roots before looking up names.
This excludes inline declarations that could otherwise resolve to a same-named entry function.
Test empty and singleton selections with the same named report format as larger batches.
Return the same [S-expression](../../../dx/references/commands/grants.md#querying-host-access) in the session’s JSON `effects` string.
Exercise dependency edits with `node tests/check-session.mjs --compiler FILE.wasm --annotations`.

The standalone command takes `definition-at LINE COLUMN` and `type-at LINE COLUMN`.
For a one-shot inspection the launcher passes `inspect -- ROOT STANDARD LABEL COMMAND ...` to a rebuilt compiler.
Direct inspections accept ordinary `.dx`, `.json` and `.csv` files.
For a missing entry or a link at the final path component, let dX open the entry within its existing grant and skip the launcher size probe.
Keep noncanonical parent paths and workspaces with interior `..` components on the host layout resolver.
The command shares coordinate and selector validation with the resident checker in `session-request.dx`.
Use `tests/commands.sh --compiler dx.wasm type-query local-compiler` to compare direct loose files with workspace queries, including malformed requests and missing answers.
For raw definition, reference and paired queries pass `-- --locations ROOT STANDARD` before position arguments.
For the resident checker it supplies both roots after `session check` at startup.
Apply the display function only to nonempty definitions in `pipeline/Prepared` so raw positions remain reusable with relative paths.
For `dx type --sexp`, the compiler renders each form in `pipeline/selector-forms`.
For saved and unsaved queries, compare the session's `forms` string with the one-shot output after removing the final newline.
Keep these labels independent of WASI directory grants and compare their rendered locations with the JSON responses for stdin, workspace files and standard modules.

[Position queries](../../../../../compiler/position.dx) traverse the checked body and use caller-visible type names.
Before inferring display rows for record arguments, use `function/row-data` to rule out projections from records that cannot carry callbacks.
Keep callback inputs and returned callbacks as independent reasons to infer rows.
Compare `./dx check std/wasm.dx` with `./dx type --sexp --with-definition std/wasm.dx --select '(name (form export/fn))'` to catch repeated traversal of large call graphs.
Check record and callback projections in `compiler/position.test.dx` alongside the timing.
Reuse display rows only inside the completed editor pass that supplied their bodies.
Check the exact declaration and caller namespace before reuse because opaque fields can hide projected callbacks.
Bypass the cache for type arguments because specializations can expose different callback contracts.
In `compiler/position.test.dx`, use `wrapper-query` for examples that import `std/result` or `std/option`.
It loads the wrapper declarations and compares each fresh answer with the cached query.
Use `at` for self-contained sources.

For primitive calls, inspect the checked operation and test the cursor against the written head before rendering an arrow from the checked operands and result.
This preserves pipeline argument order, aliases and namespace shadowing.
Leave definitions absent for intrinsics and keep visiting operands when the cursor misses the head.
Only use this rule when the operand list represents runtime parameters.
For `Simd`, leave lane and shuffle immediates in the separate byte array and visit only checked operands.
In position tests with several cursors, use `text/index-of` on distinct source fragments and `compare-positions` to check independent and cached queries together.
When specialization erases a local reference, record its original destination through `symbol/refer` during resolution.
Keep the original cursor array in request order and let `symbol/for-pass` index a sorted copy.
For native declarations, check `symbol/cursors-at` before rendering a signature and use `signature/render-in` with the querying owner.
Report the answer to every cursor inside the written token, including duplicate positions.
After checking, use `symbol/focus` to prevent a lookup from writing into another cursor while resolving aliases.
The editor pass ends before export lowering, so exercise the export target separately in `position/declaration`.
Use `tests/editor.mjs` to verify that a dependency edit updates both the signature and the definition location.
Record inferred annotations with `signature/report` at each written slot before substitution can reorder or erase holes.
For local projections, report the specialized callee before replacing its call and report the binding after all uses have been checked.
For named constructor inputs, query the field label and the supplied value separately.
Use an optional field to distinguish the stored option from its payload and check the positional form with the whole option.
When redirecting a constructor error to a call, test a wrapper that permutes its parameters so a slot number alone cannot select the right argument.
Count distinct source calls separately from emitted specializations.
Test a single call, two calls at different types and two calls at the same type before returning to one call in the same session.
Derive an array helper’s parameter roles from its written operands because an integer element and an index can have the same concrete type.
Check fixed values and parameters reused as indices before introducing a display variable.
When replaying a position fixture, include imported sources and check the response status before treating an absent type as a lookup failure.
For compositions, assign display names after merging repeated callback slots and check the use inside the lambda as well as its binder.
Run `tests/run-wasm.sh --compiler FILE.wasm depth` and `./dx test --compiler FILE.wasm compiler/position.test.dx` to cover deep calls and cursor queries.
Run `node tests/check-session.mjs --callbacks` and `tests/commands.sh --compiler dx.wasm launcher` to exercise the same body and import edits.
Use `trait/inspect-method` to resolve a header with the same parameter scope as a call.
Check a chain of aliases as well as the final call because each reference should lead to its immediate binder.
The self-hosting test compares both launchers on renamed imports, shadowing and Unicode positions in CRLF files.

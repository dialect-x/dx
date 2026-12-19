# Inspecting the dX compiler

Use `compiler/lookup.dx` to exercise one migrated stage at a time.
For ordinary program queries use [type and definition](../../dx/references/commands.md#querying-types).
See [self-hosting checks](migration.md) for stage-specific tests.

## Building a WASI command

See [compiler usage](../../../../README.md#compiler-usage) to bootstrap the standalone command.
When starting from an older seed after changing code generation, use the first build to compile the checkout twice in succession.
Compare the second and third builds byte for byte because the older seed emitted the first build.
For the ordinary launcher, use `./dx build --compiler FILE.wasm app/hello.dx` or `./dx run --compiler FILE.wasm app/hello.dx`.
The launcher uses `tools/standalone.mjs` to supply the entry directory or explicit library workspace on descriptor 3 and the standard library on descriptor 4 with `--std-preopen`.
The compiler opens files relative to each descriptor explicitly.
A second WASI grant alone cannot redirect a lookup relative to descriptor 3.

When a compiler build or test module becomes slow, sweep the initial Wasmtime GC heap size on the same inputs.
Measure peak resident memory and compare emitted bytes, diagnostics and exit codes before changing `compilerArgs` in `tools/standalone.mjs`.
Use its `heap` option when a benchmark needs the bootstrap heap outside this checkout’s compiler directory.
Pass only one initial heap setting so an implicit default cannot override the benchmark.
Compare a checkout build session with a detached copy of the same sources and record the actual heap argument in both runs.
The bootstrap entry can select a larger heap and hide the cost of keeping the checked graph live during lowering.
Measure cold listings with a fresh cache because a previous test run can serve all names without invoking the compiler.
Check the boundary with `tests/local-compiler.mjs` and include the memory cost of parallel workers.

Run `node tests/launcher.mjs --compiler FILE.wasm` to exercise the distribution in a fresh directory with a restricted tool path.
When adding a launcher dependency, include it in `tools/distribute.mjs` and exercise that command from an external project.
Keep the compiler under `lib/` so clearing build caches preserves the toolchain.
The distributor builds `lib/catalog.wasm` from [the dX documentation reader](../../../../pkg/catalog.dx) using the supplied compiler.
Build the checkout reader and packaged reader as modules so the exports in `pkg/catalog.dx` include the shared transfer page and its helpers.
After changing fence or example handling, run `tests/commands.sh doc-test launcher` to cover both the source checkout and the package without its build sources.
After changing public declaration syntax, compare `dx help --sexp std` in a checkout and a bundle with compiler selection disabled.
The launcher test compares the full output, including source signatures, documentation and built-ins.
Write built-in help as [example modules](../../../../tools/builtin) with one direct qualified call per public function.
The reader derives each signature from the typed parameters, result and call.
Run `node tests/help.mjs BUNDLE` after packaging to compile all the examples and exercise the generic array operations.
Check selection for a caller with its own `lib/dx.wasm`.
Run `tests/commands.sh --compiler "$(node tools/local-compiler.mjs)" local-compiler launcher` to check both source and distribution selection.
In a source checkout, [localCompiler](../../../../tools/local-compiler.mjs) builds `compiler/lookup.dx` through the standalone build cache and publishes the result by content hash under `_build/dx-compiler-v1/`.
Keep one-shot checks, builds and runs in the same Node process as compiler selection.
Check output and source-map aliases against the rebuilt compiler once its path is known.
Use the local compiler test to catch extra process launches and the [payment benchmark](../../../../bench/README.md#structured-text-and-dependency-edits) to measure edit latency.
Clearing `_build` keeps the seed intact.

Use `session` with `--entry` to run repeated `check`, `build`, `module`, `effects NAME [NAME ...]`, `type LINE COLUMN` and `definition LINE COLUMN` requests over stdin.
The public build session accepts only `build` and sends the internal `module` request when launched with `--module --stdio`.
After a successful inspection the internal `build` and `module` requests can reuse functions for the identical prepared graph and symbol index.
When copying a `pipeline/Prepared` value, retain validation and selector data only for the same graph and symbol index.
Use `./dx test --filter "prepared " compiler/pipeline.test.dx` to check each identity separately and confirm that a display path override preserves the answers.
A planned edit without a recording or usable prior build can offer the independent baseline to the ordinary checker before verification.
Test a position query on the original program followed by a direct build of the edited command and plain module without a check in between.
Include an export that the initial position query did not validate.
The revision planner invalidates changed namespaces and their transitive importers before the checker compares declaration identities.
Check current exports and command requirements even when every body matches.
Use `./dx test --filter "fresh builds" compiler/revision.test.dx` to cover stale symbols, failed edits and targets that require fresh predictions.
A successful build can also supply the next [revision plan](../../../../compiler/revision.dx) without recording editor cursors.
Test the reverse order with a build as the sole request on the original program.
After editing an import, compare the first check or position response with a fresh session.
Include an invalid test body that the initial build did not check.
Only retain a build after lowering because lazy standard bodies can add call target predictions.
Limit this extra baseline to multi-unit programs with at most 1,048,576 UTF-16 code units across distinct files.
Time the first edited request as well as warmed medians because retaining large graphs can force the engine to grow its heap.
Check both the saved pass and its independent baseline for call target predictions before sharing a body with a fresh symbol table.
Compare emitted bytes after an edit and a failed check with `tests/commands.sh build-session`.
The dX handler in `compiler/lookup.dx` shares the one-shot checker and emits one JSON reply per line.
Use `session check` for the public checker so `compiler/session-request.dx` validates coordinates and rejects build and evaluation requests.
Preserve spaces in selector text and quoted overlays when normalizing argument separators.
The launcher supplies the same display roots as one-shot queries.
The compiler caches successful inspection replies as UTF-8 bytes after resolving any definition paths.
Compare a large repeated reply with a fresh query using `node bench/query-session.mjs compiler/body.dx` and rerun `tests/commands.sh check-edits project-edits` for dependency changes.
Exercise malformed requests followed by valid ones with `node tests/check-session.mjs --compiler FILE.wasm --overlay`.
For zero-based UTF-16 positions, send `type --offset N` or `definition --offset N` to the session.
Use `source/create` for new text and `source/lines` for repeated conversions in a checked snapshot.
The parsed document cache retains the original source and its lazy index only while the path and contents match.
Compare the results with `reader/location` at every offset in `tests/line-index.test.dx` and exercise edited imports with `tests/editor.mjs`.
When invoking the compiler binary directly, pass `type-at -- --offset N` or `definition-at -- --offset N` so the option parser leaves the coordinate marker intact.
Use `--offsets N ...` in place of `--offset N` to share one pass across a batch.
A successful internal build reply carries Base64 Wasm and distinct paths from the same input list as one-shot builds, excluding absent files.
Use a fresh `symbol/for-pass` index for each emission and keep artifacts out of the inspection reply cache.
When reusing a validated prefix of the previous input list, compare each file’s old position with the first change and record its new position for the next request.
Exercise reordered imports followed by a leaf edit and compare both bytes and paths with a fresh build.
Only the host publishes the module and returns the public status reply.
Run `node tests/build-session.mjs --compiler FILE.wasm` to compare repeated builds with one-shot output and exercise publication failures.
Exercise edit recovery through `tests/launcher.mjs` with a rebuilt compiler.

For resident inspections, record actual reads including manifests, pinned sources and the absence of an optional lockfile.
An expanded namespace graph alone misses resolution inputs and can include synthetic sources.
Keep only the last successfully loaded graph’s documents in `source/Cache`.
Reuse a complete document by path and exact text.
On an edited file, `reader/snapshot` can preserve individual forms at unchanged offsets.
Resolve declarations against the new source even when a form is shared.
Compare roots, written occurrences and the first error with `reader/read` after insertions, changes to separators or strings and edits that move a closing delimiter.
When both paths use the changed scanner, compare those same outputs with the previous standard library on the same inputs.
Use `text/builder` to assemble malformed UTF-16 test inputs because formatting several fragments validates the result.
Share collected namespaces only when the owner matches and both loads omit a custom resolver.
Rerun custom resolvers and check inline namespace conflicts on every load.
Check object identity, changed bindings and entry names with `./dx test compiler/source.test.dx`.

When changing saved file storage, measure first reads, unchanged checks and repeated edits separately.
Include a whole-file reader that never saves bytes and compare its stripped size and latency.
Measure memory at a power-of-two input size and one byte above it because growing a buffer can double its capacity at that boundary.

Before reusing an entire editor pass, check the plain entry and every resolved unit.
An unchanged entry can still have a different transitive import.
For a reparsed file, compare its path and complete text once and check every namespace and resolved import in order.
Require each entry document to share the roots of its own entry unit.
Run `./dx test --filter restor compiler/revision.test.dx` after changing these checks.
Exercise undo after a successful edit, a failed edit and a switch to a new independent baseline.

For changes to free functions, type aliases, record fields or gaps between declarations, [revision/plan](../../../../compiler/revision.dx) follows reverse imports from all edited files and retains previous units only outside the affected set.
Skip resolved import comparisons only when both units are identical.
When testing a changed import target, keep a second path from the entry to the edited namespace so that losing reachability cannot mask a missing target check.
The source loader registers inline namespaces consecutively with the same source identity and original reader roots.
Compare the written forms in order, including imports and module directives, before any declaration expansion.
Reject the entire plan if any changed file fails validation.
Use `node bench/edit-query.mjs --files COMMAND.wasm BASELINE.wasm` to compare a pair of edits with overlapping importers.
Ignore gaps only between reader forms at file scope or inside a namespace.
If a file or namespace changes its declaration count, compare all forms other than free functions and type aliases in their original order.
A different count, a changed type alias or an edited record field requires ordinary checking of every affected unit.
An unchanged function signature can name an alias whose nominal type or callback permissions changed.
A field edit must preserve the exact header of a non-generic record with no modifiers.
Require independent preparation if an affected namespace declares a `wasm/rec` group.
Change mutability through an imported alias and check the diagnostic and a packed repair with `./dx test --filter "record edit" compiler/revision.test.dx`.
To force independent preparation in a revision test, add or rename a record declaration.
Recheck the entire affected set if a function replacement changes a code unit before or after the body.
Run `node bench/edit-query.mjs --site gap COMMAND.wasm BASELINE.wasm` to compare a saved comment edit with fresh sessions.
Run `node bench/edit-query.mjs --multiple COMMAND.wasm BASELINE.wasm` to check shifted declarations against fresh sessions.
When changing a compiler function used as an edit fixture, search `bench/` for the old source fragment and verify each matching workload.
Use `signature/has-hole` to require ordinary checking when the result of an edited function contains an inference hole.
When editing a public body, compare both a caller with a restrictive host bound and one with inferred effects against fresh checks.
A fresh check can share declaration scopes for identical units under the same program entry.
Reuse validated type declarations only after a successful revision plan.
An unchanged source can still refer to a renamed type in another file.
Change that type without using the referring declaration and check the error and repair in `compiler/pipeline.test.dx`.
A retained unit has no import path back to an affected one, so a layout growth cycle cannot cross that boundary.
Before reusing checked bodies, give every affected importer a fresh unit in `revision/plan` and require the old function’s declaration to match by identity.
Use `program/first-slots` to find the first previous function for each namespace because edits can shift later units.
Check both import orders and a failed insertion before verifying shifted definitions and independent function identities.
Check cached import cycles and changes to standard helpers with `./dx test compiler/revision.test.dx`.
Check the entire graph for specialization growth after assembling the functions in source order.
The [specialization cache](../../../../compiler/instance.dx) retains only references collected before following specialized edges.
Require checked function identity at the same slot before reusing them.
Change a caller’s type while reusing its dependency and compare method selection and growth diagnostics with a fresh session.
For [effect checking](../../../../compiler/effect.dx), compare each function with an explicit bound by identity with the function in its slot in the previous successful check.
If one changed, revisit all bounded functions in declaration order because proofs with the same permitted imports share visits.
Recheck the entry and keep every namespace from one file on the same source object so recorded positions and call reports agree.
Use [pipeline/verify](../../../../compiler/pipeline.dx) only for requests that need success or a diagnostic.
A plain editor revision can validate the changed functions alone if their written results are fixed and neither their old nor new bodies participate in local specialization.
Keep the full pass for effect and callback proofs outside the unchanged standard closure and for generic roots inside it.
Match both written declaration forms by identity because unrelated files can use the same offsets.
Discard the isolated pass even after success and run the ordinary checker on any failure.
Keep the independent baseline as the only source of reused bodies.
After recording a replacement with different headers, the [editor](../../../../compiler/pipeline.dx) can retain one summary of syntax, eligible declarations and entry specialization.
Match those headers again before using the summary and never retain the later pass or its symbol index.
An exact redo of the summarized graph leaves no changed bodies but must still validate exports in a fresh silent pass.
A later plain module or cacheable command can request the full recording for that snapshot.
Use `./dx test --filter redoing compiler/revision.test.dx` to cover unverified exports, shadowed aliases, failed builds and independent replacements.
When optimizing checks, measure total time for a check followed by a command build and by a plain module build.
Include the first build after a session of checks alone, then repeat both orders with small tools and the compiler.
A large plain module can still request a recording after an exact redo.
Commands above the cache limit can consume checked declarations without retaining a new baseline.
Include a standard dependency whose error appears only when lowering demands a body.
Measure both the header edit and several later body edits because checking against the old headers forever can slow down every later request.
Change the same name from plain to generic to effect-bounded and back, checking that each new baseline recomputes both decisions.
Compare the first type, call and inferred effect reports after a successful edit with a fresh session.
Request a type or call report before the explicit check as well.
Allow a pending revision check only for the identical graph and symbol index.
If it fails, preserve the request’s own validation rules.
Test invalid exports in both the entry and a dependency because position queries can succeed even when whole-program checks fail.
Record a verified entry against the full symbol index only when no other unit or specialization can contribute reports for that source.
Use the complete pass for cycles through the entry, inline siblings, local specialization or WasmGC recursion groups.
Never use an entry recording as a whole-program result, an emission input or a later revision baseline.
When several displays need callback rows, share checked dependency bodies only within that cursorless inspection and require exact declaration identity.
Change the target behind two different callback factories and inspect both types before requesting a complete pass.
Validate exports on the first whole-program request even when a cursor query already checked the bodies.
Only an independently prepared snapshot can replace the baseline, so retained functions cannot form a chain through previous edits.
Keep the baseline’s [standard helper cache](../../../../compiler/program.dx) read-only during edits because each newly checked body retains its revision’s symbol index.
Compare `node bench/check-session.mjs --position` and `--large` for the same error in the entry and in an import.
The diagnostic walk can visit modules in a different order, so locate each module’s original functions before checking declaration identity.
Share a failed declaration diagnostic only within the recording for that graph and symbol index.
Keep export and test errors separate because a whole check validates exports before tests and a position query skips export validation.
After a recording fails, retry the requested positions with fresh symbols and dependency state.
Reuse independent bodies only when every cursor points into the entry source because the planner invalidates all its namespaces together.
Request a definition inside a retained dependency to check that a cursor outside the entry still visits that body.
To check retention, rotate calls through previously unused standard helpers and monitor resident memory across repeated passes.
The adapter shares that baseline through `adapter/copy-files` and calls `pipeline/prepare-edit` for editor requests.
Expand packed traits before planning reuse and collect the final index against the selected units once.
Compare sibling snapshots with fresh checks in `tests/editor.mjs` and assert checked function identity in `compiler/pipeline.test.dx`.
Keep module emission separate from cursor recording.
Plain adapter builds can retain one independent successful check through [`build/module`](../../../../compiler/build.dx).
Use the same revision plan and declaration identity checks as the editor and rebuild the symbol index, layout checks, exports and Wasm for each module.
Skip reuse when a baseline recorded `call/targets` predictions because the index stores them separately from the checked bodies.
Compare metadata on an unchanged dependency with a fresh build after editing its caller.
Selected exports and one-shot command builds still start with a fresh checking pass.
Measure the first follow-up request with `node bench/edit-query.mjs COMMAND.wasm [BASELINE.wasm]`.
Use `--site validate-offset` for a private compound result, `--site spelling-at` for a public one or `--site record` for a generic function.
Run `./dx test compiler/revision.test.dx` to check reuse through a cycle, full validation fallbacks and recovery.

For independent cases with the same directory grants, `--entry a.dx session -- --batch a.dx b.dx` accepts `entry b.dx` as a fresh session.
An internal batch can send `inspect-source ` followed by a JSON string for the virtual entry and one or more tab-separated inspections.
Put a tab before each `module`, `check`, `effects NAME` or `type LINE COLUMN` query.
Validate all queries before evaluating the first and keep the original reply bytes in order, separated by tabs on one line.
Revalidate every imported file when processing a later request, even for the same entry text.
Keep module emission out of public `check-source` and ordinary single-entry sessions.
Check a missing entry, an overlay followed by a disk build and a changed import before trusting a reused reply.
Every switch discards the current graph, documents and reply cache, even for the same path.
Keep entry switching out of public `check --stdio` requests.
Run `tests/commands.sh command-runner build-session effect-model` with a rebuilt command and include a denied entry followed by a valid request on the original file.

Preserve the directory grant for each path and use `symbol/for-pass` to isolate inferred results and cursor state.
Compare against fresh sessions with `node tests/check-session.mjs --compiler FILE.wasm --reuse` and run the `libraries` group for workspace and lockfile edits.

For a direct invocation from the checkout, run it with Wasmtime and grant the source directory with `--dir .`.
Use `--std --entry tools/find-files.dx build` to produce an executable command or `--std --entry compiler/lookup.dx emit main` to export the ordinary dX function.
Redirect stdout to a new Wasm file and check the exit status before using it.
The `build` query accepts no names or `--from`.
It checks that `main` is public, takes no arguments and returns unit.
The resulting `_start` lets Wasmtime pass arguments through WASI and keeps binary stdout free of a printed unit result.
Use `node tests/bootstrap.mjs lib/dx.wasm` to exercise the command and the in-memory compiler together.

The `build-inputs` query returns JSON with Base64 `wasm` and an `inputs` array of path and SHA-256 pairs.
Use `emit-inputs` with an ordered list of function names or `module-inputs` without names for the same report on a tool module.
For manual component assembly use `component-inputs` without names and pass the decoded `wasm` to `wasm-tools component embed`.
It adapts marked signatures for the canonical ABI while `module-inputs` preserves dX callback identity on ordinary exports.
Hash the snapshots read during compilation, including files verified by library resolution.
Reading the files again after compilation can associate new source with stale code.
Keep the report outside the binary and compare its decoded bytes with the raw `build` query.
Run `tests/commands.sh --compiler FILE.wasm launcher libraries git-libraries` to check reuse, mid-build edits, workspace grants and lockfile changes.
Measure repeated launches with `node bench/warm-run.mjs --compiler FILE.wasm --runs-only 11`.

Run `tests/commands.sh --compiler FILE.wasm search-cache` for tool modules.
Block compiler execution after warming a tool and edit the file it inspects.
A fresh answer verifies that only the tool was cached.
Edit the tool itself or an import and require a rebuild.
Warm two permutations of the same exports and verify both independently with compilation disabled.

The `mapped-build` query returns JSON with Base64 `wasm` and an ordered `positions` array.
Each body begins with its default position as `[ordinal, 0, path, line, column]`.
Instruction overrides use the same fields with a byte offset relative to the first instruction.
A two-field `[ordinal, offset]` row restores the default.
All coordinates start at zero and source columns count UTF-16 code units.
Resolve equal offsets in emission order and keep the last position.

Run `node tests/command-exports.mjs --compiler FILE.wasm` to compare one-shot and resident command exports.
Append one or more group names for a focused run.
Choose from `memory`, `scalar-memory`, `data`, `integer-data`, `data-runs`, `array-data`, `extern`, `indirect`, `active-elements`, `passive-elements`, `bindings`, `exports`, `globals`, `boolean-globals`, `text`, `declarations`, `errors` and `startup`.
Exercise both `declarations` and `errors` after changing `lookup/explicit-exports`.
Plain checks reserve implicit functions and test names while command builds reserve the generated entry point.
Pass resolved global, table and tag targets into the emitter so validation and lowering use the same declaration.
Use `bindings` to link providers and consumers across separate modules.
The command builder appends `main` as the final target and reserves the final label for `_start`.
The emitter queues each target once and passes its local slot to the binary writer for each label.
The wrapper calls the slot for `main` even when an earlier explicit export already selected that function.
Check alias identity and host calls in addition to inspecting export names.

## Checking source tools

Run `node tests/search.mjs --compiler "$PWD/dx.wasm"` and `node tests/select.mjs --compiler "$PWD/dx.wasm"` with a rebuilt command.
Use an absolute compiler path because the fixtures run outside the checkout.

The standalone selector compiles [span.dx](../../../../compiler/span.dx) once and passes each source and label through a fixed 64 KiB page.
Build the whole module so its re-exported memory and transfer functions are available.
Validate UTF-16 after the last page of each field because a surrogate pair can cross a page boundary.
The adapter returns written forms in closing order for syntax inspection.
For source queries it retains opaque WasmGC references to a compiled `selector/Request` and an indexed document.
Use `query-info` for the file scope, required literal and original replacement strings.
Check a file-scoped patch against both the selector library and the installed command after changing request handling.
The reader renders complete `--spans` records in batches.
For plain output and patch previews, call `preview-rows` only after validating the whole request and completing any requested check.
The count advances by complete rows.
A batch can end with one long match whose text the host inserts at the returned position from the original source.
Both the insertion position and the half-open source range count UTF-16 units.
Pass a callback to `run` to get one complete match per call, even when a match spans several lines.
For `--forms` and written ranges it packs at most 8,192 pairs of little-endian UTF-16 offsets into the shared page.
Consume the pairs before returning from the callback.
Slice original source at those offsets so nested matches share overlapping input.
The host flushes buffered rows before reading the next input.
Detailed matches carry optional head and name ranges in source order.
The patch adapter reports matches after validation and copies edited text only for writes, checks or `--source`.
A source-only request returns the edit count without sending each original range.
Copy at most 32,768 UTF-16 units per page and finish reading each result before reusing the page.
The selector checks include an edit that grows beyond one page and a host-independent caller with `:effects []`.
Run `tests/commands.sh --compiler lib/dx.wasm select tree-tools search-cache` to check reader offsets, reconstruct edits from previews and verify cache invalidation.
When timing repeated queries, alternate requests between two resident processes on the same files and compare the replies byte for byte.
Keep the source and label lengths in UTF-16 code units and test a source larger than one memory page.
Use [range.dx](../../../../compiler/range.dx) for the separate stdin inspection command.

## Checking local library graphs

Run `node tests/deps.mjs --compiler dx.wasm` to compare local reports and diagnostics with the default launcher.
Use `deps` or `deps-json` on the standalone command with the library directory in `--entry` relative to the workspace preopen.
The launcher passes `-- --manifest-root DIR` after `target`, `deps` or `deps-json` to recognize duplicate WIT paths even when a relative path steps above the workspace and back into it.
Use this root only when comparing paths and keep all loader paths relative to the preopen.
Keep [manifest parsing](../../../../compiler/manifest.dx) independent of file access.
The [library graph](../../../../compiler/library.dx) takes a loader and checks workspace boundaries before requesting a manifest.
Verify both a shared dependency reached through two branches and an edge back to an active ancestor.

For program queries the launcher selects `--library` when `dx.lib` exists beside the entry.
The graph supplies a resolver to `source/load-library`.
Resolve each import and inline namespace in `module/bind` before consulting the loaded namespace cache.
Keep the written alias and use the provider’s declared name for namespace identity.
Exercise a private import from a later file after its provider has loaded the same namespace.
The integration fixture in `tests/deps.mjs` checks shared opaque types, position queries and separate workspace and script grants.

## Checking pinned libraries

Run `./dx test tests/sha256.test.dx compiler/manifest.test.dx compiler/lock.test.dx` for pure checks.
Use `node tests/git-libraries.mjs --compiler dx.wasm` and `node tests/git-graph.mjs --compiler dx.wasm` to exercise the standalone fetch adapter, offline builds and transitive grants.
The adapter supplies an origin to `fetch-plan` or candidate lockfile text to `check-lock` on stdin.
The [lock resolver](../../../../compiler/lock.dx) checks every edge against the root grants and hashes each inventory before interpreting its manifest.
Read pinned namespace contents from the verified snapshot.
Test with a loader that counts reads and refuses access to files outside the inventory.

## Checking position queries

Use `snapshot.withChanges(path, changes)` to branch a workspace from sequential editor changes.
Compare both diagnostics and emitted bytes with a fresh snapshot in `tests/editor.mjs`.
Use `source/parse-count` after a load to distinguish parsing from import resolution in `compiler/pipeline.test.dx`.
The count includes a failed parse even when the cache keeps the last complete graph.
Use `node bench/snapshot-edit.mjs BEFORE.wasm AFTER.wasm` to measure an edit followed by a check with standard imports.
Query the original snapshot again after a rejected batch and after a successful edit to an import.
Use the pinned seed without `--candidate` for bootstrap checks if compiler dependencies changed since the command was built.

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
For [rename previews](../../../../compiler/rename.dx), track local binder offsets independently of the definition displayed by the editor.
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
Use `node bench/type-query.mjs --adapter ADAPTER.wasm` to measure unseen positions separately from cached replies.
Keep the position cache tied to the exact prepared program and symbol index.
Editor lookups retain one successful checking pass and replay source reports onto fresh cursors.
Preserve reports for aliases, inferred placeholders and other symbols that disappear from checked bodies.
Compare mixed type and definition requests with independent one-shot checks on those cases.
Use `symbol/focus` to resolve a cursor without appending reports to the saved pass.
Use `symbol/for-pass` for unrelated checks that need fresh inference state.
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
Compare `./dx definition --compiler dx.wasm app/hello.dx 6 6` with the same command without the compiler flag.
The standalone `effects NAME [NAME ...]` query resolves every function in the entry namespace through `pipeline/effects` before tracing any of them.
Share the body cache across roots in `effect/reports` and start a fresh traversal for each root to preserve independent paths.
For `effects --select QUERY`, intersect matches with the written document roots before looking up names.
This excludes inline declarations that could otherwise resolve to a same-named entry function.
Test empty and singleton selections with the same named report format as larger batches.
Return the same [S-expression](../../dx/references/commands.md#querying-host-access) in the session’s JSON `effects` string.
Exercise dependency edits with `node tests/check-session.mjs --compiler FILE.wasm --annotations`.

The standalone command takes `definition-at LINE COLUMN` and `type-at LINE COLUMN`.
For a one-shot inspection the launcher passes `inspect -- ROOT STANDARD LABEL COMMAND ...` to a rebuilt compiler.
The command shares coordinate and selector validation with the resident checker in `session-request.dx`.
Use `tests/commands.sh --compiler dx.wasm type-query local-compiler` to compare direct loose files with workspace queries, including malformed requests and missing answers.
For raw definition, reference and paired queries pass `-- --locations ROOT STANDARD` before position arguments.
For the resident checker it supplies both roots after `session check` at startup.
Apply the display function only to nonempty definitions in `pipeline/Prepared` so raw positions remain reusable with relative paths.
For `dx type --sexp`, the compiler renders each form in `pipeline/selector-forms`.
For saved and unsaved queries, compare the session's `forms` string with the one-shot output after removing the final newline.
Keep these labels independent of WASI directory grants and compare their rendered locations with the JSON responses for stdin, workspace files and standard modules.

[Position queries](../../../../compiler/position.dx) traverse the checked body and use caller-visible type names.
Before inferring display rows for record arguments, use `function/row-data` to rule out projections from records that cannot carry callbacks.
Keep callback inputs and returned callbacks as independent reasons to infer rows.
Compare `./dx check std/wasm.dx` with `./dx type --sexp --with-definition std/wasm.dx --select '(name (form fn))'` to catch repeated traversal of large call graphs.
Check record and callback projections in `compiler/position.test.dx` alongside the timing.
Reuse display rows only inside the completed editor pass that supplied their bodies.
Check the exact declaration and caller namespace before reuse because opaque fields can hide projected callbacks.
Bypass the cache for type arguments because specializations can expose different callback contracts.
Use `wrapper-query` to compare each standalone answer with the same query in a shared pass.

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

## Tracing trait views

Start with `prepare` in `compiler/lookup.dx`.
The first index resolves the original trait declarations and their parents.
When `compiler/view.dx` expands a view, rebuild the index and pass the expanded program to every subsequent stage.
Keep item substitution local to the method’s declaring trait and its ancestors.
Give generated method labels a fresh identity and no selectable source range.
Compare a fresh CLI query on the original declaration with a resident query after checking an implementation.
Reusing the written token lets a generated call replace the abstract signature with its own receiver type.
Check both the closed type name and the view parameter named `E` in `tests/trait-views.test.dx`.
Run that file alongside `tests/lookup.test.dx` and `tests/lazy-defaults.test.dx` with the rebuilt compiler.

## Tracing globals and startup

Start in `compiler/global.dx` for name lookup, mutability and annotations in the defining namespace.
Follow `body/global-initializer` for type and constant checks and `program.dx` for validation of unused globals.
Use `node tests/signatures.mjs --globals` for the global declarations and `node tests/command-exports.mjs --compiler FILE.wasm boolean-globals` for standalone boolean cells.
Keep raw constant reads in `emit/read-global` separate from function reads that normalize booleans.
A constant copy can carry arbitrary bits from an imported cell into a local one, so exercise the local read with a host value such as -17.
When folding a global read, validate each link before replacing it with a literal.
Test a local copy of a host value as well as a copy of a literal and check that editor queries still find the original binding.
Register host bindings in `program/Checked` and trace `emit/retain-import` before assigning local slots.
Keep function, memory, global, table and tag indices independent when writing a combined import section.
Run `tests/run-wasm.sh extern-refs` and the `extern` group of `tests/command-exports.mjs` against the same host reference tests.
Keep `extern/T` outside GC equality and casts.
Run the `constants` group to check reference globals and table initializers.
Check the origin and mutability of each global read through nullable wrappers and nested arithmetic.
Reject table reads before inferring an initializer so a table cannot recursively resolve itself.
Verify the resolved operations again before emitting the constant expression.

For aggregate constants, compare a concrete global with one whose declared type hides the layout.
A public initializer still needs a visible constructor name when its result is erased.
Run the standalone `gc-recovery` group and instantiate the rebuilt module twice to check that aliases share state only within an instance.
Check reordered fields and floating-point bits because ordinary function lowering can introduce local spills or runtime conversions that are invalid in constant expressions.

Trace active element segments from `program/check` through `body/active-elements` to `emit/active-elements`.
Retain them in declaration order across tables and lower offsets with the same code as active data.
Reserve exported function slots before lowering initializers so a stored callback and its export share identity.
Run the `active-elements` and `passive-elements` groups together to cover aliasing and function identity.

Resolve passive entries with `body/resolve-elements` in the defining namespace and reuse the declaration token in `emit/element-slot`.
Emit passive segments before declarative and active segments so their indices stay fixed as functions and tables become reachable.
Run `node tests/signatures.mjs --tables` for typed entries, generic callbacks, immutable globals and control flow.
Use the `indirect` group of `tests/command-exports.mjs` to compare ordinary and native entry points.
Group calls by their emitted signature when testing type reuse so unrelated changes in type numbering do not invalidate the check.
Use the written type for a call-site diagnostic and its underlying type for comparison through aliases.
Use `node tests/command-exports.mjs --compiler FILE.wasm passive-elements` for table and array identity, alias resolution, multibyte indices and per-instance drops.
Check unused imports, active segments on imported tables and cross-instance tag identity with `tests/command-exports.mjs`.
Trace `emit/retain-externals` for the global, table and tag indices used by explicit exports.
Queue exported globals and tables before draining reachable functions because an initializer or segment can be the only reference to a function.
Test a table alias by setting an entry through one label and invoking it through another.
Check a thrown exception against both an alias and a distinct tag with an identical payload type.
Verify aliasing by writing through one label and reading through the other because JavaScript can wrap a cell in distinct objects.
Trace `emit/global-slot` for dependency order and `binary.dx` for the shared index space of scalars and text literals.
Resolve aliases with `signature/underlying` before choosing a Wasm storage type.
The `program/Checked` record carries the optional start target into the reachability queue.
In `binary.dx`, literal globals allocate non-null arrays in their constant expressions.
Mutable cells can copy the reference before the initializer fills the arrays and calls the dX start target.
Only test suites defer text loads in `emit/finish-text`.
Resolve repeated loads after all initializers have claimed their globals so every use shares the same reference.
Retain direct reads for ordinary builds because a single load site can run in a hot loop.
Compare the data counts in `compiler/pipeline.test.dx` and run `tests/text.test.dx` for repeated loads, aliases and data drops.
Keep the data count and data section conditional on data because an initializer can run without text.
Run `node tests/command-exports.mjs --compiler FILE.wasm` to exercise both cases and a startup trap.
Run `node tests/signatures.mjs --items` to exercise aliased declarations, interleaved text literals and unreachable globals.

## Compiling tests

Compare complete file results across standalone sweeps because clearing one diagnostic can expose another in the same file.
To investigate blocked tests independently, split a temporary copy into single-test files with the required declarations.
Remove unrelated failing helpers from those copies because the compiler checks unused declarations too.
Rerun the original file to verify the fix.

Run `./dx test --compiler FILE.wasm tests/enum-values.test.dx tests/random.test.dx` from the repository root with a freshly rebuilt compiler.
Compare against the same command without `--compiler FILE.wasm`.
For a full migration sweep, omit the file names and count passed tests separately from files that fail to compile.
The self-hosting check compares default discovery with the files on disk.
Keep future source suites in that comparison automatically by naming them `*.test.dx`.
A file error prevents all its tests from running.

Use the standalone query `--std --entry tests/random.test.dx tests` to inspect the Wasm directly.
Use `test-list` in place of `tests` for a JSON report with `tests` rows of export name, start, end, line and column.
The `dx.tests` section carries the four numbers as little-endian 32-bit words in export order.
The runner requests `tests -- --table` or `tests -- --table --batch FILE ...` to reduce repeated instance startup in larger suites.
When present, `dx.test-list` contains the same JSON rows as the listing and the first test name exports a table in declaration order.
Use each case's original ordinal after filtering and instantiate the module separately for every seed.
Keep path and digest checks synchronous within each batch of at most 32 cache entries.
Limit asynchronous `WebAssembly.compile` calls for matching cached modules to `--jobs` and keep singleton and low-memory batches synchronous.
A rejected compilation must rebuild just that suite and preserve report order even when its neighbors complete first.
When changing cached test metadata, give incompatible readers separate cache versions and exercise both launchers against the same compiler and source path.
Keep the ordinary `tests` query's named function exports for standalone users.
Use `suite/position` for one-based scalar coordinates in both queries and slice the reported UTF-16 range to recover the expression.
When changing this layout, rebuild from the seed and check the new command against `tests/self-host-suite.mjs` before using it with the runner.
Its `inputs` field and the test module's `dx.inputs` custom section contain pairs of source paths and SHA-256 digests.
Library resolution records each manifest, every verified file and the lockfile with a null digest if absent.
Record workspace paths starting with `std/` as `./std/...` so the host can distinguish them from its own standard library.
Use `node tests/deps.mjs --compiler FILE.wasm` and `node tests/git-libraries.mjs --compiler FILE.wasm` for library cache checks.
Hash the text used for compilation before view expansion so an edit during compilation cannot label old code with a new digest.
Run `tests/commands.sh --compiler FILE.wasm dx-test doc-test local-compiler` for cache reuse, edits and replay.
The local compiler check also verifies the runner's exact arguments after editing a shared dependency.

Run `node tests/launcher.mjs --compiler FILE.wasm` for a warm run without Wasmtime and changes to compiler selection, standard sources and workspace grants.
Both queries report half-open UTF-16 ranges and accept `--test-block`.
Keep the listing path independent of Wasm emission and compare names and positions against the production runner.
Keep test declaration parsing in `test-case.dx` so position queries can check test bodies without importing the emitter.
Run `./dx test compiler/position.test.dx` to verify seed references and helper calls.
Follow `suite/compile` for test exports, `binary/with-custom` for source ranges and `standaloneSuite` in `tools/test-compiler.mjs` for runner integration.

Use `--entry a.test.dx tests -- --batch b.test.dx c.test.dx` to compile sibling suites within one set of directory grants.
Use `test-list` instead of `tests` to batch listings.
Use `--entry first.dx module-inputs -- --batch second.dx third.dx` to compile tool modules under the same grants.
Only `tests` and `test-list` accept `--test-block`.
For a batch with `--test-block`, send one JSON array of padded source strings on stdin, including the first entry.
Different blocks in the same file repeat its path in the arguments.
The compiler validates the array and entry count before writing any frames.
Each response starts with a signed decimal byte count and LF.
A positive count introduces the original Wasm bytes or a UTF-8 listing or module report with its final LF.
A negative count introduces a UTF-8 diagnostic of the indicated absolute length.
A failed entry leaves later entries runnable.
Share parsed documents and their lazy UTF-8 digests through `source/Cache` only after rereading each file and matching its path and complete text.
Keep namespace resolution and checking local to each entry.
To exercise changes between suites deterministically, replace an import when the WASI host receives the last byte of a frame.
Run `tests/commands.sh dx-test doc-test` to compare the bytes with separate compilations and check serial and parallel output.
Keep the large compiler suites independent when tuning group sizes and measure elapsed time alongside CPU time.
An entry with no tests emits a valid module with no function exports.
For Markdown, pass the padded block to `--std --entry guide/example.md --test-block tests` on stdin.
Keep `source/load` callable with the same three Wasm arguments when adding another source input.
A defaulted dX parameter still changes the exported Wasm signature.
Use `checkSource` in `tests/signatures.mjs` to exercise the host calling convention.
Trace the final test comparison from `emit/observe` through `compare-test` to `binary/snapshot`.
For `equal/same`, recognize the resolved standard function and preserve the call when checking for a renderer.
Use `arguments` to evaluate operands in source order and save them in parameter order.
Exercise reversed named arguments and a renderer that would trap if called before comparison or on success.
For text, the globals start as nullable references and the runner reads code units only when the failure tag is nonzero.
Tag 1 requests the ordinary comparison and tag 2 carries a validation report in the actual text operand.
Keep `emit/failure-tag` aligned with `comparison` in `tools/test-runtime.mjs`.
Use a matching compiler and test runtime when comparing failure reports with an older checkout.
Pass the shorter length to `dx.failure:prefix` and keep excerpt boundaries on whole scalars.
Check both long equal prefixes and a pair of supplementary scalars that share their first UTF-16 unit.
Run `tests/commands.sh --compiler FILE.wasm dx-test` to exercise full JSON paths, aliased calls and lookalike comparisons with the standalone compiler.
Compare deliberately failing tests as well as passing ones to check operand values, source ranges and replay instructions.
Assert expected output independently so a shared failure in both runners cannot pass as agreement.
Exercise this boundary alongside duplicate names, private helpers, Unicode columns and seeded replay with `node tests/bootstrap.mjs lib/dx.wasm`.

## Looking up declarations

Run `./dx run compiler/lookup.dx fn map < std/array.dx` to locate the name token of a generic function.
The result is `<stdin>:line:column` with one-based scalar columns.
The other kinds are `type`, `trait` and `global`.
Use a qualified name to follow an inline namespace alias.
Use `--from PATH` with the namespace’s declared path to query its own scope, including private declarations.

Supply multiple names for the same query kind to load and index the program once.
Results print one per line in request order, including repeats.
The first failure exits with status 1 and leaves stdout empty.

```sh
./dx run --read-dir . compiler/lookup.dx --std --entry std/reader.dx body open-group read numeric maybe-i32
```

With `--entry FILE`, lookup follows local imports under a directory grant.
For example, query the compiler’s own sources from the repository root.

```sh
./dx run --read-dir compiler compiler/lookup.dx --entry lookup.dx fn symbol/lookup
./dx run --read-dir compiler compiler/lookup.dx --entry lookup.dx --from source fn module/collect
```

Use a relative entry path under the grant.
The entry’s parent is the source root.
Every import `a/b` refers to `a/b.dx` there, even from a nested module.
A file registers its inline namespaces before any of its imports are followed.
`--from` accepts a loaded module path without the extension.
Locations use the containing file’s grant-relative path.
The entry’s own namespace is its filename without `.dx`.
With no `--entry`, lookup only reads stdin.

Add `--std` with `--entry` to resolve `std/` paths under the granted directory, including standard library cycles.
When the entry itself begins with `std/`, its owner keeps that prefix.
Without this flag the loader skips standard library imports.
The index ignores manifests and generated declarations.
Use `./dx definition FILE LINE COLUMN` for a checked reference at a use site.

### Checking a written signature

Use `signature` in place of `fn` to check one header and print its arrow type in the function’s declaring scope.
These examples exercise a higher-order generic function and the dX signature checker itself.

```sh
./dx run compiler/lookup.dx signature map < std/array.dx
./dx run --read-dir . compiler/lookup.dx --std --entry compiler/function.dx signature check
```

The first prints `(-> (array/T A) (-> A B) (array/T B))`.
The second prints `(-> symbol/T symbol/Definition (result/T T signature/Error))`.
A signature query checks ordinary parameter names, type arguments, visibility and alias expansion.
It accepts repeated discard parameters.
It requires explicit annotations and simple binders.
It resolves function type parameter bounds such as `(K hash/Hash)` and inherited requirements.
The printed arrow omits the bounds.
It does not check the function body.
Run `./dx check FILE` for full validation.

A single-result `import/fn` has a signature with positional parameters.
Asking for its body is an error.
Emitting a function that calls it includes the host import and adapts boolean and unit results.
For `import/values`, trace `function/import-results` through `signature/pair-results` and `host-call` in `compiler/emit.dx`.
Use the `link` group for separately compiled providers and consumers.
Inspect `host-binding` for the native import and `direct-host` for the decision to reuse it.
The host adapter normalizes booleans before packing results or returning them through the native entry.
For an unchanged native signature, compare the function itself across re-exports, table entries and references.
Use `binary/FunctionSlot` to distinguish provisional host slots from local slots that move past the final imports.
Trace `emit/import-order` and `binary/write-imports` to see how host calls, references, names and exports acquire their final indices.
Test with getters that return different functions for the same field and call them in reverse declaration order.
Run the `order` group in `tests/command-exports.mjs` alongside `link` to check that pruning preserves the remaining lookups.
Test an incompatible import without a call site in a plain module and check unused imports separately in a command.
Check reference identity across re-exports and both reference forms in `tests/command-exports.mjs`.
Also check their static types because `ref/func` erases the native signature and `ref/values` preserves it.

### Checking a local import graph

```sh
printf '%s\n' '(fn f [] i32/T 1)' | ./dx run compiler/lookup.dx check
./dx run --read-dir . compiler/lookup.dx --std --entry compiler/lookup.dx check
```

Pass no names or `--from`.
The first command prints `f (-> i32/T)`.
The second checks the lookup command and its local dependencies, including unused private functions and inline namespaces.
It prints qualified names and arrow types in loader and declaration order only after the graph passes.

When a caller masks a broken import, follow `program/check-units` and `postorder`.
After a failure the checker visits unchecked dependencies before reporting a caller error.
Preserve loader order for function listings.
Use `program/ordered-declarations` to collect host imports, data segments and element segments from dependencies before their importers.
Check overlapping writes across namespaces and use both named passive segments after instantiation.
Test a broken dependency alongside an invalid call, then fix the dependency and verify that the call error reappears.

For a single entry expression, `program/check` checks the body against `i32/T` and records its synthetic definition in `Checked.expression`.
Raw `emit main` uses that definition directly.
Keep it out of the symbol index so `(main)` cannot resolve to its own wrapper.
Give synthetic tokens empty spans so type and definition queries only see written source.
Exercise both raw emission and file loading with imports when changing this path.

`symbol/collect` checks function, type, trait and Wasm binding names before indexing them.
Keep the identifier token from the generic header or mutable binder for diagnostics.
When adding an instruction, check its reserved spelling in `compiler/name.dx` and test both a supported shape and a nearby unimplemented shape.
Test symbolic operators through a public namespace as well as directly in the entry file.
An invalid character in an entry name can hide a missing check on the qualified name of an operator.
The scalar, vector and atomic memory instruction table in `compiler/memory-op.dx` supplies both the validator and the body checker.

Use `name/primitive` for built-in types without arguments.
Check other built-in names at declaration time too.
For example, an unused alias named `array/T` must fail even when no annotation attempts to instantiate the array constructor.

Check unused types through `check-type` in `compiler/program.dx`.
For declaration errors, include an unused imported declaration in `compiler/program.test.dx` and assert the defining file and token.
A constructor or call in the test can mask missing checks by resolving the declaration on demand.
Imported standard modules supply declarations without checking their bodies.
Set a standard module as the entry to check its own functions.
Run `./dx check --compiler FILE.wasm std/result.dx` to exercise the launcher’s namespace selection.
The [release workflow](../../../../.github/workflows/compiler-release.yml) checks every standard module through this path.
A successful program using an import only proves that its reachable definitions compiled.

Use `./dx check FILE` for full program validation.
This migration query checks function signatures and bodies within the supported subset.
It does not independently validate every unused type or trait declaration.

### Emitting a plain module

Use `module` to compile a library for a host or another Wasm module.
It takes no names or `--from` and adds no WASI command wrapper.
The entry file exports its public functions by default.
Use `(module/exports explicit)` to expose only declared exports.

```sh
printf '%s\n' '(fn answer [] i32/T 42)' | wasmtime run dx.wasm module | wasm-tools print -
```

Run `tests/run-wasm.sh --modules --compiler dx.wasm` to exercise module linking, aliases and exports without functions.

### Emitting an executable function

Pass one or more distinct public function names to `emit`.
The command checks the local graph and writes a binary module to stdout only after every reachable function lowers successfully.
Inspect the output with `wasm-tools print -` or pipe it directly to a runtime.

```sh
printf '%s\n' '(fn double [(x i32/T)] i32/T (* x 2))' |
  ./dx run compiler/lookup.dx emit double |
  node -e 'const bytes = require("node:fs").readFileSync(0)
    const module = new WebAssembly.Module(bytes)
    console.log(new WebAssembly.Instance(module).exports.double(21))'
```

This prints `42`.
Use `--entry` and a read grant as for graph checks.
Each requested name becomes an export in request order.
Select monomorphic entries.
Missing, private and duplicate names fail the whole request.
Exported functions share one queue of reachable helpers and one table of literals.
Reachable generic helpers specialize at concrete calls, including nested arrays and named types.
Check `signature/expands` for the expanding recursion guard shared by function specialization and heap layout.
It uses reference identity to recognize a previous argument inside a wrapper.
When optimizing `inference/substitute`, keep freshly constructed types distinct even if they have no arguments.
Check both recursive resets and the three-slot specialization model in `compiler/program.test.dx`.
Follow `instance/check` for the local graph and `instance/expanding` for the ancestry check shared with emission.
Keep the checked signature and optional expression together in `body/Function`.
Both `program` and `instance` consume it so the specialization checker can inspect a function without importing the program checker.
Check `./dx check compiler/program.dx` as well as `./dx check compiler/lookup.dx` after moving a shared type.
Keep both branches and unused lambda bodies in `demand/references` even when the emitter can discard them.
For a standard generic function or native reference, mark its declaration with `function/target-bit` in the caller’s `generic-targets`.
Set all bits for local generic references and use `body/method-op` for checked methods because later specialization can select any implementation.
The specialization graph compares partial masks only with checked standard generic declarations.
Include standard functions with explicit effect permissions, even when the entry is local.
Keep every generic function and every caller with a saturated mask whenever the graph contains any generic declaration.
A collision requires the full walk with declaration identity checks.
For editor isolation, `instance/independent` can skip that walk unless all bits are set.
Check saturated masks with `demand/references` because a caller of standard helpers alone can set every bit.
Exercise same-offset local and standard targets and the saturated case in `compiler/revision.test.dx`.
Exercise the direct, native and method paths with `./dx test --filter "non-generic caller" compiler/diagnostic.test.dx`.
Normalize substituted receivers before resolving trait methods so aliases and substitutions retain the same dispatch as emitted calls.
The types `i32/T`, `bool/T` and `unit/T` use Wasm `i32` storage.
Exported functions accept any nonzero integer as true and ignore the host value of a unit argument.

To compile the reader and its diagnostics together, run the following command.

```sh
./dx run --read-dir . compiler/lookup.dx --std --entry std/reader.dx emit read location diagnostic format-error | wasm-tools print -
```

Use `checkReader` in the comparison suite to pass packed UTF-16 input and inspect the result through exported accessors.
The fixture exposes selected private helpers and their signature types in a test copy.
Inspect `separator`, `atom-end` and `comment-end` there for text scanning.
Use `delimiter` to see integer array construction and UTF-16 conversion.
Use `maybe-i32` to inspect a floating-point input and the nominal marker for the returned option.
Use `field-context` or `open-group` to inspect the pending forms and reusable group frames.
When changing `Pending` or `Frame`, update the constructors in `checkReader` and run `tests/commands.sh --compiler FILE.wasm forms-emission`.
The emitter checks each imported standard function once per module and shares its typed body across specializations.
Use `advance` to inspect a recursive function returning a nonrecursive record.
Read its result with `struct.get` using `(type $position (struct (field i32) (field i32)))` as in `checkReader`.
The two fields hold the line and column.
Use `location` and `diagnostic` to exercise `text/format` with text and integer fields.
The generated module measures and writes decimal digits without allocating a temporary string for each number.
Use `format-error` to inspect enum payload casts after tag checks.
The `failure` helper in `checkReader` constructs each reader error in a separate module and passes it to the compiled formatter.
Supply text from another WasmGC module with a `(ref $text)` result and `(type $text (array (mut i16)))`.
See `checkTextEmission` in [the comparison suite](../../../../tests/signatures.mjs) for a runnable adapter.

To inspect the recursive layout of a syntax tree, emit `read` from `std/reader.dx`.
The record, enum cases and array of children share a recursion group.

To follow a callback across a generic call, emit `valid-path` from `compiler/module.dx`.
Look for the declared function reference, the closure struct and the call through the predicate in `array/any`.
For a complete import graph, run `./dx run --read-dir . compiler/lookup.dx --std --entry compiler/source.dx emit load | wasm-tools validate -`.
See `checkSource` in the comparison suite for an in-memory file provider and a consumer of the generated program.
The exported Wasm function takes the entry path, a loader closure and the standard library flag.

For diagnostics check stderr, a nonzero exit status and empty stdout.
See [migration tests](migration.md#executable-output) for coverage.

### Scalar operators

Resolve the namespace with `symbol/scalar` before translating named operators to symbols in `body/scalar-operator`.
Test the same call through the default numeric prefix, an aliased standard import and a user namespace that owns that prefix.
Keep only namespaces without source files such as `std/eq` in `source/intrinsic`.
When adding a standard file to a previously intrinsic namespace, keep scalar aliases in `symbol/scalar` and update `source/intrinsic`.
Verify a type, an operator and a library function through the same alias.
Run test discovery with both loaders to catch missing files in either path.
An ordinary import can hide an intrinsic even when it supplies no matching member.
Check diagnostics against the written token.
For collection and text aliases, run `./dx test tests/standalone/import.test.dx` alongside the namespace shadowing tests in `compiler/body.test.dx` and `compiler/program.test.dx`.
Check a local namespace both with and without its own `T`.
Use the written name for ordinary lookup after resolving an operation because the canonical prefix can refer to another import in the caller.

Use `node tests/signatures.mjs --numeric` to check that named and symbolic forms produce identical binaries.
Group related operators into a single module with several exports to share compiler setup.
When testing exact float payloads, convert the result to integer bits inside Wasm before it crosses the host boundary.

### Native wide arithmetic

Use `signature/packed` to resolve the standard pair and `pack-results` when the caller needs a pair value.
Native results and destructuring can consume the low and high words directly in that order.
Check an ordinary pair value alongside direct and swapped returns, then rebuild the recovered module twice to catch repeated boxing.
Run `node tests/signatures.mjs --simd --quick` to exercise the arithmetic against BigInt and `std/wide` in Wasmtime.
Use `node tests/signatures.mjs --compiler FILE.wasm --simd --adapter ADAPTER.wasm` to compare both builds.

When adding proposal instructions, also exercise `node tests/launcher.mjs --compiler FILE.wasm`.
A successful Wasmtime invocation can miss a rejection by the JavaScript host during import inspection or resident builds.
Keep validation before output publication and check that a command combining proposal instructions and host imports still requires its grants.

### Continuations

Run `node tests/signatures.mjs --continuations --quick` for one-shot execution, null traps, binding order and native result packing.
In `body.dx`, follow `fresh-continuation` for a generic reference inside a direct bind or resume and `new-continuation` for an expected callback signature.
In `layout.dx`, the continuation depends on its corresponding `FnRef` node, including when a recursive record closes the cycle.
In `emit.dx`, save the callee before evaluating arguments and reload it last for the Wasm instruction.

When testing a nonempty `cont/bind`, return the bound continuation from one function and resume it in another.
Immediate resumption can consume a stray argument left on the operand stack and mask a bind that kept the original signature.
Check that `cont.bind` names a destination type with fewer parameters and run `tests/commands.sh proposals`.

Trace `body/resolve-tag` for the payload and reply signatures of local and imported tags.
A tag with replies cannot be thrown or caught as an exception.
A suspension handler binds the payload followed by the captured continuation.
In `body.dx`, `handler-scope` checks payload patterns and reserves all names before checking the body.
Keep one original token per payload for the emitter and wrap the resolved body with `project-handler` after sibling inference.
Run the `exceptions` and `continuation-recovery` groups with the standalone compiler to check rethrow identity and resumption.
Use Wasmtime for the record payload test because the experimental V8 stack switching optimizer can abort on a field read followed by resumption.
In `emit.dx`, `resume-arms` creates blocks in reverse clause order so the first ordinary handler targets the innermost block.
Switch clauses appear in the Wasm handler table without introducing a block.

Wasmtime 48 uses the canonical type index to look up a switched stack.
If a reachable function switches stacks, `lower-module` repeats lowering with the concrete outgoing signatures registered first.
Test this by executing a peer that resumes the outgoing stack.
A validator alone cannot detect a failed runtime lookup.

Validate recursive layouts independently with `wasm-tools validate --features stack-switching`.
Wasmtime can reject execution when a continuation uses GC allocation even if the binary passes validation.
Keep an executable fixture with scalar arguments alongside any validation-only fixture.

### SIMD operations

Start with `compiler/simd.dx` for the opcode, dynamic operands and immediate kind.
The operand count excludes lane indices and shuffle masks.
In a replacement, the scalar operand follows the lane index in source.
Keep only evaluated operands in the typed expression so early exits preserve their order.
Use `binary/unsigned` for the opcode after the SIMD prefix and append immediate bytes after it.

Use `reader/lanes` with an exclusive bound of 256 for literal bytes and 32 for shuffle selectors.
Pass the resolved operation and its argument form to `reader/try-wide` after checking arity.
Use the form in `reader/LiteralError` for vector diagnostics so the location survives decoding and default validation.
Run `./dx test compiler/program.test.dx` for rejection cases.
Use `checkVectors` in `node tests/signatures.mjs --numeric` to compare executed results with expected values.
Keep vectors inside Wasm and return scalar lanes to JavaScript.
Inspect both 64-bit halves for operations that change lane width and use integer bitmasks for comparisons.
Use `checkVectorMemory` for Wasm32 vector loads and stores and `checkMemory64` for 64-bit addressing.
For integer syntax use `reader/maybe-i32-literal` on the original form or `decimal/is-integer` on its spelling before a width-specific conversion.
The numeric helper `reader/maybe-i32` only sees the rounded binary64 value.
Test with a fractional token that rounds to an integer and a nonzero token that underflows to zero.
Run `./dx test tests/standalone/memory.test.dx` for runtime behavior and `node tests/signatures.mjs --memory --quick` for static offsets and traps.
A lane load takes the same dynamic operands as a lane store and produces a new vector.
Use the explicit store flag for the result type and emit the lane index after the memory immediates.

### Inspecting host imports and memory

To inspect the scanner with just one callback, run the following command.

```sh
./dx run --read-dir . compiler/lookup.dx --std --entry tools/search.dx emit pattern scan | wasm-tools print -
```

Run `node tests/command-exports.mjs --compiler FILE.wasm scalar-memory` for all scalar access widths against host memory.
Keep the opcode space, value type, natural alignment exponent and operand count together in `memory-op/maybe-find`.
Atomic opcodes overlap scalar memory opcodes, so use the instruction kind when checking options and results.
Run `node tests/command-exports.mjs --compiler FILE.wasm atomic-memory` for worker waits, packed updates and host comparisons at both address widths.
Use `memory/address-type` to resolve address aliases in the declaring namespace.
Route memory operands through `memory/lookup` so type queries render full limits only at the selected use.
Exercise a width change in `tests/editor.mjs` with a matching immutable offset global so the client remains unchanged.
Keep full unsigned page limits and offsets as i64 words until `binary/unsigned64` encodes them.
The standalone emitter assigns local memory indices by first use.
When comparing raw memory sections, arrange first use in declaration order or compare by exported identity.
Use `node tests/signatures.mjs --numeric` to check numeric conversions and the encoded alignment on a second memory since valid alignment hints can produce identical runtime results.
Before using a new primitive in compiler source, build a seed that can emit it and verify the seed with a fresh rebuild.

Trace `memory/segment` for active and passive declarations and `emit/data-segment` for offset dependencies.
Reserve the first indices for active initializers in declaration order.
Assign passive indices through `memory/data-slot` as memory and array instructions become reachable.
Match named segments by declaration token and share equal bytes only between anonymous literals.
Start the text pool after all emitted active and passive segments.
When testing multibyte indices, retain the preceding segments with active initializers or reachable uses.
When testing a pooled literal, use a dynamic index and inspect the data section so constant folding cannot bypass the test.
Check recovery and recompilation separately in `wasm-interface`.
Recovered source includes unused declarations, while rebuilding can omit them and renumber retained segments.
Run `node tests/command-exports.mjs --compiler FILE.wasm data` for bulk operations, multibyte indices and early returns.
The shared fixture also runs under `tests/run-wasm.sh wasm-sections`.
Test the memory-only path without a synthetic start function as well.

Use `integer-data` to compare the bytes of both segment kinds with independently encoded integer runs.
Keep quoted 64-bit values out of floating-point conversions.
The exact decimal boundaries are covered in `tests/decimal.test.dx` and `compiler/program.test.dx`.

Use `data-runs` to compare single rounding, explicit NaN payloads and mixed lane groups with independently assembled Wasm.
Keep NaN fractions as integer bits until writing the data section.
For fixtures shared by library and command builds, use `fn/private` with explicit exports to avoid duplicate labels from automatic library exports.

Run the `array-data` group in the same command to check packed and numeric arrays against the same segments.
Use `memory/data-slot` for both array instructions and bulk memory instructions.
When a strict operand exits, propagate that exit through enclosing operations before selecting a storage type.
The nested `byte-array/length` case in `tests/array-data.mjs` checks this path.

The module imports `search.hit` and exports the scratch memory.
For `scan` or `scan-folded`, pass a final zero for individual hits or append the UTF-8 path and colon to the input and pass that prefix length in bytes.
The latter mode needs one additional 64 KiB page after the prefix.
A positive line number identifies the original byte range of a single hit, including an oversized row.
Line zero carries complete formatted rows separated by LF.
Both ranges exclude the final newline and expire when the host returns.
Use the return value of the scan for the match count since one callback can carry many rows.
Replace `pattern scan` with `walk add-entry` to check that only the traversal imports remain.
Run `node tests/bootstrap.mjs lib/dx.wasm` to exercise both modules with the rebuilt compiler.
Use `node tests/signatures.mjs --exports` to run a WASI byte echo through Wasmtime and test multiple memories.

### Checking pipeline stages

In `compiler/body.dx`, `pipe-input` nests earlier stages and `pipe-call` inserts the previous result after the call head.
Route `get` through `infer` for ordinary record lookup.
In `std/reader.dx`, `field-context` counts the implicit receiver only for a direct `with` stage after the pipeline input.
Check the written occurrences of shorthand fields as well as the runtime result when changing that rule.
Send other symbol heads through `invoke` with `:stage true` so namespace aliases and shadowing resolve before intrinsic selection.
Only admit operations whose first operand evaluates the incoming value.
Use `pipeline-intrinsic` for collection reads, record copies, propagation and `apply`.
For an `apply` stage the incoming value is the callee and only written arguments consume parameter slots.
Check `dx calls --bindings` against the flow reader with a computed prefix and an annotated local because `as` leaves the inner callee span in the report.
Use `value-call` for binary arithmetic, SIMD and ordinary functions.
Memory instructions name a memory before their runtime arguments, so skip their lookup in a pipeline.
Keep `try/result` and `try/option` in their enclosing scope so failures return from the correct callback and later arguments stay unevaluated.
Fall back to `ordinary-call` for other names so special forms cannot consume the input in a binding or type position.
Keep a specialized head intact and pass the reconstructed call to `infer` for ordinary generic argument checking.
Retain the written stage token and arguments so symbol lookup, rename and diagnostic locations refer to the original text.
Preserve the complete pipeline span for the final expression so a binding can find cursors in its initializer.
Report the final result only on the written `|>` token inside that span.
Synthetic prefixes start after the shared operator and must never overwrite its answer.
Use `tests/pipeline.test.dx` for runtime order and the compiler’s diagnostic, position and pipeline suites for invalid stages, navigation and effects.
For repeated unary names, `repeated-pipe` builds ordinary call prefixes for the iterative generic and local application checkers.
For mixed fixed signatures, `fixed-stages` resolves from the outside in and `fixed-pipe` checks each argument in evaluation order.
Check both spellings of the stage and keep intrinsics, extra arguments and unresolved callbacks on the general path.
Exercise module emission as well as checking when increasing depth.
Alternate declarations with callback parameters and include pairs of repeated calls because the emitter must suspend counted loops as well as individual calls.
Run the [pipeline benchmark](../../../../bench/README.md#pipeline-depth) after changing this dispatch.
Exercise long flat forms on both the CLI and the in-memory adapter when lowering them into recursive checker calls.

### Checking one function body

Use `body` with the same inputs and options as `signature`.
This example prints `(-> i32/T i32/T)`.

```sh
printf '%s\n' '(fn abs [(x i32/T)] i32/T (if (< x 0) (- 0 x) x))' | ./dx run compiler/lookup.dx body abs
```

The dX checker accepts unit, booleans, text, integral i32 literals, parameter and local references, `let` and `let/*` bindings with nested pair and record patterns, `do`, `if`, boolean operators, i32 addition, subtraction, multiplication and comparisons.
It checks both branches, even for constant conditions.
Calls can be recursive because only the selected function’s body is checked.

Use `./dx run --read-dir . compiler/lookup.dx --std --entry compiler/module.dx body begin-scope bind collect` to exercise map and set constraints.
Inspect `declaration/Function` for the resolved bounds and `trait/check` for the check after argument inference.
A type parameter can use the bounds of its own binder.
A concrete key needs an implementation of each required trait, including parents.
The checker uses `ref/same` to compare declaration identities.
For methods, inspect `trait/method-signature` for the specialized inputs and result and `trait/resolve-method` for the concrete implementation.
For `method`, the first parameter is `Self`.
For `method/static`, a written type or an inferred `_` selects the implementation and all declared parameters are ordinary arguments.
Both forms store the receiver type separately in the typed call.
In `trait/method-signature`, check the dispatch form before `derive/check`.
Use an argument type without an implementation when testing a factory called with `method` so a misleading missing implementation error cannot pass unnoticed.
For `method/ref` with an inferred receiver, follow `trait/reference-shape` and `body.dx`’s `method-call`.
An instance method takes its receiver from the first input while a static factory takes it from the expected result.
For either static form, resolve the result constructor in the declaring trait’s namespace and collect the `Self` slot with `inference/collect`.
Test an imported alias alongside an unrelated constructor with the same spelling to catch accidental name matching.
Test zero arguments and an input whose type has its own implementation so accidentally consuming the input as a receiver is observable.
Run `node tests/packed-view.mjs --compiler FILE.wasm` to check executable references, diagnostics and imported source positions.
Use `pipeline/prepare` in [pipeline tests](../../../../compiler/pipeline.test.dx) for view diagnostics and type queries because a direct call to `program/check` skips view expansion.
Validate written parameters before creating synthetic names and preserve the item token when expanding each binding.
Check the original trait method, the generated pack declaration and two differently specialized calls through an import.
Use `./dx run --read-dir . compiler/lookup.dx --std --entry std/json.dx body decode` to check a generic static call.
Parameters and the result can refer to associated types.
The typed call retains the declared parameter types so an argument that always exits cannot hide a mismatched implementation.
Follow `trait/receiver-template` for parameter order and `trait/structured` for matching a nested or repeated receiver pattern.
For unused trait declarations, follow `trait/check-trait` through `abstract-members` and `resolve-header`.
Test the declaration in an imported file without an implementation, default or call so no later check can mask the error.
In `signature/method-context`, keep direct items first and defer inherited conflicts until the annotation uses the name.
Check a shared ancestor, two independent parents and a local declaration with the same name.

For unused implementations, follow `trait/check-overlap` and `overlap/matches`.
Trace method labels through `check-labels` and target signatures through `check-required` and `check-target` in `compiler/trait.dx`.
Keep the receiver parameters before method variables and compare their binder identities even if their names coincide.
Inspect the target header alone when checking receiver bounds so private result inference cannot reenter the same method call.
Pass `body/resolve` to `trait/check-declaration` and `trait/resolve-method` when comparing the result itself.
Keep the body checker out of `trait.dx` so an edit to `body.dx` can reuse checked trait and signature declarations.
Exercise inferred private defaults and overrides through specialization, effect checking and emission with `./dx test compiler/program.test.dx tests/default-method.test.dx`.
Trace inherited requirements through `check-parents` and `derive/check`.
Map only target bounds in receiver slots back to the receiver binders.
A method variable with the same name cannot supply evidence for the whole receiver.
Exercise declaration diagnostics without a call and verify dispatch through a closed alias with `node tests/signatures.mjs --implementations`.
Use declaration tokens to distinguish variables and reject a binding when the proposed type contains the same variable through earlier bindings.
A visited mark for the occurs check lasts for one proposed binding.
A successfully unified pair of resolved nodes remains equal for the rest of that match because substitutions only grow.
Keep these two caches separate and local to the match.
Run `./dx test compiler/overlap-witness.test.dx compiler/overlap.test.dx` to compare against concrete substitutions and exercise repeated subterms at depth 40.
Keep the internal `[values]` result vector distinct from a single type parameter, including when it has zero slots.
Run `./dx test compiler/overlap.test.dx compiler/pipeline.test.dx tests/callback-impl.test.dx tests/native-impl.test.dx` for receiver overlap, queries and dispatch.
When comparing Wasm before and after a query, export the function containing the call so tree shaking keeps it in both command and module output.
Use a separate minimal entry point for unused implementation checks.
Keep a symbol token on synthetic definitions because `symbol/spelling` expects a symbol even when the receiver is a group.
Use the receiver form separately for type annotations and diagnostics.
Check `trait/method-bounds` when a method adds its own parameters after the receiver variables.
Exercise both paths with `tests/nested-impl.test.dx` and `tests/generic-methods.test.dx`.
Derived equality and hashing use the same work queue as named functions so recursive payloads can refer to a method being emitted.

Run `node tests/signatures.mjs --items` for associated type inference and method dispatch.
Inspect `signature/Bound.items` for a constraint like `(C (Cursor (Item A)))`.
For inherited items inspect the bound of the declaring trait in `signature/constrain`.
Follow `trait/learn` to see which known receiver supplies evidence and `trait/check` to verify the resulting specialization.
If an inferred callback input hides a missing trait obligation, check `trait/associated` before changing callback inference.
Test a concrete receiver and an unbounded parameter with both inferred and annotated callbacks.
Run `node tests/check-session.mjs --compiler FILE.wasm --items` for exact diagnostics through imported aliases.
Resolve an implementation’s member definitions in its own namespace and the method signature in the trait’s namespace.
Check `iter/of-cursor` for an associated result and `lookup/get` on a map for an associated parameter and result.

Pass `trait/resolve-item` to `symbol/collect` so the signature checker can resolve concrete projections without importing the trait checker.
Enable `:can-project true` only for function and method headers, including test wrappers.
A callback permission in a record or alias still needs the host import’s own header context for a type query.
Run `./dx test --filter "host permission queries" compiler/position.test.dx` after changing this boundary.
After changing imports, run `./dx check` on the affected files as entry points as well as on `compiler/lookup.dx`.
For `type/of` follow `signature/project`, `inference/substitute` and `trait/concrete-item`.
When forwarding a projection, look up equalities on the replacement binder before retaining a symbolic projection.
Use `tests/projections.test.dx` for delayed callbacks and source order and `tests/transfer.test.dx` for constraints across receivers.
Check the expected type in `pending-projection` before inspecting operand syntax.
Exercise the same expression directly and inside `if`, `let` and `do` in `tests/standalone/projection.test.dx`.
Include a receiver supplied by another deferred callback and check that a call without receiver evidence terminates with a diagnostic in `compiler/program.test.dx`.
When an item determines another bounded parameter, inspect `trait/learn-bounds` in reverse parameter order.
The `deep` call in `tests/item-inference.test.dx` needs two steps from one operand.
Check both positive and negative emission cases in `checkProjections` in `tests/signatures.mjs`.

For defaults, run `./dx run --read-dir . compiler/lookup.dx --std --entry compiler/source.dx body load`.
The printed arrow includes the trailing boolean.
Direct calls may omit it or name it with `:standard`.
Use `call/plan` to inspect written values and omitted slots.
Keep supplied arguments in written order and look up each parameter by its slot.
Trace bare references through `check-operands` for fixed signatures, local receivers and immediately applied lambdas.
A later callback slot can resolve an earlier use of the same binding or an alias.
Use `infer-inputs` for generic retries that depend on type variables.
Test a callback inside a sequence with an unconstrained result because an expected result can hide a missing input hint.
Check `body/Argument` for the final slot and label.
Only direct calls wrap optional payloads and insert omitted values.
A stored function and `apply` take the complete arrow.

Explicit calls put the type arguments in the call head.
For example, `((list/empty Frame))` has one type argument and no value arguments.
Use `_` for individual unknowns, as in `((pick i32/T _) 1 true)`.
Nested holes such as `(-> _ _)` can resolve independently.
The numeric subset includes `i64/literal` with signed decimal text, `f64/reinterpret-i64`, `f64/from-i32`, `i32/truncate-saturating-f64` and `f64/=`.

For nested calls, run `./dx run --read-dir . compiler/lookup.dx --std --entry compiler/coverage.dx body expand strings product`.
In `expand`, the result of the outer fold guides the inner empty list.
In `strings` and `product`, the callback signature supplies the option declaration while the payload determines its element type.
Use `body branch sibling-hint learn-siblings collect-arms finish-inputs` on `compiler/body.dx` to trace deferred expressions.
Use `inference/progress` to retry pending callbacks when a binder gains a concrete type or a partial shape becomes more specific.
Counting occupied slots alone misses a refinement from `Step A B` to `Step i32/T B`.
For generic arguments, record concrete bindings before the attempt and the guide revision after it.
This lets another argument trigger a retry without making an unresolved nested call repeat its own work.
Test the same alternatives under both an `if` and a generic function that accepts one shared type.
Test arm permutations in separate functions because a shared enclosing choice can supply evidence that masks an order dependency.
Include a cycle with no known input to check termination.
In `named-call`, preserve a partially inferred nominal result when specialization still needs an argument.
Check that two factories can supply complementary slots and that a bare result variable still needs independent evidence.
Only use a partial constructor as evidence for the expression that produced it.
Check the form identity in `partial-result` so an unresolved nested argument cannot supply the outer result type.
When that check succeeds, retry a call if the sibling fills an open slot in its result.
Use the syntax checks in `gains-evidence` only for expressions that have no partial result yet.
Follow `signature/open-type` and `annotated` for holes in local annotations and `as` expressions.
Each written hole has its own token even when an alias reorders or discards arguments.
Use `inference/require-complete` when a diagnostic needs the first missing binder.
Test an alias that keeps its first argument alongside one that keeps its second argument to distinguish identical `_` spellings.
For constructor queries, follow `constructor-result` in `compiler/body.dx`.
Check the owner name, case name and each hole separately.
A definition can resolve through name lookup even when the cursor never received the instantiated type.
Report local constructor holes again after repeated operands have unified their types.
The binder can belong to the declaration, so report the type at the original argument token before expanding aliases.
Check the whole owner and individual arguments separately with `type --select (atom _)` in a checker session.

An immediate `apply` of `variant/fn` uses `make-variant` with the payload starting at slot two.
Direct `variant` starts at slot three.
Keep both spellings in `gains-evidence` so an omitted owner can learn from a sibling and supply the missing payload type in return.
For a delayed local case reference, follow `local-callback` into ordinary lambda specialization.
Run `./dx test --compiler FILE.wasm tests/variant-functions.test.dx` and `node tests/signatures.mjs --exports` to compare immediate and direct construction byte for byte.

Direct calls and `apply` infer type arguments through arrays, named types, aliases and callback signatures.
An earlier argument can supply the expected type of a later one.
An expected result can fill in missing type arguments.
A generic function used as a value needs enough evidence from the callback type to resolve its own parameters.
Follow `inference/partial` and `inference/collect-result` when a known callback input determines an unknown output.
For example, this checks a call in which the list and predicate determine the type of the empty accumulator.

```sh
./dx run --read-dir . compiler/lookup.dx --std --entry std/list.dx body filter
```

Trace `delay` and `target` in `compiler/body.dx` for a plain alias of a generic declaration.
A `Generic` local retains the declaration and each use runs ordinary specialization.
For forwarding lambdas, follow `forwarding` and `applied-lambda` to see how the declared slots guide the caller’s arguments.
Run `./dx test --compiler FILE.wasm tests/vector.test.dx tests/generic-apply.test.dx tests/parameters.test.dx tests/enum-defaults.test.dx`.

For native references, trace `native-reference` and the `Native` arm in `compiler/emit.dx`.
Match both the target and its concrete type arguments before reusing an entry.
Test different specializations of one generic function in the same module with raw host arguments so identical Wasm representations cannot hide a normalization error.
Run `node tests/signatures.mjs --exports` for `checkGenericAliases` and `checkNativeReferences`.

For native result vectors, trace `signature/native-parts`, `signature/packed` and the `Unpack` work item in `compiler/emit.dx`.
The command builder records the label, target and result convention in `program/Export`.
Trace `export-slot` to see how `export/values` shares a native entry with `ref/values`.
Compare the actual function references in the host and call the ordinary export separately to verify the boxed result.
Keep a bare result variable distinct from an entire result vector when collecting evidence.
Check the right spine again after specialization because a generic final field may become a pair and change the native arity.
For internal joins, trace `binding-results`, `emit-results` and `unpack-results` in `compiler/emit.dx`.
Check the positions of references before forwarding a native result vector.
The binding `[[a b] keep]` and the native result `[left c d]` both have three slots but place the pair reference at opposite ends.
Run `node tests/command-exports.mjs --compiler FILE.wasm aggregates` to exercise both layouts.

For named elements, trace `table-entry` and `named-reference` in `compiler/body.dx`.
Exercise both a named element and a `ref/func` initializer because the two positions use different syntax.
Trace `table-signature` in `compiler/body.dx` and `indirect` in `compiler/emit.dx`.
Keep the call signature separate from the storage type because each slot of an erased table may have a different signature.
Run `node tests/command-exports.mjs --compiler FILE.wasm indirect` to test host replacements and boolean normalization.
Use a raw Wasm entry for a noncanonical boolean because a dX callback already normalizes its result.
When testing indirect calls, mutate the table while evaluating the arguments to catch an early lookup.
Run `./dx test --compiler FILE.wasm tests/native-impl.test.dx tests/native-results.test.dx` and `node tests/signatures.mjs --items`.

Follow `body/resolve` for private signature inference and `body/check` for the final typed body.
When a probe needs an unresolved helper, let `complete-results` queue that helper and retry the caller once its dependency is complete.
Keep the pending request when entering a lambda but give the lambda its own return evidence.
Cache only completed generic results by defining namespace and name in the index from `symbol/collect`.
Keep the fresh result table in `symbol/watch` so a previous check cannot skip the probe that answers a query at `_`.
The `--results` checks below exercise shared dependencies, a cycle and its repair and same-named helpers in different namespaces.
Discard provisional exits before emission and validate the completed result against every return and fallthrough.
For unresolved annotations, match the pending expression to the result site before attributing evidence to a hole.
Use `result-problem` to follow the remaining slots through reordered aliases.
A pending initializer or operand keeps its own diagnostic.
Check a conflicting fixed payload as well as a missing payload with `node tests/check-session.mjs --compiler FILE.wasm --results`.
Run `./dx test --compiler FILE.wasm tests/private-results.test.dx tests/array-traversal.test.dx` for executable coverage.

For `do` after an unconditional exit, try the tail without a hint first.
Retry a missing type with the surrounding hint and preserve invalid expressions as errors.
Test both a concrete tail of a different type and an empty literal that still needs context.
Use `node tests/signatures.mjs --items` for the distinction between eager `select` and short-circuit logic.

A lambda can use explicit annotations, as in `(lambda [(n i32/T)] bool/T (< n 2))`.
The surrounding callback type supplies missing parameter types.
If the result is unknown, the checker infers it from the body.
Nested lambdas keep access to outer bindings.

Use `compiler/callback.dx` for lambda syntax and annotation holes.
In `compiler/body.dx`, follow `applied-input` and `applied-lambda` for immediate calls.
Check argument expressions in the calling scope before introducing parameter bindings.
For a fully annotated parameter, check the supplied value at its call site before passing its type back as a lambda hint.
For a partial annotation, leave the holes available for inference.
Check both direct calls and `apply` because the argument offsets differ.
For deep bindings, trace `descend-value` and `finish-values` in `compiler/body.dx`.
Keep the initializer’s scope on its pending frame and propagate partial type evidence only from result positions.
For a directly returned local, follow `still-visible`, `pattern/binds` and the `Returned` frame.
Use pattern syntax to distinguish field labels from bindings and keep generic aliases on the delayed specialization path.
Pair a positive result-context test with one where the body computes with the local instead of returning it.
A direct return can supply an expected type and mask a missing inference constraint in the initializer.
Follow `local-steps` in `compiler/emit.dx` for evaluation order and `visit` in `compiler/position.dx` for cursor lookup.

For a constant command result, follow `fold/scalar` from `emit/strict`.
An unknown expression, a potentially trapping operation or an exhausted evaluation budget must fall back to ordinary emission.
Use `node tests/command-exports.mjs --compiler FILE.wasm literal` for byte comparisons, UTF-16 bounds and guard traces.

For an unused local, follow the reverse binding traversal in `compiler/demand.dx` and forward evaluation in `emit/local-steps`.
Compare binder tokens by identity because shadowed names and generated tokens can share a spelling or source offset.
Keep the demand pass and emitter on the same primitive classification so a retained effect always has its inputs.
Run `node tests/command-exports.mjs --compiler FILE.wasm discard` and `tests/commands.sh command-exports` for byte comparisons and effect traces.

For a call through a local, follow `demand/callee` in both the read analysis and the emitter.
Resolve immutable targets in binding order before walking reads backwards.
Keep the call site for source maps and retain a slot for any use that observes the function value.
Run `tests/commands.sh --compiler FILE.wasm command-references` to check aliases against direct calls, including a captured alias and a reference comparison.

For local inference, trace `delay`, `delayed-call` and `delayed-reference`.
The delayed binding retains its original scope and plain aliases share the inferred closure.
Keep each annotation’s declaration token with its open type so missing slots point back to the right binding.
When an annotated alias needs a stored closure, use the slot returned by `specialize-local` even if the original call was a projection.
Test the actual Wasm result and reference identity after an earlier direct call.
Test shadowing with different types or values at the definition and call sites so a mistaken capture is observable.

Use `callback/template` and `pending-branch` for a lambda that can supply some of its own signature.
Follow `next-arm` for an earlier known callback and `resolve-branch` for a later one.
In `body/conditional`, the two arms inherit the same context and the test gets a fresh boolean context.
Keep `branch-result` on the return path from a nested choice so an unresolved callback can still learn its signature from an outer sibling.
In `if` and `match`, pass the sibling’s result hint to both the tail and explicit returns in `inferred-lambda`.
Keep it separate from the required output so `join-result` can compare independently inferred signatures in source order.
For `select`, a ready first operand can instead give the second lambda a required signature.
Only promote a partial result through `tail-value` when its origin matches the tail expression.
Keep open shapes in `inference/partial` separate from concrete argument slots until the remaining binders have evidence.
In `finish-inputs`, measure bound slots before checking an operand because a failed attempt can supply the evidence needed on retry.
Test both operand orders and keep the unresolved nested call check in `tests/signatures.mjs` fast.
Before rechecking a sibling lambda, use `gains-evidence` to verify that its own signature gains a binding or a type constructor.
The nested lambda test in `tests/self-host-suite.mjs` catches repeated work even when every level produces the correct diagnostic.

For local composition, trace `composition/infer` from `family` in `body.dx`.
Each parameter represents either a value or the result of calling that parameter.
Merge corresponding input positions of repeated calls before building the parameter types.
For `(f (f x))`, this gives `x` and the result of `f` the same type.
Keep the original calls in the checked body so each effect runs once per invocation.
Run `./dx test --compiler FILE.wasm tests/lambda-inputs.test.dx` to check argument order, aliases and returned closures.
When checking nested uses of one delayed callback, allow the inner argument to determine its signature and check the outer use against it.
Test circular references separately with `(apply f f)` in `tests/signatures.mjs`.

Use `callback/shape` to identify projections, field access, array operations, constructors and potential forwarding calls.
Trace `array-inputs` and `accessor-input` to see how local helpers connect a callback or empty array to a later operand.
For `array/copy`, keep two distinct element slots unless the same parameter supplies both operands.
Borrow the other element in a temporary inference context so a concrete source can still be narrower than the destination.
Check both directions with a forwarded copy and reject invalid pairs even in unused generic functions.
Run `node tests/editor.mjs ADAPTER.wasm COMMAND.wasm` for the copy matrix and compare the abstract signatures in `compiler/position.test.dx`.
For interrupted named calls check the declared result used for inference separately from the prefix evaluated at runtime.
Run `./dx test --compiler FILE.wasm tests/lambda-results.test.dx tests/partial-locals.test.dx tests/partial-arrays.test.dx` for these cases.
For field access, check the receiver binder and the value binder of a setter before permitting specialization.
Use the same spelling for the field and the value parameter in a diagnostic test.
Match the exact operand token before following its binder through a wrapper so an immutable field error stays on the label.
Test both setter argument orders and read a changed field through an earlier callback.
Resolve the forwarding target in the defining scope before allowing independent signatures.
Trace `specialize-local` for signature matching and `specialized-body` for the bindings emitted around all uses.
For type queries, count distinct written call sites independently of emitted specializations.
Use `note-use` to distinguish a retried call from another call with the same argument types.
Check `report-callback` for fixed signatures and `constructor-parts` for aliases, explicit holes and optional fields.
The synthetic parameters of `variant/fn` share a span with the case name and must leave its signature visible.
Keep direct projections allocation-free and exercise argument effects on both sides of the selected slot.
Check reference identity separately with aliases of one binding and distinct declarations at the same signature.
Run `./dx test --compiler FILE.wasm tests/immediate-apply.test.dx tests/partial-ascriptions.test.dx tests/namespace.test.dx tests/array-defaults.test.dx tests/optional-fields.test.dx` and `node tests/signatures.mjs --items`.
The comparison checks circular evidence, incompatible uses and discarded arguments.

Use `./dx run --read-dir . compiler/lookup.dx --std --entry tools/test-report.dx body print-row` for a destructured function parameter.
The header retains one argument with a checked projection plan.
The body checker uses the same irrefutable match as a `let` binding.
Use `pattern/binding-form` to distinguish unannotated binders from annotations across local bindings, function headers and callback inference.
Check an alias child with `binder` in binding positions so a refutable match cannot enter a single-arm projection.
The `calls` group checks alias identity, capture and evaluation order.
Run `node tests/signatures.mjs --exports` for nested pairs, field visibility, closure capture and duplicate bindings.
Try `./dx run --read-dir . compiler/lookup.dx --std --entry std/array.dx body map`.

For array operations, check `body clone` and `body init-rest` in the same file.
The checker handles `array/literal`, `array/repeat`, `array/length`, `array/get`, `array/set`, `array/fill` and `array/copy` with compatible element types.
The element can be explicit, as in `(array/literal T)`, or inferred with `_` from the surrounding type or a sibling value.
Trace `literal-prefix` for delayed elements and `literal-items` for the final expressions in source order.
Use `./dx test --compiler FILE.wasm tests/array-literals.test.dx tests/contextual-variants.test.dx tests/partial-calls.test.dx` for complementary constructors, early exits and delayed calls.
Use `signature/open-type` for nested holes in literal annotations.
`reference/can-copy` checks widening of individual elements while the mutable arrays remain invariant.

Use `node tests/signatures.mjs --arrays --quick` to compare array effects and results.
An `Exit` carries the result type that a strict operation would have produced.
Use `as-result` when a receiver or repeated value needs that type and preserve the inner exit for Wasm validation after nested blocks.
Test a declared element mismatch after an exit as well as a successful return so an unreachable read cannot hide a type error.
An explicit literal annotation supplies its own element type, so only consult `literal-hint` when the annotation contains holes.
In `array-operation`, an exiting destination supplies no element hint for a write.
Check the source array and remaining indices independently before calling `strict` to preserve effects through the first exit.

Field reads such as `(get box value)` resolve through record aliases and generic applications.
An opaque record allows field access only inside its defining namespace.
A write such as `(set box value x)` requires a mutable field.
Its type supplies the expected type of `x`.
A misspelled field gets a suggestion when exactly one eligible label matches.
Only mutable fields are eligible for writes.

Positional `new` checks every field in declaration order, including fields with defaults.
For a generic record, the checker accepts a complete annotation such as `(new (Box i32/T) 1)` or infers arguments in `(new Box 1)`.
Check a standard-library constructor with `./dx run --read-dir . compiler/lookup.dx --std --entry std/pair.dx body make`.

Named construction accepts field shorthand and can use a known result type for `(new {:item})`.
The checker supports boolean, text, unit, i32, i64, f32, f64 and empty-array defaults.
Trace explicit numeric defaults through `reader/try-wide`, `default/presence` and `wide-op` in `compiler/body.dx`.
Resolve literal names with `symbol/scalar` in the declaring context before storing the default.
Run `./dx test tests/standalone/literal.test.dx` to exercise colliding caller aliases, omitted fields and wide range endpoints.
Keep exact bits through omission and check a decimal just above a binary32 rounding midpoint with `./dx test tests/numeric-default.test.dx`.
A named optional field takes a payload and wraps it once.
Positional construction and `with` updates take the stored option directly.
A later field or call argument can determine the input of an earlier lambda.
For a delayed local in a record field, wait for sibling inference to finish before replacing a missing-input error.
In `record-problem`, match the saved error by identity and use the visible field label even when the value came through an alias.
Keep an unresolved field open and preserve errors inside a callback body.
When testing recovery after storing a function, give its field and direct calls the same signature because storage fixes the function’s type.
To check a real optional field through aliases, run `./dx run --read-dir . compiler/lookup.dx --std --entry tests/optional-fields.test.dx body missing`.

Use `(variant Color Red)` for an explicit case or `(variant _ Some x)` when the surrounding expression supplies the enum type.
Generic constructors can infer parameters from payloads and fill in individual holes, as in `(variant (Choice _ bool/T) Left 1)`.
A record field can default to a case without a payload.
Its declaring namespace determines which cases are accessible.
Check a recursive payload with `./dx run --read-dir . compiler/lookup.dx --std --entry std/list.dx body prepend`.

Both `while/let` and `if/let` use `conditional-arm` to preserve the guard and body tokens.
When adding loop forms, check that `compiler/position.dx` finds a transfer target by its label position across all supported arities.
Run `tests/editor.mjs` with the rebuilt adapter and command to verify navigation.

The `if-let` helper in `compiler/body.dx` builds two arms for the same checker that handles `match`.
Preserve written tokens when constructing arms so editor queries resolve shadowed bindings.
Give the implicit wildcard its own identity and the fallback span so diagnostics can distinguish a synthetic pattern from a written expression.
Check locations with `./dx test --filter if/let compiler/body.test.dx` and compare emitted bytes with an explicit match in the `booleans` group.

For `match`, the checker supports enum cases, nested payload patterns, boolean, text and i32 literals, inclusive i32 ranges, `:or` alternatives, `_`, `:as` aliases and `:when` guards.
In `pattern/collect-choices`, flatten adjacent `:or` groups before choosing the canonical binding tokens.
Keep unions inside constructors, aliases and fields local to the child pattern.
Run `./dx test --filter alternative compiler/body.test.dx` for binding identities and locations.
Use the `cli-diagnostics` group for imported pattern errors and `tests/run-wasm.sh --runtime --adapter ADAPTER.wasm` for guard order and side effects.
Each guard and body can use the bindings of its own pattern.
A guarded arm contributes no coverage because the guard may fail.

For checked references, start with `reference.dx` and compare `pattern/narrow` with `body/cast`.
Use a namespace for a record meant to have runtime identity.
A concrete `:is` arm covers one type in an open class, so retain a witness for the rest of that class.
Check the missing case with `checkReferenceCasts` in `tests/signatures.mjs`.
Emit a signed heap index for a cast, including negative indices for abstract heap types.
Use both source and destination indices for `array.copy` when element types differ.
Run `./dx test --compiler FILE.wasm tests/reference-cast.test.dx tests/closure-casts.test.dx tests/checked-patterns.test.dx tests/reference-arrays.test.dx`.

For scalar literals, trace `pattern/literal` and check the innermost field type after alias resolution.
Run `./dx test compiler/diagnostic.test.dx tests/standalone/pattern.test.dx` to check locations and execute the corresponding valid patterns.
For nullable patterns, look for the reader’s `Null` value and the `non-null` form in `pattern/check`.
Resolve a shared spelling against the subject type before checking arity so an enum constructor can still use that name.
Treat null and presence as two cases in coverage.
In `layout.dx`, follow the inner reference for heap dependencies and keep nullability on the field or value itself.
When adding a type constructor, also check its encoding in `identity.dx`.
Pass a generic record with a phantom argument between independently built modules in `checkNominalTypes`.
An ordinary round trip inside one module can hide an incompatible marker.

In `emit.dx`, a nullable local can represent a source value or temporary storage for a non-null pattern binding.
Only narrow the latter when reading it, including when forwarding a capture through a closure.
Check both paths with `./dx test --compiler FILE.wasm tests/nullable-value.test.dx tests/nullable-patterns.test.dx`.
Use `node tests/signatures.mjs --items` for missing cases, redundant arms and the explicit null trap.

For packed record fields, follow `record/width` through `layout.dx` to `binary/write-struct`.
Verify unsigned loads on direct reads, copies, patterns and derived operations with `tests/fields.test.dx`.
An omitted packed field still constrains the domain of a wildcard during exhaustiveness checking.
Keep the full declaration in the coverage matrix so `coverage/candidate` can recover each field’s limit.
Check `checkPackedFields` in `tests/signatures.mjs` for Wasm storage widths and diagnostics.

For array patterns, trace `pattern.dx` for element types, `match/reachable` for typed coverage rows, `coverage/after-guard` for mutation through aliases and `emit.dx` for length checks before projection.
Treat ignored and named suffixes alike for coverage.
Only `Capture` needs a copy before the guard, with an empty branch that never reads a seed element.
Run `tests/run-wasm.sh --compiler FILE.wasm arrays bytes` to exercise both storage layouts and check the Wasm for bare `:rest`.
Keep packed byte bounds local to the pattern so that a bound byte has the full integer domain when matched again in its body.
Check the behavior with `./dx test --compiler FILE.wasm compiler/binary.test.dx tests/byte-array.test.dx tests/array-patterns.test.dx`.
Use `node tests/signatures.mjs --items` to compare rejected byte patterns and count unsigned loads in the emitted Wasm.
To check nested patterns in the checker itself, run `./dx run --read-dir . compiler/lookup.dx --std --entry compiler/coverage.dx body specialize`.

Run `./dx run --read-dir . compiler/lookup.dx --std --entry compiler/module.dx body header module-name visit` to check nested record and array patterns in one batch.
For field identity, inspect the projections in `declaration/PatternOp` before coverage reorders them.
Each projection keeps the label occurrence, resolved field and typed subpattern.
Even shorthand such as `{:ok}` has separate label and binder tokens.

Try `./dx run --read-dir . compiler/lookup.dx --std --entry compiler/module.dx body valid-path valid` for text alternatives inside a callback.
Distinct spellings of the same decoded string cover the same values.

Run `./dx run --read-dir . compiler/lookup.dx --std --entry std/reader.dx body separator` for a mix of integer literals and ranges inside one alternative group.
Use `body advance` to include text indexing and recursive calls.
For 64-bit patterns, trace `reader/maybe-i64` through `pattern/endpoint`, `coverage/segment-end` and `emit/predicate`.
Exercise the exact endpoints and a gap above the binary64 precision limit in `checkWidePatterns` and `compiler/coverage.test.dx`.
Text operations include `text/=`, `text/code-unit-length`, `text/code-unit-at`, `text/slice` and `text/from-code-units`.

For a check that combines alternatives with shared bindings and text formatting, run `./dx run --read-dir . compiler/lookup.dx --std --entry std/reader.dx body format-error`.
The checker recognizes `text/format` through an import of `std/text`, including aliases.
For text, unit, booleans and signed integers, follow `fragment` in `emit.dx`.
Other arguments go through `display` in `body.dx` and ordinary method resolution.

For explicit floating-point literals, follow `float-literal` in `body.dx` and `word` in `emit.dx`.
Keep the original binary32 decimal string until rounding to avoid a second rounding through binary64.
Run `node tests/signatures.mjs --items` to compare both widths across literals, arithmetic, comparisons and formatting.

Use `./dx run --read-dir . compiler/lookup.dx --std --entry std/reader.dx body scan` for `raise` and `try/result`.
During inference, follow `record-failure` for an error type supplied by a concrete raise or unmapped propagation.
After checking the payload, `raise-error` builds a `Return` containing the resolved `Err` variant.
Use the whole form for the synthetic constructor token so definition queries only see written names.
Check effect inference on both the direct return and a branch that exits before the rest of a binding sequence.
The final check requires a complete result type.
The successful value can differ from the enclosing success type.
Use `./dx run --read-dir . compiler/lookup.dx --std --entry std/argument.dx body prepare-commands` for a callback that needs only the enclosing error type.
The call to `array/try-for-each` returns a unit success while the enclosing function returns a map.
A `:map-error` callback translates the operand’s error into the error expected at the return site.
The expected success type can guide the operand even when the mapper changes the failure type.
See `json/read-as` for a call to `decode` that needs this evidence.
When the operand itself has a partial result type, `try-value` can recover its missing error type from a typed mapper input.
Check the origin of the partial type before retrying so a nested argument cannot supply the operand’s type.
Keep every known slot on a retry.
Test a nested nullary constructor that needs the expected success type while the mapper determines the error in [the standalone result tests](../../../../tests/standalone/result.test.dx).
Use [the propagation tests](../../../../tests/propagation.test.dx) to check that deferred errors retain their lexical scope.
Join the branches in `probe.errors` separately from successful returns before checking the lambda again.
Use `try/option` for a missing option or supply `:error` inside a function returning a result.
The backend emits named and inline lambda mappers and evaluates fallback expressions only on absence.
For a fresh success, `emit/propagate` lowers the payload directly after the checker validates the entire expression.
For a direct standard-library recovery call on a fresh success, `recovered` evaluates the payload before the callback expression.
The local step stack can discard a literal callback after processing any enclosing bindings or sequence.
For a fresh failure, `propagate-failure` constructs the destination variant and emits an exit at the current depth.
Use `strict` when the parent can discard its remaining work on an unconditional exit.
Use `expression` at a conditional arm or callback boundary so a local exit cannot suppress the caller’s continuation.
For known guards, keep `body/boolean-tail` consistent across `effect/constant-boolean` and `fold/simplify-arm`.
A known final value can follow calls or an early exit.
Test both the effect report and a command with no implementation for the unreachable import.

When pruning branches, use the same decision in `fold/control` for local reads, direct lambda captures and emission.
For short-circuit operations, use `fold/logical-prefix` in both invocation analysis and command emission.
Keep type checking and callback obligations on the full expression.
Test a skipped call alongside the same call before the decisive operand and in an eager `select`.
Compare a command with its minimal equivalent and run a dynamic prefix with a host callback and a trapping operand.
Run `node tests/command-exports.mjs --compiler FILE.wasm known-branches aggregates errors` and `tests/commands.sh command-exports` after changing shared branch or aggregate fixtures.
Keep runtime assertions on both paths and scope exact instruction or byte comparisons to the compiler that promises that layout.
A reversed conditional can have the same behavior with a different instruction sequence.
Compare each compiler’s output with its own direct payload and instantiate without an unused handler import.
When adding many builds of the same entry, use a resident session and keep a cold CLI comparison.
Verify that the same fixtures return identical bytes through both paths before switching.
See `checkPropagation` in the comparison suite for executable examples.

For a wrong `leave` destination, compare the binder token in `leave-block` with the stack in `emit.dx`.
Count every intervening Wasm control frame in `nested`, including anonymous frames introduced by short-circuit logic.
Start each lambda with a fresh label scope.
Run `node tests/signatures.mjs --items` for the shadowing and branch depth comparisons in `checkNamedBlocks`.

For receiver and static methods, follow `declaring-trait`, `method-signature` and `resolve-method` in `trait.dx`.
Keep the requested trait for checking receiver evidence and the declaring trait for dispatch.
Validate the default against an abstract receiver in `check-default` even when every implementation overrides it.
Specialize a default with the entire receiver and an explicit constructor implementation with the receiver’s arguments.
Check namespace resolution with a private default and a same-named caller function.
Run `./dx test --compiler FILE.wasm tests/default-method.test.dx tests/static-methods.test.dx` and `node tests/signatures.mjs --items`.

To exercise derived bounds, run the graph query with `--entry compiler/symbol.dx`.
The index uses derived equality and hashing on its key.
See `derive.dx` for field and payload requirements on standard `Eq`, `Hash`, `Ord`, `text/Display`, `enum/Values`, `default/T`, `json/Decode` and `json/Encode`.
Exercise a declaration without callers through `check` before testing the method through `emit`.
Follow `program/check-type` into `trait/check-derivations` for conflicts and `derive/validate` for the requirements of each member.
Use `./dx test --filter deriv compiler/program.test.dx` to cover recursive declarations, unused implementations and specialized overlaps.
Follow `trait/constructor-bounds` into `derive/require` for the traits a container demands of each argument.
The checker records each parameter slot and trait once in `derive/mark` and replays the requirements at actual type arguments in `derive/derived-bound`.
Use `derive/check-parents` for inherited obligations on the receiver.
For missing bounds, follow `derive/through` and `derive/explain`.
Keep the first path for each parameter and trait and substitute concrete types only when rendering a failure.
A finite proof can still produce exponentially many lines when two applications share a nested requirement.
Reserve space for the outer field before expanding children and test the omission marker with the repeated-layer case.
Run `node tests/check-session.mjs --compiler FILE.wasm --derivations` to verify field edits in an imported record while the caller stays unchanged.
Run `tests/commands.sh --compiler "$(node tools/local-compiler.mjs)" derived-traits` for defaults, set equality, nested maps and missing bounds.
For ordering, follow `method-work`, `derived-enum` and `derived-fields` in `emit.dx`.
Check short-circuiting with a trapping comparison in a later field and check tie handling with distinct equal references.
Run `./dx test --compiler FILE.wasm tests/bool-order.test.dx tests/duration.test.dx tests/enum-hash.test.dx`.
For `enum/Values`, follow `check-values` in `derive.dx` and `enum-values` in `emit.dx` through ordinary array lowering.
For `default/T`, trace the eager field dependencies through `derive/check-eager` and the zero-argument method through `body/default-record` and `emit/lower-generated`.
Follow `body/derive-method` to the record decoder or to `derive-form.dx` for display, enum decoding and both encoders.
When adding a generated method, include its operation in `emit/can-reuse` so different traits on one receiver get distinct bodies.
Run `tests/derived-display.test.dx` for field read order and `tests/json-encode.test.dx` for a receiver with multiple derivations.
The record decoder resolves helpers inside `std/json`.
Generated forms that access opaque fields or cases use the declaration's import alias.
When adding a second method for the same type, test both methods in a single export to catch collisions in the work queue.
Run `node tests/signatures.mjs --items` for round trips, recursive payloads, error paths and opaque records.
Use `node tests/bootstrap.mjs lib/dx.wasm` to compare the rebuilt location command with the production version.

The `check` query validates local functions and entry-file tests without executing them.
Keep test validation out of ordinary builds and imported files.
Run `./dx test FILE` for execution results.

This query covers a subset of dX.
Use `compiler/program.test.dx` for vector defaults and the tests for delayed calls when checking inference from later uses of a local function.
Use `./dx check FILE` to validate the whole program.

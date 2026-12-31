# Reusing unchanged declarations

[Documentation](../../../../../docs/index.md) · [Compiler inspection](../lookup.md) · [Glossary](../../../../../docs/glossary.md)

For changes to free functions, type aliases, tests, record fields, enum cases or gaps between declarations, [revision/plan](../../../../../compiler/revision.dx) follows reverse imports from all edited files and retains previous units only outside the affected set.
Skip resolved import comparisons only when both units are identical.
When testing a changed import target, keep a second path from the entry to the edited namespace so that losing reachability cannot mask a missing target check.
The source loader registers inline namespaces consecutively with the same source identity and original reader roots.
Compare the written forms in order, including imports and module directives, before any declaration expansion.
Reject the entire plan if any changed file fails validation.
Use `bench/edit-query.sh --files COMMAND.wasm BASELINE.wasm` to compare a pair of edits with overlapping importers.
Ignore gaps only between reader forms at file scope or inside a namespace.
If a file or namespace changes its declaration count, compare all forms other than free functions, type aliases and tests in their original order.
A different count or a change to a type alias, test, record field or enum case requires ordinary checking of every affected unit.
An unchanged function signature can name an alias whose nominal type or callback permissions changed.
A field or case edit must preserve the exact header of a non-generic record or enum with no modifiers.
Require independent preparation if an affected namespace declares a `wasm/rec` group.
Change mutability through an imported alias and check the diagnostic and a packed repair with `./dx test --filter "record edit" compiler/revision.test.dx`.
Use `./dx test --filter "enum case edits" compiler/revision.test.dx` to check missing cases, payload changes and restored tags through an importer.
To force independent preparation in a revision test, add or rename a record declaration.
Recheck the entire affected set if a function replacement changes a code unit before or after the body.
Run `bench/edit-query.sh --site gap COMMAND.wasm BASELINE.wasm` to compare a saved comment edit with fresh sessions.
Run `bench/edit-query.sh --multiple COMMAND.wasm BASELINE.wasm` to check shifted declarations against fresh sessions.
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
The [specialization cache](../../../../../compiler/instance.dx) retains only references collected before following specialized edges.
Require checked function identity at the same slot before reusing them.
Change a caller’s type while reusing its dependency and compare method selection and growth diagnostics with a fresh session.
For [effect checking](../../../../../compiler/effect.dx), compare each function with an explicit bound by identity with the function in its slot in the previous successful check.
If one changed, revisit all bounded functions in declaration order because proofs with the same permitted imports share visits.
Recheck the entry and keep every namespace from one file on the same source object so recorded positions and call reports agree.
Use [pipeline/verify](../../../../../compiler/pipeline.dx) only for requests that need success or a diagnostic.
A plain editor revision can validate the changed functions alone if their written results are fixed and neither their old nor new bodies participate in local specialization.
Keep the full pass for effect and callback proofs outside the unchanged standard closure.
A generic standard root can admit new callers only when its checked body has no outgoing specialization edges.
Use the same [reference walk](../../../../../compiler/demand.dx) as the specialization checker, including method dispatch and unused closures.
After adding a standard effect bound, verify that a real compiler dependency edit still avoids a complete check.
Match both written declaration forms by identity because unrelated files can use the same offsets.
Discard the isolated pass even after success and run the ordinary checker on any failure.
Keep the independent baseline as the only source of reused bodies.
After recording a replacement with different headers, the [editor](../../../../../compiler/pipeline.dx) can retain one summary of syntax, eligible declarations and entry specialization.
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
An unchanged monomorphic caller can reference a project generic directly with closed arguments if no checked generic dispatches a method or reaches another checked specialization.
Match checked targets by owner and name because standard declarations can share both their spelling and their offset with other definitions.
Keep the stricter specialization proof for the edited bodies themselves.
After introducing a generic helper in the command, time the first type query following an edit to an imported file as well as the isolated check.
Use the complete pass for cycles through the entry, inline siblings, unresolved specialization paths or WasmGC recursion groups.
Never use an entry recording as a whole-program result, an emission input or a later revision baseline.
After a verified edit, cursors inside one written free function body with a fixed result can use a recording of that declaration alone.
Keep the full entry for inferred results and signature cursors because other callers can revisit them.
Prefer the full entry for large declarations because widening rechecks the first body.
When a requested offset falls outside the recorded body, replace the partial recording with the complete entry.
For call and binding reports after isolated body edits, check the entry unit and document against the independently checked baseline before invalidating importers.
A matching header summary alone does not establish that the baseline's bodies belong to the current entry.
Reuse only local sites and resolve direct targets against the current index to refresh declaration spans and file digests.
Test a moved target after a rejected edit, then request a definition and build from the same snapshot.
Measure reports before and after a broad selector because a later wide query can still require a complete entry recording.
Preserve cursorless callback rows only while widening within the same verified graph and index.
Test mixed batches and complete reports in both orders, including a retained snapshot after another callback edit.
Time the full sequence as well as the first position.
When several displays need callback rows, share checked dependency bodies only within that cursorless inspection and require exact declaration identity.
Change the target behind two different callback factories and inspect both types before requesting a complete pass.
Validate exports on the first whole-program request even when a cursor query already checked the bodies.
Only an independently prepared snapshot can replace the baseline, so retained functions cannot form a chain through previous edits.
Keep the baseline’s [standard helper cache](../../../../../compiler/program.dx) read-only during edits because each newly checked body retains its revision’s symbol index.
Compare `bench/check-session.sh --position` and `--large` for the same error in the entry and in an import.
The diagnostic walk can visit modules in a different order, so locate each module’s original functions before checking declaration identity.
Share a failed declaration diagnostic only within the recording for that graph and symbol index.
Keep export and test errors separate because a whole check validates exports before tests and a position query skips export validation.
After a recording fails, retry the requested positions with fresh symbols and dependency state.
Reuse independent bodies only when every cursor points into the entry source because the planner invalidates all its namespaces together.
Request a definition inside a retained dependency to check that a cursor outside the entry still visits that body.
For a [batch across sources](../../../../../compiler/position.test.dx), select each source by its path and group all its offsets together.
Inline namespaces share a source and occupy additional units in the import graph.
Include equal offsets in different sources and check the results against independent queries in the same entry.
To check retention, rotate calls through previously unused standard helpers and monitor resident memory across repeated passes.
The adapter shares that baseline through `adapter/copy-files` and calls `pipeline/prepare-edit` for editor requests.
Expand packed traits before planning reuse and collect the final index against the selected units once.
Compare sibling snapshots with fresh checks in `tests/editor.mjs` and assert checked function identity in `compiler/pipeline.test.dx`.
Keep module emission separate from cursor recording.
Plain adapter builds can retain one independent successful check through [`build/module`](../../../../../compiler/build.dx).
Use the same revision plan and declaration identity checks as the editor when rebuilding a module.
Skip checked body reuse when a baseline recorded `call/targets` predictions because the index stores them separately from the checked bodies.
Only compare the last plain module with a graph freshly loaded by [the adapter](../../../../../compiler/adapter.dx).
A transformed program can keep its original paths and text while replacing declarations.
Test both the initial reply and later copies by mutating their bytes and comparing subsequent builds with independent workspaces.
Measure distinct edits separately from repeated requests because compiler tiering depends on the number of builds that actually ran.
Compare metadata on an unchanged dependency with a fresh build after editing its caller.
Selected exports and one-shot command builds still start with a fresh checking pass.
Measure the first follow-up request with `bench/edit-query.sh COMMAND.wasm [BASELINE.wasm]`.
Use `--site validate-offset` for a private compound result, `--site spelling-at` for a public one or `--site record` for a generic function.
Run `./dx test compiler/revision.test.dx` to check reuse through a cycle, full validation fallbacks and recovery.

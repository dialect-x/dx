# Reusing source revisions and dependencies

[Specification](../../spec.md) · [Iteration and execution](index.md#iteration-and-execution) · [Glossary](../glossary.md)

The [revision planner](../../compiler/revision.dx) skips a second scan of shared reader forms after checking file paths, namespace owners and resolved imports.
A [revision test](../../compiler/revision.test.dx) renames a record field and checks the old shorthand inside a retained test body.

The [revision planner](../../compiler/revision.dx) builds only the incoming edges it visits to identify affected files.
The [tests](../../compiler/revision.test.dx) cover repeated imports, inline namespaces, cycles and a resolver redirect with unchanged source.

The [revision planner](../../compiler/revision.dx) can retain independent functions after the fields of a plain record or the cases of a plain enum change.
The [tests](../../compiler/revision.test.dx) reject an assignment when a field becomes immutable and compare a repaired packed layout with fresh emission.
For enum edits they check imported patterns, exhaustiveness and the emitted tags after reordering or restoring cases.

The [revision planner](../../compiler/revision.dx) rechecks the affected import graph when a type alias changes.
The [revision tests](../../compiler/revision.test.dx) change an alias in an import cycle, switch nominal types under a generic call and narrow a callback permission.

A failed [declaration check](../../compiler/position.dx) can supply the same diagnostic to a later request on the same editor snapshot.
The [pipeline tests](../../compiler/pipeline.test.dx) cover both request orders and preserve separate export and test diagnostics.
A position request still checks its own cursors with fresh symbols.
A type request and a definition request at the same token can encounter different errors.

A first [editor recording](../../compiler/position.dx) after an edit can reuse independent functions from a successful command or module build.
The [revision tests](../../compiler/revision.test.dx) compare transitive callback edits, a failed edit and test bodies that emission leaves unchecked.

The [first build after an edit](../../compiler/position.dx) can reuse the earlier check without a separate verification request.
The [revision tests](../../compiler/revision.test.dx) require fresh diagnostics for invalid edits and for exports that a position query did not validate.

After a position query or check, the [editor](../../compiler/position.dx) can offer independent declarations to the first command or module build of an edited program.
The [revision tests](../../compiler/revision.test.dx) cover transitive importers, stale symbol indexes and predicted call targets.

Redoing a header edit can reuse the [editor’s earlier verification](../../compiler/pipeline.dx) after checking the current exports.
The [revision tests](../../compiler/revision.test.dx) cover invalid exports, failed builds and a plain module built after a large command.

Undoing an edit can restore the [independently checked snapshot](../../compiler/revision.test.dx) even when the loader has reparsed a file.
The [planner](../../compiler/revision.dx) checks the current entry and every dependency before reusing that snapshot.

The [revision tests](../../compiler/revision.test.dx) check both import orders when a function is added or removed in a cycle.
A failed insertion must leave the last successful revision available for repairs.

The [resident checker](../../compiler/revision.dx) can retain independent dependencies when free functions, type aliases or tests are added, removed or replaced.
A [test edit](../../compiler/revision.test.dx) rechecks the declaring file and its importers even when the test falls outside the selected filter.
The [program checker](../../compiler/program.dx) finds earlier bodies by namespace and confirms each declaration by identity.
The [editor](../../compiler/pipeline.dx) checks all affected callers and can verify later body edits against the new headers.

After a failed recording, the [editor](../../compiler/position.dx) retries entry positions with fresh symbols and independent bodies from the last successful check.
A [cursor in another source](../../compiler/revision.test.dx) still visits the requested body.

The [editor](../../compiler/position.dx) can verify changed bodies on the first position request and share the result with a later check.
The [revision tests](../../compiler/revision.test.dx) cover both request orders and invalid exports.

The [resident checker](../../compiler/pipeline.dx) remembers whether a checked baseline permits isolated verification.
Its [entry check](../../compiler/position.dx) separately records whether a local specialization could add reports for that source.

[Resident builds](../../tests/build-session.mjs) can reuse checked functions after an inspection or a successful build.
When an edit leaves a dependency unchanged, the compiler can reuse its checked bodies while rebuilding the output.
The [emitter](../../compiler/emit.dx) can reuse an analysis of local reads only for the same checked expression and the same constant folding rules.
The [revision tests](../../compiler/revision.test.dx) check that replacing an expression at the same source position or switching modes recomputes the reads without changing the saved results.
The [effect verifier](../../verify/effects.md#parallel-workers-and-compiler-sessions) keeps related inspections and executable checks together before applying each source bound.

The [in-memory compiler](../../compiler/adapter.dx) reuses checked functions when rebuilding related module snapshots.
The [editor tests](../../tests/editor.mjs) compare results with fresh builds after edits, failures and repairs.

After a function body edit, the [resident checker](../../compiler/program.dx) reuses validated type declarations in modules whose entire import graph stayed unchanged.
The [revision plan](../../compiler/revision.dx) still invalidates all affected importers.
A [resident check](../../compiler/pipeline.dx) can verify changes to monomorphic functions with written result types in isolation.
If only one such body changed, the [editor](../../compiler/position.dx) can also retain a final type error inside its expression.
When multiple bodies change, the [ordinary pass](../../compiler/program.dx) preserves diagnostic order across imports and cycles.
Changes involving local specialization or dependent effect proofs still require the full check.
The checker remembers whether the baseline’s effect proofs permit isolation and whether its entry functions are independent of local specialization.
After an isolated success the [editor](../../compiler/position.dx) can record the entry against all current declarations when no other unit or specialization can add reports for that source.
A type, definition, reference, binding or call query can request the same check and share that recording even before an explicit check.
A failed attempt preserves the query’s ordinary rules, so position queries can still inspect valid bodies with invalid exports.
Inferred callback rows resolve imported bodies on demand and reuse only matching declaration identities.
Diagnostics, complete effect reports and builds still use the ordinary pass.
The [revision tests](../../compiler/revision.test.dx) change the target of a returned callback through two aliases and compare the resulting effects, errors and module bytes with fresh checks.
An [editor regression](../../compiler/pipeline.test.dx) checks that renaming an imported type diagnoses an unused field in an unchanged file and that restoring the name clears the error.

During an editor check the [symbol index](../../compiler/symbol.dx) can reuse completed call signatures that produced no cursor reports.
Each written call still records its destination.
For a record or enum without type arguments, the checker can reuse the member list when every report resolves a token inside that declaration to a nonlocal definition.
Each use repeats those reports in the original order until the recording is complete.
[Program tests](../../compiler/program.test.dx) cover overlapping reports, direct queries and aliases reached through cyclic imports.

A [JSON table](data-imports.md#arrays-of-objects) has a private passive element segment.
The mapper normalizes every row to the field order of its declaration and shares the type token.
The compiler resolves that layout once, checks each field and validates each constant initializer.
Within a pass it shares the completed entries between the declaration, array constructor and segment drop.
Each use still resolves the segment name and reports the reference.
The [symbol index](../../compiler/symbol.dx) skips reuse for direct queries in the declaring file and when checking the entries produces editor reports.
A new pass starts with an empty table cache.
A build can copy checked rows from a successful baseline when the [revision plan](../../compiler/revision.dx) preserves the mapped unit and all its imports.
The declaration must still be the same source form.
Changing the mapped file or recording editor positions requires a fresh check.

The [editor checker](../../compiler/position.dx) finishes recording position reports before a checked snapshot becomes available for queries.
Inspecting a type cannot append reports through an earlier signature context.
Display inference skips record fields that cannot expose a callback through a visible immutable path.
The [position tests](../../compiler/position.test.dx) cover recursive paths, opaque records and fixed permissions on other parameters.

[Editor type queries](../../compiler/position.dx) reuse inferred callback rows within a completed check.
Each entry belongs to one declaration and one caller namespace.
Queries with explicit or inferred type arguments use their own specialization.
The [position checks](../../compiler/position.test.dx) compare fresh and cached replies across specializations, opaque fields and edits.

The [revision planner](../../compiler/revision.dx) now compares the original forms recorded by the reader.
An edit between top-level forms or inline namespace members can [reuse independent checks](../../compiler/revision.test.dx) even when the same revision changes a function body.
The checker refreshes the edited namespaces and their importers so positions refer to the current text.
Use the [editor benchmark](../../bench/editor.md#first-request-after-an-edit) with `--site gap` to compare every reply with a fresh session.

[Repeated editor checks](../../compiler/symbol.dx) retain a scope's checked-storage flag and the locations of its implementation declarations on the second use.
Each pass still resolves the trait names against its current imports.
The [scope tests](../../compiler/symbol.test.dx) replace a private trait, change its signature and remove it while reusing the importing file.

# Emission and optimization checks

[Specification](../../spec.md) · [Testing and verification](index.md#testing-and-verification) · [Glossary](../glossary.md)

Run `node tests/signatures.mjs --compiler FILE.wasm --emit` to exercise all emission cases in a single process.
Use `--items` for the subset covering declarations, inference, patterns and derived implementations.
The [focused groups](../../tests/emission-group.mjs) also cover the full set in parallel.
Both full runs compare emitted bytes and diagnostics with a rebuilt in-memory dX compiler.
The parallel runner shares one adapter file across workers and verifies the two subsequent generations in the core group.
Derived JSON checks verify the exact path of malformed nested values and record field order.
Floating-point checks compare the generated functions with direct Wasm instructions and explicit rounding boundaries.

The standalone compiler checks trait views, default and static methods, parent requirements, overlapping implementations and associated types.
The [trait view suite](../../tests/trait-views.test.dx) packs two receiver types together and distinguishes methods with identical signatures even when an implementation reverses their declaration order.
The [signature checks](../../tests/signatures.mjs) verify trait diagnostics against expected locations and messages.

Run `node tests/signatures.mjs --compiler FILE.wasm --exports` to check export boundaries.
The `native-emission` group exchanges callbacks with an independent Wasm module and checks each result slot and the number of calls.
The `host-emission`, `bindings-emission` and `continuations-emission` groups cover host interfaces, destructuring and stack switching.
Wasmtime 48 cannot execute a switch that replies with a typed function reference, so that case uses binary validation.

The `nominal-emission` group checks record and enum identity across modules with different reachable declarations.
It also checks inherited fields before mutation, recursive layouts and the distinction between rejected host arguments and runtime traps.

The `forms-emission` group checks [reader spans and values](../../tests/reader-emission.mjs) and exchanges forms with a [typed fixture](../../tests/fixtures/reader-form.dx).
The `source-emission` group passes loaders and symbol indexes across modules and checks the generated checker against the command on every compiler entry point.
It reads top-level declarations independently of imports and resolves each file’s function names in a single batch.
A missing private function, an extra graph entry or a signature that changes between entry points fails the check.
Run `node tests/signatures.mjs --compiler FILE.wasm --reader` for both groups and callbacks in one process.

The `callbacks-emission` group checks captures, mutation and short-circuiting.
An independent Wasm module builds and invokes closures with a boolean result.
The boundary rejects integer-returning functions even though both results use Wasm `i32`.

The [standalone emission groups](../../tests/emission-group.mjs) include `arrays-emission`, `text-emission` and `propagation-emission`.
The array checks read back independently allocated WasmGC arrays after successful and trapping operations.
The text checks distinguish equal contents from shared references and exercise formatting, UTF-16 ranges and invalid surrogate pairs.
Propagation checks cover both success and early return for options and results.

The standalone [command suite](../../tests/commands.mjs) checks SIMD and wide arithmetic with `simd-emission` and linear memory with `memory-emission`.
The [vector fixtures](../../tests/vector-emission.mjs) compare both halves of each vector operation with explicit Wasm instructions on the same engine.
The memory fixtures cover Memory64, shared memory, custom page sizes, vector lanes and unaligned access.
Use `tables-emission` and `globals-emission` to check indirect calls, exceptions and state changes across repeated calls.
Use `tests/run-wasm.sh table-limits limits-command` to [read unsigned table limits](../../tests/wasm/table-limits/check.dx) without instantiating the fixture.
Run `tests/run-wasm.sh active-elements active-command` to [check table indices and callback identity](../../tests/wasm/active-elements/check.dx) and exercise active writes through distinct and aliased imports.
Run `tests/run-wasm.sh indirect-calls indirect-command` to exercise table dispatch in module and command builds without Node.
The [instruction checker](../../tests/wasm/indirect-calls/check.dx) counts ordinary and tail calls by signature and verifies that both callback factories return the same function index.
The [procedure host](../../tests/wasm/indirect-calls/procedures.wast) distinguishes a native call with no results from a call returning a single dX unit value.

Run `tests/commands.sh --compiler FILE.wasm scalar-emission` to check scalar arithmetic, operator aliases, bit patterns and numeric conversions.
The [host checks](../../tests/scalar.mjs) cover trapping and saturating conversions around integer limits and direct rounding from 64-bit integers to binary32.

Run `tests/commands.sh --compiler FILE.wasm signature-queries type-query` to check signatures, function bodies and editor queries.
The first group compares declared types with editor answers and the second checks inferred effects.
When labeled arguments conflict, dX checks them in written order and reports the first mismatch at its source location.

## Optimization checks

The [mapped reference checks](../../tests/commands/remapped-references.sh) exercise startup effects, callback cycles, captured aliases and the import order after pruning.
The [alias generator](../../tests/fixtures/remapped/check.dx) covers direct calls, generic aliases, shadowing and closure captures.
The runner executes every case and compares commands with only the name section removed for equivalent direct calls.
Typed Wasm probes call the exported function references and read memory and table slots at the original global offsets.
The [command marker checks](../../tests/commands/command-markers.sh) compare private type encodings and link records and packed arrays across independent builds.
Use `command-markers` and `remapped-references` alongside [`command-references`](../../tests/commands/command-references.sh) and `command-exports` for standalone reachability checks.
The latter covers [large literals](../../tests/wasm/literal-arrays/check.dx), [enum derivations](../../tests/wasm/derivations/check.dx), [fresh field reads](../../tests/wasm/aggregates/reads.wast) and [deep bindings](../../tests/wasm/depth/check-binding.dx).
The compiler compares unused length calls, field reads and discarded iterator construction with commands that omit them.

[Trait reachability checks](../../tests/wasm/trait-reachability/check.dx) compare stripped binaries with and without unused view specializations, host imports and collection dependencies.
The compiler checks argument effects, traps, captured array writes and constructor identity.
Use `tests/run-wasm.sh discard discard-command` for [unused values and captures](../../tests/wasm/discard/run.sh).
Use `discarded-branches discarded-branch-command` for conditional arms, `discarded-calls calls-command` for [calls and constructors](../../tests/wasm/discarded-calls/run.sh) and `trait-reachability reachability-command` for trait imports.
The shared byte comparisons check that discarded constructors and helper calls leave only observable operands.

[Aggregate checks](../../tests/wasm/aggregates/run.sh) cover nested destructuring, field evaluation order, reference identity and traps in discarded results.
Run `tests/run-wasm.sh aggregates aggregate-command` to check both compiler paths and inspect the emitted block results with the [Wasm reader](../../tests/wasm/aggregates/check.dx).
They also check early exits and tail calls through a sequence containing an indirect call.
The [host procedure regression](../../tests/fixtures/aggregate-sequence.dx) checks that a named imported procedure can be called through an erased table.

[Command result checks](../../tests/wasm/result-inference/check.dx) verify boolean normalization, import compaction and traps from calls whose results are discarded.
Run `tests/run-wasm.sh result-inference results-command` to compare inferred and explicit annotations byte for byte.
Each variant must still return 42, and the host checks exercise both an arithmetic trap and a tagged exception with a payload.
They compare inferred signatures with explicit annotations for direct calls, generic closures and partially annotated types.
[Closure checks](../../tests/wasm/closures/run.sh) exercise capture order, local returns, escaping function references and deep tail recursion.
Run `tests/run-wasm.sh closures closure-command` to exercise implicit module exports and stripped commands.
Both suites compare the bytes of inlined closures with equivalent direct calls.

Run `tests/run-wasm.sh known-branches branch-command` to compare [boolean matches](../../tests/wasm/known-branches/check.dx) with direct conditionals and check the effects of guarded arms.
Use `known-selection selection-command` for [strict operands and loop exits](../../tests/wasm/known-selection/run.sh) and `fallbacks fallback-command` for [callback evaluation](../../tests/wasm/fallbacks/check.dx).
The [propagation checks](../../tests/wasm/known-propagation/run.sh) run with `known-propagation propagation-command`.
They compare `try/option` with an explicit match and `try/result` with a capturing error mapper against a separate mapping call.
Both alternatives run success and failure paths and the direct translation must be no larger than its expansion.

[Conditional checking](../../compiler/body.dx) and [Wasm emission](../../compiler/emit.dx) use explicit work lists for nested `if` arms and conditions.
The [command tests](../../tests/wasm/conditional-depth/check.dx) exercise 2,048 levels in each position with both flag values.
They check host calls, eager `select` evaluation and branch hints.
The [diagnostic tests](../../compiler/body.test.dx) check that an invalid condition is reported before either malformed arm.

[Discarded conditionals](../../tests/wasm/discarded-branches/check.dx) omit the branch when neither arm can affect execution.
The compiler still evaluates effects and possible traps in the condition.
When a branch must remain, it keeps its hint and evaluates only the selected arm without producing an unused result.
The [local demand analysis](../../compiler/demand.dx) and [Wasm emitter](../../compiler/emit.dx) share the same test for skippable expressions.

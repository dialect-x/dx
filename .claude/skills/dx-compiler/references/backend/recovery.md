# Imports, recovery and reachability

[Documentation](../../../../../docs/index.md) · [WasmGC generation and recovery](../backend.md) · [Glossary](../../../../../docs/glossary.md)

For a new Wasm proposal, test `./dx build --module` and `./dx build --module --stdio` alongside direct compiler output.
Both commands [validate the binary](../../../../../tools/standalone.mjs) before publishing it.
If the target engine lacks the proposal, verify the output with the corresponding `wasm-tools validate --features` setting and run it on a supporting engine.
Pair a valid module with a [malformed one](../../../../../tests/commands/descriptors.sh) and require the specific validation error.
Matching only the proposal name can also accept the first engine’s missing-feature error.

For Node probes using `wasmtime run --invoke`, write generated Wasm to a file in the job’s temporary directory.
On Linux the pipe from Node can be a socket that Wasmtime cannot reopen as `/dev/stdin`.

When changing Wasm import or export types, link each rebuilt module with its original counterpart.
Rebuilding both ends together can hide a shared signature error.
For tests asserting source positions in call diagnostics, use `marked` in [the diagnostic suite](../../../../../compiler/diagnostic.test.dx) to identify the offending token.

For callback global chains, select the final global itself as well as a function that reads it.
A function can inline a private initializer and skip the chain validation needed by a [global export](../../../../../tests/wasm/callback-subtype-recovery/global.dx).

For changes to recovered GC types, start with `tests/run-wasm.sh gc-recovery` and run `tests/run-wasm.sh wasm-interface` at integration.
The latter includes GC, callback, atomic and SIMD recovery.
After changing a public reader enum, search for an existing variant in `tests/` and `tools/` to find exhaustive matches in embedded dX fixtures.
For a new `wasm/Instruction`, update the [instruction reporter](../../../../../tests/wasm-sections.mjs) and run `tests/run-wasm.sh wasm-bodies` with a positive decode case.
For `wasm/ExpressionError`, run both `wasm-bodies` and `wasm-interface` because each compiles its own reader client.
The focused runner shares the recovery fixture and skips duplicate groups when both are requested.
When adding support for a formerly rejected layout, check [CLI fixtures](../../../../../tests/wasm-groups.txt) and [raw byte fixtures](../../../../../tests/wasm-sections.mjs) for the old rejection.
Search for the numeric type code as well as its text spelling.
Convert it to an executable round trip and keep diagnostic coverage with a still unsupported layout.
Compile the recovered source for both one selected export and the full module.
Check body-only types, direct signatures, imports, both native result positions and concrete reference tests and casts separately.
These contexts differ in [visibility and package identity requirements](../../../dx/references/wasm-reader/aggregates.md).

For record finality, put two identical field layouts in one module and vary only `:wasm/open`.
Check the recovery key in `std/wasm.dx` and the grouped and standalone encoders in `compiler/binary.dx`.
Exchange values with the original module and test a subtype from a separate provider against both records.
For `:wasm/parent`, check child-only reachability and two equal child field lists with different parents.
Reverse a parent and child in `wasm/rec` and run `./dx check` with the group entirely unused.
Validate declaration order when registering the group because layout only visits reachable members.
Recover an inherited field whose child label differs from the parent label and rebuild the result.
This exercises the parent view during field lookup even when both storage types match.
For a recursive layout, let a field point to a child with a shorter name and leave the parent declaration as the only edge back.
Check that emission still puts the parent first and that recovery keeps both members in one group.

For recovered function references, read and rebuild the generated binary a second time.
The compiler may introduce typed locals or block results absent from the original.
Exercise calls after both passes.
To isolate a nested signature mismatch, keep the outer import signature fixed and vary just one callback slot in its record.
For a dX byte fixture, derive the section lengths and payloads with `wasm-tools parse FILE.wat | wasm-tools strip --all | od -An -tu1` when custom sections are irrelevant.
When adding support for a nested type, check the rejection cases in [Wasm interfaces](../../../../../tests/wasm-sections.mjs), [callback recovery](../../../../../tests/wasm/callback-entry-recovery/nested.sh), [GC recovery](../../../../../tests/gc-recovery.mjs) and [CLI recovery](../../../../../tests/wasm/cli-recovery-session/groups.sh).
For a recursive visitor, give the positive WAT fixture an explicit `(type $visit)` on the function.
Repeat the signature inline in a negative case and check that recovery rejects the distinct singleton type.
Test a callback as the only path to the concrete type so a direct parameter cannot hide a missing declaration or cause an unrelated import rejection.
For indirect calls, test an empty erased table where the call alone names the child type.
Resolve the declaration before checking cached ancestor signatures so a segment or initializer cannot mask a missing dependency.

When adding a Wasm instruction that can transfer control or trap, check `needs-bindings` in `std/wasm.dx`.
Pass its operands as parameters so a neighboring call or global read cannot mask a missing binding.
Test an unused result and a folded consumer such as `ref.is_null` against the original module.

For stack-switching recovery, run `tests/run-wasm.sh continuation-recovery wasm-bodies`.
When changing callback signatures, include `wasm-interface` and test both a named target and an imported global.
For zero results, leave a live value below the call and observe a side effect to detect both a stray value and a missing call.
For multiple results, use mixed widths and an observable call count.
Check that a single pair reference is rejected where separate slots are expected.
Use Wasmtime to execute both binaries.
For shared tags, pair each rebuilt module with its original counterpart and change a middle reply type in a negative fixture.
For generic binding, infer one type solely from the bound prefix and another solely from the remaining signature.
Check empty and full prefixes and a single type parameter that specializes to a nested pair.
Repeat with a named continuation destination so its identity cannot hide an input needed for inference.
For continuation parents, test an unrelated callback with the same slots as well as a declared callback subtype.
An inferred continuation can carry its callback’s declaration for layout lookup.
Only a declared continuation inherits a continuation parent.
A callback can return a continuation whose slots are stored only on the declaration.
Restore one signature layer on the operand before handlers and raw result emission inspect those slots.
Test a nullable return with exception injection and an immediate multi-result pattern.
For switches, vary the number of final results independently of the outgoing continuation’s parameter count.
For partial patterns, check the same three replies with a discarded tail, a named tail and a whole result.
Count allocations in the emitted Wasm and test reference identity separately with a pair in the final native slot.
Compare observable argument order and keep a discarded trapping instruction in the fixture.
If Wasmtime rejects a recovered module for combining GC and stack switching, inspect generated storage for unnecessary arrays.
For necessary GC allocations, [validate each generation](../../../../../tests/wasm/continuation-recovery/run.sh) with wasm-tools and [run the original and rebuilt modules](../../../../../tests/continuation-recovery.mjs) on V8 builds with WasmFX.
Report validation separately when execution is unavailable.

For callback identities embedded in generic arguments, run `verify/abi.sh phantom --optimized`.
For changes to Wasm function signatures or host entries, run `tests/run-wasm.sh --abi --optimized`.
When testing function identity, compare the emitted function indices for aliases, table initializers and returned references.
Wasmtime 48.0.11 accepts a WAST expectation of `(ref.func 1)` for a function returning `(ref.func 0)`.
Use a deliberately different index to verify that an identity check detects the mismatch.
Include a provider that never takes a local reference to its exported function.
Taking a reference can mask a missing signature marker by registering the type before export.
Check mismatched providers in both directions for zero, one and two Wasm results.
Exercise raw host inputs, repeated exports, tables, typed references and separately compiled providers.
Check that direct dX calls still use the original body and that result counts match both `export` and `export/values`.

## Command size and reachability

Run `tests/commands.sh --timings command-exports remapped-references command-markers command-references` for reachability and command size checks.
The source-map fixtures always use the launcher.

When changing which expressions a command can discard, keep reachability and emission on the same rule.
For constructor shorthand, compare the explicit and abbreviated forms both as exported results and as discarded calls in a command.
The [pipeline tests](../../../../../compiler/pipeline.test.dx) exercise `Default`, `Absent` and `Present` because identical live Wasm can hide different decisions about unused calls.
Compare assembled bytes with a hand-simplified command (WAT identifiers and spacing can differ) and run a case with a nested host call followed by a possible trap.
Run `tests/run-wasm.sh --compiler FILE.wasm discard-command discarded-branch-command calls-command literal-array-command` for the [shared discard checks](../../../../../tests/wasm/discard/run.sh).
Check the observed calls before and after a trap and verify both outcomes of the surrounding branch.
Use `demand/harmless` for the same bounded decision in local demand analysis and branch emission.
Only use `demand/harmless-body` at a function boundary where skipping a return cannot change the caller’s control flow.
Share a call budget across branches to bound work on recursive and branching call graphs.
When constant folding removes the only runtime use in a fixture, pair the folded case with a dynamic operand and assert that the runtime feature survives.
For source mappings, make the result observable and check that discarding the same call removes its mapping when no other use remains.

For changes confined to command size, measure the affected fixture with `./dx build` before and after, then run `bench/command-size.sh`.
The general benchmark builds libraries and skips command tree shaking.
The [benchmark guide](../../../../../bench/README.md) defines what each timer includes.

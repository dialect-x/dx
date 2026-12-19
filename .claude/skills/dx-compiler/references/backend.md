# WasmGC generation and recovery

## Emission and lowering

When changing an enum payload in the emitter, search for the case name in tests as well as the qualified type.
Inferred constructors such as `(variant _ Record ...)` can appear only in fixtures.
Run `./dx test compiler/binary.test.dx compiler/pipeline.test.dx` before starting the clean bootstrap.
Keep the payload cast even if a match arm ignores every field.
Check both a guarded arm and at least three unguarded cases with dense tags.
Verify that only the second test emits `br_table`.
Run `tests/commands.sh --compiler FILE.wasm patterns-emission` to check that a foreign value with the right tag and the wrong payload layout still traps.

Use `binary/local-set` to emit a local store when a subsequent load can reuse its value.
Only fold a read at the next instruction boundary with the same complete unsigned LEB128 index.
A source marker between the two instructions keeps the read separate.
Check offsets with `./dx test compiler/binary.test.dx`, `tests/run-wasm.sh branch-hints` and `tests/commands.sh bindings-emission source-map`.

Use `binary/unit` for a completed unit operation in a function body so an immediate drop can disappear.
Keep literal zero offsets in active data and element segments encoded as regular instructions.
Some initializer paths copy raw bytes without resolving instruction markers.

When adding a trapping constant expression, test an unused global, a zero-length table default and an unused passive segment.
Check the emitted sections in the [pipeline tests](../../../../compiler/pipeline.test.dx) alongside a nontrapping control that can disappear.
Check instantiation separately in the [proposal tests](../../../../tests/commands/proposals.sh).
Some engines delay passive segment evaluation until its first use.

When testing deep type graphs, expose the root in a reachable function signature.
An unused declaration can disappear before layout and a successful type check alone does not exercise emission.
Inspect the emitted type section for dependency order and recursion groups as in the [pipeline tests](../../../../compiler/pipeline.test.dx).

When sharing callback code, compare the emitted `global.get` indices for equivalent and distinct targets in the [pipeline tests](../../../../compiler/pipeline.test.dx).
Follow each immutable global back to its `ref.func` initializer in [source map tests](../../../../tests/source-map.mjs).
Suites instantiate the module for each case, so check that both suite export modes leave closure references in the body.
Measure fresh instantiation separately from recompilation when moving work into a global initializer.
Check closure identity separately with [constructor references](../../../../tests/variant-functions.test.dx).
For location checks, export the functions from a command with `--source-map` and verify that distinct sites retain their own locations.

After changing generated function bodies, rebuild the compiler and run a command test using the resident compiler.
For enum comparisons, use separate allocations for equal cases and include a handwritten implementation that equates distinct cases.
Run [the enum benchmark](../../../../bench/README.md#derived-enum-operations) with an adapter built from the edited compiler to separate code size from total size.
For a fixture compiled as both a command and a module, use a distinct export label or explicit module exports to avoid duplicating a public function name.
Check the single-case result separately because it can avoid comparison entirely.

For callback groups count every member in the type index space, including anonymous markers.
Exercise 127 and 128 parameters because the result also occupies a marker position.
Check the type names as well as execution.
Integer, boolean and unit results share storage but have distinct callback identities.
For a host procedure stored in a table, check the result count as well as the types.
Run `node tests/command-exports.mjs --compiler FILE.wasm indirect aggregates` to exercise zero native results and a single dX unit result.
Inspect the actual table entry from the host and call it through the erased table because a valid Wasm module can still trap at dispatch.

When a WIT lift rejects two apparently identical core signatures, inspect their recursion groups with `wasm-tools print`.
A dX boolean signature can have a marker sibling that makes it distinct from the canonical scalar signature.
Component targets use standalone function signatures for Boolean imports and forward marked exports through a structural entry.
Keep the original entry for dX callback recovery and verify both paths with [component tests](../../../../tests/component.mjs) and [native callbacks](../../../../verify/native-callbacks.mjs).

For a direct native call, inspect the target’s result slots and the declarative element segment separately.
Exercise a second function that takes a reference to the same target after the direct call has selected its slot.
Compare [closed scalar signatures](../../../../compiler/binary.test.dx) with open, marked and recursive signatures before sharing a type index.
Run `tests/run-wasm.sh --abi --compiler FILE.wasm --optimized` to check independent links.

For direct command emission, compare compiled bytes with an equivalent program stripped of unused declarations.
Place a dead function before a live target and an unread binding before a live local.
Check both a discarded pure call and a discarded trapping call.
Run `tests/commands.sh source-map` separately to verify source locations.

For argument exits, exercise ordered, defaulted and reordered calls with a failing `try/option`.
The checker can remove operands after a direct `return` before the emitter sees them.
Temporarily continue past the exit in each emission path and check that the [pipeline test](../../../../compiler/pipeline.test.dx) fails.

For local bindings, test both unused names and `_` with a trapping initializer.
They lower to different instructions and both must evaluate the initializer.
Cross index 127 with a parameter and at least 128 locals so the local count and slot indices differ.

When adding a binary expression, check the same local call in result position, inside an argument and under arithmetic.
For branching, alternate recursive calls between the first and second arms of two functions and use different base results.
Run even and odd depths beyond the ordinary call stack.
A call in the wrong tail position can skip the rest of its caller.

For a recursive loop, check the active Wasm frame as well as the target definition and type arguments.
A lifted callback can share its enclosing specialization while running in a separate frame.
Resolve unchanged parameters by slot and evaluate the remaining arguments before replacing any parameter.
Use [tail recursion tests](../../../../tests/tail-recursion.test.dx) for argument exits, swaps, shadowed values and handler scope.
Check the function marker, branch marker and annotated calls in [pipeline tests](../../../../compiler/pipeline.test.dx).

A direct call through a closure parameter still needs the environment from that invocation.
Exercise two different captures of the same literal in [the closure fixture](../../../../tests/fixtures/closure-capture.dx).
When forwarding a known code address, delay the final choice until all reachable bodies have been lowered.
Use named arguments to forward one closure to different destination slots and check that the call still reads the correct parameter.
Check both a late reference to an earlier forwarder and a self-tail call replacing the parameter, since the loop branch bypasses `enqueue`.

When changing lambda lowering, exercise a return in an argument and a return in the body separately.
Run `node tests/command-exports.mjs --compiler FILE.wasm closures discard` for local returns, shadowed captures and calls that must resume in the caller.
Check `tests/run-wasm.sh --compiler FILE.wasm calls` before changing when callbacks use direct calls.
Run `tests/run-wasm.sh --compiler FILE.wasm depth cli-diagnostics` for deep generic calls, immediate lambdas and errors at the innermost operand.
If checking succeeds but emission exhausts the stack, build `compiler/lookup.dx` with `--source-map` and repeat the failing build with that command.
The named Wasm frames distinguish descent through simplified bindings from ordinary calls.
Exercise two different functions with identical signatures before sharing a saved reference.
Check that the loop and final application retain separate source locations.
Use `tests/commands.sh --compiler FILE.wasm arithmetic-map` to check that lifted calls retain their source locations.
The library path can hide command-only regressions.

For labeled exits, check tail position at the destination and handler protection at the call site.
Keep at least one reachable `leave` in the fixture so simplification cannot remove the block before emission.
For protected tail calls, make an argument and the target throw the same exception in separate runs.
Only the argument reaches the handler in the calling function.
Compare the original and rebuilt modules with the [recovery checks](../../../../tests/cli-recovery.mjs).
Run `node tests/command-exports.mjs --compiler dx.wasm fresh-results` to check scalar exits and native result vectors through direct, table and reference calls.
Use `tests/commands.sh --compiler dx.wasm command-exports` for the broader standalone group.

For a direct `try_table` transfer, check that every handler passes its own binders in order to a block with matching native slots.
Test a swapped pair, a captured local and a wider reference label as controls.
A discarded named unit block needs no result slots.
Check the effect of a computed `leave` operand and keep a mixed unit and i32 branch table in the runtime tests.
Run `tests/commands.sh --compiler dx.wasm patterns-emission` to check branch tables with empty and live result slots.

For a direct suspension handler, include the captured continuation after the tag payload when comparing native slots.
Interleave `:switch` with repeated tags and distinct target depths because switch clauses do not introduce labels.
Check both direct and computed multi-result handlers with `tests/run-wasm.sh continuation-recovery` and `tests/commands.sh continuations-emission`.

When adding an instruction, check whether it embeds expressions outside `CheckedExpr.operands`, as suspension handlers do.
When rebuilding a body, test two distinct handlers and a normal result so a traversal order error cannot silently swap them.
Test a use reachable only through that edge and a dead sibling.
Run `tests/commands.sh command-exports proposals source-map` and `node bench/command-size.mjs`.

## Aggregates and multiple results

Keep all four recursive array types finite in signatures and unfold a single slot with `array-type/recursive-element` for checking or layout.
A required element is the array type itself, so traversals such as evaluation previews must stop before following that edge again.
The heap traversal follows the edge back to the reserved array index.
An ordinary array over the same element type must keep its own index.
Check both types against an independently assembled consumer with `tests/run-wasm.sh --compiler FILE.wasm gc-recovery`.

For faster recovery iterations, build a module adapter from the current compiler in a private temporary directory.
If a clean bootstrap is already planned, add `--keep-adapter "$work/adapter.wasm"` to `node tests/bootstrap.mjs lib/dx.wasm` and reuse its verified output.
Rebuild the adapter after changing the compiler.
The continuation, value and float recovery groups compile both the dX reader and its recovered modules with the selected adapter.
Use `--compiler` for `wasm-sections` and the `cli-` groups.
Keep the command checks at integration to cover the launcher and file handling.

```sh
node tools/bootstrap.mjs --module "$work/adapter.wasm" "$compiler"
tests/run-wasm.sh --adapter "$work/adapter.wasm" --list
tests/run-wasm.sh --adapter "$work/adapter.wasm" gc-recovery
tests/run-wasm.sh --adapter "$work/adapter.wasm" continuation-recovery values-recovery float-recovery
tests/run-wasm.sh --runtime --adapter "$work/adapter.wasm"
```

When removing a temporary aggregate, save initializer values in source order and delay pattern field reads until construction finishes.
In [command tests](../../../../tests/aggregate.mjs), let a later ignored initializer mutate a record returned by the first.
Check that a nested pattern observes the new value and that a retained reference keeps its identity.

Exercise native result annotations inside a namespace as well as at the root.
Use an alias with multiple results and an empty result list to catch name resolution treating brackets as a type.
For native result changes, run `tests/run-wasm.sh values-recovery` and `node verify/native-callbacks.mjs`.
Check an interior slot with different types on either side, a retained pair suffix and an ignored call that throws.
Run `node tests/command-exports.mjs --compiler "$(node tools/local-compiler.mjs)" match-results fresh-results native-bindings table-bindings import-bindings` for fresh returns, callbacks, table calls and named imports.
Return noncanonical boolean values from a raw Wasm provider and check the exact integers received by a host import.
A branch on a nonzero value alone cannot detect missing normalization.
Check the second recovery pass with `tests/run-wasm.sh --compiler "$(node tools/local-compiler.mjs)" cli-recovery`.
A temporary pair created by the emitter can introduce a nominal type absent from the input module.
For a recovered conditional, compare bytes after the first and second rebuilds.

Run `node tests/command-exports.mjs --compiler FILE.wasm command-results closures` for host results, signature inference and closure behavior.

Run `node tests/command-exports.mjs --compiler FILE.wasm known-branches` after changing `fold/control`.
When changing eager selection, keep `demand/children` and `emit/local-steps` in agreement about the retained operand.
Test the discarded side with a trap and the selected side with a value that a later operand can change.
Call a local lambda twice to exercise lifting and compare its bytes with a direct result when the discarded operand has no effects.
Pass the rewritten operation into `locals` for ordinary and multiple results.
Scheduling the original match after lowering it to a sequence can reenter the same rewrite indefinitely.
Use `body/reject-arm` to keep setup while discarding an impossible result.
A synthetic trap must have an exit type for the emitter to supply Wasm `unreachable`.

Run `node tests/command-exports.mjs --compiler FILE.wasm conditional-depth` for deep conditions and both arm directions.
Test `dx check` and `dx build` separately because the checker and emitter have independent work lists.
For protected bindings, run `tests/run-wasm.sh depth` and `node tests/command-exports.mjs --compiler FILE.wasm binding-depth`.
Keep a nested handler in the initializer and use the binding afterward so that a tail call cannot remove the test’s continuation.
When scheduling an inner condition in `branch-steps`, preserve scalar folding before adding the outer `Open` frame.
An unreachable import in a constant condition catches accidental changes to command dependencies.
An extra conversion between `bool/T` and Wasm i32 can grow the module on every pass while preserving its results.
For loops, keep the exit block and restart label even when a literal `true` eliminates the condition check.
A recovered loop uses `while true`, so emitting a branch on the literal would add another conditional on every pass.
Check the loop frequency and compare two recoveries with `tests/run-wasm.sh wasm-interface`.
Use different field types and arities for a match subject and its arm result to catch accidental reuse of the subject layout.
Inspect the native entry separately from the ordinary function.
When an adapter starts emitting a user body, check that its generated preamble stays unmapped and the first user instruction maps to the body.
Run both `node tests/source-map.mjs --compiler dx.wasm` and `node tests/arithmetic-map.mjs --compiler dx.wasm` after changing native tail calls.
Compare a fresh constructor with an existing pair and verify that only the latter needs field reads.
For a scalar-only fixture, also check that the type section omits the pair.
Computing a layout before choosing the native entry can register an unused nominal type even when the body contains no allocation.
Inspect the exported function body when checking for pair allocation.
For a forwarded result vector, check the native tail opcode and slot order after both `let` and `let/*` destructuring.
The latter can leave an empty binding list around the arm body.
Check the forwarding function separately from its callee because the callee may legitimately spill its own operands.

When lowering a multi-result block into locals, emit the stores in the enclosing frame, consuming the last result first.
Test with a non-null reference read after the block.
Numeric locals alone can hide a definite-initialization error.
Check an unread field with a trapping initializer in a command build.

When lowering array literals, compare 10,000 and 10,001 elements in Node as well as Wasmtime.
V8 rejects longer `array.new_fixed` instructions even when wasm-tools validates them.
Run `node tests/command-exports.mjs --compiler FILE.wasm literal-arrays derivations aggregates binding-depth` for chunk boundaries, large enum tags, field access and nested binding effects.
When optimizing an immediate literal read, compare against the constant command before requesting an array layout.
Test a later operand that mutates the selected input and another that traps.

For byte literal changes, run `node bench/byte-size.mjs`.
Compare constant reads with the expected integer command for both signed and unsigned access.
Comparing two literal reads can hide a redundant conversion shared by both.

When changing record identity, run `node verify/nominal-records.mjs --compiler FILE.wasm`.
The explicit path also works in an archive without a checkout seed.
Check both direct casts and nested array or callback targets.
A matching immutable layout permits reads while a surrounding array or function may also consume values.
With Binaryen 132 available, use `tests/run-wasm.sh --abi --compiler FILE.wasm --optimized` to check mixed links.
Run `tests/commands.sh --compiler FILE.wasm command-references` to check which commands can shorten nominal markers.
Use the final reachable imports and exports for that decision.
Check the resolved signature index after interning.
For exports, include two aliases of the same scalar function and a hidden function with a reference signature.
Use a mutable global and store a record when testing global identity after optimization.
Binaryen can narrow an immutable null initializer to `nullref`, which links to both nullable record types.
A scalar import can expose a nominal record through a sibling, a parent or a second callback group.
Link the same declaration from independent builds and reject an identical layout from a different owner.
A mixed recursion group can also contain an explicit function type in a marker position.
Exercise that collision in the [binary tests](../../../../compiler/binary.test.dx).

For enum layout changes, run `node verify/nominal-enums.mjs` before and after editing the emitter.
Compare matching aliases with mismatched owners, names, case counts and phantom arguments.
Check linking, casts and fresh allocations independently.

When eliminating an allocation, check how its operands reach the Wasm stack.
Use the checked instruction to distinguish one value per field from native multi-value packing.
Both can emit `struct.new`.
Test a discarded constructor containing a wide arithmetic result alongside ordinary fields.
For an immediate field or element read, select a mutable global read and overwrite that global in a later initializer.
Verify the earlier value survives and that a trap in the later initializer still traps.

## Imports and recovery

For a new Wasm proposal, test `./dx build --module` and `./dx build --module --stdio` alongside direct compiler output.
Both commands [validate the binary](../../../../tools/standalone.mjs) before publishing it.
If the target engine lacks the proposal, verify the output with the corresponding `wasm-tools validate --features` setting and run it on a supporting engine.
Pair a valid module with a [malformed one](../../../../tests/commands/proposals.sh) and require the specific validation error.
Matching only the proposal name can also accept the first engine’s missing-feature error.

For Node probes using `wasmtime run --invoke`, write generated Wasm to a file in the job’s temporary directory.
On Linux the pipe from Node can be a socket that Wasmtime cannot reopen as `/dev/stdin`.

When changing Wasm import or export types, link each rebuilt module with its original counterpart.
Rebuilding both ends together can hide a shared signature error.
For tests asserting source positions in call diagnostics, use `marked` in [the diagnostic suite](../../../../compiler/diagnostic.test.dx) to identify the offending token.

For callback global chains, select the final global itself as well as a function that reads it.
A function can inline a private initializer and skip the chain validation needed by a [global export](../../../../tests/callback-recovery.mjs).

For changes to recovered GC types, start with `tests/run-wasm.sh gc-recovery` and run `tests/run-wasm.sh wasm-interface` at integration.
The latter includes GC, callback, atomic and SIMD recovery.
After changing a public reader enum, search for an existing variant in `tests/` and `tools/` to find exhaustive matches in embedded dX fixtures.
For a new `wasm/Instruction`, update the [instruction reporter](../../../../tests/wasm-sections.mjs) and run `tests/run-wasm.sh wasm-bodies` with a positive decode case.
For `wasm/ExpressionError`, run both `wasm-bodies` and `wasm-interface` because each compiles its own reader client.
The focused runner shares the recovery fixture and skips duplicate groups when both are requested.
When adding support for a formerly rejected layout, check [CLI fixtures](../../../../tests/cli-recovery.mjs) and [raw byte fixtures](../../../../tests/wasm-sections.mjs) for the old rejection.
Search for the numeric type code as well as its text spelling.
Convert it to an executable round trip and keep diagnostic coverage with a still unsupported layout.
Compile the recovered source for both one selected export and the full module.
Check body-only types, direct signatures, imports, both native result positions and concrete reference tests and casts separately.
These contexts differ in [visibility and package identity requirements](../../dx/references/wasm-reader.md#struct-and-array-instructions).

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
When adding support for a nested type, check the rejection cases in [Wasm interfaces](../../../../tests/wasm-sections.mjs), [callback recovery](../../../../tests/callback-recovery.mjs), [GC recovery](../../../../tests/gc-recovery.mjs) and [CLI recovery](../../../../tests/cli-recovery.mjs).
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
For necessary GC allocations, use `checkWithGC` in the continuation fixtures.
It validates with wasm-tools and executes on V8 builds with WasmFX.
Report validation separately when execution is unavailable.

For changes to Wasm function signatures or host entries, run `node verify/native-callbacks.mjs` and `node verify/generic-records.mjs`.
Include a provider that never takes a local reference to its exported function.
Taking a reference can mask a missing signature marker by registering the type before export.
Check mismatched providers in both directions for zero, one and two Wasm results.
Exercise raw host inputs, repeated exports, tables, typed references and separately compiled providers.
Check that direct dX calls still use the original body and that result counts match both `export` and `export/values`.

## Command size and reachability

Run `tests/commands.sh --timings command-exports command-references` for reachability and command size checks.
The source-map fixtures always use the launcher.

When changing which expressions a command can discard, keep reachability and emission on the same rule.
For constructor shorthand, compare the explicit and abbreviated forms both as exported results and as discarded calls in a command.
The [pipeline tests](../../../../compiler/pipeline.test.dx) exercise `Default`, `Absent` and `Present` because identical live Wasm can hide different decisions about unused calls.
Compare assembled bytes with a hand-simplified command (WAT identifiers and spacing can differ) and run a case with a nested host call followed by a possible trap.
Run `node tests/command-exports.mjs --compiler FILE.wasm discard discarded-calls literal-arrays` for the [shared discard checks](../../../../tests/discard.mjs).
Check the observed calls before and after a trap and verify both outcomes of the surrounding branch.
Use `demand/harmless` for the same bounded decision in local demand analysis and branch emission.
Only use `demand/harmless-body` at a function boundary where skipping a return cannot change the caller’s control flow.
Share a call budget across branches to bound work on recursive and branching call graphs.
When constant folding removes the only runtime use in a fixture, pair the folded case with a dynamic operand and assert that the runtime feature survives.
For source mappings, make the result observable and check that discarding the same call removes its mapping when no other use remains.

For changes confined to command size, measure the affected fixture with `./dx build` before and after, then run `node bench/command-size.mjs`.
The general benchmark builds libraries and skips command tree shaking.
The [benchmark guide](../../../../bench/README.md) defines what each timer includes.

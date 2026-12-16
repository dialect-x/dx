# WasmGC generation and recovery

## Emission and lowering

When testing deep type graphs, expose the root in a reachable function signature.
An unused declaration can disappear before layout and a successful type check alone does not exercise emission.
Inspect the emitted type section for dependency order and recursion groups as in the [pipeline tests](../../../../compiler/pipeline.test.dx).

When sharing callback code, compare the emitted `ref.func` indices for equivalent and distinct targets in the [pipeline tests](../../../../compiler/pipeline.test.dx).
Check closure identity separately with [constructor references](../../../../tests/variant-functions.test.dx).
For location checks, export the functions from a command with `--source-map` and verify that distinct sites retain their own locations.

After changing generated function bodies, rebuild the compiler and run a command test using the resident compiler.
For enum comparisons, use separate allocations for equal cases and include a handwritten implementation that equates distinct cases.
Run [the enum benchmark](../../../../bench/README.md#derived-enum-operations) with an adapter built from the edited compiler to separate code size from total size.
For a fixture compiled as both a command and a module, use a distinct export label or explicit module exports to avoid duplicating a public function name.
Check the single-case result separately because it can avoid comparison entirely.

For direct binary emission, run `tests/run-wasm.sh wasm-sections` and [measure warm fixtures](../../../../bench/README.md#direct-binary-emission-for-fixtures).
Assert that `compile_fixture` returns a `wasm:` payload before comparing its bytes with `compile(source, modules, 'wasm-tools')`.
Otherwise an accidental fallback can compare the assembler with itself.
Test fallback with a supported function before and after an unsupported expression.
Put the unsupported operation in the right operand after several successful writes and compare the complete WAT with ordinary compilation.
When extending signatures, keep the [index boundary cases](../../../../tests/binary-emission.mjs) and vary types at equal arity.
For callback groups count every member in the type index space, including anonymous markers.
Exercise 127 and 128 parameters because the result also occupies a marker position.
Check the type names as well as execution.
Integer, boolean and unit results share storage but have distinct callback identities.
For a host procedure stored in a table, check the result count as well as the types.
Run `node tests/command-exports.mjs --compiler FILE.wasm indirect aggregates` to exercise zero native results and a single dX unit result.
Inspect the actual table entry from the host and call it through the erased table because a valid Wasm module can still trap at dispatch.

When a WIT lift rejects two apparently identical core signatures, inspect their recursion groups with `wasm-tools print`.
A dX boolean signature can have a marker sibling that makes it distinct from the canonical scalar signature.
For WIT `bool`, expose an ordinary `i32/T` adapter returning zero or one and verify the lifted boolean with [the component host](../../../../tests/component-string.c).

For direct command emission, compare `compile_command_fixture` bytes against `compile_command` piped through `wasm-tools strip -d '^name$' -`.
Place a dead function before a live target and an unread binding before a live local.
Check both a discarded pure call and a discarded trapping call.
Request `command_body` separately to verify mapped WAT and body offsets survive fallback.

For local bindings, test both unused names and `_` with a trapping initializer.
They lower to different instructions and both must evaluate the initializer.
Cross index 127 with a parameter and at least 128 locals so the local count and slot indices differ.

When adding a binary expression, check the same local call in result position, inside an argument and under arithmetic.
For branching, alternate recursive calls between the first and second arms of two functions and use different base results.
Run even and odd depths beyond the ordinary call stack.
A call in the wrong tail position can skip the rest of its caller.
Compare with the WAT emitter’s tail propagation in [compile.mbt](../../../../src/compile.mbt) and use distinct argument values with a noncommutative operator to expose reordering.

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
Run `node tests/command-exports.mjs --compiler dx.wasm fresh-results` to check scalar exits and native result vectors through direct, table and reference calls.
Use `tests/commands.sh --compiler dx.wasm command-exports` for the broader standalone group.
The `command-reachability` group is available without the `--compiler` flag.

When adding an instruction, check whether it embeds expressions outside `CheckedExpr.operands`, as suspension handlers do.
When rebuilding a body, test two distinct handlers and a normal result so a traversal order error cannot silently swap them.
Follow these edges in [command reachability](../../../../src/command-reachability.mbt).
For a new heap symbol, include it in [type roots](../../../../src/heap-groups.mbt).
Test a use reachable only through that edge and a dead sibling.
Run `tests/commands.sh --reference command-reachability proposals source-map` and `node bench/command-size.mjs`.

## Aggregates and multiple results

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
Use `tests/commands.sh --reference command-reachability` to exercise the same fixtures with the reference compiler.
When inlining differs, compare return values, host call order and traps on both compilers and keep byte comparisons specific to the optimizer that promises them.

Run `node tests/command-exports.mjs --compiler FILE.wasm conditional-depth` for deep conditions and both arm directions.
Test `dx check` and `dx build` separately because the checker and emitter have independent work lists.
When scheduling an inner condition in `branch-steps`, preserve scalar folding before adding the outer `Open` frame.
An unreachable import in a constant condition catches accidental changes to command dependencies.
An extra conversion between `bool/T` and Wasm i32 can grow the module on every pass while preserving its results.
Use different field types and arities for a match subject and its arm result to catch accidental reuse of the subject layout.
Inspect the native entry separately from the ordinary function.
When an adapter starts emitting a user body, check that its generated preamble stays unmapped and the first user instruction maps to the body.
Run both `node tests/source-map.mjs --compiler dx.wasm` and `node tests/arithmetic-map.mjs --compiler dx.wasm` after changing native tail calls.
Compare a fresh constructor with an existing pair and verify that only the latter needs field reads.
For a scalar-only fixture, also check that the type section omits the pair.
Computing a layout before choosing the native entry can register an unused nominal type even when the body contains no allocation.
Inspect the exported function body when checking for pair allocation.
The reference compiler can emit unrelated `struct.new` instructions in runtime helpers.

When lowering a multi-result block into locals, emit the stores in the enclosing frame, consuming the last result first.
Test with a non-null reference read after the block.
Numeric locals alone can hide a definite-initialization error.
Check an unread field with a trapping initializer in a command build.

When lowering array literals, compare 10,000 and 10,001 elements in Node as well as Wasmtime.
V8 rejects longer `array.new_fixed` instructions even when wasm-tools validates them.
Run `node tests/command-exports.mjs --compiler FILE.wasm literal-arrays derivations aggregates binding-depth` for chunk boundaries, large enum tags, field access and nested binding effects.
Use `tests/commands.sh --reference command-reachability` for the reference path.
When optimizing an immediate literal read, compare against the constant command before requesting an array layout.
Test a later operand that mutates the selected input and another that traps.

For byte literal changes, run `node bench/byte-size.mjs`.
Compare constant reads with the expected integer command for both signed and unsigned access.
Comparing two literal reads can hide a redundant conversion shared by both.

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

When changing Wasm import or export types, link each rebuilt module with its original counterpart.
Rebuilding both ends together can hide a shared signature error.
For tests asserting source positions in call diagnostics, use `compile_source_with_loader` so the checker has the original tokens.

For changes to recovered GC types, start with `tests/run-wasm.sh gc-recovery` and run `tests/run-wasm.sh wasm-interface` at integration.
The latter includes GC, callback, atomic and SIMD recovery.
After changing a public reader error enum, search for an existing variant in `tests/` and `tools/` to find exhaustive matches in embedded dX fixtures.
For `wasm/ExpressionError`, run both `wasm-bodies` and `wasm-interface` because each compiles its own reader client.
The focused runner shares the recovery fixture and skips duplicate groups when both are requested.
When adding support for a formerly rejected layout, check [CLI fixtures](../../../../tests/cli-recovery.mjs) and [raw byte fixtures](../../../../tests/wasm-sections.mjs) for the old rejection.
Search for the numeric type code as well as its text spelling.
Convert it to an executable round trip and keep diagnostic coverage with a still unsupported layout.
Compile the recovered source for both one selected export and the full module.
Check body-only types, direct signatures, imports, both native result positions and concrete reference tests and casts separately.
These contexts differ in [visibility and package identity requirements](../../dx/references/wasm-reader.md#struct-and-array-instructions).

For recovered function references, read and rebuild the generated binary a second time.
The compiler may introduce typed locals or block results absent from the original.
Exercise calls after both passes.
To isolate a nested signature mismatch, keep the outer import signature fixed and vary just one callback slot in its record.
When adding support for a nested type, check the rejection cases in [callback recovery](../../../../tests/callback-recovery.mjs) alongside [GC recovery](../../../../tests/gc-recovery.mjs).
Test a callback as the only path to the concrete type so a direct parameter cannot hide a missing declaration or cause an unrelated import rejection.

For stack-switching recovery, run `tests/run-wasm.sh continuation-recovery wasm-bodies`.
When changing callback signatures, include `wasm-interface` and test both a named target and an imported global.
For zero results, leave a live value below the call and observe a side effect to detect both a stray value and a missing call.
For multiple results, use mixed widths and an observable call count.
Check that a single pair reference is rejected where separate slots are expected.
Use Wasmtime to execute both binaries.
For shared tags, pair each rebuilt module with its original counterpart and change a middle reply type in a negative fixture.
For generic binding, infer one type solely from the bound prefix and another solely from the remaining signature.
Check empty and full prefixes and a single type parameter that specializes to a nested pair.
For switches, vary the number of final results independently of the outgoing continuation’s parameter count.
For partial patterns, check the same three replies with a discarded tail, a named tail and a whole result.
Count allocations in the emitted Wasm and test reference identity separately with a pair in the final native slot.
Compare observable argument order and keep a discarded trapping instruction in the fixture.
If Wasmtime rejects a recovered module for combining GC and stack switching, inspect generated storage for unnecessary arrays.
For necessary GC allocations, use `checkWithGC` in the continuation fixtures.
It validates with wasm-tools and executes on V8 builds with WasmFX.
Report validation separately when execution is unavailable.

For changes to Wasm function signatures or host entries, run `node verify/native-callbacks.mjs` and `node verify/generic-records.mjs`.
Repeat both commands with `--compiler FILE.wasm` and add `--cross` to the generic record check to link against the bootstrap compiler in both directions.
Include a provider that never takes a local reference to its exported function.
Taking a reference can mask a missing signature marker by registering the type before export.
Check mismatched providers in both directions for zero, one and two Wasm results.
Exercise raw host inputs, repeated exports, tables, typed references and separately compiled providers.
Check that direct dX calls still use the original body and that result counts match both `export` and `export/values`.

## Command size and reachability

Run `tests/commands.sh --reference command-reachability --timings` for command optimization changes.
The repeated binary fixtures share a compiler session.
After changing command assembly or the session driver, use `node tests/command-reachability.mjs --verify-cli` to compare each binary byte for byte with `dx build`.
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
For compiler timing or collection performance work, run `node bench/run.mjs > /tmp/dx-bench.json` before and after a change on the same machine.
Compare the matching workload and inspect the raw sample spread.
The [benchmark guide](../../../../bench/README.md) defines what each timer includes.

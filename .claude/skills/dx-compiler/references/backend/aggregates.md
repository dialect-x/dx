# Aggregates and multiple results

[Documentation](../../../../../docs/index.md) · [WasmGC generation and recovery](../backend.md) · [Glossary](../../../../../docs/glossary.md)

Keep all four recursive array types finite in signatures and unfold a single slot with `array-type/recursive-element` for checking or layout.
A required element is the array type itself, so traversals such as evaluation previews must stop before following that edge again.
The heap traversal follows the edge back to the reserved array index.
An ordinary array over the same element type must keep its own index.
Check both types against an independently assembled consumer with `tests/run-wasm.sh --compiler FILE.wasm gc-recovery`.

For faster recovery iterations, build a module adapter from the current compiler in a private temporary directory.
If a clean bootstrap is already planned, add `--keep-adapter "$work/adapter.wasm"` to `node tests/bootstrap.mjs lib/dx.wasm` and reuse its verified output.
Rebuild the adapter after changing the compiler.

If Wasmtime reports an incompatible `adapter::build-files` import, compare the SHA-256 of `lib/dx.wasm` with [the seed pin](../../../../../tools/seed.txt).
The [group runner](../../../../../tests/wasm/group.sh) uses that file to compile the [driver](../../../../../tests/wasm/adapter.dx) even when `DX_COMPILER` is set.
If the hashes differ, repeat the group with the same adapter in a clean copy after running `tools/seed.sh`.

The continuation, value and float recovery groups compile both the dX reader and its recovered modules with the selected adapter.
Use `--compiler` for `wasm-sections` and the `cli-` groups.
Keep the command checks at integration to cover the launcher and file handling.

```sh
tools/bootstrap.sh --module "$work/adapter.wasm" "$compiler"
tests/run-wasm.sh --adapter "$work/adapter.wasm" --list
tests/run-wasm.sh --adapter "$work/adapter.wasm" gc-recovery
tests/run-wasm.sh --adapter "$work/adapter.wasm" continuation-recovery values-recovery float-recovery
tests/run-wasm.sh --runtime --adapter "$work/adapter.wasm"
```

When removing a temporary aggregate, save initializer values in source order and delay pattern field reads until construction finishes.
In [command tests](../../../../../tests/wasm/aggregates/slots.dx), let a later ignored initializer mutate a record returned by the first.
Check that a nested pattern observes the new value and that a retained reference keeps its identity.

Exercise native result annotations inside a namespace as well as at the root.
Use an alias with multiple results and an empty result list to catch name resolution treating brackets as a type.
For native result changes, run `tests/run-wasm.sh values-recovery` and `verify/abi.sh callback-adapters --optimized`.
Check an interior slot with different types on either side, a retained pair suffix and an ignored call that throws.
Run `tests/run-wasm.sh match-results fresh-results block-tails` for native results and tail calls.
Use `match-command fresh-command block-tail-command` with the same runner for command exports.
Run `tests/run-wasm.sh native-bindings native-binding-command host-bindings host-binding-command` for callbacks, table calls and named imports.
Return noncanonical boolean values from a raw Wasm provider and check the exact integers received by a host import.
A branch on a nonzero value alone cannot detect missing normalization.
Check the second recovery pass with `tests/run-wasm.sh cli-callback-recovery`.
A temporary pair created by the emitter can introduce a nominal type absent from the input module.
For a recovered conditional, compare bytes after the first and second rebuilds.

Run `tests/run-wasm.sh results-command closure-command` for host results, signature inference and closure behavior.

Run `tests/run-wasm.sh --compiler FILE.wasm branch-command selection-command propagation-command fallback-command` after changing `fold/control`.
When changing eager selection, keep `demand/children` and `emit/local-steps` in agreement about the retained operand.
Test the discarded side with a trap and the selected side with a value that a later operand can change.
Call a local lambda twice to exercise lifting and compare its bytes with a direct result when the discarded operand has no effects.
Pass the rewritten operation into `locals` for ordinary and multiple results.
Scheduling the original match after lowering it to a sequence can reenter the same rewrite indefinitely.
Use `body/reject-arm` to keep setup while discarding an impossible result.
A synthetic trap must have an exit type for the emitter to supply Wasm `unreachable`.

Run `tests/run-wasm.sh --compiler FILE.wasm conditional-depth conditional-command` for deep conditions and both arm directions.
Test `dx check` and `dx build` separately because the checker and emitter have independent work lists.
For protected bindings, run `tests/run-wasm.sh depth` and `bash tests/wasm/group.sh binding-depth --compiler FILE.wasm`.
Both paths use the [same dX driver](../../../../../tests/wasm/depth/check-binding.dx) to check the exports of modules and executable commands.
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
Run `tests/commands.sh --compiler dx.wasm source-map arithmetic-map` after changing native tail calls.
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
Run `tests/run-wasm.sh literal-array-command derivation-command aggregate-command binding-depth` for chunk boundaries, large enum tags, field access and nested binding effects.
When optimizing an immediate literal read, compare against the constant command before requesting an array layout.
Test a later operand that mutates the selected input and another that traps.

For byte and i32 literals, run `bench/byte-size.sh` and compare the [constructor boundaries](../../../../../bench/size.md#constant-i32-literals).
Use a runtime index to retain the array and check the size of the whole module when a length prefix grows.
For packed bytes, check the low eight bits of each integer.
Compare constant reads with the expected integer command for both signed and unsigned access.
Comparing two literal reads can hide a redundant conversion shared by both.

For scalar array identity, run `verify/abi.sh scalar-arrays --compiler FILE.wasm` and repeat with `--optimized` to check links in both directions.
The [independent array layouts](../../../../../verify/abi.md#scalar-array-identity) must distinguish integer, boolean and unit arrays even though each stores i32 values.
If a module changes after renaming a reachable private record, compare the type sections with `wasm-tools print`.
The sibling function in a nominal record’s recursion group encodes its identity and can change size even when the fields stay identical.
When changing record identity, run `verify/abi.sh nominal-records --compiler FILE.wasm`.
The explicit path also works in an archive without a checkout seed.
Check both direct casts and nested array or callback targets.
For negative link tests, bind the provider of each import separately and require failure at the changed import.
The [recursive array checks](../../../../../verify/record-array.dx) exercise the argument and result positions independently.
A matching immutable layout permits reads while a surrounding array or function may also consume values.
With Binaryen 132 available, use `tests/run-wasm.sh --abi --compiler FILE.wasm --optimized` to check mixed links.
Run `tests/commands.sh --compiler FILE.wasm command-markers` to check which commands can shorten nominal markers.
Use the final reachable imports and exports for that decision.
Check the resolved signature index after interning.
For exports, include two aliases of the same scalar function and a hidden function with a reference signature.
Use a mutable global and store a record when testing global identity after optimization.
Binaryen can narrow an immutable null initializer to `nullref`, which links to both nullable record types.
A scalar import can expose a nominal record through a sibling, a parent or a second callback group.
Link the same declaration from independent builds and reject an identical layout from a different owner.
A mixed recursion group can also contain an explicit function type in a marker position.
Exercise that collision in the [binary tests](../../../../../compiler/binary.test.dx).

For enum layout changes, run `verify/abi.sh nominal-enums` before and after editing the emitter.
Compare matching aliases with mismatched owners, names, case counts and phantom arguments.
Check linking, casts and fresh allocations independently.

When eliminating an allocation, check how its operands reach the Wasm stack.
Use the checked instruction to distinguish one value per field from native multi-value packing.
Both can emit `struct.new`.
Test a discarded constructor containing a wide arithmetic result alongside ordinary fields.
For an immediate field or element read, select a mutable global read and overwrite that global in a later initializer.
Verify the earlier value survives and that a trap in the later initializer still traps.

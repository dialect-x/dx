# Native references, tables and lambdas

[Documentation](../../../../../docs/index.md) · [Compiler inspection](../lookup.md) · [Glossary](../../../../../docs/glossary.md)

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

For a constant command result, follow `fold/scalar` from `emit/emit-value` and `emit/branch-steps`.
Keep zero and negative i32 values distinct from a null result.
Look up captured locals by the identity of their binder token.
Run `./dx test --filter 'scalar folding' compiler/body.test.dx` to exercise the evaluator directly.
An unknown expression, a potentially trapping operation or an exhausted evaluation budget must fall back to ordinary emission.
Use `node tests/command-exports.mjs --compiler FILE.wasm literal` for byte comparisons, UTF-16 bounds and guard traces.

For an unused local, follow the reverse binding traversal in `compiler/demand.dx` and forward evaluation in `emit/local-steps`.
Compare binder tokens by identity because shadowed names and generated tokens can share a spelling or source offset.
Run `./dx test --filter 'demand distinguishes generated' compiler/body.test.dx` to check local reads and scalar array slots for both binding orders at the same offset.
Keep the demand pass and emitter on the same primitive classification so a retained effect always has its inputs.
Run `tests/run-wasm.sh --compiler FILE.wasm discard-command discarded-branch-command` and `tests/commands.sh command-exports` for byte comparisons and effect traces.

For a call through a local, follow `demand/callee` in both the read analysis and the emitter.
Resolve immutable targets in binding order before walking reads backwards.
Keep the call site for source maps and retain a slot for any use that observes the function value.
Run `tests/commands.sh --compiler FILE.wasm command-references` to check aliases against direct calls, including a captured alias and a reference comparison.

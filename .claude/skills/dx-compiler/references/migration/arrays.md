# Generic arrays and callback fields

[Documentation](../../../../../docs/index.md) · [Compiler testing](../migration.md) · [Glossary](../../../../../docs/glossary.md)

For generic array helpers, keep potential callback elements eligible before specialization and check the concrete type when following the read.
Include literal arguments in the factory, named call and local capture cache keys when a known callback array is present.
For a local lambda that captures the array, match the index parameter by binder identity in `demand/indexed-helper`.
Defer only the lambda body and keep setup calls and escaping reads in the ordinary walk.
Use `demand/every-target` for proofs that must hold for every possible callee.
It visits each shared alias once per proof and rejects unknown targets.
When many calls share a target, cache both proof outcomes by binder within one body and keep invocation arguments separate.
Use the `indexed` workload in `node bench/effect.mjs` to catch repeated walks across calls.
Run `node verify/effect.mjs --model indexChoices --model ignoredInputs --mutate` to check both uses.
Use argument slots before entering the callee and binder identity inside it so reordered arguments and shadowing stay distinct.
Run `node verify/effect.mjs --model helperIndices --model lambdaIndices --mutate` to exercise both call caches.
For immutable index copies, check both the backward walk in `demand/record-index` and the forward binding in `effect/learn`.
Returned lambdas use `effect/row-index` to resolve local literals without moving computed expressions into the factory.
Run `node verify/effect.mjs --model indexAliases --model arrayClosures --mutate` for both paths.
Run `node verify/effect.mjs --model safeLookup --mutate` to check two different reads of the same table in one caller.

For returned lambdas, `effect/row-elements` resolves array bindings inside the lambda and leaves captured arrays for the factory scope.
Deduplicate by binder and projected index so a first read cannot hide a different slot.
Keep the index expression's calls in `row-calls` and carry only the literal index or a placeholder for a computed index into the factory.
Check both `effects make` and the caller's report because an eager fallback can charge the correct import to the wrong operation.
For computed record receivers, `row-field` follows local copies and keeps only the selected path after `row-calls` has collected receiver effects.
Run the `computedReceivers` model with `--mutate` to check discards and repeated invocations.
Keep a harmless call in the mutation witness so removing the selected field cannot empty the target union and trigger conservative traversal.

Use `effect/field-callback` for both field grants and report inputs.
Keep a result field’s two alternatives separate when joining it with a concrete record and include its case when comparing projected targets.
Use `effect/case-grant` to leave the ungranted alternative reachable with an unknown target.
Only a complementary grant can fill that target.
Use `function/call-dependency` to resolve direct and returned grants and `effect/grant-dependency` to check them.
Keep `signature/Step` paths in reverse order for `effect/read-input` and replay them against the current arguments in `effect/result-targets`.
Use `--model delayedFields --mutate` to check the selected field, case and deferred host calls.
Use `effect/captured-path` before moving a field read across a lambda boundary in the effect view.
Preserve the receiver’s local bindings and keep invocations on mutable paths or computed receivers conservative.
Run `--model inferredFields --mutate` to compare with explicit contracts and catch loss of field identity.
Run `--model caseCalls --mutate` to compare both bounds with equivalent named rows.
Use `--model resultFieldCases --mutate` to check that widening one grant to the whole field exposes a forbidden call.
Run `--model resultFieldPaths --mutate` for record patterns, direct reads and nested field paths.
Use `default/row-leaf` to find a closure or native callback under consecutive standard options and a possible `Nullable`.
Use `default/row-payload` for row inference and keep `default/payload` specific to standard options.
Keep the tag in `effect/wrapped-callback` when a present null and an absent option have identical callback targets.
Test both a known `Some null` and the `None` fallback before changing this representation.
Run `node verify/effect.mjs --model nullableRows --model nullableCalls --mutate` for shared and concrete targets.
For a nullable data input, check its non-null payload with `signature/row-value` or `function/row-data` before using the data proof.
Run `node verify/effect.mjs --model nullableDataRows --mutate` for null and present data through generic helpers.
For a result beneath those options, `function/option-result` recognizes one or both callback cases.
Use `function/row-callback` on the result leaf to check both signatures and `effect/result-input` to restore the abstract option cases.
Keep the selected tag through `effect/optional-result-targets` for immediate and delayed substitution.
Keep concrete arguments as nested case summaries so `None` and the data case stay distinct.
Pass a delegated row through each `Some` pattern and then through the matching result case.
Mark the callback inside the result first and use `default/with-row-leaf` to restore the options in type queries.
Keep optional argument insertion on `default/payload` because it supplies exactly one layer.
Run the `nestedOptions` model to compare declared and inferred rows across imports.
Use `omittedResultRows` to check that synthesized `Present` and `Absent` preserve the cases of explicit option constructors.
For a declared return bound, `effect/result-targets` follows the stored options through `optional-result-targets`.
Only a complete option summary without `Some` establishes absence.
Use the `delayedResultRows` model to compare invocation and discard with and without declared bounds.
Keep eligibility for moving a nested match with absent or literal guards in the effect view separate from selecting a single arm.
A `Some` tag cannot by itself settle a nested `Ok` pattern, so keep `by-tag` strict.
Use `arm-outcome` to distinguish a definite mismatch from a possible match and a certain selection.
Use `constant-boolean` to recognize a true result after setup without dropping calls made by the guard.
Run `setupGuards` with `--mutate` to check that an unknown result keeps the fallback reachable.
A computed false guard can still call the host, so replace only the body in the effect view.
Run `rejectedGuards` to check the guard’s calls, the fallback and the continuation.
Use `literalGuards` to compare nested guard selection at direct calls, closure construction and invocation.
Use `unknownGuards` to compare both input values when no subject summary selects a single arm.
Check every source arm before pruning so the type checker still enforces restrictions on unreachable bodies.
Inspect imports on a command when testing tree shaking because a library retains all its declared imports.
Apply `reachable-arms` before `guarded-match` separates early returns from continuing arms.
Keep the original arm array and source index in `Projected` so that a moved return cannot hide a possible continuation.
Use `catchAllGuards` to check that neither tag selection nor a catch-all hides the continuation.
Check the callback targets and the ordinary effect walk together with `nestedFallbackRows`.
Use `nestedEnumArms` to check source order and payload positions across user-defined constructors.
Use `recordArms` to check immutable field identity across reordered initializers and competing alternatives.
Run `./dx test --filter "nested record" compiler/program.test.dx` for stale mutable fields, guards and unknown inputs.
Look up each refutable child by its declared slot because scalar payloads can be missing from a summary.
When comparing an imported call path, include the namespace as displayed from the caller.
When widening accepted callback shapes, run both full test files above before bootstrapping.
Filtering on `host effects` misses rejection tests named for specific row forms.
Keep this check separate from target tracking, which also follows generic slots that might specialize to functions.
When following calls, pass the actual argument targets through the ordinary slots.
Compare delegated targets by binder identity and never reuse their proof for a concrete or unknown target.
Keep annotation references available to type and definition queries without adding edges to the emitter.

# Returned cases, guarded searches and folds

[Documentation](../../../../../docs/index.md) · [Compiler testing](../migration.md) · [Glossary](../../../../../docs/glossary.md)

For returned enum cases, match the exact constructor skipped by `demand/inspect` with the argument array in `effect/payloads`.
Keep option callbacks and result propagation on their dedicated paths.
Check that discarded closures leave setup effects intact and recursive captures widen to unknown.
Count an unchanged argument or its immutable alias in an unchecked payload as one stored read.
Keep direct calls and ordinary forwarding distinct from storage when a helper contains no lambdas.
Use `delayedPayloads` to compare independent slots and repeated calls.

Use the same reachable arms for host calls and returned values.
A known nonempty list cannot return itself through the empty branch of `list/tail`.
Share an existing case of the same specialized type during finite construction.
Keep a symbolic enum parameter as a leaf until the call supplies its value.
A finite fold can share a concrete accumulator of the same specialization through that substitution.
On a widened recursive path, preserve repeated edges only when they were already concrete before substitution.
On recursive calls retain at most one repeated case with direct callbacks.
Use case depth only to reject unequal shapes and test equal depths with different leaves through shared branches.
Keep visit keys independent of argument order and compare the full callback slots within a bucket.
Use the recursive chain in `tests/commands.sh --compiler FILE.wasm script` to catch repeated scans of every suffix.
Run the `listTails`, `arms` and `caseMappers` models together after changing branch selection.

For recursive traversals distinguish a directly invoked step from forwarding alone.
Require a tag match without guards, a data result for the step and the same declaration, specialization and callback slot on each recursive edge.
The traversal may return input elements because every use of the step is a call or a forward to itself.
For a captured transform, count direct calls in the step without entering nested lambdas and compare them with all non-copy reads in the enclosing helper.
Require the enclosing helper to return data and follow each forwarded slot to a proven consumer.
Keep the storage proof restricted to the exact returned expression even when a call or primitive consumes a traversal result.
Check the actual argument at each invocation and keep unknown tails conservative.
Use `listFolds` and `listPredicates` to verify call order, forwarded predicates and short circuits.

When a callback result selects an aggregate, separate the value it returns from the effects of invoking it.
For a constant predicate require a reachable final literal, exclude earlier exits and check that every target agrees.
Keep both the result and the permitted calls in `CheckedHelper` when forwarding a checked callback.
Use `listFilter` with `--mutate` to test invocation before and after filtering.

For searches and folds track the matched parameter by binder identity.
On a repeated declaration at the same matched type, require an existing payload of the previous complete match subject.
Compare child identity so a new constructor of the same type cannot count as progress.
A nested fold can instead descend to a direct type argument of the previous subject after expanding aliases.
This lets an inner fold consume a newly constructed group without permitting polymorphic growth.
For a lambda forwarding enum parameters to a named helper, map each callee slot to its source binder and specialize the helper at the actual call.
Keep evaluation of setup effects separate from the returned value.
Run `listConcat` with `--mutate` to check reordered arguments against a host call.
After replacing a library fold with direct traversal, rerun the matching model with `--mutate` and keep an explicit inline fold when its callback mapping is under test.
Construct the input independently so the mutation cannot change the group order before reaching the step.
Restore the previous subject when returning to the caller.
A growing accumulator cannot justify another step or prevent descent through the shrinking input.
Run `listReverse` and `listSearch` with `optional`, `nestedOptions` and `optionalRows` after changing this rule.

For a count guard before a structural match, retain the matched input even on the final call.
Keep derived countdown values inside return summaries and include them in the summary cache key.
The general effect work queue must stay finite, so only forward existing literal indices there.
Run `node verify/effect.mjs --model listSlices --mutate` and check that the changed guard admits an executed host call.

For returned records, pair the exact constructor skipped by `demand/inspect` with the captured targets built by `effect/fields`.
Compare non-copy reads inside the stored lambda with non-copy reads across the entire factory.
Subtract immutable copies on both sides so an inner copy cannot hide an eager call.
Preserve the lexical capture in factory summaries even when ordinary invocation analysis already inspected the binding.
Follow a single forwarded argument by checked slot only when its call supplies the result.
Use `savedPulls` for aliases, shadowing, reordered generic calls and setup effects.
For a nested capture, compare non-copy reads in the argument lambda with those of the entire factory.
Follow the receiving slot until its storage is proved and reject a cycle without a storage site.
Use `nestedPulls` to compare binary step arguments across interleaved streams.
Query construction independently when a pull and setup can reach the same import along equally short paths.
Change an imported factory in a live checker session to verify that a setup call invalidates the original pure bound.
Check recursion through direct field calls as well as named helpers because a closure can create a fresh environment without adding a named call to the path.
Run `node verify/effect.mjs --model lazyPulls --mutate` to compare checker paths with Wasm calls.

Distinguish a callback passed through unchanged from a factory whose result supplies a callback.
When specializing a final match by enum case, first check that the tag alone determines the arm.
Keep payload slots separate from ordinary parameters and populate each arm in its own scope before computing the fallback.
Test a guard that can reject a known tag and isolate a setup effect by making every returned callback pure.
In the effect view, use the original arm order to select both returns and continuing values.
Keep sequential calls distinct from ordinary alternatives so a wildcard cannot hide a later call.
When testing narrowed bindings, start with three possible constructors and handle one before an overlapping alternative.
Run `node verify/effect.mjs --model remainingCases --mutate` to catch a dropped callback even when the remaining set is smaller than the original.
When trimming unreachable arms, run `node verify/effect.mjs --model armPrefixes --model splitArms --model catchAllGuards --model resultSequences --mutate` to check both cases.

When a lambda forwards part of an argument, identify the parameter by its binder and slot and replay the selected fields at the call site.
Check the same saved lambda with reversed inputs in both call orders.
Exercise a mutable intermediate field and recheck the recursion guard after substitution because the argument can introduce new nested types.

When transforming nested callback summaries, cache each child by object identity within one transformation.
Check both a shared child repeated at every level and independent children of the same type carrying different targets.
Reuse across calls can substitute the wrong argument.

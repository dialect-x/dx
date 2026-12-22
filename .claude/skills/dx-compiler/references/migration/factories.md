# Named factories and lambda environments

[Documentation](../../../../../docs/index.md) · [Compiler testing](../migration.md) · [Glossary](../../../../../docs/glossary.md)

For a named factory, share checked bodies through `effect/checked-body` and cache eligibility in `effect/factories`.
Use a fresh environment for each call’s argument slots and type substitutions.
Use the type arguments already specialized by `effect/targets` when a parameter supplies the factory.
Merge every possible producer result and abandon the proof when even one alternative is unknown.

When a specialized return type lets the checker discard a match arm, test every exit that can bypass the final constructor.
Put a denied import on each arm in turn and compare both the effect report and executed calls.
Run [`genericAbsence`](../../../../../verify/optional-callbacks.md#propagated-absence) for `try/option` in a constructor, a binding and a sequence.
Pair it with [`propagatedResults`](../../../../../verify/error-handling.md#propagation-and-chained-results) to check that forwarding a local callback still succeeds.

For an explicit `return`, distinguish a tail branch from a constructor payload and test the discarded operand on both sides of an eager `select`.
Run [`returnPositions`](../../../../../verify/optional-callbacks.md#returns-inside-computed-operands) and compare these with a discarded callback value that never runs.
Use `returnTargets` to distinguish a factory exit from a return in a nested lambda and check the resolved path through a shadowed local.

Run `factoryInputs` to compare creating a callback with invoking it on both branches.
For early returns, test an inferred lambda result beside one with an expected type.
The inferred form can retain its declared result in `Interrupted` even though it never falls through.
Run [`factoryReturns`](../../../../../verify/returned-callbacks.md#helper-results-and-inline-factories) with `--mutate` to check both branch orders.

When joining enum returns, include propagation even when the failing case carries no callback.
For example, a `None` arm in the caller can read the host after the factory bypasses a local `Some` callback.
Run [`caseReturns` and `factoryPropagation`](../../../../../verify/records.md#enum-returns-from-inline-factories) with `--mutate` to check both explicit and implicit exits.
For eagerly checked inline factories, compare the returned targets in `effect/same-target`.
Keep captured result summaries finite and use `inlineFactories` to catch reuse across distinct lexical bindings.
When refining a helper’s return value, retain its invocation permissions separately in `CheckedHelper`.
Run `helperResults` to exercise both an effectful factory returning a local function and a local factory returning a host import.
Follow final callbacks, field reads, constructors and named factory calls through `Let`, the last expression of `Do` and all arms of `If` and `Match`.
Evaluate factory arguments on the `Parent` stack before marking the declaration active so nested calls to the same helper remain valid.
Cache each checked call by expression identity inside its own scope to avoid revisiting the rest of a deep argument chain.
Use `node verify/effect.mjs --model returns --mutate` for direct callback results and the 4,000 nested calls in `tests/script.mjs` for stack safety.
Keep direct and optional callback resolution in `targets`.
For aggregate results, cache each pair of shared subtrees in `effect/merge-known`, including pairs with no known result.
Run `node tests/check-session.mjs --compiler "$candidate" --annotations` to check sharing and invalidation after an edit.
Pass the rebuilt compiler explicitly when checking new effect assertions.
Run `node verify/effect.mjs --model branches --mutate` and repeat with `--model arms` to catch lost targets on either control path.
Guard active expansions by declaration so a recursive call that swaps arguments still stops.
Reuse completed summaries only when concrete types, callback slots and known scalar arguments agree.
Run `node verify/effect.mjs --model guardedErrors --model capturedGuards --mutate` to check repeated calls with opposite guard arguments.
Keep a captured flag in the identity of the factory result and test a dynamic argument after a known one.
Keep the setup of a guard with a known final value because it can call the host or propagate an earlier error.
Run `node verify/effect.mjs --model wrappers --mutate` to replay a host call hidden by ignoring the callback slots.
Keep the ordinary call traversal for captures and initializer effects.
Run `node verify/effect.mjs --model factories --mutate` to check that an early exit cannot hide a different callback.
Keep the final field independent of the early exit in the counterexample so a second unresolved expression cannot mask the mutation.

Check lambda bodies in their defining environment so captured callback parameters keep their targets.
A function checked with a known callback must still be revisited with an unknown one.
Test recursion that swaps two callbacks and two bounded callers that invoke the same helper with different targets.
For a concrete method receiver, use the same `trait/resolve-method` selection as `emit/method-work`.
Follow the selected `Direct` implementation and test both a default and an override.
For derived equality, hashing and ordering, mirror `emit/derived-fields` using the specialized types from `derive/field-types`.
Include every case payload and keep the selected method in the visit key so proving equality cannot discharge hashing.
For record defaults, display and JSON codecs, inspect the specialized expression from `body/default-record` or `body/derive-method` in the defining namespace.
Start with empty callback bindings because these generated bodies receive no callback parameters.
Only the generated `Values` dispatch is call-free by construction.
Keep new dispatch kinds unresolved until their implicit calls are checked.
Run `tests/commands.sh --compiler FILE.wasm derived-traits` for direct execution, negative cases and byte comparisons.
Give negative command fixtures a valid `main` and check the diagnostic path so a missing entry cannot mask the intended failure.
Run `node tests/check-session.mjs --compiler FILE.wasm --derivations` to exercise edits behind an opaque imported type.
Run `node bench/effect.mjs` to compare a cycle with one or all functions annotated and verify invalidation after edits.
When adding an operation that can call a function implicitly, inspect the target in `effect/observe` as well as visiting its operands.
Test an unresolved target and an imported target reached through a helper.

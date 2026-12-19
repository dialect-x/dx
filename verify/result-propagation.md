# Result splitting and propagation

[Verification](README.md) · [Effect models](models.md) · [Running the verifier](effects.md)

## Splitting results and options

The [dX result models](result-split.dx) generate closure and native reference pairs for split results, propagation and nested options.
Their [tests](result-split.test.dx) check the first reachable read and distinguish the setup performed on each exit.

Run `node verify/effect.mjs --model splitResults --mutate` for 320 programs with callbacks in both result cases.
Compare the construction row and both callback rows with the inferred type.
Check named callbacks, forwarding lambdas and early returns in sequences, bindings and matches.
Execute both outcomes and count setup calls separately from callback invocations.
Setup inside a returning branch must run only on that branch.
Dropping the error target must allow a forbidden host call through `Err`.

Run `node verify/effect.mjs --model optionalSplit --mutate` for 640 factories returning those two closures through one or two standard options.
The 2,240 executions include an absent branch at each depth.
Compare both inferred invocation rows and the setup row with actual calls and results.
Treating a reachable `Some` as absent must expose a forbidden host call.

## Saved, forwarded and native callbacks

The [dX result models](result-split.dx) also follow saved callbacks, intermediate calls, forwarded options and nested propagation.
Their [tests](result-split.test.dx) check when a direct read gives a shorter diagnostic than the first read in a factory.

Run `node verify/effect.mjs --model savedSplit --mutate` for 384 factories that return a result through shadowed local aliases.
The factory and caller choose independently which payload to invoke.
The 1,152 executions count calls through the shared value and setup skipped after an early return.
Hiding the success payload must admit a forbidden call even when the caller discards the result.

Run `node verify/effect.mjs --model forwardedOptions --mutate` for 480 factories that forward another factory’s result with `try/option`.
The 1,360 executions distinguish an outer `None` from `Some None` by counting setup after one or two unwraps.
Check the inferred types, direct and aliased calls, native references and both callback cases.
Dropping the early `None` must admit a forbidden host call in the caller’s absent arm.

Run `node verify/effect.mjs --model nativeSplit --mutate` for 1,344 programs with native references on one or both sides of a standard result.
Check `ref/func`, native parameters and forwarding closures in direct, optional and propagated results.
The 3,456 executions compare both cases, each absent layer and setup on early exits.
Ignoring native targets must admit a forbidden call through `apply`.

## Intermediate results and nested propagation

Run `node verify/effect.mjs --model splitPropagation --mutate` for 192 factories with callbacks in both cases and a propagated failure.
Compare direct propagation, an identity mapper and an option fallback.
Count setup calls in the operand, continuation or fallback and check both invocation rows.
Dropping the exits at the caller must allow a forbidden callback to execute while leaving the factory’s construction check intact.

Run `node verify/effect.mjs --model intermediateResults --mutate` for 384 programs that unwrap a callback and propagate another.
Check named targets and forwarding lambdas when the factory discards, invokes or returns the success callback.
Execute both paths and count both calls when the factory and its caller invoke the same callback.
Compare effect reports and inferred rows for local bindings and inline constructors.
Dropping the intermediate success target must permit a forbidden call.

Run `node verify/effect.mjs --model nestedPropagation --mutate` for 256 programs that propagate a callback during another operand’s setup.
Execute the inner failure, outer failure and success paths.
Check that only the latter two perform the later setup and only the outer failure uses its mapper.
Keeping just one error exit must allow a forbidden call.

## Data failures and fallbacks

The [result failure models](result-failure.dx) track error payloads, discarded callbacks and independent specializations of one factory.
Their [tests](result-failure.test.dx) check each concrete failure input and identify the safe program used to detect stale specialization.

Run `node verify/effect.mjs --model dataFailures --mutate` for 45 programs where only the successful result carries a callback.
Propagate a data error with `try/result`, `:map-error` or `try/option :error` and inspect the factory row and both effect reports.
Place the host call in the caller’s error arm, its guard or the success arm and execute known and conditional outcomes.
Compare invoking and discarding a success callback when propagation can prevent the factory from returning it.
Forgetting the propagated error tag must permit a forbidden call.

Run `node verify/effect.mjs --model partialFailures --mutate` for 15 programs where an alternative pattern binds either a known failure or a value read from a mutable field.
Execute both alternatives and compare direct host calls with calls through a returned callback.
Treating an incomplete set of cases as a guaranteed failure must permit a forbidden call on success.

Run `node verify/effect.mjs --model dataFallbacks --mutate` for 32 programs with two possible failures and a callback on success.
Compare two option fallbacks with a fallback followed by a mapped result.
Run both failure paths and the successful callback after swapping the error arguments of a discarded call.
Dropping an option fallback must expose a forbidden call in an arm or guard.

Run `node verify/effect.mjs --model nestedDataFallbacks --mutate` for 48 programs where the fallback is itself a `try/result`, a mapped result or a `try/option`.
Exercise the inner failure, the outer failure carrying the inner success and the final callback.
Selecting the error payload in place of a successful record must hide a reachable host call from the checker.

## Callbacks returned on failure

Run `node verify/effect.mjs --model failureResults --mutate` for 24 programs with two early failures and a final result.
Execute all three paths while invoking only the success callback, only the error callback or neither.
The first operand also carries a host callback in its intermediate success case that must never reach the caller.
Dropping the early failures must expose a forbidden host call.

Run `node verify/effect.mjs --model genericResults --mutate` for 60 programs calling one generic factory at two different error types.
Compare the generic declaration and both call-site rows in both orders.
Run each program on success and on a propagated failure with a callable error.
Ignoring type arguments in the body cache must reject a safe discarded callback after a change in error type.
Dropping the early failure must expose a forbidden import through its payload.

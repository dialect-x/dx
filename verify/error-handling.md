# Error mapping and fallback callbacks

[Verification](README.md) · [Effect models](models.md) · [Running the verifier](effects.md)

## Propagation and chained results

The [dX mapper models](result-mapper.dx) predict how option and result operations consume or forward callback arguments.
Their [tests](result-mapper.test.dx) distinguish eager setup, skipped mappers, replacement callbacks and repeated calls through a relay.

Run `node verify/effect.mjs --model propagatedResults --mutate` for 256 programs that unwrap and return callbacks through `try/result` or `try/option`.
Compare named and inline operands with closures and native references.
Count setup calls on either side of propagation, error mapping, eager invocation and invocation after extraction.
The mutation drops the successful callback during propagation and must expose a reachable host call.

Run `node verify/effect.mjs --model chainedResults --mutate` for 256 programs chaining `result/and-then` or recovering with `result/or-else`.
Each program exercises two lambda inputs and a branch that skips the lambda.
Compare calls during transformation with later calls through the payload and check the inferred invocation row for callbacks in either result case.
Dropping the returned targets must expose an unpermitted host call.

## Inline, library and saved mappers

Run `node verify/effect.mjs --model inlineMappers --mutate` for 48 programs using an inline error mapper.
Exercise both failure choices and a success that skips conversion.
Check the factory’s inferred row and effect report separately from the caller’s invocation of the returned callback.
Skipping the mapper body must allow an execution that calls a forbidden import.

Run `node verify/effect.mjs --model libraryMappers --mutate` to exercise the same 48 mapper cases through `result/map-error`.
Compare the inferred row, host calls and values with direct propagation.
The library helper appears on the path for calls during conversion.
Dropping a forwarded input from the returned targets must expose a forbidden import.

Use `node verify/effect.mjs --model savedMappers --mutate` and `node verify/effect.mjs --model savedPropagation --mutate` for saved mappers.
Each model runs 96 programs with a local binding or an alias.
Compare the same rows, host calls and results as the inline forms.
Ignoring the captured body or dropping the returned error targets must expose a forbidden import.

Run `node verify/effect.mjs --model mappedResults --mutate` for 48 programs with named and aliased error mappers.
Check both outcomes when a mapper invokes or ignores its argument and returns the input, a local function or a host import.
Compare invocation with discarding the mapped error.
Treating every mapper as the identity must expose a forbidden host call.

## Callbacks mapped by case

Run `node verify/effect.mjs --model caseMappers --mutate` for 216 programs and 432 executions.
Exercise `result/map`, `result/map-error` and `option/map` directly and through a wrapper.
Compare the general row with calls that always invoke the callback or always skip it.
Forward a captured callback through a recursive helper that copies it and calls the wrapper twice with different argument orders.
Require one setup call when supplied and two callback calls only for the active case.
Check the import path, call count and ordered arguments when constructing either argument reads from the host.
Setup passes zero and the callback receives the payload three.
The mutation inverts case selection and must let a forbidden call reach the host.

Run `node verify/effect.mjs --model fallibleMappers --mutate` for 144 [fallible mapping programs](result-mapper.dx) and 288 executions.
Each `option/try-map` callback can return either an `Ok` or an `Err`.
The [checks](result-mapper.test.dx) distinguish absence, success and failure with different return values.
They also compare the inferred callback effects of a general wrapper with the effects of wrappers that always skip or always invoke the callback.
An error from the first of two independent transformations still permits the second call when the caller discards the first result.

Run `node verify/effect.mjs --model mappedCallbacks --mutate` for 288 programs and 576 executions.
A named, inline or aliased mapper returns a callback in either the success or the error case.
Check calls from each case separately and together with inputs that are present, absent or selected at runtime.
A read during mapper setup still runs on absence.
Removing every propagated error from the selected branches must allow a forbidden read on a present input.

## Raised and forwarded errors

The [dX error models](error-exit.dx) compare saved fallback callbacks with those constructed only when an option is missing.
Their [tests](error-exit.test.dx) distinguish setup from invocation and compare an early raise with a raise in tail position.

Run `node verify/effect.mjs --model matchedErrors --mutate` for 432 [branch combinations](error-exit.dx) and 1,728 executions.
Each arm returns a callback through `try/result`, `try/option` or an error mapper.
Discard a previous result before invoking the callback of the selected error.
Check every combination of a guard and a tag arriving at runtime.
Keeping only one of two reachable errors must let a forbidden host call execute.

Run `node verify/effect.mjs --model boundErrors --mutate` for 72 programs and 288 executions.
Save the input in one or more bindings before matching it.
A binding initializer or an earlier step can read directly or propagate a different error callback.
Check both the number of host calls and whether they originate in the helper or the caller.
Removing the binding during branch selection must allow a forbidden call.

Run `node verify/effect.mjs --model guardedErrors --mutate` for 144 programs and 576 executions.
Pass the same option with both guard values before consuming the last call’s result.
The guard can inspect the original argument, an immutable copy or a new binding with the original name.
The mutation reverses a known boolean and must allow the caller to invoke a forbidden error callback.

Run `node verify/effect.mjs --model pairedErrors --mutate` for 96 programs and 384 executions.
Choose the option constructor and the guard from the same local, its negation, another flag or a shadowed binding.
The mutation swaps the constructors and must admit a forbidden call on a present input.

Run `node verify/effect.mjs --model raisedErrors --mutate` for 72 programs raising a callback in a match arm.
Check both a final match and a match in an initializer with a continuing success arm.
Count setup separately from invocation when discarding the result, matching its error or calling a helper.
Dropping the early exit from the match must expose a forbidden host call.

Run `node verify/effect.mjs --model forwardedErrors --mutate` for 48 programs propagating a forwarding lambda in an inline error.
Check each mapper with two failure inputs and a success that skips the mapper.
Compare the reported construction effects and returned callback row with the actual host calls.
Ignoring the mapper must expose a forbidden call through a replacement callback.

## Saved and optional fallbacks

Run `node verify/effect.mjs --model savedFallbacks --mutate` for 24 programs binding the fallback before the option check.
Exercise a direct local, an alias and an alias whose original name is shadowed.
Compare the construction and invocation rows against the host call counts on both paths.

Run `node verify/effect.mjs --model optionFallbacks --mutate` for 36 programs returning an error callback on absence.
Check both option cases with an inline closure, a locally bound closure and a closure that computes a result after invoking its target.
Count setup on the discarded result as well as the one used by the caller.
Dropping the fallback target must let a forbidden import execute.

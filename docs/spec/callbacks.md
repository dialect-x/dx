# Direct calls and closure adapters

[Specification](../../spec.md) · [Code generation](index.md#code-generation) · [Glossary](../glossary.md)

The [function checker](../../compiler/function.dx) examines only the input types of an arrow when looking for callback helpers.
[Program tests](../../compiler/program.test.dx) distinguish callable results from optional callbacks and arrays of callbacks.
A later call must still satisfy its own effect bound.

The [emitter](../../compiler/emit.dx) scans call arguments from the end for a known lambda, named function or forwarded callback.
It tracks one destination parameter while preserving evaluation order for positional and labeled arguments.
The [closure checks](../../tests/wasm/closures/effects.wast) preserve fresh closure identity and exercise loops that replace the callback.
[Pipeline tests](../../compiler/pipeline.test.dx) cover nested arguments, reused adapters and late callers that require indirect calls.

Repeated calls can pass the same named function or constructor directly when the destination parameter and adapter match.
Several paths can also forward the same parameter through immutable aliases.
Independently forwarded parameters still require an indirect call because a later caller can change either one.
The [closure tests](../../tests/wasm/closures/effects.wast) exercise different destination slots and recursive calls with live captures.

The [emitter](../../compiler/emit.dx) shares the code reference for each closure site while allocating a fresh environment on every evaluation.
The [pipeline tests](../../compiler/pipeline.test.dx) keep both forms of test suite lazy and the [closure tests](../../tests/lambda-inputs.test.dx) check independent captures.
[Source map tests](../../tests/fixtures/source-map/check.dx) follow each code global to its original function.

The [emitter](../../compiler/emit.dx) can use a direct call through an internal parameter when every reachable caller supplies the same closure code.
It still evaluates the closure and passes that invocation’s environment.
An immutable alias may forward the same code address.
The [closure tests](../../tests/wasm/closures/effects.wast) cover fresh captures, a later reference to the callee and a loop that replaces the callback.

Named callbacks share one Wasm adapter per specialized target and callback layout.
Constructor references such as `(variant/fn _ Left)` and `(variant/fn Choice Left)` share an adapter when the inferred enum, case and callback layout agree.
With source maps enabled, each constructor site retains its own location.
Each evaluation still allocates a distinct closure, so sharing code preserves `ref/same` results.
The [emitter](../../compiler/emit.dx) loads closure code from an immutable global initialized by `ref.func`.
The initializer declares the function, so it needs no duplicate element entry.
Test suites keep the reference in the function body to avoid initializing unused code in every fresh instance.

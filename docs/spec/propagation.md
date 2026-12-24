# Error propagation and callback paths

[Specification](../../spec.md) · [Type checking](index.md#type-checking) · [Glossary](../glossary.md)

[Mapped error propagation](../../.claude/skills/dx/references/types/errors.md#translating-errors-during-propagation) uses `(try/result value :map-error mapper)`.
Only the failure branch evaluates and calls the mapper.
Direct lambda mappers in commands use local slots.
The Wasm reader, JSON-RPC decoder and file operations use this form.

[Lazy option errors](../../.claude/skills/dx/references/types/propagation.md#returning-an-error-for-a-missing-option) use `(try/option value :error expression)` inside a result-returning function or lambda.
Only `None` evaluates the error expression.
Command lookup uses this to compute spelling suggestions on demand.
JSON-RPC decoding distinguishes missing fields from malformed values.

[Lazy defaults](../../.claude/skills/dx/references/standard-library/results.md) use `option/value-or-else` with a zero-argument callback or `result/value-or-else` with an error handler.
Use `option/or-else` to try another optional lookup.
It preserves a present option by identity and invokes the fallback once on absence.
Use `result/or-else` for fallible recovery, including a change of error type.
Success wraps the original payload in a fresh `Ok` of the output type.
The compiler omits an unused callback literal for a fresh `Some` or `Ok` in command builds.
Both argument expressions still run in order.
For example, in `(option/value-or-else (variant option/T Some (read)) (do (log) (lambda [] (retry))))`, the command calls `read` and then `log`.
It can omit the import for `retry`.

The compiler eliminates the failure branch of [immediate successful propagation](../../tests/wasm/known-propagation/check.dx) through `try/option` and `try/result`.
The payload of a fresh `Some` or `Ok` still runs once, including any side effects or trap.
The compiler also omits the unused arm of a literal `if` after checking both paths.
[Literal command tests](../../tests/wasm/literals/check.dx) compare signed and unsigned i32 comparisons, UTF-16 code unit lookups and text matches with their constant results.
Run `tests/run-wasm.sh literals literal-command` to check both compilation modes and compare the stripped command bytes.
The standalone compiler bounds evaluation of closed expressions and emits ordinary code when it cannot prove a result.
An out-of-bounds lookup still traps at runtime.
A text match omits guards for impossible patterns and evaluates remaining guards in order.
A command can omit imports used only on these unreachable paths.
The operands of `select` remain eager even with a constant condition.
A command can drop the unused value and its callback import after preserving the effects and traps of both operands and the condition in source order.
The compiler can omit later arguments, calls and their imports after an immediate `None` or `Err` in a strict expression.
Earlier operands still run in source order, including calls with reordered arguments.
[Executable tests](../../tests/wasm/fallbacks/check.dx) cover effects, traps, runtime branches and local exits from immediate lambdas.
The compiler still checks the types of expressions following a known failure.

Both callback payloads of a required `result/T` can now [share a row](../../.claude/skills/dx/references/language/result-arguments.md).
The [paired row checks](../../verify/result-rows.md#paired-and-named-result-rows) compare named and positional permissions for closures and native references across 576 programs.
Higher-order helper contracts still require a shared row when both payloads bind names.

Nested propagation can return an error callback independently of the enclosing operand’s success and failure callbacks.
The [nested propagation checks](../../verify/result-propagation.md#intermediate-results-and-nested-propagation) cover all three paths in 256 programs with and without an outer error mapper.

An intermediate `try/result` can now propagate one callback while its success callback is discarded, invoked or returned.
The [effect checks](../../verify/result-propagation.md#intermediate-results-and-nested-propagation) compare permissions, type queries and actual calls for both outcomes of 384 programs.

Factories returning callbacks in both cases can share the same propagation analysis across permission checks and type queries.
The [propagation checks](../../verify/result-propagation.md#intermediate-results-and-nested-propagation) run 192 programs on success and failure with direct propagation, error mapping and option fallbacks.

A factory returning callbacks in both cases of `result/T` can now expose separate construction, success and failure rows across guarded early returns.
The [effect checks](../../verify/result-propagation.md#splitting-results-and-options) compare type queries and host calls for both outcomes of 320 programs.

The [propagation suite](../../tests/propagation.mjs) runs with the rebuilt command and in-memory compiler during clean bootstrap.
It checks inferred signatures, emitted bytes, execution, failure identity and four diagnostic locations.
An explicit early return and a `raise` must emit identical modules and evaluate the host callback only on failure.

The checker lowers `raise` to an early return of `Err` after validating its payload against the enclosing result type.
This lets a returned closure delegate its invocation effects while setup still runs at the raise site.
The [raised error model](../../verify/error-handling.md#raised-and-forwarded-errors) exercises both a final match and a match that can skip a later binding.

A forwarding lambda in an inline `Err` operand of `try/result` can now pass its invocation row to the caller.
A mapper that calls the lambda still needs the permission during propagation.
The [forwarded error model](../../verify/error-handling.md#raised-and-forwarded-errors) checks both paths with mappers that retain, replace or choose the returned callback.

A local closure passed as `try/option`’s error fallback can delegate its invocation effects through immutable aliases.
The [saved fallback model](../../verify/error-handling.md#saved-and-optional-fallbacks) checks that invoking the alias before unwrapping still requires permission during construction.
A nested lambda has its own return destination.

An inline forwarding lambda in `try/option :error` now contributes its invocation row to the returned error callback.
Calls that construct the fallback still contribute to the enclosing function.
The [effect model](../../verify/error-handling.md#saved-and-optional-fallbacks) checks both option cases and counts setup separately from invocation.

A factory returning a callback inside `Err` can defer the callback’s host permissions until invocation.
The inferred error row includes failures propagated through `try/result`, saved error mappers and the fallback in `try/option :error`.
The [effect models](../../verify/error-handling.md) compare the rows with Wasm execution for both result cases.

[Result inputs](../../.claude/skills/dx/references/language/result-arguments.md) can delegate a callback row through `Err` when the success payload is data.
The [effect models](../../verify/result-rows.md#calls-and-dependencies-by-case) check both cases with named and positional permissions, native callbacks, shared rows and returned closures.
The checker accounts for host calls made while constructing the argument even when the receiving helper skips the callback.

## Inferring mapped results

[Mapped propagation](../../.claude/skills/dx/references/types/errors.md#translating-errors-during-propagation) combines the expected success type with the mapper’s input type.

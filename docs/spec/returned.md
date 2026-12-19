# Returned closures and payloads

[Specification](../../spec.md) · [Higher-order effects](index.md#higher-order-effects) · [Glossary](../glossary.md)

A [standard result](../../.claude/skills/dx/references/language/result-rows.md) can now carry an optional callback with its own effect bound in either case.
The [checker tests](../../compiler/program.test.dx) cover early returns, stored values, mapper setup and calls through imported factories.

A [callback factory](../../compiler/effect.dx) can return a plain data error before constructing its success callback.
The effect checker tracks that exit through `try/result`, `:map-error` and `try/option :error` so the caller pays for host calls in reachable error arms and guards.
The [dataFailures model](../../verify/result-propagation.md#data-failures-and-fallbacks) checks the factory and caller separately and runs both outcomes.
When `try/option :error` supplies an immutable record or enum, the caller can rule out patterns that contradict its known fields and tags.
The [dataFallbacks model](../../verify/result-propagation.md#data-failures-and-fallbacks) covers two possible failures, a successful callback and a discarded call with different arguments.
Unknown data, mutable fields and host calls made while constructing a fallback still count.
A direct `let` binding or `do` step that must propagate `Err` or `None` rules out the final callback.
A matching constructor or a local with one fully known case proves that exit.
Earlier errors and setup effects still count, and the [partialFailures model](../../verify/result-propagation.md#data-failures-and-fallbacks) checks that an unknown alternative keeps success reachable.

The effect checker follows successful records and enum values through nested `try/result` and `try/option` expressions.
When a fallback itself uses propagation, its inner failure returns directly and its inner success supplies the outer failure.
The [nestedDataFallbacks model](../../verify/result-propagation.md#data-failures-and-fallbacks) checks both paths independently against the actual host calls.

For a returned lambda that calls a field on a captured record, the checker keeps calls in a receiver sequence on the invocation row.
A local copy can preserve the receiver even when another binding shadows its name.
The [computed receiver checks](../../verify/records.md#computed-receivers-and-mutable-fields) compare the call trace with an equivalent field lookup performed during construction.

A returned closure that forwards its arguments to a callback field on a captured record can be created without invoking the callback, even through mutable fields.
It observes later writes through aliases.
An invocation needs the field’s checked host bound or remains unresolved when the field is mutable and unbounded.

For factories, `dx type` shows complete host rows on the returned callback separately from the construction row.
For example, `(-> (-> i32/T :effects [read]) :effects [])` creates a callback without host calls and allows it to call `read` when invoked.
An unresolved target keeps its callback arrow unannotated.

A local alias of an imported higher-order function instantiates its host effect row independently at each use.
For a helper that ignores an unrestricted callback, `dx type` shows the known host imports or `:effects []` on the outer arrow.
An unresolved indirect call still leaves that arrow unannotated.
The [session checks](../../tests/check-session.mjs) compare direct and aliased calls for inferred and explicit rows, including rejected bounds, emitted imports and runtime call order.

Returning a lambda that selects a callback from an immutable array preserves the selected callback's effect row.
Calls inside the lambda, including array initialization and index evaluation, count when the lambda runs.
A helper that discards the lambda incurs none of those calls.

A [returned lambda](../../.claude/skills/dx/references/language/returned-callbacks.md) can now match its own enum parameter with different callback payloads at each invocation.
The [enumParameters model](../../verify/returned-callbacks.md#captured-results-and-enum-parameters) checks shadowed names, discarded closures and repeated calls with different tags.

A [returned closure](../../.claude/skills/dx/references/language/returned-callbacks.md) can now match a captured user-defined enum and defer calls through the selected payload.
The [capturedEnums model](../../verify/returned-callbacks.md#captured-results-and-enum-parameters) checks distinct callback slots with identical types in concrete and generic enums.

A [returned closure](../../.claude/skills/dx/references/language/returned-callbacks.md) can match a captured result or optional callback without charging its invocation to construction.
The [capturedResults model](../../verify/returned-callbacks.md#captured-results-and-enum-parameters) compares closure and native payloads across repeated invocations.

[Named result parameters](../../.claude/skills/dx/references/language/shared-rows.md#sharing-a-host-row-with-a-result-parameter) can share a row with a direct callback in an immediate or returned bound.
The [namedResultRows model](../../verify/result-rows.md#paired-and-named-result-rows) compares each shared row with its individual permissions.

[Helper effects](../../.claude/skills/dx/references/language/result-arguments.md) can now depend on the success callback in a standard result.
The [resultHelperRows model](../../verify/helper-rows.md#direct-optional-and-result-helpers) compares named helpers with inline lambdas and checks host calls during argument setup separately from invocation.

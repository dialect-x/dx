# Higher-order and optional helpers

[Specification](../../spec.md) · [Higher-order effects](index.md#higher-order-effects) · [Glossary](../glossary.md)

Creating a local closure or method reference does not invoke it.
For example, `(let f (method/bind Read run (tick)) x)` evaluates `(tick)` once even though it never calls `f`.
A discarded closure can capture another callback without invoking that callback.
The checker still verifies the types and callback contracts inside both bodies.
The [localClosures model](../../verify/callback-inputs.md#unused-local-closures) checks the effect report and executes each program under all four permission combinations.

Written helper rows now support [native callbacks](../../.claude/skills/dx/references/language/shared-rows.md#native-callbacks-in-helper-rows) directly or in consecutive standard options.
Written and inferred rows check each native result slot and type queries render zero slots as `[]`.
The [directHelperRows and optionalHelperRows models](../../verify/helper-rows.md#direct-optional-and-result-helpers) compare closures with native references returning zero, one or two values.

Written helper rows now accept [closures in consecutive standard options](../../.claude/skills/dx/references/language/forwarding.md#passing-a-callback-through-an-option).
A shared name can bind direct and wrapped inputs together.
The [optionalHelperRows model](../../verify/helper-rows.md#direct-optional-and-result-helpers) checks named and inline helpers over present, absent and conditional callbacks.
Inline matches resolve payloads in the scope of each invocation.

The [host effect checker](../../compiler/effect.dx) uses the specialized payload type to distinguish an option carrying data from one carrying a callback.
For example, mapping a pure increment over `Some 41` produces `Some 42`, so a subsequent `option/value-or-else` needs no permission for its fallback.
[Constructor tests](../../compiler/program.test.dx) cover generic aliases and callbacks stored in records with packed fields.
An earlier [`try/option`](../../verify/optional-callbacks.md#propagated-absence) can still return `None` from a helper whose final expression constructs `Some`.
The caller needs permission for its fallback unless all those operands are known to be present.
The [optionValues model](../../verify/optional-callbacks.md#data-returned-by-generic-helpers) checks both presence and absence through standard helpers.

A known `Some` carrying a closure or native reference rules out the `None` fallback.
A known `None` rules out a guard on `Some`.
The [guard and exit models](../../verify/optional-callbacks.md#guards-and-exits-for-optional-callbacks) keep both paths possible when an earlier return or propagated absence can change the selected case.

A helper can ignore a callback supplied directly, through `ref/nullable` or inside standard options.
The [nullableCalls model](../../verify/optional-callbacks.md#calls-through-nullable-references) exercises inline and saved nullable closures with both required and optional parameters.
The [unusedOptions model](../../verify/callback-inputs.md#unused-options-and-data) checks named functions, inline lambdas and saved closures with both present and absent values.
Constructing an argument can still require host access even when its callback never runs.

A named helper can forward a callback through local aliases to other named functions that never use it.
The checker follows each supplied parameter slot, including reordered and repeated arguments.
If a target invokes the callback or lets it escape, the caller still accounts for the body.
Local aliases alone leave the callback unused.
Calling the original or a copy, returning it or capturing it in a nested closure still counts as a use.
The [forwardedInputs model](../../verify/callback-inputs.md#named-inputs-captures-and-ignored-arguments) distinguishes eager argument setup from the deferred invocation.

Direct calls to helpers over records and enums of [supported data](row-polymorphism.md) exclude the body of a provably unused lambda.
The [unusedData model](../../verify/callback-inputs.md#unused-options-and-data) compares imported functions, local aliases, inline helpers and choices between lambdas.
Every target must leave the callback unread and the caller still accounts for argument setup.

Written helper contracts can describe transformations of records and enums.
The [aggregateRows model](../../verify/helper-rows.md#aggregates-and-array-transforms) compares imported helpers and inline lambdas over records and an enum containing a record.
For a mutable counter it also checks the updated value through the original reference.
Written and inferred rows share the same checks for visibility, specialization and recursion.

Optional transforms now share their host row with a helper returning the transformed record or enum.
The [eventRows model](../../verify/helper-rows.md#event-callbacks-and-enum-errors) checks concrete and generic transforms through closures and native references.
For a helper that directly matches an omitted callback or explicit `None`, the checker can follow a callable field returned by the fallback.
It still checks the effects of the helper body separately.

Optional callback inputs and result errors can contain nested records, enums and arrays.
The [type query tests](../../compiler/position.test.dx) cover mutual recursion, repeated specializations and the traversal limit.
The [effect models](../../verify/helper-rows.md#event-callbacks-and-enum-errors) execute nested events and conversions to records containing enum errors.

An optional callback can accept a record of supported built-in values.
The same check permits such an error record when inferring the callback row of a successful result.
The [effect models](../../verify/helper-rows.md#event-callbacks-and-enum-errors) compare record and enum events and check error conversion through `try/result`.

Typed arrays qualify for callback rows when their elements recursively resolve to supported built-in values.
The [arrayRows model](../../verify/helper-rows.md#aggregates-and-array-transforms) checks mutation of the original array, immutable results and nested arrays through an imported alias.

The checker accepts `v128/T` and `i31/T` in [callback rows](../../.claude/skills/dx/references/language/shared-rows.md#values-in-callback-rows).
The [numericRows model](../../verify/helper-rows.md#numeric-and-packed-transforms) checks imported transforms at signed wraparound boundaries with scalar Wasm entry points.

Host effect rows now accept text and mutable or immutable packed arrays at both element widths.
The [packedRows model](../../verify/helper-rows.md#numeric-and-packed-transforms) checks imported generic helpers, type queries and host calls with and without a forwarding contract.

Named dX helpers can now ignore callback arguments under the same rules as local lambdas.
The [namedInputs model](../../verify/callback-inputs.md#named-inputs-captures-and-ignored-arguments) checks reordered arguments, aliases and choices of named and local targets.

A directly called local helper can ignore a callback without charging the caller for the callback body.
The [ignoredInputs model](../../verify/callback-inputs.md#named-inputs-captures-and-ignored-arguments) compares two callback slots, argument setup and both outcomes of a helper choice.

Direct calls through local helper choices now use the actual callback at each invocation.
The [directChoices model](../../verify/callback-inputs.md#direct-calls-and-helper-choices) checks both branches and both call orders when the same helper also reaches a checked receiver.

The self-hosted checker accepts local helper choices passed to parameters with [polymorphic host rows](../../spec.md#row-polymorphic-host-effects).
The [helperChoices model](../../verify/callback-inputs.md#direct-calls-and-helper-choices) checks both inputs of 72 programs against actual host calls.

## Optional helpers

A [callback row](../../.claude/skills/dx/references/language/forwarding.md#passing-a-nullable-callback) can depend on a nullable closure or native function reference.
[Type queries](../../compiler/position.test.dx) keep the wrapper around the callback.
The [checker](../../compiler/program.test.dx) distinguishes an absent option from a present null callback when a helper chooses a fallback.

A [fixed callback contract](../../.claude/skills/dx/references/language/forwarding.md#passing-a-nullable-callback) can constrain a nullable closure or native function reference.
The [checker tests](../../compiler/program.test.dx) cover ignored arguments, early returns, writes and inherited fields.
The [execution comparison](../../verify/optional-callbacks.md#nullable-and-optional-bounds) checks inline annotations and aliases against actual host calls.

A [helper contract](../../spec.md#row-polymorphic-host-effects) can give a closure or native reference a fixed host bound while delegating another input’s effects.
The [effect model](../../verify/helper-rows.md#fixed-bounds-and-case-dependencies) checks both input orders and compares named rows with positional permissions.
[Revision tests](../../compiler/revision.test.dx) check edits to an imported callback bound.

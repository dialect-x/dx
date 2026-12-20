# Matching known and captured constructors

[Specification](../../spec.md) · [Typed effects](index.md#typed-effects) · [Glossary](../glossary.md)

An irrefutable arm with a literal `:when true` ends the reachable part of a match for host effects.
Earlier branches and subject evaluation still count, even when the guarded arm returns a callback and an earlier arm continues.
The [catchAllGuards model](../../verify/control-flow.md#guard-setup-rejection-and-fallback) checks both boolean inputs across 256 programs with early returns, discarded closures and setup calls.

When a helper matches a known constructor before returning a result, the checker can use a boolean argument to select the error callback.
The [guarded error checks](../../verify/error-handling.md#raised-and-forwarded-errors) cover immutable aliases, shadowing, negation and short-circuit operators.
A computed guard still contributes the calls and early exits that run before it produces the boolean.

If a call passes both `(if flag (variant _ Some 1) (variant _ None))` and `flag`, only a true guard argument accompanies `Some`.
The checker can follow [both possible calls](../../verify/error-handling.md#raised-and-forwarded-errors) when a second argument reads the same immutable local directly or under negation.
It follows at most one shared condition per call and keeps different bindings independent even when their names match.

The host effect checker ignores bodies guarded by a known `false` even when the subject is unknown.
It still checks the subject and computed guards for calls, including expressions that end in `false`.
The ordinary type checker still checks unreachable bodies.
The [unknownGuards model](../../verify/control-flow.md#literal-and-unknown-guards) compares both input values across 96 programs, including early returns and discarded callbacks.

When selecting nested arms for a known input, the host effect checker skips literal `false` guards and accepts literal `true` after the pattern matches.
It also handles those guards on captured values and invocation arguments in returned closures.
A computed guard such as `(do (ask) true)` can call the host and stays in the ordinary effect walk unless its pattern is proven to fail.
The [literalGuards model](../../verify/control-flow.md#literal-and-unknown-guards) compares 326 programs with emitted Wasm.

The host effect checker follows nested constructor patterns through immutable record fields by declaration identity.
Reordered fields and overlapping alternatives select the first proven callback even when a returned closure performs the match.
Unknown or mutable fields cannot establish a constructor from its initializer.
Continue checking later fields for a definite mismatch even after an earlier field is unknown.
A later successful test still leaves the earlier field undecided.
The [recordArms model](../../verify/patterns.md#record-arms-and-partial-patterns) checks 320 programs against emitted Wasm.

Nested enum matches keep their inferred host effects through `:as` aliases.
For overlapping `:or` alternatives the checker retains the original binding tokens shared by the guard and body.
An unresolved alternative can still supply a callback, while a definite match rules out every later alternative.
If a guard rejects those bindings the next arm runs without retrying the alternatives.
The [aliasedEnumArms and alternativeEnumArms models](../../verify/patterns.md#nested-enum-arms-and-dispatch) exercise 640 programs across direct calls, captured messages and repeated invocations.

Returned closures can defer unguarded nested enum matches on immutable captures or their own inputs.
The checker keeps argument setup immediate and checks each invocation against its own message.
The [delayedEnumArms and dispatchedEnumArms models](../../verify/patterns.md#nested-enum-arms-and-dispatch) compare 240 programs with host calls at runtime.

The host effect checker selects the first proven arm of a nested enum match using constructor identity and declared payload positions.
A missing child summary or a guard with an unresolved result prevents it from assuming that an arm matches.
The [nestedEnumArms model](../../verify/patterns.md#nested-enum-arms-and-dispatch) checks 80 programs with two callback positions separated by a scalar.

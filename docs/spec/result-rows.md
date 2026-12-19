# Independent result rows and nested options

[Specification](../../spec.md) · [Higher-order effects](index.md#higher-order-effects) · [Glossary](../glossary.md)

Direct functions can grant either callback case of a standard result beneath consecutive standard options.
The [effect checker](../../compiler/effect.dx) keeps `Ok` and `Err` separate through each `Some`, including the layer supplied by an optional argument.
A returned closure can name the same cases independently of its construction.

[Higher-order helpers](../../.claude/skills/dx/references/language/result-cases.md#checking-a-helper-against-one-result-case) can name the callback cases of a standard result beneath consecutive standard options.
Named and positional permissions select the same case, including through imported aliases.
The [resident checker tests](../../tests/check-session.mjs) change the selected case in a dependency without editing the caller.

[Mixed callback permissions](../../.claude/skills/dx/references/language/result-cases.md#checking-a-helper-against-one-result-case) survive consecutive standard options on direct and higher-order inputs.
The checker validates the fixed callback at the call site even if the receiver ignores it.
Only the other case can supply a row, including when the caller supplies the payload of an optional argument.

A grant on an immutable result field can select either callback through consecutive standard options.
The [effect checker](../../compiler/effect.dx) keeps both the field path and the case when the function passes that grant to a returned closure.
The [field tests](../../compiler/program.test.dx) distinguish absent options from unresolved callbacks and reject mutable paths.

Standard options can enclose a result with independent fixed callback permissions on either or both cases.
The [effect checker](../../compiler/effect.dx) verifies the present payloads at calls, returns and storage boundaries even when discarded.
The [snapshot tests](../../compiler/pipeline.test.dx) change a single case in an imported alias and recheck the same caller.

A function returning a standard result under consecutive standard options can delegate each callback’s permissions to its inputs.
The [checker](../../compiler/effect.dx) removes one option at each `try/option` while preserving the result cases through forwarding and explicit returns.
The [effect verifier](../../verify/result-rows.md#independent-and-delegated-results) compares the declared bounds and inferred types with execution for both cases and each absent option.

The [effect checker](../../compiler/effect.dx) infers independent invocation effects for unannotated callback pairs in standard results.
Either case can hold a closure or a native `FnRef`, including a reference returning multiple values.
It follows direct constructors, immutable local aliases and explicit returns through consecutive standard options when each reachable callback can be identified.
A call through a matched local before the return contributes to construction as well as any later invocation.
The [position tests](../../compiler/position.test.dx) compare inferred effects on declarations and calls.
The [program tests](../../compiler/program.test.dx) keep setup effects on absent paths and check incomplete branches conservatively.

[Forwarding a result](../../.claude/skills/dx/references/language/optional-results.md) with `try/option` removes one option layer and preserves the inferred invocation effects of both callbacks.
The [checker](../../compiler/effect.dx) includes an early `None` in the caller’s choices unless the operand is known to be present.
The [forwardedOptions model](../../verify/result-propagation.md#saved-forwarded-and-native-callbacks) counts setup before and after each unwrap and exercises host calls in the caller’s absent arm.

A declared callback row on a returned closure now follows nested options to the selected result case.
A known absent option or data case contributes no callback invocation and an incomplete summary stays unresolved.
For an unguarded nested constructor match on a captured optional result, the checker infers separate construction and invocation rows.
For optional results, the checker follows complete singleton cases through the pattern in source order.
It keeps the union of possible arms when a guard or incomplete evidence prevents a decision.
The [nestedFallbackRows model](../../verify/optional-callbacks.md#nested-fallback-rows) checks 160 programs with a host fallback and counts setup and invocation calls.
The [delayedResultRows model](../../verify/optional-callbacks.md#nested-options-and-delayed-results) compares invocation and discard across 320 programs and checks byte equality between inferred and declared variants.

A parameter can bind a [callback row](../../.claude/skills/dx/references/language/helper-bounds.md#named-rows) in one result case beneath consecutive standard options.
The opposite case must carry data.
Type queries retain both wrappers and mark the callback with the original parameter position.
Concrete calls keep the nested cases separate so the checker distinguishes argument evaluation from callback invocation.
For immediate calls, the [omittedResultRows model](../../verify/optional-callbacks.md#nested-options-and-delayed-results) checks implicit option construction and explicit defaults against 160 executable programs.

Checked storage separates setup effects from delayed lambda bodies through branch choices, consecutive standard options and standard results.
A guard or an earlier expression still needs permission at the write site even when the caller discards the stored value.

A returned standard result can delegate a callback’s host effects to enclosing parameters with `(call f)` or `(row E)`, including beneath consecutive standard options.
Each of `Ok` and `Err` can delegate independently, including when the other case has a fixed bound.
The checker verifies each returned callback in a separate scope and checks propagated errors with the error case’s grants.
Construction needs its own permissions and propagation preserves the callback’s dependency.

Each case of a standard result can carry its own fixed host bound on a closure or native reference.
Required parameters, return values, record fields and enum payloads enforce the bound.
The producer checks explicit returns, fallthrough and early errors even if the caller discards the result.
A result parameter beneath zero or more standard options can combine a fixed bound in one case with a named row in the other, including inside a higher-order helper signature.
The caller must satisfy the fixed bound even when the callee ignores that case.
Named [receiver and forwarding types](../../.claude/skills/dx/references/language/receivers.md) preserve nested callback contracts on parameters and local declaration aliases.

Fixed callback permissions survive consecutive standard options on parameters, results, record fields and enum payloads.
A supplied `:optional` argument adds exactly one outer `Some`.

Callback parameters can bind a host effect row beneath consecutive standard options.
Type queries preserve every wrapper and place the row on the innermost arrow or native reference.

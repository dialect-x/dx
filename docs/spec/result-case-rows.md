# Inference inside result cases

[Specification](../../spec.md) · [Higher-order effects](index.md#higher-order-effects) · [Glossary](../glossary.md)

For `result/T` the checker infers the invocation row of a callback inside `Ok` or `Err` when the opposite payload is a [supported built-in value](../../.claude/skills/dx/references/language/shared-rows.md#values-in-callback-rows) or a nested combination of immutable records, enums and typed arrays of these values.
Check every type argument, case payload and field in the factory’s namespace, including cases that the factory never constructs.
For a generic factory, apply the rule after substituting the call’s type arguments into the opposite payload.
Keep the declaration conservative when that payload is still unknown.

When a factory forwards an error unchanged with `try/result`, its caller can track callbacks in the propagated `Err` independently of success row inference.
Only the failure case flows to the caller through this early exit.
Even when only success carries a callback, a plain data failure can select an effectful arm of the caller.
Keep the failure possible if a reachable operand can fail.
For a final match on a local value, a known input can exclude early exits in unreachable arms.
[Different failing branches](../../verify/error-handling.md#raised-and-forwarded-errors) supply only their own callbacks, even after an earlier call to the same helper.
For example, [mapping a missing option](../../verify/error-handling.md#callbacks-mapped-by-case) cannot return a callback from a mapper error.
The mapper argument still runs before the call.
An immutable local copy of the input keeps the known cases through `let`, `let/*` and `do`.
[Earlier expressions](../../verify/error-handling.md#raised-and-forwarded-errors) can still call the host or propagate their own error callbacks before the match.
A guard can itself exit early and an unknown guard can leave several branches open.
Project one `Some` or `Ok` payload for each successful unwrap and preserve known nested cases when an error passes through unchanged.
If a condition is unknown, the checker can charge both outcomes to the caller.
For `try/option`, inspect the option operand and any setup in `:error` during construction.
When the factory can track the returned error callback, use the same forwarding targets for the fallback and the caller’s error case.
An immutable alias used as a fallback counts as a return even when the function discards the unwrapped value.
A separate call to the alias still contributes to the construction row.
For a named `:map-error` function or a direct mapper lambda, use the original error as its input and the mapper’s return value as the propagated payload.
Invoking the original callback in the mapper still contributes to construction even if the caller discards the result.

A named helper with a single analyzable exit can supply the actual callback to an inline unary mapper if it calls that mapper directly on every use.
The checker retains eager inspection for helpers containing nested lambdas, unused mappers and escaping uses.
A mapper returning its callback input preserves the supplied target without invoking it.
When all uses permit deferral, a locally bound mapper and its immutable aliases retain these properties.
The checker supplies each invocation with its own callback argument and keeps setup effects at the binding site.
A lambda with a single analyzable exit can return callbacks nested in immutable record fields and enum payload slots.
Keep the original field identity even when named initializers appear in reverse order.
Do not infer a mutable field’s current target from its initializer.

Substitute symbolic inputs separately at each call and retain the declaring case and slot index through a match.
A lambda can forward a whole record or enum argument and select an immutable record path before returning or wrapping the value.
Use the parameter binding, slot and field identities to resolve each path at the call site.
For a final unguarded match on an enum argument, specialize the returned value by the possible cases when payload patterns always match.
Keep payload slots separate from the original arguments and merge results across every possible case.
The ordinary effect walk still checks setup expressions and the match bodies.
Fallbacks remain conservative when a nested summary would depend on another lambda’s symbolic inputs.
The error expression still contributes its own effects during construction.
Explicit callback bounds still determine the obligations for both present and absent paths.

A returned lambda over [supported built-in values](../../.claude/skills/dx/references/language/shared-rows.md#values-in-callback-rows) can combine calls to named functions and captured callbacks using `do`, `if`, `let`, `let/*`, matches on those values and primitive operations.
Calls in initializers, match subjects and guards contribute to invocation.
A match on a captured enum can defer each arm’s calls when the subject is a local outside the lambda parameters and the arms select by tag alone.
The effect pass preserves pattern binding identities and leaves setup outside the lambda in the construction row.
A directly returned lambda matching its own enum parameter by tag can use each invocation’s arguments when it reads no factory parameters and produces a supported built-in value.
The factory argument expressions still run during construction.
A previous invocation on a different task cannot discharge a callback obligation.
Only invoked aliases contribute their targets, including every alternative in an `if`, `select` or scalar `match`.
Calls that take higher-order arguments can also form a sequence when every step returns a scalar and forwards every parameter unchanged in order.
The checker combines the targets for host access only.
The emitted closure preserves call order, multiplicity and the actual result of each expression.
Other captured bodies can still contribute effects during construction.
For callback results, the checker follows explicit returns in result positions and returns from `if` or `match` arms in a `do` sequence or binding initializer.
When some arms return and others continue, only continuing arms supply a value to the binding.
A callback can pass through `try/result` or `try/option` and return inside a standard result with an eligible error or a standard option.

Propagation evaluates the operand and any applicable error mapper or fallback before the caller can invoke the returned callback.
The checker conservatively skips target recovery for remaining early exits such as returns inside call arguments or an unsupported final expression.
When a known boolean selects an `if` arm, only that arm contributes its direct calls to the effect bound.
Calls in the condition still count, including setup before a known final value.
A known final boolean also selects the callback value delivered by `if` or `select`, including callbacks carried in records and enum payloads.
The checker still verifies the types and callback contracts inside both arms.
For example, `(use (if true local read))` can supply `local` to a host-independent parameter, but `(if true 0 (use read))` still violates the parameter contract.
Calling an unresolved callback remains an error.

For concrete receivers the checker follows directly resolved trait methods, including overrides and defaults.
It carries concrete type arguments through recursive calls and named callbacks, so a bounded caller can use integer comparisons in `array/upper-bound`.
For derived equality, hashing and ordering it visits every specialized record field and enum payload.
The checker distinguishes the three methods even when they share a receiver.
For record defaults, display and JSON codecs the checker follows the generated body, including calls to user implementations.
Written defaults and optional fields bypass the field type’s default method.
Generated enum value lists construct cases without calling user code.
Unresolved calls remain unsupported.
The bound does not change the Wasm signature, enforce termination or restrict local mutation.

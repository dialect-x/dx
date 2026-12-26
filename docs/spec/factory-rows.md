# Summaries for closure factories

[Specification](../../spec.md) · [Higher-order effects](index.md#higher-order-effects) · [Glossary](../glossary.md)

The checker follows locally saved choices of forwarding closures through aliases.
It keeps setup in the factory and combines invocation rows across branches, including choices between previously saved closures.
An unused alias no longer counts as an escape.
The same separation applies when a factory saves the whole option or nullable reference containing the callback.
A returned `(ref/nullable (lambda [] (f)))` inherits the invocation row of `f` and keeps any setup inside `ref/nullable` in the factory.
An explicit result contract still applies when the caller discards the value.

A factory can combine callbacks by returning a single lambda that calls them directly and returns data.
The checker keeps their captured values until invocation.
For example, [`order/by-with`](../../std/order.dx) passes each projected key to the comparison function.
If the key contains a callback, the checker follows a call through an immutable field and reports an unresolved call through a mutable field.
Evaluating the arguments to the factory still contributes to construction.

For a generic factory that passes the steps to a [composition helper](row-polymorphism.md), cache the proof under the ordered type arguments of that factory call.
Include the intermediate type even if it occurs only in the inputs of the factory.
Keep the actual captured targets on each returned function.
Check every branch after substitution and visit the original setup expressions even when the caller discards the result.
An unresolved intermediate type or one containing another function requires conservative traversal.
The [independent model](../../verify/helper-rows.md#independent-calls-across-a-library-boundary) queries the same declaration with integer and Boolean intermediate types in both orders.

A wrapper such as `order/reverse` passes the original operands to the captured comparison.
Repeated wrappers can share a set of calls, including the possible tie breaker in `order/then`.
This sharing preserves argument positions and literal indices when each call passes the same operands in the same slots.
A projection that changes the operands must account for the new arguments.
For example, `order/by` can read two entries from a captured immutable array using the two supplied indices.
A helper reached for the first time during recursion can still return a deferred comparison.
The checker can close a recursive cycle through choices and wrappers that preserve operands when the type arguments, callbacks and known indices repeat.
When each recursive call can extend the captured environment, the checker may inspect a lambda eagerly or leave a call unresolved.

For a single returned lambda with a written effect row, a dependency such as `(call project)` can also carry an inline argument’s captures.
A dependency on a projected field or a selected result case alone leaves the whole argument subject to eager checking.

A factory can match a saved nullable closure or a closure inside one or more standard options and return the matched value.
For example, `(match saved ((non-null task) task) (null local))` can return a forwarding closure or a local fallback without calling either one.
A call in the initializer, guard or selected arm still runs during construction.

A factory can also return a forwarding closure through `ref/require-non-null`.
The assertion runs during construction and can trap on null even when the caller discards the result.
A successful assertion leaves the callback dependency on the returned function.
The checker still charges the factory for setup calls and for invoking a saved alias before returning it.

A returned closure can [capture a nullable callback](../../.claude/skills/dx/references/language/forwarding.md#passing-a-nullable-callback) through a local or an immutable field.
A match on the captured value and a direct call through `ref/require-non-null` keep the callback dependency on invocation.
A closed dispatcher that matches its own nullable argument uses the value supplied to each call.
The [nullable capture checks](../../verify/optional-callbacks.md#nullable-and-optional-rows) compare inferred rows with written contracts.

The checker can also follow a match or field read through an immutable record constructed inside the returned lambda.
Every initializer must be a captured local, an immutable field read from such a value or another record satisfying the same rule.
A call in an unselected field still needs permission.
An invocation parameter can differ on every call, even if its name shadows a capture.

A returned closure can choose between nullable callbacks with an `if` whose condition is a captured Boolean or an immutable field.
The checker combines the invocation effects of both branches, even when each branch binds a different callback with the same local name.
A condition that performs a call or depends on an invocation argument must stay inside the lambda.

A saved closure can follow setup in a `do` or a nested binding initializer.
The checker charges setup to construction and keeps the forwarding closure’s calls on the result.
An early return in setup can bypass the binding and the remaining steps.

The checker follows a locally saved forwarding closure through immutable aliases into a direct, optional or nullable result.
Calling an alias before returning the closure charges construction as well.
Passing an alias or matched payload to another consumer or storing it in a mutable field keeps the conservative construction check.

The checker infers invocation rows for a closure or native reference returned inside consecutive standard options.
The type query puts the row on the payload and preserves the option around it.
The same callback slot can pass through an optional parameter and an optional result.

Returned scalar closures now follow local bindings and aliases through shadowing and choices.
An unused callback alias adds no call, while an initializer such as `(read)` contributes its effect even when its result is unused.
A dynamically selected array element stays unresolved at invocation.

A returned closure can invoke several captured callbacks in a sequence, a scalar expression or the branches of an `if`.
The invocation row includes every possible call while the construction row retains setup outside the lambda.
The checker also follows sequences of scalar-returning calls forwarding the same higher-order parameters in order.

A returned closure can pass its captured callbacks to a [generic helper](row-polymorphism.md) that feeds the result of one into another.
For example, `(lambda [x] (chain x first second))` can have the invocation row `[(row 0) (row 1)]` when `first` and `second` are the factory’s two parameters.
The [delay example](../../releases/v0.8.0.md) constructs a pure conversion and a deadline calculation with the same factory.
Only invoking the second closure requires access to the clock.

A `match` in a binding initializer or an intermediate `do` step can return a callback from one arm and continue from several others.
The effect checker joins the continuing values before inspecting the suffix once.
Subject and guard calls contribute to construction and each arm retains its own payload bindings.

An `if` in a `let` or `let/*` initializer can return a callback from either branch.
Only the continuing arm supplies the binding and executes subsequent setup.
A return inside a nested lambda belongs to that lambda and does not interrupt the enclosing factory.

The effect checker follows a conditional return in a `do` sequence through the remaining steps of its continuing arm.
It combines the possible callback targets even when both final arms return explicitly.
An unknown exit prevents inference of a complete result row.

A factory can return a choice in a record, option or result.
Two parameters may receive the same callback at one call site and different callbacks at another.
The checker retains every reachable target across those calls, regardless of their order.

A factory can choose between forwarding lambdas with `if`, `match` or `select`.
Its result row combines the possible invocation effects.
The checker retains effects of conditions, guards and setup even when the result is discarded.

The self-hosted checker infers an empty construction row for `(fn defer [(f (-> i32/T))] (-> i32/T) (lambda [] (f)))`.
It places the callback row on the result and checks invocation at the use site.
A final forwarding lambda can follow bindings and eager setup without losing their effects.
The [resultRows model](../../verify/returned-callbacks.md#result-rows-and-identity-functions) compares inferred and declared bounds with executed host calls.

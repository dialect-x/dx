# Reachable arms and guards

[Specification](../../spec.md) · [Typed effects](index.md#typed-effects) · [Glossary](../glossary.md)

The [effect checker](../../compiler/demand.dx) and [command optimizer](../../compiler/fold.dx) share the reachable operands of `and` and `or`.
The [operand model](../../verify/pattern.dx) compares effect reports and host calls in 320 guarded programs on both inputs.

The [effect checker](../../compiler/effect.dx) recognizes match guards forced by a later `false` in `and` or `true` in `or`.
The [model](../../verify/pattern.dx) checks both inputs and the [command tests](../../tests/wasm/known-branches/run.sh) verify traps and calls in the evaluated prefix.

The [effect checker](../../compiler/effect.dx) follows negated constants in guards and callback predicates.
The [command optimizer](../../compiler/fold.dx) keeps setup and earlier exits when it removes an unreachable arm.
A [guard model](../../verify/pattern.dx) compares 256 programs with their execution on both inputs.

When a function chooses which callback to return, the checker can use a known Boolean argument to follow the selected branch.
The same rule applies when a returned lambda branches on a captured flag.
A producer may instead choose between plain lambdas with `if` or `select` on a direct Boolean parameter, including nested choices and explicit returns.
Both operands of `select` run before the condition.
An early return in either operand can bypass the choice, so a known flag alone cannot rule out that return.
When the lambdas return data and every capture is safe to defer, constructing the helper incurs no calls from their bodies.
A producer can compute data before the choice, in a condition or in an operand.
Check these expressions in the original producer even when the caller discards its result.
The capture proof requires this setup to contain no early return, propagation, nested lambda or read of a callable local.
A captured input is unused only if every possible lambda leaves it unread.
At invocation check the selected lambda with the arguments supplied at that call.
A match on a captured enum can similarly narrow the calls to those in reachable cases.
The call still accounts for the effects of computing that flag.
If its value is unknown, join both alternatives and retain unresolved calls alongside known imports.
The [returned helper models](../../verify/returned-callbacks.md#rows-on-returned-helpers) compare opposite flags in one caller and count setup separately from invocation.

The [effect checker](../../compiler/effect.dx) excludes impossible nested cases even when an earlier pattern or guard is undecided.
For example, a factory returning `None` or `Some (Some x)` never enters a `Some None` arm.
The [nestedCases model](../../verify/patterns.md#record-arms-and-partial-patterns) compares guard calls, setup, early returns and callback invocations against emitted Wasm.

An unknown field or payload cannot prevent a later immutable mismatch from ruling out a pattern.
The [partialPatterns model](../../verify/patterns.md#record-arms-and-partial-patterns) exercises both field orders, writes through mutable fields and callbacks returned from the match.

For an ordered `:or` pattern, the effect checker keeps every possible binding up to the first alternative that must match.
That alternative guarantees coverage even when an earlier alternative might supply the callback.
The [orderedAlternatives model](../../verify/patterns.md#case-coverage-and-ordered-alternatives) checks unknown guards, shadowed callbacks and aliases of match results against emitted Wasm.

The [effect checker](../../compiler/effect.dx) retains possible arms in order through the first arm that must run if reached.
An unknown pattern or guard leaves the following arms eligible and a known mismatch excludes the guard as well as the body.
The [armPrefixes model](../../verify/patterns.md#shared-prefixes-and-split-arms) counts setup and guard effects and checks the selected callback after a match.
A sequence of callback invocations retains every call.

When a match can return early, [both groups of arms](../../compiler/effect.dx) use the original order to decide which patterns and guards are reachable.
The continuing arms share one copy of the suffix and only their values flow into its local binding.
The [splitArms model](../../verify/patterns.md#shared-prefixes-and-split-arms) counts guard and continuation calls before invoking or discarding the chosen callback.

When the subject can have several known constructors, [effect analysis](../../compiler/effect.dx) checks each one against the arms in order.
Separate arms can cover every possible case and exclude the fallback.
The [coveredCases model](../../verify/patterns.md#case-coverage-and-ordered-alternatives) checks that an unknown nested pattern, a guard that can fail or an additional constructor can still reach the fallback.

An overlapping `:or` pattern or an alias of the subject sees just the constructors that can reach that arm.
The [remainingCases model](../../verify/patterns.md#case-coverage-and-ordered-alternatives) checks that a guard which can fail leaves its constructor available to later bindings.
The [checker](../../compiler/effect.dx) shares identical lists of cases across arms and retains each arm’s source position across early returns.

A matching guard that ends in `true` after setup can rule out later arms.
The [setupGuards model](../../verify/control-flow.md#guard-setup-rejection-and-fallback) checks that the setup still runs when the selected callback is discarded.
An unresolved result or a possible early exit keeps the fallback eligible.

A guard that ends in `false` can still call the host before rejecting its arm.
The checker retains that setup when the pattern can match and excludes the arm’s body from both the result and any continuation.
The [rejectedGuards model](../../verify/control-flow.md#guard-setup-rejection-and-fallback) compares bounds, results and host calls for both invoked and discarded callbacks.

Command builds [discard impossible match arms](../../compiler/fold.dx) after checking every arm.
A literal false guard excludes its arm and a literal true guard on a catch-all excludes the following arms.
[Emission checks](../../tests/wasm/known-branches/guarded.dx) verify that the subject runs once and the command omits unused imports.

A guard ending in a boolean literal after `do` or `let` keeps its setup within the pattern that matched.
Command builds exclude a rejected body or omit the fallback after an unconditional success.
[Demand tests](../../compiler/body.test.dx) check that setup still reads its locals while dead paths supply no captures.

# Matches and pattern bindings

[Verification](README.md) · [Effect models](models.md) · [Running the verifier](effects.md)

## Nested enum arms and dispatch

Run `node verify/effect.mjs --model nestedEnumArms --mutate` for 80 programs with two tasks separated by a scalar payload.
Swap the two matching arms and check which callback runs when both tasks are available.
Compare setup calls, fallback calls and the selected callback with the emitted Wasm.
The mutation assumes that every known payload matches and must expose a forbidden host call.

Run `node verify/effect.mjs --model delayedEnumArms --model dispatchedEnumArms --mutate` to reuse those messages in returned closures.
The first model compares invocation and discard across 160 programs that capture the message at construction.
The second passes each message at invocation in 80 programs and surrounds the tested call with harmless calls to the same closure.
Losing a deferred target or reusing an earlier invocation’s argument must expose a forbidden host call.

Run `node verify/effect.mjs --model aliasedEnumArms --model alternativeEnumArms --mutate` to check the same 320 programs per model with `:as` bindings and overlapping `:or` patterns.
Match the enclosing message, a nested task and a callback under aliases.
Reverse the alternatives when both tasks can run and check the first matching callback against the emitted Wasm.
The mutations accept an alias without checking its child or project bindings from the wrong alternative.

## Shared prefixes and split arms

Run `node verify/effect.mjs --model armPrefixes --mutate` for 240 programs and 1,920 executions.
An uncertain pattern, guard or both can precede a guaranteed match.
Compare setup and guard calls, early returns and immediate, saved or discarded callbacks.
Stopping at the uncertain arm must expose a forbidden call in a later arm.

Run `node verify/effect.mjs --model splitArms --mutate` for 144 programs and 1,152 executions.
Let the middle arm return a callback while an earlier arm can bind the same local as the fallback.
Count calls during construction, guards and the shared continuation separately from the selected callback.
Check direct aliases, forwarding closures and discarded results.
Compare the same inputs with `armPrefixes` to check that only a returning arm skips the continuation tick.
Dropping the early return must expose a forbidden call.

## Case coverage and ordered alternatives

Run `node verify/effect.mjs --model coveredCases --mutate` for 384 programs and 3,840 executions.
Reverse the arms covering two possible constructors and vary payloads, guards and a third constructor.
Compare setup, guard and fallback calls when a callback runs immediately, returns early or gets discarded.
Omitting one constructor must expose a forbidden call.

Run `node verify/effect.mjs --model remainingCases --mutate` for 320 programs and 1,600 executions.
Handle one of three constructors first and vary the guard that can remove a second constructor.
Exercise both orders of overlapping alternatives, aliases of the remaining subject and early returns.
Retaining only the first remaining constructor must expose a forbidden call through the second.

Run `node verify/effect.mjs --model orderedAlternatives --mutate` for 270 programs and 720 executions.
An unknown constructor can precede a guaranteed match, a mismatch or both.
Count setup and guard calls and compare the first selected callback with a direct call or a call through an alias.
A failed guard and an unmatched pattern can both select the fallback, but only the failed guard adds a tick.
Prematurely treating the unknown alternative as certain must expose a forbidden call.

## Record arms and partial patterns

Run `node verify/effect.mjs --model recordArms --mutate` for 320 programs matching two immutable task fields.
Compare positional and reordered named construction, reversing the alternatives while keeping the declaration order fixed.
The mutation assumes a field always matches and must expose a forbidden fallback call when both tasks stop.

Run `node verify/effect.mjs --model partialPatterns --mutate` for 144 programs and 288 executions.
A dynamic value or a mutable field can precede a known mismatch.
Count host calls in the selected branch and check both invoking and discarding its callback.
Forgetting an earlier unknown field must admit a forbidden call through the fallback.

Run `node verify/effect.mjs --model nestedCases --mutate` for 256 factories and 576 executions.
Each factory returns two or three possible message shapes.
When no message contains a callback, vary the factory order of `Cold` and `Empty` independently of the match arm order.
Check both arm orders, a guard with a host call, early returns and the effects of calling or discarding a saved callback.
Treating a possible tag as certain must expose a forbidden call in another case.

## Callbacks in enum payloads

Run `node verify/effect.mjs --model payloads --mutate` for 130 programs that select callbacks from an enum.
The [dX generators](record-call.dx) add an empty effect bound to the single root in each fixture for `payloads`, `alternatives` and `partial`.
The [case collision example](../tests/fixtures/case-collision.dx) uses case index pairs 0 and 3 versus 1 and 2.
The verifier reruns the checks with constant shape keys before it disables case comparison.
The verifier exercises both invocation orders and both branches so that a broken case comparison can suppress the call to the host.
The remaining 128 programs give each case the same two callbacks separated by an integer.
One case invokes the first callback and the other invokes the last one.
The callback can be an ordinary function or a native reference and the call can occur in the guard or body.
The model varies the case on two visits and passes the enum directly or in an immutable record.
Check the exact reported path, bound diagnostic, return value and number of host calls.

## Record patterns and alternatives

Run `node verify/effect.mjs --model patterns --mutate` for 128 programs that bind a callback inside a record pattern in an enum payload.
Both cases carry the same record after an integer payload.
The first case calls the left field and the second calls the right field.
Both patterns list the right field first and bind the selected callback as `f`.
The generator varies initializer order, function representation, invocation in a guard or body and the case on each of two visits.
The model selects by case and field name, then weights the first result twice and counts both visits to the host.
A callback bound only in the other case must contribute no host access.

Run `node verify/effect.mjs --model alternatives --mutate` for those 128 programs with the two arms combined into one `:or` pattern and one [runtime choice](../tests/fixtures/alternative-target.dx).
The 128 fixed choices retain their expected result and call count even though the guard and body share one binder.
The runtime choice requires both projections to reach that binder.
Only the second branch calls the host, so dropping it must produce an executable counterexample.

## Branches and guarded arms

Run `node verify/effect.mjs --model branches --mutate` for 256 programs that choose a record with `if`.
The branches initialize the fields in opposite orders and independently choose a local function or a host import for each field.
The helper reads one field directly or binds it through a record pattern inside the same enum case on both branches.
The [dX models](callback-result.dx) vary the selected field, function representation and which branch reverses the initializers.
The bound permits 64 programs where both branches select a local function, regardless of the unused field.
The verifier runs each unbounded module with both flag values and compares the return value and host call count for each execution.

Run `node verify/effect.mjs --model arms --mutate` for the same 256 choices with a guarded `match`.
Each module runs once with the guard satisfied and once with the fallback selected.
The [tests](callback-result.test.dx) compare the first input that reads the host against the corresponding `if` program.

## Case tags and partial arguments

Run `node verify/effect.mjs --model tags --mutate` for 192 programs that choose between distinct enum cases.
The first two branches cover every ordered pair of `First`, `Second` and `Skip` with different tags.
`First` invokes the first callback and `Second` invokes the second, while `Skip` returns zero.
The unused slot always contains the opposite callback.
The helper uses separate patterns or a shared `:or` pattern with ordinary functions or native references.
The 64 conditionals run with both inputs and the 128 guarded matches add a third input that repeats a payload case with an independently chosen callback.
Only 48 programs avoid the host on every input.
The third input can be the first host call even when its tag already appeared in a local branch.

Run `node verify/effect.mjs --model whole --mutate` for 64 pairs of programs that differ only in how the `:or` pattern obtains a callback.
One binds the callback directly and the other binds a whole record and reads the same field in a guard or body.
`First` and `Second` carry the record in different payload slots and initialize its fields in opposite orders.
Each pair chooses between these two cases or between one of them and `Skip`.
The unused field contains the opposite callback so a wrong projection changes the observed host calls.
The verifier runs both inputs of every module and checks all 256 results and host call counts.

Run `node verify/effect.mjs --model partial --mutate` for 17 programs that first call a helper with a known record or enum.
The second call can use either the same value or a value read through a mutable field.
The [nested task](../tests/fixtures/partial-collision.dx) places the distinguishing completeness flag inside a field.
The verifier checks all 17 programs with constant shape keys and exact comparisons intact.
It then removes the comparison too and must expose a reachable host call.
All 17 must report the second call as unresolved and reject an empty host bound.
On the false input nine unbounded modules read from the host and the other eight call only local functions.
The true input never reads from the host.

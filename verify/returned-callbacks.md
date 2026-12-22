# Captures and returned functions

[Verification](README.md) · [Effect models](models.md) · [Running the verifier](effects.md)

## Deferred helpers

Run `node verify/effect.mjs --model deferredHelpers --mutate` for 768 pairs of programs and 3,072 executions.
Compare unannotated callback payloads with independently named rows at the declaration and call site.
Require identical emitted bytes for each pair.
Check both result cases with a closure or a native callback forwarded through one or two helpers.
The second helper uses labeled arguments in a different source order for the two-input cases.
In 192 pairs a runtime flag chooses the case and local copies carry the callback through the closure and both helpers.
Half of these pairs also copy the captured result before matching it and must emit the same bytes as their direct counterparts.
Compare setup calls with zero, one and two invocations and use subtraction to expose swapped arguments.
In 96 pairs input zero selects the active host callback and input one selects the fallback.
The 64 pairs that invoke this closure use input zero as the witness.
Replay removes the root’s tick bound and preserves the helper’s declaration.
The mutation hides the forwarded target so a pure caller can reach the host.

Run `node verify/effect.mjs --model forwardingSlots --mutate` for 384 programs and 768 executions.
Move the callback from the middle to the last parameter of two generic helpers and back in the other half of the programs.
Use labels in a different order and copy the callback in the closure and both helpers.
Require identical Wasm for inferred and named rows with or without a copy of the captured result.
The mutation drops a callback supplied after the first parameter and must expose a forbidden host call.

Run `node verify/effect.mjs --model permutedHelpers --mutate` for 128 programs with a captured callback that indexes an immutable table.
A generic helper swaps its data arguments, a second helper swaps them or both helpers swap them in succession.
The [generator](callback-combination.dx) predicts which entry the callback reads through either argument.
Discard, call in either order or call twice and check the setup tick, invocation ticks, results and rejected paths.
The mutation exchanges the outer argument slots on a three-argument call.
The callback then appears to select the local entry while execution reaches the forbidden import.

## Captured results and enum parameters

Run `node verify/effect.mjs --model capturedResults --mutate` for 288 programs and 576 executions.
Compare closures that match a captured result or option containing a closure or native function reference.
Check direct and saved closures with an alias shadowing the subject in the successful arm.
Vary the selected case and invoke the returned closure zero, one or two times.
Of the 48 programs with a host callback on the false branch alone, 32 invoke it at least once.
Setup must run once when present and the mutation must expose a forbidden call through the selected payload.

Run `node verify/effect.mjs --model capturedEnums --mutate` for 512 programs and 1,024 executions.
Compare concrete and generic enums carrying closures or native function references.
Select different slots of the same type in each arm and check that setup runs even when the closure is discarded.
The mutation must expose a forbidden call through the selected slot.

Run `node verify/effect.mjs --model enumParameters --mutate` for 512 programs and 1,024 executions.
The lambda parameter shadows a factory parameter of the same enum type.
Both enum models require identical Wasm for matching the original input and matching a chain of copies.
Pass a stopped task before and after the selected task when keeping the result.
Compare an unused dispatcher with a stopped call that returns 5.
The 128 programs that discard a dynamic call’s result still execute that call, reaching a denied read in 80 programs.
The mutation ignores invocation arguments when reusing a previous visit and must miss a reachable host call.

## Sequences, composition and choices

Run `node verify/effect.mjs --model returningComparators --mutate` to check a function that wraps a comparator before recursion and while returning from it.
All 96 programs use comparisons that always tie.
The [generator](index.dx) predicts the number of host calls at two depths by counting visits to each comparison.
An unused result must contribute no invocation effects.
The mutation discards the inner calls of a wrapper and must hide a reachable import.

Run `node verify/effect.mjs --model recursiveComparators --mutate` to check a factory first reached on the second recursive call.
The [model](index.dx) installs a comparator through a direct call, a forwarding call, a returned closure or a helper taking the projection as an argument.
Three visits to the same function separate setup from use.
Only 32 of the 128 programs invoke a host projection and the other 96 must remain pure.
The mutation drops a stored argument so a later comparison can read the host without being charged.

Run `node verify/effect.mjs --model comparatorRows --mutate` for 128 programs using `std/order`.
Compare an inline key projection and custom comparator with a pair of chained projections.
Invoke the chain once with distinct primary keys and once with a tie, then check both results and the number of host calls.
Store the comparator in a local or an immutable field and check both directions, discarded results and actual host calls.
Forgetting an inline callback’s capture must allow a forbidden read during comparison.

The [dX callback models](callback-combination.dx) predict which arguments contribute to a returned function’s type and which host calls each input reaches.
Their [tests](callback-combination.test.dx) check table indices, guarded calls, repeated invocations, strict selection and changes to a callback’s argument or result.

Run `node verify/effect.mjs --model closedFactories --mutate` for 64 programs with a factory that takes no arguments.
The returned lambda passes two ordinary closures or native function references to a helper.
Check the inferred type, setup tick and host reads when the caller discards, saves, repeats or forwards the result.
Disabling capture at the factory must let the checker miss a read that execution reaches.

Run `node verify/effect.mjs --model capturedData --mutate` for 384 programs that capture a scalar, a record or an immutable array alongside a callback.
An argument calls `tick` before the factory runs, including when the result is discarded.
The lambda calls its captured callback directly or through a helper that invokes it.
A second call can independently target a local function or a host import.
Half of the programs invoke a local copy after shadowing the original name.
Check the inferred row, the rejection path, each result and the number of calls across direct, repeated and forwarded uses.
Removing capture for factories with parameters must expose a forbidden read.

Run `node verify/effect.mjs --model resultSequences --mutate` for 128 programs returning a closure that calls two callbacks.
Compare a directly returned sequence with a closure saved and returned through an alias.
Check discarded results, repeated invocation, independent environments, setup and delegation to a consumer.
The mutation treats the first call as an exclusive match, dropping later targets and exposing a reachable host call.

Run `node verify/effect.mjs --model arrayClosures --mutate` for 180 programs that return a closure selecting an immutable array element.
The cases include local index copies, shadowing and calls in computed initializers.
Compare the factory's inferred type and empty construction report with the caller's host path.
Each program runs with two inputs to exercise direct invocation, delegation or discarding the closure.
The mutation considers only the first element at a computed index and must admit a reachable host call.

Run `node verify/effect.mjs --model resultComposition --mutate` for 120 programs that compose scalar calls, add their results or branch on a scalar input or callback result.
Exercise aliases, shadowing, nested bindings, unread call results and calls in match subjects and guards.
Execute each with three inputs to compare actual calls with the inferred union.
The mutation ignores the second alias alternative and must allow an otherwise rejected host call to execute.

Run `node verify/effect.mjs --model resultChoices --mutate` for 336 programs choosing between forwarding lambdas.
Check guarded returns in matches, multiple continuing arms and a match before the final sequence step.
Include a return from either branch of a binding initializer and a later binding that shadows a captured callback.
Compare saving the whole choice with saving each callback before choosing between aliases.
Check early exits in both a sequence and a nested binding that initialize a saved closure.
Exercise guards that return from either arm, two explicit returns and a return inside a match arm.
Compare inferred construction and invocation rows with host calls for both values of the condition.
Discarding the callback preserves setup, including both operands of a strict `select`.
The mutation keeps only the first continuing match arm and misses a possible host call.

## Rows on returned helpers

Run `node verify/effect.mjs --model returnedHelpers --mutate` for 384 programs.
The [model](receiver.dx) varies the callback position, the location of the host function, a captured repetition flag and the caller’s permissions.
Compare an inline position, a named binder and a generic alias for each of 128 cases.
All three must emit identical Wasm and show the binder inside the returned arrow.
Constructing the helper has an empty host row.

Pass the host function by name and as a lambda containing the same call.
Invoke the result directly, through a checked parameter, through a plain arrow that omits the bound or twice through local aliases with swapped callbacks.
The last route reaches the host exactly once for a single measurement and twice when the helper repeats it.
The mutation skips the call through a row position.
Its first witness reaches a forbidden read only on the second invocation.

Run `node verify/effect.mjs --model nullableHelpers --mutate` for 384 programs with a nullable helper result.
Use a position, a named row and an alias for the same contract.
The [model](receiver.dx) chooses between a nullable lambda and null in a tail expression or an early return.
Narrow the reference with a match or `ref/require-non-null`.
In 192 programs the caller invokes the same helper twice with swapped inputs.
In 96 others it evaluates only the null fallback.
The mutation misses a read from the second call.

Run `node verify/effect.mjs --model optionalHelpers --mutate` for 392 programs that return a helper beneath one or two standard options.
The [model](receiver.dx) compares a row position with a named binder and a generic alias.
In 224 programs the producer also captures a callback, so compare the two inline spellings.
Check a single invocation and two calls through aliases with swapped inputs.
The 168 fallback programs distinguish `None`, `Some None` and `Some null`.
A fallback can call the host without invoking the captured callback.
The mutation omits the second invocation’s host read from the checker’s prediction.

Run `node verify/effect.mjs --model optionBranches --mutate` for 192 programs that handle both `Some` and `None`.
Compare a direct match with one on a saved result.
Vary the flag, the callback row, the fallback and the arguments, including a captured callback passed by name.
The mutation follows the false branch for both flag values.
Its witness calls the second input of the present helper and reaches a host read.

Run `node verify/effect.mjs --model nestedBranches --mutate` for 128 programs that distinguish an absent outer option, an empty inner option and a helper.
The last 32 programs take an unknown outer flag and a known inner flag.
Only an absent outer option can call the host in these programs.
The mutation keeps the true branch alone and misses the outer fallback that executes on input zero.

Run `node verify/effect.mjs --model nullableBranches --mutate` for the same 128 paths with a nullable helper inside the option.
The two fallback patterns are `(Some null)` and `(None)`.
The mutation treats a known null as a present helper and misses the read in the null arm.

Run `node verify/effect.mjs --model earlyBranches --mutate` for 512 programs with a guard before the ordinary result.
Repeat both nested groups with an early `Some` and then with an early `None`.
The mutation lets an explicit return fall through to the following expression.
Its witness invokes the second argument of a helper returned before the final `None`.

Run `node verify/effect.mjs --model propagatedBranches --mutate` for 512 programs that propagate an option of an integer before constructing a helper.
Discard the successful value in a sequence or bind it to a local.
A propagated `None` selects the outer fallback, independently of a missing inner option or null reference.
The mutation treats an unknown operand as successful and misses a read in the outer fallback.

Run `node verify/effect.mjs --model resultBranches --mutate` for 256 programs that pass the same arguments to both helpers.
A known flag selects a guarded success return or the error after it.
The selected helper uses its own capture and one of the arguments.
Half the programs place an option around the result and an optional nullable helper in each case.
The mutation chooses the first case’s grant for either constructor and misses a read through the error helper’s second input.

Run `node verify/effect.mjs --model helperPropagation --mutate` for 384 programs with an early error path.
The three groups forward a helper with `try/result`, build one from an integer with `:map-error` or supply one with `try/option` and `:error`.
An independent count checks which capture and invocation input each path uses.
The mutation skips a known failure and chooses the success helper, missing a reachable read on the error path.

Run `node verify/effect.mjs --model resultHelpers --mutate` for 512 programs in which each result case captures a different callback.
The success and error helpers select opposite invocation arguments.
Compare numeric positions and local binders with the same name in both arrows.
Check direct matches, a relay through `try/result`, nested optional and nullable payloads and two invocations that swap the arguments.
The mutation uses the success contract for both cases.
Its first witness invokes a forbidden read through the second input of the error helper.

Run `node verify/effect.mjs --model wrappedAliases --mutate` for 64 groups of three programs.
Compare a written return type with a chain of closed aliases and an application of a generic alias.
The [generator](receiver.dx) wraps the helper in a nullable reference, an option, a result or an optional result with different payloads.
Check the expanded type, the effects of construction and the calls made by the selected helper or fallback.
Each group must produce identical Wasm.
The mutation drops an invocation and misses the read through the second input of a nullable helper.

Run `node verify/effect.mjs --model combinedHelpers --mutate` for 1,536 programs with a generic captured callback and a fresh local input.
Each call invokes the captured callback first and returns the selected input’s result.
Compare positional rows with a local name that shadows the producer’s row.
Pass the helper through an unbounded arrow or repeat the call through an alias with swapped arguments.
Pass both inputs as inline closures in 1,088 programs.
The first 256 call the helper directly, pass it through a generic identity, call its producer through two immutable aliases or forward the helper through an arrow without a bound.
Another 128 return a parameter through setup and nested copies or through setup with an ordinary arrow type.
The next 64 perform an additional host read while preparing the helper.
Count that read once and report the shortest path if the captured callback or selected input makes the same read.
Another 192 choose a helper with `if`, `select` or a guarded `match` and pass the named arguments in reverse order.
Both helpers use the same callbacks but the second adds ten to the result so the selected branch is observable.
In the next 192 programs the generic producer itself chooses between two lambdas.
Both leave the same callback unread and the second invokes the captured callback twice.
The next 256 programs choose a helper by returning from a condition, a match guard or a sequence.
They also cover a sequence whose two paths each end with an explicit return.
In the final 256 programs a condition or an eager operand returns before a checked boolean tail.
Two groups put that exit inside another `if` or `match`.
The returned closure must call the captured input once and skip the unused argument.
The model predicts both the number of reads and the result, so a producer read cannot stand in for a local read.
The mutation removes the local slots when substituting the captured input.
Its witness captures a pure callback and executes an unauthorized local read.

Run `node verify/effect.mjs --model plainHelpers --mutate` for 128 programs with no effect bound on the returned arrow.
Half use named callback arguments and half supply the same calls inside lambdas.
The helper invokes its captured callback and one of two fresh inputs.
A second call through an alias swaps the inputs in half the programs.
Check that the unused argument contributes no calls on its own and the other two callbacks still contribute every read.
The mutation skips invocation of a captured closure.
Its witness passes two local functions and reads from the host through the captured callback.

Run `node verify/effect.mjs --model capturedHelpers --mutate` for 256 programs in which two helpers close over opposite flags.
Both capture the same callback and receive the same pair of arguments.
Repeat each case with named functions and inline lambdas that make the same calls.
The first branch invokes the captured callback before the left input and the second invokes only the right input.
Compare positional arguments with reversed named arguments that compute the flag after setup.
Call one or both helpers and check the exact result, import path and number of reads.
The mutation ignores the flag when looking up a previous result.
Its witness incorrectly reuses the first closure’s targets and misses a read on the second call.

Run `node verify/effect.mjs --model chosenHelpers --mutate` for 512 programs that choose a lambda before returning it.
The first half repeats the captured flag predictions with the conditional outside the two lambdas.
The second half adds an explicit return and tests the flag again in the other arm.
That arm contains a host call behind a contradictory condition.
The mutation always chooses the second branch when returning a callable value.
Its witness calls the first lambda and reads from the host through the captured callback.

Run `node verify/effect.mjs --model eagerHelpers --mutate` for 256 programs that evaluate both lambdas with `select`.
The checker must keep the selected target at each invocation and charge a captured callback only when that target calls it.
The mutation always follows the second operand during target collection.
Its witness invokes the first closure with two local arguments and calls the host through its capture.

Run `node verify/effect.mjs --model setupHelpers --mutate` for 512 programs that run setup before choosing a helper.
A `do` runs before `if` or a `let/*` computes a value captured by both operands of `select`.
Each caller constructs two helpers with opposite flags and invokes one or both.
Check the producer’s own report and distinguish two reads during construction from any reads during invocation.
The mutation skips the entire producer and allows a forbidden read before either helper runs.

## Result rows and identity functions

Run `node verify/effect.mjs --model resultRows --mutate` for 1,504 programs with declared and inferred callback dependencies.
Compare 512 pairs using `(call f)` and a named `(row E)` on the returned callback.
Check that removing the result and construction annotations produces identical Wasm in 480 pairs.
These pairs cover direct returns, local aliases and lambdas forwarding the original or aliased callback.
Return the lambda directly, through a local binding and through a chain of aliases.
For a nullable result, wrap the lambda directly or save it before or after `ref/nullable`.
In 288 programs, match a saved nullable closure, an optional closure or an optional nullable closure and return the payload.
Another 288 programs require the closure to be present before returning it directly, through a local or through a saved assertion result.
Dropping the callback dependency must admit a forbidden read through the required closure.
Compare type queries, construction effects and invocation paths at two independent calls through direct and aliased helpers.
Discard the first result in half the cases and count actual reads in every replay.

Run `node verify/effect.mjs --model resultIdentity --mutate` to check four programs where the returned function changes its arguments or result.
Treating the dependency as the actual returned function must expose a forbidden read.

## Helper results and inline factories

Run `node verify/effect.mjs --model helperResults --mutate` for 70 programs that return a helper or its result.
Choose between two factory arguments and a captured callback through direct calls and aliases.
A returned helper must retain its invocation row even if the consumer discards the callback it produces.
Four programs return a local capture on input zero and call the second factory’s host callback only on input one.
The mutation witness uses input one in those four programs.
Removing this check must allow a forbidden read inside the factory.

Run `node verify/effect.mjs --model duplicateTargets --mutate` for 96 programs that apply one factory twice.
One invocation supplies the same local callback twice.
The other pairs it with a different local callback or an import.
Vary the visit order, branch, callback representation and argument projection for records, options and results.
The mutation checks membership in only one direction and can miss a host read when comparing two equally long lists.

Run `node verify/effect.mjs --model inlineFactories --mutate` for 144 programs with repeated captures at a single lambda site.
Compare aliases, shadowing, conditional results, calls inside the factory and early returns in bindings and branches.
Discarding the callback skips the deferred read but preserves each eager read.
All 66 rejected programs must reach a forbidden import on the selected input.
Run both branches of every program and require a forbidden host read when the checker treats distinct factory results as equal.

Run `node verify/effect.mjs --model factoryReturns --mutate` for 96 choices between a named factory and an inline factory.
The inline factory returns one callback early and leaves the opposite callback in unreachable code.
Check inferred and explicit type arguments in both branch orders.
The mutation drops the returned callback targets and must allow a forbidden host read.

Run `node verify/effect.mjs --model factoryInputs --mutate` to check 48 programs that select a named factory and pass it to a generic function.
Execute both branches with the result discarded, invoked directly or invoked through an alias.
Dropping an alternative from the result must allow a forbidden read at runtime.

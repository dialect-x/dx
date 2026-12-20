# Optional and nullable callbacks

[Verification](README.md) · [Effect models](models.md) · [Running the verifier](effects.md)

## Calls through nullable references

Run `node verify/effect.mjs --model nullableCalls --mutate` for 136 programs and 272 executions.
Compare closures and native references after non-null assertions, matches, immutable field reads and calls to nullable factories.
Pass inline and saved nullable closures to required and optional parameters with and without a call in the helper.
Count argument setup even when the helper ignores the callback.
The mutation drops a wrapped target and must permit a reachable host read.

## Nullable and optional rows

Run `node verify/effect.mjs --model nullableRows --mutate` for 84 programs.
The [callback generator](option-callback.dx) pairs a required closure with a nullable closure or native callback.
Compare shared rows, explicit dependencies and inferred rows with and without substitution.
Check immediate calls, returned callbacks and discarded closures.
The mutation drops a non-null pattern binding and must let an undeclared read execute.

Run `node verify/effect.mjs --model nullableCaptures --mutate` for 128 pairs of inferred and explicit factory signatures.
Invoke or discard a returned closure that matches a nullable parameter or immutable field, saves a copy or requires a present callback.
Compare the factory type, root report, diagnostics and emitted bytes in each pair.
Count the setup import even when the caller discards the closure.
Dropping the target of `ref/require-non-null` must let a forbidden read run.

Run `node verify/effect.mjs --model projectedCaptures --mutate` for another 128 pairs.
Each returned closure constructs an immutable record from captured values and reads its nullable callback.
Check the same signatures, setup calls and invocation effects as the direct captures.
Replacing a reachable branch of the deferred match with a trap in the checker must allow a forbidden read to execute.

Run `node verify/effect.mjs --model conditionalCaptures --mutate` for 144 pairs and 576 executions.
A captured flag chooses between two nullable hooks that can independently be closures or native references.
Check both flag values with and without a setup call and compare the inferred and written rows.
Replacing the first branch with the second in the checker must allow the first hook to make a forbidden read.

Run `node verify/effect.mjs --model optionalRows --mutate` for 252 programs.
The [callback generator](option-callback.dx) compares a shared row with two explicit callback permissions in 108 pairs.
For the 36 immediate calls, remove the annotations and compare the inferred row and emitted bytes.
Pair a required closure with an ordinary or native callback inside a standard option.
Vary explicit options, omitted arguments and absent defaults.
Count reads and fallback calls when invoking immediately, invoking a returned closure or discarding it.
Check that both contracts emit identical Wasm.

Run `node verify/effect.mjs --model optional --mutate` for 144 programs that choose between two optional callbacks.
The [generator](option-callback.dx) covers ordinary functions and native function references, with and without explicit callback declarations on both helpers.
The verifier checks the exact reports for each helper as well as the root.
An unused callback allowance must leave the report empty.
Each slot holds no callback, a local function or the host import.
The generator uses either explicit option constructors or optional arguments written in reverse order.
The selected value passes through a local binding to a helper that either calls the payload or ignores it.
Execute both branch inputs and check callback counts against the chosen value.
Compare inferred rows on the consumer and the forwarding helper with row substitution disabled.
The mutation must accept a program that reaches an undeclared import on the selected branch.

## Returns inside computed operands

Run `node verify/effect.mjs --model returnPositions --mutate` for 96 programs and 192 executions.
The [generator](option-callback.dx) varies an option or result, a closure or native reference and both operands of `select`.
The selected value is always local.
A return in the discarded operand can still leave the helper with a different callback or take the caller’s fallback.
Place the selection inside a constructor and repeat it outside the constructor.
Compare a return directly inside a payload with the same return in a tail branch.

Expect 32 accepted controls and 64 rejected cases.
Each rejection must report the concrete path `root -> read -> env.read`.
A return from the current function contributes its own possible callback alongside the ordinary result.
A return inside a nested lambda belongs to that lambda.
The mutation strips `return` even when another operation still needs its operand.
It must admit a program that reaches the host read when the flag is set.

Run `node verify/effect.mjs --model returnTargets --mutate` for 72 programs and 144 executions.
The [generator](option-callback.dx) returns a closure or native reference directly, in an option or in a result.
Put the host import in the early return, the ordinary value or neither.
Check both operands of an eager `select`, an ignored argument of an ordinary call and a shadowed local binding.
An unused lambda can return the opposite callback without changing the factory’s return value.
All 24 host-independent programs must pass and the other 48 must name the import.
The mutation omits the explicit returns from the factory summary and must admit a forbidden read.

## Propagated absence

Run `node verify/effect.mjs --model genericAbsence --mutate` for 24 programs and 48 executions.
Each generic helper ends with `Some`.
The [generator](option-callback.dx) puts `try/option` in its payload, in a preceding expression or in a binding.
Compare an always present operand with one that can return `None` before the final constructor runs.
Use an integer and a record with a packed byte as the payload.
Place a denied read in each caller arm in turn, check the reported path and count reads on both inputs.
The mutation stops collecting propagated exits for the generic option.
It must admit a program that calls the import on the absent path.

## Data returned by generic helpers

Run `node verify/effect.mjs --model optionValues --mutate` for 36 programs and 72 executions.
The [generator](option-callback.dx) passes values from generic constructors, `option/map` and `option/of-result` to a second operation.
Use a host callback in `option/map` for `Some` and a fallback in `option/value-or-else` for `None`.
Check each known case separately and run both inputs of a conditional choice.
Count any read during argument evaluation even when the callback is skipped.
Reversing the constructor test must admit a forbidden read and execute it in Wasm.

## Guards and exits for optional callbacks

Keep the option constructor separate from the targets of its callback.
Both `Some local` and a choice between `Some local` and `None` can call only `local`, but only the choice can run a `None` fallback.
A guard on `Some` runs after the pattern matches, so known absence rules out the guard as well as the arm body.
An unknown case must keep both paths live.

Run `node verify/effect.mjs --model optionGuards --mutate` for 48 programs and 96 executions.
The [generator](option-callback.dx) uses explicit and generic constructors with closures and native references.
Check a host read in a guard or a fallback and count eager setup separately.
The mutation skips guarded arms and must expose a forbidden read when the callback is present.

Run `node verify/effect.mjs --model optionExits --mutate` for 24 programs and 48 executions.
A factory can leave through `return` or `try/option` before reaching its final `Some`.
Vary the earlier value between absence, a local function and a host import beneath one or two option layers.
Check both inputs and require the mutation that drops propagated absence to admit a call to the forbidden fallback.

Run `node verify/effect.mjs --model optionJoins --mutate` for 12 programs and 24 executions.
An abstract optional input carries callback permissions without committing to a constructor.
Join its targets with a known `Some` in both branch orders while keeping the fallback reachable.
Dropping the known target must expose a forbidden read even when the caller authorizes the other input.

## Nested options and delayed results

Run `node verify/effect.mjs --model nestedOptions --mutate` for 72 programs with two or three standard options around an imported helper’s callback.
The [row generator](row.dx) supplies the imported helpers and selects absence at each depth, a local function or a host import for both closures and native references.
Check the imported type, distinguish argument setup from invocation in diagnostics and compare the generated Wasm for inferred and named rows.
Replay every program without its caller bound and count the actual setup and callback calls.
The mutation drops the target under `Some` and must allow a forbidden host call.

Run `node verify/effect.mjs --model omittedResultRows --mutate` for 160 programs with one or two options around a result.
The [row generator](row.dx) varies the callback case, closure or native reference, inferred or named row and optional or defaulted argument.
Compare omission with a plain data payload, a host call during setup, a local callback and a host callback.
The mutation treats a supplied optional argument as absent and must expose a forbidden call in the emitted module.

Run `node verify/effect.mjs --model delayedResultRows --mutate` for 320 programs returning a closure.
Compare inferred and declared construction and invocation rows and require identical Wasm within each pair.
The same [generator](row.dx) uses the arguments from `omittedResultRows` and either invokes or discards each returned closure.
Setup calls must occur in both cases and callback calls only on invocation.
Removing the nested dependency must allow a forbidden host call.

## Nested fallback rows

Run `node verify/effect.mjs --model nestedFallbackRows --mutate` for 160 programs with a host fallback inside a returned closure.
The [generated closure](row.dx) bypasses the fallback for a present callback and runs it on invocation for an absent option or the other result case.
Count setup calls separately when the argument itself calls the host.
The mutation chooses a mismatching arm and must expose a forbidden fallback call.

## Result and nested bounds

The [dX models for imported arguments](imported-bound.dx) generate the selected callers and their `task.dx` or `guard.dx` library.
Each inline declaration precedes its alias and both rejected forms replay through the same unchecked helper.
The [model tests](imported-bound.test.dx) distinguish a missing optional argument from an empty inner option that still performs setup.

Run `node verify/effect.mjs --model resultBounds --mutate` for 72 pairs of imported helpers with one bounded result case.
Compare explicit and aliased closure and native reference permissions on both `Ok` and `Err`.
Run both branches of a conditional argument and check setup calls even when a helper ignores its input.
Replay forbidden callbacks through an unchecked helper and compare the host trace with the prediction.
Removing argument checks must allow a forbidden import to run.

Run `node verify/effect.mjs --model nestedBounds --mutate` for 60 pairs of imported helpers with two option layers.
Compare inline and aliased bounds on closures and native references through direct calls and `apply`.
Pass an omitted argument, an explicit inner `None`, a local callback, a permitted import or a forbidden import.
Check argument setup separately from invoking, delaying or ignoring the callback.
Replay rejected programs through the unchecked helper and compare emitted bytes for equivalent declarations.
Removing argument checks must allow a forbidden import to run.

## Nullable and optional bounds

The [dX models for wrapped callbacks](wrapped-bound.dx) generate the next three sets of programs in groups of three.
Each group uses an inline declaration, a callback alias and an alias of the entire wrapper.
The [model tests](wrapped-bound.test.dx) compare host calls, helper signatures and the declarations that survive replay.

Run `node verify/effect.mjs --model nullableBounds --mutate` for 64 groups of three programs and 384 executions.
Compare inline, callback alias and whole wrapper alias forms of a bounded nullable closure or native function reference.
Pass null, choose between null and a function or choose between a permitted and a forbidden import.
Invoke or ignore the argument, construct an immutable field or assign a mutable field.
Check the exact helper signatures and effect reports of accepted programs.
A field read retains its declared bound even when a direct call with the same value has fewer effects.
Replay rejected programs without the bound and compare module bytes within each group.
Skipping argument checks must allow a forbidden host call.

Run `node verify/effect.mjs --model nullDefaults --mutate` for the same 64 groups with `:default (ref/null _)` on each nullable parameter or field.
Omit the missing argument or field and start every mutable field at null before writing it.
Check both flag values for an explicit override and infer the null branch from the declared type.
Skipping the proof for a supplied argument with a null default must allow a forbidden host call.

Run `node verify/effect.mjs --model optionalBounds --mutate` for 192 groups of three programs with a bounded callback in a standard option.
Compare inline bounds, generic payload aliases and aliases of the whole option.
For rejected cases remove the permission clause while keeping each alias in place for the runtime comparison.
Check required, optional and defaulted arguments with omitted values, labeled payloads and explicit cases.
A defaulted slot takes a complete option on both direct and indirect calls.
Compare closure and native results with the exact host counters even when the helper ignores the argument.
Skipping the payload check only on defaulted parameters must allow a forbidden call to execute.

For contracts on a returned callback, see [callback producers](producers.md).

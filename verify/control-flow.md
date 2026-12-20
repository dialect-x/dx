# Pipelines, conditions and guards

[Verification](README.md) · [Effect models](models.md) · [Running the verifier](effects.md)

## Pipelines and early exits

Run `node verify/effect.mjs --model pipelines --model pipelineApply --model pipelineExits --mutate` to compare first-argument pipelines with nested calls.
All three models check the full unbounded effect report and the verdict under each of `:effects []` and `:effects [read]`.
For a denied program the runtime check removes only the root bound.
Each host call records the incoming value and operation number before returning their sum plus one.
The [dX pipeline models](pipeline.dx) predict the ordered pairs and final result independently.
Their [tests](pipeline.test.dx) distinguish the order of calls from the shortest diagnostic path and check which input first reaches a read.
A pure program omits that input and reports a null path.

The `pipelines` model checks 512 programs on two inputs each.
Each of two stages can be a named function, a local callback, an inline lambda or a lambda that discards its argument.
Each stage and the initial input can independently read from the host.
Discarding a value must preserve the effects that produced it.
The mutation skips argument traversal in the effect checker and must allow a forbidden read in the pipeline input.

The `pipelineApply` model checks 48 programs on two inputs each.
A factory returns a closure capturing the initial value.
The model varies host reads in the initial value, the optional argument and the closure body.
It checks that the callee evaluates before the argument and that a bare `apply` supplies no argument.

The `pipelineExits` model checks 64 programs on three inputs each.
An error runs the `try/result` mapper, a missing value runs the `try/option` fallback and a present value reaches the final stage.
The model varies host access independently at the input and each of those three destinations.
The mutation skips the fallback and must admit a forbidden read on the missing-value input.

## Eager selection

Run `node verify/effect.mjs --model eager --mutate` for 144 programs that invoke or discard an ordinary callback or native function reference.
The [dX models](delivery.dx) compare `select` with `if` for both flag values.
Count reads in each evaluated operand, the flag expression and the invoked callback separately when computing the expected total.
The [host trace](../tests/script.mjs) also records the order of these evaluations.

Run `node verify/effect.mjs --model selection --mutate` for 144 programs that choose a helper with a conditional, a pattern or an eager selection.
Repeat choices inside sequences and local bindings to test how the receiving requirement reaches the result.
Compare the report with the union of both possible targets.
For rejected programs remove only the root bound so the [three helper requirements](delivery.test.dx) stay active.
Run both flag values and check the result and host calls independently.
Ignoring the second target lets a forbidden import run when the flag is false.

## Conditional calls and loops

Run `node verify/effect.mjs --model conditionalCalls --mutate` for 320 programs and 640 executions.
Compare a plain `if`, a return from either arm and an eager `select` under the same conditions as the loop model.
Swapping the two branches in the effect walk must expose a forbidden call.

Run `node verify/effect.mjs --model conditionalTargets --mutate` for 1,280 programs and 2,560 executions.
Select a closure or native reference directly, through a binding, in a record or in an enum payload.
Each path also uses inline closures with and without a captured input that changes the result of the selected call.
One setup tick identifies the first operand and two ticks identify the second.
An eager `select` runs both prefixes and invokes one callback.
Reversing a known target must let a forbidden call execute.

Run `node verify/effect.mjs --model loopConditions --mutate` for 160 programs and 320 executions.
A loop can call the host while evaluating the condition even when the body never runs.
Every entered body calls its target once before a return or a break.
The mutation skips every loop body and must miss a reachable call.

## Literal and unknown guards

Run `node verify/effect.mjs --model literalGuards --mutate` for 320 programs that guard the first task with `false` and the second with `true`.
Reverse the task order and compare direct matches, captured messages, discarded closures and repeated invocations.
The mutation selects the first matching pattern despite its false guard and must expose a forbidden host call.
Six more cases count calls in a computed guard before a closure is returned.
A mismatching tag must skip the guard even when another arm invokes the same callback.

Run `node verify/effect.mjs --model unknownGuards --mutate` for 96 programs with a boolean parameter as the match input.
The [dX pattern generator](pattern.dx) predicts guard reads and ticks for both boolean inputs.
Its [tests](pattern.test.dx) distinguish a read while deciding the guard from a read in the selected callback.
For the direct guard cases compare the inferred import paths on an unbounded replay.
Compare direct calls and early returns with invoking or discarding a selected callback.
The mutation treats every guard as false and must expose a forbidden call on the true input.

## Logical operands and negation

Run `node verify/effect.mjs --model operandGuards --mutate` for 320 programs and 640 executions.
Compare host calls before and after a decisive operand in `and` and `or`.
The mutation stops at an unknown operand and misses a call that runs on one input.

Run `node verify/effect.mjs --model logicalGuards --mutate` for 256 programs and 512 executions.
The second operand of a short-circuit guard can force the guard to accept or reject the arm.
Compare the two inputs to distinguish calls in that operand from calls in the selected body.
Changing the deciding operand to the identity of the boolean operation must expose a forbidden read.

Run `node verify/effect.mjs --model negatedGuards --mutate` for 256 programs and 512 executions.
Compare direct and nested negation around bindings, sequences and a variable.
A read in the guard still counts when the arm fails or its callback is discarded.
The mutation discards bodies after a true guard with setup and must permit a forbidden callback.

## Guard setup, rejection and fallback

Run `node verify/effect.mjs --model setupGuards --mutate` for 352 programs and 704 executions.
Compare reports and bounds after nested setup with a constant or input-dependent result.
Count calls in the subject and guard separately from invoking or discarding the chosen callback.
An earlier match skips guard setup and a guard that returns true excludes later arms.
The mutation assumes that an unknown result is true and must expose a forbidden fallback call.

Run `node verify/effect.mjs --model rejectedGuards --mutate` for 320 programs and 640 executions.
A guard with setup and a false result can call the host before rejecting the arm.
Vary early returns around the guard and count calls when an earlier match skips it.
The mutation removes the guard together with the body and must admit an actual forbidden call.

Run `node verify/effect.mjs --model catchAllGuards --mutate` for 256 programs with a literal true guard on a wildcard.
Vary early returns before, at and after the wildcard, then invoke or discard the chosen callback.
Compare both inputs and count host calls during subject evaluation separately from callback calls.
The mutation drops the shared continuation and must expose a forbidden call on an earlier branch.

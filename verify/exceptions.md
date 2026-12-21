# Thrown and caught callbacks

[Verification](README.md) · [Effect models](models.md) · [Running the verifier](effects.md)

## Callbacks in caught payloads

Run `node verify/effect.mjs --model caughtCallbacks --mutate` for 48 programs and 48 executions.
Compare both callback positions in a tagged throw with a literal or a second throw in the middle operand.
Exercise ordinary and nullable native references, helper parameters and both kinds of tagged handler.
The mutation assumes that the outer throw always supplies the callbacks and must disagree with an execution where the middle operand throws first.

Run `node verify/effect.mjs --model caughtRecords --mutate` for 160 programs and 160 executions.
Check both callback fields through named binders and nested patterns in `catch` and `catch/ref`.
Pass fresh records, saved records and helper parameters with ordinary or nullable references.
The mutation skips the initializer check and must miss an earlier throw from a discarded mutable field.

Run `node verify/effect.mjs --model caughtCases --model caughtOptionFields --mutate` for 96 programs and 96 executions.
Check callbacks in a caught enum or an optional field through names, record patterns and returned payloads.
The mutations skip checking an enum argument or an optional initializer that can replace the entire payload.

## Throws in expressions and branches

Run `node verify/effect.mjs --model payloadBindings --model payloadSteps --mutate` for 192 programs and 384 executions.
Each operand delivers a callback through a local binding or a sequence.
Input zero reaches the ordinary result.
On input one the first or last initializer or a discarded step can throw the same tag with another callback.
Each mutation skips part of the operand and must allow a host call through that earlier delivery.

Run `node verify/effect.mjs --model scalarThrows --mutate` for 256 programs and 512 executions.
The predicate of an `if`, a match guard or a selected payload compares two integers.
A call in either operand or the discarded quotient can throw the same tag with a different callback.
The mutation skips all scalar inputs and must allow a call to the host.

Run `node verify/effect.mjs --model choiceThrows --model leftThrows --model rightThrows --mutate` for 256 programs and 512 executions.
The first payload uses `if` or `select` to choose a callback or a record containing one.
The handler ignores a second payload whose condition or operands can throw the same tag.
Each mutation skips one of those three expressions and must allow a call to the host.
The eager cases put the competing throw in the operand whose value is discarded.

Run `node verify/effect.mjs --model conditionalThrows --model interruptedThrows --mutate` for 108 programs and 216 executions.
Vary the selected payload position independently of the other callback and return a function, record or case through either kind of tagged handler.
Check both outcomes of a normal branch and an earlier throw in a predicate, unused operand or completing branch.
A private helper that throws directly in one branch supplies a known callback.
The same call in a predicate or payload operand leaves the handler unresolved.
The mutations drop one possible delivery or trust a predicate that can throw before either branch runs.

## Private helper throws

Run `node verify/effect.mjs --model helperThrows --mutate` for 80 programs and 160 executions.
Compare direct throws with calls to a private function whose entire checked body throws one tag.
A helper can construct the callback, forward an argument or deliver a record.
Resolve each payload in the helper’s own scope before combining alternatives for the same tag.
Check both kinds of tagged handler, shadowed names and two calls to the same helper with different arguments.
The mutation omits a helper’s delivery and must admit an executable host call through a competing branch.

Run `node verify/effect.mjs --model earlierThrows --mutate` for eight programs and 16 executions.
An ignored argument can throw before the helper starts.
Vary its position and use either a direct throw or a second helper call to deliver a different callback.
The mutation trusts the outer call alone and must miss the earlier read.

## Enclosing handlers

Run `node verify/effect.mjs --model nestedThrows --mutate` for 72 programs and 144 executions.
An inner `try` can receive the same local tag from a direct throw, a helper call or either branch of a choice.
When the first matching handler supplies a direct value, an enclosing handler cannot supply the callback.
Check closure and native callbacks returned alone or in records through two, three and four nested `try` expressions.
Probe the innermost protected expression once and keep every enclosing handler if the check fails.
Keep the outer callback when an inner handler rethrows or raises a new exception.
The mutation assumes the selected handler cannot throw and must miss a read reached by a rethrow.

Run `node verify/effect.mjs --model competingThrows --mutate` for 16 programs and 32 executions.
A second local tag can escape from a branch, another helper or an ignored argument.
The enclosing callback also stays possible when the inner handler catches a different tag.
The mutation treats the first matching tag as the only possibility and must allow a forbidden read.

## Throws in matches, bindings and sequences

Run `node verify/effect.mjs --model matchedThrows --model throwingSubjects --model throwingGuards --mutate` for 72 programs and 208 executions.
In a guarded `match`, vary the callback at each payload position across the first arm, the second arm and a fallback that can return normally.
Check a throw from the scrutinee or guard before any arm supplies its callback.
The mutations keep only the first arm or trust an expression that delivers an earlier host callback.

Run `node verify/effect.mjs --model bindingThrows --model sequenceThrows --mutate` for 96 programs and 192 executions.
Check the final callback and a competing throw in an unused binding or a discarded step.
A throw after an unconditional exit must never supply a callback to the handler.
Calling a helper that can either throw or return in the same position must leave the handler unresolved.
The mutations visit only the body of a binding or the last step of a sequence.

## Throws in tags, projections and initializers

Run `node verify/effect.mjs --model taggedThrows --mutate` for 128 programs and 384 executions.
Check two local tags with equal or different payloads in both handler orders.
An ignored field or slot carries a forbidden callback even in the accepted programs.
The mutation reuses one delivery for every branch of the same tag and must allow a reachable host call.

Run `node verify/effect.mjs --model projectedThrows --mutate` for 64 programs and 128 executions.
Check direct and nested field reads, mutation of a saved callback and an earlier throw from a receiver or an unused initializer.
The mutation skips evaluation of the receiver when checking the visible throw and must allow a reachable host call.

Run `node verify/effect.mjs --model indexedThrows --model initializedThrows --mutate` for 128 programs and 256 executions.
Check selected callbacks in immutable literals, saved arrays and repetitions alongside a mutable array that can change before the throw.
A second operand can deliver an earlier callback from its receiver, index, repetition count or an unselected element.
The mutations skip the index or all initializer checks and must admit a forbidden call.

## Aggregate and result handlers

Run `node verify/effect.mjs --model tryAggregates --mutate` for 96 programs and 192 executions.
Select a callback from a record, enum or immutable array supplied by a protected expression or its handler.
Check saved and immediate results after a normal return, a throw and a rethrow.
The mutation ignores handler results and must admit a forbidden call.

Run `node verify/effect.mjs --model tryResults --mutate` for 140 programs and 268 executions.
Invoke a callback returned by a `try` expression directly and through a local variable.
Compare normal completion, tagged handlers, catch-all handlers, rethrows and a throw while evaluating a payload.
Ignoring the handler result must allow an executable call that the declared effects exclude.

Run `node verify/effect.mjs --model tryFactories --mutate` for 80 programs and 160 executions.
Call a closure or native reference returned from a factory ending in `try`.
Check the ordinary result and both implicit and explicit returns from `catch`, `catch/ref` and `catch/all`.
A rethrow can reach a catch-all handler that supplies its own callback.
A handler that needs a rethrown payload still has an unknown target.
Keep the same uncertainty for calls with unknown behavior, interrupted payload construction and mutable callback fields.
Expect 16 accepted controls, 48 paths naming the host import and 16 unresolved calls with an executable witness.
The mutation drops the handler result and must expose a forbidden read.

Run `node verify/effect.mjs --model tryReturns --mutate` for 48 programs and 144 executions.
Give each input a separate callback through a throw, an explicit return or normal completion.
The return operand can itself throw the same tag before the function exits.
The mutation skips that operand and must admit a forbidden read through the handler.

Run `node verify/effect.mjs --model trySelections --mutate` for 128 programs and 384 executions.
A protected `select` evaluates both choices and its condition.
Vary which operand throws and which returns a callback before selection completes.
A guaranteed exit leaves the remaining operands in the checked sequence.
The condition at the end of that sequence cannot supply a normal callback.
The mutation ignores a throw from the condition and must admit a forbidden read.

Run `node verify/effect.mjs --model trySiblings --mutate` for 64 programs and 128 executions.
A sequence or interrupted call evaluates operands through the first one guaranteed to exit.
Vary a callback in a later return independently of the callback that actually reaches the caller.
Keep returns from earlier operands, throw payloads and handlers.
The mutation skips the exiting operand itself and must admit a forbidden read.

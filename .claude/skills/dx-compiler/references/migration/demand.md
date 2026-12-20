# Deferred calls and unused inputs

[Documentation](../../../../../docs/index.md) · [Compiler testing](../migration.md) · [Glossary](../../../../../docs/glossary.md)

When deferring a lambda body at a checked argument, keep the demand walk and both callback paths in sync.
In `effect/add-argument` use the checked argument contract for deferred lambdas in ordinary calls and factory summaries.
Falling back to the original declaration loses restrictions introduced by a local alias.
Run the `aliasRows` model to check both callback positions against actual host calls.
Classify reads by binder identity before deferring a local lambda and include reads inside nested closures.
Visit bindings in reverse order so an escaping use through an alias forces the original binding to stay eager.
For a helper used only as a direct call target or checked argument, install the captured lambda before learning its aliases.
Use the concrete callback for direct calls and the receiver’s row for checked arguments.
Drain local invocations before advancing the named call queue because they add no segment to a diagnostic path.
Run the `mixedRows` model to check both call orders against the shortest path.
Keep the initializer’s earlier expressions in the invocation walk.
Run the `localRows` model to compare inline and extracted helpers.
Treating a deferred lambda as an already checked empty target loses its invocation effects.
Bind parameters in a fresh scope and key closure visits by expression, captured environment and actual callbacks.

Check the first call to a helper inside a recursive branch as well as the first call before recursion.
A recursive caller can inspect its own lambda eagerly while a factory reached from that caller can still store a lambda for later.
Pair a run that discards the result with one that invokes it and compare both declared bounds to actual host calls.
Run `node verify/effect.mjs --model recursiveComparators --mutate` for a first call on the second recursive step.

When proving a callback input unused, follow every target and check the exact parameter token in the complete body.
Use `function/helper-candidate` only to schedule analysis.
Check the specialized helper shape in `demand/helper-uses` once per call before testing individual slots.
Pass the captured scope’s declaration context to `function/row-helper` so an indirect invocation cannot change which fields are visible.
Run the `unusedData` model for aggregate input and result types.
For a named function, use the checked view in `effect/input-use` before applying any restrictions on factory results.
An early return can rule out a factory summary while leaving an unused parameter provably unread.
Run the `namedInputs` model and the standalone annotation session to check that a dependency body edit invalidates the proof.
Use `effect/relay-paths` to follow copies that reach named arguments, tracking the declaration, slot and specialized types.
An unread input can end at a helper returning a constant even when that result cannot describe a callback factory.
Keep local proofs within one body and key them by target identity and parameter slot.
When an alias appears unused, check the original parameter and every earlier alias for calls, returns and captures.
Use `apply` to exercise a callback returned directly from a helper and check the rejection message for the expected host path.
Run `node verify/effect.mjs --model forwardedInputs --mutate` for saved and inline closures with and without eager setup.
Run `node verify/effect.mjs --model ignoredInputs --mutate` to check swapped slots, setup effects and an executable counterexample.
Use the `ignored` case in `node bench/effect.mjs` to catch repeated walks of a shared alias chain across calls.

Use `demand/forward-use` to mark lambda leaves in checked arguments, direct helper targets and proven unused inputs.
Keep the ordinary walk for the expressions that choose or construct a forwarder.
Bind each marked expression before `effect/targets` joins its possible callees.
Match by checked expression identity within the defining scope.
Run `relayChoices` for guards, eager selection and conditional initialization.
When a local choice needs a receiving type, check every alternative before recording that contract on the binding.
At recursive re-entry keep the eager walk for fresh closures so changing scope identity cannot defeat cycle detection.
Run `inlineRelays` with both orders of the two receivers and check the case where the relay ignores the closure.
Use the `lambdaRows` mutation to check that a second call cannot reuse a proof for a different argument.

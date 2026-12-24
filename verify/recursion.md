# Recursive callbacks and static methods

[Verification](README.md) · [Effect models](models.md) · [Running the verifier](effects.md)

The [dX recursion model](recursion.dx) predicts the exact paths in `callbacks`, `methods` and `forwarding`.
The ordinary verifier checks all 3,618 programs without running the potentially infinite recursions.
The mutation check still executes the first wrongly accepted witness and stops at the forbidden import.

## Recursive helpers

Run `verify/effect.sh --model callbacks --model methods` to compare callback arguments with static method calls.
Add `--mutate` to check that a missing report and both incorrect bound decisions are detected.

Each callback program has two helpers that take one callback.
A helper may invoke its callback once before its final operation.
That operation either returns zero or calls either helper with the incoming callback, a local constant function or an imported function.
The root chooses one helper and one of the two concrete callbacks.
This gives 14 bodies per helper and four roots, or 784 programs.

A second encoding replaces each callback argument with a type argument whose static trait method performs the same operation.
The evaluator is shared across these 1,568 programs.
Two additional method programs start with a nested array of integers and recurse with either the same type or a nested array of booleans.
The receivers have the same outer and immediate constructors, so only a full type comparison distinguishes a pure loop from one that reaches the host.

For each program the verifier first removes the root bound and asks for `effects root`.
It compares the entire report with the expected path to `read` or `(effects)` when no host call is reachable.
It then restores the bound and checks the verdict in the same session.

## Four steps suffice

The reference evaluator takes at most four steps.
At a helper entry the only state is the helper identity and the callback identity.
If a fifth entry occurs, it repeats an earlier state and has the same deterministic future.
The callback either returns zero without effects or reaches the import immediately.
Consequently four steps suffice to detect every reachable host call in this model, even with mutual recursion.
Two callback programs and two static method programs need all four steps.
The comparison covers nonterminating programs and assumes ordinary execution without resource exhaustion.

## Two named callbacks

Run `node verify/effect.mjs --model forwarding --mutate` to isolate recursive calls with two named callbacks.
Two helpers alternate forever, each invoking any subset of its two parameters before forwarding both.
Each edge can preserve or swap their destinations.
The root and both recursive calls can independently write the labels in either order.
Four initial pairs, 16 invocation patterns, four forwarding patterns and eight label orders give 2,048 programs.
After two rounds even a swapped pair returns to its original order, so the evaluator needs at most four helper visits.
In 32 programs the first reachable host call occurs on the fourth visit.
It predicts the exact path independently of label order and compares it with both the report and any bound diagnostic.

To predict the first helper’s inferred row, the evaluator gives one parameter at a time the reading callback and keeps the other local.
Each parameter that can reach the import contributes a row variable at its original position.
The verifier checks the entire `dx type` answer for every forwarding program, including those that never invoke a callback.

## Replay a counterexample

A helper that calls its callback and then recurses with `read` looks safe on its first visit with the local callback.
The verifier compiles the accepted counterexample with the mutated compiler and runs the Wasm with host stubs that throw a unique exception on the first disallowed call.
The replay must observe that exception.

This checks the real standalone checker over the finite language above.
It does not establish soundness for arbitrary dX programs, larger call graphs or dynamic dispatch.

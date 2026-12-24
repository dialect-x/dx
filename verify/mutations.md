# Effect checker mutations

[Documentation](../docs/index.md) · [Verification](README.md) · [Glossary](../docs/glossary.md)

[Select a model](effects.md#select-models) or follow a [counterexample](recursion.md#replay-a-counterexample) from an incorrect verdict to a forbidden host call.

## Find mutation sites

Match the mutation to the way the checker follows a callback.
For example, [importedRows](helper-rows.md#independent-calls-across-a-library-boundary) passes inline lambdas that the checker inspects in the caller.
Mutate the decision to defer argument inspection in [demand.dx](../compiler/demand.dx) and check that the witness executes a forbidden import.
Skipping a delayed capture leaves these immediate calls unchanged.

Run `./dx run --read-dir compiler verify/site.dx --check` to find duplicate selectors and stale edits without building any model programs.
When editing a broken checker, add `--compiler lib/dx.wasm` after `run` to use a trusted command.
Omit `--check` to list each location with its selector or cross-check name and the original text quoted as JSON.

Use `./dx run --read-dir compiler verify/site.dx ':delay'` to see which models share the same edit.
The optional argument matches a case-sensitive substring of the name, compiler path or original text.
Try `forwardedInputs` or `compiler/demand.dx`.
A filtered search checks only matching sites and reads each selected file once.
A missing or repeated literal reports its nonoverlapping count.
If a new caller repeats the same expression, extend the mutation to include the binding or lambda around the original call.
An empty selection or stale edit exits with status 1 and an unreadable source exits with status 2.

## Run mutation checks

Run `verify/effect.sh --model callbacks --mutate` to check the report and replay the first wrong acceptance without Node.
Repeat `--model` to combine any of the 112 selectors marked `check` or `run` by `verify/effect.sh --list`.
The [standalone runner](effect-mutation.sh) takes one snapshot of the checkout compiler sources and builds private copies with each distinct edit.
The [mutation driver](effect-mutation.dx) uses the predictions saved by the original verifier and sends one program at a time.
After a changed decision it compiles the witness in a fresh process and preserves the original input, setup and host restrictions.
The runner prints accepted programs only after the witness host confirms every execution.

Use `node verify/effect.mjs --mutate` for the full suite, including the additional comparisons for `rows` and `collision`.
When running command checks too, pass `--mutate` to `tests/commands.sh` so the `effect-model` group uses the selected compiler and runs its ordinary cases once.
The [bootstrap](../tests/bootstrap.mjs) accepts the same option with `--native` or `--commands-only`.
Even without `--mutate`, the verifier checks that each mutation identifies exactly one location in the checker.
A focused run reports all missing and ambiguous sites together before compiling any test programs.

The [model table](model.dx) lists the edits for each selector.

One reporting mutation drops reachable imports while leaving enforcement intact.
The verifier requires a falsely empty report for a graph that reaches `read`.

## Callback identities and bounds

Each model also tests enforcement by making a specific change to the checker.
The first ignores callback bindings when revisiting a helper.
A second ignores the helper’s concrete type arguments.
A third treats all derived methods of the same concrete type as interchangeable.
A fourth drops the false branch when combining callback targets.
A fifth omits the result of the guarded match arm.
A sixth shares successful checks across distinct bounds of equal size.

A seventh reuses the proof for an abstract callback parameter when the caller supplies a concrete target.
An eighth hides record fields from the checker while leaving the emitted default intact.
A ninth compares callback targets without checking their parameter slots.
It can skip a second visit to the first helper when the same two callbacks arrive in opposite slots.
The replay reaches `read` on that second visit.
A tenth treats every present callback as absent, so the replay can invoke an import through a supplied optional argument.

## Field identity and construction

An eleventh ignores the field index when selecting a callback from a record.
The faulty checker accepts a local callback as evidence for a different field that invokes the host.
A twelfth ignores field identity when comparing visits.
The resulting executable reaches the forbidden import after a recursive swap.

A thirteenth trusts the last record constructor despite an early return.
The replay takes the early exit and invokes the import instead of the final local callback.
A fourteenth caches a factory result by type alone.
The replay invokes the host through a record that the checker confused with a local one.
A fifteenth treats all nested record summaries as equal and misses a host call after a swap.
A sixteenth trusts a mutable field’s initializer even after an alias replaces it with a host callback.

## Enum cases and pattern alternatives

A seventeenth ignores the enum case when comparing visits.
The same payload now selects a different callback and the replay reaches the forbidden import.
An eighteenth selects the other field when matching a record pattern inside an enum payload.
The checker then trusts a local function while the actual pattern binds the host import.
A nineteenth keeps only the first alternative’s targets.
The replay selects the second case and invokes the omitted host callback.

A twentieth keeps only the first branch’s targets when combining an immutable field.
The replay selects the branch that invokes the missing import.
A twenty-first keeps only the first arm of a guarded match.
The replay fails the guard and reaches the omitted import in the fallback.
A twenty-second discards enum cases introduced by the second branch.
The replay selects a discarded case that invokes the host.
A twenty-third keeps only the first record when merging alternative bindings.
The replay selects the second record and calls its host import.

## Partial inputs and callback contracts

A twenty-fourth reuses a complete argument’s proof for a partially known argument.
The replay supplies the unknown alternative and reaches the host on the second call.
A twenty-fifth compares record arguments by field identity alone.
The replay reuses a helper's proof for abstract fields even when the caller supplies a host import in the selected field.
A twenty-sixth ignores parent field identity when comparing child records.
The replay swaps the children and reaches the host through the same leaf on the second visit.

A twenty-seventh assumes that every returned callback has already been checked as a lambda.
The replay calls a host import returned by a generic identity function.
A twenty-eighth skips the argument proof for host-independent callback parameters.
The replay passes a host import by label and invokes it inside the helper.
A twenty-ninth checks only slot zero of each call.
The replay invokes a host import through an alias that restricts the second slot.

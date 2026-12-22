# Optional, aliased and nested rows

[Documentation](../../../../../docs/index.md) · [Compiler testing](../migration.md) · [Glossary](../../../../../docs/glossary.md)

For an optional callback row, keep the named token on the payload and resolve the wrapper by standard option identity.
Check fixed bounds, named rows and result cases separately with `./dx test --filter 'deep option annotations' compiler/program.test.dx`.
Inspect the innermost contract once and restore wrappers from the inside out so each reference keeps its source location.
When a contract walk visits a lambda before invocation, recompute its pattern bindings in the invocation scope.
Check the current scope for an existing pattern binding since an outer walk can have the same token with an unknown value.
Use `optionalHelperRows` to compare inline and named helpers with and without a payload.
For `resultHelperRows`, keep concrete cases intact until invocation and check the opposite payload with `function/row-data` when only one case is callable.
For `pairedRows`, check both callback signatures with `function/row-callback` and display the same slot on each payload.
For `distinctRows`, keep both cases reachable in `effect/result-input` and give the unpermitted callback an unknown target in `effect/case-grant`.
Omitting that case would make a forbidden call appear unreachable.
Test a helper’s own bound with an unrestricted caller so the caller’s diagnostic cannot mask the failing obligation.
Use `effect/result-input-targets` for input rows and keep `try/result` on `success-targets`.
Check the marked payload in `dx type` after moving a binder between `Ok` and `Err` in the same session.
Run `tests/commands.sh --compiler FILE.wasm check-edits callback-edits pattern-edits project-edits` for standalone session checks.
For native callbacks, use `function/callback-data` for written and inferred rows so every native result slot is checked.
Compare `dx type` with valid source for empty and multiple results because the internal result marker has no children in the empty case.
Use `callback-input` in `function.dx` for both named and individual result dependencies.
Run the `optionalRows` model to compare immediate calls, returned closures and discarded results.

For callback contract aliases, follow `function/alias-contract` and `checked-alias` through the outer alias chain and consecutive standard options.
Resolve a wrapped result alias with an empty list of producer parameters so its helper rows stay local.
Check a field or parameter against the alias body even if a producer already resolved the same alias.
An empty list of resolved slots can still hide a local binder that a field cannot declare.
Use [wrappedAliases](../../../../../verify/returned-callbacks.md#rows-on-returned-helpers) to compare the expanded wrapper with a closed alias chain and a generic alias.
A local binder can leave the resolved slot list empty when the helper never calls that input.
Use `signature/written-bound` for direct callback clauses beneath standard options and a possible `Nullable`.
For `Nullable` inspect only the direct callback’s permissions so an arbitrary nullable container cannot supply a bound.
Resolve fixed standard result cases at checked boundaries.
Require `function/row-data` only on an unbounded sibling of a checked callback.
Use `effect/contracts-of` for proofs and editor rows because `signature/permissions` returns only one representative bound.
Build a separate scope for each returned case and collect early errors only for `Err`.
Skip argument substitution only when every case has a fixed bound.
Preserve both tags in `effect/permitted-value` so an imported bound survives another `try/result`.
Pass the enclosing parameters to `function/callback-payload` only from the function’s declared return type.
For dependent payloads, pass the actual callbacks from `effect/arguments` to `effect/permitted-value`.
For mixed result parameters, use `function/open-case` to identify the named row and `effect/contracts-of` to keep the fixed permission on the opposite case.
In `signature/accepts-bound`, follow each option layer and compare both result payloads so a different case cannot satisfy the bound.
Use `effect/case-targets` for the fixed argument proof so absent payloads and the open case contribute no targets.
Run `--model mixedResultInputs --mutate` to check direct calls, forwarding and ignored arguments.

Run `--model independentResults --mutate` to check both dependency lists, including a fixed success callback with a delegated error.
For returned results under standard options, compare direct forwarding with one `try/option` per layer using `--model optionalDelegation --mutate`.
Each propagation projects one payload and only a complete summary without `Some` proves absence.
Run `--model delegatedResults --mutate` to test that removing the selected targets exposes a host call through propagation.
Use `effect/exits` to check normal values and process each propagated error against an empty set of normal cases.
Run `--model resultProducers --mutate` to expose a forbidden import when the checker skips early errors.
For options inside a result case, use `signature/payload-permissions` to read the contract of that case and preserve the outer tags in `effect/wrapped-callback`.
Run `--model optionalCaseProducers --mutate` with an outer option and two different case permissions.
Verify a discarded callback and a mapper with a setup call separately.
Run `--model pairedProducers --model inlineMappers --mutate` to compare setup reports with host traces and verify both the mapper and the callback it returns.
In `effect/prove-case`, project the selected case with `case-targets` so a known data case contributes no calls and an unknown target still needs proof.
Run `--model resultBounds --mutate` to check that removing the argument proof exposes a forbidden host call.
Check that an unrelated generic container breaks the chain and a supplied optional argument adds just one outer layer.
Use `--model nestedBounds --mutate` to check imported helpers with inline and aliased permissions.
Keep all other generic arguments on the ordinary annotation path.
For storage, flag possible contracts during symbol collection even when only a later alias spells out the bound.
Run `--model pairedStorage --model optionalResultStorage --mutate` to exercise different permissions on each result case through a mutable alias.
Test an inline field or payload without any bounded aliases so an unrelated declaration cannot turn on storage checks.
Pair named callbacks with equivalent inline lambdas and a setup call to check the deferred positions in `demand/inspect`.
Resolve actual field and payload guarantees with `function/storage-type`.
Unwrap checked aliases without stripping a generic substitution that separates a caller’s bound from a declaration.
Run the storage models in [the verification guide](../../../../../verify/storage.md) and check alias-only programs against both casts and host imports.
A result alias must preserve its fixed permissions through private hole inference.
Run `nullableBounds`, `nullDefaults`, `optionalBounds`, `producers`, `nativeProducers` and `optionalProducers` to compare alias forms with inline bounds.
Check typed local bindings with and without alias contracts so plain arrows keep their original escape diagnostics.
Compare imported permissions by declaration identity even if the host field and import spelling match.

Keep `signature/Effects.slots` local to the checked helper and `calls` relative to its producer.
A returned helper uses the same `proof-inputs` and `RowInput` targets as a checked parameter.
Use `returnedHelpers` to check alias expansion and fresh substitution on the second call.
Run `nullableHelpers` to check the same rows after narrowing a nullable result and to exercise effects on the null path.
Use `optionalHelpers` for consecutive standard options and a nullable payload.
Use `optionBranches` to compare direct and saved matches on both cases.
In `effect/granted-wrapper`, keep constructor choices separate from the declared callback targets.
Use `nestedBranches` to check that merging an unknown outer choice preserves possible inner tags.
Use `nullableBranches` for `Some null`, `Some (non-null h)` and `None`.
Keep the presence of a reference separate from the target list because a non-null helper can have no host effects.
Use `earlyBranches` to check both directions of a guarded return.
Run `propagatedBranches` for `try/option` in a binding or a discarded step.
Build the failure case from the producer’s return type because the operand can carry an unrelated payload.
In `effect/helper-completion`, stop the sequence only if both arms stop or the selected arm stops.
Check for exits inside the guard and test that changing only the producer’s case invalidates imported callers.
Resolve the returned arrow after peeling the wrappers and restore them when displaying its local binders.
Use `helperPropagation` for direct, mapped and fallback errors.
An unknown operand can still supply a mapper that constructs a known helper.
Check that a mapper forwarding an unknown callback cannot invent a bound.
Use `resultBranches` to check a match that passes the same arguments to different helpers.
Find the selected grant by constructor identity even inside options.
For `resultHelpers`, preserve each payload in `effect/Contract` and pass it to `proof-inputs`.
Use the whole result for early exits and the selected arrow for callback positions.
Exercise a helper with three inputs in the error case to catch accidental indexing into the two outer payloads.
For returned choices, check both `demand/returned-inputs` and `effect/joins-returns`.
The first proves which input stays unread and the second lets the target walk account for every exit.
Use `combinedHelpers` to exercise returns in conditions and guards, including a generic wrapper with no fallthrough.
Use `plainHelpers` for returned lambdas without a written row and mutate the invocation of a captured closure to check that its effects still count.
When a captured condition moves outside a lambda in the effect view, check captures in the original lambda and inspect the branch targets at invocation.
Use `capturedHelpers` to check opposite flags with identical callback inputs.
Use `chosenHelpers` for the equivalent choice between lambdas and mutate the branch selected when a callable result returns to its caller.
For `eagerHelpers`, mutate the choice in `collect-targets` and test a return from either operand of `select`.
Evaluate both operands before the flag even when only one of the two lambdas can run.
Use `setupHelpers` to check setup in the original producer separately from its normalized invocation targets.
Only skip nested lambdas when the setup cannot introduce a closure, read a callable local or return early.
Keep enclosing bindings for a returned alias and run `combinedHelpers` to catch a lost binding.
Check the mixed-row revision test after changing which conditions can specialize an unread input.
Branches lifted from one lambda can share parameter tokens even when they read different slots.
Keep the unread parameter check for a selected branch local to the call so the other flag cannot reuse its result.
For an unresolved alternative, pass a dynamic flag as well as both literals so that selecting the known branch cannot mask a missing target.
Compare a named host function with an inline lambda containing the same call, including through a named relay.
Use `demand/outside-row` for checked arrows, including the original parameter of a function that returns it directly under a plain arrow type.
Distinguish callback positions from data and keep the argument’s setup and any other reads in the proof.
Give both the producer and its result an input at position zero and compare the marked binders with `dx type`.
Check an edit that changes only the granted position while the implementation ignores both inputs.
The existing caller still needs a new proof.

For a helper parameter with nested row binders, `function.dx` resolves each name against that helper’s input arrows in `helper-contract`.
Keep the normalized token on the checked helper so a shadowed name cannot become an enclosing function’s permission.
Run the `helperRows` and `genericHelperRows` models to compare named and numeric contracts.
For paired callbacks, preserve the projected case in `signature/accepts-bound`, the abstract argument in `effect/prove` and each `RowInput` target during invocation.
Resolve the case at the standard result beneath any consecutive standard options and preserve the wrappers when removing a local row binder.
Use `caseHelperRows` to compare named and positional permissions and test an imported alias edit with `node tests/check-session.mjs --annotations`.
For mixed result inputs, keep the resolved payload types when normalizing local names in `function/helper-contract`.
In `effect/proof-inputs`, preserve the fixed callback even when the helper omits the named row from its grants.
Use `mixedHelperRows` to check that both spellings produce identical Wasm and the same projected row.
For separate inputs, check the supplied helper against every import allowed by the fixed callback even when the caller passes a local function.
For a result with fixed bounds, build the proof input with `permitted-value` so each case has its own targets.
Use a different permission in each case and compare the written result with an alias under standard options.
Omit one permission on the helper and pass the opposite case to confirm the proof still covers both.
Run the `fixedHelperRows` model and the [revision tests](../../../../../compiler/revision.test.dx) after changing this proof.
Keep bounded receivers private in module replays and export a host-callable entry point.

# Testing the self-hosted compiler

A source checkout with a trusted `lib/dx.wasm` builds the current dX command on demand.
Start with the relevant stage.

For a regression test that imports compiler modules, apply just the test to an archive of the earlier revision and check the failure there.
`./dx test --compiler FILE.wasm` selects the command that builds the test.
The test itself exercises the compiler modules in its source tree.

When replacing a comparison against another compiler, give each case an explicit expected outcome and build the accepted cases.
Compare the test runners’ group lists before and after the change to catch missing coverage.

| Stage | Files under `compiler/` | First check |
| --- | --- | --- |
| Wasm sections, nominal markers, locals and literal data | `binary.dx`, `identity.dx`, `layout.dx` | `./dx test compiler/binary.test.dx` |
| Lowering, reachable calls and text helpers | `emit.dx`, `lookup.dx`, `text-op.dx` | `node tests/signatures.mjs --emit` |
| Checked call snapshots | `call-site.dx`, `body.dx`, `pipeline.dx` | `./dx calls tools/find-files.dx` and `tests/commands.sh type-query` |
| Checked binding snapshots | `binding.dx`, `demand.dx`, `pipeline.dx` | `./dx bindings tools/find-files.dx` and `tests/commands.sh type-query` |
| Position queries | `position.dx`, `symbol.dx`, `lookup.dx` | `./dx test compiler/position.test.dx` |
| Forms and spans | `std/reader.dx`, `range.dx`, `span.dx` | `tests/commands.sh forms-emission source-ranges` |
| Pinned libraries and snapshot verification | `lock.dx`, `manifest.dx`, `library.dx` | `./dx test compiler/lock.test.dx tests/sha256.test.dx` |
| Local library manifests and dependency reports | `manifest.dx`, `library.dx`, `lookup.dx` | `./dx test compiler/manifest.test.dx compiler/library.test.dx` |
| Files, imports, inline namespaces | `module.dx`, `source.dx`, `dependency.dx` | `./dx test compiler/source.test.dx` |
| Names and visibility | `symbol.dx`, `lookup.dx` | `./dx test compiler/symbol.test.dx` |
| Written types, alias expansion and equality | `signature.dx` | `./dx test compiler/signature.test.dx` |
| Checked declaration types | `declaration.dx`, `symbol.dx`, `signature.dx` | `./dx test compiler/signature.test.dx compiler/symbol.test.dx` |
| Function headers, defaults and labeled calls | `function.dx`, `default.dx`, `call.dx`, `body.dx` | `./dx test compiler/signature.test.dx compiler/body.test.dx` |
| Linear memory and host calls | `memory.dx`, `emit.dx`, `binary.dx` | `node tests/signatures.mjs --exports` |
| Continuations and native result vectors | `body.dx`, `layout.dx`, `emit.dx`, `binary.dx` | `node tests/signatures.mjs --continuations --quick` |
| Scalar and SIMD instructions | `body.dx`, `simd.dx`, `emit.dx` | `node tests/signatures.mjs --numeric --quick` |
| Host-access bounds | `function.dx`, `program.dx`, `effect.dx`, `demand.dx` | `./dx test compiler/program.test.dx compiler/position.test.dx` and [callback model](../../../../verify/README.md#host-access-through-callbacks) |
| Local function graph and host imports | `program.dx`, `lookup.dx`, `function.dx` | `./dx test compiler/program.test.dx` |
| Packed objects, trait views and inherited dispatch | `view.dx`, `lookup.dx`, `trait.dx` | `tests/run-wasm.sh trait-objects` |
| Generic bounds, inherited and derived traits | `signature.dx`, `symbol.dx`, `trait.dx`, `derive.dx` | `./dx test compiler/signature.test.dx compiler/body.test.dx` |
| Associated type constraints and dispatch | `signature.dx`, `trait.dx`, `inference.dx`, `body.dx`, `emit.dx` | `node tests/signatures.mjs --associated --quick` |
| Records, enums and spelling suggestions | `record.dx`, `variant.dx`, `default.dx`, `suggestion.dx` | `./dx test compiler/body.test.dx compiler/suggestion.test.dx` |
| Match bindings and exhaustiveness | `pattern.dx`, `match.dx`, `coverage.dx` | `./dx test compiler/coverage.test.dx compiler/diagnostic.test.dx compiler/body.test.dx` |
| Early exits and propagation | `propagation.dx`, `body.dx`, `emit.dx` | `./dx test --filter propagation compiler/body.test.dx` |
| Lambda inputs and delayed bindings | `callback.dx`, `body.dx` | `node tests/signatures.mjs --items` |
| Expressions, scope and generic calls | `body.dx`, `inference.dx`, `array-type.dx` | `./dx test compiler/body.test.dx` |

For [host-access bounds](../../dx/references/language.md#host-access-bounds), inspect the checked operation tree before specialization or emission.
`demand/inspect` visits unused branches and callbacks.
`effect/inspect-body` seeds parameter tokens and `effect/observe` records immutable aliases by binder identity.
Keep the checker’s sets of possible targets separate from the emitter’s single direct callee.
When joining alternatives, retain unknown targets and deduplicate specialized functions so recursive forwarding converges.
Follow the set only when called and compare it independently of branch order in each argument slot.
Collect callback targets from the results of `if`, `match`, `select`, `let` and `do` in `effect/targets`.
Use `effect/completed-condition` for both direct targets and aggregate choices that reach the end of their test.
An early return bypasses the choice, so keep the separate early-exit check in `effect/constant-boolean` when summarizing a whole predicate.
For a known `select`, let `demand/unselected` defer discarded closures while checking every initializer and the condition.
Keep that rule separate from a checked write, which can expose unchecked fields through a retained value.
Keep the independent contract walk over both bodies even when construction has no effects.
Exercise both inputs with `node verify/effect.mjs --model conditionalTargets --mutate` to check selected calls and eager evaluation separately.
Cache arm-local aliases by binder token because the enclosing call is visited before its arguments.
Keep the full traversal for match inputs, guards and discarded expressions even when a helper ignores the callback.
Both `effect/check` and `effect/reports` use `effect/walk`.
Enforcement rejects an uncovered import and remembers the first unresolved call as a fallback diagnostic.
Collection continues after each finding and uses a fresh visit set for the queried root.
Use `TraceCases` to preserve the case of each result callback in reports even when `DisplayRows` shares a row or `WholeSlots` summarizes the parameter.
Include the case in the key before deduplicating shortest paths.
Check new report shapes with `sexp/try-read` because the data grammar requires quoted leaves.
Deduplicate external operations by kind, module and field only for reporting.
Keep declaration identity for enforcement even when two declarations point at the same host field.

The traversal follows the growing queue with a lazy cursor because vector folds capture their initial length.
Resolve bare entries to visible host function declarations in the root’s namespace.
Resolve `(call f)` to a named parameter and seed its slot with `Delegated` only when checking that declaration as a root.
For `(call (get h run))`, use `record/lookup` in the declaring namespace and combine authorized fields into a single record argument for the parameter slot.
Identify a projected callback by binder and the complete sequence of field identities and literal array indices.
Keep report inputs symbolic until `effect/select-field` sees a read or pattern.
When a branch contributes a concrete record, keep it beside the symbolic input and combine only the selected children.
Expanding both sides eagerly enumerates exponentially many paths through a shared tree.
Run the standalone annotation checks on the 40-level tree and `node verify/effect.mjs --model paths --mutate` on swapped child records.
For recursive paths, distinguish a repeated selection site at the same type from two written selections of the same field.
For reports use the querying namespace when inspecting record fields so an imported opaque record stays opaque.
Check both the helper’s abstract report and a concrete caller with `node verify/effect.mjs --model projections --mutate`.
Use `demand/callback-array` to keep demand analysis and effect tracking aligned on immutable callback arrays.
Only defer direct lambda bodies in immutable literals and repeats whose targets the checker can track.
Keep unknown gaps on both sides of explicit array permissions.
A missing concrete element traps, but an ungranted input slot can hold any callback.
Use `node verify/effect.mjs --model indexedGrants --mutate` to check that permission for one slot leaves its neighbors unresolved.
Store each repeat as a single inclusive range and merge branches by walking their sorted endpoints.
Check both endpoints and callback identities when comparing cached arguments.
Run `node verify/effect.mjs --model repeatedCallbacks --mutate` to check invocation separately from setup.
For an array read from a captured record, check the report on the factory, the type of its result and the report on the invoking caller.
A correct set of imports can still be charged to the wrong phase.
Run `node verify/effect.mjs --model indexedInputs --mutate` to compare immediate and deferred calls on direct and nested arrays.
Keep positions distinct in `Elements` when comparing cached inputs and merging branches.
A missing position on one branch traps on that branch.
Represent a callback read from mutable storage as an explicit `Unknown` target so a result merge retains both known imports and unresolved calls.
Check the mixed success and error cases in `compiler/program.test.dx` whenever you extend callback projections.
Run `node verify/effect.mjs --model immutableCallbacks --mutate` to catch missed targets at computed indices.

Keep `effect/capture-key` independent of argument order and use the full equality checks for collisions.
For a collision test, pass the host import directly so an eager check of a lambda body cannot mask an incorrect cache hit.
Run `node verify/effect.mjs --model captureCollisions --mutate` and `node bench/effect.mjs --ignored` after changing this lookup.

For generic array helpers, keep potential callback elements eligible before specialization and check the concrete type when following the read.
Include literal arguments in the factory, named call and local capture cache keys when a known callback array is present.
For a local lambda that captures the array, match the index parameter by binder identity in `demand/indexed-helper`.
Defer only the lambda body and keep setup calls and escaping reads in the ordinary walk.
Use `demand/every-target` for proofs that must hold for every possible callee.
It visits each shared alias once per proof and rejects unknown targets.
When many calls share a target, cache both proof outcomes by binder within one body and keep invocation arguments separate.
Use the `indexed` workload in `node bench/effect.mjs` to catch repeated walks across calls.
Run `node verify/effect.mjs --model indexChoices --model ignoredInputs --mutate` to check both uses.
Use argument slots before entering the callee and binder identity inside it so reordered arguments and shadowing stay distinct.
Run `node verify/effect.mjs --model helperIndices --model lambdaIndices --mutate` to exercise both call caches.
For immutable index copies, check both the backward walk in `demand/record-index` and the forward binding in `effect/learn`.
Returned lambdas use `effect/row-index` to resolve local literals without moving computed expressions into the factory.
Run `node verify/effect.mjs --model indexAliases --model arrayClosures --mutate` for both paths.
Run `node verify/effect.mjs --model safeLookup --mutate` to check two different reads of the same table in one caller.

For returned lambdas, `effect/row-elements` resolves array bindings inside the lambda and leaves captured arrays for the factory scope.
Deduplicate by binder and projected index so a first read cannot hide a different slot.
Keep the index expression's calls in `row-calls` and carry only the literal index or a placeholder for a computed index into the factory.
Check both `effects make` and the caller's report because an eager fallback can charge the correct import to the wrong operation.
For computed record receivers, `row-field` follows local copies and keeps only the selected path after `row-calls` has collected receiver effects.
Run the `computedReceivers` model with `--mutate` to check discards and repeated invocations.
Keep a harmless call in the mutation witness so removing the selected field cannot empty the target union and trigger conservative traversal.

Use `effect/field-callback` for both field grants and report inputs.
Keep a result field’s two alternatives separate when joining it with a concrete record and include its case when comparing projected targets.
Use `effect/case-grant` to leave the ungranted alternative reachable with an unknown target.
Only a complementary grant can fill that target.
Use `function/call-dependency` to resolve direct and returned grants and `effect/grant-dependency` to check them.
Keep `signature/Step` paths in reverse order for `effect/read-input` and replay them against the current arguments in `effect/result-targets`.
Use `--model delayedFields --mutate` to check the selected field, case and deferred host calls.
Use `effect/captured-path` before moving a field read across a lambda boundary in the effect view.
Preserve the receiver’s local bindings and keep invocations on mutable paths or computed receivers conservative.
Run `--model inferredFields --mutate` to compare with explicit contracts and catch loss of field identity.
Run `--model caseCalls --mutate` to compare both bounds with equivalent named rows.
Use `--model resultFieldCases --mutate` to check that widening one grant to the whole field exposes a forbidden call.
Run `--model resultFieldPaths --mutate` for record patterns, direct reads and nested field paths.
Use `default/row-leaf` to find a closure or native callback under consecutive standard options and a possible `Nullable`.
Use `default/row-payload` for row inference and keep `default/payload` specific to standard options.
Keep the tag in `effect/tagged-option` when a present null and an absent option have identical callback targets.
Test both a known `Some null` and the `None` fallback before changing this representation.
Run `node verify/effect.mjs --model nullableRows --model nullableCalls --mutate` for shared and concrete targets.
For a nullable data input, check its non-null payload with `signature/row-value` or `function/row-data` before using the data proof.
Run `node verify/effect.mjs --model nullableDataRows --mutate` for null and present data through generic helpers.
For a result beneath those options, `function/option-result` recognizes one or both callback cases.
Use `function/row-callback` on the result leaf to check both signatures and `effect/result-input` to restore the abstract option cases.
Keep the selected tag through `effect/optional-result-targets` for immediate and delayed substitution.
Keep concrete arguments as nested case summaries so `None` and the data case stay distinct.
Pass a delegated row through each `Some` pattern and then through the matching result case.
Mark the callback inside the result first and use `default/with-row-leaf` to restore the options in type queries.
Keep optional argument insertion on `default/payload` because it supplies exactly one layer.
Run the `nestedOptions` model to compare declared and inferred rows across imports.
Use `omittedResultRows` to check that synthesized `Present` and `Absent` preserve the cases of explicit option constructors.
For a declared return bound, `effect/result-targets` follows the stored options through `optional-result-targets`.
Only a complete option summary without `Some` establishes absence.
Use the `delayedResultRows` model to compare invocation and discard with and without declared bounds.
Keep eligibility for moving a nested match with absent or literal guards in the effect view separate from selecting a single arm.
A `Some` tag cannot by itself settle a nested `Ok` pattern, so keep `by-tag` strict.
Use `arm-outcome` to distinguish a definite mismatch from a possible match and a certain selection.
Use `constant-boolean` to recognize a true result after setup without dropping calls made by the guard.
Run `setupGuards` with `--mutate` to check that an unknown result keeps the fallback reachable.
A computed false guard can still call the host, so replace only the body in the effect view.
Run `rejectedGuards` to check the guard’s calls, the fallback and the continuation.
Use `literalGuards` to compare nested guard selection at direct calls, closure construction and invocation.
Use `unknownGuards` to compare both input values when no subject summary selects a single arm.
Check every source arm before pruning so the type checker still enforces restrictions on unreachable bodies.
Inspect imports on a command when testing tree shaking because a library retains all its declared imports.
Apply `reachable-arms` before `guarded-match` separates early returns from continuing arms.
Keep the original arm array and source index in `Projected` so that a moved return cannot hide a possible continuation.
Use `catchAllGuards` to check that neither tag selection nor a catch-all hides the continuation.
Check the callback targets and the ordinary effect walk together with `nestedFallbackRows`.
Use `nestedEnumArms` to check source order and payload positions across user-defined constructors.
Use `recordArms` to check immutable field identity across reordered initializers and competing alternatives.
Run `./dx test --filter "nested record" compiler/program.test.dx` for stale mutable fields, guards and unknown inputs.
Look up each refutable child by its declared slot because scalar payloads can be missing from a summary.
When comparing an imported call path, include the namespace as displayed from the caller.
When widening accepted callback shapes, run both full test files above before bootstrapping.
Filtering on `host effects` misses rejection tests named for specific row forms.
Keep this check separate from target tracking, which also follows generic slots that might specialize to functions.
When following calls, pass the actual argument targets through the ordinary slots.
Compare delegated targets by binder identity and never reuse their proof for a concrete or unknown target.
Keep annotation references available to type and definition queries without adding edges to the emitter.

Keep fixed imports and callback slots together in the optional `signature/Effects` record.
Avoid allocating an empty array on every ordinary type.
When changing a frequently allocated compiler record, compare old and new commands rebuilding identical sources under the same runtime and check output bytes.

For a parameter with nonempty `signature/Effects.slots`, keep the two checks separate.
At the argument site prove the helper against its fixed imports with a trusted callback in each listed slot.
Leave unlisted callback inputs unknown, even if a concrete caller happens to pass a host-independent function.
In the receiver dispatch each `RowInput` using the original parameter position, including scalar inputs in the numbering.
Preserve the slot when deduplicating targets and treat a missing callback as unknown.
Use `signature/effect-labels` for diagnostics and type queries.
Use `function/check-inputs` for both arguments and aliases.
Compare each direct input with `signature/accepts-bound` and reverse the direction at every nested input.
A typed receiver alias enters the comparison one input deeper.
Check resolved input types in `signature/receiver` because a name can hide several arrows.
Keep imported permission identities and anchor cross-file alias errors at the local annotation.
Use `mixedForwardRows` to compare inline and named contracts.
For a mutation test, change the dispatch path for the argument shape under test and require a reachable host call.
Use `body/check-helper` to prevent a restricted reference from escaping.
Use `body/check-forwarder` at invocation to check every possible source of a forwarder, including ordinary functions without restrictions.
A joined type alone can hide an unsafe alternative.
Exercise both checks through `relayRows` and the nested diagnostics in `tests/check-session.mjs`.
Keep the bounded inputs in the same positions and check each alias against its immediate source.
Check imported diagnostic paths using the spelling visible from the root of the query.
Run the `slotRows` mutation to verify that confusing two input positions enables a forbidden host call.
A bound with no fixed imports can still depend on its callback.
Run the `helperRows` model with `--mutate` to check that skipping the argument proof lets a forbidden import execute.
Use a private receiver and a public scalar entry point for Wasm replays because a raw Wasm caller cannot supply proof of a helper contract.

Allow type variables in value positions when validating a written helper row in `function/row-slots`.
Use `signature/row-value` for the built-in types permitted in callback rows.
Use `function/row-data` with the declaring context to check concrete records, enums and declared arrays in written and inferred rows.
Use `record/layout-fields` to inspect the single element slot of a declared array and keep the immutability check on record fields.
Run `node verify/effect.mjs --model declaredArrayRows --mutate` for imported mutable, immutable and packed arrays.
Keep the visited set local to one data proof.
An exact back edge discharges only that child and the enclosing proof still has to check every sibling.
Exercise both case orders, including a callback after the recursive edge and a different specialization of the same declaration.
When inspecting fields or case payloads for this proof, pass `:data-only true` so an alias stored inside its own input type cannot re-enter contract validation.
Exercise recursive aliases with the aggregate contract tests and run `aggregateRows` with `--mutate` for calls through imported and inline helpers.
Check the resolved built-in identity because a name alone cannot prove that a value excludes callbacks.
When extending the list, test written contracts, specialized type queries, unused callbacks and returned closures.
Review `effect/row-calls` separately when adding a value type.
Only admit operations whose host effects come from their children or a recorded call.
For example, SIMD arithmetic qualifies but a vector load can access imported memory.
Run `packedRows` and `numericRows` with `--mutate` to compare substitution against traversal on imported transforms.
Run `genericHelperRows` to compare specializations and replay an indirect host call through a generic result.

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

When proving a callback input unused, follow every target and check the exact parameter token in the complete body.
Use `function/helper-candidate` only to schedule analysis.
Check the specialized helper shape in `demand/helper-uses` once per call before testing individual slots.
Pass the captured scope’s declaration context to `function/row-helper` so an indirect invocation cannot change which fields are visible.
Run the `unusedData` model for aggregate input and result types.
For a named function, use the checked view in `effect/input-use` before applying any restrictions on factory results.
An early return can rule out a factory summary while leaving an unused parameter provably unread.
Run the `namedInputs` model and the standalone annotation session to check that a dependency body edit invalidates the proof.
Keep proofs within one body and key them by target identity and parameter slot.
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

For an optional callback row, keep the named token on the payload and resolve the wrapper by standard option identity.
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
For options inside a result case, use `signature/payload-permissions` to read the contract of that case and preserve the outer tags in `effect/tagged-option`.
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
Run the storage models in [the verification guide](../../../../verify/README.md) and check alias-only programs against both casts and host imports.
A result alias must preserve its fixed permissions through private hole inference and reject positional helper rows.
Run `nullableBounds`, `optionalBounds`, `producers`, `nativeProducers` and `optionalProducers` to compare alias forms with inline bounds.
Check typed local bindings with and without alias contracts so plain arrows keep their original escape diagnostics.
Compare imported permissions by declaration identity even if the host field and import spelling match.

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
Run the `fixedHelperRows` model and the [revision tests](../../../../compiler/revision.test.dx) after changing this proof.
Keep bounded receivers private in module replays and export a host-callable entry point.

For named host rows, follow `function/named-slots` from the written input tokens to `effect/authorize-row` on the enclosing bound or `result-slots` on a returned callback.
Keep every slot for checking but render each written row only once in diagnostics.
Preserve the case tag on `signature/Dependency` through both `effect/grant-binding` and `effect/result-targets`.
Run `returnedCases` alongside `distinctRows` and generate valid replay permissions at the output position because the input binder can have identical text.
Use the `resultRows` model to compare named and individual result dependencies through construction and invocation.
Keep a row parameter unrestricted so an unknown callback never gains a proof of host independence.
Resolve the name to all matching callback slots within the declaration and substitute the actual arguments separately at each call.
Run `node verify/effect.mjs --adapter ADAPTER.wasm --model namedRows --mutate` to check permissions, inferred types and byte identity with and without row substitution.
For a focused mutation check with a command you already built, pass `--compiler COMMAND.wasm` and let the verifier build the adapter once.
Keep bootstrap builds on the checkout’s compiler entry points so temporary paths do not bypass the compiler heap settings.
Run the full mutation suite in one process so that models making identical edits can share the compiler build.
When changing this build path, compare the adapter bytes against fresh builds and check the emitted counterexample for every model.

Infer construction and invocation in separate scopes and test that a single unresolved exit suppresses the inferred result row.
For a returned forwarding lambda, compare the checked argument slots and parameter tokens before treating the target as the result.
For ordinary calls, use the same complete case summary for payload projection and arm selection.
Keep the subject in the invocation walk and check written callback contracts on all arms.
A cached row can overstate the requirements of a known case, so compare specialized queries with substitution disabled using `node verify/effect.mjs --model caseMappers --mutate`.

For a deferred match, preserve each pattern around its target and check the subject against the lambda parameters by token identity.
Preserve captured copies around the match in the effect view and leave copies of invocation arguments inside the lambda.
Run `node verify/effect.mjs --model capturedEnums --model enumParameters` to test both paths with identical payload types.
Use `capturedResults` to compare eager setup with zero, one and two invocations.

Inspect a forwarding helper through `effect/body-entry` to avoid recursively normalizing its body.
Use `effect/forwarding-op` to resolve local copies in evaluation order before comparing slots.
Check every initializer, including unread ones, because resolving only the final callee can hide a host call.
Check binder identities against `Argument.slot` at each call with `effect/forwards-inputs`.
The argument array preserves evaluation order, so a labeled argument can occur at a different index.
Mark a pending chain before following its next call and keep the cache local to the checked bodies.
Run `node verify/effect.mjs --model deferredHelpers --mutate` for execution and `node tests/check-session.mjs --compiler FILE.wasm --annotations` for edits that change only the helper body.
Use `capturedEnums` to check that the selected tag and payload slot determine the deferred callback.
Use `enumParameters` to check repeated invocations of one returned lambda.
Use `delayedEnumArms` and `dispatchedEnumArms` for nested constructors on captures and invocation parameters respectively.
When testing an unknown callback, grant any known fallback import so that its diagnostic cannot mask the unresolved call.
When testing a cache that might incorrectly merge visits, put a harmless call on both sides of the effectful call so either traversal order exposes the error.
Follow only result positions when rewriting the effect view.
When all paths return explicitly, check both the displayed row and invocation through a local alias.
The outer expression can have the exit type even though the factory returns a callback.
Use `:nested false` when scanning for exits that bypass the current result.
Test a nested return with an expected host path and a pure counterpart so an unresolved call cannot pass as a correct rejection.
Keep all setup expressions in the effect pass and leave the emitted lambda intact.
Preserve the original record constructor when it has no early return.
The stored lambda accounts for captured inputs while the checker decides which arguments it can defer.
Run `node verify/effect.mjs --model factories --model wrappers --model recordExits --mutate` and the stored lambda cases in `compiler/program.test.dx` after changing this analysis.
For a match with early exits, join the continuing values before analyzing the suffix.
Test successive multi-arm choices to catch accidental expansion of every possible path.
Compare host call counts for both inputs to distinguish strict `select` from conditional setup in `if` and `match`.
Test the same consumer with a substituted argument and with two swapped callbacks.
When summarizing a returned closure as a union of targets, prove that intermediate results cannot carry callbacks and preserve every higher-order argument slot.
Use runtime call counts and return values to test repeated calls because a row records only distinct effects.
Check that unsupported operations keep the entire original body available for conservative inspection.
Collect bindings before following called aliases because demand inspection can reach a body before its initializers.
Use declaration token identity to distinguish shadowing and visit each shared alias once per closure.
Test an unused callback alias separately from an unread initializer that invokes the callback.
Before substituting a saved closure in the effect view, check all uses of its aliases in reverse binding order.
Test a direct call during setup separately from an escape through another alias.
Compare an unused copy of a callback with the same copy stored in a mutable field.
For saved choices, split early returns before simplifying the continuing arms so a later call cannot reach an early result.
When lifting an initializer’s setup into the enclosing sequence, compute the guard scan bounds from the rewritten sequence.
Exercise an early return before the saved lambda with both branches selected.
For propagation, follow the successful operand separately from the mapper or fallback.
Count calls before and after propagation on both paths and test a discarded result with an eager callback call.
Compare native and closure call rows with their returned invocation rows.
Keep the original checked body when a transformation depends on type arguments.
Use the same specialization for the effect walk, factory eligibility and type queries.
Test scalar and callback errors in both orders and execute an early failure that invokes the error payload.
For an unmapped `try/result`, merge only the operand’s `Err` slots into the enclosing result under its specialized type.
When deferring a mapper to a helper, use the same eligibility check for binding the argument and skipping the eager visit.
Track each forwarded argument by declaration and checked slot and specialize the next call with the current bindings.
A cycle can reuse a visit with the same type arguments but cannot prove that a mapper exists.
Count all reads through local copies and retain the eager walk when any read can escape.
Check captured inputs with `caseMappers` and edit the imported matching arm in a live checker session.
Test a helper that calls its mapper and also returns it.

For returned enum cases, match the exact constructor skipped by `demand/inspect` with the argument array in `effect/payloads`.
Keep option callbacks and result propagation on their dedicated paths.
Check that discarded closures leave setup effects intact and recursive captures widen to unknown.
Count an unchanged argument or its immutable alias in an unchecked payload as one stored read.
Keep direct calls and ordinary forwarding distinct from storage when a helper contains no lambdas.
Use `delayedPayloads` to compare independent slots and repeated calls.

Use the same reachable arms for host calls and returned values.
A known nonempty list cannot return itself through the empty branch of `list/tail`.
Share an existing case of the same specialized type during finite construction.
Keep a symbolic enum parameter as a leaf until the call supplies its value.
A finite fold can share a concrete accumulator of the same specialization through that substitution.
On a widened recursive path, preserve repeated edges only when they were already concrete before substitution.
On recursive calls retain at most one repeated case with direct callbacks.
Use case depth only to reject unequal shapes and test equal depths with different leaves through shared branches.
Keep visit keys independent of argument order and compare the full callback slots within a bucket.
Use the recursive chain in `tests/commands.sh --compiler FILE.wasm script` to catch repeated scans of every suffix.
Run the `listTails`, `arms` and `caseMappers` models together after changing branch selection.

For recursive traversals distinguish a directly invoked step from forwarding alone.
Require a tag match without guards, a data result for the step and the same declaration, specialization and callback slot on each recursive edge.
The traversal may return input elements because every use of the step is a call or a forward to itself.
For a captured transform, count direct calls in the step without entering nested lambdas and compare them with all non-copy reads in the enclosing helper.
Require the enclosing helper to return data and follow each forwarded slot to a proven consumer.
Keep the storage proof restricted to the exact returned expression even when a call or primitive consumes a traversal result.
Check the actual argument at each invocation and keep unknown tails conservative.
Use `listFolds` and `listPredicates` to verify call order, forwarded predicates and short circuits.

When a callback result selects an aggregate, separate the value it returns from the effects of invoking it.
For a constant predicate require a reachable final literal, exclude earlier exits and check that every target agrees.
Keep both the result and the permitted calls in `CheckedHelper` when forwarding a checked callback.
Use `listFilter` with `--mutate` to test invocation before and after filtering.

For searches and folds track the matched parameter by binder identity.
On a repeated declaration at the same matched type, require an existing payload of the previous complete match subject.
Compare child identity so a new constructor of the same type cannot count as progress.
A nested fold can instead descend to a direct type argument of the previous subject after expanding aliases.
This lets an inner fold consume a newly constructed group without permitting polymorphic growth.
For a lambda forwarding enum parameters to a named helper, map each callee slot to its source binder and specialize the helper at the actual call.
Keep evaluation of setup effects separate from the returned value.
Run `listConcat` with `--mutate` to check reordered arguments against a host call.
After replacing a library fold with direct traversal, rerun the matching model with `--mutate` and keep an explicit inline fold when its callback mapping is under test.
Construct the input independently so the mutation cannot change the group order before reaching the step.
Restore the previous subject when returning to the caller.
A growing accumulator cannot justify another step or prevent descent through the shrinking input.
Run `listReverse` and `listSearch` with `optional`, `nestedOptions` and `optionalRows` after changing this rule.

For a count guard before a structural match, retain the matched input even on the final call.
Keep derived countdown values inside return summaries and include them in the summary cache key.
The general effect work queue must stay finite, so only forward existing literal indices there.
Run `node verify/effect.mjs --model listSlices --mutate` and check that the changed guard admits an executed host call.

For returned records, pair the exact constructor skipped by `demand/inspect` with the captured targets built by `effect/fields`.
Compare non-copy reads inside the stored lambda with non-copy reads across the entire factory.
Subtract immutable copies on both sides so an inner copy cannot hide an eager call.
Preserve the lexical capture in factory summaries even when ordinary invocation analysis already inspected the binding.
Follow a single forwarded argument by checked slot only when its call supplies the result.
Use `savedPulls` for aliases, shadowing, reordered generic calls and setup effects.
For a nested capture, compare non-copy reads in the argument lambda with those of the entire factory.
Follow the receiving slot until its storage is proved and reject a cycle without a storage site.
Use `nestedPulls` to compare binary step arguments across interleaved streams.
Query construction independently when a pull and setup can reach the same import along equally short paths.
Change an imported factory in a live checker session to verify that a setup call invalidates the original pure bound.
Check recursion through direct field calls as well as named helpers because a closure can create a fresh environment without adding a named call to the path.
Run `node verify/effect.mjs --model lazyPulls --mutate` to compare checker paths with Wasm calls.

Distinguish a callback passed through unchanged from a factory whose result supplies a callback.
When specializing a final match by enum case, first check that the tag alone determines the arm.
Keep payload slots separate from ordinary parameters and populate each arm in its own scope before computing the fallback.
Test a guard that can reject a known tag and isolate a setup effect by making every returned callback pure.
In the effect view, use the original arm order to select both returns and continuing values.
Keep sequential calls distinct from ordinary alternatives so a wildcard cannot hide a later call.
When testing narrowed bindings, start with three possible constructors and handle one before an overlapping alternative.
Run `node verify/effect.mjs --model remainingCases --mutate` to catch a dropped callback even when the remaining set is smaller than the original.
When trimming unreachable arms, run `node verify/effect.mjs --model armPrefixes --model splitArms --model catchAllGuards --model resultSequences --mutate` to check both cases.

When a lambda forwards part of an argument, identify the parameter by its binder and slot and replay the selected fields at the call site.
Check the same saved lambda with reversed inputs in both call orders.
Exercise a mutable intermediate field and recheck the recursion guard after substitution because the argument can introduce new nested types.

When transforming nested callback summaries, cache each child by object identity within one transformation.
Check both a shared child repeated at every level and independent children of the same type carrying different targets.
Reuse across calls can substitute the wrong argument.

Compare returned records by field identity, including when two lambdas pass the same callback through different fields.
Test both call orders and a write through an alias alongside an unchanged immutable sibling.
When a transformation runs twice, introduce test mutations at the original constructor so applying a swap twice cannot cancel the fault.
For a lambda returning an enum, compare case identities and payload positions before sharing a summary.
Use a user-defined enum with two different callbacks in one case to catch accidental reordering.
Keep symbolic parameter slots scoped to their declaring lambda and reject recursively growing summaries.
For a saved mapper, classify all alias reads before deferring its initializer.
Test escape by adding a single stored alias to an otherwise accepted program.
Calling the stored value through an unknown lookup can cause an independent rejection and mask an escape bug.
Pass an error mapper the same slot in the effect walk and in result analysis.
Schedule a direct mapper lambda once with its argument and lexical scope.
Skip the duplicate unbound visit only during effect analysis.
Check the inferred row and both the factory and caller reports with a shadowed parameter.
When a mapper lacks a summary, keep an explicit unknown for a callable error so a sibling failure can still contribute a named target.
Check the full report for both findings as well as the rejection.
Test with a host callback in the discarded intermediate success and distinct callbacks at multiple failure sites.
Use the function’s checked body context to inspect specialized enum cases for both optional callback inputs and result errors.
Test a dependency edit that adds an unused callback-bearing case and then removes it.
For callback results inside `result/T`, recognize the standard declaration through `propagation/parts` and project the callback case from the enum summary.
Keep the success projection for the value unwrapped by `try/result`.
Merge early failures from `try/result` and `try/option :error` into the returned error before reporting a row.
Test a plain data error with a host call in the caller’s error arm or guard, even when only success carries a callback.
Run `node verify/effect.mjs --model dataFailures --mutate` to check both the allowed path and the missed call when the error is dropped.
For nested propagation, test an all-success chain and a failure at each layer separately.
When deferring a fallback, use the same checked expression for the construction walk and the returned target.
Match the original expression by identity so a nested lambda keeps its own return destination.
For a propagated result, pass the projected operand to both the mapper and the construction walk.
Check that the specialized success payload is data before deferring a lambda because the enclosing body can immediately invoke an unwrapped callback.
Follow local fallback aliases only in the eligible factory body.
Check a direct call before propagation separately from invoking the returned payload.
Distinguish an absent callback case from an unknown slot and check a user enum with the same case names.
When a program test traps before checking source, verify that its in-memory loader supplies every imported namespace.
For optional callback results, keep the wrapper in the checked effect view and attach the displayed row to the payload.
Test a known, unknown and absent payload separately.
Compare inferred and explicitly bounded versions for identical emitted bytes.
For inferred host rows, use `effect/infer-rows` on the checked root and keep declaration identities until rendering in the caller’s namespace.
Use binder identity to map a delegated target to its parameter slot.
For a result with two callbacks, query inference uses a separate `CaseInput` per payload unless both bind the same explicit name.
Test unannotated inputs separately from a shared name and a whole-slot permission with `pairedRows`.
Keep the case tags in display rows and leave reusable schemes conservative at the whole-parameter level.
Check that removing row substitution preserves type replies as well as host-access decisions with `node verify/effect.mjs --model distinctRows --mutate`.
Suppress partial rows when a call is unresolved or involves an unsupported dependency.
When changing the display traversal, count lazy body resolutions after the first unknown call and check that an effects report still follows later imports.
Compare construction and result rows independently.
Test the declaration, initializer, binding and call separately.
Ordinary aliases survive in the typed body while declaration aliases can disappear during checking.
Keep the latter’s selected arrow on `symbol/Cursor` and preserve stricter bounds on the alias itself.
Run the [position tests](../../../../compiler/position.test.dx) and the annotation session after edits.
Use `node verify/effect.mjs --compiler FILE.wasm --model forwarding` for recursive row dependencies.
Use `node verify/effect.mjs --adapter ADAPTER.wasm --model substitutions --mutate` to compare the row proof with the concrete traversal.
Cache only abstract rows and substitute arguments separately at every call.
Carry the type arguments from `body/Op.Function` through local references and seed the root instance with them when inferring a call-site row.
Use `signature/same-types` on ordered arguments when looking up a cached row, including an unresolved result.
A trait can select different imports for two specializations with identical arrows.
Run `--model genericRows --mutate` and the annotation session to check same-pass reuse and invalidation after dependency edits.
For open rows, resolve a delegated binder against the root inputs and merge its caller slot without substituting it again.
Build callee summaries with composition disabled so recursion stays inside the existing work queue.
Check `--model openRows --mutate` for reversed labels, repeated binders and mixed fixed and forwarded arguments.
Use labels on direct calls and positional arguments on local closure aliases.
Join target rows only for invoked slots and fall back to traversal when any alternative is unknown.
Return a single target’s row directly to avoid building a temporary union.
Run `--model rowChoices --mutate` to check both branch orders and eager evaluation.
Fall back to traversal for unknown dependencies, unsupported signatures and any failed subset check.
When multiple forbidden calls are equally close, accept any shortest path in the independent model and compare the exact diagnostic against the concrete checker.
Use explicit `runs` entries for replay cases with more than one host counter.
Run `tests/commands.sh --compiler FILE.wasm type-query` before full integration when changing displayed types.
Run `node tests/editor.mjs ADAPTER.wasm FILE.wasm` alongside it to check exact signatures after generic specialization and dependency edits.
For callback rows, compare an ignored callback, a fixed import and an unresolved invocation separately.
Only the first of these three should show an empty row on the outer arrow.
For a deliberate difference, assert both complete answers at the affected position and keep exact comparisons elsewhere.

Run `node tests/check-session.mjs --compiler FILE.wasm --annotations` after editing the host-access guide.
It checks every dX block containing `:effects [` in the language guide, including examples without named tests.

Run `effect/contracts` at `program/check-definition` so test bodies and lazily loaded functions receive the same checks.
Use `resolve-body` within an argument proof to avoid starting the same proof recursively.
Keep callback invocation separate from the caller’s permission set and the cost of evaluating the argument.
For captured lambdas, queue each body with its defining scope once per proof.
The same source expression can capture different targets and repeated calls to the same closure can otherwise cause exponential work.
Run `node verify/effect.mjs --model contracts --mutate` and the standalone annotation session after changes.
When allowing a new use of a constrained helper, verify that no unchecked caller can supply an ordinary callback through a native reference, trait or export.

Resolve host names in the declaring namespace and retain declaration identities on `signature/Type` through substitution.
Render those identities in the caller’s namespace and test with a same-spelling import that points to the same host field.
An absent bound permits arbitrary host access while an empty bound forbids it.
Seed an abstract callback with its permissions and retain narrower known targets at concrete calls.
Run `node verify/effect.mjs --model permissions --mutate` after changing this distinction.
For native callbacks, run `node verify/effect.mjs --model native --mutate` and exercise `ref/values` with more than one result.
When widening a typed reference, keep the operand’s exact type for emission and expose the widened type to later checks.
Test an erased argument, a typed local and a constant initializer because they share the ascription path.

For a direct `throw`, match the declaration of the caught tag and map each payload position to the handler binder at the same index.
The final `catch/ref` binder holds the exception.
Check every operand before using a known callback because evaluating another argument could throw the same tag first.
Check every enum payload and record initializer for the same reason, including omitted or supplied option fields, mutable fields and fields the handler ignores.
Bind the known value of the entire operand so handler patterns project immutable fields just like local patterns.
For an operand that reads a field, check the entire receiver, including initializers for unselected fields.
For an array read, check both the receiver and index and visit every literal or repetition input.
Keep the [delivery models](../../../../verify/delivery.dx) independent of compiler internals.
Run `./dx test verify/delivery.test.dx` for distinct sources, report counts and witness inputs before the corresponding mutation checks.
Run `node verify/effect.mjs --model indexedThrows --model initializedThrows --mutate` for earlier deliveries during array reads.
Run `node verify/effect.mjs --model projectedThrows --mutate` to exercise a throw from the receiver of an ignored slot.
Run `node verify/effect.mjs --model caughtCallbacks --model caughtRecords --model caughtCases --model caughtOptionFields --mutate` and the caught callback tests in `compiler/pipeline.test.dx` after changing this rule.
Use a separate ignored operand for the earlier throw so an unknown result from a computed callback cannot mask a broken guard.

For `if` or `select` inside a throw operand, merge the two possible values and check all three expressions for earlier throws.
Exercise both losing operands of the eager choice with `node verify/effect.mjs --model choiceThrows --model leftThrows --model rightThrows --mutate`.
After widening the supported payload expressions, test deeply nested choices through both the delivery check and callback resolution.
Run `./dx test --filter 'deep callback choices' compiler/pipeline.test.dx` and keep the target unions in their original order.

For a protected `if`, check every predicate and completing branch before trusting a visible throw.
Combine possible arguments at each position for each local tag before binding the handler pattern.
Discard all collected deliveries if another operand or branch could throw an unknown payload.
Distinct imported tags can alias at runtime, so inspect the effect report for unresolved calls even if the bound already fails on a tag import.
Run `node verify/effect.mjs --model taggedThrows --mutate` for mixed arities and `tests/run-wasm.sh exceptions` for shared imported tags.
Run `node verify/effect.mjs --model conditionalThrows --model interruptedThrows --mutate` for both delivered and interrupted payloads.
For a protected `match`, check its input and every guard before collecting deliveries.
Bind the pattern variables before resolving a payload from an arm.
Run `node verify/effect.mjs --model matchedThrows --model throwingSubjects --model throwingGuards --mutate` and check the guarded match tests in `compiler/pipeline.test.dx`.

Include every reachable initializer and discarded step when collecting throws in a protected `let` or `do`.
A `do` retains checked steps after the first definite exit, even though the handler cannot see their throws.
Run `node verify/effect.mjs --model bindingThrows --model sequenceThrows --mutate` to compare a visible earlier throw with a call that can hide one.

For a callback or aggregate returned by `try`, combine normal completion and all completing handlers.
Check both direct and saved results with `node verify/effect.mjs --model tryResults --model tryAggregates --mutate`.
Check that explicit returns, throws and rethrows contribute no fallthrough target.
Use `--model tryResults --model matches --mutate` to verify that each mutation changes the intended set of arms.

Resolve `(call f)` on a callback result in the enclosing function’s parameter list.
Give the result proof its own scope so these grants cannot discharge obligations on fields or arguments.
Carry each actual dependency as an effect only.
Never forward the consumer’s arguments into it or infer the actual return value from its target.
Run `resultRows` and `resultIdentity` with `--mutate` to check both errors against executable host calls.

For a bounded closure or native callback result, inspect explicit returns with `demand/inspect` and `:nested false` to respect lambda return destinations.
Keep the delayed capture cache separate from eager inference and test recursive producers that wrap their previous callback in a fresh lambda.
Run `node verify/effect.mjs --model producers --mutate` to check the producer without relying on a consumer.
Use `--model nativeProducers --mutate` for typed reference results and keep the multi-result execution check in the self-host suite.

Use `--model optionalProducers --mutate` for results inside one standard option.
Check both the direct return and the early exit because they reach the proof separately.

For checked fields, collect obligations from both `New` and `With` before pruning unused code.
Use `demand/value-steps` to carry a delayed position through a checked write or return.
During invocation analysis a false visit flag follows only the supplied value through wrappers and branch results.
Visit conditions, subjects, guards, binding initializers and earlier sequence elements normally.
Keep every lambda body visible to the independent storage proof even if nobody reads the field.
Run `--model storageSetup --mutate` to check the inferred imports and expose a skipped guard.
When a pattern lacks a summary for its container, descend far enough to recover declared bounds on nested fields.
Check the corresponding Wasm boundaries through `reference/guarded` including imported opaque records and enum payloads.
Run `node verify/effect.mjs --model fieldBounds --mutate` and compare captured construction with invocation in the self-host suite.
Use `symbol/storage-bound` to detect possible clauses before imports resolve and `function/checked-alias` to verify the standard result identity later.
Pass every checked field read and payload projection through `effect/stored-permission` so the result tag survives early propagation.
Run the `resultFields`, `resultWrites` and `resultPayloads` models for imported storage.
When comparing Wasm bytes across aliases, hold the nominal type declaration fixed because its identity contributes to the emitted type group.
Resolve presence with the same checks as parameters and read the field bound through `signature/permissions`.
Exercise both implicit `Present` and explicit `Some` when deferring stored lambdas.
Run `node verify/effect.mjs --model optionalFields --mutate` for named, positional and copy forms.

For mutable fields, check the annotation after both `mut` and the field name in the symbol index.
Mark the enclosing function for contract checking even if its only obligation is a `Set` on a parameter.
Use the same field proof for construction, copies and assignment.
Keep the receiver eager and use the declared bound on reads because the initializer can be stale.
Run `node verify/effect.mjs --model fieldWrites --mutate` for bounded writes and keep the `mutable` model for unbounded links.

Use `signature/permissions` to read a parameter or result bound and keep the annotation on the callback itself for rendering.
Run `node verify/effect.mjs --model optionalBounds --mutate` to cover direct payloads, explicit options and absent defaults.
Validate the resolved presence on declarations and aliases because omitted arguments bypass the proof for supplied values.
Keep the selected callback requirement on `body/Argument` because aliases of one declaration can restrict different slots.
Collect obligations during the demand walk and check them by source position because the traversal can visit later arguments first.
Use `node verify/effect.mjs --model aliases --mutate` to exercise both call orders and compare the selected parameter with the diagnostic.
Record links and types for declaration aliases before lowering since these bindings need no runtime value.
Use the 4,000-link import edit in the annotation session to check stack depth and invalidation.

Only grant permission to pass a constrained helper at a checked argument position.
A type hint can flow through inference or a cast and does not identify the eventual caller.
Propagate the receiving slot only to result arms and keep it on retries after sibling inference.
For bindings and sequences, pass it through the final expression only.
An initializer returned by name can still be used by later bindings before the result is consumed.
Use `node verify/effect.mjs --model selection --mutate` to catch a lost target and run both outcomes.
When adding a callback producer, check direct targets, aggregate fields and named factory results together.
Use `node verify/effect.mjs --model eager --mutate` to distinguish constructing a value from calling it.
Compare requirements slot by slot before ordinary type equality erases them.
Use `node verify/effect.mjs --model higher --mutate` to check indirect calls and captured helpers.

Share checked bodies across roots, but share visits only for the same set of resolved imports.
Exercise two bounds of equal size that allow different imports after a common helper has passed under a wider bound.
A failure ends the pass before another root can use a partially checked result.
Reuse a visit only when the function, concrete type arguments and known callback bindings including their type arguments match.
Substitute type arguments at the call site and check expanding recursion before following a new specialization.
Run `node verify/effect.mjs --mutate` to check the visit key against the recursive and derived-method models.
Match arguments by resolved slot because source order changes with labels.
Use `node verify/effect.mjs --model forwarding --mutate` to isolate changes to slot matching.
A recursive call can carry the same set of targets in different slots even when both calls write the labels in the same order.
For an optional callback, keep an empty target list for known absence and `Unknown` for a value whose origin cannot be resolved.
Use `default/payload` to recognize the standard option through aliases.
Handle both implicit `Present` and `Absent` arguments and explicit `Variant` nodes.
Learn the `Some` binder before inspecting a guard or a match used as a callback argument.
Use `node verify/effect.mjs --model optional --mutate` to exercise both representations and replay a dropped payload.

For a case with bounded callback payloads, keep the written slot flags on `declaration/Case` across specialization.
Use `effect/project-slots` to recover each declared bound even when the enum has no known constructor.
Keep excluded cases separate from unknown inputs.
Use `body/constructor-closure` for both concrete and delayed aliases so their arrows retain the specialized case’s permissions.
Check the receiving helper before fixing a delayed local to one signature.
Otherwise a prior generic use can hide an unsafe escape behind an unrelated type error.
Defer a directly stored lambda at a local constructor call only when its argument has a checked contract.
Ordinary helpers can invoke a callback immediately.
Check a concrete owner and a generic owner separately for local `variant/fn` bindings.
A generic constructor can go through `body/local-callback` and delayed specialization instead of `body/variant-function`.
Test a permitted and a forbidden call on both paths because rejecting a synthetic parameter as unknown can hide a missing use-site check.
Exercise direct construction and immediate application with `node verify/effect.mjs --model payloadBounds --mutate`.
Check type and effect invalidation with the imported case edit in the annotation session.

Use `effect/known-value` to collect an enum constructor and its payload slots.
Keep the original payload indices even when some arguments carry no callback.
Match the enum declaration and case index in both `effect/project` and `effect/same-content`.
Keep one entry per possible case in `effect/merge-cases`, including entries with no known slots.
Merge slots only for repeated cases and compare case sets independently of branch order.
When narrowing `effect/enqueue` comparisons, keep the index invariant under case and argument reordering.
Exercise colliding keys in both call orders so a mutation of the exact comparison still exposes a missed host call.
Only the absence of the requested case from a known set rules out a target for a nested callback binder.
Run `node verify/effect.mjs --model tags --mutate` to catch a lost case from the second branch.
Pass `Excluded` through children and field reads and project matching slots by their original indices.
Match record projections by declaration and field index even when initializers or pattern fields change order.
Leave a missing slot in a matching case unknown.
Bind before visiting guards and preserve the separate `option/T` callback handling.
Run `node verify/effect.mjs --model payloads --mutate` to catch a missing second visit when only the case changes.
When testing merged `:or` bindings, pass a runtime choice into the match.
A statically known constructor can select one alternative before the merge runs.
Use `--model alternatives --mutate` to check the shared binding on both paths.
Use `--model patterns --mutate` to check nested record selection and `--model mutable --mutate` for aliased writes.
When a refactor moves a mutation site, update the verifier and replay that mutation to confirm it still produces an executable counterexample.
After changing effect lookup keys, run `node verify/effect.mjs --model partial --model payloads --mutate`.
Force a collision and check the original answers before removing an exact comparison that a new key can mask.

For `:or`, isolate bindings in a separate scope per alternative.
The guard and body use the first alternative’s tokens.
Select an alternative only when all earlier alternatives definitely fail and that alternative definitely matches.
Follow `:as` through its child for selection and keep the alias token for projection.
Compare `aliasedEnumArms` and `alternativeEnumArms` with `nestedEnumArms`, including the case where both tasks can run.
Use `pattern/corresponding` to find each name in later alternatives and combine values with `effect/merge-known` before binding the shared token.
Start with `Excluded` so an impossible alternative leaves a possible one unchanged.
A missing binding is unknown and must never act like an excluded case.
Keep known targets alongside the unresolved call and propagate `Shape.partial` as fields or payloads are selected.
A case missing from a partial set is possible.
Include the partial flag in cache comparisons and run `node verify/effect.mjs --model partial --mutate` to check that a prior complete visit cannot hide a call.
Run `node verify/effect.mjs --model whole --mutate` to compare direct and whole record binders and catch a lost second record.
Run `node verify/effect.mjs --model alternatives --mutate` to catch a dropped alternative.

Track immutable callback fields through local aliases.
Match a `Get` against the declaring record and field index because `New` retains source evaluation order.
Keep the full initializer walk even when the selected callback is independent of the host.
Cache resolved targets on each binding so reading both fields of an earlier record shares work.
Use the `fields` case in `node bench/effect.mjs` to exercise 500 successive swaps.
Run `node verify/effect.mjs --model fields --mutate` to compare reports with executed Wasm and replay an incorrect field selection.

Use `effect/known-value` for both local bindings and call arguments.
Preserve the field map on a forwarded local even when its declared type is generic.
Use `effect/select-field` for both intermediate projections and the final callback read.
Keep each pending read on an explicit stack during type checking, effect analysis and emission.
Run the deep projection in `tests/script.mjs` to exercise definition lookup in the bound and body as well as the complete effect report.
Compare record summaries at visit and cache lookups using the concrete type, field identity and child value.
Reuse successful pairs within one comparison to avoid expanding every path through shared children.
Check the `fields` benchmark before moving this work into record construction because many intermediate records never reach a call.
When a child already contains the parent’s concrete type, drop that edge and retain unrelated fields.
A depth cutoff also loses information on acyclic data, so test distinct generic instantiations and shared subtrees with the standalone annotation checks.
Run `node verify/effect.mjs --model records --mutate` to catch a skipped recursive visit after two fields exchange targets.
Use the `nested` model for records inside records and `mutable` for updates through aliases.

For a named factory, share checked bodies through `effect/checked-body` and cache eligibility in `effect/factories`.
Use a fresh environment for each call’s argument slots and type substitutions.
Use the type arguments already specialized by `effect/targets` when a parameter supplies the factory.
Merge every possible producer result and abandon the proof when even one alternative is unknown.
Run `factoryInputs` to compare creating a callback with invoking it on both branches.
For eagerly checked inline factories, compare the returned targets in `effect/same-target`.
Keep captured result summaries finite and use `inlineFactories` to catch reuse across distinct lexical bindings.
When refining a helper’s return value, retain its invocation permissions separately in `CheckedHelper`.
Run `helperResults` to exercise both an effectful factory returning a local function and a local factory returning a host import.
Follow final callbacks, field reads, constructors and named factory calls through `Let`, the last expression of `Do` and all arms of `If` and `Match`.
Evaluate factory arguments on the `Parent` stack before marking the declaration active so nested calls to the same helper remain valid.
Cache each checked call by expression identity inside its own scope to avoid revisiting the rest of a deep argument chain.
Use `node verify/effect.mjs --model returns --mutate` for direct callback results and the 4,000 nested calls in `tests/script.mjs` for stack safety.
Keep direct and optional callback resolution in `targets`.
For aggregate results, cache each pair of shared subtrees in `effect/merge-known`, including pairs with no known result.
Run `node tests/check-session.mjs --compiler "$candidate" --annotations` to check sharing and invalidation after an edit.
Pass the rebuilt compiler explicitly when checking new effect assertions.
Run `node verify/effect.mjs --model branches --mutate` and repeat with `--model arms` to catch lost targets on either control path.
Guard active expansions by declaration so a recursive call that swaps arguments still stops.
Reuse completed field summaries only when concrete types and callback slots agree.
Run `node verify/effect.mjs --model wrappers --mutate` to replay a host call hidden by ignoring the callback slots.
Keep the ordinary call traversal for captures and initializer effects.
Run `node verify/effect.mjs --model factories --mutate` to check that an early exit cannot hide a different callback.
Keep the final field independent of the early exit in the counterexample so a second unresolved expression cannot mask the mutation.

Check lambda bodies in their defining environment so captured callback parameters keep their targets.
A function checked with a known callback must still be revisited with an unknown one.
Test recursion that swaps two callbacks and two bounded callers that invoke the same helper with different targets.
For a concrete method receiver, use the same `trait/resolve-method` selection as `emit/method-work`.
Follow the selected `Direct` implementation and test both a default and an override.
For derived equality, hashing and ordering, mirror `emit/derived-fields` using the specialized types from `derive/field-types`.
Include every case payload and keep the selected method in the visit key so proving equality cannot discharge hashing.
For record defaults, display and JSON codecs, inspect the specialized expression from `body/default-record` or `body/derive-method` in the defining namespace.
Start with empty callback bindings because these generated bodies receive no callback parameters.
Only the generated `Values` dispatch is call-free by construction.
Keep new dispatch kinds unresolved until their implicit calls are checked.
Run `tests/commands.sh --compiler FILE.wasm derived-traits` for direct execution, negative cases and byte comparisons.
Give negative command fixtures a valid `main` and check the diagnostic path so a missing entry cannot mask the intended failure.
Run `node tests/check-session.mjs --compiler FILE.wasm --derivations` to exercise edits behind an opaque imported type.
Run `node bench/effect.mjs` to compare a cycle with one or all functions annotated and verify invalidation after edits.
When adding an operation that can call a function implicitly, inspect the target in `effect/observe` as well as visiting its operands.
Test an unresolved target and an imported target reached through a helper.

Run `./dx test compiler` across stages.
The self-host check runs recursive `*.test.dx` discovery and execution with the candidate.
Keep compiler-internal suites in `compiler/` on the candidate because they import the evolving implementation.
For host operations or diagnostic checks, run a fixture in a [command group](../../../../tests/commands.mjs).
For example, `tests/commands.sh --compiler FILE.wasm derived-traits` runs [the fixture and rejection cases](../../../../tests/derived-traits.mjs) before the full runtime checks.
Use `./dx test tests/fixtures/default.dx` for a focused run.

[tests/signatures.mjs](../../../../tests/signatures.mjs) drives `lookup.dx` on fixtures and real files.
Keep header queries independent of the body.
A body query checks one function against its declared result and only inspects callees’ signatures.
Compare both success and failure, including source positions when available.
For example, check a generic function whose callback captures two outer parameters.

For syntax that should erase, compare the emitted bytes with an explicit equivalent and execute one version against an independent expected result.
Pair a valid annotation with an invalid operand so stripping syntax too early cannot bypass validation.
Run one group per invocation of `tests/signatures.mjs`, such as `--bindings` for constructor specialization or `--globals` for constant folding.

```sh
./dx run --read-dir . compiler/lookup.dx --std --entry std/array.dx body map
tests/commands.sh signature-queries
```

Group live comparisons by entry file and query kind.
Pass the names together to `lookup.dx` and compare each answer in order.
Keep an independent check that a failing batch emits no partial output.

For [graph checks](lookup.md#checking-a-local-import-graph), compare the union of qualified names from the compiler commands against an independent scan of compiler sources.
A passing command can silently miss a disconnected module.
Register each independent command or host adapter in `compilerEntries` in `tests/signatures.mjs` and rerun `tests/commands.sh --compiler FILE.wasm source-emission`.
The documentation reader lists private, public and imported functions without traversing the import graph.
Query their signatures in one batch per file.
Keep compiler and library inputs stable until the run reports the declaration count and exits.
To test coverage, add an unreferenced file containing only a private function in a disposable checkout and verify that the error names it.

Use the checkout’s rebuilt command for queries on the compiler itself.
Run `node tests/signatures.mjs --types` for signature checks and `node tests/signatures.mjs --source` to include the adapter rebuild and byte comparison.

For derived bounds, pair a stored parameter that requires a trait through recursion with a phantom parameter that must remain unconstrained.
When an implementation constrains a container element, check that bound in the current derivation pass.
Starting a fresh solver loses the enclosing record and can exhaust the stack for a record containing an array of itself.
Exercise both a leaf and a nested value in `checkStaticMethods` in the comparison suite.

## Replaying Wasm tests

Use the same host assertions with the checkout compiler or an explicit build.

```sh
tests/run-wasm.sh packed-refs text
tests/run-wasm.sh --compiler dx.wasm packed-refs text
```

Use `--compiler dx.wasm --list` to list supported module and diagnostic groups.
Omit group names to exercise the complete module, CLI, runtime and ABI suites with that compiler.
The runtime, ABI and CLI checks share the bootstrap worker limit and use separate temporary directories.
With multiple workers the full run schedules `wasm-interface` separately from the rest of the runtime checks.
Use `tests/run-wasm.sh --compiler dx.wasm --jobs 1` for a serial full run or `--check-jobs 1` on the clean bootstrap.
The runner writes each fixture and its imports into a fresh directory and invokes the standalone `module` query.
Run `tests/run-wasm.sh --compiler dx.wasm cli-diagnostics` and `tests/run-wasm.sh cli-diagnostics` for shared file diagnostics.
The standalone runner materializes inline sources and temporary source overrides as files and compares the exact diagnostic after adjusting the filename.
For an indirect trait requirement, check both the default spelling and a caller-supplied alias.
For packed traits, collect `view/headers` before expanding method bodies so a parent can appear later in the graph.
Test view expansion errors in `compiler/pipeline.test.dx` because the direct checker in `compiler/program.test.dx` skips expansion.
Test a parent known only to the imported trait and confirm the importing code cannot use the parent’s alias.
Run `tests/run-wasm.sh --runtime --compiler dx.wasm` to exercise the shared runtime suite.
For fast local iterations, build `compiler/adapter.dx` as a module and run `tests/run-wasm.sh --runtime --adapter ADAPTER.wasm`.
Rebuild the adapter after compiler edits.
Keep a fresh source table per fixture and verify a missing import immediately after a fixture that supplied it.
Use the standalone command for file loading and permission checks.
Use `wasm-tools parse` for shared WAT fixtures.
Verify new host dependencies with `node tests/bootstrap.mjs SEED.wasm --native` because selecting a standalone compiler alone leaves the developer toolchain on the search path.
Register focused runtime checks in `tests/module-group.mjs` so both runners use the same assertions.
For example, run `tests/run-wasm.sh --compiler dx.wasm trait-objects booleans` and repeat without the compiler flag.
For a binding syntax error, include a broken initializer to verify which diagnostic takes precedence.
Run `tests/run-wasm.sh --compiler dx.wasm values-recovery float-recovery continuation-recovery` to build the reader once and recompile recovered source with the same compiler.
Execute the original binary and the rebuilt bytes directly.
For integer-to-float checks, compute expected bits with integer arithmetic and test both neighbors of each halfway case.
Rounding a 64-bit integer through a JavaScript number can erase the deciding bit before conversion to binary32.
Use disassembly for structural checks and allow numeric indices where debug names are optional.
Start with `./dx test tests/standalone/wasm.test.dx` for decoded operands, section spans and error offsets from fixed bytes.
Run `tests/run-wasm.sh --compiler dx.wasm wasm-sections wasm-bodies` for module metadata, type signatures and function bodies.
Use `gc-recovery`, `callback-recovery`, `atomic-recovery` and `simd-recovery` for the corresponding interface round trips.
The runtime and recovery suites share compiled code for trusted test compilers and start each module query in a fresh Node WASI instance.
Close both preopens after each invocation and run `(ulimit -n 64 && tests/run-wasm.sh --compiler dx.wasm gc-recovery)` after changing the host.
Run the depth and CLI checks on Wasmtime to retain its stack limits and process diagnostics.
When measuring a change to fixture setup, compare the ordered input sources as well as the elapsed time and assertions.
When testing an exact index, assemble a fixed input and check the execution of the compiler's output separately.
Tree shaking can remove earlier entries without changing the result.
Run `wasm-interface` for all four recovery groups plus deep tail calls across modules.
Use `cli-imports cli-diagnostics cli-recovery` to check all file-based CLI groups.
Use `tests/run-wasm.sh --abi --compiler dx.wasm` for a focused check of module boundaries in both directions.
Use `tests/run-wasm.sh --abi --compiler dx.wasm --optimized` with Binaryen 132 to check optimized links.
Enable only the Wasm features the test host accepts in `verify/fixture.mjs`.
With Binaryen 132, `--all-features` can produce compact imports that Node.js 26 rejects.
For `command-exports`, `deps` and `type-query`, run `tests/commands.sh --compiler dx.wasm GROUP`.

## Reproducing the reference checks

Reconstruct each table entry with its shared declarations, imports and enclosing expression before comparing diagnostics.
A duplicate declaration can compile in isolation and a generic target can pass until an implementation selects it.
Check the complete message and location because a rejection alone can hide a misleading type name or a lost import alias.

Use a separate checkout of [the archived compiler](https://github.com/dialect-x/dx/tree/5b85825) from `origin/bootstrap/moonbit`.
Keep the entire tree together because the reference embeds library sources and its tests also use the launcher, tools, examples and documentation from that revision.
The verified Linux environment used MoonBit CLI `454d7df`, moonc `ca74ebe6d`, Node.js 26, Wasmtime 48.0.11 and wasm-tools 1.264.0.
Run `moon update` if the package index is missing.

```sh
unset DX_COMPILER
moon check
moon test
moon info
git diff --exit-code
tests/run-wasm.sh
```

Expect 1,181 passing MoonBit tests and no generated interface changes.
For the independent comparison, install the pinned seed with `node tools/seed.mjs` in that checkout and run `node tests/self-host.mjs` with the matching Wasmtime C API as in the [reference job](https://github.com/dialect-x/dx/blob/5b85825/.github/workflows/compiler-release.yml).
Keep compiler edits in a different checkout until the suite finishes.

## Reading forms

When matching checked locals to source, test both construction and destructuring with record shorthand.
A single keyword expands to separate tokens for the field and the local.
Use the original span and spelling to recognize this expansion, then join reads by checked binder identity.
Generated temporaries can share offsets.

For [call snapshots](../../dx/references/commands.md#call-snapshots), read `body/Argument.slot` for the destination and `omitted` for provenance.
The argument array preserves evaluation order and appends defaults whose forms belong to the defining file.
Test a named call that reverses two slots and compare omission with explicitly passing the default value.

When joining analysis reports, verify the entry path and revision before resolving any IDs.
Reuse the entry token index so identity checks see the same form objects.
Test with a different revision whose offsets still fit and with two shadowed locals initialized by separate calls to the same function.
Run `./dx test pkg/flow-lint.test.dx` for both cases.
When resolving an immutable function alias for a call snapshot, use the checked binder token and retain the alias read in the binding report.
Test a captured alias, a shadowed name and a choice with an unknown alternative.
Use a dX script with `./dx run --read-dir` for a command that reads the snapshot and opens source files.
To time an already built command with the same input, pass a private directory to the runtime explicitly.

During [self-hosting](../../../../spec.md#self-hosting), run `tests/commands.sh source-ranges` after scanner or reader changes.
Run `tests/commands.sh --compiler FILE.wasm source-ranges` to compare the editing API with the range command.
Both consume the same parser, so keep independent expected spans and values for mixed Unicode, escapes and synthetic heads.
Run `tests/commands.sh --compiler FILE.wasm forms-emission` for the reader, source positions and type parameter identity.
When private scanner signatures or frame types change, update the [reader fixture](../../../../tests/signatures.mjs) and its direct Wasm calls together.
Check both the written sequence and the expanded tree because one shorthand keyword yields two distinct symbols with the same span.
Compare references directly when an operation must return an existing form or group array.
Use `source-emission` for graph loading, symbol lookup and the generated checker.
Keep compiler and standard library sources fixed during this comparison, including with `--source --quick`.
It compares a captured graph with per-file signatures read later from disk.
If an edit overlapped a mismatch, rerun against one revision before changing expected signatures.
Run `node tests/signatures.mjs --compiler FILE.wasm --reader` for both groups and callbacks.
Compare both views of the [dX reader](../../../../std/reader.dx).
Use `form_ranges` for child-first written spans and check whole top-level forms for expanded trees.
Testing atoms separately misses context-dependent field shorthand.
Compare numeric bits including signed zero.
Keep synthetic heads out of the range stream.
For malformed input, put a non-BMP character before a bad delimiter to distinguish UTF-16 offsets from scalar diagnostic columns.
Check the failure status and empty stdout as well as the error.

## Imports, dependency graphs and declarations

For a declaration by name, use [dX lookup](lookup.md#looking-up-declarations) on stdin or with a local entry and read grant.
Test the source loader with a counting callback, a diamond that closes a cycle and an inline namespace whose imports need a first visit after registration.
Include generic heads and a forward import in a sibling namespace.

For dependency impact, pass the changed namespaces together in one traversal, as in `./dx run --read-dir std compiler/dependency.dx --prefix std --reverse std/json std/csv`.
When a local edit rechecks many declarations, inspect the import cycle with `./dx run --read-dir compiler compiler/dependency.dx --component signature`.
Add `--direct --reverse` to see which direct callers share the cycle and repeat the query after changing imports.
For a known file, pass it directly or scope a directory query with `(inside (file "NAME.dx") SELECTOR)` to skip parsing unrelated files.
See [directory and data queries](../../dx/references/commands.md#directory-and-data-queries).

## Checking signatures and bodies

When migrating a rejection test, check the written syntax against the current language before copying its expected error.
If the construct is now valid, test the accepted form alongside the closest malformed input.
For example, an array pattern can bind a suffix with `:rest tail` but rejects a second name after it.
Check the message and offending token in [program tests](../../../../compiler/program.test.dx) and inspect emitted instructions separately for code generation guarantees.
For a diagnostic with shared setup, use `(marked prefix example message)` in the [diagnostic suite](../../../../compiler/diagnostic.test.dx).
Put one `|` immediately before the offending token in the example.
The helper removes the marker and computes the line and Unicode scalar column after the prefix.
Use explicit coordinates when testing the location calculation itself.

For [dX signature checks](lookup.md#checking-a-written-signature), run `./dx test compiler/signature.test.dx` and `tests/commands.sh signature-queries`.
Exercise an alias that names a type local to the alias’s module and takes a caller type argument with the same spelling.
Resolve the alias body in the defining scope and display its expansion in the function’s scope.
Compare declaration identity separately from rendered text.
For a type mismatch, use `signature/render-in` with the caller’s namespace on both sides.
Render the resolved definition through `symbol/display-name` so a local alias named `std` survives and a shadowed standard prefix stays qualified.
Run `node tests/check-session.mjs --compiler FILE.wasm --names` to check fresh and resident answers after changing only imports.

For [body checks](lookup.md#checking-one-function-body), use `./dx test compiler/body.test.dx` to verify the typed tree.
Run `node tests/signatures.mjs --compiler FILE.wasm --emit` for the full emission suite with one compiled command.
Each signature and emission request uses a fresh WASI instance with its own streams and preopened directories.
Use this in-process path only for trusted compiler fixtures.
When changing the host, compare raw output, errors and exit status against the standalone command and repeat the checks with a low descriptor limit.
Use `--items` for declaration checks and `--exports` for export boundaries.
When adding a case, run the focused group and check that the full suite includes it.

Use `derive-emission` for display, JSON, hashing, equality and enum values.
Use `inference-emission` for applied lambdas, local projections and receiver patterns and `siblings-emission` for inference across expressions.
Use `patterns-emission` for casts, nullable values, named blocks and packed or wide patterns.
Use `float-emission` for floating-point operations and formatting and `core-emission` for integer expressions, matching, control flow and specialization.

For standalone scalar emission, run `tests/commands.sh --compiler FILE.wasm scalar-emission`.
Use [the scalar fixtures](../../../../tests/scalar.mjs) to check returned words and traps independently of compiler output.
Keep integers in BigInt until rounding to the target precision because an intermediate binary64 conversion can round onto a binary32 midpoint.

Run `tests/commands.sh --compiler FILE.wasm simd-emission memory-emission` for vector operations and linear memory.
Use `node tests/signatures.mjs --compiler FILE.wasm --numeric` to include scalar checks in one compiler setup.
In [vector fixtures](../../../../tests/vector-emission.mjs), pair each dX operation with an explicit Wasm instruction and compare both halves using inputs whose halves differ.
Run relaxed operations on the same engine because valid results may vary across engines.
When replacing generated cases, compare the previous function bodies and input lists with the new ones before removing the old generator.

Run `tests/commands.sh --compiler FILE.wasm tables-emission globals-emission` for indirect calls, traps and stateful globals.
Keep a single instance for ordered calls that observe earlier writes.

Run `tests/commands.sh --compiler FILE.wasm arrays-emission text-emission propagation-emission` for arrays, text and early returns.
Compare raw WasmGC references when identity matters and use a separate module to read back contents when testing mutation.
After a trapping fill or copy, verify the entire destination still matches its initial contents.
Use distinct source and destination arrays as well as overlapping ranges on one array.

Run `tests/commands.sh --compiler FILE.wasm callbacks-emission` for closure captures and cross-module invocation.
Resolve a local by binder identity in the current function before sharing its slot.
Use `read-slot` for a non-null callback because a matched reference can occupy nullable storage.
When sharing captures, compare both the parent slot and its Wasm representation and keep a binding for each token.
If you change a closure layout, check both directions against the independent Wasm fixture in `checkCallbacks`.
Verify that the host still rejects a function with a different result type that shares the same Wasm storage.

Use `native-emission` for native function references and unboxed results, `bindings-emission` for constructors and destructuring, `host-emission` for imports and exports and `continuations-emission` for stack switching.
Check each returned slot against an independent peer and count calls in both directions.
A sum can hide reordered results or offsetting errors.
Run `node tests/signatures.mjs --compiler FILE.wasm --exports` for the combined export checks and include `native-emission` separately for result specialization.

Use `views-emission` for packed receivers, `implementations-emission` for method targets and trait requirements and `associated-emission` for projections and associated type inference.
Run `./dx test tests/trait-views.test.dx` for stored receivers and dispatch order.
For declaration errors, pass the exact location and message after the source name to `checkTraitError`.

Use `nominal-emission` for records, enums and generic type identity across modules.
In `compareEmission`, put invalid host arguments under `rejected` for a JavaScript `TypeError` and valid arguments that trap inside Wasm under `traps`.

Add each standalone group to [the emission group list](../../../../tests/emission-group.mjs) and its matching `--NAME` entry to `focused` in [the comparison suite](../../../../tests/signatures.mjs).
Run the new group with `command-runner` to check registration and the isolated driver fixture.
When the driver imports a new local file, include that dependency in the fixture.

For focused dX checks, add `--quick` after `--numeric`, `--arrays`, `--continuations`, `--tables`, `--globals` or `--implementations`.
This builds the dX command from the current checkout and runs the same fixtures, including their output and diagnostic assertions.
Without an explicit compiler, omit `--quick` to compare each emitted binary or diagnostic with a rebuilt in-memory dX compiler.
With an explicit compiler, request `--emit` or `--all` to run that comparison.
The full parallel run builds one adapter for all emission workers and verifies two more generations in the core group.
Keep the full run and focused checks on the same group list so new assertions reach both paths.
Run `tests/commands.sh --compiler FILE.wasm signature-queries type-query`.
The signature checks compare declaration and body queries with the same compiler’s file-based editor answers.
They omit inferred callback rows when comparing unannotated types, so keep the separate editor checks for exact effects.
For conflicting labeled arguments, test both written orders and pin the diagnostic to the offending token.

Include shadowed names and a call through an import alias.
Check binder identity directly because a wrong reference can still produce the expected result type.
For generic calls, compare resolved types with `signature/same` and inspect the ordered type arguments on the `Function` node.
The result token may still name the original type parameter after substitution.

For delayed inference, put the expression in a `let` initializer to remove the enclosing result hint.
Compare a constructor with a generic call in the same branch.
Only the former can take its type from a sibling branch.
Check a shadowed binder after resolving a pending match arm.
Keep an unresolved nested call chain in the comparison suite to catch repeated work when no new type variable has been bound.

Keep the complete written result form alongside its inference plan in `body/Probe`.
The type token alone may cover only the head of a compound annotation and miss a conflicting payload.
Run `node tests/check-session.mjs --compiler FILE.wasm --exits --results` after changing this path.
Compare nested callbacks, private helpers and a pending expression inside a local initializer.
When a raised payload and the successful result both need context, repair them independently.
Keep the outer result shape when reporting the inner hole so a later hint can still complete the call.
Use a parameter in the condition to catch retries that accidentally run outside the lambda’s scope.
Use the [diagnostic comparison](tooling.md) for the wider callback corpus.
If neither arm supplies a complete type, check whether a later arm solved the parameter mentioned in an earlier diagnostic.
Two callbacks returning only `Ok` should still leave the error type open.
When testing sibling callback hints, swap the arms and vary an identity body, an explicit return, a trap and an array literal.
Inferring only from the sibling’s inputs can expose a whole-function conflict but also hide a more precise diagnostic on the literal.
Check that an empty literal or a trap still receives a result hint when it needs one.

For labeled calls, reverse two arguments with conflicting types to verify which parameter determines inference.
Inspect the typed arguments separately to confirm they keep source evaluation order.
Check that defaults use declaration tokens, omitted values provide no inference evidence and optional payloads wrap once.
Compare a direct call with `apply` and a stored function.
In `named-call`, keep the diagnostic label for value arguments separate from the name used to specialize a native reference.
Let `specialize` choose the first unsolved binder even when the reference has no contextual type.
Keep the resulting demand retryable so a sibling can supply a signature.

After changing compiler imports, check each affected module as an entry file as well as through `compiler/lookup.dx`.
A cycle back to the entry can give one declaration two identities.
For cross-compiler fixtures, load the compiler sources once and import the module under test from a separate adapter.
See `checkSymbolIndex` in `tests/signatures.mjs` for sharing nominal types across a cycle without maintaining a second dependency list.
Pass the opaque index between independently emitted dX modules and check lookup answers.
For shared enum inputs, construct each case from its declaration so a new case cannot silently leave a hand-written Wasm type out of date.
Run `node tests/frontend.mjs ADAPTER.wasm` to check reader diagnostics and symbol lookup.
Keep function header checks above the shared type resolver so default validation can use enum lookup without a cycle.
Use `declaration/Binding` for projected names and `declaration/Parameter` for incoming arguments.
Importing the function checker from the pattern checker would introduce a cycle through destructuring.

For explicit calls, compare the caller’s written type token separately from the callee’s declaration.
Test two holes in one annotation with distinct inferred types.
When both value and type arguments are wrong, check value arity first, then type arity, then resolve the written types.

When deferring an argument or literal element, preserve its original position in the typed operands.
Check both the result type and the operand order in `body.test.dx`.
Use distinct caller and callee binders with the same spelling to catch accidental capture.
For array literals, compare the one-based element number and the source position on a mismatch.

For propagation, compare a successful operand with a different enclosing success type.
Include a generic operand in a discarded position so no success hint can mask missing error inference.
Check that an unresolved outer type variable never becomes evidence for a concrete inner specialization.
Check the return target on the typed node inside a lambda and verify that a mismatched error names the lambda.
Check an early exit in the first arm with no contextual type.
The first arm that can produce a value should determine the type.

Run `node tests/signatures.mjs --siblings --quick` for callback inference before the self-build comparison.
Check both arm orders and a case where neither result is known.
A later result can complete the function type while its parameter annotation conflicts with an earlier input.
Assert the source position of the conflicting annotation as well as the expected and actual types.

For lambda annotations, reuse the enclosing signature’s `body-context`.
Test a type parameter that shadows a named type and a private type inside a public function.
Both should resolve locally.
Keep the separate negative test for exposing a private type in a public signature.

For record fields, check opacity before examining field names.
For writes, check for an exact immutable field before filtering suggestions to mutable fields.
Compare declaration tokens across reads and writes and use different type arguments on the same record.
Exercise a field whose type mentions both a local declaration in the defining file and a caller type parameter of the same name.
Check the checker itself with `./dx run --read-dir . compiler/lookup.dx --std --entry compiler/body.dx body arrow`.

For bare record constructors, resolve the declaration by name before collecting type arguments.
A caller’s type parameter can have the same spelling as the record.
Compare two different instantiations in one body and check the field declaration token across `new` and `get`.

For deep constructors, run `tests/run-wasm.sh depth cli-diagnostics` and repeat `depth` with the adapter.
Put the recursive child inside `ref/nullable` and use a generic field in the same test.
Keep the checker and emitter on their constructor stacks across this conversion.
Reuse `signature/substitution` when forwarding an inferred argument so each field keeps its written token without adding a wrapper at every level.

For named construction, test three orders separately.
Declarations determine field indices.
Source order determines evaluation.
Inference may need a later argument first.
Check defaults using the declaration’s type parameters before specialization.
A concrete call can otherwise hide an invalid generic default.
Inspect the typed tree for optional fields because the stored result type alone cannot detect a second wrapper.

For enum cases, check that a nullary default can construct a case opaque to the caller when the record and enum share a namespace.
A direct call outside that namespace must fail without exposing candidate names.
Compare the position of the `:default` marker separately from the case token of an explicit constructor.

For match changes, compare usefulness and missing cases with the independent boolean truth tables and integer enumeration in `compiler/coverage.test.dx`.
Include an overlapping pair of patterns that covers each column separately but leaves a particular combination unmatched.
Guarded arms must be reachable but add no coverage.
Within one `:or`, earlier alternatives still cover later ones.
Check a redundant choice with different bindings to verify that reachability wins over binding compatibility.
Test choices in two sibling fields against a previously covered combination.
Check binder identity in guards, bodies and fallbacks, including a shadowed outer parameter of the same type.

For text coverage, test equal literals with different source escapes.
Use an enum payload with a second field to check that a literal and a wildcard can cover different parts of the same row.

For integer coverage, exercise both signed endpoints and a gap of one value.
Compare missing cases at the top level and inside a payload.
Keep a test where overlapping ranges cover different values of a sibling field.

For record and array patterns, distinguish binding order from coverage order.
For a match with one uncovered combination, assert the reported pattern and check that adding it as the last arm makes the match exhaustive.
Include a constructor with a constrained payload next to a constrained sibling field so a misplaced wildcard cannot pass unnoticed.
Reverse the labels in a duplicate arm and check the original binder identities separately.
Compare exact lengths and prefixes through one element beyond the longest pattern.
Include an unconstrained product before a constrained sibling, such as `(P (:array :rest) true)`.
The missing case should identify the sibling’s `false` value.

For generic calls, check the same bound on an inferred call, an explicit call and a function reference.
Resolve the bound in the callee’s namespace, each parent in its declaring namespace and diagnostic names in the caller’s namespace.
Use two unrelated traits with the same name and a caller with two distinct type parameters to catch accidental matches.
A diamond must share the common parent within each parameter while keeping the parameters separate.

## Rebuilding the compiler

Use [the bootstrap helper](../../../../tools/bootstrap.mjs) for a single local compiler build.
For repeated edits prefer a trusted import-free adapter seed when available.
Run `node tools/bootstrap.mjs OUTPUT.wasm ADAPTER.wasm` to build the current command from a fresh snapshot.
Use `node verify/effect.mjs --adapter ADAPTER.wasm --model constructorAliases --mutate` to run both checkers from the same inputs.
Compare the candidate with a command-seeded rebuild from the same revision when changing seed formats.
Run `node tests/bootstrap.mjs SEED.wasm` for a clean rebuild with an older trusted compiler.
This copies the working sources into an isolated checkout, compares the second and third builds and runs the dX and documentation tests.
Build the standalone adapter alongside the first `hello.dx` build that warms the launcher.
Use the warm launcher for the second adapter and the remaining examples.
Drain both build pools before the failure check edits `compiler/adapter.dx` so every process sees a consistent source tree.
Discovery, application suites, documentation and compiler checks run independently after source restoration and compiler reproduction.
The builds, independent checks, Wasm fixtures and native command groups use separate pools with the same concurrency limit.
The default uses up to 16 available CPUs and budgets one GiB of available memory per worker with a minimum of one worker.
Pass `--check-jobs N` to select a positive limit or `--check-jobs 1` to run each pool serially.
The nested `dx test` invocations retain their own scheduling.
Keep suite outputs outside the checkout so test discovery sees the same files regardless of timing.
Each suite receives a private `TMPDIR` and `DX_CACHE_DIR`.
Standard output replays in declaration order after the workers finish and standard error streams immediately.
Run `node --test tests/*.test.mjs` when changing failure handling or worker isolation.
When a benchmark or test edits a copied tree, pass the names of the files it changes to [copyForEdits](../../../../tests/editable-copy.mjs).
A recursive copy alone can preserve a symlink back to the original source.

Add `--keep-adapter ADAPTER.wasm` with a fresh destination to reuse the verified module for later edits.
Add `--save-command COMMAND.wasm` to package the verified command directly with `tools/release.sh`.
Use distinct new paths when saving both outputs.
The clean test compares the adapter against the launcher build and checks that it reproduces itself and the command before saving it.
After changing emission, rebuild the first adapter with itself before comparing it to the saved adapter.
The first build still uses the previous compiler’s emission rules.
Compare the printed bootstrap times on a command candidate from the same revision to measure the two seed paths.
The `--commands-only` shortcut skips the rebuild and cannot save either output.
Use `--native` for both native suites locally.
The release workflow runs `--candidate --native-wasm` and `--commands-only` in parallel on the same downloaded compiler.
The first job checks that the rebuilt compiler matches the download byte for byte before running the Wasm suite.
The second job can expose command failures without waiting for the rebuild.
Pass `--candidate` only for an artifact emitted by this exact source revision.
After an emitter change, a single build with an older seed still reflects that seed’s encoding.
To check whether a refactor changed code generation, compile one frozen source tree with both compiler versions and compare those outputs.
The cached launcher binary is itself a seed output and can differ from both.
Rebuild once with the resulting compiler before checking a candidate.
A candidate must reproduce itself on its first rebuild.

When trying new syntax in a standard library module used by the compiler, preserve its namespace in a temporary checkout with its own launcher and `std/` tree.
A loose copy can introduce a second nominal type when dependencies import the original module.
Check the edited module and a consumer with the rebuilt compiler and verify the supported seed can still load them before adopting the syntax there.

Use `node tests/bootstrap.mjs lib/dx.wasm --save-command OUTPUT.wasm` to rebuild the release compiler and build every example.
Check each standard module directly with `for file in std/*.dx; do ./dx check --compiler OUTPUT.wasm "$file" || exit 1; done` to include private helpers that imports can skip.
Compare a failing standard module with the same code reached through an import.
If only the direct check fails, inspect its namespace in `tools/standalone.mjs` and check for unused bodies before changing the library.
When a command depends on time or child processes, compare both builds with identical deterministic hosts as in the `time` example.
Build the initial command with `./dx build` and run it through Wasmtime to avoid a dependency on the native C SDK.
Run `tools/release.sh FILE.wasm NEW_DIRECTORY` on a Linux host with GNU tar and gzip to build the seed and toolchain assets.
Check the actual archive with `tests/release.sh DIRECTORY --native` before publishing.
When a test reads a new fixture format, include it in the clean bootstrap copy and verify with `node tests/bootstrap.mjs FILE.wasm --candidate --native`.
A passing checkout test alone can hide missing files.
Keep routine commits untagged.
Use manual dispatch of [Compiler milestone](../../../../.github/workflows/compiler-release.yml) to rehearse a release without publishing.
Reserve version tags for explicitly selected milestones.

Keep the compiler and library sources unchanged until the run finishes.
First compare the standalone WASI command with its own rebuild.
Give each check its own fixtures outside the checkout so recursive discovery sees only the project’s suites.
Wait for every started check before removing the compiler, including on failure.
Run `tests/commands.sh command-runner` after changing phase ordering or failure handling.
The runtime, ABI and large recovery groups load the selected command once per process.
Keep a fresh WASI instance and private import tree per query.
Use Wasmtime for depth checks and for the launcher and direct CLI assertions.
Use the rebuilt command to emit the in-memory seed so that a successful rebuild also has to compile a different entry.
Build the [host interface](../../../../compiler/adapter.dx) with `./dx build --module compiler/adapter.dx -o FILE.wasm`.
Its public functions and fixed transfer page define the Wasm interface used by [the JavaScript binding](../../../../tools/in-memory.mjs).
After changing the transfer interface, use the command seed to rebuild the adapter before using it as an in-memory seed.
Keep signed offsets at 32 bits when packing UTF-16 input.
Test an odd final page, a surrogate pair across pages and attempted writes through both the input handle and the returned text.
Run `node tests/in-memory.mjs FILE.wasm` to verify the module without bootstrapping another generation.
An optional second path receives a new command built from `app/hello.dx`.
Compare that file with a separate `./dx build --compiler COMMAND.wasm app/hello.dx -o REFERENCE.wasm` using `cmp`.
When replacing a wrapper with a Wasm re-export, migrate dX callers to the defining module and run `./dx test compiler/pipeline.test.dx`.
The exported Wasm name alone does not define a dX binding.
Use `compiler.snapshot(files)` for repeated builds from fixed sources.
The snapshot exposes `compile(entry, names)` for selected exports, `compile(entry)` for plain modules and `buildCommand(entry)` for WASI commands.
Use [check and position queries](lookup.md#checking-position-queries) for editor requests against the same sources.
For effect query changes, compare named roots and structural selections with `node tests/editor.mjs FILE.wasm COMMAND.wasm`.
Run `node verify/effect.mjs --adapter FILE.wasm --mutate --model callbacks --model genericResults --model partial --model payloads` to exercise reporting, specialization and collision checks together.
Use `node tools/bootstrap.mjs --module NEXT.wasm FILE.wasm` to rebuild the adapter or omit `--module` for the command.
With an in-memory seed, run Node by absolute path with an empty `PATH` to verify neither build invokes external tools.
Compare bytes with an independent build and execute the command with real arguments.
Keep source preparation, export checks and editor state in [pipeline.dx](../../../../compiler/pipeline.dx) so inspection tools can use them without importing the Wasm emitter.
Share command and module builds through [build.dx](../../../../compiler/build.dx) and keep CLI dependencies in `lookup.dx`.
Use `build/prepared` to lower an editor snapshot.
Its call to `pipeline/with-build` checks the current graph and records an eligible baseline only after lowering succeeds.
Plain modules retain declared function imports from the source graph even if no exported function calls them.
Check `WebAssembly.Module.imports` on the actual plain module because selecting individual functions with `emit` can hide an unwanted dependency.
[Seed preparation](../../../../tests/seed.mjs) builds the module and captures source snapshots.
The [fresh process](../../../../tests/self-host-check.mjs) runs from a temporary directory with an empty `PATH`.
The two following generations take source text through the same in-memory loader.
Build both generations with the declared module interface so they export the transfer memory.
Use [rebuild](../../../../tests/rebuild.mjs) to compare both generations with the original CLI output and reuse the last instance.
Run `node tests/signatures.mjs --compiler COMMAND.wasm --core --adapter ADAPTER.wasm` to exercise this check with a specific pair.
Use [the in-memory tests](../../../../tests/in-memory.mjs) to compare selected functions with declared exports on a module that exports only functions.
Change the contents and imports at the same path across requests, remove a definition and follow failures with a successful request.
This catches stale state that isolated compiler runs miss.

Run `node tests/compiler-tools.mjs ADAPTER.wasm COMMAND.wasm` to exercise the tool checks without rebuilding the compiler.
Pass the matching adapter and command from the same checkout.
Use the pinned seed to rebuild first because running a newer test corpus directly on the seed can reject valid programs.
Compare diagnostics with explicit expectations so the clean bootstrap can detect drift independently.
When adding a test input outside the usual source extensions, include it in the clean copy in `tests/bootstrap.mjs`.

For command migration, separate the pure transformation from host I/O as in [the JSON adapter](../../../../tools/json-sexp.dx).
Compile the real source graph and assert that the pure export has no imports.
Compile `main` separately and verify its exact WASI imports.
Also exercise `build` through the standalone command and run the output without `--invoke`.
Check stdout byte for byte so the host cannot accidentally append a unit result.
Run it with input that crosses a read boundary and compare success output, failure diagnostics and exit status with the production command.
Keep Wasmtime in the parent process so the fresh compiler process still runs with an empty `PATH`.

Run `node tests/signatures.mjs --exports` first for export order, shared helpers, argument normalization and the reader fixture.
Run `node tests/signatures.mjs --emit` to compare every emission request with the dX command built from the checkout.
The in-memory compiler requires a relative `.dx` entry path.
When comparing it with stdin, normalize the entry filename in both primary and secondary locations and preserve imported paths, coordinates and messages.
Use `node tests/signatures.mjs --compiler FILE.wasm --implementations --adapter ADAPTER.wasm` for the overlap cases.
A focused run with only `--compiler` skips the adapter comparison.
Run `tests/commands.sh type-query` when changing lookup errors.
Name the declaration kind in a diagnostic even when several query verbs select that kind.

If a rebuild fails, emit the nearest failing stage separately.
Start with `source/load`, `symbol/collect`, `program/check` and `emit/module` in dependency order.
Use the declaring file as `--entry` and the unqualified function name after `emit`.
Keep the entry namespace consistent across modules that exchange nominal types.
An entry’s local declarations and the same declarations imported from elsewhere can have different identity markers.

## Executable output

Use [emit](lookup.md#emitting-an-executable-function) to exercise the migrated backend.
Run `node tests/signatures.mjs --emit` during lowering edits.

Reserve function indices on discovery so recursive calls see a stable target.
Test both a deep tail cycle and a non-tail recursive call with pending arithmetic.
Add an unreachable helper with a type outside the lowering subset and require identical bytes.
For reordered labels, preserve evaluation order before loading arguments by parameter slot.
Compare a shadowed local by binder identity and exercise both sides of index 127.

For specialization, use `instance/key` to find candidates and compare declaration identity and resolved type arguments before reusing a function index.
Run the growth check before reusing a specialization reached by a different path.
When changing the key, run `node verify/effect.mjs --model methods --mutate` to confirm that a collision still exercises full type equality.
Equal Wasm storage types alone cannot establish dX type identity.
Test two instantiations, a repeated one through another generic and a recursive call.
When checking recursive growth, pass the same generic argument to several slots and move an existing wrapper between them.
Compare against the depth simulation in `compiler/program.test.dx` and run `tests/standalone/specialization.test.dx` to exercise both call and layout emission.
For a standard import, compare bytes with and without the unused import.
Then exercise a call that reaches a private helper in the imported namespace.
Probe exported booleans with raw host values such as `-1` and `2`.

For floating-point reinterpretation, pass integer bits into Wasm and return integer bits after both conversions.
Keep NaN payloads inside Wasm so host number conversion cannot change them.
For early returns, test both a direct tail call and a return inside a loop in an inline error mapper.
Count both the loop and its enclosing block when computing the branch depth to the mapper result.

When emitting a local function index in a body, use `binary/function-index`.
It defers the immediate until the writer knows how many imports precede local functions.
Use `binary/unsigned` for a raw import index.
Check direct calls, tail calls, callback references, the start function and a shift across index 127.
For memory instructions, check a nonzero memory index, bounds and the host export separately.

When removing recursive descent, test mixed operators, both nesting directions and early exits with the default stack limit.
A deep expression can compile and still exhaust the stack during an editor query.
Use `tests/run-wasm.sh arithmetic` and check `type` and `definition` at the deepest operand.

For nested enum constructors, isolate checking from emission and both from the cursor walk.
Use `./dx build --source-map compiler/lookup.dx -o "$work/named.wasm"` and pass the named compiler to the failing command to identify recursive frames.
Use `body/constructor-steps` for direct record and enum children and `body/collect-input` to share type evidence with ordinary argument inference.
Keep the retry path through `body/finish-inputs` for children that need a later sibling.
For recursive generic inputs, give only the outer constructor an explicit type.
Repeating the annotation can hide a growing chain of `Substitution` nodes.
Check that `signature/resolve` keeps the current use site and shares the forwarded argument in `compiler/signature.test.dx`.
Keep record fields, case payloads and implicit optional wrappers on the same `emit/ConstructorStep` stack.
Use `emit/field-args` to spill reordered fields and `emit/case-args` to emit the tag before the payloads.
Follow the child under the cursor in tail position in `position/visit`.
Check the written token first because a generated payload can share the source range of its `variant/fn` case.
Run `./dx test --compiler FILE.wasm compiler/position.test.dx` before a full rebuild when changing cursor traversal.
That test compiles the current query implementation even when the seed predates the edit.
Pass the chain directly to a helper under `:effects []` to exercise `effect/descend` as well.
An unannotated entry can pass every other depth check without reaching that walk.
Check both chains in `tests/script.mjs` and run `node tests/check-session.mjs --compiler FILE.wasm --constructors` for dependency edits and delayed generic payloads.
Group cursor assertions on the same deep input with `checkPositions` so they share one checker session.

For conditionals, run `tests/run-wasm.sh --runtime --compiler FILE.wasm` on a self-built compiler.
Small changes to the emitter can grow its own Wasm stack frames even for unrelated input.
Check both arms through `branch-steps` and follow the cursor through `visit` in `compiler/position.dx`.

Run the `depth` group for nested bindings, field writes, partial annotations and generic applications.
For nested bindings, vary the position in `let/*` and test both the initializer and the body.
Check the innermost local with `type` and `definition` even after the program runs successfully.
A successful `check` alone can miss an overflow during emission or cursor traversal.
Test a successful chain with observable effects and a chain interrupted by a return.
Resolve substitutions with `signature/underlying` before comparing a generic parameter with its binder.
Check definition queries separately for interrupted calls because the typed tree can omit the callee.

Use `function-refs` to exercise native signature widening and test both operand orders.
Check the alias inside a nullable wrapper as well as the outer alias.
A closure cannot join a native function reference.

For exception handlers, run the `exceptions` group.
Keep the first handler’s payload block innermost and emit table entries in source order.
Check both the normal branch past the handlers and a transfer from an early arm to an enclosing label.

For loop transfers, use the resolved loop form as the target identity.
Count both the loop and its surrounding exit block when crossing a nested loop.
Run `tests/run-wasm.sh loops` and repeat with `--compiler FILE.wasm` before the group name.
When a typed initializer always exits, check later bindings against its declared type and verify that only earlier effects run.

For match lowering, check both the number of subject calls in the emitted code and a trap in a skipped guard.
Test ranges spanning the signed boundary and the full integer domain.
To probe a private helper, expose it only in a test copy or add a public wrapper there.
Include the types in its public signature when adjusting fixture visibility.
Keep a negative test that rejects direct exports of private functions from the original source.

When adding a Wasm value type, exercise a conditional, match result, local and reordered labeled argument of that type.
Use the destination parameter layout for argument spills.
A trapping expression has no normal value but Wasm still checks the types of local reloads.
Preserve unreachable control flow after a nested block whose arms all exit.
Check validation as well as the runtime trap.

Pass the same foreign GC reference to independently compiled functions to check interoperability and identity.
Compare freshly allocated text results by reading code units.
Include malformed input from a foreign array when testing UTF-16 validation.
For formatted output, check a surrogate pair split across two fragments and a single argument that must retain its identity.
Run the focused emission tests independently so their standard library fixtures never depend on setup from later checks.

When adding a GC type, request its index through `binary/Heap`.
Use signed LEB128 for heap types in reference encodings and unsigned indices for GC instructions.
Test both discovery orders with text and require that a program using only the new type omits the packed text array.
Check literal initialization when the text index is nonzero.
When adding an array layout, check mutability in the type key, binary encoding, recovery key, recursive group ordering and evaluation preview.
Exchange values between independently assembled and rebuilt modules in both directions.
Test copying from an immutable source and reject an immutable destination even when the copy length is zero.

For mutable arrays, compare contents and identity separately and give each execution fresh input when mutations could mask a mismatch.

For record copies, test a replacement that mutates an inherited field on the original.
Read that field before running the replacement.
When alternatives bind references from different fields, give each shared local the correct nullable heap type and narrow on read after the successful branch initializes it.
See `checkRecords` in [the comparison suite](../../../../tests/signatures.mjs).

For enum interop, pass one foreign value to both modules’ exports.
Preserve the entire recursion group, including the order of cases with equal payloads.
Count a group once in the type section and count every subtype when assigning heap indices.
Use a case index above 63 to catch unsigned encodings of signed `ref.cast` immediates.

Run `node tests/propagation.mjs ADAPTER.wasm COMMAND.wasm` to check standalone signatures, emission, diagnostics and execution.
For propagation, check failure identity when the operand matches the destination and change the success layout in a second test.
Put an observable mutation in the operand and another in the mapper or fallback.
An inlined mapper needs its own return boundary.
Use `nested` for expression lowering inside a new Wasm control block and test an early exit inside a nested match.

For imported types, test both directions of interop with independently built producers and consumers.
Include a phantom type argument, a tag-only enum and an identity longer than 32 bytes.
Use the defining namespace for the marker even when the caller imports it under an alias.

For callbacks, exchange closures and native references between independently built modules in both directions.
Use `node tests/signatures.mjs --exports` to check the native boundary.
Call a private identity function through a returned reference with a raw boolean argument of 7 and expect 1.
A predicate that only tests for zero would hide a missing normalization step.
Reject a callback with the same Wasm field types but a different boolean or unit position.
Bind one captured variable two lambdas out and check another capture through mutation of a shared object.
For an indirect call, evaluate the callee once before the arguments and load its code reference last.
Only a closure needs a field lookup and an implicit environment argument.
Use the `calls` group for long application chains and the cutoff between unrolled calls and a counted loop.
When changing call lowering, run `node tests/arithmetic-map.mjs --compiler FILE.wasm` to check call locations and compare the stripped mapped binary with the ordinary build.

For recursive layouts, reserve all member indices before writing fields and keep the nominal markers after all members.
Sort by UTF-16 length and then by code unit.
Test arrays nested through records separately from unbounded generic expansion.
Check that the original parsed children cross the module boundary by reference.

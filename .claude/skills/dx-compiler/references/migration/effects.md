# Host bounds and effect traversal

[Documentation](../../../../../docs/index.md) · [Compiler testing](../migration.md) · [Glossary](../../../../../docs/glossary.md)

For [host-access bounds](../../../dx/references/language/host-access.md), inspect the checked operation tree before specialization or emission.
`demand/inspect` visits unused branches and callbacks.
`effect/inspect-body` seeds parameter tokens and `effect/observe` records immutable aliases by binder identity.
When changing an effect annotation on a widely imported generic function, time successive `check-source` edits in one `--stdio` session.
Use both `compiler/layout.dx` and `tools/source-map.dx` to catch unrelated rechecks.
A generic standard root can disable isolated edits in [`pipeline/permits-isolation`](../../../../../compiler/pipeline.dx) even when the changed function has no direct callers.

For [static method effects](../../../../../docs/spec/row-polymorphism.md#static-method-effects), substitute the caller’s type before comparing the receiver binder.
A query inside another generic helper should show the caller’s binder even when both declarations use the same trait.
Never reuse a proof keyed only by fixed imports across different projected permissions.
Use the same reference type at the grant and at the expression, including all arguments of a static method.
Give the caller permission for a host argument to isolate an omitted permission in the helper itself.
Run `verify/effect.sh --model genericRows --model methodRows --model methodInputs --mutate` to compare open and specialized calls.
For a generic method, resolve written arguments in the caller's module and compare the ordered types after expanding aliases.
Run `verify/effect.sh --model methodSpecializations --model methodFactories --mutate` to catch a swapped type argument or a missing callback edge.
When adding a callback producer, check `factory-tail`, `descend` and `collect-targets` together.
Test a direct use, a local binding and a helper that returns the same callback.
The [static method models](../../../../../verify/helper-rows.md#callbacks-from-static-methods) check setup and invocation against distinct imports.
If dropping a target merely produces an indirect call diagnostic, substitute a known pure closure and require the mutated program to execute a forbidden import.

When discarding a closure, follow setup in both `demand/helper-uses` and `demand/initializer`.
Counting a capture in the first walk can charge an unused callback even if the second walk skips the final lambda.
Check a nested capture, a bound receiver and an invalid callback contract with the [local closure model](../../../../../verify/callback-inputs.md#unused-local-closures) and `./dx test --filter "unused closures" compiler/{program,revision}.test.dx`.

Keep the checker’s sets of possible targets separate from the emitter’s single direct callee.
When joining alternatives, retain unknown targets and deduplicate specialized functions so recursive forwarding converges.
Follow the set only when called and compare it independently of branch order in each argument slot.
Collect callback targets from the results of `if`, `match`, `select`, `let` and `do` in `effect/targets`.
Use `effect/completed-condition` for both direct targets and aggregate choices that reach the end of their test.
An early return bypasses the choice, so keep the separate early-exit check in `effect/constant-boolean` when summarizing a whole predicate.
For a known `select`, let `demand/unselected` defer discarded closures while checking every initializer and the condition.
Keep that rule separate from a checked write, which can expose unchecked fields through a retained value.
Keep the independent contract walk over both bodies even when construction has no effects.
Exercise both inputs with `verify/effect.sh --model conditionalTargets --mutate` to check selected calls and eager evaluation separately.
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
Run the standalone annotation checks on the 40-level tree and `verify/effect.sh --model paths --mutate` on swapped child records.
For recursive paths, distinguish a repeated selection site at the same type from two written selections of the same field.
For reports use the querying namespace when inspecting record fields so an imported opaque record stays opaque.
Check both the helper’s abstract report and a concrete caller with `verify/effect.sh --model projections --mutate`.
Use `demand/callback-array` to keep demand analysis and effect tracking aligned on immutable callback arrays.
Only defer direct lambda bodies in immutable literals and repeats whose targets the checker can track.
Keep unknown gaps on both sides of explicit array permissions.
A missing concrete element traps, but an ungranted input slot can hold any callback.
Use `verify/effect.sh --model indexedGrants --mutate` to check that permission for one slot leaves its neighbors unresolved.
Store each repeat as a single inclusive range and merge branches by walking their sorted endpoints.
Check both endpoints and callback identities when comparing cached arguments.
Run `verify/effect.sh --model repeatedCallbacks --mutate` to check invocation separately from setup.
For an array read from a captured record, check the report on the factory, the type of its result and the report on the invoking caller.
A correct set of imports can still be charged to the wrong phase.
Run `verify/effect.sh --model indexedInputs --mutate` to compare immediate and deferred calls on direct and nested arrays.
Keep positions distinct in `Elements` when comparing cached inputs and merging branches.
A missing position on one branch traps on that branch.
Represent a callback read from mutable storage as an explicit `Unknown` target so a result merge retains both known imports and unresolved calls.
Check the mixed success and error cases in `compiler/program.test.dx` whenever you extend callback projections.
Run `verify/effect.sh --model immutableCallbacks --mutate` to catch missed targets at computed indices.

Keep `effect/callback-key` independent of argument order and repeated targets and use the full equality checks for collisions.
Substitution can turn two distinct inputs into copies of the same callback.
Deduplicate again after wrapping calls as dependencies because a new call and a prior dependency can then coincide.
Check that a recursive getter combining a projection and a relay reaches a fixed point.
Run `verify/effect.sh --model enumParameters --mutate` to exercise exact comparison within a shared bucket.
For a [bound retry](../../../../../verify/bounds.md#recursive-case-retries), discard tentative visits before refining the failing path.
Check repeated and distinct arguments at several functions beside a recursive traversal.
Keep the shortest diagnostic when only one match calls the host.
Run `verify/effect.sh --model caseRetries --mutate` to check the retry against actual calls.
Run `verify/effect.sh --model duplicateTargets --mutate` to check membership in both directions.
For a collision test, pass the host import directly so an eager check of a lambda body cannot mask an incorrect cache hit.
Run `verify/effect.sh --model captureCollisions --mutate` and `bench/effect.sh --ignored` after changing this lookup.

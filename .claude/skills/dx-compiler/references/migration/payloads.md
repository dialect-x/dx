# Pattern alternatives, payloads and aliases

[Documentation](../../../../../docs/index.md) · [Compiler testing](../migration.md) · [Glossary](../../../../../docs/glossary.md)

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
Before editing a shared fixture, use `./dx run verify/site.dx --models FILENAME` to [find its consumers](../../../../../verify/effects.md#select-models) and their case counts.
Use `./dx run --read-dir compiler verify/site.dx --check` to [find stale mutation sites](../../../../../verify/mutations.md#find-mutation-sites) after a refactor.
Update the verifier and replay the affected mutations to confirm they still produce executable counterexamples.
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

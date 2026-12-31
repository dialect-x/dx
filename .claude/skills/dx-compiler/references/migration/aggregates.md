# Comparing returned aggregates

[Documentation](../../../../../docs/index.md) · [Compiler testing](../migration.md) · [Glossary](../../../../../docs/glossary.md)

Compare returned records by field identity, including when two lambdas pass the same callback through different fields.
Test both call orders and a write through an alias alongside an unchanged immutable sibling.

For a [cursor that can release its payload](../../../../../docs/spec/stored.md#cursors-that-release-their-source), check the empty arm with a host call even when the original callback is pure.
Try assigning a new payload directly, through an alias and inside a nested closure.
Invoke two pairs of sibling closures from the same factory site and clear only one pair before reading both again.
Count host calls separately from the return value because a discarded read can still run.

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
Run `verify/effect.sh --model dataFailures --mutate` to check both the allowed path and the missed call when the error is dropped.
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
Check that removing row substitution preserves type replies as well as host-access decisions with `verify/effect.sh --model distinctRows --mutate`.
Suppress partial rows when a call is unresolved or involves an unsupported dependency.
When changing the display traversal, count lazy body resolutions after the first unknown call and check that an effects report still follows later imports.
Compare construction and result rows independently.
Test the declaration, initializer, binding and call separately.
Ordinary aliases survive in the typed body while declaration aliases can disappear during checking.
Keep the latter’s selected arrow on `symbol/Cursor` and preserve stricter bounds on the alias itself.
Run the [position tests](../../../../../compiler/position.test.dx) and the annotation session after edits.
Use `verify/effect.sh --compiler FILE.wasm --model forwarding` for recursive row dependencies.
Use `verify/effect.sh --compiler COMMAND.wasm --model substitutions --mutate` to compare the row proof with the concrete traversal.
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

# Permission checks and shared visits

[Documentation](../../../../../docs/index.md) · [Compiler testing](../migration.md) · [Glossary](../../../../../docs/glossary.md)

Use `signature/permissions` to read a parameter or result bound and keep the annotation on the callback itself for rendering.
A null result leaves the callback unbounded.
An explicit `:effects []` supplies a bound even when all its arrays are empty.
Use the [signature tests](../../../../../compiler/signature.test.dx) to check both directions of acceptance and the identity of repeated annotations.
Run `node verify/effect.mjs --model optionalBounds --mutate` to cover direct payloads, explicit options and absent defaults.
Run `node verify/effect.mjs --model nullDefaults --mutate` for omitted nullable callbacks and explicit overrides in calls, constructors and writes.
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

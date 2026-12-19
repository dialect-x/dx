# Returned callbacks and checked fields

[Documentation](../../../../../docs/index.md) · [Compiler testing](../migration.md) · [Glossary](../../../../../docs/glossary.md)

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

# Trait and editor fixtures

[Specification](../../spec.md) · [Testing and verification](index.md#testing-and-verification) · [Glossary](../glossary.md)

[Local accessor checks](../../tests/editor.mjs) change a record's visibility and mutability behind an alias and compare emitted bytes after recovery.
[Callback tests](../../compiler/position.test.dx) cover nested invocations and repeated callbacks alongside composition and returned closures.

[Call checks](../../compiler/program.test.dx) identify the missing bound even when the callback precedes the receiver or the receiver is a generic parameter.
[Resident checks](../../tests/check-session.mjs) compare fold and JSON diagnostics with fresh CLI checks, including the source location and nested requirements.
[Method queries](../../compiler/pipeline.test.dx) preserve the declaring trait through projected bounds and leave emitted bytes unchanged.

[Concrete substitutions](../../compiler/overlap-witness.test.dx) check overlap and one-way inference for records, arrays, closures, function references and continuations.
[Shared receiver tests](../../compiler/overlap.test.dx) compare nested constraints at depth 40 and reject cyclic substitutions in either declaration order.

[Receiver checks](../../compiler/program.test.dx) distinguish fixed, repeated, nested and independent parameters when checking inherited bounds.
[Editor checks](../../tests/editor.mjs) resolve each occurrence to its receiver binder and retain the imported namespace in specialized signatures.

[Overlap checks](../../compiler/overlap.test.dx) test both declaration orders and locate conflicts on the second receiver.
[Pipeline tests](../../compiler/pipeline.test.dx) compare command and module bytes before and after querying reachable callable methods and after adding unused marker implementations.
[Byte-array tests](../../tests/byte-array.test.dx) cover content equality after mutation and differences at the end of large buffers.

[Static call tests](../../compiler/program.test.dx) distinguish a wrong call form from an unsatisfied trait bound and locate the first value after the explicit type.
[Editor checks](../../tests/editor.mjs) change an imported factory into an instance method and back without editing the caller.

[View checks](../../compiler/pipeline.test.dx) validate associated type bindings before packing and preserve the original trait method signature.
[Editor checks](../../tests/editor.mjs) follow the imported pack declaration through a rename and execute both item specializations after the queries.

[Projection tests](../../tests/standalone/projection.test.dx) check fresh literals, callback results and evaluation order when another callback supplies the receiver.
[Editor checks](../../tests/editor.mjs) change the imported item type and compare diagnostics with a fresh check.

[Implementation checks](../../compiler/program.test.dx) reject private types nested inside public associated definitions.
[Editor checks](../../tests/editor.mjs) change an imported record from public to private to opaque and recheck the same projection.

[Method queries](../../compiler/position.test.dx) distinguish receiver and method parameters in static and instance signatures and preserve item ownership through a diamond.
[Editor checks](../../tests/editor.mjs) rename the imported method parameter, follow both definition links and compare emitted Wasm before and after the queries.

[Associated type checks](../../compiler/program.test.dx) cover written argument order, explicit holes and compound constraints that fail after a partial match.
[Position queries](../../compiler/position.test.dx) preserve the original receiver across chained equalities.
[Editor checks](../../tests/editor.mjs) change the result type that guides a callback while a private wrapper keeps its symbolic projection.

## Position queries

[Constructor queries](../../compiler/position.test.dx) cover nested record arguments, reordered enum aliases and case functions.
[Editor revisions](../../tests/editor.mjs) change one lambda exit and query the updated result and both enum owners by selector and offset.
[Array result diagnostics](../../compiler/body.test.dx) point to the conflicting element after an early return or in the later argument of a generic call.
An explicit result type can identify a conflict in the first element instead.

[Guarded matches](../../tests/lambda-inputs.test.dx) can shadow a sibling callback or its captured variable within an arm.
[Position queries](../../compiler/position.test.dx) distinguish these bindings and follow callback inputs through array, record and enum constructors, repeated aliases and 1,024 nested initializers.
[Diagnostic tests](../../compiler/body.test.dx) preserve match errors and reject unreachable values as evidence for callback inputs.

[Body checks](../../compiler/body.test.dx) cover delayed projections in positional fields, shorthand, updates and aliases.
[Editor revisions](../../tests/editor.mjs) alternate scalar fields with compatible and incompatible stored callbacks.
[Position queries](../../compiler/position.test.dx) cover partial function ascriptions and operator results in direct calls, `apply` and generic callback arguments.

The [editor checks](../../tests/editor.mjs) vary array copy types in unused generic bodies and verify that editing an imported sibling invalidates the local callback type.
[Session edits](../../tests/session-edits.mjs) check branch results through direct calls and `apply`, including early exits and shadowed bindings.
Array store, literal and repeat mismatches point to the offending argument at the local call.

[Local helper queries](../../compiler/position.test.dx) preserve shared types at array operations, field accessors and partially annotated constructors.
A repeated constructor argument links its payload slots while each call retains its own concrete signature.
[Session tests](../../tests/session-edits.mjs) cover repeated and reordered array stores, an invalid store and recovery to a single concrete call.

The [composition planner](../../compiler/composition.dx) uses an explicit stack for nested arguments and merges repeated callback types after checking their children.
The [depth suite](../../tests/wasm/depth/check.dx) executes 4,000 nested applications and compares inferred and explicit lambda inputs across long chains of aliases and nested initializers.
[Position checks](../../compiler/position.test.dx) cover the deepest argument and distinguish captured parameters from delayed ones.
[Session edits](../../tests/session-edits.mjs) exercise a switch from a single use to multiple specializations, a bad argument and recovery.

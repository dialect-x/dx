# Reusing proofs of host access

[Specification](../../spec.md) · [Typed effects](index.md#typed-effects) · [Glossary](../glossary.md)

The [effect checker](../../compiler/effect.dx) can reuse a completed proof when inserting or removing a helper shifts unchanged functions with explicit host bounds.
The [revision tests](../../compiler/revision.test.dx) exercise both directions and require a new proof when a bounded function changes.

[Checked writes](../../compiler/demand.dx) and [forwarded arguments](../../compiler/effect.dx) now defer the callback body through options around both a result and its payload.
The [tests](../../compiler/program.test.dx) also require the caller to account for work that runs during construction.

The [effect checker](../../compiler/effect.dx) groups visits and completed factory calls by the cases and fields of their arguments.
An active call still guards against recursion by declaration.
The [factory tests](../../compiler/program.test.dx) check that collisions keep named callbacks distinct.
The [recursive record tests](../../compiler/pipeline.test.dx) check shortest paths through field reordering.

The [effect checker](../../compiler/effect.dx) skips a direct call once its checked declaration proves that it only reads a parameter or constructs a record or case from simple values.
[Pipeline tests](../../compiler/pipeline.test.dx) keep argument effects, stored callbacks and callback contracts visible.

The [effect checker](../../compiler/effect.dx) records [local helper uses](../../compiler/demand.dx) once per checked body when recursive calls require eager traversal.
Every visit [binds the captures](../../compiler/program.test.dx) to its own arguments so a changed callback still contributes its effects.

The [effect checker](../../compiler/effect.dx) skips symbolic callback projections for a record when every field has a built-in type that cannot carry callbacks.
[Pipeline tests](../../compiler/pipeline.test.dx) keep discarded callbacks out of recursive reports and retain both known imports and unresolved calls.

The [demand analysis](../../compiler/demand.dx) links each pending visit or definition to the rest of the traversal.
The [closure tests](../../compiler/body.test.dx) check that sibling expressions resume at the original frame depth and that earlier bindings still see every read.

The effect checker indexes recursive visits by maximum case depth and an order-independent key for the callback slots and case indices.
A matching key still requires exact comparison of the target, specialization and callback contents.
The [program checks](../../compiler/program.test.dx) exercise identical layouts with different targets in both argument orders.
The [pipeline checks](../../compiler/pipeline.test.dx) verify breadth-first path order.

The [effect checker](../../compiler/effect.dx) stops inferring a display row once an unresolved call has made it incomplete.
It still infers independent result rows and follows all reachable calls for permission checks and effect reports.
The [program tests](../../compiler/program.test.dx) count body resolutions for both operations.

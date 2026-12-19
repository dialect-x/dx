# Packed views and receiver patterns

[Specification](../../spec.md) · [Traits and generics](index.md#traits-and-generics) · [Glossary](../glossary.md)

[Fixed trait views](../../.claude/skills/dx/references/types/views.md#packing-a-view-with-fixed-associated-types) pack different receiver types into one opaque type.
A view such as `(trait/view IntSource :of (Source (Item i32/T)) :pack pack)` checks the equality at the pack call and supplies it to generic callers.
Multiple items, inherited methods and nested callback types are supported.

[Generic trait views](../../.claude/skills/dx/references/types/views.md#generic-trait-views) use `(trait/view (SourceOf E) :of (Source (Item E)) :pack pack)`.
The receiver determines the item type, including through imported pack functions.
Each specialization remains a distinct type.
Unused specializations can disappear entirely from a command.
The standalone checker follows [generic references](../../compiler/instance.dx) before emission.
It rejects recursive calls that repeatedly wrap a type argument in another constructor, including calls through imported trait defaults.
Repeated calls at one type and finite permutations of type arguments are valid.
For example, a recursive call can replace `(A B)` with `((array/T B) i32/T)`.
Even when both slots start with the same type, the second slot becomes constant and the first settles at `(array/T i32/T)` on the next call.
The [checker tests](../../compiler/program.test.dx) compare three-slot calls with an independent simulation of array depth.

The [layout check](../../compiler/growth.dx) also rejects unbounded growth in record and enum declarations before a program uses them.
For example, a field of type `(array/T (Tree A))` can reuse the enclosing `(Tree A)` layout.
A field of type `(Tree (array/T A))` would require a new specialization at every level.
Transparent aliases can forward, wrap or discard parameters across namespace boundaries.

[Callback receiver patterns](../../.claude/skills/dx/references/types/receiver-patterns.md#function-patterns-in-trait-implementations) bind generic parameters inside `->`, `FnRef` and `cont/T` signatures.
A signature can be the [receiver itself](../../.claude/skills/dx/references/types/receiver-patterns.md#implementing-a-trait-directly-on-a-function) or sit inside an array, struct or enum.
Inputs and results can supply associated types.
Matching and overlap checks distinguish closures, native functions and continuations, count inputs and results separately and enforce repeated parameters.

[Nullable receiver patterns](../../.claude/skills/dx/references/types/receiver-patterns.md#nullable-reference-patterns) bind parameters inside known reference constructors.
A nullable reference can be the receiver itself or part of a larger pattern.
A nullable row and a non-null row can have separate implementations.
This distinction survives alias expansion.

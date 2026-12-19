# Lookup, overlap and inference

[Specification](../../spec.md) · [Traits and generics](index.md#traits-and-generics) · [Glossary](../glossary.md)

The [symbol index](../../compiler/symbol.dx) groups implementations by trait token offset and checks declaration identity before accepting a match.
It resolves bare receiver names in each program, including when a previous revision shares the implementation’s syntax.
[Symbol tests](../../compiler/symbol.test.dx) check ordering, matching offsets in different files and changes to the imported receiver.

[Trait lookup](../../compiler/trait.dx) matches a named native callback or continuation by its kind and declaration, including through a type alias.
The [callback tests](../../tests/callback-impl.test.dx) select a named implementation beside a generic `FnRef` implementation.
[Overlap checks](../../compiler/overlap.test.dx) cover both declaration orders and [visibility checks](../../compiler/program.test.dx) keep private associated types out of public implementations.

The [symbol index](../../compiler/symbol.dx) supplies the [associated type resolver](../../compiler/trait.dx) to each checking pass.
[Function headers](../../compiler/function.dx) and method headers enable `type/of` in their own scopes.
[Position tests](../../compiler/position.test.dx) check that a callback permission inside a record or alias still shows the host import’s resolved type.

The [trait checker](../../compiler/trait.dx) receives the method target resolver from declaration checking, specialization, effect checking and emission.
Each pass uses [private result inference](../../compiler/body.dx) for both explicit implementations and defaults.
An edit to an expression checker body can now reuse checked signatures and trait declarations outside its import cycle.
The [program checks](../../compiler/program.test.dx) trace inferred method effects through an import and the [method tests](../../tests/default-method.test.dx) execute both dispatch paths.

[Overlapping trait implementations](../../.claude/skills/dx/references/types/implementations.md) report both receiver types and both locations.
An explicit conflict across namespaces highlights the entry implementation when possible.
The checker locates a derived implementation at the trait name in the `:derive` list.

[Private trait defaults](../../tests/default-method.test.dx) infer their result in the defining namespace before the checker compares it with the method signature.
A mismatch points to the default function named in the trait.
A cycle points to the unresolved result in the private helper.

The [editor checks](../../tests/editor.mjs) follow inherited methods and associated items through imported trait aliases.
A query on the written child trait selects that trait while an inherited item selects its original declaration.
Type queries preserve the declaring trait’s alias inside an inferred private result.
The [program checks](../../compiler/program.test.dx) keep projections from independent receivers distinct and recheck earlier operands once a later argument fixes the receiver.

When a callback input depends on an associated type, a missing implementation is reported at the call that requires it.
The diagnostic uses the caller's names for the function, receiver and trait.
If the receiver satisfies the bound, the checker reports errors inside the callback at the conflicting expression.

When comparing two implementation receivers, the checker reuses successful comparisons of shared subterms within that pair.
A repeated constraint still has to admit a finite type.

Receiver parameters in `impl` and `trait/view` must be distinct unqualified names.
They cannot shadow `Self`, `_` or built-in types.
Omit `:params` when there are no parameters to name.
An unused receiver parameter diagnostic names the first unused binder and points to its declaration, even when a type alias discards the argument.
Diagnostics for invalid nullable receivers preserve the written parameter name through aliases.

Generic trait views require distinct unqualified parameters other than `Self` and `_`.
The pack declaration displays its receiver as `Self` and uses the view's written parameters.
Duplicate, ambiguous and unknown item bindings report the offending name.

A later receiver can supply the associated type needed to check an earlier array literal or callback.
Arguments still run in written order and stored arrays keep their element types.

A public trait implementation on a public receiver rejects private associated types even when no method is called.
The checker reports the private type where the implementation defines it.

An implementation query distinguishes a receiver parameter `A` from an independent method parameter `A'`.
It reserves the written names of all parameters before choosing an unused display name.

When a receiver supplies an associated type, a conflicting later argument is diagnosed at that argument.
This holds both in result position and when `do` discards the call.

[Conditional implementations](../../.claude/skills/dx/references/types/implementations.md#fixed-receiver-arguments) can fix receiver arguments and bind the others in order of first appearance in `:params`.
[Repeated arguments](../../.claude/skills/dx/references/types/implementations.md#repeated-receiver-arguments) require equal types and supply one argument to the method target.
[Array patterns](../../.claude/skills/dx/references/types/receiver-patterns.md) bind parameters beneath one or more array layers.
[Struct and enum patterns](../../.claude/skills/dx/references/types/receiver-patterns.md#struct-and-enum-patterns-in-trait-implementations) preserve nominal identity through imports and expand type aliases.
Disjoint implementations can coexist, including when a shared receiver would require an infinite type.
The compiler rejects overlapping receiver patterns regardless of bounds or declaration order.
The check runs even when no call selects either implementation.
[JSON maps](../../.claude/skills/dx/references/standard-library/decoding.md#json-objects-as-maps) use this rule for text keys, reject duplicate decoded keys and write entries in ascending key order.

[Static trait methods](../../.claude/skills/dx/references/types/methods.md#static-trait-methods) use `:static` after the result type.
A call such as `(method/static Make zero Counter)` selects a concrete or bounded type without an existing receiver.
Ordinary and static methods share implementation checks and specialization.

[Type-directed defaults](../../.claude/skills/dx/references/standard-library/defaults.md) use a static method on `default/T`.
The expected type selects an implementation for `(default/value)` or a caller can supply the type explicitly.
The [default tests](../../tests/default.test.dx) cover independent mutable values, generic bounds and lazy fallbacks.

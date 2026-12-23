# Specialization and generic layouts

[Specification](../../spec.md) · [Traits and generics](index.md#traits-and-generics) · [Glossary](../glossary.md)

The [specialization checker](../../compiler/instance.dx) can skip callers whose only generic references lead to standard helpers outside the checked graph.
The [regressions](../../compiler/revision.test.dx) distinguish declarations at the same offset and check both partial and saturated masks.

The [specialization checker](../../compiler/instance.dx) skips a non-generic caller when its recorded targets rule out every checked generic declaration.
Method calls and collisions between declaration offsets keep the full reference walk and declaration identity checks.

The [specialization checker](../../compiler/instance.dx) resolves a direct call or native reference to a local definition before substituting type arguments.
Method dispatch still uses the receiver and the current graph.
[Collision tests](../../compiler/program.test.dx) distinguish declarations with the same name and offset in different modules.

The [specialization checker](../../compiler/instance.dx) reuses the generic references of unchanged checked functions from one independent editor pass.
Each edit still resolves method calls and checks for growing types in the current program.
The [editor tests](../../compiler/pipeline.test.dx) change a caller to select an expanding default method in an unchanged dependency.

The [signature checker](../../compiler/signature.dx) can reuse the checked body of a repeated unary alias when its constructors accept any well-formed argument.
It visits up to two arguments directly and uses the same left-to-right order for wider constructors.
Each application still rebuilds the written type and its expansion with fresh occurrences.

Heap layout follows reachable type dependencies with an explicit stack.
Long record chains no longer consume a compiler call frame per field.
Recursive groups preserve declaration identity, nullability and the ordering of array and record layouts.

[Type aliases](../../.claude/skills/dx/references/language/namespaces.md#type-aliases) can forward through long chains of bare names without consuming a call frame per link.
The checker shares successful expansions within one pass and resolves them again after edits.

The [emitter](../../compiler/emit.dx) can use a type directly for layout and instruction selection when it has no remaining variables or associated type projections.
The [closed type check](../../compiler/instance.dx) follows aliases and inspects every argument.
A bounded direct walk handles small types.
For larger branching inputs, it remembers completed checks by type identity so a shared alias need only be checked once while its result remains available.
Constructor counts also reuse completed subtotals when several arguments share one type.
Each occurrence contributes its full count and spends the same budget as an independently written type.
The layout shares completed totals across lookups while the resolved arguments stay fixed.
It keeps counts that include named native slots separate from those that treat named native types as leaves.
Method dispatch and generic calls still substitute arguments before testing for growth.
This preserves the difference between a receiver forwarded by the caller and a fixed receiver created in the method body.
The [layout resolver](../../compiler/layout.dx) follows dependencies that directly use a type argument while keeping its descendants shared.
Built-in arrays, closures and single-result function references use their arguments in order.
The resolver keeps those arguments by identity so that looking up a child when assigning the parent can reuse the layout key from the preceding step.
For declared types and expanded multi-value results it checks each edge against distinct copies of the immediate slots so equal arguments cannot be mistaken for the same occurrence.
A shallow copy can reuse the cached layout key when it has the same resolved constructor and shares the original argument array.
The growth check still distinguishes the two occurrences.
Each direct edge enters a proper subtree, where none of the earlier slot occurrences can reappear.
At the first edge that cannot be established this way, the resolver separates the remaining occurrences and tracks them through recursive specializations.
If every resolved argument has no children, the immediate copies already separate every occurrence.
The resolver reuses the checked shape and those copies for the ordinary growth check.
Nested arguments still require fresh copies of their descendants.
A nested pair can then contain an array of the first slot’s type without looking like a recursive expansion.

For a bare type name in a field, payload or result, the [function checker](../../compiler/function.dx) resolves the type and checks the outer alias directly.
A callback bound on an alias still applies at the boundary.
Substituting a bounded callback for a generic parameter does not add a bound to the declaration.

Recursive calls and layouts can reuse one type in several parameter positions and later specialize those positions independently.
The [specialization tests](../../tests/standalone/specialization.test.dx) exercise finite permutations, forwarded wrappers and resets in emitted Wasm.

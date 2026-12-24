# Function bodies and call signatures

[Specification](../../spec.md) · [Type checking](index.md#type-checking) · [Glossary](../glossary.md)

The [checker](../../compiler/body.dx) reuses its binding work list for block and exception initializers.
The [emitter](../../compiler/emit.dx) releases dispatch frames before compiling nested control flow.
The [depth checks](../../tests/wasm/depth/binding.dx) exercise 384 protected bindings and an exit from the innermost handler.

The [checker](../../compiler/body.dx) stores checked arguments directly and retries unresolved callback references in written order.
The [argument tests](../../compiler/body.test.dx) verify which diagnostic wins when several references are deferred.

The [body checker](../../compiler/body.dx) dispatches calls by their symbolic head before checking each special form’s arguments.
The [regression tests](../../compiler/body.test.dx) cover local `get` and `set` calls and malformed special forms.

The [match checker](../../compiler/match.dx) returns the coverage row it tested so later arms can reuse it.
[Coverage](../../compiler/coverage.dx) skips matrix construction when every previous alternative tests a different constructor tag.
[Diagnostic tests](../../compiler/diagnostic.test.dx) check error order and [array patterns](../../tests/array-patterns.test.dx) exercise failed guards that change the subject.

The [body checker](../../compiler/body.dx) remembers when a call with arguments in the same namespace can skip the built-in operation tables.
It still looks up each binding in the current scope, including [locally shadowed operators](../../tests/standalone/control.test.dx).

The [body checker](../../compiler/body.dx) and [effect checker](../../compiler/effect.dx) link pending work directly through nullable predecessors.
[Pipeline tests](../../compiler/pipeline.test.dx) check callback factories inside nested initializers and [generated programs](../../verify/effect.sh) compare inferred effects with executed host calls.

The [checked declaration types](../../compiler/declaration.dx) describe enum cases, record fields, function headers and parameter patterns.
The [symbol index](../../compiler/symbol.dx) and [type resolver](../../compiler/signature.dx) share them without importing the checkers that build them.

The [constructor checker](../../compiler/body.dx) and [emitter](../../compiler/emit.dx) keep nested records and enum cases on their work lists through `ref/nullable`.
[Inference](../../compiler/inference.dx) reuses a single substitution when a recursive field forwards the same type argument.
The [depth checks](../../tests/wasm/depth/generate.dx) build 4,096 linked generic records and verify field order and early exits on the default stack.

The compiler reuses successfully checked record fields and enum cases for declarations without type arguments in the same pass.
During resolution the checker records each name's position in the same table it uses to reject duplicates.
All members of a specialization share that table and lookups use the complete array in declaration order.
An empty array has no names and a failed lookup still uses the ordered declarations for suggestions.
The [member checks](../../compiler/program.test.dx) cover display namespaces, opaque access, data-only checks and editor reports.

The checker reuses completed call signatures by caller namespace and spelling after resolving lexical bindings.
Body checks own their callback flags and [editor passes](../../compiler/program.test.dx) retain individual source reports.

[Type substitution](../../compiler/inference.dx) reuses empty argument arrays without merging type identities.
It visits immediate arguments in written order and keeps nested applications and associated type receivers on an explicit stack.
The [signature tests](../../compiler/signature.test.dx) cover both callback branches and a replacement that contains its own binder.
The [diagnostic tests](../../compiler/diagnostic.test.dx) check the full expected type and the source location after a deeply nested array literal.
The [recursion checks](../../compiler/program.test.dx) distinguish growing specializations from recursive calls that reset a type to a fixed value or an array of that value.

[Pattern coverage](../../compiler/coverage.dx) checks a single integer or text literal directly against earlier arms when the pattern has no sibling fields.
Each unguarded arm prepends its row to an immutable list so reachability checks can share earlier rows.
Alternatives extend the list locally in source order and report the first redundant choice at its own token.
Literal searches visit the newest arm first and stop at a matching literal, range, prefix or wildcard.
The checker restores source order before building a coverage matrix, filtering mutable exclusions after a guard or selecting a missing case.
Once reachability succeeds, a plain unguarded wildcard can only be the last retained row because it excludes every later arm.
A guarded wildcard contributes no row of its own.
The [coverage tests](../../compiler/coverage.test.dx) check signed limits, guarded UTF-16 prefixes and alternatives with shared suffixes.

The [checker](../../compiler/program.dx) shares completed signatures between declarations and local calls within a checking pass.
Each body keeps its own record of callback checks and helper calls.
[Program tests](../../compiler/program.test.dx) cover both declaration orders and isolate cursor and recording passes.

The [diagnostic walk](../../compiler/program.dx) checks dependencies before reporting an error in their importer.
On failure it finds the first function of each module in the independent snapshot and reuses a body only if the resolved declaration is identical.
The [revision tests](../../compiler/revision.test.dx) compare fresh and edited diagnostics through an import cycle.
Use the [editor benchmark](../../bench/editor.md#editor-check-latency) with `--position` and `--large` to compare an error in the entry with the same error in a dependency.

The [declaration checker](../../compiler/name.dx) distinguishes malformed names from names reserved for module declarations, built-in forms, operations or types.
[Diagnostic tests](../../compiler/diagnostic.test.dx) locate the written token and identify a conflicting qualified name when needed.
Fields, parameters and public namespace members can still use `start` and `data`.

A [binding read](../../compiler/emit.dx) now specializes its type only for a local with nullable storage.
[Projection tests](../../tests/projections.test.dx) cover null, non-null and function references loaded from a pattern.

[Generic layout checking](../../compiler/growth.dx) skips cycle detection when every wrapping edge ends at a node without successors.
The [layout benchmark](../../bench/generic-layout.sh) compares shared and independent leaves with chains and cycles.
For other graphs the checker searches directly for a single wrapping edge and shares one strongly connected component index across multiple edges.
Checking the original edges in order preserves the first diagnostic even when the index visits nodes in a different order.
The [graph tests](../../tests/digraph.test.dx) compare mutual reachability on all 512 directed three-node graphs and exercise a 20,001-node chain and cycle.

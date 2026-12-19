# Written rows and aliases

[Specification](../../spec.md) · [Typed effects](index.md#typed-effects) · [Glossary](../glossary.md)

Record fields and enum payloads now enforce fixed callback contracts written through type aliases.
The checker follows aliases across namespaces and through consecutive standard options, even if no field or payload spells out its permissions.
The [program tests](../../compiler/program.test.dx) cover writes through another reference and prevent generic substitution from granting a storage guarantee.
The [effect models](../../verify/storage.md#field-bounds-and-writes) compare 920 pairs of inline and aliased declarations.

A fixed callback contract alias can now describe an input or a returned callback, directly or inside consecutive standard options.
An alias can also name the entire option.
The [program tests](../../compiler/program.test.dx) check host identity across namespaces and private result inference.
The [effect models](../../verify/optional-callbacks.md#nullable-and-optional-bounds) compare the contracts with inline bounds for ignored arguments, early returns and deferred calls.

Generic type aliases can name callback contracts on function parameters.
The [program tests](../../compiler/program.test.dx) check a second namespace forwarding an alias and two distinct declarations of the same host field.
The [position tests](../../compiler/position.test.dx) check generic and specialized displays.
The [helper models](../../verify/callback-inputs.md#helper-rows-and-generic-calls) compare permissions, host calls and Wasm output with inline contracts.
The [generic transform models](../../verify/callback-helper.dx) compare eager reads and callback invocations for packed values, signed integers, vectors, arrays, records and enums.
An inline helper can require a read grant even when it returns the input unchanged.
For callbacks carried by a result, the [handler tests](../../verify/row.test.dx) compare the inferred type at the declaration and the call.
The expected diagnostic includes `invoke` only when a named helper makes the call.
The [grant tests](../../verify/row.test.dx) retain every denied import for execution and accept each shortest diagnostic path.
A direct `tick` outranks a `read` reached only through a wrapper.
The [case permission tests](../../verify/row.test.dx) compare immediate and returned callbacks across optional arguments.
A returned callback keeps its written upper bound even when its body invokes just one case.

Named rows can include a required callback and a callback inside a standard option.
The [program tests](../../compiler/program.test.dx) check cross-library calls, aliases and effects in fallback branches.
The [optional row model](../../verify/optional-callbacks.md#nullable-and-optional-rows) compares direct calls and returned closures with explicit callback dependencies.

Helper signatures resolve local callback row names before checking their numeric positions.
The [program tests](../../compiler/program.test.dx) cover imports, shadowing and aliases.
The [effect models](../../verify/callback-inputs.md#helper-rows-and-generic-calls) compare numeric and named rows on ordinary and generic helpers.

A callback result can share a named row with one or more inputs.
The [result tests](../../compiler/program.test.dx) check closure construction separately from invocation, including native and optional results.
The [effect model](../../verify/returned-callbacks.md#result-rows-and-identity-functions) compares named and positional dependencies through generic functions, aliases and early returns.

A required callback can bind a named host row in a function signature.
The [program tests](../../compiler/program.test.dx) check fresh substitutions through imported helpers and generic aliases.
The [effect model](../../verify/result-rows.md#named-rows) compares named and inferred rows for the same calls, diagnostics, types and Wasm bytes.

[Optional callback rows](../../compiler/position.test.dx) now accept enum inputs such as `tcp/Error` and `(option/T i32/T)` when all type arguments and payloads are scalar.
An imported helper taking a callback over `(result/T A B)` can specialize independently at two calls in the same expression.
[Resident tests](../../tests/check-session.mjs) invalidate the row when a library edit adds a closure-bearing case and check the denied import path after restoring the scalar cases.

[Generic optional callbacks](../../compiler/position.test.dx) now expose host rows at scalar call sites.
The checker specializes the declared callback signature and the helper result while keeping a bare type variable distinct from a callback.
[Session tests](../../tests/check-session.mjs) check two scalar specializations across a library boundary and restore a denied permission after an edit.

[Host effect queries](../../.claude/skills/dx/references/language/queries.md) now connect a closure inside a standard option to the helper that calls it.
The row uses the position of the enclosing argument and follows option aliases across imports.
[Query tests](../../compiler/position.test.dx) check optional, required and defaulted options.
[Resident checks](../../tests/check-session.mjs) cover edits to a dependency, denied host calls and unchanged Wasm bytes across queries.

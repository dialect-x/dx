# Records, enums and pattern coverage

[Specification](../../spec.md) · [Type checking](index.md#type-checking) · [Glossary](../glossary.md)

The [record checker](../../compiler/record.dx) resolves fields in the defining namespace and preserves both the declaration and use tokens.
Writes with `set` require a mutable field, check the value against its specialized type and return `unit/T`.
Positional and named `new` expressions can specify type arguments or infer them from the expected result and initializers.
Named construction and `with` copies keep explicit values in written order, even when a later field determines an earlier callback’s input.
The checker supports optional fields and [literal and empty-array defaults](../../compiler/default.dx).
The comparison suite includes `pair/make`, `body/arrow`, `source/location` and `body/error`.

The [enum checker](../../compiler/variant.dx) resolves cases for explicit and contextual `variant` expressions and nullary field defaults.
It preserves declaration and use tokens, the case index and specialized payload types.
Generic record and enum constructors can infer omitted arguments from context and payloads or fill individual `_` slots.
The checker handles the recursive `list/prepend` constructor and `list/empty`.

The [pattern checker](../../compiler/pattern.dx) handles enum, boolean, i32 and text patterns, including aliases, wildcards, guards and `:or` alternatives.
Directly nested groups such as `(:or (:or 1 2) 3)` form one ordered sequence of choices in the self-hosted compiler.
Every group requires at least two choices.
The checker reports a redundant choice at the original leaf and keeps alternatives in separate payloads independent.
Only the first matching choice supplies bindings and a false guard advances to the next arm.
Each alternative keeps its own binding tokens.
The guard and body refer to the first alternative’s tokens after the checker verifies matching names and types.
The checker resolves `text/Display` for formatted values, including receivers with a generic bound.
The [match checker](../../compiler/match.dx) translates typed patterns into [coverage rows](../../compiler/coverage.dx) and reports redundant choices and missing cases.
The [function checker](../../compiler/function.dx) can resolve destructured parameters without depending on match coverage.
The dX checker now checks `list/head`, `list/fold`, `option/value-or`, `option/filter`, `result/map` and its own `coverage/specialize` and `coverage/useful` functions.

Text patterns compare decoded contents.
For a particular string, coverage considers matching literals and wildcards.
Only wildcard rows can cover strings absent from the patterns.

Record patterns bind fields in written order.
Coverage compares them in declaration order and treats omitted fields as wildcards.
Array patterns match an exact length or a prefix ending in `:rest`.
The suite compares all eleven [module collector](../../compiler/module.dx) bodies and all nine [source loader](../../compiler/source.dx) bodies with the bootstrap.

Integer literals and inclusive ranges share an interval representation with signed 64-bit endpoints.
The subject width determines both the exhaustiveness domain and the Wasm comparison instructions.
Exact `i64/literal` bounds use the same signed decimal or unsigned hexadecimal string parser as expressions.
Wrapping subtraction and unsigned comparison handle ranges that cross zero, including both signed extremes.
Coverage splits a range where the set of matching arms changes and checks the remaining payload fields at each split.
The dX checker also supports text equality, UTF-16 code unit access, slicing and construction from code units.
It checks the reader’s `separator`, `atom-end`, `atom`, `field-context`, `advance` and `delimiter` alongside `text/line-end` against the bootstrap.

The [propagation checker](../../compiler/propagation.dx) resolves the standard result declaration through aliases.
The typed tree records the nearest function or lambda return type for `raise`, `try/result` and `try/option`.
It keeps any `:map-error` callback or `:error` fallback on the failure path.
Without a mapper, `try/result` can supply the destination error type to a generic call even when its success type is unknown.
This lets a callback passed to `array/try-for-each` raise an error while the containing function returns a different success type.
With a mapper, only the expected success type guides the operand.
This lets `json/read-as` specialize `json/decode` while converting a decoding error into a read error.
An early exit from `return`, `raise` or `trap` does not determine the type of a sibling branch.
Comparisons include the reader’s `string-form`, `leaf`, `add-leaf` and `scan`.
They also cover `array/try-init` and its recursive helper.

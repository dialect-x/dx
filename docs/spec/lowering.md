# From checked programs to Wasm

[Specification](../../spec.md) · [Code generation](index.md#code-generation) · [Glossary](../glossary.md)

The [program checker](../../compiler/program.dx) checks functions across a local import graph, including private functions and inline namespaces.
It resolves local type aliases, record fields and enum payloads with the declaration’s own type parameters.
This catches invalid defaults and cyclic aliases in unused declarations while allowing recursive records and enums.
Each typed body retains the signature that supplied its binders.
Single-result `import/fn` declarations have positional parameters and no body.
Multi-result `import/values` declarations require a pair and validate every native result slot even when the function is unused.
Standard imports supply declarations and signatures.
Graph checks skip standard bodies outside the entry namespace.
The standalone launcher preserves the `std/NAME` identity of a file checked directly in the installed standard library.
A project directory also named `std` stays local to that project.
The release check validates each standard module as an entry file so unused helpers receive the same checks as public functions.

The [comparison suite](../../tests/signatures.mjs) runs the [graph query](../../.claude/skills/dx-compiler/references/lookup/declarations.md#checking-a-local-import-graph) from `adapter.dx`, `lookup.dx`, `dependency.dx` and `range.dx`.
It compares the resulting declarations with an independent scan of all non-test dX modules directly under `compiler/`.
Each body must satisfy its signature and each signature must match the bootstrap.
This includes `i64/reinterpret-f64` in the range reporter.

The [dX backend](../../compiler/emit.dx) emits [executable Wasm](../../.claude/skills/dx-compiler/references/lookup/emission.md#emitting-an-executable-function) directly from checked functions.
It queues all requested monomorphic exports before lowering any body.
It specializes reachable direct calls by declaration identity and concrete type arguments so exports can share helpers.
Finite nested arguments are allowed.
The backend rejects a recursive call that wraps an earlier type argument in another constructor in the same parameter slot.
The emitter checks imported standard-library bodies on first use and reuses the checked definition across specializations.
The reader’s `field-context` and `open-group` now use `std/vector` specialized for `Form`.
The comparison suite passes bootstrap frames into the generated code and reads the resulting synthetic heads back through the bootstrap.

The [binary writer](../../compiler/binary.dx) shares function types by the ordered Wasm layouts of parameters and results.
`i32/T`, `bool/T` and `unit/T` use Wasm `i32`.
The export boundary normalizes nonzero booleans to one and unit arguments to zero.
The backend stores `i64/T`, `f32/T` and `f64/T` in their corresponding Wasm types.
It emits signed 64-bit literals, integer arithmetic, bit operations and signed and unsigned comparisons.
Both floating-point widths support explicit literals, arithmetic, comparisons, rounding, square root, minimum, maximum and sign operations.
The compiler rounds binary32 literal strings directly at binary32 precision and takes binary64 values from the reader.
Both widths preserve signed zero.
Parameter and record defaults use the same literal decoder as ordinary expressions.
The checker stores the decoded value with the declaration and lowers it only when the caller omits the input.
It supports `array/new-default` for numeric, boolean, unit and nullable reference elements.
Mutable and immutable allocations can infer element types from a result annotation, a local binding or another branch.
An omitted element type in `array/from-elements` preserves the segment type while a written `_` requests inference from the surrounding array type.

[Nullable references](../../tests/nullable-value.test.dx) use the same heap type as their non-null counterparts.
Use `ref/null` to construct an absent value or `ref/nullable` to widen a present reference without copying it.
Use `ref/is-null` to test for absence.
The operation `ref/require-non-null` traps on null.
A [non-null pattern](../../tests/nullable-patterns.test.dx) checks for absence before reading fields, inspecting enum payloads or indexing arrays.
After a failed guard, the checker discards exclusions that depend on mutable fields the guard could have changed.

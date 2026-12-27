# External handles and typed tables

[Specification](../../spec.md) · [Wasm types and recovery](index.md#wasm-types-and-recovery) · [Glossary](../glossary.md)

[Opaque host references](../../.claude/skills/dx/references/wasm-interop/references.md#opaque-host-references) preserve object identity across function imports, exports, globals and arrays.
Use `extern/T` for a non-null value and `(Nullable extern/T)` when the host can supply null.
Access to host operations requires explicit imports.

A [function import](../../.claude/skills/dx/references/wasm-interop/imports.md) accepts a literal `FnRef` or a named callback after `:wasm/type`.
The annotation must match the declared parameter types and result convention.
For `import/fn` returning `unit/T`, the default and `(FnRef [])` both denote zero results for a function without parameters.
The [initializer checks](../../tests/wasm/constants/check.dx) use `(FnRef unit/T)` to call ordinary dX exports with one tagged result.
The [outbox example](../../releases/v0.15.0.md) uses this convention for both mail imports.
A plain WAT `(func (result i32))` lacks the recursive group that distinguishes a dX unit result from an integer.
Build both sides with dX or match the entire group when writing a host by hand.
Re-export preserves the provider's result count.

The [Wasm reader](../../.claude/skills/dx/references/wasm-reader.md) recovers nullable and non-null external references in function signatures, locals, globals, struct fields and array elements.
The original and recovered modules can exchange handles through imports and exports.

[External reference tables](../../.claude/skills/dx/references/wasm-interop/reference-tables.md#external-reference-tables) share opaque handles with hosts.
Local and imported tables of either index width support reads, writes, growth, bulk transfers and element segments.
A local non-null table needs an initial handle from an immutable imported global.

The [Wasm reader](../../.claude/skills/dx/references/wasm-reader/tables.md#external-reference-tables) recovers local and imported external tables, including immutable global seeds, active and passive segments, bulk operations and re-exports.
It rejects indirect calls on external tables.

[Packed integer tables](../../.claude/skills/dx/references/wasm-interop/reference-tables.md#packed-integer-tables) support `i31/T` and `(Nullable i31/T)` entries.
The compiler and [Wasm reader](../../.claude/skills/dx/references/wasm-reader/tables.md#packed-integer-tables) preserve limits, imports, packed initializers, active and passive segments, mutations and growth.
Null and packed zero remain distinct.

[Equality reference tables](../../.claude/skills/dx/references/wasm-interop/reference-tables.md#equality-reference-tables) hold packed integers, structs and arrays.
The compiler and [reader](../../.claude/skills/dx/references/wasm-reader/tables.md#equality-reference-tables) support nullable and non-null `eq/T`, `structref` and `arrayref` slots.
Bulk copies can widen entries while preserving object identity.
Imports require the same element type and nullability.

[Exception reference tables](../../.claude/skills/dx/references/wasm-interop/reference-tables.md) let one module save a caught exception and another rethrow it with the original tag and payload.
The [Wasm reader](../../.claude/skills/dx/references/wasm-reader/tables.md#exception-reference-tables) preserves table nullability, imports and segments.
Rethrowing a null entry traps.

## Table types and element segments

A [table call](../../.claude/skills/dx/references/wasm-interop/indirect-calls.md) can request an anonymous Wasm signature with a literal `:wasm/type (FnRef ...)` on a typed or erased function table.
The [reader](../../std/wasm.dx) uses this form to preserve runtime signature checks when an anonymous target differs from the stored type.

[Wasm tables](../../.claude/skills/dx/references/wasm-interop/function-tables.md) accept an optional index type before the element type.
The default is `i32/T`.
Wide tables use `i64/T` for slots, sizes, growth and active element offsets.
[Table tests](../../tests/standalone/table.test.dx) cover mixed-width copies and initialization from 32-bit segment positions.
[Emission checks](../../tests/signatures.mjs) validate the full unsigned range and reject width mismatches at link time.

Wasm recovery carries each table’s address type through active segments, indirect calls and bulk operations.
[Reader tests](../../tests/standalone/wasm.test.dx) preserve the full unsigned range.
[Linked modules](../../tests/wasm/cli-callback-recovery/wide.wast) share updates between original and rebuilt code and trap on out-of-range indices.

Active element segments accept an optional reference type between the offset and the entries.
The compiler validates the entries against that type and the segment against the table before emitting the declared segment type.
A typed table call can request a related named signature and the runtime checks the selected entry.
The [callback table tests](../../tests/wasm/callback-subtype-recovery/table.sh) compare original and rebuilt providers and consumers, including shared updates, active and passive initialization, tail calls and traps.

Use `(table/call slots i [i32/T] i32/T :wasm/type Step 40)` to select a [named callback](../../.claude/skills/dx/references/types/native.md) in an erased function table.
The annotation also works on `table/call-values`.
Recovery retains the named type and checks the written argument and result types.
The [mixed table tests](../../tests/wasm/cli-indirect-recovery/unit.dx) check both directions of a runtime signature mismatch and distinguish a single unit from zero results.
A literal anonymous callback requires matching written operands, stable signatures and storage without checked callback fields.
This explicit dispatch retains the effects of an indirect call.
An inferred or named call on a typed table still checks compatibility with its element type.

Recovery preserves ordinary and tail calls through a table of [named callbacks](../../.claude/skills/dx/references/types/native.md).
The [dispatch tests](../../tests/wasm/cli-callback-recovery/results.sh) exercise imported functions returning zero or two results.
The [reference checks](../../tests/wasm/cli-callback-recovery/imports.sh) exercise a single external reference result.
Calling a named table entry with a distinct ordinary signature still traps before invoking the host.

The compiler compares table bounds as unsigned integers from zero through 2³²−1 or 2⁶⁴−1 according to the declared index type.
The [table tests](../../tests/wasm/table-limits/check.dx) inspect the emitted limits without allocating the tables.

[Passive element segments](../../tests/reference-array-recovery.mjs) initialize all four recursive array layouts in whole-module and selected-export recovery.
The checker validates segment types even for empty ranges and runtime checks cover bounds, dropped segments and shared references.
Each instance allocates inline segment elements once and repeated reads create fresh parents sharing the same child.

## Private element segments

Use `(passive-elements/private seed Row [(new Row 42)])` to keep a segment in its declaring namespace.
The owner can use a private element type and initialize tables or arrays from the segment.
Other namespaces can call a public function that reads the entries but cannot access or drop the segment directly.
Public and private segments share one set of names within each namespace.
The [execution tests](../../tests/wasm/passive-elements/check.wast) check that dropping a private segment affects only the current instance.
Run `tests/run-wasm.sh passive-elements elements-command` to check shared segments in modules and commands.
The [segment reader](../../tests/wasm/passive-elements/inspect.dx) compares callback indices with the exported functions and checks that the large fixture crosses index 127.

## Table diagnostics

[Typed table calls](../../.claude/skills/dx/references/wasm-interop/indirect-calls.md) report signature mismatches at the parameter list, individual parameter or result annotation.
The checker reports incompatible table and element transfers at the source operand with both element types.
It distinguishes a table bound outside the declared index range from a maximum below the minimum.

## Indirect calls and table defaults

The compiler supports `table/call` and `table/call-values` on typed and erased function tables.
An erased table can hold different signatures in different slots, as in the [native result tests](../../tests/native-results.test.dx).
Tables of `extern/T` and `(Nullable extern/T)` preserve host object identity across element segments and arrays.
The [external reference checks](../../tests/wasm/extern-refs/check.dx) observe the same slots through the imported table and its re-export before and after growth.
The [link checks](../../tests/wasm/extern-refs/check.wast) reject nullable arguments or results where a non-null handle is required and reject a function table in place of an external table.
The compiler supports `exception`, `structref` and `arrayref` globals.
A table default can read an immutable imported global while a segment can also read an immutable local global.
Run `tests/run-wasm.sh constants` for [reference identity and signed 31-bit wrapping](../../tests/wasm/constants/check.dx).
The [fixture](../../tests/wasm/constants/tables.dx) initializes a table from an imported integer and overwrites the second cell from a local constant.
The driver checks both cells across the signed 31-bit boundaries and checks reference identity before and after applying a passive element segment.
The compiler checks every nested global read in `i31/from-i32`, including operands of addition, subtraction and multiplication.

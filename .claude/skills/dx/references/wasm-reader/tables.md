# Globals, reference tables and active segments

[Documentation](../../../../../docs/index.md) · [Reading and recovering Wasm](../wasm-reader.md) · [Glossary](../../../../../docs/glossary.md)

Recovery retains the type of a [record or array global](../wasm-interop/globals.md) across imports, exports, reads and writes.
Initializers support a compatible null or a read of an earlier immutable global.
A child global can supply a reference to any declared ancestor, including through intermediate aliases.
Recovery emits an explicit `as` view and retains the original allocation when selecting only the alias.
A nullable source requires a nullable destination.
Mutable global imports still require the exact declared reference type.
A read of a mutable global captures the reference at the instruction, even if a later write replaces the global before the reference is used.
The standalone `gc-recovery` checks compare sharing through table defaults, global aliases and selected exports.
[Table defaults and segment entries](../wasm-interop/reference-tables.md#allocating-table-entries) use the same constructor checks as globals.
Validate a constructor against the declared segment type before widening it to an active table’s slot type.
An erased destination such as `eqref` could otherwise hide a mismatch between two concrete record types.
The reader recovers `struct.new`, `struct.new_default`, `struct.new_desc` and `struct.new_default_desc` in global initializers, including nested records, integer arithmetic and exact floating-point bits.
It checks field types and retains earlier immutable dependencies when selecting one export.
Global initializers also support `array.new_fixed`, `array.new` and `array.new_default`.
Repeated reference values retain their identity and empty literals keep their element type.
When a record or array contains `ref.func`, selecting an export follows the callback and the globals it reads.
A callback can read the global that contains it without duplicating the function or the global.

## Concrete record and array tables

The reader emits a visible record or array declaration for a [concrete table](../wasm-interop/reference-tables.md#concrete-record-and-array-tables) or element segment.
Equivalent Wasm layouts share the recovered declaration.
A copy preserves the object reference and a write through either alias changes the shared object.
The reader checks typed null initializers against the declared element layout and preserves nullability on reads.
Run the standalone `gc-recovery` checks to exercise both directions of linking between original and recovered modules.

## Exception reference tables

The reader maps `exnref` to `(Nullable exception)` and `(ref exn)` to `exception`.
Both `ref.null exn` and `ref.null noexn` give a null exception reference.
The `none` heap belongs to a separate hierarchy.
Keep the table’s nullability on import and export, including when selecting a table with an immutable imported global as its initializer.

See [exception reference tables](../wasm-interop/reference-tables.md) for dX syntax.
Run `tests/run-wasm.sh gc-recovery` to check saving, copying, growing and rethrowing.
Use a second tag with the same signature to distinguish tag identity from payload compatibility.
Keep the exception inside Wasm and compare the handler’s result.

## Equality reference tables

The reader recovers tables of either index width over the abstract `any`, `eq`, `struct`, `array` and `none` heaps.
The [null-only type](../types/nullable.md#null-only-internal-references) preserves `nullref` as `(Nullable none/T)` across tables, globals, signatures and aggregate storage.
A global of this type accepts `ref.null none` and rejects `ref.null eq` because the initializer’s static heap is wider.
Use `any/T` for `(ref any)` and `(Nullable any/T)` for `anyref`.
Recover widening to the any heap with `any/of-ref`.
Reject `ref.eq` on these slots until narrowed, even for two `ref.null any` operands.
A nullable `eqref` slot becomes `(Nullable eq/T)`.
A non-null `(ref eq)` slot becomes `eq/T`.
The corresponding abstract struct and array types are `structref` and `arrayref`.
These names describe the heap.
Nullability always uses `Nullable` in dX.

For active segments, check each initializer against the segment type before widening it to the destination table type.
For example, a segment of `structref` values may initialize an `eqref` table.
An array reference in that segment must still fail.
Keep a passive segment’s own type because several tables or arrays can use it.
The [executable examples](../wasm-interop/reference-tables.md#equality-reference-tables) compare references at the same nullability and use an array with stable runtime identity for the concrete cast.

Run `tests/run-wasm.sh gc-recovery arrays` to check original and rebuilt providers and clients in both directions.
Include a provider with a narrower element type and the same limits to test import invariance independently of table size.

## Packed integer tables

The reader maps `i31ref` tables to `(Nullable i31/T)` and `(ref i31)` tables to `i31/T`.
It keeps null distinct from packed zero and preserves the low 31 bits when packing a word.
An initializer can use `ref.i31` after an i32 constant, an immutable imported global read or constant addition, subtraction and multiplication.
A segment may also reference immutable local globals.
Selecting a table by its export name retains the globals needed by its initializer and active segments.

See [packed integer tables](../wasm-interop/reference-tables.md#packed-integer-tables) for dX syntax.
Run `tests/run-wasm.sh gc-recovery cli-null-recovery` to compare original and reconstructed providers and clients.
Check the same passive segment in a table and an array when changing element widening.

## External reference tables

The reader recovers `externref` tables as `(Nullable extern/T)` tables and `(ref extern)` tables as `extern/T` tables.
Selecting an exported table preserves its limits, import binding, initialization and active segments.
A local non-null external table needs a seed from an immutable imported global.
Active and passive segments can also read immutable local external globals.
Active offset expressions must match the table index type.

Recovered reads, writes, growth, fills and copies preserve handle identity.
A non-null entry may flow into a nullable slot.
The reader emits `ref/nullable` when a global read needs widening, including when an active segment has a narrower type than its destination.
A nullable segment may contain `ref.null extern` or `ref.null noextern`.
The reader rejects indirect calls through external tables and transfers between external and function tables.

See [external reference tables](../wasm-interop/reference-tables.md#external-reference-tables) for dX syntax.
Run `tests/run-wasm.sh gc-recovery cli-null-recovery` for runtime checks and cross-module linking.

## Active segment offsets

The reader recovers offsets for active element and data segments.
Each offset uses the address type of its destination table or memory, either i32 or i64.
Literals, immutable global reads, addition, subtraction and multiplication must all match that width.
A folded i32 offset prints as an unsigned address, so a negative bit pattern still traps when out of bounds.

Selecting just a table or memory retains imported globals used by the offset, including through local initializers.
Placement depends on the imports at instantiation.
Test the same rebuilt module with different values, overlapping segments and a write past the end.
Use `tests/run-wasm.sh wasm-interface` for both tables and memories.
An invalid offset reports `UnsupportedTable` for elements or `DataSection` for data.

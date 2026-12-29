# Linear memory and segments

[Specification](../../spec.md) · [Wasm types and recovery](index.md#wasm-types-and-recovery) · [Glossary](../glossary.md)

## Active and passive segments

Active element segments run in declaration order before startup, even when two imports refer to the same host table.
The compiler applies [data and element segments](../../tests/wasm/constants/segments.dx) from dependencies before their importers.
If writes overlap, the last write wins.
The self-hosted compiler validates all passive data but emits only segments referenced by reachable instructions.
A named segment has one lifetime across namespace aliases, independent of other segments and [array literals](elimination.md) with the same contents.
Active segment offsets accept immutable globals and constant addition, subtraction and multiplication at the target address width.
The compiler supports passive function-reference segments shared by `table/init`, `array/from-elements`, `array/init-elements` and `elements/drop`.
A drop empties the segment in that instance and preserves references already copied into tables or arrays.

## Address types, alignment and lanes

The compiler supports local and imported [linear memory](../../.claude/skills/dx/references/wasm-interop/memory.md).
The address type defaults to `i32/T`.
Use `i64/T` for Memory64 and `:page-size 1` for one-byte pages.
Shared memories require a maximum.
Atomic operations require natural alignment and include packed updates, compare-exchange, waits, notifications and fences.
Scalar and vector loads and stores take optional `:offset` and `:align` immediates.
Vector lane loads and stores take the address, vector and literal lane index in that order.
A lane load returns the updated vector.
A lane store returns `unit/T`.

## Data segments and packed bytes

Active `data` segments apply in declaration order before startup.
Active and passive data can mix bytes, UTF-8 text, packed integer and floating-point runs and fixed-width lane groups.
The compiler accepts named `passive-data` segments and the bulk operations `memory/init`, `data/drop`, `memory/copy` and `memory/fill`.
The compiler can construct and update packed byte arrays and numeric arrays from those segments.

## Growth and copying

Use the memory’s address type for growth and the destination and length of `memory/fill`.
For `memory/init` only the destination follows the memory width.
For `memory/copy` each address follows its own memory and the length uses the narrower type.

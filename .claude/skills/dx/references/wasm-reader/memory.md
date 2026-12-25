# Atomic operations, linear memory and data

[Documentation](../../../../../docs/index.md) · [Reading and recovering Wasm](../wasm-reader.md) · [Glossary](../../../../../docs/glossary.md)

Match `(Atomic op field arg)` to inspect an atomic memory instruction.
The argument is a `MemoryArgument` with a memory index, alignment exponent and unsigned offset.
`AtomicOp` distinguishes load, store, add, sub, and, or, xor, exchange, compare-exchange, wait and notify.
Wait32 and wait64 use the full-width fields.
Notify uses `I32`.
The operand-free `AtomicFence` is separate.
Its reserved byte must be zero.
`InvalidFenceFlags` points at an invalid byte.

| AtomicField | Bytes accessed | Value type |
|---|---:|---|
| `I32`, `I64` | 4, 8 | i32, i64 respectively |
| `I32Byte`, `I32Half` | 1, 2 | i32 |
| `I64Byte`, `I64Half`, `I64Word` | 1, 2, 4 | i64 |

The decoder preserves the encoded alignment.
Source recovery requires natural alignment and checks that offsets fit the memory address width.
Updates return the previous field value, zero-extended for packed fields.
Stores and fences have no stack result.
Wait and notify return i32.
A wait timeout is always i64.

Run `tests/run-wasm.sh atomic-recovery` for [raw encodings](../../../../../tests/wasm/atomic-recovery/encoding.dx) and [memory32 and memory64 comparisons](../../../../../tests/wasm/atomic-recovery/run.sh) without Node.
Compare the printed atomic opcodes too.
A single-threaded value test can miss an ordinary load substituted for an atomic one.
Use a zero timeout for deterministic wait tests without a worker.

## Linear memory and data

The body reader represents full-width integer accesses with `I32Load`, `I32Store`, `I64Load` and `I64Store`.
Each carries one memory argument.
A `wasm/MemoryArgument` carries the unsigned memory index, the encoded alignment exponent (`alignment-log2`) and all 64 unsigned offset bits in an i64.
For example, `i32.load $m1 offset=8` from memory index 1 has fields `1`, `2` and `8` at natural alignment.
An omitted memory index selects memory zero.
Reserved flag bits report `InvalidMemoryFlags` at the flags field.
Declaration recovery emits each accessed memory with its address width, limits, sharing and explicit page size.
It emits Memory64 limits above 2⁵³−1 as exact i64 literals.
An access takes an i32 address on memory32 or an i64 address on memory64.
Its opcode determines the value width independently.
The reader emits offsets above 2³²−1 with `i64/literal` to preserve every offset bit.
An imported memory retains its host labels.
A locally declared memory starts with fresh storage on each instantiation.
Active data segments initialize their target in binary order, including memories used only during initialization.
An i32 memory requires an `i32.const` offset.
Memory64 requires `i64.const`, which recovers as an exact signed literal, for example `(data seed heap (i64/literal "7") [42])`.
A mismatched offset width reports a data-section error.
Use `(data seed heap 4 [1 2])` to name an active segment.
Its bytes initialize memory during instantiation, then the segment is empty.
A passive segment such as `(passive-data seed [1 2])` keeps its bytes until `(data/drop seed)`.
Recovered code copies from either kind with `(memory/init heap seed destination source-offset length)`.
Source and destination bounds are checked before any bytes are written.
Dropping a segment twice succeeds, and a zero-length copy from offset zero still succeeds after a drop if the destination is in bounds.
Expression-only recovery reports `UnsupportedMemory` with the memory index.

`F32Load`, `F64Load`, `F32Store` and `F64Store` use the same memory argument.
Recovery emits operations such as `(memory/load-f32 heap :offset 3 :align 1 p)`.
Alignment can be up to four bytes for f32 or eight for f64.
Loads preserve the bits observed at the instruction, including NaN payloads.

Vector loads and stores carry the same memory argument.
For example, match `(V128Load8x8S arg)` for a widening read or `(V128Store32Lane arg lane)` for a single-lane write.
Lane indices follow the entire memory argument, including any explicit memory index and offset.
Recovery preserves the address width, memory index, unsigned offset and alignment.
A lane load consumes both an address and the original vector, then returns a vector.
A lane store consumes the same inputs and leaves no stack value.

Packed i64 instructions carry the same memory argument.
For example, `I64Store16` recovers as `memory/store-i64-as-i16`.
Read the slot with `memory/load-i16-as-i64` for sign extension or `memory/load-u16-as-i64` for zero extension.
An 8-, 16- or 32-bit slot allows alignment up to 1, 2 or 4 bytes respectively.

The body reader exposes `(MemorySize index)` and `(MemoryGrow index)`.
Recovered code reads the current page count with `(memory/size heap)`.
An attempt to grow by `delta` pages with `(memory/grow heap delta)` returns the previous size on success or −1 on failure.
New pages start at zero.
Reads before a grow retain the earlier count, and a grow whose result is discarded still takes effect.
For a Memory64 declaration or import the delta and the page count are i64.
For example, `(i64/low-bits (memory/size m0))` reads the low 32 bits of the page count.
Recovery emits the `i64/T` marker, accepts standard-page limits up to 2⁴⁸ and preserves the shared marker and host import names.

The reader decodes `(MemoryCopy destination-memory source-memory)` and `(MemoryFill memory)`.
Declaration recovery emits `memory/copy` and `memory/fill` for either memory width.
Each copy address has the width of its own memory, and the count has the narrower width.
Fill uses the memory width for its destination and count and an i32 for the byte value.
For `memory/init` only the destination uses the memory width.
The segment offset and count are i32 even on Memory64.
Overlapping copies preserve the original source bytes, and fill uses the low eight bits of its value.
Either instruction traps before writing if a range exceeds the memory bounds.

The body reader represents bulk data instructions as `(MemoryInit data-index memory-index)` and `(DataDrop data-index)`.
Declaration recovery preserves the order of active and passive segments and checks the data-count section against the data section.
Each data instruction in a recovered body needs an index within the declared count, including instructions after an unconditional return.

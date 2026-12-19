# Shared memory and memory64

[Documentation](../../../../../docs/index.md) · [Wasm interfaces](../wasm-interop.md) · [Glossary](../../../../../docs/glossary.md)

Declare shared memory with `(memory heap 1 2 :shared)` or import it with `(import/memory heap "env" "heap" 1 2 :shared)`.
Both require a maximum page count.
Memory64 accepts the same marker, as in `(memory heap i64/T 1 2 :shared)`.
Each instance importing the same host memory observes the same cells.
`dx run` enables shared memory.
When invoking Wasmtime directly use `-W threads=y,shared-memory=y`.
Add `custom-page-sizes=y` to the same flag when a memory declares an explicit page size.

Atomic memory operations take optional `:offset` and `:align` immediates after the memory name in either order.
Offset rules match scalar accesses.
Omit alignment or give exactly the field width in bytes.
The compiler rejects smaller and larger alignments.
For example, `(memory/atomic-load-u32-as-i64 heap :offset 4 :align 4 p)` reads four bytes and returns i64.
Notify and wait32 require four-byte alignment.
Wait64 requires eight.
The effective address must be naturally aligned at runtime.

Use `(memory/atomic-store-i32 heap address value)` and `(memory/atomic-load-i32 heap address)` for a four-byte cell.
The corresponding `-i64` forms operate on eight bytes.
Addresses use the memory’s declared width.
Atomic accesses require natural alignment.
A four-byte cell starts at a multiple of four and an eight-byte cell at a multiple of eight.
Misaligned and out-of-bounds accesses trap.

Use `(memory/atomic-add-i32 heap address delta)` to add to a four-byte cell and return its previous value.
Addition wraps at the cell width.
`(memory/atomic-compare-exchange-i32 heap address expected replacement)` returns the previous value on every call and stores the replacement only if the previous value equals `expected`.
Both operations have `-i64` forms for eight-byte cells and use the declared memory address type.

Use `memory/atomic-sub-i32`, `memory/atomic-and-i32`, `memory/atomic-or-i32`, `memory/atomic-xor-i32`, or `memory/atomic-exchange-i32` with a memory, address and operand.
Each returns the old cell value.
Subtraction wraps at the cell width.
Bitwise operations update individual bits.
Exchange always stores the operand.
All five have corresponding `-i64` forms.
For example, if a cell contains 6, `(memory/atomic-xor-i32 heap address 3)` returns 6 and leaves 5 in memory.

For packed atomic cells, prefix the ordinary unsigned load or truncating store with `atomic-`.
Use `memory/atomic-load-byte` or `memory/atomic-load-u16` for an i32 result, paired with `memory/atomic-store-byte` or `memory/atomic-store-i16`.
For an i64 result use `memory/atomic-load-u8-as-i64`, `memory/atomic-load-u16-as-i64` or `memory/atomic-load-u32-as-i64`.
Their stores are `memory/atomic-store-i64-as-i8`, `memory/atomic-store-i64-as-i16` and `memory/atomic-store-i64-as-i32`.
Loads zero-extend and stores keep the low bits.
Alignment follows the stored width, so a two-byte cell needs an even address even when it returns i64.

Packed atomic updates use `memory/atomic-OP-uWIDTH-as-iBITS`.
The supported width/result pairs are 8/32, 16/32, 8/64, 16/64 and 32/64.
Use `add`, `sub`, `and`, `or`, `xor`, `exchange` or `compare-exchange` for OP.
Each operation returns the old cell zero-extended to the result width.
All operands use that result type, and the update uses their low cell-width bits.
For example, when a byte contains 17, `(memory/atomic-compare-exchange-u8-as-i32 heap p 273 511)` returns 17 and stores 255.
A failed comparison also returns the old cell value.

Use `(memory/atomic-wait-i32 heap address expected timeout)` or `memory/atomic-wait-i64` on shared memory.
The timeout is an i64 count of nanoseconds.
A negative timeout waits indefinitely.
The i32 result is 0 for a wakeup, 1 for a mismatched value or 2 for a timeout.
Use `(memory/atomic-notify heap address count)` to wake up to an unsigned i32 count of waiters and return the number awakened.
Both waits require natural alignment and notify requires four-byte alignment.
`(atomic/fence)` emits a sequentially consistent fence and returns unit.

Declare a 64-bit linear memory with `(memory heap i64/T 1 3)`, or import one with `(import/memory heap "env" "bytes" i64/T 1 3)`.
With the default page size, counts use 64 KiB units and may range up to 2⁴⁸ for Memory64.
An omitted address type defaults to i32.
The memory determines the type of byte addresses, page counts returned by `memory/size` and `memory/grow` and the growth delta.
For an active segment use an i64 offset such as `(data heap (i64/literal "7") [42])`.

For `memory/fill`, the destination and length use the memory’s address type and the byte value is i32.
For `memory/init`, the destination uses that address type while the passive segment offset and length are i32.
For `memory/copy`, each address matches its own memory.
The length is i64 when both memories use i64 and i32 otherwise.

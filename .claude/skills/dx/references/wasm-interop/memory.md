# Memory and data segments

[Documentation](../../../../../docs/index.md) · [Wasm interfaces](../wasm-interop.md) · [Glossary](../../../../../docs/glossary.md)

Declare a Wasm32 linear memory with `(memory heap initial)` or `(memory heap initial maximum)`.
The default page size is 64 KiB, with up to 65,536 pages.
A module can use several memories.
Import package memories and passive data segments under the same source qualifier as other members.
`(memory/size heap)` returns its current size in pages as an i32.
The compiler accepts explicit `i32/T` and `i64/T` address types.

Use `:page-size 1` for one-byte pages or `:page-size 65536` for explicit 64 KiB pages on a declaration or import.
For example, `(memory heap 1 2 :page-size 1)` has one addressable byte before growth and two after growing by one page.
The page-size option and `:shared` can appear in either order.
With one-byte pages the maximum page count is 2³²−1 for Memory32 and 2⁶⁴−1 for Memory64.
For a Memory64 limit above 2⁵³−1, use the exact i64 bit pattern, for example `(i64/literal "-1")` for 2⁶⁴−1.

Use `(export "bytes" (memory heap))` to give a host access to the memory.
An alias such as `(export "view" (memory heap))` exposes the same object.
In JavaScript, `new Uint8Array(instance.exports.bytes.buffer)` reads and writes the bytes used by dX.
Recreate the view after the memory grows.

To accept a host memory, write `(import/memory heap "env" "bytes" 1 3)`.
Supply a JavaScript `WebAssembly.Memory` as `env.bytes` when instantiating.
Its current size must meet the minimum.
If the import specifies a maximum, the supplied memory needs a maximum no larger than that bound.
Re-exporting `heap` returns the same object.
The compiler supports memory imports and re-exports through a namespace alias.

Use `(data heap 16 [0 127 255])` for initial bytes.
A dependency initializes its bytes before the importing namespace writes to the same memory.
The declaration may precede `heap`.
The offset is an unsigned Wasm32 byte address computed from literals and immutable i32 globals.
The compiler accepts byte values and UTF-8 text in active and passive segments, including mixed lists such as `[0 "é" 255]`.
Use binary `+`, `-` or `*` for offsets such as `(+ (* (global/get index) 4) 8)`.
Wasm wraps each operation to 32 bits before checking the final range.
A bare literal offset must be nonnegative.
An arithmetic operand may also be a signed i32 literal.
Overlapping declarations apply in order before the start function.
An out-of-bounds segment traps when the host instantiates the module.

Inside an active or passive data list, use `(:i8 values ...)`, `(:i16 values ...)`, `(:i32 values ...)` or `(:i64 values ...)` to pack integer literals in little-endian order.
Each element may range from the signed minimum through the unsigned maximum for its width.
A bare byte still ranges from 0 through 255.
Runs concatenate with surrounding elements in source order, without alignment padding.
An empty run contributes zero bytes.
For example, `[7 (:i16 4660 -2) 9]` yields `07 34 12 fe ff 09`.
Wasm binaries store the resulting bytes, so declaration recovery renders a byte list.

In an i64 run, quote decimal integers to use the full range −2⁶³ through 2⁶⁴−1.
Alternatively, write the unsigned hexadecimal bit pattern in a string, as in `(:i64 "0x20000000000001" "0xffffffffffffffff")`.
A bare hexadecimal token supplies an unsigned magnitude through `0xffffffff`, so `(:i64 0xffffffff)` writes four `ff` bytes followed by four zero bytes.
Unquoted whole numbers are accepted from −(2⁵³−1) through 2⁵³−1.
The compiler rejects larger unquoted values because the numeric reader uses binary64.

Use `(:f32 "0.2" "-0")` or `(:f64 0.2 -0)` for IEEE 754 data.
The f32 parser rounds the quoted decimal directly to binary32.
A finite decimal that overflows the destination width is rejected.
Both widths accept `inf`, `-inf`, `nan` and signed NaNs with an explicit nonzero hexadecimal fraction, such as `-nan:0x1`.
Plain `nan` sets the quiet bit.
Explicit fractions retain every bit, including the quiet bit as supplied.

The compiler supports all six scalar runs and their corresponding lane groups.
A lane group always occupies 16 bytes and needs no vector operations in the consuming code.
A SIMD group uses a lane shape as its keyword.
The supported shapes are `:i8x16`, `:i16x8`, `:i32x4`, `:i64x2`, `:f32x4` and `:f64x2`.
Each group takes exactly one vector’s lanes, with the same literal rules as its scalar run.
In `(passive-data seed ["é" (:i32x4 1 2 3 4)])`, the UTF-8 bytes `c3 a9` precede the 16 lane bytes.
A text element contributes no terminator or padding.
Bare bytes can supply arbitrary binary contents.

Use `(passive-data seed [1 2 3])` to keep bytes for later copying.
`(memory/init heap seed destination source count)` copies from the segment into memory.
Use `(data/drop seed)` when the instance no longer needs the bytes.
The segment starts out available in each new instance and has length zero after a drop.
Dropping it again is harmless.
The self-hosted compiler checks every declaration and omits passive segments that no reachable instruction uses.
Dropping a segment through one namespace alias empties it for every alias in that instance.
Other segments with the same bytes and byte-array literals remain available.
A named active segment such as `(data used heap 0 [70])` has already been dropped when the start function runs.
The compiler accepts namespace aliases for memory and segment operands.

`(memory/grow heap delta)` returns the previous page count or −1 if the memory cannot grow.
The delta counts pages as unsigned and matches the declared address width.
For a memory declared with limits 1 and 3, growing by 2 returns 1.
Growing by another page then returns −1, and `memory/size` still reports 3.

Use `(memory/store-byte heap address value)` to write the low eight bits and `(memory/load-byte heap address)` to read them as an unsigned i32.
For example, storing −1 and reading the same byte yields 255.
A store returns unit.
The address is a byte offset, and out-of-bounds accesses trap.
Use `memory/load-byte-signed` for a signed byte.
For little-endian 16-bit fields use `memory/store-i16`, then `memory/load-i16` or `memory/load-u16` to choose the extension to i32.
For an i64 result, use `memory/load-i16-as-i64` or `memory/load-u16-as-i64`.
Use `memory/store-i64-as-i16` to truncate an i64 at the store.
These three forms also accept field widths 8 and 32 in their names.

Use `memory/load-i32` and `memory/store-i32` with the same byte offsets for four-byte little-endian values.
Unaligned addresses are valid.
For a one-page memory, 65,532 is the last valid starting address for either operation.

Use `memory/load-i64` and `memory/store-i64` for eight-byte values.
Both use the declared address width.
For example, `(memory/store-i64 heap 1 (i64/literal "-2"))` writes a negative i64 at an unaligned address.
An i64 load at that address recovers −2.

For floating-point memory use paired operations such as `(memory/store-f32 heap 3 value)` and `(memory/load-f32 heap 3)`.
Use `f64/T` in both names for double precision.
A same-precision load and store preserves the complete bit pattern, including NaN payloads.
Both use the declared address width.

Use `(memory/copy dst/heap src/heap destination source count)` across packages or supply the same memory twice for overlapping ranges.
Fill a range with `(memory/fill heap destination value count)`.
For example, filling with −1 writes 255 to each byte.
Both return unit and validate the complete range before writing.

Use `(byte-array/from-data segment offset length)` to copy a passive data slice into fresh packed storage.
To fill an existing buffer use `(byte-array/init-data segment buffer destination-offset source-offset length)`.
Use the imported module’s alias for a segment declared in another file.

For numeric storage, use `(array/from-data Element segment byte-offset count)` or `(array/init-data segment target destination-index byte-offset count)`.
The source offset counts bytes while the destination index and count measure elements.
For example, `(array/from-data i32/T seed 1 2)` reads bytes 1 through 8 as two little-endian integers.
The standalone compiler accepts i32, i64, f32, f64 and v128 elements and aliases of these types.
An out-of-bounds copy traps before changing any element.
Dropping the segment makes its source length zero for both memory and array operations in that instance.
Existing arrays keep their contents.

Run `tests/run-wasm.sh array-data array-data-command` for [module and command checks](../../../../../tests/wasm/array-data/run.sh).
The client compares the raw bits of every element after each trapping write, including negative zero in floating-point arrays.
The packed tests instantiate the same Wasm again to check that dropping an imported segment only affects its own instance.

Use `(memory/load-i32 heap :offset 8 :align 2 address)` or `(memory/store-i32 heap :offset 8 :align 2 address value)`.
Both immediate options are optional and can appear in either order.
Memory32 accepts an unsigned 32-bit offset.
Memory64 accepts a plain nonnegative integer through 2⁵³−1 or an exact `i64/literal` whose bits supply the unsigned offset.
For example, `:offset (i64/literal "-1")` encodes 2⁶⁴−1.
The compiler checks the original spelling before converting the offset.
For example, `:offset 10e-1` means one byte and `:offset 1e-400` is invalid.
Adding a dynamic address to the maximum offset traps if the sum overflows the address width.
For i32 loads and stores the alignment can be 1, 2 or 4 bytes.
The default offset is zero and the default alignment is four bytes.
Wasm checks the effective address including the static offset.

The compiler accepts these options for all scalar Wasm32 loads and stores.
Supply each option at most once between the memory name and the address.
Full-width i64, f32 and f64 loads and stores default to their natural alignment.
Allowed alignments are powers of two up to the number of bytes accessed.
A packed `memory/load-i32-as-i64` accepts alignments up to four bytes, while a full `memory/load-i64` accepts eight.
Ordinary unaligned addresses are valid even with natural alignment specified.

Byte and halfword accesses accept the same static offset and alignment options as `memory/load-i32`.
The maximum alignment is the access width in bytes.
For example, `(memory/load-i16 heap :offset 3 :align 1 p)` sign-extends the two bytes at effective address `p + 3`.
The body reader distinguishes signed and unsigned loads, and declaration recovery preserves each load’s extension and each store’s width.

## Vector memory options

All vector loads and stores accept `:offset` and `:align` after the memory name.
For example, `(memory/load16-lane heap :offset 3 :align 1 p v 7)` reads two bytes at `p + 3` into the last lane of `v`.
The index remains the final argument.
A full `memory/store-v128` accepts alignment 16.
Widening loads read eight bytes.
Splats, zero-extending loads and lane operations use the field width, so a 16-bit load allows alignment 1 or 2.
An alignment hint does not round the effective address.

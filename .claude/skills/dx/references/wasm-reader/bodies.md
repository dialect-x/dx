# Types, functions and code bodies

[Documentation](../../../../../docs/index.md) · [Reading and recovering Wasm](../wasm-reader.md) · [Glossary](../../../../../docs/glossary.md)

Use `(wasm/function-type bytes at end)` to read a function type starting at its `0x60` tag within the exclusive byte limit `end`.
On success, destructure the pair as `[signature next]`.
The `parameters` and `results` fields of `wasm/FunctionType` are declaration-order lists of `wasm/ValueType`.
The absolute offset `next` points just past the results, ready for another entry.
An unexpected tag reports `ExpectedFunction at`.
Indexed reference types retain their encoded index and nullability for later module validation.

Use `(wasm/composite-type bytes at end)` at the start of a function, struct, array or continuation type.
It returns `[composite next]` in the same exclusive byte range as `wasm/function-type`.
Match `Function` for the signature, `Struct` for fields in declaration order, `Array` for the element field or `Continuation` for its function type index.
Each `wasm/FieldType` has a `mutable` flag and a `storage` value of `I8`, `I16` or `(Value ty)`.
An invalid mutability byte carries its absolute offset.

For the storage restrictions on arrays of private records, see [private record casts](groups.md#private-record-casts).

Use `(wasm/type-section bytes)` to index the core WasmGC types in a module.
In the returned `wasm/TypeSection`, `types` is an array in module type-index order.
Each subtype exposes `final`, its optional `supertype` index and its `composite`.
The optional `describes` and `descriptor` fields preserve the unsigned type indices of custom descriptor clauses.
A type can describe one type and have its own descriptor.
When both prefixes occur, `describes` precedes `descriptor` after any supertype declaration.
A repeated or reversed prefix reports `UnsupportedComposite` at the offending byte.
Use `wasm/composite-type` at the bare layout tag after those prefixes.

Type section inspection does not check index bounds, reciprocal links within one recursion group or the requirement that both members be structs.
The function interface and source recovery check reciprocal links within each descriptor group.
Each descriptor must follow its record in the same group and have the same finality.
All members must be records with immutable numeric storage, including packed integers and vectors.
A malformed link or unsupported group reports `UnsupportedComposite` at its first descriptor clause even when the selection omits that group.
If an ordinary group drops an inherited link, the error points to that group’s first subtype declaration with a parent.
An unused valid group contributes no declarations to the recovered source.

The `groups` array records each group’s first type index, member count and whether it used an explicit recursion group.
An absent section yields two empty arrays.
Decoding preserves declared indices for later validation.
Use `(wasm/function-type-at section index)` to resolve a function signature.
The errors `UnknownTypeIndex` and `NotFunctionType` each carry the requested index.

Use `(wasm/function-type-indices bytes)` to decode section 3 into an `(array/T i32/T)`.
Each entry holds the unsigned type-index bits for one locally defined function, in declaration order.
Imported functions have their type indices in section 2.
An absent or empty function section yields an empty array.
A `wasm/FunctionSectionError` carries either a framing or LEB128 error in `Read`, or the offset of the first extra byte in `TrailingBytes`.
Resolving type indices and checking the number of code bodies belong to module validation.

Build a reusable export index with `(wasm/function-interface bytes)`, then call `(wasm/exported-function interface name)` for a `wasm/FunctionType`.
The index reads the section directory once and counts only function imports, including compact groups and exact function imports, before locally defined functions.
Building it checks that export names are unique and that each exported function refers to a function signature.
Looking up a missing name reports `UnknownExport name`.
Looking up a table, memory, global or tag reports `NotFunctionExport kind`.
This is an interface reader.
Validating instructions and function bodies is a separate operation.

Use `(wasm/code-bodies bytes)` to index section 10 in declaration order.
Each `wasm/CodeBody` has an `offset` at the first byte after its size prefix and a `length` covering both local declarations and instructions.
An absent or empty code section yields an empty array.
A body extending past the section reports `Read (PayloadOutOfBounds offset)`.
The index checks framing only, so it can locate bodies containing unknown instructions.

Use `(wasm/defined-functions bytes)` to pair each local function’s `type-index` with its `body` in declaration order.
The reader builds one section directory.
An absent section contributes zero entries.
The error `CountMismatch declarations bodies` carries the two counts, and `Section` wraps a section decoding error.

Use `(wasm/body-locals bytes body)` with a `wasm/CodeBody` from the same byte buffer.
The result contains the declaration-order list of local groups, their total unsigned `count` (excluding parameters) and the absolute `instructions-offset`.
Each group preserves its unsigned repetition count and numeric, vector or reference type.
Decoding stays inside the supplied span and reports the group that takes the total above 2³²−1.
It requires a byte at the instruction offset and leaves opcode validation to the caller.

The body reader exposes `I64Add`, `I64Sub` and `I64Mul`.
Declaration recovery emits `(i64/+ left right)`, `(i64/- left right)` or `(i64/* left right)`.
The right operand comes from the top of the Wasm stack.
Both operands must be i64, and the result retains the low 64 bits.

For i64 comparison, recovery emits `i64/is-zero`, the symbolic equality or signed ordering operator, or the named unsigned ordering operator.
Each yields an i32 zero or one in recovered Wasm code.
For example, `(if (i64/less-unsigned p0 p1) 1 0)` compares all 64 bits as unsigned values.

The i64 unary instructions recover as `i64/count-leading-zeros`, `i64/count-trailing-zeros`, `i64/count-ones`, `i64/sign-extend-8`, `i64/sign-extend-16` or `i64/sign-extend-32`.
Each consumes one i64 and produces an i64.
For example, sign-extending `0x180` from eight bits yields −128.

For 64-bit bitwise AND, OR and XOR, recovery emits `i64/&`, `i64/|` and `i64/^`.
Shifts use `i64/<<`, `i64/>>` (signed) and `i64/>>>` (unsigned).
Rotations use `i64/rotate-left` and `i64/rotate-right`.
Shifts and rotations use the low six bits of the i64 count, so 64 leaves the input unchanged and −1 acts like 63.

The reader exposes `F32Eq`, `F32Ne`, `F32Lt`, `F32Gt`, `F32Le` and `F32Ge`, with corresponding `F64` variants.
Recovery compares matching float operands at the original width and converts the dX boolean to Wasm’s i32 result.
[Executable comparisons](../../../../../tests/wasm/float-recovery/arithmetic.sh)

Float-to-integer instructions distinguish the float width, integer width, signedness and overflow behavior.
For example, `I64TruncF32U` recovers as `i64/truncate-f32-unsigned`, while `I64TruncSatF32U` uses `i64/truncate-saturating-f32-unsigned`.
A negative fraction greater than −1 truncates to unsigned zero.
Dropping a trapping conversion still evaluates it in instruction order.
[Executable boundary and trap tests](../../../../../tests/wasm/float-recovery/truncation.sh)

Integer-to-float conversions record both widths and the integer signedness.
For example, `F32ConvertI64U` recovers as `f32/from-i64-unsigned`, and `F64ConvertI32S` uses `f64/from-i32`.
The result is rounded directly to its destination width.

Match `F32DemoteF64` or `F64PromoteF32` for width-changing float conversions.
Each consumes the source width and pushes the destination width.
For a bit-preserving conversion from an integer, match `F32ReinterpretI32` or `F64ReinterpretI64`.
[Executable conversion cases](../../../../../tests/wasm/float-recovery/conversions.sh)

Match `F32Ceil`, `F32Floor`, `F32Trunc`, `F32Nearest` and `F32Sqrt` for f32 rounding and square root.
The corresponding `F64` variants take and return f64.
Recovered code uses the numeric module’s `ceil`, `floor`, `truncate`, `nearest` and `sqrt`.
[Executable float round trips](../../../../../tests/wasm/float-recovery/arithmetic.sh)

Match `F32Add`, `F32Sub`, `F32Mul`, `F32Div`, `F32Min` and `F32Max` for scalar f32 arithmetic, or their `F64` counterparts for f64.
Recovery emits the qualified dX operator at the original precision.
For example, a recovered `f64.div` uses `(f64// numerator denominator)`.
[Executable float round trips](../../../../../tests/wasm/float-recovery/arithmetic.sh)

Match `F32Abs`, `F32Neg` or `F32CopySign` for the f32 sign instructions and their `F64` counterparts for f64.
Recovery uses `abs`, `neg` and `copy-sign` in the matching numeric module.
The operand widths must match the opcode.
A NaN keeps its payload, and copying a negative sign onto positive zero yields negative zero.

For i64 division and remainder, match `I64DivS`, `I64DivU`, `I64RemS` or `I64RemU`.
Recovery emits `i64//`, `i64/div-unsigned`, `i64/%` or `i64/rem-unsigned`, respectively.
Signed division truncates toward zero.
A zero divisor traps even if the result is dropped.
Signed division of −2⁶³ by −1 also traps, while its signed remainder is zero.

Match `I64ExtendI32S` or `I64ExtendI32U` to recognize integer widening.
Recovery emits `(i64/from-i32 x)` or `(i64/from-i32-unsigned x)`.
Both keep the low 32 bits.
The signed form copies bit 31 into the upper half and the unsigned form fills it with zeros.

Match `(I64Const n)` for a signed i64 immediate and `(I32WrapI64)` for conversion to its low 32 bits.
For example, recovery emits `(i64/low-bits (i64/literal "9007199254740993"))`, which returns 1.
The decoder accepts sign-extended padding through ten bytes.
At byte ten, continuation reports `LengthTooLong` and an invalid sign extension reports `LengthOverflow`, both at that byte’s offset.

Use `(wasm/body-instructions bytes body)` to decode instructions after the local declarations, including nested control flow.
The returned list preserves instruction order and includes the final `End`.
Integer instructions include `LocalGet` with an unsigned index carried in i32, `I32Const` with a signed i32 and i32 arithmetic, bitwise, shift and rotation instructions.
The unary forms `i32/count-leading-zeros`, `i32/count-trailing-zeros` and `i32/count-ones` consume one operand.
For a zero operand they return 32, 32 and 0 respectively.
The reader reconstructs `i32.extend8_s` and `i32.extend16_s` as `i32/sign-extend-8` and `i32/sign-extend-16`.
Each discards the upper bits and extends the low byte or low 16 bits to a signed i32.
Reverse compilation spells the bitwise operations `i32/&`, `i32/|` and `i32/^`.
Signed division and remainder reconstruct as `i32//` and `i32/%`.
Their unsigned forms are `i32/div-unsigned` and `i32/rem-unsigned`.
Shifts reconstruct as `i32/<<`, `i32/>>` (signed) and `i32/>>>` (unsigned).
Rotations use `i32/rotate-left` and `i32/rotate-right`.
All five use the low five bits of the count.
The decoder checks immediate encodings and body boundaries.
Stack typing and local index validation require the function signature and are outside this operation.

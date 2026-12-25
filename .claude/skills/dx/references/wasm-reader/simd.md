# SIMD operations and recovery tests

[Documentation](../../../../../docs/index.md) · [Reading and recovering Wasm](../wasm-reader.md) · [Glossary](../../../../../docs/glossary.md)

Match `(V128Const data)` to get a fresh 16-byte buffer in Wasm memory order.
The reader accepts padded unsigned LEB128 subopcodes.
A truncated literal reports `Read (UnexpectedEnd end)` at the declared boundary, even when more bytes follow in the module.
An unknown SIMD subopcode reports `UnsupportedOpcode` at the prefix.

Recovery uses `v128/T` for vector parameters, results, locals and globals.
Constants become `(v128/literal [...])`.
The reader maps `V128Not`, `V128And`, `V128AndNot`, `V128Or` and `V128Xor` to `v128/~`, `v128/&`, `v128/and-not`, `v128/|` and `v128/^`.
The three inputs of `V128BitSelect` are the first vector, second vector and mask.
`V128AnyTrue` converts the dX predicate back to Wasm's i32 result.

The six splats use the shape's scalar input and return `v128/T`.
The reader emits `I8x16Splat`, `I16x8Splat` and `I32x4Splat` for i32 inputs, `I64x2Splat` for i64, `F32x4Splat` for f32 and `F64x2Splat` for f64.
Recovery emits the corresponding operation such as `(i8x16/splat p0)`.
Narrow integer splats keep the low bits.
Floating-point splats preserve signed zero and NaN payloads.

## SIMD lanes and byte permutations

Lane instructions carry one immediate byte.
Match `(I8x16ExtractLaneS lane)` or `(I8x16ExtractLaneU lane)` for signed or unsigned extraction.
The same suffixes apply to i16x8.
Other shapes use a single extract case such as `(F32x4ExtractLane lane)`.
All six shapes have a replacement case such as `(I64x2ReplaceLane lane)`.
Recovery emits a literal index between the vector and the replacement scalar.
Narrow extraction returns i32, so test the sign bit by observing the full i32 before narrowing.

`(I8x16Shuffle mask)` holds 16 bytes.
Each index selects a byte from the left vector (0–15) or the right vector (16–31).
Duplicates are valid.
A complete mask with an invalid index reports `InvalidLaneIndex` at the first bad byte.
A single lane outside its shape uses the same error.
Truncated immediates report `Read (UnexpectedEnd end)`.
Only the subopcode uses LEB128.

`I8x16Swizzle` and `I8x16RelaxedSwizzle` take both vectors from the stack.
Standard swizzle produces zero for indices above 15.
Compare relaxed swizzle on indices below 16 when checking exact output across engines.

## SIMD comparisons

Match `(LaneCompare shape comparison)` for all 48 comparison instructions.
Shapes are `I8x16`, `I16x8`, `I32x4`, `I64x2`, `F32x4` and `F64x2`.
All support `Eq`, `Ne`, `Lt`, `Gt`, `Le` and `Ge`.
Integer shapes up to 32 bits also support `LtU`, `GtU`, `LeU` and `GeU`.
Recovery emits a vector mask.
A true lane has every bit set.

## SIMD arithmetic and conversions

The reader groups operations by their operand and result types.
The lane shape is the prefix of the dX call.
For widening and narrowing it describes the destination lanes.

| Instruction pattern | Stack inputs in source order | Recovered example |
|---|---|---|
| `(LaneUnary shape op)` | one vector | `(i32x4/widen-high-unsigned v)` |
| `(LaneBinary shape op)` | two vectors | `(i16x8/add-saturating a b)` |
| `(LaneShift shape op)` | vector, i32 count | `(i64x2/>>> v count)` |
| `(LaneReduce shape op)` | one vector | `(i8x16/bitmask v)` |
| `(LaneTernary shape op)` | three vectors | `(f32x4/relaxed-mul-add a b c)` |

Unary, binary, shift and ternary operations produce vectors.
Reductions produce i32.
The reader emits `(if (i16x8/all-true v) 1 0)` for the predicate and keeps the bits of `bitmask` unchanged.
Relaxed instructions retain their relaxed spelling.
For exact comparisons across engines, use inputs with a single permitted result, including exactly representable multiply-adds and all-zero or all-one selection masks.

## Testing vector recovery

Group related operations as named exports of one module.
Use `wasm/all-declarations` to recover the group, compile once and compare each export by name.
Include less-than, equal and greater-than inputs alongside signed zeros and NaNs.
With only unordered or equal lanes, swapping the operands can pass unnoticed.

Run `tests/run-wasm.sh simd-recovery` for padded encodings, diagnostic checks and execution with Wasmtime.
Both `wasm-bodies` and `wasm-interface` include this group.
Add arithmetic fixtures to [arithmetic.dx](../../../../../tests/wasm/simd-recovery/arithmetic.dx) and padded subopcodes to the independent [opcode table](../../../../../tests/wasm/simd-recovery/opcode.dx).
The [observer](../../../../../tests/wasm/simd-recovery/check.dx) compares all 128 result bits inside Wasm with `v128.xor` and `v128.any_true`.
Use different values for each operand to catch reversed arguments.

After extending `Instruction` or `ExpressionError`, run `tests/run-wasm.sh wasm-bodies` even for a diagnostic-only change.
The embedded dX helpers `report-instructions` and `expression` in [wasm-sections.mjs](../../../../../tests/wasm-sections.mjs) match those enums exhaustively.
Assign a distinct report value and assert it on a fixture.

When adding support for a Wasm instruction, search `tests/wasm/cli-*recovery*` for the WAT mnemonic as well as the dX spelling.
A whole-module failure test may use that instruction in an unexported helper.
Check that the helper now survives whole-module recovery, that a named selection can omit it and that another unsupported case still exercises the original error.

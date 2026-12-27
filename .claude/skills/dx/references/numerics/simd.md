# SIMD arithmetic and conversions

[Documentation](../../../../../docs/index.md) · [Numeric operations](../numerics.md) · [Glossary](../../../../../docs/glossary.md)

Import a lane module for construction and runtime indexing.
Each module exposes `T` as an alias of `v128/T`.
The operation chooses the lane interpretation, so a comparison mask from one shape can feed another shape without a conversion.
Changing the alias never converts the numeric values.

| Import | Lanes | Value supplied to `pack` and returned by `lane` |
| --- | ---: | --- |
| `std/i8x16` | 16 | `i32/T` |
| `std/i16x8` | 8 | `i32/T` |
| `std/i32x4` | 4 | `i32/T` |
| `std/i64x2` | 2 | `i64/T` |
| `std/f32x4` | 4 | `f32/T` |
| `std/f64x2` | 2 | `f64/T` |

`pack` takes one value per lane in increasing order.
`init` calls its initializer once per index starting at zero.
The two narrow integer shapes keep the low bits and sign-extend on read.
Use `lane-unsigned` on those shapes for zero extension.
`lane` traps on an invalid index and `maybe-lane` returns `None`.
For a known literal index, `extract-lane` selects the instruction directly.

```dx
(import std/f32x4 :as samples)

(test "scale a batch and read the third sample"
  (let/* [
    (batch (samples/init (lambda [i] (f32/from-i32 (+ i 1)))))
    (scaled (samples/* batch (samples/splat (f32/from-i32 2))))]
    (f32/= (samples/lane scaled 2) (f32/from-i32 6))))
```

The [motion package](../../../../../support/vendor/physics/motion.dx) stores each coordinate in a separate array of vectors.
Keep a batch packed across steps and extract lanes at the boundary.
Mask or exclude unused lanes before a reduction.
Use standard SIMD operations for reproducible simulations and compare against scalar results at every step.

For a recurrence over time, put independent series in adjacent lanes as in the [indicator package](https://github.com/dialect-x/pkg/tree/main/stable/finance/technical-analysis).
Inspect the emitted loop with `wasm-tools print` before assuming small helpers were inlined.
Compare [resident computation and calls through the host adapter](../../../../../bench/simd.md#paired-indicators) separately to identify allocation and copy costs.

Use `i32x4/splat` to construct a `v128/T`, `i32x4/extract-lane` to read a lane and `i32x4/replace-lane` to produce a modified vector.
All SIMD shapes support `+` and `-`.
A pipeline supplies the first runtime operand of a SIMD instruction.
Write lane indices and shuffle masks in their usual positions after that operand.
For example, `dx type` reports `(-> v128/T i32/T v128/T)` for `i32x4/replace-lane` because the lane index is fixed at compile time.

```dx
(test "double every lane and read one result"
  (= (|> 21
    i32x4/splat
    (i32x4/* (i32x4/splat 2))
    (i32x4/extract-lane 2)) 42))
```

Integer arithmetic wraps at lane width.
Use `*` on i16x8, i32x4, i64x2 or either floating-point shape.
Use `f32x4//` and `f64x2//` for lane division.
Move all 16 bytes through Wasm32 memory using `memory/load-v128` and `memory/store-v128`.
All six shapes support splat, extraction and replacement.
The lane argument follows the vector and must be a literal from zero through the lane count minus one.
For i8x16 and i16x8, splat and replacement take i32, and `extract-lane-unsigned` gives the zero-extended result.
Test from a host through a scalar-returning wrapper, as in [the runtime suite](../../../../../tests/runtime.mjs).

Under `f32x4/` and `f64x2/`, use `abs`, `neg`, `sqrt`, `ceil`, `floor`, `truncate` and `nearest` on a single vector.
Each lane rounds independently.
For example, `nearest` rounds 2.5 and 3.5 to 2 and 4 respectively.

Use `min` and `max` under `f32x4/` and `f64x2/` for lane-wise extrema.
A NaN in either input produces NaN.
For opposite signed zeros, the minimum is −0 and the maximum is +0.
The `pseudo-min` and `pseudo-max` forms select the second lane only when it is strictly smaller or larger, respectively.
Ties and unordered comparisons preserve the first lane’s exact bits, including its zero sign or NaN payload.

Under `f32x4/` and `f64x2/`, `relaxed-min` and `relaxed-max` compute lane-wise extrema.
Opposite signed zeros can yield either sign.
If exactly one operand is NaN, the result may be NaN or the other operand.
Two NaNs yield NaN.

Use `(f32x4/relaxed-mul-add a b c)` for `a * b + c` in each lane and `(f32x4/relaxed-neg-mul-add a b c)` for `-(a * b) + c`.
Both also work under `f64x2/`.
The runtime may round once after addition or round the product separately.
This can change whether cancellation produces zero or whether the intermediate product overflows.

Under `i8x16/`, `i16x8/` and `i32x4/`, `min` and `max` compare signed lanes.
Use `min-unsigned` and `max-unsigned` to compare their unsigned values.
For example, when comparing byte patterns 0xff and 0x01, signed minimum selects 0xff and unsigned minimum selects 0x01.

All four integer vector shapes support `abs` and `neg`.
Both wrap at the lane width.
For example, the i8 result for −128 is −128 in both cases.
`i8x16/count-ones` counts the set bits in each individual byte.
On byte and 16-bit lanes, `average-unsigned` averages the unsigned inputs and rounds upward.
`i16x8/mul-q15-rounded-saturating` multiplies two signed Q15 lanes, rounds to the nearest Q15 value with ties toward positive infinity and clamps to the signed 16-bit range.

Use `f32x4/from-i32x4` to convert all four signed lanes and `f64x2/from-low-i32x4` to convert the low two.
Append `-unsigned` to interpret the input lanes as unsigned.
`f64x2/from-low-f32x4` widens the low two floats.
`f32x4/from-f64x2-zero` rounds two doubles to binary32 and fills the high lanes with positive zero.

Use `i32x4/truncate-saturating-f32x4` or `i32x4/truncate-saturating-f32x4-unsigned` to truncate four floats toward zero, clamping to the destination range and mapping NaN to zero.
For two doubles, use `i32x4/truncate-saturating-f64x2-zero` or `i32x4/truncate-saturating-f64x2-unsigned-zero`.
Both fill the remaining lanes with zero.

Use `i32x4/relaxed-truncate-f32x4` for signed results or append `-unsigned` for unsigned results.
The corresponding double-precision forms end in `-f64x2-zero` and `-f64x2-unsigned-zero`.
Representable results truncate toward zero.
NaN and out-of-range inputs produce host-dependent integer results.
Both double-precision forms clear the upper two lanes.
See the [WebAssembly numeric rules](https://webassembly.github.io/spec/core/exec/numerics.html#op-relaxed-trunc).

Use `(i16x8/relaxed-mul-q15-rounded a b)` for rounded Q15 multiplication.
Two lanes containing −32768 can produce either −32768 or 32767 when multiplied together.
With `(i16x8/relaxed-dot bytes weights)`, each output lane sums two adjacent byte products.
The first operand contains signed bytes.
Keep weights in 0–127 for portable results.
`(i32x4/relaxed-dot-add bytes weights accumulator)` groups four products per i32 lane and adds them to the accumulator with wrapping arithmetic.

Use `(i8x16/swizzle bytes indices)` for byte indices supplied at runtime.
An index greater than 15 yields zero.
For a fixed permutation use `(i8x16/shuffle left right [0 16 1 17 2 18 3 19 4 20 5 21 6 22 7 23])`.
The list contains 16 literal selectors into the concatenated input bytes.
For a runtime that supports relaxed SIMD, `(i8x16/relaxed-swizzle bytes indices)` gives the same permutation for indices 0–15.
For 16–127 each result byte may be zero or the byte selected by the low four index bits.
Indices 128–255 produce zero.

Use `(i32x4/relaxed-lane-select left right mask)` to select whole lanes after a vector comparison.
An all-one mask lane selects the corresponding lane of `left`, and an all-zero mask lane selects from `right`.
The same operation works under `i8x16/`, `i16x8/` and `i64x2/`.
A mask lane containing both zeros and ones can produce different results across runtimes.
Use `v128/bit-select` when each mask bit must select its corresponding result bit.

Use `add-saturating` or `sub-saturating` under `i8x16/` and `i16x8/` to clamp each lane to its signed range.
Append `-unsigned` for the unsigned range.

Use `v128/literal` with a bracketed list of 16 literal bytes in memory order, each from 0 to 255.
The same literal initializes a vector global or supplies a parameter or field default.
For a vector literal or shuffle of the right length, the compiler points to the first invalid element.
A wrong element count highlights the entire list.
Use `memory/load16-splat` to read a single 16-bit field into every lane, or select width 8, 32 or 64.
Use `memory/load32-zero` or `memory/load64-zero` to zero the remaining bits.

Use `memory/load8x8-signed`, `memory/load16x4-signed` or `memory/load32x2-signed` to read eight bytes and widen each lane.
The `-unsigned` suffix zero-extends.
For one lane use `(memory/load32-lane heap address vector lane)` or `(memory/store32-lane heap address vector lane)`.
Choose width 8, 16, 32 or 64 and a literal lane index.

Use the six comparison symbols under any SIMD shape prefix.
Signed integer and floating-point comparisons return a v128 mask.
Unsigned ordering is available for i8x16, i16x8 and i32x4, as in `i16x8/less-unsigned`.
Apply the resulting v128 mask with `(v128/bit-select yes no mask)`, extract its lane sign bits with `i32x4/bitmask`, or reduce it to bool with `v128/any-true` or `i32x4/all-true`.
For whole-vector bit operations use `v128/~`, `v128/&`, `v128/|` and `v128/^`.
Use `(v128/and-not bits mask)` to clear selected bits.

Use `<<`, `>>` and `>>>` under each integer SIMD shape for lane-wise shifts.
All take a scalar i32 count reduced modulo lane width.
Use the shape’s `bitmask` to pack sign bits into an i32 and `all-true` to test every lane for nonzero.

Use `(i16x8/widen-add-pairwise bytes)` to sum adjacent signed bytes into eight 16-bit lanes.
The first result adds lanes 0 and 1, the second adds lanes 2 and 3, and so on.
Append `-unsigned` to zero-extend each input before adding.
Both spellings under `i32x4/` sum adjacent 16-bit lanes into four 32-bit lanes.
For `(i32x4/dot a b)`, multiply corresponding signed 16-bit lanes and sum adjacent products.
Each result wraps to i32.

Use `(i8x16/narrow low high)` to pack two vectors of signed 16-bit lanes into one vector of bytes.
The first argument supplies lanes 0–7 and the second supplies lanes 8–15.
Each input clamps to −128 through 127.
With `narrow-unsigned`, the inputs are still signed and clamp to 0 through 255, so −1 becomes 0 and 256 becomes 255.
Under `i16x8/`, both forms read signed 32-bit lanes and clamp to the corresponding 16-bit range.

Use `widen-low` or `widen-high` under i16x8, i32x4 or i64x2 to sign-extend the selected half of a vector to the destination width.
Append `-unsigned` to zero-extend.
The corresponding `widen-mul-low` and `widen-mul-high` forms widen matching lanes of two operands before multiplying them.

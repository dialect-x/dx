# Scalar and SIMD operations

Prefer symbols for arithmetic and comparisons.
All four numeric widths accept qualified `+`, `-`, `*`, `/`, `=`, `!=`, `<`, `<=`, `>` and `>=`.
For example, `(i64/* x y)` multiplies two i64 values and `(f64// x y)` divides two f64 values.
Integers also accept `%`, `&`, `|`, `^`, `<<`, `>>` and `>>>`.
Integer division, remainder and ordering use signed operands.
Use `>>>` for a logical right shift and explicit names such as `i64/div-unsigned` for unsigned division.
Word forms such as `i64/mul` denote the same operations as their symbolic equivalents.
Importing `std/f64` as `double` also makes `double/T` and `double/+` available.
If you use a numeric prefix such as `i64` for a different namespace, calls through that prefix resolve only in the imported namespace.

### Integer bit counts and comparisons

At either width, `count-leading-zeros` and `count-trailing-zeros` return the width for a zero input.
`count-ones` counts set bits across the entire word, including the sign bit.
Each operation returns the same type as its operand.
For example, `(i32/count-ones -1)` returns 32.

Use the `i32/` or `i64/` prefix with `equal`, `not-equal`, `less`, `greater`, `less-equal` or `greater-equal`.
Ordering defaults to signed.
Each of the four ordering names also accepts the suffix `-unsigned`.
For example, `(i32/> -1 0)` is false and `(i32/greater-unsigned -1 0)` is true.
Binary operands must both have the named width.
`(i32/is-zero x)` and `(i64/is-zero x)` take one operand.
All return `bool/T`.
The short forms `=` and `<` retain their i32 meanings.

### Floating-point values

Import `std/f32` or `std/f64` to read decimal text.
`f32/of-text` returns `(option/T f32/T)` and `f64/of-text` returns `(option/T f64/T)`.
The entire input must be a decimal with an optional sign, at least one ASCII digit, an optional decimal point and an optional `e` or `E` followed by a signed or unsigned decimal integer.
Leading zeros, `+.5` and `1.` are accepted.
Whitespace, separators, NaN, infinity, malformed input and overflow give `None`.
Each parser rounds directly to the nearest value of its own width with ties to even, preserving subnormals and the sign of zero on underflow.

```dx
(import std/f64)

(test "read a decimal exponent"
  (match (f64/of-text "-.125e2")
    ((Some x) (f64/= x (f64/literal -12.5)))
    (_ false)))
```

For values obtained through arithmetic or a host call, `f32/is-finite` and `f64/is-finite` accept zeros, subnormals and normal values.
Both reject NaNs and infinities of either sign.

For raw bits, `(decimal/parse-bits source (variant decimal/Width Binary32))` returns an optional i64 with the binary32 bits in the low word and a zero high word.
Use `Binary64` for the full 64 bits.
For JSON numbers use [`json/decode-f32` or `json/decode-f64`](standard-library.md#typed-json-decoding).
Both check JSON syntax before conversion.

To check changes to [the shared parser](../../../../std/decimal.dx), run `tests/run-wasm.sh text` for bitwise comparisons and `./dx test tests/f32.test.dx tests/f64.test.dx` for syntax and boundary cases.
For binary32, compare against exact decimal midpoints.
A binary64 intermediate can round a nearby input onto a midpoint and change the final result.
Include both sides of a halfway value with the deciding digit beyond the retained prefix.
Check overflow beyond twice the largest finite magnitude to catch sign-bit wraparound in exponent assembly.

Use `text/of-f32`, `text/of-f64` or `text/of` from `std/text` for the shortest significant digits that parse to the same value at the original width.
When several shortest representations work, choose the closest and break ties with an even final digit.
Display uses fixed notation for nonzero magnitudes from `1e-6` inclusive to `1e21` exclusive and lowercase `e` with an explicit exponent sign outside that range.
The two zeros display as `0` and `-0`.
Nonfinite values display as `Infinity`, `-Infinity` or `NaN`.
NaN signs and payloads are omitted.

```dx
(import std/text)

(test "shortest decimal display"
  (and
    (text/= (text/of-f32 (f32/literal "0.1")) "0.1")
    (text/= (text/of-f64 (f64/literal 0.1)) "0.1")
    (text/= (text/of (f64/reinterpret-i64 (i64/from-i32 1))) "5e-324")))
```

For a custom layout, import `std/decimal` and match `(decimal/of-f32 value)` or `(decimal/of-f64 value)` on `(Finite negative coefficient power)`, `(Infinity negative)` or `(NaN)`.
The finite magnitude is the nonnegative i64 coefficient times ten to the signed i32 power, rounded back to the original width.
The coefficient has no trailing zeros except for zero itself, which has power zero.
The sign flag preserves negative zero.

When changing formatting, check the spelling independently of the round trip.
Several decimal strings can parse to the same number.
Run `tests/run-wasm.sh text` for both comparisons, including the neighbors of powers of two where the lower rounding margin changes.

Use `(f32/literal "0.1")` for a compile-time f32 constant.
The quoted spelling follows JSON number syntax.
Rounding is directly to binary32, with ties to even.
Underflow preserves the sign of zero and overflow produces signed infinity.
Invalid spellings or a non-text operand raise `InvalidF32Literal`.

- Numeric operators take operands in source order.
  An operand can exit via `return`, `break` or `continue`.
  For example, `(i64/+ (return true) (i64/literal "1"))` can be the body of a bool-returning function.
  Later operands are checked even when the operation cannot run.
- Convert integer values with `f32/from-i32`, `f32/from-i64`, `f64/from-i32` and `f64/from-i64`.
  Append `-unsigned` to interpret the source bits as unsigned.
  Rounding is directly to the destination width with ties to even.
- `i32/sign-extend-8` and `i32/sign-extend-16` copy the low field’s sign bit through the rest of an i32.
  The i64 equivalents also support `i64/sign-extend-32`.
  For example, `(i32/sign-extend-8 128)` returns −128.
- `i64/reinterpret-f64` and `f64/reinterpret-i64` convert between binary64 and a single i64 bit pattern.
  Both preserve signed zero and NaN payloads.
- `f32/from-bits` reinterprets an i32 word and `i32/reinterpret-f32` recovers it, including NaN payloads.
  `f32/from-i32` converts the numeric value of a signed integer.
- Use `truncate-f32` or `truncate-f64` under the `i32/` or `i64/` namespace.
  The operand must have the named float width.
  Append `-unsigned` to select the unsigned destination range.
  Each operation truncates toward zero, then traps if the integer is out of range.
  NaN and infinities trap.
  For example, `(i64/truncate-f64-unsigned (f64/literal -0.75))` returns i64 zero.
- For saturation, use `truncate-saturating-f32` or `truncate-saturating-f64` under either integer namespace and append `-unsigned` for unsigned bounds.
  NaN yields zero.
  Values truncate toward zero and clamp to the destination range, including infinities.
  For example, `(i32/truncate-saturating-f64-unsigned (f64/literal -3.5))` returns zero.
- `f32/from-f64` rounds a binary64 value to binary32.
  `f64/from-f32` widens it.
  Use an explicit conversion when mixing widths.
- Both widths provide `abs`, `neg`, `ceil`, `floor`, `truncate`, `nearest` and `sqrt`.
  Prefix names with the operand type, as in `(f32/nearest x)`.
  Nearest rounds ties to even.
- Binary arithmetic includes `add`, `sub`, `mul`, `div`, `min`, `max` and `copy-sign`.
  Comparisons include `equal`, `not-equal`, `less`, `greater`, `less-equal` and `greater-equal`.
  Both operands must have the named width.
  Comparisons return bool and follow Wasm NaN semantics.

### Exact integer-to-float conversions

Import `std/f32` or `std/f64` and use `of-i64-exact` or `of-i64-unsigned-exact` when rounding would lose information.
These return `Some` for an exact value and `None` otherwise.
Binary32 also has `of-i32-exact` and `of-i32-unsigned-exact`.
Every 32-bit integer fits exactly in binary64, so use `f64/from-i32` or `f64/from-i32-unsigned` directly.

An integer is representable if its magnitude needs at most 24 significant binary digits for binary32 or 53 for binary64 after removing trailing zeros.
For example, binary32 can represent 16,777,218 but skips 16,777,217.
When rounding is acceptable, use `f32/from-i64` directly.
Passing through binary64 can round twice and change the last bit.

```dx
(import std/f32)
(import std/option)

(test "binary32 spacing increases to two at 2^24"
  (and
    (match (f32/of-i32-exact 16777217) ((None) true) (_ false))
    (match (f32/of-i32-exact 16777218)
      ((Some n) (f32/= n (f32/literal "16777218")))
      (_ false))))
```

### Checked truncation

Import `std/i32` or `std/i64` and call `maybe-truncate-f32` or `maybe-truncate-f64`.
Append `-unsigned` for the unsigned range.
These return `None` exactly when the corresponding Wasm truncation would trap.
The range check applies to the integer part, so even an unsigned conversion accepts negative fractions greater than −1.
Unsigned results use the same word type and preserve every bit.

```dx
(import std/i32 :as word)
(import std/option)

(test "unsigned conversion checks the integer part"
  (and
    (match (word/maybe-truncate-f64-unsigned (f64/literal -0.75))
      ((Some 0) true)
      (_ false))
    (match (word/maybe-truncate-f64-unsigned (f64/literal -1.0))
      ((None) true)
      (_ false))))
```

### Exact i64 integers

Use `(i64/literal "9007199254740993")` for a compile-time i64 constant.
The string contains ASCII decimal digits, optionally preceded by a plus or minus sign.
Leading zeros are allowed.
Values outside −2⁶³ through 2⁶³−1 and malformed literals raise `InvalidI64Literal`.
Construct an arbitrary bit pattern with `(i64/from-bits high low)` using two i32 operands.
Both `i64/high-bits` and `i64/low-bits` return an i32.
JavaScript hosts pass native Wasm i64 values as BigInt.

- `i64/from-i32` sign-extends one i32 operand.
  `i64/from-i32-unsigned` zero-extends it.
  Use `(i64/+ wide (i64/from-i32 narrow))` to add a signed i32 to an i64.
  `i64/low-bits` discards the upper 32 bits when converting back.
  The [optional Z3 check](../../../../verify/README.md) verifies emitted widening and low-word round trips across the full input domains.
- `i64/add`, `i64/sub` and `i64/mul` wrap modulo 2⁶⁴.
- `i64/div` and `i64/rem` use signed operands and truncate the quotient toward zero.
  The minimum i64 divided by −1 traps, and the corresponding remainder is zero.
  For either integer width, `div-unsigned`, `rem-unsigned` and `less-unsigned` interpret the bits as unsigned.
  All division and remainder operations trap on a zero divisor.
- The i64 bitwise operators use the same names as their i32 counterparts.
  Both operands, including shift and rotation counts, are i64.
  Counts use the low six bits.

Import `std/pair` for the native wide-arithmetic instructions.
`i64/mul-wide` takes two signed words and `i64/mul-wide-unsigned` takes two unsigned words.
For `i64/add128` and `i64/sub128`, pass each operand’s low and high i64 words in order.
All four return a low-word/high-word pair.
For example, `(|> a (i64/mul-wide b) (get second))` extracts the high word of a signed product.
With `(import std/pair :as p)`, selecting `i64/mul-wide` reports `(-> i64/T i64/T (p/T i64/T i64/T))`.
For example, `(get (i64/mul-wide-unsigned a b) second)` gives the high 64 bits of the unsigned product.
Importing `std/i64` as `n` also makes these operations available through `n/mul-wide` and its siblings.
`./dx run` enables the proposal.
For standalone Wasm use `wasmtime run -W wide-arithmetic=y`.

Import `std/wide` for portable 128-bit arithmetic, including in Node-hosted `dx test` suites.
A `wide/T` is a `(pair/T i64/T i64/T)` with the low word first.
`wide/+`, `wide/-` and `wide/*` take two such values and wrap modulo 2¹²⁸.
Given two i64 operands, `wide/mul-signed` and `wide/mul-unsigned` return their exact 128-bit product using the respective signedness.
All five operations run on the existing WasmGC target using standard i64 instructions.

## SIMD arithmetic and conversions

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

The [motion package](../../../../pkg/physics/motion.dx) stores each coordinate in a separate array of vectors.
Keep a batch packed across steps and extract lanes at the boundary.
Mask or exclude unused lanes before a reduction.
Use standard SIMD operations for reproducible simulations and compare against scalar results at every step.

For a recurrence over time, put independent series in adjacent lanes as in the [indicator package](../../../../pkg/technical-analysis).
Inspect the emitted loop with `wasm-tools print` before assuming small helpers were inlined.
Compare [resident computation and calls through the host adapter](../../../../bench/README.md#paired-indicators) separately to identify allocation and copy costs.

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
Test from a host through a scalar-returning wrapper, as in [the runtime suite](../../../../tests/runtime.mjs).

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

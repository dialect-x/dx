# Integer and floating-point operations

[Documentation](../../../../../docs/index.md) · [Numeric operations](../numerics.md) · [Glossary](../../../../../docs/glossary.md)

Prefer symbols for arithmetic and comparisons.
All four numeric widths accept qualified `+`, `-`, `*`, `/`, `=`, `!=`, `<`, `<=`, `>` and `>=`.
For example, `(i64/* x y)` multiplies two i64 values and `(f64// x y)` divides two f64 values.
Integers also accept `%`, `&`, `|`, `^`, `<<`, `>>` and `>>>`.
Integer division, remainder and ordering use signed operands.
Use `>>>` for a logical right shift and explicit names such as `i64/div-unsigned` for unsigned division.
Word forms such as `i64/mul` denote the same operations as their symbolic equivalents.
Importing `std/f64` as `double` also makes `double/T` and `double/+` available.
If you use a numeric prefix such as `i64` for a different namespace, calls through that prefix resolve only in the imported namespace.

## Integer bit counts and comparisons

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

## Byte order and bit order

Import `std/i32` or `std/i64` to reorder a word without allocating a byte buffer.
`swap-bytes` reverses the order of the bytes while keeping the bits within each byte in place.
`reverse-bits` reverses every bit position across the whole word.
Both preserve the word width and restore the original value when applied twice.
The [bit order proof](../../../../../verify/bit-order.md) checks each output position in the generated Wasm.

```dx
(import std/i32)
(import std/i64)

(test "the low byte and the low bit move to different positions"
  (and
    (= (i32/swap-bytes 1) 0x01000000)
    (= (i32/reverse-bits 1) 0x80000000)
    (i64/= (i64/swap-bytes (i64/literal "0x1234")) (i64/literal "0x3412000000000000"))))
```

For a field already in a byte buffer, choose the appropriate [little-endian or big-endian reader](../standard-library/bytes.md).

## Floating-point values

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
For JSON numbers use [`json/decode-f32` or `json/decode-f64`](../standard-library/decoding.md).
Both check JSON syntax before conversion.

To check changes to [the shared parser](../../../../../std/decimal.dx), run `tests/run-wasm.sh text` for bitwise comparisons and `./dx test tests/f32.test.dx tests/f64.test.dx` for syntax and boundary cases.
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

## Exact integer-to-float conversions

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

## Checked truncation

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

## Exact i64 integers

Use `(i64/literal "9007199254740993")` for a compile-time i64 constant.
The string contains ASCII decimal digits, optionally preceded by a plus or minus sign.
Leading zeros are allowed.
Values outside −2⁶³ through 2⁶³−1 and malformed literals raise `InvalidI64Literal`.
Construct an arbitrary bit pattern with `(i64/from-bits high low)` using two i32 operands.
Both `i64/high-bits` and `i64/low-bits` return an i32.
With literal operands, the [emitter](../../../../../compiler/emit.dx) can write a single constant for a bit construction, reinterpretation or word extraction.
It preserves the [exact bit pattern](../../../../../tests/standalone/literal.test.dx) and evaluates dynamic words once in source order.
JavaScript hosts pass native Wasm i64 values as BigInt.

- `i64/from-i32` sign-extends one i32 operand.
  `i64/from-i32-unsigned` zero-extends it.
  Use `(i64/+ wide (i64/from-i32 narrow))` to add a signed i32 to an i64.
  `i64/low-bits` discards the upper 32 bits when converting back.
  The [optional Z3 check](../../../../../verify/arithmetic.md#integer-widening-proof) verifies emitted widening and low-word round trips across the full input domains.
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

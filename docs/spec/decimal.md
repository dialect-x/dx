# Decimal conversion and numeric instruction coverage

[Specification](../../spec.md) · [Standard library](index.md#standard-library) · [Glossary](../glossary.md)

[Runtime decimal parsing](../../.claude/skills/dx/references/numerics/scalars.md#floating-point-values) uses `f32/of-text` and `f64/of-text` for finite values.
Both widths share the scanner and bounded integer arithmetic in `std/decimal`.
Each rounds directly to its own precision, including on the short path with exact operands.
Typed JSON decoders enforce JSON number syntax and retain the width and original token in `InvalidFloat`.

[Float formatting](../../.claude/skills/dx/references/numerics/scalars.md#floating-point-values) supplies `text/of-f32`, `text/of-f64`, `text/Display` and `json/Encode`.
Finite values round trip through their shortest significant digits, including the sign of zero.
The JSON writer rejects nonfinite tokens.
The [decimal driver](../../tests/wasm/text/number.dx) compares both widths with an [independent Python reference](../../tests/decimal-reference.py).
The reference rounds binary32 inputs directly against exact integer midpoints to avoid double rounding.
For binary64 it uses Python’s float parser and shortest representation with dX notation thresholds.
Run `tests/run-wasm.sh text json` and `./dx test tests/f32.test.dx tests/f64.test.dx tests/json-decode.test.dx tests/json-encode.test.dx`.

[Decimal options](../../.claude/skills/dx/references/commands/cli.md) support optional, required, defaulted and repeated finite `f64/T` values.
The [scale command](../../tests/fixtures/cli/scale.dx) uses `command/decimal-or` to supply a typed factor and display it in help.
Explicit argument counts exclude defaults.
The [in-range command](../../tests/fixtures/cli/in-range.dx) reads inclusive bounds, filters standard input and keeps the original spelling of each matching number.
Run `tests/commands.sh decimal-options` to check parsing, completion, help and tree shaking.

## Numeric operations and recovery

The compiler supports [scalar operators](../../.claude/skills/dx/references/numerics.md), integer bit counts and zero tests.
The `std/i32` and `std/i64` modules implement [byte swaps and bit reversal](../../.claude/skills/dx/references/numerics/scalars.md#byte-order-and-bit-order).
The standalone compiler lowers named and symbolic forms such as `i64/mul` and `i64/*` to the same operation.
It supports `f32/from-f64`, `f64/from-f32` and exact binary64 word construction and extraction.
The compiler supports native wide arithmetic with `std/pair`.
Use `i64/mul-wide`, `i64/mul-wide-unsigned`, `i64/add128` or `i64/sub128` for a pair of low and high words.
The standalone launcher validates instructions outside Node’s feature set with Wasmtime before publishing a build.
Use `std/wide` for portable operations in Node-hosted tests.

The standalone compiler supports `v128/T` in function signatures, arrays, globals and literal defaults.
The [six standard lane modules](../../.claude/skills/dx/references/numerics/simd.md) expose `T` as an alias of `v128/T` together with `pack`, `init`, `lane` and `maybe-lane`.
The two narrow integer modules also provide `lane-unsigned`.
A standard lane import brings its built-in operations under the same alias as its helpers.
The [technical analysis package](https://github.com/dialect-x/pkg/tree/main/stable/finance/technical-analysis) processes two independent time series with standard binary64 SIMD and exposes an import-free Wasm module.
Use `v128/literal` with sixteen bytes in memory order.
The [SIMD instruction table](../../compiler/simd.dx) covers whole-vector bit operations, lane splats, extraction and replacement for all six shapes, byte shuffles and swizzles.
The compiler supports lane comparisons, integer reductions, shifts, arithmetic, widening, narrowing and vector conversions.
Comparisons produce vector masks.
Use an integer shape’s `bitmask` to read lane sign bits or `all-true` to check that every lane is nonzero.
[Relaxed SIMD](../../.claude/skills/dx/references/numerics/simd.md) requires runtime support.
The compiler accepts [wide numeric defaults](../../tests/numeric-default.test.dx) for parameters and record fields.
The standalone compiler checks local records, enums and type aliases even if no executable code uses them.
The standalone compiler checks function names and named Wasm bindings during symbol collection, including unused imports and private declarations.
Public namespace functions reserve their qualified names, so `get` and `+` can be exported as `math/get` and `math/+`.
The same declarations in the entry scope would collide with built-ins.
Type declarations cannot shadow built-in names such as `array/T` or `Nullable`.
Type aliases and private traits take unqualified names.
Public records, enums and traits in imported and inline namespaces also take unqualified names.

The compiler accepts a single `i32/T` expression after optional imports in the entry file.
Raw Wasm emission exposes its value through a zero-argument `main`.
The expression cannot call this generated function by name.
Imported files and files containing declarations reject stray expressions.
For a runnable command, declare `(fn main [] unit/T ...)` explicitly.

The numeric recovery audit found executable fixtures for scalar, SIMD and atomic instruction families.
Floating-point literal tests compare result bits and wide arithmetic runs separately in Wasmtime.
The CLI exercises layout-sensitive round trips in addition to the focused reader tests.

The [float recovery checks](../../tests/wasm/float-recovery/rounding.dx) compare original Wasm, recovered modules and direct dX conversions with bit patterns computed using integer arithmetic.
The cases cover both tie directions, adjacent integers and carries across powers of two for signed and unsigned i64 inputs.
[Binary32 tests](../../tests/f32.test.dx) include a value that would round differently through binary64.

The [arithmetic checks](../../tests/fixtures/source-map/conversion.dx) compare all 16 trapping and saturating float-to-integer operations with independent Wasm instructions.
They check the [optional conversions](../../tests/truncation.test.dx) against the same inputs including NaN, infinities and adjacent representable values at range boundaries.
The integer namespaces now combine source functions and built-in operators under a single import alias.

## Integer literals and defaults

[Integer literals](../../.claude/skills/dx/references/language/syntax.md#reader) must denote whole numbers before binary64 rounding.
This also applies to memory limits, static offsets, alignment hints, table limits and data bytes.
A hexadecimal atom supplies an unsigned magnitude through 2³²−1 for range checks and the same bits in an `i32/T` expression, pattern or default.
An `i64/literal` takes a signed decimal string or an unsigned hexadecimal string through `"0xffffffffffffffff"`.
The [hexadecimal reader](../../std/hex.dx) checks all digits before reporting overflow and also decodes the fraction of explicit NaN payloads.
Decimal floating-point literals, JSON numbers and command-line integers keep their own grammars.
A memory64 offset or a 64-bit table limit above 2⁵³−1 requires an explicit `i64/literal` bit pattern.
[Literal defaults](../../.claude/skills/dx/references/language/arguments.md#parameter-defaults) resolve aliases where the parameter or field is declared.
An alias for `std/i64` also works in exact patterns, alternatives and range endpoints.
Vector literal and shuffle diagnostics point to the first invalid element or to the whole list when its length is wrong.

## Scalar conversions

The standalone compiler supports i32, i64, f32, f64 and v128 elements.
It supports all signed and unsigned integer conversions to and from f32 and f64, including trapping and saturating truncation.
Import `std/i32` or `std/i64` for [checked truncation](../../.claude/skills/dx/references/numerics/scalars.md#checked-truncation) returning an option.
The destination range applies after truncation toward zero.
For the reverse direction, [exact integer conversions](../../.claude/skills/dx/references/numerics/scalars.md#exact-integer-to-float-conversions) return `None` when rounding would change the value.

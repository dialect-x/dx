# Paired technical indicators

The [indicator module](indicator.dx) processes two independent series of closing prices with standard Wasm SIMD.
Each row contains two binary64 prices at the same time, ordered from oldest to newest.
One lane can hold a second copy of the first series if only one is available.
Keeping time on the array axis preserves the order of each recurrence.

Import `ta/indicator` after declaring the [local library dependency](../../bench/indicator/dx.lib).
Use `f64x2/pack` to combine values at one timestamp and `f64x2/lane` to read an output.

```dx
(import ta/indicator)
(import std/f64x2)

; Computes the twenty-observation average in place and returns the number of valid pairs.
(fn average [(prices indicator/Series)] i32/T
  (indicator/sma prices 20 prices))
```

All three functions take an input array, an integer period and an output array.
They return the count written, zero for insufficient history or -1 for a period below two or a short output buffer.
A failed request leaves the output unchanged.
Each function uses constant additional space and a single forward pass.
Supply finite data with representable intermediate sums and differences.
The functions do not check for missing values or reset after gaps.

| Function | First result at input index | Definition |
| --- | ---: | --- |
| `sma` | period − 1 | Mean of a sliding window using a running sum |
| `ema` | period − 1 | Arithmetic mean of the first window followed by exponential smoothing with weight 2 / (period + 1) |
| `rsi` | period | Wilder smoothing of gains and losses starting with the first period of differences |

RSI returns 100 times the mean gain divided by the sum of mean gain and mean loss.
A lane with zero gain and zero loss returns 50.
There is no warmup padding.
Output row zero corresponds to the first complete observation shown above.
The unused suffix stays unchanged, including for in-place calls.
Use separate output arrays when several indicators need the original prices.

## Calling from a Wasm host

Run `./dx build --module pkg/technical-analysis/kernel.dx -o kernel.wasm` from the repository root.
The [adapter](kernel.dx) exports `memory`, `sma`, `ema` and `rsi` with no host imports.
It requires a Wasm runtime with GC, SIMD and tail calls.

1. Grow the initial memory if needed.
   A 64 KiB page holds 4,096 rows and the limit is 256 pages.
2. Write two little-endian doubles per row starting at byte zero.
   For example, write `[2, 8, 4, 8, 12, 6, 8, 2]` for four rows.
3. Call the desired export with the row count and period as two i32 values.
   Calling `sma(4, 2)` on the example returns 3.
4. Read that many rows from byte zero.
   The resulting prefix is `[3, 8, 8, 7, 10, 4]`.
   A negative count or a count beyond the current memory capacity returns -1 without modifying memory.

The adapter copies the input into one temporary WasmGC array and copies the valid output prefix back.
Use the dX API for repeated calculations over resident arrays.
See the [benchmark](../../bench/README.md#paired-indicators) and [independent checks](../../verify/README.md#paired-indicators).

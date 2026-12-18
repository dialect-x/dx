# Technical analysis

Declare a [local dependency](../../bench/indicator/dx.lib) named `ta` to import `ta/bar`, `ta/tape` or `ta/indicator`.

## One-minute bars

The [bar module](bar.dx) combines one-minute observations for a single series into larger intervals.
Each `bar/T` contains the start minute since the Unix epoch, open, high, low, close and volume in that order.
All six fields use signed 64-bit integers.
Choose a consistent tick size for prices and a consistent unit for volume before constructing the series.

`(bar/resample input 5)` groups an array of observations into five-minute intervals.
Any positive `i32/T` width is valid, including one.
Each interval includes its start and excludes the next boundary.
Starts are multiples of the width measured from the Unix epoch.
For a five-minute interval, minute −1 belongs to the bucket starting at −5.
Alignment continues across midnight without regard to trading sessions or time zones.

For example, input minutes 1, 3, 4, 5 and 17 produce these buckets at width five.

| Start | Included minutes | Samples |
| ---: | --- | ---: |
| 0 | 1, 3 and 4 | 3 |
| 5 | 5 | 1 |
| 15 | 17 | 1 |

The result is `Ok` with a fresh array of `bar/Bucket` records ordered by `start`.
Each bucket keeps the first open, highest high, lowest low, last close and sum of volumes.
Its `samples` field counts observed minutes, so `samples < width` indicates a partial interval.
Empty intervals are skipped and empty input gives an empty array.

This example runs inside the package with `./dx test pkg/technical-analysis/README.md` from the checkout root.
Use `(import ta/bar)` in a caller with the dependency above.

```dx
(import bar)
(import std/array)

(test "two observations form a partial five-minute bucket"
  (let/* [
    (price (i64/from-i32 275))
    (units (i64/from-i32 3))
    (input (array/init 2 (lambda [i]
      (new bar/T (i64/from-i32 (+ i 6)) price price price price units))))]
    (match (bar/resample input 5)
      ((Ok (:array {:start :volume samples 2}))
        (and (i64/= start (i64/from-i32 5)) (i64/= volume (i64/from-i32 6))))
      (_ false))))
```

An invalid width returns `(Err (InvalidWidth))` even with empty input.
Other errors report the zero-based index of the first rejected row and discard the entire result.
Minutes must increase strictly and volume must be nonnegative.
Both open and close must lie between low and high inclusive.
The aligned start and total volume must each fit a signed 64-bit integer.
The input stays unchanged.

## Local CSV

The [tape module](tape.dx) reads one series with the required header `minute,open,high,low,close,volume`.
Each field after the header accepts an optional minus sign and decimal digits in the signed 64-bit range.
Convert prices to whole ticks before writing the CSV.
Quoted fields, CRLF across chunks and a final row without a newline are supported.
Empty records, spaces around integers, decimal points and leading plus signs are rejected.

Pass successive text chunks to `tape/read`.
It returns a complete array in input order or the first error.
Pass that array to `bar/resample` to validate the series and combine observations.
Use width one to check a series at its original resolution.

```dx
(import bar)
(import tape)
(import std/iter)

(test "one bucket combines two CSV records across a chunk boundary"
  (let chunks (array/literal text/T
    "minute,open,high,low,close,volume\r" "\n12,50,54,47,52,9\n13,52,53,48,51,3")
    (match (tape/read (iter/of-array chunks))
      ((Ok rows)
        (match (bar/resample rows 5)
          ((Ok (:array {:start :volume samples 2}))
            (and (i64/= start (i64/from-i32 10)) (i64/= volume (i64/from-i32 12))))
          (_ false)))
      (_ false))))
```

`ExpectedHeader` reports missing or reordered column names.
`Syntax` reports a zero-based UTF-16 offset from the beginning of the document.
`FieldCount` and `InvalidInteger` report the record number starting at one for the header.
The first gives the actual width and the second names the column.
For a fallible source such as `(cli/stdin-chunks)`, `tape/try-read` distinguishes `Input` failures from `Data` errors.
`tape/write` emits the header and plain decimal records terminated by LF.

## Paired technical indicators

The [indicator module](indicator.dx) processes two independent series of closing prices with standard Wasm SIMD.
Each row contains two binary64 prices at the same time, ordered from oldest to newest.
One lane can hold a second copy of the first series if only one is available.
Keeping time on the array axis preserves the order of each recurrence.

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

### Calling from a Wasm host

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

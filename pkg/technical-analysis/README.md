# Technical analysis

Declare a [local dependency](../../bench/indicator/dx.lib) named `ta` to import `ta/bar`, `ta/tape`, `ta/series`, `ta/crossing` or `ta/indicator`.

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
`Syntax` reports the one-based record and field and a zero-based UTF-16 offset from the beginning of the document.
`FieldCount` and `InvalidInteger` report the record number starting at one for the header.
The first gives the actual width and the second names the column.
For a fallible source such as `(cli/stdin-chunks)`, `tape/try-read` distinguishes `Input` failures from `Data` errors.
`Input` carries the one-based record and field where reading stopped and the original failure.
`tape/write` emits the header and plain decimal records terminated by LF.

## Indicators aligned to buckets

The [series module](series.dx) computes an indicator for one resampled series of closing prices.
Pass the ordered output of `bar/resample`, its original width in minutes and a period of at least two buckets.
The result contains one optional number for each input bucket.
Partial buckets yield `None` and clear the history.
Missing intervals also clear the history without adding any output slots.

Within each uninterrupted run of complete buckets, `series/sma` and `series/ema` first return `Some` at the end of the initial period.
`series/rsi` needs one more bucket to observe a full period of price changes.
Earlier slots stay `None`.
The [paired indicators](#paired-technical-indicators) supply the calculations for each run.
Moving averages use the original tick unit and RSI uses a scale from 0 to 100.
Closing prices convert to finite binary64 values, so distinct tick counts beyond 2⁵³ can round to the same value.
The moving averages use compensated sums for sliding windows and initial means.
The correction terms and subsequent smoothing still use binary64 arithmetic.

In this example the bucket starting at minute 4 lacks its second observation and the bucket at minute 10 is absent.

```dx
(import bar)
(import series)
(import std/array)

(test "a two-bucket average restarts after partial and missing intervals"
  (let input (array/map (array/literal i32/T 0 1 2 3 4 6 7 8 9 12 13 14 15)
    (lambda [minute]
      (let price (i64/from-i32 (+ 10 minute))
        (new bar/T (i64/from-i32 minute) price price price price (i64/from-i32 1)))))
    (match (bar/resample input 2)
      ((Ok buckets)
        (match (series/sma buckets 2 2)
          ((Ok (:array (None) (Some a) (None) (None) (Some b) (None) (Some c)))
            (and (f64/= a (f64/literal 12)) (f64/= b (f64/literal 18)) (f64/= c (f64/literal 24))))
          (_ false)))
      (_ false))))
```

The functions reject nonpositive widths and periods below two even when the input is empty.
Starts must increase strictly and be multiples of the width.
Each sample count must be between one and the width inclusive.
Bucket errors carry the zero-based index of the first invalid entry.
Temporary price storage scales with the longest complete run and never with the duration of a gap or an oversized period.

## Directional crossings

The [crossing module](crossing.dx) marks changes in the position of an indicator relative to a reference.
Pass the optional values from `series` to `(crossing/level values threshold)` for a fixed level or to `(crossing/pair left right)` for a moving reference.
For a pair, use the same buckets in the same order for both series.
The functions return `Ok` with a fresh array of `crossing/T` events and leave the inputs unchanged.
Each event belongs to the bucket at its index.

| Event | Previous position | Current position |
| --- | --- | --- |
| `Up` | At or below the reference | Above it |
| `Down` | At or above the reference | Below it |

All other transitions yield `Quiet`, including moves onto the reference.
The first slot is always `Quiet`.
A missing value (`None`), NaN or infinity on either side makes that slot and the next `Quiet`.
Keep missing observations in place so the comparison cannot span a gap.
The functions compare values directly and treat both signs of zero as equal.

Here the two-bucket average drops below three at index 2.
It crosses above the three-bucket average at index 3 and back below it at index 5.

```dx
(import bar)
(import crossing)
(import series)
(import std/array)

(test "two moving averages cross only after both have values in consecutive buckets"
  (let/* [
    (closes (array/literal i32/T 4 2 0 7 2 3))
    (buckets (array/init (array/length closes) (lambda [i]
      (let tick (i64/from-i32 (array/get closes i))
        (new bar/Bucket (i64/from-i32 i) tick tick tick tick (i64/from-i32 1) 1)))))
    (short (match (series/sma buckets 1 2) ((Ok values) values) (_ (return false))))
    (long (match (series/sma buckets 1 3) ((Ok values) values) (_ (return false))))]
    (and
      (match (crossing/level short (f64/literal 3))
        ((Ok (:array (Quiet) (Quiet) (Down) (Up) (Quiet) (Down))) true)
        (_ false))
      (match (crossing/pair short long)
        ((Ok (:array (Quiet) (Quiet) (Quiet) (Up) (Quiet) (Down))) true)
        (_ false)))))
```

A nonfinite threshold returns `(Err (InvalidLevel))` even with empty input.
Different lengths return `(Err (LengthMismatch left-count right-count))` in input order.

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
| `sma` | period − 1 | Mean of a sliding window using a compensated running sum |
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

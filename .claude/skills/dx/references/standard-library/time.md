# Dates, time zones and durations

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Glossary](../../../../../docs/glossary.md)

A `date/T` is a Gregorian calendar day in years 0000 through 9999.
Construct it with `date/maybe-create year month day` or parse exactly `YYYY-MM-DD` with `date/try-parse`.
Invalid days never roll into the next month.
Use `date/epoch-day` and `date/maybe-of-epoch-day` for signed day numbers relative to 1970-01-01.

A `timestamp/T` is an instant independent of the source offset.
Both types support equality, hashing, chronological ordering and display.
Use `timestamp/try-parse` for the supported subset of [RFC 3339](https://www.rfc-editor.org/rfc/rfc3339.html).
Specify seconds and an explicit `Z` or `±HH:MM` offset.
Lowercase `t` and `z` work and `-00:00` identifies the same instant as `Z`.
Fractions have one through nine digits when present.
Leap seconds and offsets that take the UTC year outside 0000 through 9999 fail.

```dx
(import std/date)
(import std/timestamp)
(import std/text)

(test "the day before the epoch has a negative number"
  (match (date/try-parse "1969-12-31")
    ((Ok day) (= (date/epoch-day day) -1))
    (_ false)))

(test "normalizing an offset retains nanoseconds"
  (match (timestamp/try-parse "1970-01-01T00:59:59.999999999+01:00")
    ((Ok t) (text/= (timestamp/format t) "1969-12-31T23:59:59.999999999Z"))
    (_ false)))
```

Use `timestamp/maybe-of-unix-seconds seconds :nanosecond n` with whole signed 64-bit seconds and a fraction in 0 through 999999999.
The inverse operations are `timestamp/unix-seconds` rounded down and `timestamp/nanosecond`.
Canonical output uses UTC with a `Z` suffix and omits trailing fractional zeros.

## Time zones

Pass bytes from one [TZif](https://www.rfc-editor.org/rfc/rfc9636.html) file to `tzif/try-parse`.
Use `tzif/offset-seconds zone (timestamp/unix-seconds t)` to get seconds east of UTC at that instant.
Pass the offset to `timestamp/maybe-format-offset` to display local time.
It returns `None` for offsets beyond ±25:59:59 or a local date outside the supported years.
Historical offsets can include seconds and therefore produce display text outside the minute-based input grammar.

The reader uses the 64-bit block of versions 2 through 4 and rejects leap-second tables.
It uses type zero before the first transition and applies changes at the specified instant.
An empty footer leaves the last offset in effect.
`tz-rule/try-parse` accepts fixed offsets and paired month, week and weekday rules with wall-clock transition times.
Julian rules, implicit transition dates and time basis suffixes are unsupported.

The [zone command](../../../../../tests/fixtures/cli/zone.dx) uses `cli/read-stdin-bytes` with a 1 MiB limit.
The helper distinguishes `InputLimit` from `Io` and never returns a partial buffer on failure.
The [log filter](https://github.com/dialect-x/app/blob/main/app/log-filter.dx) processes one line at a time.
It stops at malformed input and leaves previously printed lines on stdout.

## Local and zoned date-times

Use `datetime/T` for a calendar date and clock reading before choosing a zone.
`datetime/try-parse` accepts `YYYY-MM-DDTHH:MM:SS` with optional fractional seconds and rejects offsets and zone annotations.
`datetime/local-seconds` counts whole seconds from local midnight on 1970-01-01 with 86,400 seconds per day.
Use `tzif/resolve` to classify that value as `Unique`, `Repeated`, `Skipped` or `OutOfRange`.

```dx
(import std/datetime)
(import std/text)

(test "a local appointment keeps its clock reading"
  (match (datetime/try-parse "2024-02-28T09:30:00")
    ((Ok t)
      (match (datetime/maybe-add-days t 1)
        ((Some next) (text/= (text/of next) "2024-02-29T09:30:00"))
        (_ false)))
    (_ false)))
```

`zoned/try-resolve rules wall` returns a UTC instant or a typed error.
The default rejects skipped or repeated times.
Pass `:policy (variant zoned/Policy Earlier)` or `:policy (variant zoned/Policy Later)` to select an occurrence.
In a gap these shift the clock reading backward or forward by the size of the jump.
Pass `:policy (variant zoned/Policy Compatible)` to move forward across gaps and take the first occurrence of repeated readings.
For example, if the clock jumps from 02:00 to 02:30, this policy maps 02:15 to 02:45.

Pair a caller-supplied identifier and its TZif rules with `(new zoned/Zone name rules)`.
The caller is responsible for matching the name to the file.
Use `zoned/try-of-datetime zone wall` or `zoned/maybe-of-timestamp zone instant` to construct a `zoned/T`.
Use `zoned/try-add-days` for calendar arithmetic and `zoned/maybe-add-elapsed` for an exact duration.
Adding a day to noon keeps noon when it exists, even if the clocks change overnight.
Adding 24 hours can instead land at 11:00 or 13:00.
Zero days preserves a chosen occurrence of a repeated time.

Use `zoned/format` for the local timestamp with its numeric offset and bracketed zone name.
Use `(zoned/format-prefix value limit)` for the longest prefix that fits in `limit` UTF-16 code units without splitting a surrogate pair.
Formatting a short prefix avoids copying the rest of a long zone name.
A nonpositive limit returns empty text.
Run `./dx test --filter 'zoned prefixes' tests/zoned.test.dx` to compare every cut point in a sample timestamp.

## Refreshing time zone data

Run `tools/tzdata.sh` from the repository root to download the pinned [IANA release](https://www.iana.org/time-zones), verify its SHA-256 and compile the named sources with `zic -b slim`.
The [dX installer](../../../../../tools/tzdata.dx) runs on Linux amd64 with the native process host, curl, tar and zic.
The command prints the versioned directory under `lib/tzdata`.
Use `--output DIR` to change the parent directory or `--archive FILE` to install a previously downloaded pinned archive offline.
Run `python3 tests/tzdata.py --output DIR` to check an alternate installation against Python’s zoneinfo reader.
Compiled files are local build products and applications choose which files to supply.
The release pin identifies the source archive and the installed zic version can affect binary layout.

Use `tools/tzdata.sh --check` in a periodic job.
It exits 0 for a matching version and 1 for a different release.
Run `tools/tzdata.sh --update` to download the current release over HTTPS, compile it and record the new version and digest in `tools/tzdata.json`.
Review the pin change and run `python3 tests/tzdata.py` to compare the installed zones with an independent reader before publishing.
Existing version directories remain available.

## Durations and monotonic time

`std/duration` is pure.
A `duration/T` stores signed 64-bit nanoseconds and supports equality, hashing and ordering.
Duration keys compare at nanosecond precision, so `1ms` and `1000000ns` address the same entry.
Construct it with `duration/of-nanoseconds` from `i64/T` or `duration/of-milliseconds` from `i32/T`.
Use `duration/+` and `duration/-` to combine durations.
Arithmetic wraps like `i64/T`.
The accessors `nanoseconds`, `microseconds`, `milliseconds` and `seconds` return `i64/T` and truncate toward zero.
Use [`dx lint --rule unit FILE`](../../../../../support/README.md#checking-unit-annotations) to check count conversions.
The accessors identify their counts as `ns`, `us`, `ms` and `s` respectively.
For example, `(d/of-nanoseconds (d/milliseconds elapsed))` type-checks because both counts use `i64/T`.
The unit rule warns that the constructor expects nanoseconds.
Use `(d/nanoseconds elapsed)` to preserve the original precision.

```dx
(import std/duration :as d)

(test "subtract before rounding"
  (let/* [
    (budget (d/of-milliseconds 10))
    (used (d/of-nanoseconds (i64/literal "1500500")))]
    (i64/= (d/microseconds (d/- budget used)) (i64/from-i32 8499))))
```

The `text/Display` implementation chooses the largest of `ns`, `us`, `ms` and `s` with at least one whole unit.
Zero prints as `0 ns`.
Fractions keep every significant nanosecond and omit trailing zeros.
Pass a duration directly to `cli/println` or use `text/of`.

`duration/parse` returns `(option/T duration/T)`.
Write an optional minus sign, decimal digits, an optional fraction and one of those four units.
A single space before the unit is optional.
Fractional digits are limited to 0, 3, 6 and 9 respectively.
Inputs with extra precision, missing units or values outside signed 64-bit nanoseconds return `None`.

```dx
(import std/duration)
(import std/text)

(test "duration text preserves nanoseconds"
  (match (duration/parse "-0.001000001s")
    ((Some d) (text/= (text/of d) "-1.000001 ms"))
    ((None) false)))
```

`(clock/now)` reads an opaque `clock/T` instant.
Use `(clock/between start end)` for the signed difference between two readings from the same clock.
`(clock/since start)` reads once and subtracts the start.
Equal readings are valid.
The origin has no calendar meaning.
Pass a duration to pure logic so tests can supply it without a host clock.
See [clock grants](../commands/grants.md#monotonic-clock) and the [timing command](../../../../../tests/fixtures/cli/time.dx).

# Option and argument declarations

[Documentation](../../../../../docs/index.md) · [Commands and scripts](../commands.md) · [Glossary](../../../../../docs/glossary.md)

| Declaration | Meaning |
| --- | --- |
| `(argument/version "1.0" "V")` | Print the program name and version for `--version` or `-V`. Omit `"V"` for long form only. |
| `(argument/flag "verbose" "v" "Show details.")` | Check `(argument/has opts "verbose")` or count repeats with `argument/count`. |
| `(argument/option "tag" "t" :help "Add a tag.")` | Read optional text with `argument/value` or all explicit occurrences with `argument/values` in input order. |
| `(argument/option "output" "o" "FILE" :required true)` | Require `--output FILE` or `-o FILE`. Read the supplied text with `(argument/expect-value opts "output")`. |
| `(argument/option "format" "f" :fallback "csv")` | Use the last explicit value or the declared default. Help shows the default. |
| `(argument/duration "max" "m")` | Read the last value with `argument/duration-value`. Omission gives `None`. With `:required true` use `argument/expect-duration`. |
| `(argument/duration-or "delay" (duration/of-milliseconds 50))` | `argument/expect-duration` returns the last explicit value or the displayed default. |
| `(argument/durations "sample" "s")` | `argument/duration-values` returns a fresh array of explicit values, preserving order and duplicates. |
| `(argument/decimal "max" "M")` | Read the last occurrence with `(argument/decimal-value opts "max")`. Omission gives `None`. With `:required true` use `argument/expect-decimal`. |
| `(argument/decimal-or "factor" (f64/literal 0.5) "f")` | Read the last explicit value or the fallback with `(argument/expect-decimal opts "factor")`. |
| `(argument/decimals "limit" "l")` | Read all explicit values with `(argument/decimal-values opts "limit")`. Each call returns a fresh array. |
| `(argument/integer "count" "n" :min 1 :required true)` | Generated usage includes `--count <N>`. Omission produces `MissingOption`. Read the value with `argument/expect-number`. Combining `:required true` and `:fallback` produces `BadSpec`. |
| `(argument/integer "lines" "n" :min 0)` | `(argument/number opts "lines")` returns `None` when omitted. Every occurrence must be in range. The last one wins. |
| `(argument/integers "offset" "o" :min -5 :max 5)` | Help marks the option repeatable. Read all validated values with `(argument/numbers opts "offset")`. Add `:required true` to require at least one occurrence. |
| `(argument/integer "jobs" "j" :min 1 :max 32 :fallback 4 :help "Worker count.")` | Check each value against inclusive bounds. `(argument/expect-number opts "jobs")` returns the last value or the default 4. It traps for an undeclared or noninteger key. Use `argument/number` for optional lookup. Help includes bounds and default. |
| `(argument/optional-integer "start" :min 0 :fallback 1)` | Accept an optional positional i32. Omit the fallback to receive `None` from `argument/number` when absent. |
| `(argument/required-integer "index" :min 0)` | Require a positional i32. Read it with `(argument/expect-number opts "index")`. Help includes the inclusive range. |
| `(argument/required "src" "Source file.")` | Require a positional value. |
| `(argument/optional "dst" "Destination.")` | Accept a positional value if present. |
| `(argument/rest "files" "Additional files.")` | Collect remaining positionals. Add `:required true` to require at least one. |
| `(argument/required-decimal "x")` | Read a required positional with `argument/expect-decimal`. Use `--` before negative positionals. |
| `(argument/optional-decimal "y")` | Read a positional with `argument/decimal-value`. Omission gives `None`. |
| `(argument/optional-decimal-or "y" (f64/literal 0.5))` | Read an explicit value or its default with `argument/expect-decimal`. |
| `(argument/rest-decimals "samples" :required true)` | Require at least one trailing value. Use `argument/decimal-values` for parsed values and `argument/values` for their original spellings. |
| `(argument/rest-integers "delta" :min -5 :max 5)` | Validate each positional against inclusive bounds. Read the numbers with `argument/numbers` and the original spellings with `argument/values`. Both preserve duplicates. An omitted required list yields `MissingArgument`. |
| `(argument/one-of spec (array/literal text/T "csv" "json"))` | Restrict a text declaration to listed choices and show them in help. |

The only required parameter of `argument/flag`, `argument/option`, `argument/integer`, `argument/integers`, `argument/decimal`, `argument/decimals`, `argument/duration`, `argument/durations`, `argument/required-integer`, `argument/optional-integer`, `argument/required`, `argument/optional`, `argument/rest` and `argument/rest-integers` is the name.
The default help string and short alias are empty.
An option displays `TEXT` by default.
An integer option displays `N` and accepts the full signed i32 range unless you narrow it with inclusive bounds.
Only an explicit `:fallback` supplies a default and displays it in help.
The fallback must be in range.
Use `argument/expect-number` only when the value is guaranteed.

For positional durations, use `argument/required-duration`, `argument/optional-duration`, `argument/optional-duration-or` or `argument/rest-durations`.
Read them with the same accessors as named options.
Use `--` before negative positionals, for example `-- -1s 20ms`.

Duration options display `DURATION` by default.
Help lists the units `ns`, `us`, `ms` and `s` for both options and positionals.
Every occurrence must pass [duration/parse](../standard-library/time.md#durations-and-monotonic-time), including overridden values.
The parser accepts signed durations such as `-1.25ms`.
Malformed input, excess precision and signed nanosecond overflow return `(InvalidDuration key raw)`.
Defaults do not count as occurrences.
Parsing requires no clock grant.

Use `:bounds (argument/duration-bounds :min low :max high)` on any duration input.
Each endpoint has type `duration/T` and comparisons include equality.
Omit either endpoint to leave that side unrestricted.
Reversed bounds or a fallback outside the range give `BadSpec` when the parser registers the declaration.
An explicit value outside the range gives `(DurationOutOfRange key raw description)`, where `description` is the same limit text shown in help.
Parsing stops at the first invalid occurrence, even when a later value would be valid.

Decimal options display `DECIMAL` by default.
The parser checks every occurrence with [`f64/of-text`](../numerics/scalars.md#floating-point-values), including values later overridden.
A malformed value or overflow gives `(InvalidDecimal key raw)`.
Use `argument/values` for the original spellings.
Negative values work as separate arguments and attached to a short or long option.
For example, the following command prints `-1.20` and `.125` on separate lines.

```sh
printf '%s\n' -2 -1.20 .125 5e2 | ./dx run tests/fixtures/cli/in-range.dx --min -1.2 --max=1.25e-1
```

The [range filter](../../../../../tests/fixtures/cli/in-range.dx) uses [command/validate](supplied-arguments.md#validate-combinations) to turn the bounds into a predicate.
Equal bounds accept one value and inverted bounds exit with status 2 before the filter reads stdin.

Use `decimal-or` for a named option or `optional-decimal-or` for a positional argument with a finite binary64 default.
Help shows its shortest round-trip spelling, preserving `-0`.
NaN and infinite defaults produce `BadSpec` even if the caller supplies a valid override.
The fallback affects only `argument/decimal-value` and `argument/expect-decimal`.
When omitted, the argument has zero occurrences and both `argument/decimal-values` and `argument/values` return empty arrays.
The separate declaration lets commands that only read decimals omit the float formatter.

```sh
./dx run tests/fixtures/cli/scale.dx -v3 -v-0 --value=1e-1
./dx run tests/fixtures/cli/scale.dx --factor=-1.5 -v4
```

Use `argument/required-integer` for a positional number with no fallback.
Its optional `:min` and `:max` default to the signed i32 limits.
To pass a negative positional, use `--` before it so the parser treats it as data.
The parser preserves the original spelling in `argument/value`.

For a repeated integer option, `-o05 --offset=-2 -o 5` gives the numbers 5, −2 and 5 in that order.
Each occurrence is checked before the handler runs.
`argument/numbers` returns a fresh array of explicit integers and `argument/values` preserves their original spellings.
Both arrays are empty when the option is absent.
A fallback on `argument/integer` affects only the scalar lookup.
`argument/integers` and `command/integers` have no fallback.

Required named options appear in the usage line and carry a required marker in the option list.
Omission yields `MissingOption "--output"`.
A bare `-o` at the end yields `MissingValue "--output"`.
An explicit `--output=` supplies empty text.
Combining `:required true` with a fallback yields `BadSpec`.
Shared options can appear on either side of the subcommand.
Only the selected command’s local options are required.
Help, version and completion work before all required values have been supplied.

A text option accepts `:fallback` and `:help` in either order.
Omission leaves `argument/value` at `None` when the user supplies nothing.
An empty default or an explicit `--format=` produces `Some ""`.
A fallback must satisfy `argument/one-of` choices.
Invalid defaults produce `BadSpec` before parsing.
Only explicit occurrences affect `argument/has`, `argument/count` and `argument/values`.

Use `(argument/expect-value opts "format")` for a required positional, a required named option or an option with a declared text fallback.
It traps if the value is absent.
Use `argument/value` when omission is possible.
See [test-report](../../../../../tools/test-report.dx) for a filter that defaults to the empty substring.

The [greeting example](../../../../../tests/fixtures/cli/greet.dx) prints `greet 1.0` for `--version` and exits 0 before checking for missing arguments.
The version must be nonempty.
Use `:help` to override the generated description.
Without this declaration you can use `version` as an ordinary option name.
A version request accepts no value.
After `--` it is a positional argument.

Use `(argument/flag "verbose" :help "Show details.")` for a long option without a short name.
Reserve `h` and `help` for automatic help.
Arrange positional declarations in required, optional, then rest order.
Options can appear between positionals.
Use `--tag=value`, `--tag value`, `-tvalue`, `-t=value` or `-t value`.
Short flags can cluster as in `-vvv`.
A value may start with a dash.
A lone `-` is positional.
Use `--` before a child command to pass through its options literally.

For direct lookup, `(argument/parse name summary specs argv)` accepts an array of text excluding the program name.
Use `(argument/parse-with name summary specs argv decode)` to map a successful parse to a value of your choice.
Its decoder receives an `argument/T` and contributes its own host effects.
Use [command/parse](supplied-arguments.md) to derive a typed decoder from the declarations.
Match `(Ok (Run opts))`, `(Ok (Help message))`, `(Ok (Version value))` or `(Err error)`.
Render with `(argument/help name summary specs)` or `(argument/diagnostic name error)`.
The compiler checks `:effects []` on `argument/parse` and `argument/help`, including the callbacks that convert values and render defaults.
These functions perform no I/O.

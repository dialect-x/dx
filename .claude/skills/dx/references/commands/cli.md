# Declaring a CLI

[Documentation](../../../../../docs/index.md) · [Commands and scripts](../commands.md) · [Glossary](../../../../../docs/glossary.md)

Declare typed inputs with [std/command](../../../../../std/command.dx).
Use `cli/parse-as` to read process arguments and receive a typed value with no name lookup.
Use [command/parse](supplied-arguments.md) for a supplied argument array or see [upgrading from v0.2.0](supplied-arguments.md#upgrading-from-v020).
A single field works on its own.
Use [command/map](supplied-arguments.md#transform-one-argument) to transform a single decoded value or `command/try-map` if conversion can fail.
Use `(command/combine a b make)`, `(command/combine3 a b c make)` or `(command/combine4 a b c d make)` to pass two to four typed values to a function in declaration order.
See the [file finder](../../../../../tools/find-files.dx) for a flag, repeatable option and positional argument combined in one call.
Its result becomes the combined parser's result, so you can nest combinations to construct records or call a handler directly.

```dx
(import std/cli)
(import std/command)

(fn show [(verbose bool/T) (path text/T)] unit/T
  (if verbose (cli/println path) ()))

(fn main [] unit/T
  (cli/parse-as "show" "Display a path when requested."
    (command/combine (command/flag "verbose" "v" "Print the path.")
      (command/required "path" "Path to display.")
      show)))
```

| Declaration | Handler receives |
| --- | --- |
| `command/flag` | `bool/T` |
| `command/counted-flag` | An `i32/T` count of all occurrences |
| `command/options` | An array of all explicit text values |
| `command/choices` | An array of all explicit typed selections |
| `command/choice-or` | The type of the default and alternatives |
| `command/choice` | An optional selection from a named option |
| `command/required-choice-option` | A required named selection passed directly to the handler |
| `command/optional-choice` | An optional selection from a positional argument |
| `command/optional-choice-or` | A positional selection with a typed default |
| `command/required-choice` | A selected value from a required positional |
| `command/rest-choices` | An array of selected positional values in argument order |
| `command/empty` | `unit/T` with no arguments |
| [`command/when-supplied`](supplied-arguments.md#detect-explicit-inputs) | `None` for an omitted group or `Some` with its decoded result |
| `command/required` | `text/T` |
| `(command/required-option "input" "i" "FILE")` | `text/T` from a required named option |
| `(command/option-or "format" "csv" "f")` | `text/T` with a fallback of `"csv"` |
| `(command/optional-or "root" ".")` | A positional `text/T` with a fallback of `"."` |
| `command/option`, `command/optional` | `(option/T text/T)` |
| `(command/duration "max" "m")` | `(option/T duration/T)`, as in [time](../../../../../tests/fixtures/cli/time.dx) |
| `(command/required-duration-option "wait" "w")` | A required `duration/T` |
| `(command/duration-or "delay" (duration/of-milliseconds 50))` | A `duration/T` with a default of 50 ms |
| `(command/durations "sample" "s")` | An `(array/T duration/T)` in input order |
| `(command/required-duration "start")` | A required positional `duration/T` |
| `(command/optional-duration "end")` | A positional `(option/T duration/T)` |
| `(command/optional-duration-or "step" (duration/of-milliseconds 50))` | A positional `duration/T` with a default of 50 ms |
| `(command/rest-durations "samples")` | An `(array/T duration/T)` of trailing positional values in input order |
| `(command/decimal "max" "M")` | `(option/T f64/T)` with `None` for omission |
| `(command/required-decimal-option "min" "m")` | A required finite `f64/T`, as in [in-range](../../../../../tests/fixtures/cli/in-range.dx) |
| `(command/decimal-or "factor" (f64/literal 0.5) "f")` | An `f64/T` with a default of 0.5, as in [scale](../../../../../tests/fixtures/cli/scale.dx) |
| `(command/decimals "limit" "l" :required true)` | An `(array/T f64/T)` of one or more values in input order |
| `(command/integer "lines" "n" :min 0)` | `(option/T i32/T)` with `None` for omission and `Some 0` for `-n0` |
| `(command/integers "column" "c" "INDEX" :min 0 :required true)` | `(array/T i32/T)` of one or more explicit values, as in [csv-columns](../../../../../examples/csv-columns.dx) |
| `(command/integer-or "jobs" 4 "j" :min 1)` | `i32/T` with a fallback of 4 |
| `(command/required-integer-option "count" "n" :min 1)` | `i32/T` from a required named option, as in [repeat](../../../../../tests/fixtures/cli/repeat.dx) |
| `command/optional-integer` | `(option/T i32/T)` from a positional, preserving omission |
| `(command/optional-integer-or "start" 1 :min 0)` | A positional `i32/T` with a default of 1, as in [number-lines](../../../../../tests/fixtures/cli/number-lines.dx) |
| `command/required-integer` | `i32/T` from a required positional |
| `command/rest` | `(array/T text/T)` |
| `(command/required-decimal "x")` | A required positional `f64/T` |
| `(command/optional-decimal "y")` | A positional `(option/T f64/T)` |
| `(command/optional-decimal-or "y" (f64/literal 0.5))` | A positional `f64/T` with a default of 0.5 |
| `(command/rest-decimals "samples")` | An `(array/T f64/T)` of trailing positional values |
| `(command/rest-integers "byte" :min 0 :max 255 :required true)` | `(array/T i32/T)` in input order, as in [utf8-decode](../../../../../tests/fixtures/cli/utf8-decode.dx) |

Use `command/rest`, `command/rest-choices`, `command/rest-durations`, `command/rest-decimals` or `command/rest-integers` for the last positional declaration.
Each accepts zero or more values by default.
Add `:required true` for one or more.
Help shows `[byte...]` or `<byte...>` respectively.
A required list cannot follow an optional positional.
Options may appear between values.
Put negative numbers after `--`.

Define `limits` with `(command/duration-bounds :min (duration/of-milliseconds 0))` to reject negative durations.
Use `:max` for an upper limit or set both endpoints.
Pass the same inclusive limits to any named or positional duration declaration.
For example, `(command/duration-or "delay" (duration/of-milliseconds 50) :bounds limits)` defaults to 50 ms.
Help shows the limits and any default in the units used by [duration display](../standard-library/time.md#durations-and-monotonic-time).
See [duration validation](options.md) for the order of errors.

The compiler checks handler argument types.
The `argument` parser validates the entire command before running any handler.
Help, completion and argument scanning errors exit before decoding.
Use [command/validate](supplied-arguments.md#validate-combinations) for checks involving more than one decoded value.
A failure prints the command diagnostic and exits with status 2.
Try `./dx run compiler/dependency.dx --help`.
For a long `--version` option pass `:version "1.0"` after the parser in `cli/parse-as`.
See [greet](../../../../../tests/fixtures/cli/greet.dx).

For an optional positional argument, use `command/optional` when the handler needs to distinguish omission.
Use `command/optional-or` to pass a concrete default and show it in generated help.
For example, [list-directory](../../../../../tests/fixtures/cli/list-directory.dx) uses `(command/optional-or "path" "." "Relative directory.")` to list the granted root when the path is omitted.
An explicit empty string stays empty.
With the lower-level API, `(argument/optional "root" :fallback ".")` gives the same behavior.
Use `argument/expect-value` to read the result.
The default must be an allowed choice and does not count as an explicit occurrence in `argument/has`, `argument/count` or `argument/values`.

Use `command/required-option` when omitting a named option should be a usage error.
Use `command/option-or` when it should select a default.
The fallback comes immediately after the long name, followed by optional short name, label and help.
The last explicit value wins, including an empty string.
A bare option at the end of the command still requires a value.
The [file finder](../../../../../tools/find-files.dx) uses `(command/options "suffix" "s")` to match any supplied suffix in a single walk.
Add `--glob 'src/**/?.dx'` to filter the printed paths, including the root prefix when present.
The finder compiles the [pattern](../standard-library/paths.md#path-patterns) once and applies both filters before `--first`.
An invalid escape exits with status 2 and reports a zero-based UTF-16 offset.

For `-vvv`, use `(command/counted-flag "verbose" "v")` to receive 3.
Use `(command/options "include" "I" "DIR")` to collect `-Ia --include= -I a` as three strings, including the empty middle value.
Use `command/choices` with the same arguments as `command/choice` to collect all selected values.
Each occurrence is validated.
Missing flags give zero and missing repeated options give an empty array.
Shared options keep their order across the command name.
After `--` they are positional arguments.

These declarations show `(repeatable)` in generated help.
For the lower-level API use `argument/counted-flag` with `argument/count` and `argument/options` with `argument/values` or `argument/selections`.

Use the declaration array below for direct access to parsed arguments.

Use `cli/parse` in a command's entry point.
Give it the displayed program name, a summary and an optional array of declarations.
For a command without custom arguments, `(cli/parse "ping" "Check readiness.")` handles `-h` and `--help` and rejects unexpected arguments before the command runs.

```dx
(import std/argument)
(import std/cli)

(fn main [] unit/T
  (let opts (cli/parse "greet" "Print a greeting."
    (array/literal _
      (argument/version "1.0")
      (argument/flag "loud" "l" "Use capitals.")))
    (cli/println (if (argument/has opts "loud") "HELLO" "Hello"))))
```

Try the typed equivalent in [greet](../../../../../tests/fixtures/cli/greet.dx) with `./dx run tests/fixtures/cli/greet.dx --help` or `./dx run tests/fixtures/cli/greet.dx -l`.
Both `-h` and `--help` print usage to stdout and exit 0.
Invalid arguments print a diagnostic to stderr and exit 2.
On success you get an `argument/T`.
Look up values by the declared name without dashes.

A misspelling such as `./dx run tests/fixtures/cli/greet.dx --luod` prints this diagnostic to stderr and exits with status 2.

```text
greet: unknown option '--luod'
Did you mean '--loud'?
Try 'greet --help' for usage.
```

Match `(UnknownOption key hint)` or `(UnknownCommand key hint)` in a pure parser error.
The key retains the spelling before any attached option value.
The hint has type `(option/T text/T)`.
A suggested name must be the only visible name one Unicode scalar insertion, deletion, substitution or adjacent swap away.
The parser checks names at least three characters long against input at least two characters long, excluding the leading `--`.
It considers built-in help, shared options and options local to the selected command.
Short flags never receive hints.
Completion still uses prefixes.

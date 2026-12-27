# Parsing supplied arguments

[Documentation](../../../../../docs/index.md) · [Commands and scripts](../commands.md) · [Glossary](../../../../../docs/glossary.md#command-parser)

Use [std/command](../../../../../std/command.dx) to validate an array of words and decode a typed value.
Omit the program name from the array.
The parser reads no process arguments, writes no output and leaves error handling to you.
Use the same declarations with [cli/parse-as](cli.md) at a command’s entry point.

```dx
(import std/command)

(fn/private input [] (command/Parser i32/T)
  (command/combine
    (command/integer-or "jobs" 4 "j" :min 1 :max 8)
    (command/flag "serial")
    (lambda [jobs serial] (if serial 1 jobs))))

(test "scripts can reuse the same parser for multiple invocations"
  (let parser (input)
    (and
      (match (command/parse "build" "" parser (array/literal _))
        ((Ok (Run 4)) true)
        (_ false))
      (match (command/parse "build" "" parser (array/literal _ "-j8" "--serial"))
        ((Ok (Run 1)) true)
        (_ false))
      (match (command/parse "build" "" parser (array/literal _ "--jobs=9"))
        ((Err (InvalidInteger "--jobs" "9" 1 8)) true)
        (_ false)))))
```

For a `(command/Parser A)` the result has type `(result/T (argument/Action A) argument/Error)`.
The parser checks declarations, conversions and required arguments before running the decoder.
It decodes the groups of a combination in declaration order.
A decoder can perform host calls and these count toward the [effects](../language/fields.md) of `command/parse`.

| Result | Meaning |
| --- | --- |
| `(Ok (Run value))` | The decoder produced `value`. |
| `(Ok (Help message))` | The caller can display the generated usage text. |
| `(Ok (Version value))` | The caller receives the declared version string. |
| `(Err error)` | Use [argument/diagnostic](options.md) to format the structured failure. |

Pass `:version "1.0" :version-short "V"` to accept `--version` and `-V`.
Use `(command/complete parser words)` with the same version options to complete the last word.
The [shell protocol](completion.md) reserves `--dx-complete` at the process boundary.
In a supplied array the same word follows ordinary option parsing.

## Transform one argument

Use `command/map` to turn a parser for one type into a parser for another without changing its declarations.
The transformation runs only after successful decoding.
Use `command/try-map` when the transformation returns `(result/T B text/T)`.
A failure becomes `(InvalidCombination message)` and stops later decoders.
The [CSV to JSON Lines filter](../../../../../app/csv-json.dx) wraps the conversion in `command/when-supplied` to validate explicit names only when present.

```dx
(import std/command)

(test "a counted flag enables tracing from the second occurrence"
  (let parser (command/map (command/counted-flag "verbose" "v") (lambda [n] (>= n 2)))
    (match (command/parse "demo" "" parser (array/literal _ "-vv"))
      ((Ok (Run true)) true)
      (_ false))))
```

For example, decode a positional Base64 value before passing bytes to the command.

```dx
(import std/base64)
(import std/command)
(import std/result)

(fn/private payload [(word text/T)] (result/T byte-array/T text/T)
  (result/map-error (base64/decode word) (lambda [_] "expected Base64 data")))

(test "the command receives decoded bytes"
  (let parser (command/try-map (command/required "data") payload)
    (and
      (match (command/parse "demo" "" parser (array/literal _ "Kg=="))
        ((Ok (Run bytes)) (and (= (byte-array/length bytes) 1) (= (byte-array/get bytes 0) 42)))
        (_ false))
      (match (command/parse "demo" "" parser (array/literal _ "!"))
        ((Err (InvalidCombination "expected Base64 data")) true) (_ false)))))
```

## Validate combinations

Use `command/validate` around a parser whose constructor returns `(result/T A text/T)`.
The resulting parser produces an `A` on success and reports `(InvalidCombination message)` on failure.
Use the constructor to turn related options into a single value that the rest of the program can use directly.

```dx
(import std/command)
(import std/result)

(fn/private workers [(jobs i32/T) (serial bool/T)] (result/T i32/T text/T)
  (if (and serial (> jobs 1))
    (raise "serial mode requires one worker")
    (variant _ Ok jobs)))

(test "serial mode rejects multiple workers"
  (let parser (command/validate (command/combine
    (command/integer-or "jobs" 1 "j" :min 1)
    (command/flag "serial")
    workers))
    (and
      (match (command/parse "build" "" parser (array/literal _ "--serial"))
        ((Ok (Run 1)) true) (_ false))
      (match (command/parse "build" "" parser (array/literal _ "-j4" "--serial"))
        ((Err (InvalidCombination "serial mode requires one worker")) true) (_ false)))))
```

Validation runs during decoding.
A failure skips later groups and the enclosing constructor.
Earlier groups have already run, so keep actions such as opening files or reading stdin after a successful parse.
The [CSV filter](../../../../../app/csv-columns.dx) uses this pattern to choose between numeric indices and header names.

## Detect explicit inputs

Wrap a parser with `command/when-supplied` to tell whether the caller supplied any of its arguments.
A wrapped `(command/Parser A)` produces `(option/T A)`.
With no explicit occurrences the result is `None` and the wrapped decoder does not run.
A flag, an option or a positional word makes the result `Some`, even if the value equals its default.
One occurrence of a repeatable input is enough.
Other members of the group still receive their declared defaults.

```dx
(import std/command)
(import std/duration)
(import std/equal)
(import std/pair)

(test "a retry override includes the default for the omitted setting"
  (let retry (command/when-supplied
    (command/combine
      (command/integer-or "attempts" 3 :min 1)
      (command/duration-or "delay" (duration/of-milliseconds 100))
      pair/make))
    (and
      (match (command/parse "fetch" "" retry (array/literal _))
        ((Ok (Run (None))) true)
        (_ false))
      (match (command/parse "fetch" "" retry (array/literal _ "--attempts=3"))
        ((Ok (Run (Some [3 delay]))) (equal/same delay (duration/of-milliseconds 100)))
        (_ false)))))
```

Required inputs remain mandatory.
The wrapper preserves validation, help and completion.
Nested groups decide independently and `command/empty` has no inputs to supply.
At the lower level `(argument/has-any args specs)` checks for explicit occurrences by declaration name.

The [section reader](../../../../../support/section.dx) groups two filters with empty defaults.
A fragment alone prints its Markdown.
Passing `--search=` with the same fragment lists the headings in that section.

## Subcommands

Combine a shared parser and an array of [subcommands](choices.md#subcommands) with `(command/dispatch name summary shared routes argv)`.
Each `(command/Route S A)` receives shared inputs of type `S` and returns the same result type `A`.
Local arguments can differ across routes.
Dispatch validates all declarations and the selected invocation before decoding the shared inputs followed by the selected local inputs.
The result of the handler becomes the `Run` value.
Help, version requests, argument scanning errors and `(command/complete-commands shared routes words)` skip all decoders and handlers.
A failed shared validation skips local decoding.
A failed local validation wraps the error in `InCommand` so the diagnostic points to the selected subcommand’s help.
Both failures skip the handler.
See the [executable tests](../../../../../tests/command.test.dx) for dispatch order and failure cases.

## Upgrading from v0.2.0

Import `std/command` for typed field constructors, combinations, `command/empty` and `command/Parser`.
Use `command/subcommand` to build a typed route and `(command/Route S unit/T)` for handlers passed to `cli/run-with`.
Keep `std/cli` for process arguments, output and exit status.
A [plain module](../../../../../docs/spec/components.md) with only `std/command` for argument parsing needs no WASI imports.
An explicit type annotation on the result of `argument/parse` now uses `(argument/Action argument/T)`.

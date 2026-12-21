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
The parser validates the complete invocation before running the decoder.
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

The [section reader](../../../../../pkg/section.dx) groups two filters with empty defaults.
A fragment alone prints its Markdown.
Passing `--search=` with the same fragment lists the headings in that section.

## Subcommands

Combine a shared parser and an array of [subcommands](choices.md#subcommands) with `(command/dispatch name summary shared routes argv)`.
Each `(command/Route S A)` receives shared inputs of type `S` and returns the same result type `A`.
Local arguments can differ across routes.
Dispatch validates all declarations and the selected invocation before decoding the shared inputs followed by the selected local inputs.
The result of the handler becomes the `Run` value.
Help, version requests, errors and `(command/complete-commands shared routes words)` skip all decoders and handlers.
See the [executable tests](../../../../../tests/command.test.dx) for dispatch order and failure cases.

## Upgrading from v0.2.0

Import `std/command` for typed field constructors, combinations, `command/empty` and `command/Parser`.
Use `command/subcommand` to build a typed route and `(command/Route S unit/T)` for handlers passed to `cli/run-with`.
Keep `std/cli` for process arguments, output and exit status.
A [plain module](../../../../../docs/spec/components.md) with only `std/command` for argument parsing needs no WASI imports.
An explicit type annotation on the result of `argument/parse` now uses `(argument/Action argument/T)`.

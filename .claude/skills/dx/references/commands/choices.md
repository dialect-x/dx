# Typed choices and subcommands

[Documentation](../../../../../docs/index.md) · [Commands and scripts](../commands.md) · [Glossary](../../../../../docs/glossary.md)

Use `command/required-choice-option` when the caller must choose explicitly.
In [measure](../../../../../tests/fixtures/cli/measure.dx), the handler receives a `Unit` enum.
The [derived values](../standard-library/defaults.md#enumerating-cases) supply every case in declaration order.
The spelling function supplies the words used in help, parsing and completion.
Omitting `--unit` or passing an unknown spelling exits with status 2 before the handler runs.

```lisp
(import std/command)
(import std/enum)
(enum Unit (Bytes) (CodeUnits) :derive [enum/Values])

(command/required-choice-option "unit"
  ((enum/values Unit))
  spelling "u" "UNIT" "Count UTF-8 bytes or UTF-16 code units.")
```

For a named option with a typed default, use `command/choice-or`.
The [greeting example](../../../../../tests/fixtures/cli/greet.dx) passes a `Language` enum to its handler.

```dx
(import std/command)
(import std/enum)
(import std/equal)
(enum Language (English) (French) :derive [enum/Values equal/Eq])

(let fallback (variant Language English)
  (command/choice-or "language" fallback (enum/alternatives fallback)
    code "L" "CODE" "Greeting language."))
```

Help and completion show the default first.
`enum/alternatives` supplies the remaining cases in declaration order.
Pass an explicit array excluding the default to restrict the choices.
The spelling function runs once per value and must give each a distinct name.
The parser uses those names for help, completion and validation.
The last explicit selection wins.
Use `argument/choice-or` with the same arguments for a pure `argument/Choices` declaration.

For a positional argument, use `command/optional-choice` to preserve omission or `command/optional-choice-or` for a concrete default.
With the same `Language` and `code` as the greeting example, this declaration accepts `en` or `fr` and defaults to English.

```dx
(import std/command)
(let fallback (variant Language English)
  (command/optional-choice-or "target" fallback (enum/alternatives fallback)
    code "Output language."))
```

For an optional selection without a default, give `command/optional-choice` the complete list of values.
Its handler receives `(option/T Language)`.
The pure equivalents are `argument/optional-choice-or` and `(argument/choices (argument/optional "target") values code)`.
A default appears in help and completion but does not count as an explicit occurrence.
Repeated spellings invalidate a declaration.
Run `tests/commands.sh choice-options` for the packaged examples.

Use `argument/choices` to associate spellings with enum cases, records or other values.
Give the parser the resulting `argument/choice-spec` and keep the typed declaration for lookup.
The same spellings appear in help, validation errors and completion in declaration order.

```dx
(import std/argument)
(import std/cli)

(enum Mode (Fast) (Full))

(fn spelling [(mode Mode)] text/T
  (match mode ((Fast) "fast") ((Full) "full")))

(fn main [] unit/T
  (let/* [
    (modes (argument/choices (argument/option "mode" "m" :fallback "fast")
      (array/literal Mode (variant Mode Fast) (variant Mode Full)) spelling))
    (opts (cli/parse "check" "Select checks." (array/literal _ (argument/choice-spec modes))))]
    (match (argument/expect-choice opts modes)
      ((Fast) (cli/println "Quick check"))
      ((Full) (cli/println "All checks")))))
```

`(argument/choice opts modes)` returns an option containing the last explicit selection or the declared fallback.
With neither, it returns `None`.
Use `argument/expect-choice` for a required positional or an option with a fallback.
It traps on absence.

Use `(argument/selections opts modes)` for repeated options and `argument/rest` positionals.
Like `argument/values`, it returns a fresh array of explicit occurrences in argument order, including duplicates.
A default supplies no occurrences.
Use the same typed declaration that supplied the parser spec.
An unrecognized spelling from an unrelated spec traps.

In [test-report](../../../../../tools/test-report.dx), `list` accepts zero or more areas and `show` requires one group.
Try `./dx run tools/test-report.dx list streams protocols -fnames`.
The view prints the union in table order, so a repeated area never duplicates a row.

Both `argument/choices` and `argument/one-of` require a nonempty list with distinct spellings.
Parsing returns `BadSpec` for an empty list, duplicates or an unlisted fallback.
The declaration snapshots the input array and computes each spelling once.
The selected values retain their original identities.

## Subcommands

Use `cli/run-with` for typed handlers.
The shared parser supplies the first argument to every handler.
Each `command/subcommand` pairs a local parser with a handler whose second argument matches that parser.
Use [command/dispatch](supplied-arguments.md#subcommands) to select and run a handler with a supplied array of arguments.
Use `(command/empty)` for either position when there are no fields.

```dx
(import std/cli)
(import std/command)
(import std/text)

(fn greet [(loud bool/T) (name text/T)] unit/T
  (cli/println (text/format (if loud "HELLO " "Hello ") name)))

(fn bye [(loud bool/T) (unused unit/T)] unit/T
  (cli/println (if loud "BYE" "Bye")))

(fn main [] unit/T
  (cli/run-with "hello" "Send a greeting."
    (command/flag "loud" "l" "Use capitals.")
    (array/literal _
      (command/subcommand "greet" "Say hello." (command/required "name") greet)
      (command/subcommand "bye" "Say goodbye." (command/empty) bye))
    :version "1.0" :version-short "V"))
```

Both `hello -l greet Ada` and `hello greet --loud Ada` print `HELLO Ada`.
Use `hello greet -h` for command help.
The parser validates declarations for every command, then decodes only the selected command and the shared fields.
Help, version, completion and usage errors skip decoding.
The optional `:version-short` also works with `cli/parse-as` when `:version` is set.

In [test-report](../../../../../tools/test-report.dx), `command/choice` supplies an optional format enum to both commands.
Derived `enum/Values` gives help, validation and completion the same order.
The private `report` helper uses each command’s typed default in its help and passes it to the handler when the option is absent.
`list` defaults to `csv` and `show` defaults to `description`.
The last explicit `--format` wins on either side of the command.
The `list` parser combines a defaulted filter with `command/rest-choices` to produce an iterator.
The `show` parser uses `command/required-choice` to return one catalog row.
Each choice parser takes a name, an array and a spelling function.
A named option also accepts a short name and a value label before the help text.

### Handling parsed arguments directly

For direct dispatch, pass handlers with type `(-> argument/T unit/T)` to `argument/command`.
The first argument can also be a closure capturing local data.
Omit the final array of declarations when a command only uses shared options.

```dx
(import std/argument)
(import std/cli)

(fn greet [(opts argument/T)] unit/T
  (cli/println (if (argument/has opts "loud") "HELLO" "Hello")))

(fn main [] unit/T
  (cli/run "hello" "Send a greeting."
    (array/literal _ (argument/flag "loud" "l" "Use capitals."))
    (array/literal _
      (argument/command greet "greet" "Say hello.")
      (argument/command
        (lambda [opts] (cli/println (if (argument/has opts "loud") "BYE" "Bye")))
        "bye" "Say goodbye."))))
```

The first array contains shared flags and value options.
Pass `(array/literal _)` for none.
Both `-l greet` and `greet --loud` print `HELLO`.
Use `--help` to list commands and `greet --help` to see the selected command's arguments and shared options.
Command-specific options must follow the name.

Put `(argument/version "0.1.0" "V")` in the shared array to accept a version request on either side of the command name.
Try `./dx run tools/test-report.dx show --version`.
The CLI prints the root program name and the version on stdout and skips the handler.
Pure parsers return the declared version string without the program name.

Shared values accumulate in argv order across the command name.
`argument/value` and `argument/number` use the last supplied value.
An option expecting a value consumes a command-looking word as its value.
The first `--` disables all option processing for the rest of the invocation, even before the command name.
Shared declarations cannot be positional or reuse a command's argument name or short alias.
Different commands can reuse local names.
Missing and unknown commands exit 2.
Invalid command arguments point to the relevant help page.
All declarations are checked before dispatch, including duplicate names and invalid options in unselected commands.

For typed routing, replace the handler with an enum tag.
`(cli/dispatch name summary shared commands)` returns a pair of the tag and parsed arguments.
The pure form `(argument/dispatch name summary shared commands argv)` returns `(Ok (Selected tag opts))`, `(Ok (Usage message))`, `(Ok (Version value))` or `(Err error)`.
Render errors with `argument/diagnostic` using the root name.
`(argument/commands-help name summary shared commands)` renders the command list directly.

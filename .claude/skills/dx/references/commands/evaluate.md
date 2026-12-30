# Evaluating expressions and setting deadlines

[Documentation](../../../../../docs/index.md) · [Commands and scripts](../commands.md) · [Glossary](../../../../../docs/glossary.md)

Start `./dx` in a terminal and type `(+ 20 22)` at the `dx>` prompt.
Press Ctrl-D at an empty prompt to quit.
When stdin or stdout is redirected, bare `./dx` shows the command list without reading expressions.
Use `./dx eval` to evaluate piped input.

Run `./dx eval EXPR` with a current standalone compiler to print a value and its inferred type.
Use `--import` to include standard modules.
The compiler reads the bundled library and the expression runs without host access.

```console
$ ./dx eval --import std/text '(text/parse-i32 "42")'
(Some 42) : (std/option/T i32/T)
$ ./dx eval --import std/json '(json/read "[1,true,null]")'
(Ok (Array [(Number "1") (Bool true) (Null)])) : (std/result/T json/T i32/T)
$ ./dx eval '(array/literal _ (ref/null (array/T i32/T)) (ref/nullable (array/literal _ 1 2)))'
[null [1 2]] : (array/T (Nullable (array/T i32/T)))
```

## Native previews on Linux amd64

A single expression returning `i32/T`, `i64/T`, `bool/T` or `unit/T` can run through Wasmtime without Node, with or without a deadline.
Packaged installations and checkouts built with `tools/bootstrap.sh` include the display helpers.
The native host uses them for single expressions and piped input with or without `--stdio`.

- [Scalars](previews.md#scalars-and-references) include signed 31-bit references, floating-point values, text and SIMD vectors.
  Text and 31-bit references can be nullable.
- [Formatted values](previews.md#text-and-formatted-values) include text builders, dates, durations and UUIDs.
  They keep their inferred types and can appear inside recursive previews.
- [Arrays and collections](previews.md#arrays-and-collections) include mutable and immutable arrays, packed byte and 16-bit arrays, bitsets, radix tries and line indexes.
  Growable vectors, line indexes, bags and sorted arrays can nest with ordinary arrays, packed arrays and SIMD vectors.
  Maps, sets, directed graphs, bitsets, radix tries, ordered trees and ranges also support recursive previews.
  A partially visible entry keeps a placeholder for each clipped field.
- [Lists, records and variants](previews.md#lists-records-and-variants) can nest with standard pairs and ordinary arrays when their leaves are supported scalars or formatted values.
  This includes options, results and recursive JSON values.
  Ordinary arrays, public records, enums, pairs and lists can hold null references or be nullable themselves.
  A null result has no length or truncation flag.

[Sixteen shared slots](previews.md#json-and-preview-limits) bound the preview even for cyclic data.
Each visible null consumes one slot and each text fragment has its own limit.
A missing native display helper fails a single expression before execution.
A pipeline reports the error on stderr or in the JSON reply and continues with the next expression.

## Compiler selection and type queries

Checkouts can build the host with `tools/test-host.sh` using the [native prerequisites](../../../../../docs/guide/compiler.md).
You can select a current compiler with `--compiler FILE.wasm` or `DX_COMPILER` for piped value and type queries.
The installed launcher skips the startup probe when the selected file matches its packaged compiler byte for byte.
With Bash 5, `stty` and a current compiler on Linux amd64, interactive value sessions use the native host.
If a display helper is missing, the terminal reports the problem and accepts the next expression.
Installed tools on Linux amd64 and Apple Silicon macOS can also run value sessions without Node or a native host.
Use the system Bash on macOS and Bash 5 or newer on Linux.

Use `./dx eval --type EXPR` to check the expression and print only its type.
This also works for functions and other values without a preview.
The compiler checks the whole expression and skips Wasm generation and execution.
Choose either `--type` or `--timeout MS`.

```console
$ ./dx eval --type '(lambda [(x i32/T)] (+ x 1))'
(-> i32/T i32/T)
$ ./dx eval --type '(i32// 1 0)'
i32/T
```

Omit the expression after `--type` to keep checking types interactively.
With a current compiler on Linux amd64, piped type queries and interactive type queries with Bash 5 and `stty` run without Node.
Use the arrow keys to recall earlier input and Ctrl+C to clear an unfinished expression.
Use plain input for multiline expressions or add `--stdio` for independent JSON replies.

```sh
printf '(let x 1\n  (+ x 2))\ntrue\n' | ./dx eval --type
```

This prints `i32/T` and `bool/T` on separate lines.
Add one `--import` per standard namespace before the expression or `--stdio`.
The selection applies to every expression in the session.

```console
$ ./dx eval --import std/path '(path/resolve "src/lib" "../main.dx")'
"src/main.dx" : text/T
$ ./dx eval --import std/duration '(duration/of-milliseconds 1500)'
"1.5 s" : duration/T
$ ./dx eval --type --import std/path '(path/maybe-relative "a" "b")'
(std/option/T text/T)
$ ./dx eval --import std/path '(path/maybe-relative "a" "b")'
(Some "../b") : (std/option/T text/T)
$ ./dx eval --import std/path '(path/maybe-relative "/" "b")'
(None) : (std/option/T text/T)
$ ./dx eval --import std/text '(text/split-once "a=b" "=")'
(Some (Pair "a" "b")) : (std/option/T (std/pair/T text/T text/T))
$ ./dx eval --import std/utf8 '(utf8/decode (byte-array/literal 65))'
(Ok "A") : (std/result/T text/T i32/T)
$ ./dx eval --import std/utf8 '(utf8/decode (byte-array/literal 65 255))'
(Err 1) : (std/result/T text/T i32/T)
$ ./dx eval --import std/path --import std/option '(option/value-or (path/maybe-relative "a" "b") "bad")'
"../b" : text/T
```

Use `./dx eval --type --stdio` for one JSON reply per input line.
Put `--stdio` last, as in `./dx eval --import std/option --stdio`.
A successful type query returns only `ok` and `type`, for example `{"ok":true,"type":"i32/T"}`.
Each line is independent, including an empty line or an unfinished expression.
LF, CR and CRLF end a request and the final line can omit the terminator.
The reader replaces malformed UTF-8 with U+FFFD and preserves an initial byte order mark.

Quote the whole expression for the shell.
A failed evaluation writes its diagnostic to stderr and exits with status 1.
Omit the argument to read successive expressions from the terminal or a pipe.
Open groups continue across lines and change the terminal prompt to `...`.
The reader skips comments and separators and ignores delimiters inside strings.
Write a newline inside a string as `\n`.
A mismatched closer or an unterminated string reports an error immediately.
Diagnostics count lines from the start of the current expression.

Enter `:cancel` on its own line to discard unfinished input.
At a terminal, Ctrl+C also interrupts a running expression and keeps the compiler alive.
If compilation is in progress, the launcher discards its eventual reply without starting the expression.
Send EOF to finish.
EOF with an open group reports the innermost unclosed delimiter and exits with status 1.
Use `--stdio` for a separate JSON reply to every line, including incomplete input.

```sh
printf '%s\n' '(+ 40 2)' 'x' '(let x 2 (= x 2))' | ./dx eval --stdio
```

```jsonl
{"ok":true,"type":"i32/T","value":"42"}
{"ok":false,"diagnostic":"<eval>:1:1: unbound name 'x'"}
{"ok":true,"type":"bool/T","value":"true"}
```

The `--stdio` input is one raw dX expression per line.
Each reply is a single JSON object.
The value is display text so large integers and negative zero retain their spelling.
See [evaluator previews](previews.md) for display formats, nested values and truncation rules.

Use builtins and local bindings within an expression.
The session keeps the compiler alive and starts each expression with fresh bindings and a fresh Wasm instance.
Syntax errors, type errors and Wasm traps leave the next request usable.
By default the compiler opens no directories.
Explicit imports allow the compiler to read only the bundled standard library.
Workspace imports and host calls are unavailable and the evaluator rejects Wasm imports.
Run only trusted expressions because compilation, memory and output size remain unbounded.

## Execution deadlines

Pass `--timeout MS` after any `--compiler FILE.wasm` and before the expression or `--stdio`.
The optional limit applies separately to each call into the compiled expression.
It excludes compilation, module instantiation and display formatting.
Supply a positive decimal integer from 1 through 2147483647 in milliseconds.
The default has no deadline.
Both the native Linux host and the portable launcher support deadlines for one-shot expressions and streams.
Timed portable value previews require Perl.
After a timeout the stream accepts another expression with its full time allowance.
Time spent waiting for input does not count toward that allowance.

```sh
printf '%s\n' '(while true ())' '(+ 40 2)' | ./dx eval --timeout 100 --stdio
```

```jsonl
{"ok":false,"diagnostic":"execution timed out after 100 ms"}
{"ok":true,"type":"i32/T","value":"42"}
```

A timeout ends a single-expression invocation with status 1.
In a session it fails only the current request.

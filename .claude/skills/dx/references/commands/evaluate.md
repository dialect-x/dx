# Evaluating expressions and setting deadlines

[Documentation](../../../../../docs/index.md) · [Commands and scripts](../commands.md) · [Glossary](../../../../../docs/glossary.md)

Run `./dx eval EXPR` with a current standalone compiler to print a value and its inferred type.
On Linux amd64 a single expression returning `i32/T`, `i64/T`, `bool/T` or `unit/T` can run through Wasmtime without Node with or without a deadline.
Packaged installations and checkouts built with `tools/bootstrap.sh` also display `i31/T`, floating-point values, text and `v128/T` without Node.
Vectors display as 16 hexadecimal bytes in lane order.
The evaluator widens `f32/T` values to `f64/T` for display, so `./dx eval '(f32/literal "0.1")'` prints `0.10000000149011612 : f32/T`.
Mutable and immutable arrays of `i31/T`, `i32/T`, `i64/T`, `f32/T`, `f64/T`, `bool/T`, `unit/T` or `text/T` work without Node, as do packed byte and 16-bit arrays.
Text and 31-bit references can be nullable as individual results or as array elements.
Nested arrays of these scalar types work without Node at any depth when the rows are non-null.
Mutable and immutable arrays can mix.
Each row, including an empty row, and each leaf consumes one of the sixteen shared slots.
Non-null public records, enums, arrays, standard pairs and linked lists can nest inside one another when their leaves are supported scalars.
This includes recursive JSON values and parse results.
For example, `./dx eval --import std/json '(json/read "[1,true,null]")'` prints `(Ok (Array [(Number "1") (Bool true) (Null)])) : (std/result/T json/T i32/T)`.
Even a cycle stops after sixteen visible slots.
Each element spends a slot before its fields, so the last element can show just a constructor name and an ellipsis.
For example, `./dx eval --import std/line-index '(array/literal _ (new line-index/Position 2 3))'` displays `[{:line 2 :column 3}] : (array/T line-index/Position)`.
For example, `./dx eval '(array/literal _ (ref/null text/T) (ref/nullable "null"))'` prints `[null "null"] : (array/T (Nullable text/T))`.
One-shot evaluation also displays `Some` and `None` for standard options containing `unit/T`, `bool/T`, `text/T`, `i31/T`, `i32/T`, `i64/T`, `f32/T` or `f64/T`.
For example, `./dx eval --import std/text '(text/parse-i32 "42")'` prints `(Some 42) : (std/option/T i32/T)`.
Options of `(Nullable i31/T)` or `(Nullable text/T)` distinguish `(None)` from `(Some null)`.
A present string containing the word null displays as `(Some "null")`.
Standard pairs display without Node when each field is `text/T`, `bool/T`, `unit/T`, `i31/T`, `i32/T`, `i64/T`, `f32/T` or `f64/T`.
For example, `./dx eval --import std/pair '(pair/make 42 "hi")'` prints `(Pair 42 "hi") : (pair/T i32/T text/T)`.
Options of the same pairs also display without Node, including values from `text/split-once` and `rb-tree/maybe-at`.
Each text fragment has its own preview limit.
Top-level hash maps display up to eight entries without Node when both fields have the scalar types supported by pairs or nullable text or 31-bit references.
Hash sets with scalar members display up to sixteen distinct values without Node.
Bitsets, radix tries and directed graphs with scalar keys also display up to sixteen members without Node.
Graph previews list distinct node keys without following edges.
Line indexes, ordered bags and sorted arrays of scalar items display the first sixteen positions without Node.
Each bag occurrence uses a position.
Sorted arrays show the stored items without computing keys or comparing them again.
Ordered trees, range sets and range maps with scalar fields also display without Node.
The sixteen shared slots fit eight key-value pairs, eight intervals or five complete map intervals and the start of a sixth.
Nested collections of these kinds use the general preview renderer.
Standard lists of `bool/T`, `unit/T`, `i31/T`, `i32/T`, `i64/T`, `f32/T`, `f64/T` or `text/T` display up to 16 items without Node.
Lists also accept `(Nullable i31/T)` and `(Nullable text/T)` and display null references as `null`.
A nested list displays `(list …)` when it has items but no slots remain.
A pair uses a separate placeholder for each hidden field, so it can display as `(Pair … …)`.
For example, `./dx eval --import std/list '(list/prepend 42 (list/empty))'` prints `(list 42) : (list/T i32/T)`.
Standard results work without Node when each payload is `text/T`, `bool/T`, `unit/T`, `i31/T`, `i32/T`, `i64/T`, `f32/T` or `f64/T`.
The two payload types can differ.
For example, `./dx eval --import std/utf8 '(utf8/decode (byte-array/literal 65 226 130))'` prints `(Err 1) : (std/result/T text/T i32/T)` because the incomplete sequence starts at byte 1.
Use `--import` to include standard modules in these expressions.
The compiler reads the bundled library and the expression runs without host access.
With a current compiler and native host on Linux amd64, piped `dx eval` with or without `--stdio` displays these values without starting Node.
The session starts Node on the first general preview or missing display helper and reuses it for later general previews.
Checkouts can build the host with `tools/test-host.sh` using the [native prerequisites](../../../../../docs/guide/compiler.md).
You can select a current compiler with `--compiler FILE.wasm` or `DX_COMPILER` for piped value and type queries.
The installed launcher skips the startup probe when the selected file matches its packaged compiler byte for byte.
Interactive sessions and older compilers without the multiline protocol still use Node.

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
With a current compiler on Linux amd64, piped type queries run without Node.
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
On Linux amd64 the native host supports deadlines for one-shot expressions and streams.
After a timeout the stream accepts another expression with its full time allowance.
Time spent waiting for input does not count toward that allowance.
General previews still use Node.

```sh
printf '%s\n' '(while true ())' '(+ 40 2)' | ./dx eval --timeout 100 --stdio
```

```jsonl
{"ok":false,"diagnostic":"execution timed out after 100 ms"}
{"ok":true,"type":"i32/T","value":"42"}
```

A timeout ends a single-expression invocation with status 1.
In a session it fails only the current request.

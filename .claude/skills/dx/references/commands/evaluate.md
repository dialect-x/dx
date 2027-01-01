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

## Explore the prompt

The [prompt commands](../../../../../docs/spec/evaluator.md#prompt-commands) require dX v0.46.0 or later.
Start `dx` without arguments in a terminal or run `./dx` in the checkout.
Enter `:help` to see the commands or `:help eval` to see the options for a new session.

Try splitting text into words.
Search by a phrase, read the signature, check the type and pull just the first two items.

```console
dx> :search Tokenizes text
std/text/words  Tokenizes text separated by ASCII whitespace.
dx> :help std/text/words
(fn words [(source text/T)] (iter/T Word))

Tokenizes text separated by ASCII whitespace.
Yields nonempty words and their scalar offsets in source order, preserving unpaired UTF-16 units.
dx> :import std/text
(import std/text)
dx> :type (text/words "a b c")
(std/iter/T text/Word)
dx> :take 2 (text/words "a b c")
[{:value "a" :start 0 :end 1} {:value "b" :start 2 :end 3}] : (array/T text/Word)
dx> :imports
(import std/text)
dx> :reset
No standard imports.
dx> :quit
```

`:search TERM` passes the rest of the line to `dx help --search` as a single phrase.
Omit shell quotes.
`:help NAME` reads the installed help for a command, standard module or member.
A [project session](#try-a-project-module) checks its active project imports first.
Neither command changes the imports.

`:import std/NAME` makes one standard module available to later expressions.
A repeated import adds nothing and a failed import leaves the list unchanged.
`:reset` restores the modules given with `--import` at startup.
Each expression still has fresh bindings.

`:type EXPR` checks the expression without executing it.
For example, `:type (i32// 1 0)` prints `i32/T` and evaluating `(i32// 1 0)` reports division by zero.
`:take N EXPR` evaluates an iterator expression and collects up to 16 items in an array.
Choose a count from 0 to 16.
The expression runs even for zero, but the collector never asks for item N + 1.
The iterator may have to scan many inputs to produce one item.
Use [a deadline](#execution-deadlines) for slow expressions.
`std/iter` and `std/array` are in scope for that request alone.
In a `--type` session the command reports the array type without executing the expression.

Continue an unfinished expression at `...` or enter `:cancel` to discard it.
Ctrl+C also interrupts execution.
Use `:quit` or Ctrl-D at an empty prompt to leave.
Only the interactive prompt accepts these commands, except for `:cancel` in plain multiline input.
Use [command options](#compiler-selection-and-type-queries) for pipes and JSON clients.

## Try a project module

With dX v0.49.0 or later, save this module as `offer.dx` in an empty directory.

```dx
(import std/iter)

; Describes a price in cents and how many items are available.
(export/struct Quote [(cents i32/T) (stock i32/T)])

; Returns the current offer.
(export/fn today [] Quote (new Quote 125 9))

; Lists the quantities a customer can order.
(export/fn quantities [] (iter/T i32/T)
  (iter/range 1 (+ 1 (get (today) stock))))
```

Start `dx eval --workspace .` in that directory.
Enter `:modules` to see which imports you can try.
Use the module name without the `.dx` extension.

```console
dx> :modules
:import offer
dx> :import offer
(import offer)
dx> :search Price in cents
offer/Quote  Describes a price in cents and how many items are available.
dx> :help offer/today
offer/today  offer.dx:7:12
(fn today [] Quote)

Returns the current offer.
dx> :type (offer/today)
offer/Quote
dx> (offer/today)
{:cents 125 :stock 9} : offer/Quote
dx> :take 3 (offer/quantities)
[1 2 3] : (array/T i32/T)
dx> :imports
(import offer)
dx> :reset
No imports.
dx> :quit
```

Use `:help offer` to list the module's public names.
`:help offer/today` shows the source location, signature and documentation for one name.
`:search` looks for a phrase in public names and documentation in your project imports.
If none match, it searches the standard library.

For an unsaved preview, open `offer.dx` in [dialect-X 0.9.0 or later](../../../../../plugins/vscode/README.md#try-an-expression) and run **dX: Try Expression**.
Type `(offer/today)` or `:take 3 (offer/quantities)`.
The editor imports the open module for you.

Try changing the price in `offer.dx` before you reset the session.
Save it and call `(offer/today)` again to see the new price.
The prompt also picks up changes to imported files, `lib.dx` and `dx.lock`.
If an edit breaks the project, repair the file and repeat the call in the same session.
For one call from the shell, use `dx eval --workspace . --import offer '(get (offer/today) cents)'`.
Use the same options with `--type` to skip execution or `--stdio` to receive one JSON reply per input line.

The compiler can read the directory you chose.
Expressions still run without host access.
If the directory contains a [library declaration](../../../../../docs/spec/dependencies.md#checking-a-library-declaration), use the same imports as a caller in that library.
Fetch pinned dependencies once with `dx fetch`.
The prompt reads the local lock and works offline.
Without `--workspace`, only standard imports are available.

Select a nested library when one of its dependencies lives beside it.
For example, move the `offer.dx` file into a new `season` library, then try it from a sibling `shop`.

```sh
mkdir season shop
mv offer.dx season/
printf '%s\n' '(library "catalog" (expose offer))' > season/lib.dx
printf '%s\n' '(library "store" (depend spring (path "../season")))' > shop/lib.dx
dx eval --workspace . --project shop --import spring/offer '(offer/today)'
```

The result is `{:cents 125 :stock 9} : offer/Quote` with the original price.
Resolve both paths from the current directory, as with `dx check --workspace . --all shop`.
Start `dx eval --workspace . --project shop` to browse the same library before importing anything.

```console
dx> :modules
:modules spring/
dx> :modules spring/
:import spring/offer
dx> :imports
No imports.
dx> :import spring/offer
(import spring/offer)
dx> (offer/today)
{:cents 125 :stock 9} : offer/Quote
dx> :quit
```

A line starting with `:modules` opens another level and a line starting with `:import` adds a module.
Dependency paths list only names that library exposes.
Use `:modules std` to see standard modules.
Both `:help spring/offer/today` and `:help offer/today` find the definition in `season/offer.dx`.

## Try a proposed dependency

In a development checkout, try an update without replacing `shop/lib.dx`.
Continue with the `shop` and `season` directories above.
Give the new library a lower price and add it under the name `sale`.

```sh
mkdir summer
printf '%s\n' '(library "sale" (expose offer))' > summer/lib.dx
sed 's/125 9/100 3/' season/offer.dx > summer/offer.dx
dx fetch --workspace . --prepare-update review --add-path sale ../summer shop
dx eval --workspace . --project shop --candidate review
```

```console
dx> :modules
:modules sale/
:modules spring/
dx> :modules sale/
:import sale/offer
dx> :import sale/offer
(import sale/offer)
dx> :help offer/today
offer/today  summer/offer.dx:7:12
(fn today [] Quote)

Returns the current offer.
dx> :type (offer/today)
offer/Quote
dx> (offer/today)
{:cents 100 :stock 3} : offer/Quote
dx> :take 3 (offer/quantities)
[1 2 3] : (array/T i32/T)
dx> :quit
```

For a script, use `dx eval --workspace . --project shop --candidate review --import sale/offer '(offer/today)'`.
The compiler resolves `../summer` from `shop` and rereads changed proposal files between calls.
The saved project still offers only `spring`.
For Git packages, [review the plan and resolve the proposal](../../../../../docs/spec/dependencies.md#checking-the-proposal-offline) first.
The prompt never fetches packages or accepts a proposal.

## Native previews on Linux amd64

A single expression returning `i32/T`, `i64/T`, `bool/T` or `unit/T` can run through Wasmtime without Node, with or without a deadline.
Packaged installations and checkouts built with `tools/bootstrap.sh` include the display helpers.
In a checkout with only the seed, `tools/test-host.sh` builds the helpers alongside the native host.
After changing a display helper, run `tools/test-host.sh --refresh` to rebuild it.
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
Installed tools on Linux amd64, Linux ARM64 and Apple Silicon macOS can also run value sessions without Node or a native host.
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
The default interactive compiler can read the bundled standard library.
Use `--import std/NAME` to include a standard module in piped input, single expressions or sessions with an explicit compiler.
Use [`--workspace DIR`](#try-a-project-module) to give the compiler access to project imports as well.
The evaluator rejects host calls and Wasm imports.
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

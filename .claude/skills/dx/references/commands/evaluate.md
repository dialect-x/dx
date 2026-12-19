# Evaluating expressions and setting deadlines

[Documentation](../../../../../docs/index.md) · [Commands and scripts](../commands.md) · [Glossary](../../../../../docs/glossary.md)

Run `./dx eval EXPR` with a current standalone compiler to print a value and its inferred type.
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
A successful type query returns only `ok` and `type`, for example `{"ok":true,"type":"i32/T"}`.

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
Text results include their JSON quotes and escapes.
The evaluator uses the same quoting for the standard date, datetime, duration, timestamp and UUID types.
These values retain their inferred type and use their standard `text/Display` spelling.
A nested value costs one slot and a missing nullable value displays as `null`.
Results can be `i31/T`, `i32/T`, `i64/T`, `f32/T`, `f64/T`, `bool/T`, `unit/T`, `text/T`, `v128/T`, packed arrays or nested arrays of these types.
Standard pairs, options and results can contain any displayable type, including nested pairs, options and results.
An `i31/T` result displays the low 31 bits as a signed integer from -1073741824 through 1073741823.
Nullable integer references, text and arrays show `null` for an absent value.
Present values keep their usual display, so the text `"null"` remains distinct from `null`.
Widening an integer reference to `eq/T` loses its display type.

```console
$ ./dx eval '(i31/from-i32 1073741824)'
-1073741824 : i31/T
$ ./dx eval '(array/literal _ (ref/null i31/T) (ref/nullable (i31/from-i32 0)))'
[null 0] : (array/T (Nullable i31/T))
```

The type `v128/T` preserves the bits without recording which lane shape produced them.
The evaluator shows all 16 bytes in increasing byte-lane order, starting with the low byte of the first lane.
For example, each copy of `42` below occupies four bytes.

```console
$ ./dx eval '(i32x4/splat 42)'
[0x2a 0x00 0x00 0x00 0x2a 0x00 0x00 0x00 0x2a 0x00 0x00 0x00 0x2a 0x00 0x00 0x00] : v128/T
```

Mutable and immutable packed arrays display each unsigned byte with two hexadecimal digits and each unsigned 16-bit element with four.
For example, `./dx eval '(byte-array/literal 0 10 255)'` prints `[0x00 0x0a 0xff] : byte-array/T`.
Each packed element costs one slot in the same budget as an ordinary array element.
A preview reads up to 16 slots in total, visiting children from left to right before advancing to the next sibling.
A growable `std/vector` displays its items in order and reports the logical length even when some items are omitted.
Each item uses one slot before the evaluator visits its contents.
The outermost vector costs no slots.

```console
$ ./dx eval --import std/vector --import std/iter '(vector/of-iter (iter/range 0 3))'
(vector 0 1 2) : (vector/T i32/T)
```

A [sorted array](../standard-library/ordered.md#sorted-array-snapshots) shows one item per slot in snapshot order, including ties.
The evaluator reads only the visible prefix without projecting keys or calling the comparator.

```console
$ ./dx eval --import std/sorted-array '(sorted-array/of-array (array/literal _ 3 1 2) (lambda [x] x))'
(sorted-array 1 2 3) : (sorted-array/T i32/T i32/T)
```

An ordered bag shows one item per occurrence in ascending order.
Each occurrence uses one slot before the evaluator visits its contents.
The preview reports the exact number of omitted occurrences without expanding the whole bag.

```console
$ ./dx eval --import std/bag '(bag/add (bag/add (bag/add ((bag/empty i32/T)) 3) 1) 3)'
(bag 1 3 3) : (bag/T i32/T)
```

Hash maps show `[key value]` entries and hash sets show individual members.
Each key, value or member costs one slot.
When only the key fits, the pair ends in `…` and the omitted count covers subsequent entries.
Order stays consistent while the table remains unchanged.
The preview scans at most 64 buckets, so a sparse table can report omitted entries even with slots left.

```console
$ ./dx eval --import std/map '(let m ((map/create text/T i32/T)) (do (map/put m "answer" 42) m))'
(map ["answer" 42]) : (map/T text/T i32/T)
$ ./dx eval --import std/set '(let s ((set/create text/T)) (do (set/insert s "hello") s))'
(set "hello") : (set/T text/T)
```

An ordered tree shows one `[key value]` per occurrence in ascending key order.
The key and value each cost one slot before the evaluator visits their contents.
When only the key fits, the pair ends in `…` and the omitted count covers subsequent entries.
An empty tree displays as `(rb-tree)`.

```console
$ ./dx eval --import std/rb-tree '(rb-tree/put ((rb-tree/empty i32/T text/T)) 2 "two")'
(rb-tree [2 "two"]) : (rb-tree/T i32/T text/T)
```

Range sets and maps show normalized intervals in ascending order.
Each `(range start end)` includes its start and excludes its end.
A map adds the associated value after the end.
Each endpoint and each value uses one slot, so a partially displayed interval can have multiple `…` placeholders.
The JSON `length` counts intervals.

```console
$ ./dx eval --import std/range-set '(range-set/single 2 5)'
(range-set (range 2 5)) : (range-set/T i32/T)
$ ./dx eval --import std/range-map '(range-map/put ((range-map/empty i32/T text/T)) 1 4 "tag")'
(range-map (range 1 4 "tag")) : (range-map/T i32/T text/T)
```

A standard list shows `(list)` when empty and `(list 3 1 2)` for three items in that order.
Each item uses one slot before the evaluator visits its contents.
A remaining tail appears as `…` without a count.
List replies include `truncated` and omit `length` so displaying a prefix never requires traversing the whole list.

```console
$ ./dx eval --import std/list '(list/of-array (array/literal i32/T 3 1 2))'
(list 3 1 2) : (list/T i32/T)
```

Public records show named fields in declaration order.
Each field costs one slot before its contents are visited.
A single `…` marks any remaining fields when the budget runs out.
Every field must have a displayable type, even if it falls outside the preview.
Opaque representations stay hidden.
Use `--type` to inspect the type of a value without displaying it.

```console
$ ./dx eval --import std/diagnostic '(new diagnostic/Counts 8 2)'
{:processed 8 :failed 2} : diagnostic/Counts
```

Public enums show the active constructor followed by its positional values.
The evaluator checks every constructor’s payload types before execution and reads only the selected values.
The tag costs no slots, so an empty constructor stays visible at the limit.
Recursive records and enums share the same budget, even when a value points back to itself.

```console
$ ./dx eval --import std/diff '(variant (diff/T i32/T text/T) Both 7 "λ")'
(Both 7 "λ") : (diff/T i32/T text/T)
$ ./dx eval --import std/json '(json/read "[1,true,null]")'
(Ok (Array [(Number "1") (Bool true) (Null)])) : (std/result/T json/T i32/T)
```

A standard pair shows `(Pair first second)`.
The evaluator spends one slot per field and finishes the first field before reading the second.
A field that no longer fits appears as `…`, as in `(Pair 42 …)`.
A standard option shows `(Some value)` or `(None)`.
Reading a present payload costs one slot and the constructor remains visible as `(Some …)` when the budget runs out.
An absent option costs no payload slot and still requires a displayable payload type.
A standard result shows `(Ok value)` or `(Err error)`.
Both types must be displayable even when the expression always returns one branch.
Only the selected payload consumes a slot.
At the limit the tag remains visible as `(Ok …)` or `(Err …)`.
An outer record, enum, pair, option or result includes `truncated` in its JSON reply and omits `length`.
An array stored in a slot costs one slot even when empty or absent.
The outermost array costs no slots.
Each unfinished array reports its own omitted count and the next request gets a fresh budget.
Each text element shows up to 128 UTF-16 code units without splitting a surrogate pair.
A clipped string has an ellipsis outside its closing quote.
A Wasm SIMD value inside an array or growable vector costs one slot for the value and one per displayed byte.
An absent outer array has value `null` in display text and omits length and truncation metadata.
Present arrays, vectors, sorted arrays, bags, hash sets, hash maps, ordered trees, range sets and range maps report the outermost `length` and a `truncated` flag for omitted elements or clipped text anywhere in the preview.
For bags and ordered trees, `length` counts occurrences including duplicates.

```sh
printf '%s\n' '(array/literal i32/T)' '(array/repeat 7 18)' '(array/repeat (array/repeat 7 8) 3)' | ./dx eval --stdio
```

```jsonl
{"ok":true,"type":"(array/T i32/T)","length":0,"truncated":false,"value":"[]"}
{"ok":true,"type":"(array/T i32/T)","length":18,"truncated":true,"value":"[7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 … 2 more]"}
{"ok":true,"type":"(array/T (array/T i32/T))","length":3,"truncated":true,"value":"[[7 7 7 7 7 7 7 7] [7 7 7 7 7 7 … 2 more] … 1 more]"}
```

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

```sh
printf '%s\n' '(while true ())' '(+ 40 2)' | ./dx eval --timeout 100 --stdio
```

```jsonl
{"ok":false,"diagnostic":"execution timed out after 100 ms"}
{"ok":true,"type":"i32/T","value":"42"}
```

A timeout ends a single-expression invocation with status 1.
In a session it fails only the current request.

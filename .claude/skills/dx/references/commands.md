# Running and distributing scripts

Use `./dx help` to browse commands and `./dx help run` for command syntax.
List modules with `./dx help std`, browse signatures with `./dx help std/array` and read a declaration with `./dx help std/array/maybe-get`.
Use `./dx help std/argument/parse` to see a declared `:effects []` bound.
Help shows written bounds while `dx effects` follows calls in a checked program.
Module pages show example calls and their types under built-in operations.
Use `./dx help std/i32/less-equal-unsigned` for an unsigned comparison that needs no import.
Use `./dx help std/text/format` for a variadic example and its required import.
Compare `./dx help std/immutable-array/get` with `./dx help std/immutable-array/maybe-get` for trapping and checked lookups.
Quote shell metacharacters when looking up a symbol, as in `./dx help 'std/i64/*'`.
Use `./dx help --search TERM` to search public names and documentation without building the compiler.

Use `./dx help --file FILE [SYMBOL]` to inspect public top-level declarations without checking the source, loading imports or running the module.
Pass `-` for stdin, including unsaved edits.
A module summary shows the first line of each declaration’s documentation.
A symbol lookup shows the full Markdown.
The reader omits function bodies, private declarations and opaque layouts.
Use `./dx check` separately to validate the program.

Add `--sexp` before the library topic or `--search` to get one `(module "std/NAME" ...)` form per matching module.
An optional `(doc "MARKDOWN")` header precedes the members.
Each `(member "std/NAME/SYMBOL" SIGNATURE (doc "MARKDOWN"))` contains a declaration without its body or a `(builtin CALL TYPE)` example.
For `text/format`, the type is the result of the example call because the operation accepts any number of arguments.
Documentation stays inside strings so examples in the prose cannot match a declaration query.
Modules appear in name order and members retain declaration order followed by built-ins.
For `--sexp --file FILE`, the supplied path replaces `std/NAME` in both forms.
Stdin uses `<stdin>` and local files never inherit standard built-ins.

Each local member includes `(location LINE FORM-OFFSET NAME-OFFSET)` between its signature and documentation.
The one-based line and first offset point to the opening parenthesis.
The second offset points to the name token, including inside a generic parameter list.
Both offsets count UTF-16 code units from zero in the original source.
Use the name offset with `dx type --with-definition FILE --offsets N` on the same revision.
A name can appear on a later line than its declaration.

```sh
./dx help --file pkg/catalog.dx catalog
./dx help --sexp --file pkg/catalog.dx catalog | ./dx select --forms '(child (form member) (form location))' -
./dx help --sexp --file - < pkg/catalog.dx | ./dx select --forms '(form fn)' -
./dx help --sexp std/immutable-array
./dx help --sexp --search maybe-get | ./dx select --forms '(form fn maybe-get)' -
./dx help --sexp std | ./dx select --forms '(enclosing (form member) (child (form member) (clause :effects [])))' - |
  ./dx select --forms '(child (form member) (text))' -
```

The final pipeline prints the quoted paths of members whose signatures explicitly declare an empty host bound.
Using `child` excludes nested callbacks that declare their own bounds.

Run `dx upgrade` only through the [managed launcher](../../../../README.md#quick-install).
Use a temporary home and `bash tests/install.sh RELEASE_DIRECTORY` to exercise updates with local archives.
Check the installed command from outside the checkout so a local launcher cannot mask missing files.

To try a [standalone compiler](../../../../README.md#bootstrap-the-standalone-compiler), put `--compiler FILE.wasm` immediately after `fetch`, `deps`, `eval`, `check`, `build`, `run`, `test`, `search`, `select`, `fix`, `locate`, `recover`, `type` or `definition`.
For example, `./dx run --compiler dx.wasm app/hello.dx world` prints `world`.
For a whole shell session, set `export DX_COMPILER="$PWD/dx.wasm"` and run ordinary commands like `./dx check app/hello.dx`.
The path must be absolute and readable.
Pass `--compiler FILE.wasm` to override the setting once or `unset DX_COMPILER` to restore the default.
The [standalone distribution](../../../../README.md#use-dx-outside-the-checkout) defaults to its bundled compiler.
A source checkout builds the current compiler from its own `lib/dx.wasm` when present.
Explicit compiler paths bypass this rebuild.
The launcher checks the seed and imported sources before reusing a cached build.
Restart resident sessions after compiler edits.
If the seed is missing, run `node tools/seed.mjs` in the checkout root.
Use a trusted compiler because it receives the source workspace and the launcher’s standard library directory.
The script itself needs separate grants.
This path supports Wasm, WAT and native builds.
Unmapped builds and runs share Wasm bytes in `_build/dx-standalone-v2/`.
The launcher verifies the compiler, workspace and input contents on each invocation and applies the current runtime grants.
It compiles again if a record is missing, damaged or stale.
For `--format wat`, the launcher runs `wasm-tools print` on the validated Wasm binary.
Use `-o -` for a one-shot command or module build that writes Wasm or WAT to stdout.
Build sessions, source maps, components and native builds require file output.
Use `-o ./-` for a literal file named `-`.

Use `-` as the source for `check`, `type`, `definition`, `references`, `rename`, `effects`, `calls` and `bindings` to inspect generated code.
Diagnostics and local definitions use `<stdin>`.
For multiple positions in one generated program use `dx definition - --offsets N ...` or `dx type - --offsets N ...` to share the compiler startup and check.
Count offsets in UTF-16 code units, including comments and line endings.
Use `--workspace DIR` to grant local imports.
Pipe the preview from `dx rename - LINE COLUMN NAME` into `dx check -` to check an edit without a temporary file.

Use `dx build -` to read a command from stdin or `dx build --module -` to read a module.
Command builds require `main` and omit unreachable helpers and imports.
Wasm and WAT default to stdout.
Use `-o FILE` to save the result or to build a native command.
Standard imports and inline namespaces work directly.
For a loose local import such as `(import helper)`, use `dx build --workspace DIR --module -` with `DIR/helper.dx`.
The virtual entry has no adjacent `dx.lib`.
Use a file entry for manifest dependencies, source maps or a resident `--stdio` session.
An empty stream or invalid UTF-8 fails before any module is written.
The standalone compiler supports `--source-map` for portable builds and script runs.
It maps instructions directly from the binary and requires no WAT assembler for source maps.

For a quick type check, put a single expression such as `(+ 40 2)` after any imports and run `./dx check FILE`.
The expression must produce `i32/T`.
For `./dx run` or ordinary `./dx build`, write a command with an explicit `(fn main [] unit/T ...)`.

Use `./dx build --module FILE.dx` to [call dX from a Wasm host](../../../../README.md#building-a-wasm-module).
Place `--module` after any compiler and workspace selection and before the source path.
Public monomorphic functions become exports alongside any explicit exports.
Add `(module/exports explicit)` to expose only the declared exports.
An entry expression exports a function named `main`.
The compiler adds no `_start` wrapper.
Use `-o OUTPUT` to choose a destination or `--format wat` to inspect the module.
Native builds and source maps require command mode.
The standalone launcher keeps plain modules in `_build/dx-modules-v2/` separately from commands.
For repeated loose-file Wasm builds on Linux, it can verify a module in `_build/dx-module-v1/` or share the command in `_build/dx-run-v1/` with `dx run`.

Ordinary `./dx build` binaries omit the Wasm `name` section.
Use an explicit `(module/name "daily counts")` to retain the module name with either compiler.
The compiler retains function names for `--source-map`.
Standalone traces use local names in the entry file and the defining namespace for imported functions.
For example, `support/capture<i32/T>/lambda@39` identifies a closure in the integer specialization of `support/capture`.
The suffix counts UTF-16 units from the beginning of the defining file to the opening parenthesis of the lambda.
Use the source map for the actual failing line and column.
Generated adapters have names but no source range.
When testing tree shaking, compare ordinary binaries and inspect imports and exports.
Generated WAT identifiers can change when a dead declaration shifts the original indices.
For local or capture pruning, pair a byte comparison with an execution test that leaves a live binding after a removed one.
Include ignored handler payloads and a side effect or trap in an unread binding.

Set `DX_CACHE_DIR` to an absolute private directory to relocate dX command, compiler, module, test and tooling caches.
The launcher and Node workers use the same directory across working directories.
Project dependency snapshots stay in `_build/dx-deps`.
For disposable jobs, keep the cache inside a unique temporary directory and remove it when the last child exits.

```sh
(
  work=$(mktemp -d) || exit 1
  trap 'rm -rf -- "$work"' EXIT
  export DX_CACHE_DIR="$work/cache"
  ./dx test tests/vector.test.dx
)
```

The launcher checks the compiler binary and the contents of the entry and every file import read by the compiler.
[Local library](language.md#local-libraries) manifests are compiler inputs too.
Cached commands, tests and resident checks track creation and deletion of the optional entry manifest as well as edits to existing manifests.
Redirecting a nickname to another library already in the graph counts as an import change even if all source files are unchanged.
Changes to a command’s arguments or its directory grants take effect at launch.
On Linux with `sha256sum` and `wasm-tools`, a previously run loose script can return directly to the dX compiler after an edit.
The launcher validates the newly compiled command before running it.
Scripts with retained function imports outside WASI Preview 1 use the ordinary host selection path.

Directory grants and reachable clock or process imports select a temporary C runner on Linux x86-64.
It links the SDK’s `libwasmtime.so` when present and falls back to `libwasmtime.a`.
It reads the validated module on a separate descriptor, closes it before execution and leaves stdin available to the script.
Each run builds a new host with its own grants.
When the SDK supports caching, the host uses Wasmtime’s default compilation cache for guest code.
The temporary executable takes the linked runtime’s timestamp so separate processes share the same engine cache directory.
Cache configuration errors leave execution available without caching.
Native packages always embed the Wasm and static runtime.
See [launch timings](../../../../bench/README.md#source-scripts-with-host-grants).

## Recovering dX from Wasm

Run `./dx recover module.wasm > module.dx` for a whole module or `./dx recover module.wasm first second` to select exports by name.
Use `./dx recover module.wat first second` for WebAssembly text.
Use `./dx recover -` to read binary stdin or `./dx recover --wat -` to read text stdin.
The `--wat` flag also selects text for a file without the `.wat` extension.
Only WAT input requires `wasm-tools` on the search path.
Assembly drops source comments and reports text errors with the original file name and location.
The command passes successful output through `std/formatter` so nested bindings follow the same two-space indentation as `dx fmt`.
The lower-level `std/wasm` functions return compact source for callers that only need to compile or inspect it.
Use `./dx build --module module.dx -o rebuilt.wasm` to compile the recovered declarations.
A failed selection leaves stdout empty, so check the exit status before using redirected output.
See the [Wasm reader](wasm-reader.md) for supported signatures and instructions.

## Source maps

Use `./dx run --source-map FILE [ARG ...]` to append source locations to a Wasmtime trap.
For example, a division by zero in an imported function can produce these lines after the runtime diagnostic.

```text
dX source locations
  0: math.dx:3:5
  1: main.dx:4:16
```

Frame numbers follow the runtime backtrace.
A frame without source is omitted.
Paths are relative to the working directory with URL escapes.
Lines and UTF-16 columns start at one.
In this example, line 4 reads `  (cli/println (math/divide 0)))`.
Column 16 identifies the call to `math/divide`.

A direct call to a named dX function points to the opening parenthesis of the call, including when the callee has explicit type arguments.
Calls through local closures and typed function references follow the same rule.
In `(+ (f a) (apply f b))`, a trap in the second invocation points to the opening parenthesis of `(apply f b)`.
The location covers the opcode and every byte of its function or type index.

A known closure can compile to a direct call and retain its location.
Inlining removes the call, and a tail call replaces the caller’s frame.
Neither adds a synthetic frame to the backtrace.

For `table/call` and `table/call-values`, an out-of-bounds index, empty slot or signature mismatch points to the dispatch expression.
This also works in tail position because the failure occurs before control transfers.
If the selected function traps, a surviving caller frame points to the dispatch.
The mapping covers both the type and table indexes.

The self-hosted compiler maps bounds failures in ordinary arrays, packed byte arrays and tables to the operation that failed.
This includes reads, writes, fills, copies and loads from passive segments.
In `(array/get xs (byte-array/get indices i))`, an invalid `i` points to `byte-array/get`.
If the byte read succeeds but its value is outside `xs`, the location points to `array/get`.

Linear memory loads, stores, fills, copies and initialization follow the same rule, including atomic and SIMD accesses.
In `(memory/store-i32 dst i (memory/load-i32 src j))`, the location distinguishes an invalid source address from an invalid destination.
The self-hosted compiler also maps `text/code-unit-at` and `ref/cast`.
If a nullable cast succeeds on `null` and the enclosing `ref/require-non-null` traps, the location points to the outer operation.

An `export/values` entry can contain a second compiled copy of a function body.
Both copies refer to the same dX source.
Generated argument adapters carry no source location.

The launcher builds the source index on failure.
Locations follow the runtime’s reported byte offsets.
For example, Wasmtime can report the enclosing `if` when a branch traps immediately.
In that case the trace may show the function body even though the sidecar maps the trap instruction precisely.
It keeps the program’s exit status and leaves no map file.
Put `--source-map` before the source file.
After the file, it is an ordinary script argument.
Leave the flag off for the fastest cached run.

The embedded runner supplies offsets through a private descriptor.
The Wasmtime CLI path forwards stderr through a pipe and recognizes a trap diagnostic for the current module in the last 128 KiB.
A missing, unusually long or unrecognized backtrace can leave a trap without annotations.
Use [manual lookup](#looking-up-a-backtrace) for a separate portable build with a matching sidecar.

Use `./dx build FILE --source-map -o app.wasm` to write a version 3 source map beside the portable binary as `app.wasm.map`.
The build command also accepts `--source-map` before the file, as in `./dx build --source-map FILE`.
The binary embeds the sidecar’s relative URL.
Each emitted named function and source-authored lambda defined in FILE or a user module has a range from its first Wasm instruction through the end of the body.
That range points to the opening token of its dX body in the defining file.
A closure points to its own body, including when it captures a local or is emitted in several specializations of the same generic function.
Embedded library functions, generated helpers and the WASI wrapper remain unmapped.
The map gives individual locations to explicit `(trap)` instructions, integer division and remainder and trapping float-to-integer conversions.
Both integer widths and both signedness choices are covered.
Each opcode points to the opening parenthesis of its expression.
The next instruction resumes the body location unless it has its own mapping.

In `(i32// x (i32// y z))`, a zero `z` traps at the inner division.
If `y` is zero and `z` is one, the inner division succeeds and the outer one traps.
[Runtime tests](../../../../tests/arithmetic-map.mjs) check both offsets against the sidecar and compare ordinary builds with the mapped binary after removing debug metadata.

In `(i32// 42 (i32/truncate-f64 x))`, NaN and out-of-range values point to the conversion.
A value of 0.5 converts to zero, so the division traps and its location is reported.
[Saturating conversions](numerics.md) cannot trap and keep the enclosing body location.

Original columns count UTF-16 code units.
Source paths are relative to the sidecar directory, so keep the source reachable from that location when moving a build.

### Looking up a backtrace

Use `./dx locate OFFSET... < FILE.wasm.map` with absolute Wasm byte offsets in decimal or hexadecimal.
Pass the `0x` prefix for hexadecimal values.
The [locator](../../../../tools/locate.dx) reads one version 3 dX sidecar from stdin and writes one result per offset in argument order.
The following example looks up byte 16 twice, followed by byte 20 where the mapping ends.

```sh
echo '{"version":3,"sources":["math.dx"],"mappings":"gBACA,I"}' | ./dx locate 16 0x10 20
```

```text
math.dx:2:1
math.dx:2:1
unmapped
```

Paths retain the spelling in the sidecar, including URL escapes.
Lines and UTF-16 columns in this command start at one.
The [library API](standard-library.md#wasm-source-map-segments) uses zero-based coordinates.
Use the sidecar from the same build as the backtrace.
The tool does not open the source files or check which binary produced the offsets.

## Evaluating expressions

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

A [sorted array](standard-library.md#sorted-array-snapshots) shows one item per slot in snapshot order, including ties.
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

### Execution deadlines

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

## Formatting and checking

Use `./dx fmt -` to format dX from stdin and print the full result, even when unchanged.
Use `./dx fmt --check -` to check the same input without printing source.
Supply stdin on its own.

Use `./dx fmt FILE...` to format one or more files with two-space indentation.
Pass related files together to share one Wasm instance, for example `./dx fmt std/formatter.dx tests/formatter.test.dx README.md`.
You can mix source files and [Markdown examples](#testing-markdown).
Paths resolve from the caller’s working directory.

`./dx fmt --check FILE...` leaves files unchanged.
It prints each path that needs formatting and any diagnostics to stderr in argument order.
It exits with status 1 if any input needs formatting or fails to load or format.

Write mode reads and formats every input before changing any file.
An input error leaves the entire batch untouched.
A filesystem failure during writing can leave earlier files updated.

In a checkout, formatting uses the cached [dX formatter](standard-library.md#source-formatting) built with `lib/dx.wasm`.
On Linux with `sha256sum`, `./dx fmt -`, checks on stdin or a short list of regular `.dx` files and `./dx fix` previews can reuse one compiled command after verifying its inputs.
The installed command bundles the same dX formatter.
Each file in a short check runs as a separate input stream without a directory grant.
On Linux, `./dx fmt FILE.dx` can also use this formatter for a single regular file.
The launcher compares the source snapshot with the open file and checks the output byte count before updating the same inode.
Longer checks, mixed inputs and multi-file writes share a single reader in the host.
Use `./dx fmt --compiler FILE.wasm --check FILE` to supply another trusted compiler.
Formatting ignores `DX_COMPILER`, so pass `--compiler` when the checkout has no seed.
The formatter can run while the compiler under development fails to build.
An unexpected, mismatched or unclosed delimiter or an unterminated string in dX source prevents all writes.
Both modes return status 1 with a path, one-based line and Unicode scalar column in the original input.
Use `dx check` for full syntax and type checking.

Use `./dx check FILE` to validate a library or script and its imports.
It is silent on success and reports file compilation errors on stderr.
The compiler checks all reachable module declarations, including unused function bodies, and skips function and module WAT rendering.
Checking never invokes the script.

A successful file check can be reused while the compiler, directory grants and all recorded source hashes still match.
Editing an unused import or changing the project manifest or lockfile invalidates the check.
On Linux with `sha256sum`, a previously checked loose file can go straight to the dX compiler after an edit.
The next check verifies the contents that the compiler actually read.
Errors and piped inputs are checked afresh.

When the last two path components name a registered source file such as `std/map.dx`, `check`, `type` and `definition` read that file in its standard library namespace.
You can query the local declaration of `get` and still use `(get table size)` for field access.
Local type names stay unqualified.
An importing file sees them through its import alias.
Checking an edited source does not replace the embedded copy used by other files.

An unbound local can include a spelling suggestion.
For example, `(let count 3 coutn)` reports `unbound name 'coutn'. Did you mean 'count'?` at the misspelled token.
The checker looks for one visible name a single insertion, deletion, substitution or adjacent swap away.
It counts Unicode scalars and skips qualified names, spellings shorter than three scalars and ties.
The nearest binding shadows outer bindings before the checker filters for callables.
Calls with explicit type arguments consider only generic aliases.
[Record field suggestions](types.md#records) use the same one-edit rule after checking visibility and mutability.
For enum cases the checker searches only the resolved enum.

For a qualified name the checker can suggest the local alias of a direct import.
With `(import model/item :as line)`, a call to `item/make` or `model/item/make` can suggest `line/make`.
The member must match exactly, be public and have the required declaration kind.
The checker skips ambiguous matches and leaves an already bound prefix alone.

Run `./dx check --stdio FILE` to keep a checker open for edits to one entry.
Send `check` followed by a newline after saving.
To check an unsaved revision, send `check-source`, a space and a JSON string containing the entire entry.
Escape LF and CR inside JSON strings as `\n` and `\r`.
The `--stdio` protocols for `check`, `build`, `eval` and `select` use LF, CRLF or CR to end a request.
U+2028 and U+2029 inside a string are ordinary data.
Read replies through LF even when a string contains a Unicode line or paragraph separator.
The checker resolves imports from the original entry location and validates the current contents of all dependencies.
Use `check-source` on the named entry when module identity matters.
For example, `try/result` inside `std/result.dx` needs the identity `std/result` even when checking an unsaved replacement.
It never writes the revision to disk.
Append a space and a `type`, `definition`, `references`, `rename`, `effects`, `bindings` or `calls` query to inspect that revision.
Use the same arguments as a saved query, including `--with-definition` and `--select` where supported.
Offsets and spans refer to the decoded source in UTF-16 code units.
Repeat the source string for each request that needs it.
The following session checks an invalid revision, inspects the corrected version and returns to the saved file.

```sh
./dx check --stdio app/hello.dx <<'EOF'
check-source "(fn answer [] i32/T\n  true)"
check-source "(fn answer [] i32/T\n  42)" type --with-definition --select (atom answer)
check-source "(fn answer [] i32/T\n  42)" type --sexp --with-definition --select (atom answer)
check-source "(fn answer [] i32/T\n  42)" definition --offset 4
check
EOF
```

Each request writes one JSON line to stdout, either `{"ok":true}` or `{"ok":false,"diagnostic":"..."}`.
Requests run in order.
A diagnostic leaves the session available for the next edit.
Close stdin to exit.

Use `./dx check --compiler FILE.wasm [--workspace DIR] --stdio FILE` or set `DX_COMPILER` to run the same protocol with the standalone compiler.
Wasmtime keeps the compiler loaded and dX compares the current file bytes before reusing work.
The session keeps the current graph, up to 16 successful replies and one independent snapshot as a baseline for edits.
After an eligible public or private function body edit, checks, position queries and analysis reports can share checked functions from independent namespaces.
Generic functions and functions with explicit host permissions qualify when the header stays unchanged and the result type has no inference holes.
The checker revisits every importer because the new body can require different host permissions even when its type stays the same.
The checker records positions in the current entry even when a query arrives before the first check.
Changing a source, manifest or lockfile invalidates prepared declarations and replies.
The checker can reuse syntax from unchanged files while resolving imports and checking the new graph.
The checker reuses a whole-program diagnostic only after verifying all inputs again.
It retries failed reads on the next request.
Adding or removing a manifest beside the entry reopens the compiler with the appropriate workspace.
Restart the session after replacing the compiler binary.

## Build sessions

Use `./dx build --stdio FILE [-o OUTPUT] [--format wasm|wat]` for repeated edits to a command.
For a library or plugin use `./dx build --module --stdio FILE [-o OUTPUT] [--format wasm|wat]`.
Send `build` followed by a newline and wait for one JSON line before making the next edit.
The default output is the same as a one-shot build.
A reply of `{"ok":true}` means the output has been replaced.
A failure returns `{"ok":false,"diagnostic":"..."}` and leaves the previous output intact.
Close stdin to end the session.
Use ordinary builds for native packaging and source maps.

For Wasm or WAT output use `./dx build --compiler FILE.wasm [--workspace DIR] --stdio FILE [-o OUTPUT] [--format wasm|wat]` or select the compiler with `DX_COMPILER`.
The standalone session keeps Wasmtime running and validates source bytes before each build.
Unchanged files can retain their syntax trees across edits.
While all inputs remain identical, a repeated build can reuse a successful reply for the same output kind.
A source, manifest or lockfile change invalidates saved replies.
The launcher validates the module before publication and rejects symbolic links and outputs that alias the compiler, a source, a manifest or a loaded lockfile.
Restart the session to use a different compiler binary.

The session stages output beside the destination and renames it into place.
Choose a regular file in a writable directory.
Run `tests/commands.sh build-session` to verify dependency edits, compiler and assembler failures, repair and output parity.

## Running commands

With the self-hosted compiler, start an executable script with `#!/usr/bin/env dx` at byte zero.
Use LF, put the launcher on `PATH` and run `chmod +x FILE` once.
Run `./FILE` to pass the remaining arguments to the program or `dx run FILE` to run it without changing permissions.
An extensionless entry requires the shebang.
Imports still resolve to `.dx` files beside the script.
Use `dx run --read-dir DIR FILE` for explicit grants.
The reader skips the interpreter line without renumbering source positions.

Write a command as `(fn main [] unit/T ...)`.
Run it with `./dx run FILE [ARG ...]`.
The compiler exports a zero-argument, zero-result Wasm `_start` that calls main after module initialization.
Use [`(start initialize)`](wasm-interop.md#module-startup) to run a separate initializer once per instance before the host can call `_start`.
If the initializer traps, instantiation fails.
Command programs reserve the Wasm entry point and require a locally defined main.
Commands use [tree shaking](language.md) by default.
A public dX function is available to dX importers.
To call it from the host, declare a Wasm export such as `(export "answer" answer)`.
The standalone builder accepts local functions, functions reached through an import alias and host imports.
Explicitly exporting a private function exposes it to the host while keeping it private to dX imports.
Command export names must be nonempty, unique and distinct from `_start`.
`./dx check FILE` validates a plain module even without a command entry point.
It permits `_start` and empty labels but rejects duplicates across export kinds.
To reuse a public function’s name as an explicit export, add `(module/exports explicit)` to disable implicit function exports.
Use [`export/values`](wasm-interop.md#native-results) for zero or multiple Wasm results with either compiler.
The compiler accepts `import/values` for host functions that return multiple values.
Use `(export "count" (global count))` to expose a local or imported global to the host.
Use `(export "handlers" (table callbacks))` and `(export "problem" (tag problem))` for local tables and exception tags.
The standalone builder accepts qualified names for both.
The compiler accepts host tables and exception tags through `import/table` and `import/tag`.
Re-exporting a host binding preserves its identity.
The default source checker recognizes a local zero-argument `main` returning `unit/T` as a script when checking export labels.

Import `std/cli` for `cli/args` (an array of text excluding the executable name), the four output functions and `cli/exit`.
Use `cli/print` or `cli/println` for stdout and `cli/eprint` or `cli/eprintln` for stderr.
Each accepts any value implementing `text/Display` and formats it once.
The line functions append one LF.
For example, `(cli/println 42)` writes the digits followed by a newline.
A normal return exits successfully.
Output uses synchronous WASI Preview 1 writes and retries short writes.
WASI receives UTF-8 bytes in the library’s exported linear memory.
The runner forwards arguments and the three standard streams, with no directory preopens or inherited environment variables by default.
Command arguments must be valid UTF-8.

Portable commands using one-shot continuations require Wasmtime with `-W stack-switching=y`.
Plain `./dx run` sets it automatically.
Some Wasmtime versions cannot execute continuations that use GC allocation.
If Wasmtime reports this limitation, the standalone compiler can still validate a portable build with `wasm-tools` on the search path.
The embedded runner used by native builds and directory grants has no stack-switching runtime in the pinned SDK.

## Named commands

Declare `(target greet (command "hello.dx"))` inside the library form in `dx.lib`.
Use a unique symbol for the target and a regular sibling file for the entry.
The library's source root applies to imports.
A target cannot select a symlink or a path containing directories.
Targets require a self-hosted compiler with the `target` query.

Run these commands from the directory containing the manifest.

```sh
dx check --target greet
dx build --target greet -o greet.wasm
dx run --target greet "Hello!"
```

Place compiler selection, workspace and host options before `--target`.
Arguments after the name go to the script for `run`.
Build options and default output names follow the resolved file.
Every invocation reads the manifest again.
Use direct file paths for `--stdio` sessions and `--module` builds.
Test named and direct invocations together with `tests/commands.sh --compiler "$(node tools/local-compiler.mjs)" deps`.

## Named components

A [component target](../../../../app/motion/dx.lib) combines a sibling source file with a versioned WIT world.
Run the [motion example](../../../../wit/README.md#motion) with the self-hosted compiler and wasm-tools.
Select the workspace containing the application and its interface.
The WIT path is relative to the manifest and may refer to a sibling directory within that workspace.

```lisp
(library "motion"
  (target motion (component "motion.dx")
    (world "dx:motion/simulation@0.1.0" (path "../../wit/motion/0.1.0"))))
```

Use lowercase identifiers with hyphen-separated words and an exact semantic version.
Each word starts with a letter and may contain digits.
Keep each package in regular `.wit` files in its own directory.
For a world that includes another package, list every additional package directory inside `world` with `(depend (path "..."))`.
Include transitive packages in the same list.
See the [shared world example](../../../../wit/README.md#shared-worlds).
Symlinks, duplicate directories and implicit `deps` directories are rejected.
Commands and components share the same target names within a library.

`dx check --target NAME` validates the component in memory and leaves no output.
`dx build --target NAME` publishes `ENTRY.component.wasm` beside the source or writes to `-o FILE`.
The two commands share the adapted core module while the compiler, workspace and dX inputs match.
Each invocation reads all declared WIT packages, embeds the selected world and validates the result before publication.
A failed build preserves an existing output.
Use a component host to invoke the result.
Component targets support one-shot Wasm output without source maps.
Use `bool/T` directly for WIT `bool` parameters and results.
Use `export/values` for a function with no WIT result.
An ordinary `dx build --module ENTRY.dx` retains dX callback markers that the component target adapts at the boundary.

## Inspecting library dependencies

Run `./dx deps [--json] [DIR]` to inspect the [local libraries](language.md#local-libraries) declared by `DIR/dx.lib`.
The directory defaults to the caller's current directory.
For editable libraries this command reads manifests only.
It also verifies any [pinned snapshots](#fetching-pinned-git-libraries) against the project lockfile.
It includes unused dependencies and does not require an entry program or check that exposed source files exist.
Use `./dx check FILE` to check a program.

With a standalone compiler, `./dx deps --compiler dx.wasm [--workspace DIR] [--json] [DIR]` inspects the dependency graph.
It grants access to `DIR` by default.
If the calculator and its dependencies are siblings under the current directory, use the following command.

```sh
./dx deps --compiler dx.wasm --workspace . --json calculator
```

Choose the smallest shared workspace containing the root library and all of its dependencies.
Paths in the report stay relative to the root library.
The compiler verifies pinned libraries against the root lockfile.

Standalone `check`, `build`, `run`, `type`, `definition` and `test` discover `dx.lib` in the entry file’s directory.
For tests, each source file or Markdown document is its own entry.
Pass `--workspace DIR` immediately after `--compiler FILE.wasm` to include sibling libraries.
The workspace controls compiler access only.
Give the script its own `--read-dir` grant if it needs to open files at runtime.

```sh
./dx check --compiler dx.wasm --workspace . calculator/main.dx
./dx run --compiler dx.wasm --workspace . calculator/main.dx
./dx test --compiler dx.wasm --workspace . calculator
```

For the calculator example, `./dx deps calculator` prints one S-expression.

```lisp
(dependencies "calculator"
  (library "calculator"
    (manifest "dx.lib")
    (source ".")
    (depend "numbers" "numbers"))
  (library "numbers"
    (manifest "../numbers/dx.lib")
    (source "../numbers/src")
    (expose "math")))
```

The first string names the root library.
Each `depend` pair maps a local nickname to a provider's declared name.
A shared provider appears once.
Paths are relative to the requested directory.
Libraries, exposed namespaces, command targets and nicknames are sorted lexically.
With the self-hosted compiler, each library lists its own declared commands as `(target "outline" (command "main.dx"))`.
Component entries include the selected world and WIT path.
Additional WIT paths retain declaration order inside `world` or in the optional `witDependencies` array in JSON.
Entry and WIT paths are relative to the requested directory even when the provider declares a separate source root.
Discovery works before the command file exists.
Use `dx check --target NAME` from the declaring directory to verify the command.
Strings use dX escaping, so the result can be read as data.

`./dx deps --json calculator` produces an object with `root` and a `libraries` array.
Each entry has `name`, `manifest`, `source`, an `expose` array and a `dependencies` object keyed by nickname.
A library declaring targets also has a `targets` array.
Command entries contain `name` and `command`.
Component entries contain `name`, `component`, `world` and `path`.
For example, list every dependency edge with jq.

```sh
./dx deps --json calculator | jq -r '
  .libraries[] | .name as $from | .dependencies | to_entries[]
  | [$from, .key, .value] | @tsv'
```

A missing manifest, a dependency cycle or a name conflict fails with a diagnostic on standard error and no graph on standard output.

## Fetching pinned Git libraries

Use `./dx fetch [--locked] [DIR]` to install the graph of exact commits declared by the root `dx.lib` and its Git dependencies.
The directory defaults to the current directory.
Git is required for this command.
Use `./dx fetch --compiler dx.wasm [--workspace DIR] [--locked] [DIR]` to fetch.
The compiler reads the manifests and validates the proposed lockfile.
The Node.js host retrieves Git objects and installs snapshots.
If the project also includes editable siblings, pass their shared parent as the compiler workspace.
For the [calculator example](language.md#local-libraries), commit the provider's `dx.lib` and `src/math.dx` in the numbers repository.
Replace the path dependency in the calculator manifest with a Git dependency, substituting the output of `git -C numbers rev-parse HEAD` for the example commit.

```lisp
(library "calculator"
  (depend numbers
    (git "../numbers" "0123456789abcdef0123456789abcdef01234567")))
```

```sh
./dx fetch calculator
./dx deps calculator
./dx test calculator/math.test.dx
```

A repository can be a relative path from the manifest directory or a public HTTPS URL.
Use a full lowercase commit ID.
Branches and tags are unsupported.
Local working tree changes have no effect.
Fetch reads Git objects in a temporary bare repository without checking out a worktree or running dependency scripts.
Each provider must have a root `dx.lib`.
The snapshot includes that manifest and all committed `.dx` files, which must be regular UTF-8 files.
Other files are ignored.

A pinned library may request other exact Git commits.
A relative repository path starts at the declaring repository directory.
For example, if `../repos/factory` and `../repos/query` both refer to `../common`, add this field to the root library.

```lisp
(allow-git "../repos/common")
```

The root permits its direct Git repositories and each additional repository listed by `allow-git`.
This is an exact location after lexical normalization.
A relative reference from an HTTPS repository stays on the same host.
Pinned libraries may neither grant additional locations nor import editable path libraries.
Review the root manifest before fetching.

Providers sharing a commit and repository use one snapshot and one nominal type identity even when their local dependency names differ.
Conflicting revisions of one repository and different repositories declaring the same library name fail resolution.

Commit `dx.lib` and `dx.lock` together.
Ignore `_build/`.
The version 2 JSON lock maps direct nicknames to declared library names in `roots`.
Each entry in `libraries` records its repository, commit, dependency nickname map, sorted source inventory and SHA-256 digest.
The digest covers the UTF-8 sequence of lowercase file hashes, two spaces, relative file names and one LF per entry.
Review changes to both manifest and lockfile.
The lockfile is the trusted record for offline checks.

- On a new checkout run `dx fetch --locked` to populate `_build/dx-deps/`.
  This requires the entire graph to match and leaves the lock unchanged.
  For a project with a version 1 lock, review the manifest pins, move the old lock aside and run `dx fetch` to generate version 2.
  A failed fetch leaves the previous lockfile intact.
- To update a provider, change the commit in `dx.lib` and fetch again.
  Remove `dx.lock` if the last Git dependency is removed.
- Ordinary commands never fetch dX dependencies.
  They check the snapshot contents, including unimported files, and refuse missing, changed or unlisted source inputs.
  To repair a damaged snapshot move its digest directory aside and fetch again.
- `dx deps` includes a `git` form with repository, commit and digest.
  JSON output includes those fields in a `git` object on the provider.

## Restricted Wasm commands

On Linux x86-64, `dx inspect` and `dx run` on a built `.wasm` command use the same restricted linker.
Install a C compiler and use the Wasmtime v48.0.11 C SDK with `lib/libwasmtime.so` at `$WASMTIME_C_API` or `${XDG_DATA_HOME:-$HOME/.local/share}/dx/wasmtime-v48.0.11`.
The launcher compiles the small host into a temporary directory per invocation.
A pure module with a `() -> ()` export named `_start` needs no grants.

```sh
./dx build app/capability.dx -o demo.wasm
./dx inspect demo.wasm  # reports both denials and exits 1
./dx inspect --allow-wasi wasi:random/random@0.2.0 --allow-ffi sqlite3:sqlite3_libversion_number demo.wasm
./dx run --allow-wasi wasi:random/random@0.2.0 --allow-ffi sqlite3:sqlite3_libversion_number demo.wasm
```

The [example](../../../../app/capability.dx) requests a random value and checks that the installed SQLite version is at least 3.0.0.
Success is silent.
The registry also supports the monotonic clock.

| Grant | Core Wasm import | Result |
|---|---|---|
| `--allow-wasi wasi:random/random@0.2.0` | `wasi:random/random@0.2.0` / `get-random-u64` | Zero arguments, `i64` bits from Linux `getrandom` |
| `--allow-wasi wasi:clocks/monotonic-clock@0.2.0` | `wasi:clocks/monotonic-clock@0.2.0` / `now` | Zero arguments, `i64` nanoseconds from Linux `CLOCK_MONOTONIC` |
| `--allow-ffi sqlite3:sqlite3_libversion_number` | `ffi:sqlite3` / `sqlite3_libversion_number` | Zero arguments, `i32` SQLite version number |

The first adapter implements one scalar operation from the [WASI random interface](https://github.com/WebAssembly/wasi-random/blob/v0.2.0/wit/random.wit) for core WasmGC.
It does not implement component loading.
The [SQLite function](https://www.sqlite.org/c3ref/libversion.html) uses the system `libsqlite3.so.0` in `/usr/lib` or `/usr/lib/x86_64-linux-gnu`.
Prefer an exact symbol.
`--allow-ffi sqlite3` grants every registered SQLite binding, including future additions.
No guest-selected paths or symbols are accepted.

Place repeatable flags before the file.
Both spaces and `=` work.
`--deny-wasi` and `--deny-ffi` override allows in their own namespace in either order.
Unknown selectors, wildcards and extra arguments are errors.
There is no policy file yet.
Inspection prints each import decision.
A grant still requires successful signature validation.
Check the exit status.
Inspection neither loads SQLite nor runs guest initialization.
Execution validates the whole module and its import types before loading SQLite, instantiating the guest or calling `_start`.

**Use native bindings only with trusted code.**
Libraries run with host privileges.
The restricted linker supplies no Preview 1 imports, filesystem, sockets, process access, arguments, environment or standard streams.
It sets no execution budget.
Source scripts run via `dx run FILE.dx` and packaged native commands still use the existing Preview 1 command host and its separate resource flags.

## Monotonic clock

For source commands, pass `--allow-clock` before the entry file.
Native builds record this permission at packaging time.
Both use the Linux x86-64 embedded host with the Wasmtime C SDK and cannot combine this adapter with stack switching.
A reachable read without the grant fails before execution.
Unused clock functions and [pure durations](standard-library.md#durations-and-monotonic-time) need no grant.

```sh
./dx run --allow-clock --allow-run /bin/echo app/time.dx /bin/echo hello
./dx build --allow-clock --allow-run /bin/echo app/time.dx --format native -o timed
./timed --max 250ms /bin/echo hello
```

The [example](../../../../app/time.dx) forwards the child's output and reports the exact elapsed duration on stderr.
The process grant is independent of the clock grant.
The optional `--max` or `-m` checks elapsed time after the child finishes.
It never interrupts the child.
A successful run that exceeds the limit exits 1.
Child failures keep their exit status.
Negative or malformed limits exit 2 before launching the child.

Portable builds carry the import without permissions.
The [restricted runner](#restricted-wasm-commands) accepts the scalar `now` operation from the [WASI monotonic clock interface](https://github.com/WebAssembly/wasi-clocks/blob/v0.2.0/wit/monotonic-clock.wit).
For a clock-only command use `./dx run --allow-wasi wasi:clocks/monotonic-clock@0.2.0 clock.wasm`.
This runner does not supply the streams or process imports used by the timing example.
The source and native flags control this specific adapter.
Their existing Preview 1 host remains available.

## Querying host access

Run `./dx effects FILE NAME` with the self-hosted compiler to trace what a function can reach before tree shaking.
Use a local name or a qualified name visible from the entry file.
The compiler checks the program first, including any explicit bounds.
It neither emits Wasm nor runs the program.

```sh
./dx effects app/serve.dx respond
./dx effects app/hello.dx main
./dx effects app/hello.dx cli/println
```

The request handler returns `(effects)`, meaning the checker found no host dependency.
This still allows local mutation, traps and nontermination.
The greeting command reaches several imports, including this row.

```sexp
(import/fn "wasi_snapshot_preview1" "proc_exit" (path "main" "cli/println" "cli/exit"))
```

Pass several names to check the program once and compare entry points.
The result contains one `(report "name" (effects ...))` per request inside a single `(reports ...)` tree.
Repeated names stay in request order.
An unknown or inaccessible name fails the entire request without writing a partial report.

```sh
./dx effects std/iter.dx next fold
./dx effects app/serve.dx main respond | ./dx select --forms '(enclosing (form report) (form import/fn))' -
```

The second command selects the report for `main` because only that entry point reaches host functions.

Use `--select QUERY` to inspect functions without listing their names.
The compiler matches written top-level `fn`, `fn/private`, `import/fn` and `import/values` declarations in the entry file.
It skips nested forms, including functions inside inline namespaces.
A selector for atoms or a matching top-level declaration of another kind produces a diagnostic.

```sh
./dx effects std/iter.dx --select '(form fn)'
./dx effects std/iter.dx --select '(any (form fn fold) (form fn next))'
./dx effects app/serve.dx --select '(any (form fn) (form fn/private))'
```

Selector results always use the `(reports ...)` tree.
Each selected declaration appears once in source order, including generic functions.
An empty selection returns `(reports)` after checking the program.

Parse the full report with `sexp/try-read`.
The children of `effects` are sorted by their printed form.

- Each `import/fn`, `import/values`, `import/global`, `import/memory`, `import/table` or `import/tag` row gives the module, field and one shortest call path for that combination.
- A `callback` row names an invoked parameter of the queried function, including a callback unpacked from an option.
  A parameter declared with `:effects []` inside its arrow contributes no row because callers must prove host independence.
  The report uses the parameter name even when a pattern gives the payload a different name.
  A callback from a standard result parameter carries `(case "Ok")` or `(case "Err")` before its path.
  Each case retains its own shortest path even when both callbacks bind the same effect row.
  For example, `(callback "task" (case "Err") (path "run" "recover"))` means `run` passes its error callback to `recover`, which invokes it.
  A fixed bound contributes its permitted imports when invoked and a pure fallback adds no host calls.
  For a callback reached through immutable record fields, each field name follows the parameter in selection order.
  A result field appends its case after the last field name, as in `(callback "request" "task" "action" (case "Err") (path "run"))`.
  Known closures and native callbacks keep their targets through `ref/nullable`, `ref/require-non-null` and `non-null` patterns.
  A null reference adds no callback target.
  If one branch supplies an unknown callback, the report retains the unresolved call alongside any known targets.
  Without a declared bound, a mutable or hidden field leaves the indirect call unresolved.
  For example, `(callback "box" "inner" "run" (path "invoke"))` means `invoke` calls `(get (get box inner) run)`.
  For example, `./dx effects std/iter.dx fold` reports `(callback "items" "pull" (path "fold" "next"))` and `(callback "step" (path "fold"))`.
  A query from outside `std/iter` cannot see the opaque iterator’s fields and reports the indirect call through `next` as unresolved.
  Query a caller to follow a concrete argument.
- An `unresolved` row gives the reason and path where analysis stopped.
  Querying `cli/println` directly leaves the generic `display` method unresolved, while `main` supplies a concrete type.

A report can contain all three kinds of findings.
Only an empty report establishes host independence under the checker’s rules.
Use `dx inspect FILE.wasm` for runtime requirements after compilation.

Send `effects NAME [NAME ...]` or `effects --select QUERY` to `./dx check --stdio FILE` for repeated queries.
The reply carries the report as a string, for example `{"ok":true,"effects":"(effects)"}`.
An unknown name or invalid program produces a diagnostic and leaves the session open.

## Querying types

Use `./dx type FILE LINE COLUMN` to print a type.
Lines and columns start at one.
Columns count Unicode scalars.
Place the cursor inside an identifier.

For semantic queries on the current file, prefer `./dx type FILE --select QUERY` or `./dx definition FILE --select QUERY`.
The self-hosted compiler matches atoms and checks their meanings against the same snapshot.
Use an atom query such as `(atom files)` or constrain it with `(inside (form fn/private run) (atom files))`.
Form and enclosing queries return groups and are rejected even when they would match nothing.
The JSON array contains `start`, `end` and either `type` or `definition` for each match in source order.
Each range is half-open and counts UTF-16 code units from zero.
No matches produce `[]` while a matched atom without a semantic answer keeps its span and a `null` field.

Use `./dx references FILE LINE COLUMN`, `--offset N` or `--select QUERY` to inspect one binding with the self-hosted compiler.
The position must fall on a resolved symbol and a selector must match exactly one atom.
The result lists `start`, `end` and `definition` for each same-spelling symbol in the entry file that resolves to the same declaration.
It includes the declaration when written there and excludes shadowed bindings.
It does not follow alternate spellings or search other files.

To preview a local rename, use `./dx rename FILE LINE COLUMN NAME`, `./dx rename FILE --offset N NAME` or `./dx rename FILE --select QUERY NAME`.
Use a required parameter or an explicit local binding and supply one unqualified symbol as the new name.
For example, `./dx rename tools/find-files.dx --select '(inside (form iter/filter) (atom files))' paths` preserves the unrelated parameter named `files`.
In `(let keep (lambda [x] x) (let alias keep (alias 42)))`, renaming `keep` changes the declaration and the initializer of `alias`.
Renaming `alias` changes its binding and call while leaving `keep` intact.
The command writes the entire revised source to stdout and preserves line endings and trailing whitespace.
It never writes the file.
A failure produces a diagnostic on stderr and no source.
The compiler checks the revised program and compares local bindings for both names to catch capture even when the types agree.
Expand record shorthand first and handle optional parameters, defaulted parameters and top-level names separately.

In a resident `dx check --stdio FILE` session, omit the file argument and send `rename LINE COLUMN NAME`, `rename --offset N NAME` or `rename --select QUERY NAME`.
Write the selector directly without shell quotes.
For a structural edit, send `patch` followed by one or more `(replace QUERY FORM)` or `(remove QUERY)` clauses on the same line.
Every clause matches the original entry and the compiler checks the combined result under that entry’s path.
Use `:expect N` inside a clause to [require a match count](#applying-a-patch).
An overlap, a count mismatch, zero matches across all clauses or a failed check returns a diagnostic without source.
Use `rename` when the edit needs to preserve local bindings.

The first request changes the parameter and its use to `amount`.
The second updates two expressions in the same unsaved buffer independently of the first preview.

```sh
./dx check --stdio app/hello.dx <<'EOF'
check-source "(fn add [(x i32/T)] i32/T (+ x 1))" rename --select (inside (form +) (atom x)) amount
check-source "(fn add [(x i32/T)] i32/T (+ x 1))" patch (replace (atom +) -) (replace (atom 1) 2)
EOF
```

The `source` field contains the complete revised entry on success.
No request writes a file or installs its preview as the next revision.
To inspect the result, send it back as the source string of a new request.

With the self-hosted compiler, use `./dx type FILE --offset N` or `./dx definition FILE --offset N` to inspect a selector hit directly.
Take the zero-based UTF-16 `start` of an atom from `dx select --json` against the same file revision.
An enclosing form starts at a delimiter, so select its name when you need a symbol.
CRLF counts as two units and supplementary characters count as two units.
Splitting a surrogate pair or exceeding the source length is an error.
The end of the source is a valid cursor with no answer.

For multiple hits, use `./dx type FILE --offsets N ...` or `./dx definition FILE --offsets N ...` to check the graph once.
Pass at least one offset.
The output is a JSON array in the original order, including repeated positions and `null` for misses.
An invalid offset fails the whole request without partial output.

Use `dx type --with-definition FILE --offsets N ...` for a JSON array of paired answers from one checked snapshot.
Use `dx type --with-definition FILE --select QUERY` for the same answers with original atom spans.
Both forms accept `-` for stdin.

Use `dx type --sexp FILE --select QUERY` to produce one form per atom in source order.
For example, the following pipeline selects functions whose outer result is `bool/T`.

```sh
./dx type --sexp std/text.dx --select '(name (form fn))' |
  ./dx select --forms '(child (clause :result bool/T) (text))' -
```

A row such as `(type "value" (span 4 9) :type (-> i32/T) :result i32/T)` keeps the original spelling quoted and the inferred type queryable.
The half-open span counts UTF-16 units from zero in the original source.
Only arrow types include `:result`, which excludes trailing effect bounds.
An absent type prints as `:type ()` and no matches produce empty output.
Add `--with-definition` to include `:definition "PATH:LINE:COLUMN"` or `:definition ()`.
Pass `-` to read unsaved source from stdin.

In a resident checker, send `type --sexp --select QUERY` or `type --sexp --with-definition --select QUERY`.
The JSON reply contains the S-expression rows in a single `forms` string separated by newlines, with no trailing newline.
No matches returns an empty string.
For a `check-source` request the spans refer to the unsaved text and definitions retain the entry's file path.

Read `type` and `definition` independently because an inferred type can have no declaration.
For example, selecting `array/get` in `(|> flags (array/get 0))` with `flags` of type `(array/T bool/T)` gives `(-> (array/T bool/T) i32/T bool/T)` and a null definition.
The same rule applies to ordinary calls, packed array reads and writes, text indexing and scalar arithmetic.
Wide integer operations show a pair result with the low word first.
Memory operations show the runtime arguments and result, excluding memory names, offsets, alignment and literal lane indices.
Use `dx type FILE --select '(atom |>)'` to inspect the result of each written pipeline.
An unconditional early exit leaves the pipeline without a result type.
A function in a local namespace still points to its own declaration.

With a trusted standalone compiler, try `./dx type --compiler dx.wasm app/hello.dx 5 5` and `./dx definition --compiler dx.wasm app/hello.dx 6 6`.
This path supports function signatures, ordinary local bindings, record fields and enum constructors in checked functions.
It also follows named type annotations and reports absolute paths for definitions in local files and the standard library.
On a method call, the standalone compiler follows the requested trait separately from the method’s declaring trait.
On a method declaration, `type` shows the signature with `Self`.
On its implementation, it substitutes the receiver and associated types while preserving the method’s generic parameters.
For example, try the two commands below with a current standalone build.

```sh
./dx type --compiler dx.wasm std/fold.dx 12 5
# (-> Self Acc (-> Acc (type/of Foldable Item Self) Acc) Acc)
./dx type --compiler dx.wasm std/fold.dx 14 51
# (-> (array/T E) Acc (-> Acc E Acc) Acc)
```

For a native tag, table, global or linear memory, place the cursor on its declared name, a use or its target inside an export.
The self-hosted compiler shows the signature without the name, initializer or host import strings.
Imported types use the names visible in the current namespace.
Use `dx definition` at the same position to follow the declaration.

| Declaration | Result of `dx type` |
|---|---|
| `(tag stop [])` | `(tag [])` |
| `(tag ask [i32/T] i64/T)` | `(tag [i32/T] i64/T)` |
| `(tag ask [i32/T] [i32/T i64/T])` | `(tag [i32/T] [i32/T i64/T])` |
| `(table entries funcref 1 4)` | `(table funcref 1 4)` |
| `(global (mut count) i32/T 0)` | `(global (mut i32/T))` |
| `(import/global limit "env" "limit" i32/T)` | `(global i32/T)` |
| `(memory heap 1)` | `(memory i32/T 1)` |
| `(memory heap i64/T 2 8 :shared :page-size 1)` | `(memory i64/T 2 8 :page-size 1 :shared)` |

A [memory signature](wasm-interop.md#memory-and-data-segments) shows the address width even when the declaration uses the default.
It preserves an explicit page size and prints limits above 2⁵³−1 as exact `i64/literal` bit patterns.
In `(memory/init heap seed 0 0 1)`, query `heap` for the memory signature or follow `seed` to the data segment.
The same memory signature is available on the target of an active `data` segment.

Place the cursor on a written `_` in a private result, local binding, lambda annotation or array constructor to inspect the inferred type.
For example, the `_` in `(fn zeros [] (array/T i64/T) (array/new-default _ 2))` reports `i64/T`.

For example, try these positions in [the file finder](../../../../tools/find-files.dx).

| Line | Column | Identifier | Output |
|---|---|---|---|
| 9 | 14 | `show` | `(-> (result/T directory/Visit directory/WalkError) unit/T)` |
| 11 | 7 | `Err` | `(-> directory/WalkError (result/T directory/Visit directory/WalkError))` |
| 11 | 13 | `problem` | `directory/WalkError` |
| 13 | 39 | `path` | `text/T` |
| 36 | 6 | `main` | `(-> unit/T)` |

Local bindings include parameters, captures, destructuring and match variables.
A local callback shadows a named function.
Query a named function at its declaration, direct call or use as a value.
This includes private functions and host imports.
Generic declarations retain their symbolic parameters.
A call shows the inferred signature in declaration order, including parameters with defaults.
A target inside `ref/func` reports its native `FnRef` type.
Imported nominal types use the caller's qualifier.

Query a field at its declaration, named constructor label, record pattern, `get`, `set` or `with`.
A label reports the stored field type.
A constructor shorthand such as `:item` refers to the supplied local.
For an optional field, the local can be `bool/T` while the field stores `(option/T bool/T)`.

Use `dx type` on the type name in `new`, `variant` or `variant/fn` to see the constructed type with inferred arguments.
For example, when `(variant o/T None)` supplies an optional integer, `o/T` reports `(o/T i32/T)` and `None` reports `(-> (o/T i32/T))`.
Use `dx definition` on a written alias to follow its own declaration.

Query an enum case at its declaration, in a `variant` or `variant/fn` expression, or inside a match pattern.
The signature lists payload types in order followed by the enum result.
A case with no payload has a zero-argument signature such as `(-> (o/T i32/T))`.
Declarations show symbolic parameters.
In a field or parameter default such as `(variant _ Quick)`, query `_` for the declared enum type and `Quick` for its zero-argument constructor signature.
Nested patterns and each `:or` alternative show the type at that position.

Query a trait method at its declaration, the method label in an `impl`, or a call.
The declaration keeps `Self` and the trait's associated types symbolic.
The implementation substitutes its receiver and item definitions.
A call also includes the inferred method arguments.
For example, in [std/fold.dx](../../../../std/fold.dx) the two `fold` labels give these signatures.

| Command | Output |
|---|---|
| `./dx type std/fold.dx 12 5` | `(-> Self Acc (-> Acc (type/of Foldable Item Self) Acc) Acc)` |
| `./dx type std/fold.dx 14 51` | `(-> (array/T E) Acc (-> Acc E Acc) Acc)` |

Query the associated type name in `(type Item)` or `(type Item E)` to inspect the projection or its definition.
When a method parameter and receiver parameter share a name, the displayed method parameter gains an apostrophe, such as `A'`.
If the method already declares `A'`, the colliding `A` appears as `A''`.
These names affect only the displayed signature.
Static signatures list only value arguments and the result.

Query the `_` in `(array/literal _)` to inspect the inferred element type.
For a partial element annotation such as `(array/literal (pair/T _ _) ...)`, each underscore reports its own component.
See [compound argument inference](types.md#partial-local-annotations) for an example where a surrounding call determines the element type.

The whole module must check successfully.
A source error or a position with no type exits with status 1.
Invalid arguments exit with status 2.
Literals and arbitrary expressions are outside this query.

Use `dx type`, `dx definition` or `dx references` on the function name in `start`, `export` or `export/values`.
For example, in `(export "identity" m/identity)`, select `m/identity`.
The quoted host label has no dX binding.
For `export/values`, the type query shows the dX function signature before host adaptation.

Use `./dx definition FILE LINE COLUMN` on a local variable, function reference, record field, enum case, named type, trait or trait member.
It prints the absolute path, line and column of the declared name as `PATH:LINE:COLUMN`.
For example, `./dx definition tools/find-files.dx 19 20` follows `repository/files` to `tools/repository.dx:20:5`.
The same one-based coordinates apply to both commands.
Imported aliases, generic functions, inline namespaces and source-backed standard library functions work.
A primitive instruction or a position without a target exits with status 1.

Local references lead to the parameter, `let`, `let/*` or pattern that binds the name.
A binding initializer sees the preceding scope.
A closure keeps the bindings visible where it was defined.
A call through an alias points to that alias, even when the compiler inlines the call.
An explicit `ref/func` or `ref/values` names the top-level declaration even when a local has the same spelling.
Try `./dx definition tools/find-files.dx 10 10` for the parameter `step` and `./dx definition tools/find-files.dx 12 69` for the pattern variable `problem`.

Field labels in `get`, `set`, named `new`, `with` and record patterns lead to the field on the checked record type.
In `{value value}` the first name leads to the field and the second to the local.
[Shorthand](types.md#field-shorthand) such as `:value` leads to the field.
When a pattern binds `:value`, a later use of the local leads back to the colon in that pattern.

Enum case names in `variant`, `variant/fn`, defaults and match arms lead to their original declaration.
Try these positions with `./dx definition tools/find-files.dx LINE COLUMN`.

| Line | Column | Reference | Declaration |
|---|---|---|---|
| 11 | 8 | `Err` | [Result case](../../../../std/result.dx#L8) |
| 12 | 78 | `path` on `problem` | [WalkError field](../../../../std/directory.dx#L99) |
| 13 | 39 | `path` on `item` | [Visit field](../../../../std/directory.dx#L95) |

Use `dx definition` on the label in `(leave :done value)` to find the nearest enclosing `block` named `:done`.
A loop with the same label does not hide the block.
Use `dx type` at either label to inspect the block result.

Type annotations lead to the written struct, enum, type alias or generic parameter.
Each name in a nested type has its own target.
A type parameter shadows a same-named declaration.
Built-in types such as `i32/T` have no dX declaration and return a miss.

Follow an alias one step at a time.
In the file finder, `./dx definition tools/find-files.dx 9 28` leads to the [Step alias](../../../../std/directory.dx#L103).
Query its right-hand side with `./dx definition std/directory.dx 103 19` for the [result enum](../../../../std/result.dx#L8), `103 28` for `Visit` or `103 36` for `WalkError`.

Trait names in bounds, `:extends`, `:derive`, `impl`, method calls and `type/of` lead to the named trait.
Inside a trait, `Self` leads to that trait.
Method and associated type names lead to the contract that declares them, including inherited members.
A function named in an `impl` or after `:default` leads to the function itself.

Try `./dx definition std/fold.dx 14 COLUMN` on the [array implementation](../../../../std/fold.dx#L14).

| Column | Reference | Declaration |
|---|---|---|
| 7 | `Foldable` | [Trait](../../../../std/fold.dx#L10) |
| 43 | `Item` | [Associated type](../../../../std/fold.dx#L11) |
| 51 | `fold` | [Method contract](../../../../std/fold.dx#L12) |
| 57 | `array/fold` | [Implementation function](../../../../std/array.dx#L88) |

For repeated queries, send `type LINE COLUMN` or `definition LINE COLUMN` lines to `./dx check --stdio FILE`.
The self-hosted checker also accepts `type --offset N` and `definition --offset N`.
Use `type --offsets N ...` or `definition --offsets N ...` to receive a `types` or `definitions` array in one reply.
Use `type --with-definition --offsets N ...` or `type --with-definition --select QUERY` for paired answers in `matches`.
Send `type --select (atom files)` or `definition --select (atom files)` without shell quotes to receive a `matches` array.
Send `references --select (inside (form iter/filter) (atom files))` to restrict the matches to one binding.
A definition reply contains `{"ok":true,"definition":"/path/to/file.dx:17:5"}` or a null definition for a miss.
Type replies have the form `{"ok":true,"type":"i32/T"}` or `{"ok":true,"type":null}` for a miss.
Invalid requests and compiler errors return `{"ok":false,"diagnostic":"..."}`.
The self-hosted session retains checked bodies and source reports across checks and position requests until the entry or a dependency changes.
A failed pass leaves no partial answers for later queries.
A subsequent edit can recover in the same process.
Test with `tests/commands.sh type-query check-edits project-edits`.

### Resident analysis

Send `bindings`, `calls` or `calls --bindings` to the self-hosted `./dx check --stdio FILE` session.
Read one JSON reply per line and check `ok` before parsing the S-expression string in `bindings` or `calls`.
Both call requests use the `calls` field.
For example, send `calls --bindings` when a rule needs both reports from the same revision.
Separate requests can observe different edits.
Successful replies share the session cache with cursor queries.
Every request validates inputs including imported comments.
On failure the reply contains only `ok` and `diagnostic`.
Correct the input and retry in the same session.

### Call snapshots

Run `./dx calls FILE` with the self-hosted compiler to inspect checked calls in entry functions and tests.
The command checks the entire graph without running the program.
It produces one `(calls 1 ROW ...)` expression on success and no partial snapshot on error.
Use `./dx calls --bindings FILE` to append a [binding snapshot](#binding-snapshots) as the final row in the same expression.
Both reports share a checked graph and an entry revision.
Prefer this single check when tracing a result through immutable locals.
Build `(call/index facts)` once and pass it to `call/origins` to group producers by receiving argument.
Check `unknown` and `exhausted` even when the group contains a known producer.
One branch can yield a complete explanation while another remains unresolved.
Test the exact visit limit and one visit below it when changing traversal order.
For a rule that follows identity helpers, use `call/returned-slots` with the rule’s own inclusion predicate and pass the map to `call/origins` through `:returns`.
Test that a result annotation in an inner helper stops only the rule it describes.
For inline lambdas and local callbacks, include `dx calls --bindings` so each return path can be checked against the parameter token.
The flow checker’s `--explain` output points to the written lambda and gives the invocation range for a local callback.
When testing shadowing, include calls before, inside and after the nested scope.
For `match`, use the `Arm` span to display the selected path and trace only the body.
Use a fixture with distinct calls in the scrutinee, guard and result to catch accidental edges.

- `(file ID PATH REVISION)` identifies the entry as file zero and lists each additional file that defines a direct target.
  Paths are relative to the compiler input roots and revisions are `sha256:` followed by the digest of the UTF-8 source text.
- `(decl ID FILE START END NAME-START NAME-END)` points to the defining form and the name within it.
  Use the form range to associate leading documentation with a declaration and the name range for navigation.
- `(call ID START END TARGET INPUT ...)` gives each result its own identity and records the range of the invocation.
  A `(direct DECL)` target refers to a resolved declaration, including a chain of immutable aliases for one function or native reference.
  An `(indirect START END)` target locates a callee expression whose declaration is unknown to this query.
- `(arg SLOT START END)` records a supplied value in written order and identifies its zero-based parameter slot.
  `(omitted SLOT)` follows the supplied arguments for each defaulted or absent parameter.

For example, if `wait` takes `id`, `delay` and an optional `limit`, the inputs for `(wait :delay (clock) :id 3)` have slots 1, 0 and 2 in that order.
The first range covers `(clock)`, the second covers `3` and the last input is `(omitted 2)`.
A second call to `wait` shares the declaration ID and gets its own result ID.

All spans are half-open UTF-16 offsets starting at zero.
File, declaration and call IDs occupy independent spaces within one snapshot.
Call row order does not indicate execution order.
Intermediate pipeline calls span the original input through the end of the corresponding stage.
The last stage spans the whole pipeline.
For `(|> value make (apply arg))`, the indirect callee spans `value make` and the first argument spans `arg`.
A bare `apply` stage has no supplied arguments.
Use the complete range or call ID to distinguish results sharing a start offset.
An inline lambda stage reports the entire lambda as an indirect callee and the preceding result as its sole argument.
Query the `lambda` keyword with `dx type` for the checked function signature and the `|>` operator for the pipeline result.
The query covers checked function invocations before optimization, including nested closures.
Primitive operations, trait dispatch and expressions interrupted before invocation are outside this report.
Recheck after edits and verify every referenced revision before joining results to other data.
When the report names files relative to different roots, pass explicit `NAME=PATH` arguments to `pkg/check-flow.dx` under one directory grant.
For example, `check-flow.dx=pkg/check-flow.dx` maps the entry while `std/text.dx` needs no mapping.
Use [`call/try-parse`](../../../../pkg/analysis#linking-nested-results-to-parameters) for these checks and [`pkg/check-flow.dx`](../../../../pkg/README.md#running-the-flow-rules) to check unit labels and repeated encoding on one snapshot.
Pass `--sexp` to the checker and pipe its output to `./dx select --forms '(form warning unit-mismatch)' -` to extract warnings or use [the typed reader](../../../../pkg/analysis/README.md#reading-flow-diagnostics) to verify revisions before displaying paths.

### Binding snapshots

Run `./dx bindings FILE` to check the graph and inspect explicit local names in the entry file without executing it.
The self-hosted compiler returns one S-expression and writes no snapshot if checking fails.
For example, the expression `(fn f [(x i32/T)] i32/T x)` produces a declaration row `(bind 0 "x" 8 9)` and a use row `(read 0 24 25)`.

The envelope is `(bindings 1 (file PATH "sha256:HEX") ROW ...)`.
The path is relative to the compiler input root and the digest covers the UTF-8 entry text, including line endings.
Recheck when dependencies change even if the entry digest stays the same.
Join rows by snapshot-local integer ID and use zero-based half-open UTF-16 spans for display.
Traversal order carries no execution or source ordering guarantee.

The report covers explicit function and lambda parameters, let bindings and patterns in checked function and test bodies.
Record shorthand such as `{:count}` includes the colon in the local span.
A disjunction uses the first alternative's binders.
Generated temporaries, imports and erased compile-time aliases are outside this view.
A missing read does not prove that evaluating the initializer has no effects.
Use the [analysis package](../../../../pkg/analysis) to validate a snapshot and report unread names in source order.

## Running tests

Use `./dx test [--list] [--filter TEXT] [--seed N] [--cases N] [--jobs N] [FILE | DIR ... | - | --stdin-file FILE.dx]`.
With no paths the runner searches the working directory.
It walks directories in sorted order for `*.test.dx` files and skips hidden entries, `_build`, `node_modules` and symlinks encountered during traversal.
An explicit source file can have any name.
A `.md` path selects [documentation tests](#testing-markdown).
Use `--` before a path starting with a dash.

```dx
(test "addition"
  (= (+ 20 22) 42))
```

Pass `-` to run one suite of named tests from standard input.
An anonymous suite can import standard modules and uses `--workspace DIR` as the root for loose imports.
For a library, use `--stdin-file FILE.dx` instead to give the suite a path under an existing directory.
The runner uses that directory's `dx.lib` and the usual workspace grants.
The file may be absent or contain a saved version.
Neither mode writes the source or uses the saved test cache.
Use explicit file paths for documentation examples.

```sh
printf '%s\n' '(test "sum" (= (+ 20 22) 42))' | ./dx test -
printf '%s\n' '(test "sum" (= (+ 20 21) 42))' |
  ./dx select --source '(replace (atom 21) 22 :expect 1)' - |
  ./dx test --stdin-file sum.test.dx
```

Put `--compiler FILE.wasm` immediately after `./dx test` to use a trusted [standalone compiler](../../../../README.md#bootstrap-the-standalone-compiler).
Changing the granted workspace, a manifest, the lockfile or a verified Git snapshot invalidates the affected library suites.
With `--list` the standalone compiler checks the entire file and returns names and source ranges without emitting Wasm.
Rebuild the local compiler from this checkout if an older seed lacks test input metadata.
A type error in an unselected test still prevents listing that file.
Pass Markdown files explicitly to exercise their named tests.
The test runner reports the operands of failed primitive numeric and text equalities and supports the `equal/same` diagnostics below.

The compiler can compile uncached files and Markdown blocks in parallel.
The default uses up to twelve available CPUs and budgets one GiB of available memory per worker with a minimum of one worker.
Use `--jobs 1` for serial compilation and execution or `--jobs N` for a positive limit.
The runner prepares at most 32 suites at a time.
Up to four uncached loose files in one directory can share a compiler invocation.
A serial run compiles each file independently.
Spare workers can run independent tests from several ready suites without Wasm imports.
A small selection runs on the main thread.
Suites with imports, including WASI, execute in discovery order.
Each property checks seeds in order and stops at its first failure.
If a worker exhausts its smaller stack, the main thread retries from the affected seed.
Output and diagnostics always follow discovery order.
The cache stores compiled suites and source locations.
Every selected case runs again, including on a cache hit.
See the [test runner benchmark](../../../../bench/README.md#test-runner-feedback).

Test names must be nonblank strings, unique within a source file or a single documentation block.
Each body is one expression of type `bool/T`.
Use a `let` or a helper for setup.
Tests can call private definitions and import modules.
Only entry-file tests run.
The compiler checks entry-file test bodies with `./dx check FILE` and omits them from regular builds.
Use `./dx type` and `./dx definition` inside tests to inspect expressions or follow references to a seed or helper.

For `=`, `i32/=`, `i64/=`, `f32/=`, `f64/=` and `text/=`, put the actual expression on the left and the expected expression on the right.
The compiler evaluates each operand once, left to right.
For example, `(test "sum" (= (+ 20 21) 42))` reports

```text
  (= (+ 20 21) 42)
  expected: 42
    actual: 41
```

Text failures show quoted excerpts around the first difference and its zero-based UTF-16 offset, adjusted to the start of the differing Unicode scalar.
If one string is a prefix of the other, the offset is the end of the shorter string.

The runner shows comparison details for the test result and for the first false operand of a final `and`.
This works through nested `and` expressions and the final values of `let`, `let/*` and `do`.
For example, `(and (= 2 2) (= 3 4) (trap))` reports an expected value of 4 and an actual value of 3 without reaching the trap.
Comparisons under `or` or `!` can fail in a passing test, so the runner omits their values.
Other failed predicates and traps retain the expression report alone.

Use `equal/same` to compare arrays, records and other types implementing `equal/Eq`.
The compiler follows import aliases.
For example,

```dx
(import std/equal :as e)
(import std/text)

(test "numbers"
  (let items (array/literal _ 2 3)
    (e/same items (array/literal _ 2 3))))
```

The runner calls the selected equality implementation once.
On failure it shows integers, booleans and text directly.
Other values use `text/of` if the program includes `std/text` and the type implements `text/Display`.
The renderer sees each value after comparison, in operand order.
Two unequal values may share a rendering.
The report then shows that rendering once.
Types without a renderer still get location and expression diagnostics.

For a [validation assertion](standard-library.md#typed-validation), compare `validation/diagnostics` with the empty string.

```dx
(import std/text)
(import std/validation :as v)

(test "server ports"
  (let ports (v/collect-each (v/between 1 65535 "invalid port"))
    (text/= (v/diagnostics ports (array/literal _ 443 8080)) "")))
```

Changing the second port to zero gives this line on stderr with the standalone compiler.

```text
  validation: {"issues":[{"path":[1],"reason":"invalid port"}],"truncated":false}
```

The JSON includes the full path of each retained issue even when a key exceeds the normal text excerpt length.
The comparison must use `text/=` with the direct call on the left and the literal `""` on the right.
Import aliases work and setup can use `let`, `let/*` or `do`.
Other comparisons retain ordinary text diagnostics.

The runner reserves the export prefix `dx.failure:` in test builds.

The filter is a case-sensitive substring of the name.
The compiler checks all tests, including those the filter skips.
An excluded test can call a custom host function without requiring that function for a selected pure test.
The module still retains imported globals, memories, tables and tags.
If a selected test or module startup needs an unavailable import, the runner reports its kind, module and name before instantiation.
`--list` reports the selected names with one-based expression locations and runs no tests.
A false result or a trap prints the original expression and its location.
Remaining tests continue.
Exit status is 0 on success, 1 on test or file errors or no matches and 2 for invalid options.

The runner compiles each suite with dX and executes it with Node's WasmGC engine.
Each test gets a fresh module instance, including fresh globals and memory.
A module start function runs on each instantiation.
A function called `main` is not invoked automatically.
For WASI Preview 1 the host provides no directory or environment grants and no user arguments.
An explicit exit fails that test.
Run trusted code only.
Use separate host fixtures for custom imports and Wasm proposals beyond Node's support.

`_build/dx-tests-v3` holds compiled modules and test locations.
When two installations share `DX_CACHE_DIR`, each standard library root gets its own entries for external tests and documentation examples.
A listing-only record contains no executable bytes and can serve only another listing.
If a saved suite needs an unavailable host, a filtered run can keep a separate compiled selection beside the complete suite.
Changing the filter replaces only that selection.
A cache hit checks the compiler, entry file, transitive file imports and saved record by content.
Every selected test executes again.
See [runner checks](../../../../tests/dx-test.mjs).

### Testing source examples

Run `./dx test app/in-range.dx` to exercise the [inclusive bound example](../../../../app/in-range.dx).
Place `@example` on its own line immediately before a fenced dX test in the module header or documentation of a top-level declaration.

````text
; Doubles an integer.
; @example
; ```dx
; (test "double" (= (twice 21) 42))
; ```
(fn twice [(x i32/T)] i32/T (+ x x))
````

All marked examples share the file’s imports, private declarations and ordinary tests.
Use distinct test names in that file.
`--list` and failures report the original source coordinates.
Unmarked fences, detached comments and tail comments stay inert.
Ordinary builds ignore the examples.
Pass a module explicitly because directory discovery visits only `*.test.dx` files.

### Testing Markdown

Run `./dx test README.md` to check the introductory example.
For all the dX guides, run `./dx test README.md .claude/skills/dx/references/*.md`.
Directory discovery continues to look only for `*.test.dx` files.

Use a closed code fence of at least three backticks or tildes with `dx` as its first info word.
The opening and closing lines can have up to three leading spaces.
The closing fence needs the same character and at least the opening length.
Only blocks with a top-level `test` declaration enter the test compiler.
Prose, comments, strings, other languages and examples without tests do not create tests.
Here is a complete example.

````markdown
```dx
(fn/private twice [(x i32/T)] i32/T (+ x x))

(test "doubling" [n]
  (= (twice n) (* 2 n)))
```
````

Each block is a separate compilation unit.
Repeat imports and helper declarations where needed.
Relative imports resolve from the document's directory.
A broken block reports its error and leaves other blocks runnable.
`--list` and failures use the original Markdown file and coordinates.
Use distinct names across blocks to select one example with `--filter`.
Seeded cases accept the usual replay flags.

The cache checks each block's source, line position, compiler and transitive imports.
Editing one block leaves unrelated blocks reusable if their contents and positions stay the same.
`./dx fmt FILE.md` formats the contents of closed `dx` and `lisp` fences.
Both commands skip fences quoted inside longer examples.

### Seeded tests

Give a named test one binder in brackets to run its boolean expression for a series of signed i32 seeds.
Use the seed directly, [sample a typed generator](standard-library.md#typed-generators) or start a [random stream](standard-library.md#reproducible-random-values).

```dx
(import std/random)

(test "a die roll stays in range" [seed]
  (match (random/below (random/seed seed) 6)
    ((Some [n _]) (and (>= n 0) (< n 6)))
    ((None) false)))
```

The default is 100 cases starting at 0.
Each case adds one to the seed, wrapping from 2147483647 to -2147483648.
`--seed N` sets the first seed.
`--cases N` sets a positive count up to 2147483647.
These flags apply to every selected property.
Ordinary tests still run once.
A property counts as one named test in lists and summaries.

Each case gets a fresh module instance.
A false result or trap stops that property at its first failure and reports the case number and replay flags.
Other tests continue.
To rerun just one seed, use the reported flags with the file and a name filter.
For example, `./dx test --filter equal-range --seed -7 --cases 1 tests/random.test.dx`.
Reproduction assumes the same code and deterministic inputs.
For stateful failures, [shrink the operation trace](standard-library.md#shrinking-operation-traces) inside the seeded test.
Use the reported seed to regenerate the original and repeat the same reductions.
See the [generated array property](../../../../tests/random.test.dx).

## Declaring a CLI

Use `cli/parse-as` to receive a typed value with no name lookup.
A single field works on its own.
Use `(cli/combine a b make)`, `(cli/combine3 a b c make)` or `(cli/combine4 a b c d make)` to pass two to four typed values to a function in declaration order.
See the [file finder](../../../../tools/find-files.dx) for a flag, repeatable option and positional argument combined in one call.
Its result becomes the combined parser's result, so you can nest combinations to construct records or call a handler directly.

```dx
(import std/cli)

(fn show [(verbose bool/T) (path text/T)] unit/T
  (if verbose (cli/println path) ()))

(fn main [] unit/T
  (cli/parse-as "show" "Display a path when requested."
    (cli/combine (cli/flag "verbose" "v" "Print the path.")
      (cli/required "path" "Path to display.")
      show)))
```

| Declaration | Handler receives |
| --- | --- |
| `cli/flag` | `bool/T` |
| `cli/counted-flag` | An `i32/T` count of all occurrences |
| `cli/options` | An array of all explicit text values |
| `cli/choices` | An array of all explicit typed selections |
| `cli/choice-or` | The type of the default and alternatives |
| `cli/choice` | An optional selection from a named option |
| `cli/required-choice-option` | A required named selection passed directly to the handler |
| `cli/optional-choice` | An optional selection from a positional argument |
| `cli/optional-choice-or` | A positional selection with a typed default |
| `cli/required-choice` | A selected value from a required positional |
| `cli/rest-choices` | An array of selected positional values in argument order |
| `cli/empty` | `unit/T` with no arguments |
| `cli/required` | `text/T` |
| `(cli/required-option "input" "i" "FILE")` | `text/T` from a required named option |
| `(cli/option-or "format" "csv" "f")` | `text/T` with a fallback of `"csv"` |
| `(cli/optional-or "root" ".")` | A positional `text/T` with a fallback of `"."` |
| `cli/option`, `cli/optional` | `(option/T text/T)` |
| `(cli/duration "max" "m")` | `(option/T duration/T)`, as in [time](../../../../app/time.dx) |
| `(cli/required-duration-option "wait" "w")` | A required `duration/T` |
| `(cli/duration-or "delay" (duration/of-milliseconds 50))` | A `duration/T` with a default of 50 ms |
| `(cli/durations "sample" "s")` | An `(array/T duration/T)` in input order |
| `(cli/required-duration "start")` | A required positional `duration/T` |
| `(cli/optional-duration "end")` | A positional `(option/T duration/T)` |
| `(cli/optional-duration-or "step" (duration/of-milliseconds 50))` | A positional `duration/T` with a default of 50 ms |
| `(cli/rest-durations "samples")` | An `(array/T duration/T)` of trailing positional values in input order |
| `(cli/decimal "max" "M")` | `(option/T f64/T)` with `None` for omission |
| `(cli/required-decimal-option "min" "m")` | A required finite `f64/T`, as in [in-range](../../../../app/in-range.dx) |
| `(cli/decimal-or "factor" (f64/literal 0.5) "f")` | An `f64/T` with a default of 0.5, as in [scale](../../../../app/scale.dx) |
| `(cli/decimals "limit" "l" :required true)` | An `(array/T f64/T)` of one or more values in input order |
| `(cli/integer "lines" "n" :min 0)` | `(option/T i32/T)` with `None` for omission and `Some 0` for `-n0` |
| `(cli/integers "column" "c" "INDEX" :min 0 :required true)` | `(array/T i32/T)` of one or more explicit values, as in [csv-columns](../../../../app/csv-columns.dx) |
| `(cli/integer-or "jobs" 4 "j" :min 1)` | `i32/T` with a fallback of 4 |
| `(cli/required-integer-option "count" "n" :min 1)` | `i32/T` from a required named option, as in [repeat](../../../../app/repeat.dx) |
| `cli/optional-integer` | `(option/T i32/T)` from a positional, preserving omission |
| `(cli/optional-integer-or "start" 1 :min 0)` | A positional `i32/T` with a default of 1, as in [number-lines](../../../../app/number-lines.dx) |
| `cli/required-integer` | `i32/T` from a required positional |
| `cli/rest` | `(array/T text/T)` |
| `(cli/required-decimal "x")` | A required positional `f64/T` |
| `(cli/optional-decimal "y")` | A positional `(option/T f64/T)` |
| `(cli/optional-decimal-or "y" (f64/literal 0.5))` | A positional `f64/T` with a default of 0.5 |
| `(cli/rest-decimals "samples")` | An `(array/T f64/T)` of trailing positional values |
| `(cli/rest-integers "byte" :min 0 :max 255 :required true)` | `(array/T i32/T)` in input order, as in [utf8-decode](../../../../app/utf8-decode.dx) |

Use `cli/rest`, `cli/rest-choices`, `cli/rest-durations`, `cli/rest-decimals` or `cli/rest-integers` for the last positional declaration.
Each accepts zero or more values by default.
Add `:required true` for one or more.
Help shows `[byte...]` or `<byte...>` respectively.
A required list cannot follow an optional positional.
Options may appear between values.
Put negative numbers after `--`.

The compiler checks handler argument types.
The `argument` parser validates the entire command before running any handler.
Help, completion and usage errors exit before decoding.
Try `./dx run compiler/dependency.dx --help`.
For a long `--version` option pass `:version "1.0"` after the parser in `cli/parse-as`.
See [greet](../../../../app/greet.dx).

For an optional positional argument, use `cli/optional` when the handler needs to distinguish omission.
Use `cli/optional-or` to pass a concrete default and show it in generated help.
An explicit empty string stays empty.
In a pure parser, `(argument/optional "root" :fallback ".")` gives the same behavior.
Use `argument/expect-value` to read the result.
The default must be an allowed choice and does not count as an explicit occurrence in `argument/has`, `argument/count` or `argument/values`.

Use `cli/required-option` when omitting a named option should be a usage error.
Use `cli/option-or` when it should select a default.
The fallback comes immediately after the long name, followed by optional short name, label and help.
The last explicit value wins, including an empty string.
A bare option at the end of the command still requires a value.
The [file finder](../../../../tools/find-files.dx) uses `(cli/options "suffix" "s")` to match any supplied suffix in a single walk.
Add `--glob 'src/**/?.dx'` to filter the printed paths, including the root prefix when present.
The finder compiles the [pattern](standard-library.md#path-patterns) once and applies both filters before `--first`.
An invalid escape exits with status 2 and reports a zero-based UTF-16 offset.

For `-vvv`, use `(cli/counted-flag "verbose" "v")` to receive 3.
Use `(cli/options "include" "I" "DIR")` to collect `-Ia --include= -I a` as three strings, including the empty middle value.
Use `cli/choices` with the same arguments as `cli/choice` to collect all selected values.
Each occurrence is validated.
Missing flags give zero and missing repeated options give an empty array.
Shared options keep their order across the command name.
After `--` they are positional arguments.

These declarations show `(repeatable)` in generated help.
For the pure parser use `argument/counted-flag` with `argument/count` and `argument/options` with `argument/values` or `argument/selections`.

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

Try the typed equivalent in [greet](../../../../app/greet.dx) with `./dx run app/greet.dx --help` or `./dx run app/greet.dx -l`.
Both `-h` and `--help` print usage to stdout and exit 0.
Invalid arguments print a diagnostic to stderr and exit 2.
On success you get an `argument/T`.
Look up values by the declared name without dashes.

A misspelling such as `./dx run app/greet.dx --luod` prints this diagnostic to stderr and exits with status 2.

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
Every occurrence must pass [duration/parse](standard-library.md#durations-and-monotonic-time), including overridden values.
The parser accepts signed durations such as `-1.25ms`.
It returns `(InvalidDuration key raw)` for invalid input.
Defaults do not count as occurrences.
Parsing requires no clock grant.

Decimal options display `DECIMAL` by default.
The parser checks every occurrence with [`f64/of-text`](numerics.md#floating-point-values), including values later overridden.
A malformed value or overflow gives `(InvalidDecimal key raw)`.
Use `argument/values` for the original spellings.
Negative values work as separate arguments and attached to a short or long option.
For example, the following command prints `-1.20` and `.125` on separate lines.

```sh
printf '%s\n' -2 -1.20 .125 5e2 | ./dx run app/in-range.dx --min -1.2 --max=1.25e-1
```

Use `decimal-or` for a named option or `optional-decimal-or` for a positional argument with a finite binary64 default.
Help shows its shortest round-trip spelling, preserving `-0`.
NaN and infinite defaults produce `BadSpec` even if the caller supplies a valid override.
The fallback affects only `argument/decimal-value` and `argument/expect-decimal`.
When omitted, the argument has zero occurrences and both `argument/decimal-values` and `argument/values` return empty arrays.
The separate declaration lets commands that only read decimals omit the float formatter.

```sh
./dx run app/scale.dx -v3 -v-0 --value=1e-1
./dx run app/scale.dx --factor=-1.5 -v4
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
`argument/integers` and `cli/integers` have no fallback.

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
See [test-report](../../../../tools/test-report.dx) for a filter that defaults to the empty substring.

The [greeting example](../../../../app/greet.dx) prints `greet 1.0` for `--version` and exits 0 before checking for missing arguments.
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

For tests or custom presentation, `(argument/parse name summary specs argv)` accepts an array of text excluding the program name.
Match `(Ok (Run opts))`, `(Ok (Help message))`, `(Ok (Version value))` or `(Err error)`.
Render with `(argument/help name summary specs)` or `(argument/diagnostic name error)`.
The compiler checks `:effects []` on `argument/parse` and `argument/help`, including the callbacks that convert values and render defaults.
These functions perform no I/O.

## Typed choices

Use `cli/required-choice-option` when the caller must choose explicitly.
In [measure](../../../../app/measure.dx), the handler receives a `Unit` enum.
The [derived values](standard-library.md#enumerating-cases) supply every case in declaration order.
The spelling function supplies the words used in help, parsing and completion.
Omitting `--unit` or passing an unknown spelling exits with status 2 before the handler runs.

```lisp
(import std/enum)
(enum Unit (Bytes) (CodeUnits) :derive [enum/Values])

(cli/required-choice-option "unit"
  ((enum/values Unit))
  spelling "u" "UNIT" "Count UTF-8 bytes or UTF-16 code units.")
```

For a named option with a typed default, use `cli/choice-or`.
The [greeting example](../../../../app/greet.dx) passes a `Language` enum to its handler.

```dx
(import std/enum)
(import std/equal)
(enum Language (English) (French) :derive [enum/Values equal/Eq])

(let fallback (variant Language English)
  (cli/choice-or "language" fallback (enum/alternatives fallback)
    code "L" "CODE" "Greeting language."))
```

Help and completion show the default first.
`enum/alternatives` supplies the remaining cases in declaration order.
Pass an explicit array excluding the default to restrict the choices.
The spelling function runs once per value and must give each a distinct name.
The parser uses those names for help, completion and validation.
The last explicit selection wins.
Use `argument/choice-or` with the same arguments for a pure `argument/Choices` declaration.

For a positional argument, use `cli/optional-choice` to preserve omission or `cli/optional-choice-or` for a concrete default.
With the same `Language` and `code` as the greeting example, this declaration accepts `en` or `fr` and defaults to English.

```dx
(let fallback (variant Language English)
  (cli/optional-choice-or "target" fallback (enum/alternatives fallback)
    code "Output language."))
```

For an optional selection without a default, give `cli/optional-choice` the complete list of values.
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

In [test-report](../../../../tools/test-report.dx), `list` accepts zero or more areas and `show` requires one group.
Try `./dx run tools/test-report.dx list streams protocols -fnames`.
The view prints the union in table order, so a repeated area never duplicates a row.

Both `argument/choices` and `argument/one-of` require a nonempty list with distinct spellings.
Parsing returns `BadSpec` for an empty list, duplicates or an unlisted fallback.
The declaration snapshots the input array and computes each spelling once.
The selected values retain their original identities.

## Subcommands

Use `cli/run-with` for typed handlers.
The shared parser supplies the first argument to every handler.
Each `cli/command` pairs a local parser with a handler whose second argument matches that parser.
Use `(cli/empty)` for either position when there are no fields.

```dx
(import std/cli)
(import std/text)

(fn/private greet [(loud bool/T) (name text/T)] unit/T
  (cli/println (text/format (if loud "HELLO " "Hello ") name)))

(fn/private bye [(loud bool/T) (unused unit/T)] unit/T
  (cli/println (if loud "BYE" "Bye")))

(fn main [] unit/T
  (cli/run-with "hello" "Send a greeting."
    (cli/flag "loud" "l" "Use capitals.")
    (array/literal _
      (cli/command "greet" "Say hello." (cli/required "name") greet)
      (cli/command "bye" "Say goodbye." (cli/empty) bye))
    :version "1.0" :version-short "V"))
```

Both `hello -l greet Ada` and `hello greet --loud Ada` print `HELLO Ada`.
Use `hello greet -h` for command help.
The parser validates declarations for every command, then decodes only the selected command and the shared fields.
Help, version, completion and usage errors skip decoding.
The optional `:version-short` also works with `cli/parse-as` when `:version` is set.

In [test-report](../../../../tools/test-report.dx), `cli/choice` supplies an optional format enum to both commands.
The `list` parser combines a defaulted filter with `cli/rest-choices` to produce an iterator.
The `show` parser uses `cli/required-choice` to return one catalog row.
Each choice parser takes a name, an array and a spelling function.
A named option also accepts a short name and a value label before the help text.

### Handling parsed arguments directly

For direct dispatch, pass handlers with type `(-> argument/T unit/T)` to `argument/command`.
The first argument can also be a closure capturing local data.
Omit the final array of declarations when a command only uses shared options.

```dx
(import std/argument)
(import std/cli)

(fn/private greet [(opts argument/T)] unit/T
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

## Shell completion

`cli/parse-as`, `cli/run-with`, `cli/parse`, `cli/dispatch` and `cli/run` handle completion from their existing declarations.
To try the report command, source [test-report.bash](../../../../tools/test-report.bash), [test-report.zsh](../../../../tools/test-report.zsh) or [test-report.fish](../../../../tools/test-report.fish) in the corresponding shell.
Type `test-report list pro` and press Tab.
The `show` command gets its choices from the test catalog so adding a row updates validation, help and completions together.

Each request starts a trusted executable.
Register a fixed command, keep setup before parsing free of side effects and let the CLI exit before dispatching a handler.
For a script, replace `greet` in the adapter call with the launcher and script as separate arguments, for example `_dx_complete /path/to/dx run /path/to/greet.dx`.
The following examples configure the current shell for an installed command named `greet`.

### Bash

```bash
source tools/dx-completion.bash
_greet_complete() { _dx_complete greet; }
complete -F _greet_complete greet
```

The [Bash adapter](../../../../tools/dx-completion.bash) rejoins assignments that Readline splits at the equals sign.
It does not implement arbitrary shell expansion or file completion.

### Zsh

If the completion system is not initialized, run `autoload -Uz compinit` followed by `compinit -D` first.

```zsh
source tools/dx-completion.zsh
_greet_complete() { _dx_complete greet; }
compdef _greet_complete greet
```

The [Zsh adapter](../../../../tools/dx-completion.zsh) passes the current word prefix and the preceding arguments.
Zsh quotes the returned candidates during insertion.
Attached option values stay in one word.

### Fish

```fish
source tools/dx-completion.fish
complete -c greet -f -k -a '(_dx_complete greet)'
```

The [Fish adapter](../../../../tools/dx-completion.fish) uses `commandline -pcx` for completed arguments and `commandline -ct` for the current prefix.
It skips candidates containing a tab or line break because Fish uses these characters to separate descriptions and matches.
Tested with Fish 4.9.3.

### Completion protocol

For other shells or editor integrations, pass `--dx-complete` first, followed by argument words through the cursor.
Exclude the program name.
Include an empty last word after a space.
Stdout contains NUL-terminated candidates.

- `(argument/complete specs words)` returns an array of matching words for one command.
- `(argument/complete-commands shared commands words)` also resolves subcommands without calling their handlers.
- A leading dash requests options.
  Otherwise the parser suggests command names or declared positional choices.
  Value-taking options suggest their declared choices, including attached forms such as `-fn` and `--format=n`.
  A completed `--` stops option suggestions.
  Invalid preceding arguments, an unconstrained value or an exhausted positional list yield no suggestions.

Run `tests/run-wasm.sh args` for pure parsing and `tests/commands.sh completion` for Bash plus Zsh and Fish when installed.
Check insertion with the Zsh editor and Fish’s `complete -C` in addition to inspecting raw candidates.
Include an attached value, a space and literal shell metacharacters.

## Arguments, streams and file access

`(cli/stdin-chunks)` returns `(iter/T (result/T text/T cli/TextReadError))`.
`cli/TextReadError` names `(utf8/ReadError i32/T)`.
The [stream decoder](standard-library.md#streaming-utf-8) also works with custom readers.
Construction performs no reads.
Each pull returns nonempty decoded text, reading again if a scalar straddles two reads.
EOF ends the cursor.
A malformed sequence yields its valid prefix first if present, then one `Err (InvalidUtf8 byte-offset)`.
The zero-based i64 offset counts bytes from the start of the stream, including when EOF cuts a scalar short.
A failed read yields `Err (Io errno)`.
The cursor stops after either error and leaves stdin open.
Use one cursor throughout a stream because it can hold pending bytes.

Read a whole UTF-8 file with `(cli/read-file-text path)` or stdin with `(cli/read-stdin-text)`.
When the host provides multiple WASI directories, use `(cli/read-file-text-at directory path)` with the corresponding descriptor.
Both file readers follow a final symlink by default.
Pass `:follow false` to reject one when reading an entry for replacement.
Intermediate directory links still depend on host resolution inside the grant.
Both return `(result/T text/T cli/TextReadError)`.
A successful read preserves every scalar, including a BOM, NUL and the original line terminators.
Match `(Io errno)` for I/O failures or `(InvalidUtf8 byte-offset)` for the first malformed sequence.
File reads use the directory grant and close the descriptor before returning.
A failed close replaces a successful read.
An earlier read or decoding error takes precedence.

Use `(cli/fold-stdin initial step)` to process binary stdin in chunks.
Each successful step supplies the accumulator for the next chunk.
EOF returns the last accumulator, including the initial value for empty input.
A read or step error stops the fold immediately and leaves stdin open.

Use `(cli/stdin-lines)` for a lazy cursor of `(result/T text/T cli/TextReadError)`.
It reads on demand and leaves stdin open.
A CR completes the current line immediately.
The next pull skips a following LF, even across a read boundary.
A clean EOF delivers a final unterminated line.
On a read or UTF-8 failure, completed lines remain available, the partial line is discarded and the cursor yields one error before stopping.

Use `(cli/fold-stdin-lines initial step)` to process UTF-8 lines.
The callback receives the accumulator and one line without its LF, CRLF or CR terminator.
Empty input returns the initial value.
A final unterminated line is delivered at EOF.
A line may span many reads.
The fold stores fragments of the current line and joins them when the line ends.

A step returning `(result/T Acc E)` gives the fold result type `(result/T Acc (cli/LineError E))`.
Match `(Io errno)`, `(InvalidUtf8 byte-offset)` or `(Consumer error)`.
The offset is a zero-based i64 from the start of the fold.
Completed lines reach the consumer before a later decoding error, even in the same read.
A consumer error takes precedence over any pending error and prevents further reads.
The decoder may already have processed more bytes from the current read.

Use `(cli/fold-file-lines path initial step)` for a file under a granted directory.
It has the same UTF-8 and line-ending rules as stdin.
The file closes after the fold, including on a consumer exception.
A failed open skips the consumer.
An open, read or close failure carries the WASI errno in `Io`.
A close failure takes precedence only when the fold succeeded.

Grant one directory with `--read-dir DIR` for read-only access or `--write-dir DIR` for read and write access.
Place the grant before the entry file in `dx run` or a native build.
The embedded Linux x86-64 host preopens DIR as guest `.` with the selected permissions.
Relative host paths resolve from the process working directory.
The default guest has no directory.

Read a complete binary file with `(cli/read-file-bytes path limit)` or `(cli/read-file-bytes-at directory path limit)`.
Use `(cli/read-stdin-bytes limit)` for standard input.
The limit is inclusive and a negative limit fails before opening a file or reading stdin.
A whole-stream read combines short reads in the existing scratch page.
If stdin exceeds the limit, the reader consumes one extra byte and leaves the rest of the stream unread.
These calls return `(result/T byte-array/T cli/ByteReadError)` with `InputLimit` for a size violation or `(Io errno)` for a host failure.
Set `:follow false` on a file read to reject a final symlink.
For hashes and packaged assets, test a file larger than 4,096 bytes and compare the final bytes.

Use `(cli/file-equals-at directory path bytes)` for a single exact comparison.
For repeated comparisons, save `(cli/file-content bytes)` once and pass the result to `(cli/file-matches-at directory path saved)`.
The saved contents are independent of later mutations to the byte array.
Both comparisons return `(result/T bool/T i32/T)` and accept `:follow false` to reject a final symlink.

Use `(cli/read-file-snapshot-at directory path)` to read UTF-8 text and save the original bytes from the same descriptor.
It returns `(result/T cli/FileSnapshot cli/TextReadError)` and accepts `:follow false`.
On success, read `(get snapshot text)` and pass `(get snapshot saved)` to `cli/file-matches-at`.
The comparison distinguishes a BOM, line endings and composed or decomposed spellings.

`(cli/open-read "relative/path")` returns `(result/T cli/File i32/T)`.
`cli/read-file` reads up to 4,096 bytes, with an empty successful chunk at EOF.
`cli/close-file` releases the descriptor.
Errors carry a WASI errno, including a bad-descriptor error when reusing a closed handle.

Use `(cli/write-file path bytes)` to create or truncate a file under a writable grant.
It returns `(result/T unit/T i32/T)` and handles short writes.
Empty input creates an empty file.
The file closes before the call returns.
A write error takes precedence over a close error.
A failure after opening can leave a truncated or partially written file.

Use `(cli/replace-file path bytes)` to stage a complete buffer in a trusted writable directory with no competing writers.
It returns `(result/T unit/T cli/ReplaceError)`.
Use `text/of` to display the failed step and error code, including a secondary cleanup failure.
It creates `path.dx-stage` exclusively and writes all bytes before closing and renaming that sibling over `path`.
The rename can create a missing destination or replace an existing directory entry, including a final symlink.
The [replace example](../../../../app/replace.dx) first reads an existing file with `:follow false` and skips an unchanged result.

- `Create` reports a staging open failure and leaves any existing sibling untouched.
- `Save` reports a write or close failure, preferring the write error when both fail.
- `Rename` reports a failed commit.
- `Cleanup` carries the original error and the errno from failing to remove the stage.

A successful same-directory rename on a local Linux filesystem changes the visible entry in one operation.
Existing open handles and other hard links retain the old file.
The new file inherits creation defaults, including the host umask.
Permissions, ownership, ACLs and other metadata from the old file are not copied.
Use a private directory and a restrictive umask for sensitive input.
There is no lock or check for concurrent changes between reading and renaming.
Another writer could change the destination or substitute a different staging entry.
There is no file or directory sync for crash durability.
An interrupted process can leave a sibling behind.
Inspect it before removing it or retrying.

Use `(cli/with-open-write path callback)` to create or truncate a file once and pass a `cli/Writer` to the callback.
Call `(cli/write-chunk writer bytes)` for each chunk in order.
An empty chunk succeeds while the writer is open.
The callback returns `(result/T Item i32/T)` and follows the same cleanup and error rules as a scoped read.
A writer retained past the callback returns WASI error 8 on any write.

Use `(cli/with-create-new path callback)` to reserve a new destination in a single exclusive open.
If the path already exists, it returns WASI error 20, preserves the file and skips the callback.
After creation the writer follows the same cleanup rules as `cli/with-open-write`.
A callback error can leave a partially written new file.

Use `(cli/with-open-read path callback)` to scope an open file to a callback.
For example, `(cli/with-open-read path cli/read-file)` reads one chunk and closes the file.
The callback returns `(result/T Item i32/T)`.
An open error skips the callback.
A callback error takes precedence over a close error, and a thrown dX exception is rethrown after cleanup.
A close error replaces a successful result.
A callback may close the file early.
All aliases refer to the same handle and observe it as closed when the scope exits.
Wasm traps and process exit terminate execution outside this exception-handling protocol.

For chunk-by-chunk processing, use `(cli/fold-file path initial step)`.
Each successful nonempty read calls `step` with the current accumulator and the bytes.
EOF returns the accumulator, including the initial value for an empty file.
A read or callback error stops the fold immediately.
The file follows the same cleanup rules as `cli/with-open-read`.

Read a granted environment variable with `(cli/env "NAME")`.
The result is `(option/T text/T)`: `None` means absent and `Some ""` means present with an empty value.
Use `./dx run --env NAME FILE` to forward one host variable.
Repeat the flag for additional names.
Arguments after FILE belong to the script.
For packaged programs, `./dx build --env NAME FILE --format native` embeds the allowed names and looks up their values each time the executable starts.
For portable modules, pass `--env NAME` to Wasmtime at launch.
Grants accept conventional ASCII environment identifiers.

Use `(cli/read-bytes)` for one synchronous stdin read of up to 4,096 bytes.
It returns `(result/T byte-array/T i32/T)`.
An empty successful chunk marks EOF.
A nonempty chunk can be short.
An error carries the WASI errno.
Each successful read returns its own byte buffer.
`(cli/write-bytes chunk)` writes the bytes to stdout and retries partial writes.
Use `(cli/write-chunk (cli/stdout) chunk)` to handle a write error instead of exiting.
The borrowed writer remains available across writes and never closes stdout.
A UTF-8 sequence can straddle reads.

Create a `utf8/Decoder` with `(utf8/decoder)`.
Feed chunks in order with `(utf8/decode-chunk decoder bytes)`.
This returns `(result/T text/T utf8/ChunkError)`.
A successful call yields the available text and retains up to three trailing bytes for the next chunk.
Empty chunks are allowed.
On failure, `(get error offset)` is the absolute zero-based i64 byte offset of the first malformed sequence.
`(get error prefix)` holds the valid text decoded during this call before that sequence.
Further feeds return the same offset with an empty prefix.
At EOF, `(utf8/finish decoder)` returns `(result/T unit/T i64/T)` and reports the same offset or the start of an incomplete scalar.

### Listing a directory

`(cli/read-directory path)` returns `(result/T (array/T directory/Entry) directory/Error)`.
Use `"."` for the granted root.
Use `(cli/read-directory-at descriptor path)` to list entries relative to another granted WASI directory.
Each entry has a UTF-8 `name` and a `kind` of `Directory`, `File`, `Symlink` or `(Other code)`.
The array preserves host order and includes hidden entries except `.` and `..`.
The open requests a directory without following its final symlink.
The descriptor closes after reading, including on failure.
A read error takes precedence over a close error.

The [example](../../../../app/list-directory.dx) sorts by name for display.
On Linux x86-64 run it from the repository root with `./dx run --read-dir . app/list-directory.dx std`.
For a portable module, build with `./dx build app/list-directory.dx -o list.wasm` and supply the directory when launching, for example `wasmtime run --dir std::. list.wasm`.

`(directory/decode-page data capacity cookie)` is pure.
Supply the bytes actually read, the requested capacity and the starting cookie (initially zero).
Consume the page’s complete `entries` before matching `next`.
`Done` ends the listing.
`(More cookie)` requests another read at the supplied opaque i64 cookie.
`(Grow needed)` retries at the original cookie with a larger buffer.
A full page can split any part of a [WASI Preview 1 directory record](https://github.com/WebAssembly/wasi-libc/blob/main/libc-bottom-half/headers/public/wasi/wasip1.h).
The adapter starts with 4096 bytes and limits a single record including its header to 1 MiB.

Match `(Io errno)` for host failures, `(Malformed offset)` for invalid records, `(InvalidUtf8 offset)` for invalid names and `TooLarge` for excessive record lengths.
Offsets count bytes from the beginning of the failing page.

### Walking a directory

`(directory/walk root cli/read-directory)` returns a lazy `(iter/T directory/Step)` over descendants.
The first pull lists the root.
Each visited directory is sorted by name without modifying the reader’s array.
Entries appear in depth-first order, with directories before children.
A visit has `path`, `name` and `kind` fields.
Paths include the supplied root except for `"."`, which yields names without a leading `./`.

```dx
(import std/cli)
(import std/directory)
(import std/iter)
(import std/text)

(fn visible [(visit directory/Visit)] bool/T
  (! (text/starts-with (get visit name) ".")))

(fn main [] unit/T
  (let items (directory/walk "." cli/read-directory :descend visible)
    (iter/for-each items (lambda [step]
      (match step
        ((Ok visit) (cli/println (get visit path)))
        ((Err error) (cli/eprintln (text/format "Cannot list " (get error path)))))))))
```

The optional `:descend` predicate runs for each child directory only when another item is requested.
Returning false skips its children.
The directory itself has already been yielded.
To hide entries from output too, use `iter/filter` as in [find-files](../../../../tools/find-files.dx).
Symlinks are yielded without descent.
Use `iter/take` or `iter/find` to stop before opening later directories.

Each failed listing produces one `Err` containing `path` and the original `cause`.
Pull again to continue with siblings.
A root failure ends the walk after the error.
Inject a `directory/Reader` for virtual trees and tests.
It takes a path and returns the same result as `cli/read-directory` with entry names that are single path components.
Use `(directory/read-files steps read :select predicate)` to process regular files as you pull the stream.
The optional predicate receives a `directory/Visit` and the reader receives its path.
The reader returns `(result/T A E)` and each `(directory/Read A E)` pairs the path with a result.
Match `(Err (Listing cause))` for a directory error or `(Err (Reading cause))` for a reader error.
Both errors leave later siblings available.
The traversal skips symlink entries.
For host reads, also pass `:follow false` to `cli/read-file-text` to reject a final component replaced by a symlink after listing.

```dx
(import std/array)
(import std/directory :as dir)
(import std/iter)
(import std/json)
(import std/result)

(fn entries [(path text/T)] (result/T (array/T dir/Entry) dir/Error)
  (variant _ Ok (array/literal dir/Entry
    (new dir/Entry "b.json" (variant _ File))
    (new dir/Entry "a.json" (variant _ File)))))

(fn read [(path text/T)] (result/T i32/T json/ReadError)
  ((json/read-as i32/T) (match path ("a.json" "null") (_ "42"))))

(test "a bad file leaves its sibling available"
  (let rows (dir/read-files (dir/walk "." entries) read)
    (match (array/of-iter rows)
      ((:array
        {path "a.json" result (Err (Reading (Decode (UnexpectedKind (Number) (Null)))))}
        {path "b.json" result (Ok 42)}) true)
      (_ false))))
```

See [check-directory](../../../../app/check-directory.dx) for typed validation with a real directory grant.
The [walk tests](../../../../tests/directory-walk.test.dx) count reads and pruning decisions.

## Packaging

Use `./dx build FILE -o app.wasm` for portable WasmGC, or `--format wat` for WAT.
On Linux x86-64, `--format native` embeds the module and a static Wasmtime runtime in an executable.
Build prerequisites are in the [README](../../../../README.md#native-build-tools).

When the SDK supports caching, the native host uses Wasmtime’s default compilation cache between launches.
Only compiled guest code is reused.
Each process creates a fresh guest and looks up the values of granted environment variables.
Both `XDG_CACHE_HOME` and `XDG_CONFIG_HOME` must point to absolute paths or be unset with an absolute `HOME`.
An unavailable cache or invalid configuration leaves the executable usable.
Set `DX_NATIVE_CACHE=0` at launch to skip the cache.
The guest sees this setting only with `--env DX_NATIVE_CACHE`.

## Structural editing

Run `./dx select [--compiler FILE.wasm] {--stdio | [--json|--forms|--spans|--source] [--check [--workspace DIR]] [--write] QUERY} FILE...` with a quoted S-expression.
The compiler reader parses both the query and the files.
The installed launcher can list matches and preview patches directly from a single source file or stdin.
This includes filename filters, `--forms`, `--spans`, `--json` and `--source`.
For short lists of regular source files the launcher can run the same dX command on each file in argument order.
`--source` still requires one input.
The launcher can also [search directories](#directory-and-data-queries) directly for files, source forms and patch previews.
It visits each requested directory in argument order, including repeated directories.
A downstream reader can stop a listing early.
If the reader closes the pipe during `--source`, the incomplete document causes the command to exit with status 1.
Linux checkouts with `sha256sum` can reuse this command after verifying the current compiler, tool and library inputs.
For a file list the checkout reuses a command prepared by a previous single-input query and otherwise starts the live reader.
Specifying a compiler selects the live reader.
With a trusted standalone compiler, `./dx select --compiler dx.wasm '(form fn main)' app/hello.dx` builds the reader once for the query, inputs and patch validation.
The bundled selector can also read a JSON file directly.
An explicit compiler builds the live reader with the same JSON conversion.
Use `./dx fix --compiler dx.wasm FILE` for a repair preview.
Queries are data.
Names match source spellings, including import aliases and modifiers.
The matcher has no knowledge of binding identity or shadowing.

| Query | What it selects |
| --- | --- |
| `(path 1)` | All written forms containing offset 1 from the root to the innermost form |
| `(at 1)` | The innermost written form covering UTF-16 offset 1 |
| `(form)` | Any written group, including brackets and braces |
| `(form cli/println)` | Parenthesized forms headed by `cli/println` |
| `(form fn main)` | Forms headed by `fn` with second item `main` or a generic name list starting with `main` |
| `(atom cli/println)` | Exact unquoted tokens, including uses as values |
| `(text)` | All quoted strings |
| `(text "name")` | Strings whose decoded value equals `name` |
| `(clause :effects [])` | Groups with the keyword immediately followed by an empty bracket group among their direct children |
| `(any (form fn) (form fn/private))` | Public and private function declarations |
| `(name (form fn))` | Public function name atoms, including generic names |
| `(nth (form fn) 2)` | Parameter lists of public functions |
| `(nth (form fn main) -1)` | Last child of each public `main` declaration |
| `(inside (form fn main) (form cli/println))` | Matching calls at any depth below `main` |
| `(child (form fn main) (form let))` | Matching immediate children of the declaration |
| `(enclosing (form fn) (atom cli/println))` | Nearest surrounding public function for each occurrence of `cli/println` |

The query `(text "a")` matches both `"a"` and `"\u0061"`.
With `--forms`, each match keeps its original quotes and escape spelling.

A `clause` pattern matches its containing group once, even when the pair occurs more than once.
The value comparison preserves delimiters, token spelling and order while ignoring comments, whitespace and commas.
For example, `(clause :effects [read])` matches `:effects [ read ]` and excludes `:effects [read write]`.

Use `any` with two or more patterns at a single step.
Each alternative can be an `atom`, `text`, `clause`, `form`, `at`, `path` or another `any`.
The query visits each matching occurrence once in source order.
Use `inside` or `child` around the alternatives to constrain the relationship.

```sh
./dx select --forms '(any (form fn/private nested-use) (form fn/private stores-input))' compiler/effect.dx
./dx select --forms '(enclosing (any (form fn) (form fn/private)) (atom closure-reads))' compiler/effect.dx
./dx type app/hello.dx --select '(any (atom main) (atom cli/println))'
```

An enclosing scope requires only form alternatives.
Semantic queries that require atoms accept atom alternatives at the final step or a `name` projection over groups.
A replacement applies once per span even if several patterns match it.
Distinct overlapping spans still reject the patch.

Use `./dx select --forms '(at 1)' app/hello.dx` to print `import`.
The offset is a zero-based decimal integer from 0 through 2147483647 and applies separately to each input.
A delimiter selects its group.
Whitespace and comments between children select the containing group, so preview the match before using `replace`.
Top-level gaps and the end of the file produce no match.
For example, `(enclosing (form import) (at 1))` selects the entire import declaration.
Semantic commands that require an atom selector accept `--offset N` for a cursor position.

Use `(enclosing (form ...) SELECTOR)` to return an enclosing group once even when several descendants match.
The matched node itself never counts as its own ancestor.
The inner selector can combine `at`, `path`, `atom`, `form`, `any`, `child` and `inside`.
Place `enclosing` at the outer level of a source query or wrap it in `name`.
A file filter goes outside both operations.
For example, `./dx select --forms '(inside (file "dx.lib") (enclosing (form target) (form world)))' app` prints component targets together with their entry files and WIT paths.
An enclosing patch replaces whole groups and rejects overlapping edits.

Use `(name SELECTOR)` around a query that always selects groups.
For each parenthesized form with a bare head, it selects the atom after the head or the first written atom of a grouped name.
For example, `(fn (keep A) ...)` contributes only `keep`.
It skips strings, missing names and names that would require another level of unwrapping.
This is a structural operation, so restrict the inner query to the declaration kinds you want.
A replacement changes the selected names only and leaves references untouched.

```sh
./dx type --with-definition std/option.dx --select '(name (form fn))'
./dx select --forms '(name (enclosing (form fn) (atom text/format)))' pkg/catalog.dx
```

Use `(nth SELECTOR INDEX ...)` to extract one written child from each selected group.
The first child is at index `0`, including the head of a call.
Negative indices count back from the end, so `-1` selects the last child.
Each further index descends one level.
An empty group, an out-of-range index or an intermediate atom gives no match for that path.
Indices are signed decimal 32-bit integers.
The input selector must always return groups.
The result can include groups, atoms and quoted strings, so it is suitable for structural edits and can be piped to another command with `--forms`.

For example, the parameters in a function declaration follow the head and the function name.
The next command reads the second parameter's name from the bracketed list in `array/filter-map`, yielding `transform`.
The second command reads the last expression in the same function.

```sh
./dx select --forms '(nth (form fn filter-map) 2 1 0)' std/array.dx
./dx select --forms '(nth (form fn filter-map) -1)' std/array.dx
```

Chain two or more selectors in `child` or `inside`.
Nest them to mix relationships.
For example, `(inside (form fn main) (child (form if) (atom true)))` finds a literal `true` directly in an `if` anywhere inside `main`.
Brackets count as a level.
The reader exposes no synthetic `list` or `map` tokens in the query tree.
Comments and strings cannot introduce matches.

Matches appear in source order.
`--json` prints one object per line with path, one-based line and Unicode scalar column, zero-based half-open UTF-16 start and end offsets, exact source text and, for a patch, replacement text.
Exit codes are 0 for matches, 1 for none and 2 for errors.

Use `--spans` for a compact read-only stream of `(span "FILE" START END)` records without source text.
It accepts source queries only and cannot be combined with `--write`, `--json` or `--forms`.
For example, `./dx select --spans '(path 1)' app/hello.dx` prints the import declaration and its first token.

```lisp
(span "app/hello.dx" 0 16)
(span "app/hello.dx" 1 7)
```

A path can contain overlapping ranges, so use `(at N)` or one enclosing form for a replacement.

Use `--forms` for read-only pipelines.
It prints the exact matched forms separated by newlines and quotes file paths as strings for metadata queries.
A form can span several lines.
Pipe arbitrary dX syntax into another selector on `-`.
For tagged trees with string leaves, use [`sexp/try-read-many`](standard-library.md#s-expression-adapters) to consume the batch in dX.
Pipe the batch into `./dx run tools/sexp-query.dx --records TAG` to keep matching roots with their original source spelling.
Each selected root gets one trailing LF.
A malformed batch produces a diagnostic before any output.
Patch previews and `--json` cannot be combined with `--forms`.

### Structural queries in dX

Import [`std/selector`](../../../../std/selector.dx) for read-only queries on source text.
Compile a query once with `selector/try-parse`.
For a single query, use `(selector/try-select-source query label source)` to get matching forms in source order.
`selector/maybe-head` returns the written atom at the head of a parenthesized form.
`selector/maybe-name` finds the name after that head, including the first atom of a generic name.
Simple atom and form queries can discard unrelated roots while reading.
A syntax error anywhere in the source still returns a diagnostic.

For multiple queries, parse the input with `selector/try-read` and reuse the document until the source changes.
For JSON input, first call `(selector/try-json-view label source)` and query the returned S-expression.
Its optional `:limit` counts UTF-8 bytes including the final newline of the standalone JSON adapter.
The returned text excludes that newline.
Queries using only `(atom WORD)` and `(form HEAD ...)` patterns can share a token index, including combinations with `any`, `inside`, `child` and `enclosing`.
The first such query scans the document and the second builds the index.
For a cursor position, `(selector/maybe-at doc offset)` returns the innermost written form or `None`.
It searches the sorted end offsets and walks parent links when the cursor falls in a gap.
Use `(selector/path doc offset)` to collect all written ancestors and the innermost form in a fresh array, outermost first.
Both queries skip synthetic reader nodes.
A top-level gap yields an empty path.

```dx
(import std/selector)
(import std/text)

(test "extract a call using its original spelling"
  (let source "(fn f [] i32/T (+ 1 2))"
    (match (selector/try-parse "(form +)")
      ((Err _) false)
      ((Ok query)
        (match (selector/try-select-source query "sample.dx" source)
          ((Ok (:array form)) (text/= (text/slice-code-units source (get form start) (get form end)) "(+ 1 2)"))
          (_ false))))))
```

`selector/try-select` returns unique spans in source order with half-open UTF-16 offsets.
Use `selector/try-select-forms` for the corresponding parsed forms and treat their nested arrays as read-only.
For a batch of inputs, `selector/required-token` gives a literal substring that must occur in each matching document.
An empty token permits every input.
Use `selector/required-tokens` to check both the head and the written name before matching a declaration.
Use `reader/try-validate` before skipping a file to report the same syntax errors as `reader/read` without retaining its forms.
The library supports structural selectors and [table queries](#typed-tables).
All three selection functions return `Err` when a table query encounters a missing or ambiguous schema, an unknown field or a malformed row.
File filters remain a command operation.
Run `./dx run tools/select-span.dx '(form fn)' < app/hello.dx` to print one `start:end` pair per match.

For lower-level syntax access, [`reader/read`](../../../../std/reader.dx) exposes parsed roots and written forms in closing order.
Use the written forms for source tools so bracket sugar introduces no extra tokens.
Use `(reader/read-roots source)` to walk the same top-level forms and their children without storing a second array of written occurrences.
Use `(reader/read-filtered source keep)` to retain only the written forms that satisfy a predicate.
The predicate sees each completed form in closing order, even if a later form fails to parse.
Treat forms and their nested arrays as read-only.
Use `reader/read-one` to accept at most one root.
It returns `None` for comments and separators alone and reports `ExtraForm` at the start of a second root, even if that form is incomplete.

### Selector sessions

Start `./dx select --stdio FILE...` for repeated queries over the same paths.
Send one S-expression per line and read one JSON reply per request.
For example, this batch finds call sites, shows the enclosing functions and previews a rename.

```sh
./dx select --stdio compiler std <<'EOF'
(atom reader/read)
(enclosing (form fn/private) (atom reader/read))
(replace (atom reader/read) reader/parse)
EOF
```

A successful reply contains `{"ok":true,"matches":[...]}` with the same records as `--json`.
No matches gives an empty array.
An error returns `{"ok":false,"diagnostic":"..."}` without partial matches and leaves the session available for the next query.
Close stdin to exit.
Use one-shot mode for `--write`, `--source`, `--check`, `--forms`, multiline queries or reading source text from `-`.

A session keeps one reader generation.
It enumerates directories and reads selected sources again on each request.
Structural matches and table lookups reuse the same indexed dX document.
The session compares all bytes before reusing a parsed tree.
Unchanged files skip UTF-8 decoding and a same-length edit or a repaired file takes effect immediately.
The cache retains at most 1,024 paths and 8,388,608 UTF-16 code units, counting both input and converted text for JSON views.
Files beyond either limit still participate without evicting earlier entries in the scan.
A completed scan releases paths that disappeared from its scope.
Restart the process to pick up changes to the compiler or reader.

### Applying a patch

```sh
./dx select '(replace (inside (form fn main) (atom cli/println)) cli/eprintln)' app/hello.dx
```

`(replace SELECTOR FORM)` previews a literal substitution for every match.
FORM can be a single atom, string or group.
`(remove SELECTOR)` deletes the exact span of every match.
A removal leaves surrounding whitespace and comments intact and fails if it would join two tokens or expose a new `#!` header.

```sh
printf '%s\n' '(f x (old 1))' | ./dx select --source '(remove (form old))' -
# (f x )
```

Add `--write` before the query to apply it to one regular file.
The tool rejects overlapping hits, token merges, malformed syntax and writes through links.
It reparses the result before replacing the file.
Outside matched ranges, comments, indentation and line endings stay intact.
Use `--source` with one regular file or `-` to print the entire revised source instead of match records.
The command preserves line endings and adds no final newline.
It cannot be combined with `--write`, `--json`, `--forms` or `--spans`.

Use `--check` with one regular file or stdin to preview only patches that pass type checking.
Add `--write` to apply the checked text atomically.
The compiler checks all edits together under the original file name, so a patch can repair an existing type error.
Add `--workspace DIR` for sibling library dependencies as with `dx check`.
Checked stdin has access to standard imports and needs `--workspace DIR` for local imports.
A type error exits with status 2, writes the diagnostic to stderr and leaves both stdout and the file untouched.
No matches still exit with status 1 without checking the file.
Omit `--check` for data or incomplete programs.
Run `./dx fmt --check FILE` separately to verify formatting.

Group one or more `replace` or `remove` clauses under `patch` to match every rule against the original document.
This lets you swap tokens without an intermediate name.

```sh
printf '%s\n' '(pair left right)' | ./dx select --json '(patch (replace (atom left) right) (replace (atom right) left))' -
```

Matches appear in source order with original UTF-16 offsets and the replacement for that occurrence.
By default each clause may match any number of forms, including zero.
Add `:expect N` to a `replace` or `remove` clause to require exactly `N` distinct matches in the original document.
For example, rename two uses only when the new spelling is absent.

```sh
printf '%s\n' '(pair left left)' | ./dx select --source '(patch (replace (atom left) right :expect 2) (remove (atom right) :expect 0))' -
# (pair right right)
```

The count must be a nonnegative decimal integer that fits in `i32/T`.
A mismatch rejects the entire patch for that document before type checking or writing.
The diagnostic names the one-based edit number, expected count and actual count.
A successful `:expect 0` contributes no edits, so a command with no matches still exits with status 1.
Duplicate or nested targets, invalid forms and token merges reject the entire patch before writing.
Use source selectors with the same file scope for every rule.
Table projections and ordinary source selectors can occur in the same patch.
Use `--stdio` for repeated previews or `--write` with a single regular file for an atomic replacement.

Use `selector/try-replace` for single-form replacements in a dX program.
It takes a compiled query, a document and text containing one form.
It discards comments and whitespace surrounding that form and keeps its exact internal spelling.
The result contains the new `source`, the original `matches` in source order and the exact `replacement` form.
Pass `:limit n` to reject a result longer than `n` UTF-16 units before joining or reparsing the edited text.
The limit also applies to an unchanged document when there are no matches.
The original document remains reusable.
Read the edited text into a new document if a later rule should match the result of an earlier edit.

```dx
(import std/selector)
(import std/result)
(import std/text)

(fn/private rename [(source text/T)] (result/T selector/Patch text/T)
  (let/* [
    (doc (try/result (selector/try-read "sample.dx" source)))
    (query (try/result (selector/try-parse "(inside (form fn f) (atom x))")))]
    (selector/try-replace query doc "value")))

(test "rename written tokens in one function"
  (match (rename "(fn f [(x i32/T)] i32/T x) ; x")
    ((Ok {source updated matches (:array _ _)})
      (text/= updated "(fn f [(value i32/T)] i32/T value) ; x"))
    (_ false)))
```

This edit matches token spelling and does not resolve shadowed bindings.

For simultaneous edits, pass an array of `selector/Rule` values to `selector/try-replace-many`.
Use `Some` with the written replacement form or `None` to remove matches.
The optional `expect` field on a rule takes the required count in named construction.
The result contains the final `source` and an array of `edits` with the original form, trimmed replacement and zero-based rule index.
The optional `:limit` applies to the combined result.

```dx
(import std/selector)
(import std/result)

(fn/private swap [(source text/T)] (result/T selector/Batch text/T) :effects []
  (let/* [
    (doc (try/result (selector/try-read "sample.dx" source)))
    (left (try/result (selector/try-parse "(atom left)")))
    (right (try/result (selector/try-parse "(atom right)")))]
    (selector/try-replace-many
      (array/literal selector/Rule
        (new selector/Rule {query left replacement (variant _ Some "right") expect 1})
        (new selector/Rule {query right replacement (variant _ Some "left") expect 1}))
      doc)))

(test "swap two original tokens in one patch"
  (match (swap "(pair left right)")
    ((Ok {source "(pair right left)" edits (:array {rule 0} {rule 1})}) true)
    (_ false)))
```

For an unsaved buffer, call the [JSON-RPC command](../../../../app/jsonrpc.dx) with `dx/select` and parameters `[selector, source]` or `[[selector1, selector2], source]`.
The latter reads the document once and returns a separate list of spans for every selector.
For example, `[["(path 1)", "(path 3)"], "(f x)"]` returns `[[[0,5],[1,2]],[[0,5],[3,4]]]`.
An invalid query fails the entire request.

Use `dx/replace` with positional strings `[selector, source, replacement]` to preview edits.
It returns `{spans, replacement}` with half-open UTF-16 spans in ascending order and the replacement stripped of surrounding trivia.
Apply those spans in reverse order to the same buffer version.
The service checks syntax without running the supplied code or writing to disk.

Call `dx/patch` with `[expression, source]` to preview a simultaneous patch.
The result contains `replacements` in rule order and `edits` in source order.
Each edit is `[start, end, rule]` with an exclusive end and a zero-based replacement index.
A removal contributes an empty replacement string.
Rules without matches keep their position in the replacement array.
Apply edits right to left and discard a response if the document version changed.
The service accepts up to 32 rules, 1,024 UTF-16 units per selector, 4,096 units for the entire expression and 65,536 total matches.
Both the original and edited documents must fit in 65,536 units.
A malformed patch, overlap or exceeded limit returns `-32602` without partial edits.

Use `selector/try-parse-patch` for the same syntax in a script.
Table queries work on unsaved buffers in `dx/select`, `dx/replace` and `dx/patch`.
These single-document operations reject file scopes.

```dx
(import std/selector)
(import std/result)

(fn/private preview [(expression text/T) (source text/T)] (result/T selector/Batch text/T) :effects []
  (let/* [
    (rules (try/result (selector/try-parse-patch expression)))
    (doc (try/result (selector/try-read "buffer" source)))]
    (selector/try-replace-many rules doc)))

(test "compile an unsaved buffer patch"
  (match (preview "(patch (remove (form debug)) (replace (atom x) y))" "(f x (debug))")
    ((Ok {source "(f y )" edits (:array {rule 1} {rule 0 replacement ""})}) true)
    (_ false)))
```

Use `selector/try-parse-request` to compile the full `dx select` syntax in a tool that handles files.
The returned `selector/Request` has an optional exact basename in `file` and an `action` of `Files`, `Select query` or `Replace rules`.
The parser reads no files.
Apply the filter before loading documents, skip the contents for `Files` and use `selector/try-select-forms` or `selector/try-replace-many` for the other actions.
All clauses in a patch must agree on the file filter.

```dx
(import std/selector)

(test "prepare a rename for matching source files"
  (match (selector/try-parse-request "(replace (inside (file \"item.dx\") (atom old)) fresh)")
    ((Ok {file (Some "item.dx") action (Replace (:array {replacement (Some "fresh")}))}) true)
    (_ false)))
```

### Repairing missing closers

`./dx fix FILE` prints the proposed source from [formatter/try-repair](standard-library.md#source-formatting).
The installed command previews regular files and stdin with a bundled dX tool.
A checkout uses the seed by default so a broken compiler entry can itself be repaired.
If the preview command fails to build, the launcher passes the original input to the source reader.
It uses two-space indentation and inserts closing delimiters before a recognized top-level declaration or at EOF, ahead of any trailing comment.
A `test` form at column one with a quoted name on the same line starts a new declaration.
An unquoted argument or a qualified call such as `test/helper` does not establish a boundary.
It leaves readable source alone.
It can also insert a missing `)` immediately before `]` when the last pair in a `let/*` binding list has exactly two children.
It refuses other mismatched closers, unterminated strings and inconsistent indentation.
The reader verifies the proposal but cannot infer the intended expression boundary in general.
Review it before running `./dx fix --write FILE`.
Use `./dx fix -` to read dX from stdin and print the proposal without writing a file.

### Typed tables

A local immutable struct supplies a typed header.
Keep positional constructors in a module and put computed views beside them.
For example, [test-group.dx](../../../../tools/test-group.dx) exposes `rows`, `in-areas` and `names`.
Each call to `rows` returns a fresh iterator.
The [report command](../../../../tools/test-report.dx) imports the module, selects areas and uses `csv/write-row` to quote values.

```sh
./dx run tools/test-report.dx list
./dx run tools/test-report.dx --format names list protocols
./dx run tools/test-report.dx show csv -fcsv
./dx select '(rows Row)' tools/test-group.dx
./dx select '(where (rows Row) area (variant Area Protocols))' tools/test-group.dx
./dx select '(column (where (rows Row) area (variant Area Protocols)) name)' tools/test-group.dx
./dx select '(replace (column (where (rows Row) name "websocket") coverage) "WebSocket frames and streams")' tools/test-group.dx
```

- `(rows Row)` selects every written `(new Row ...)` in the file, including constructors in helper functions.
  It needs a single top-level `struct Row` with immutable fields and positional constructors with the right field count.
  Keep unrelated constructors in separate modules.
- `(where ROWS FIELD VALUE)` selects matching rows.
  Nest filters for conjunction.
  It compares written tokens and delimiters, ignoring spacing, commas and comments.
  A string and a symbol differ.
  A computed expression such as `(+ 1 2)` differs from `3`.
- `(column ROWS FIELD)` selects the field expression in each row.
  Use it inside `replace` to preview individual cell changes.
  Unknown columns and incompatible shapes fail before writing.

A query resolves field positions separately for every document, so a reordered header still selects the named column.
A patch can combine table projections and ordinary source selectors if their matches do not overlap.

Source queries never run the module.
They do not check cell types or resolve imported schemas.
Use `./dx check tools/test-group.dx` to validate the table and `./dx run tools/test-report.dx list` to evaluate its views.

### Directory and data queries

```sh
./dx select '(file)' std
./dx select '(inside (file "digraph.dx") (form import))' std
./dx run --read-dir std compiler/dependency.dx --prefix std std/digraph
./dx run --read-dir std compiler/dependency.dx --prefix std --reverse std/json std/csv
./dx run --read-dir compiler compiler/dependency.dx --component signature
./dx select '(inside (file "package.json") (form field "name"))' .
```

A directory query walks entries in sorted depth-first order.
It skips hidden entries, `node_modules`, `_build` and links encountered while walking.
`(file)` lists regular files without reading contents.
`(file "NAME")` filters by exact basename.
Place that filter first in `inside` to restrict which files are opened.
Source selectors on directories read `.dx`, `.sexp` and `dx.lib` by default.
The launcher grants each requested directory separately and opens files for reading.
A single-file query still receives only that file's contents.
An error stops the search and keeps the results from earlier files.
Use `-` to read dX or S-expression text from stdin.
A directory patch previews the matching edits in each source file without modifying it.
Each `:expect` applies to each file selected by the file filter.
An error in a later file preserves previews already printed for earlier files.
For example, `./dx select '(replace (atom old-name) new-name)' app` shows each proposed replacement.
Writes require one explicit regular source file.

Directly naming a `.json` file or using its exact basename in a directory query creates a JSON view in the dX reader.
A directory query applies the selector to the converted text, so `(form number)` can match even when the input contains only digits.
This view is read-only.
A path ending in `#sexp` identifies positions in the generated S-expression.
`(form field "name")` matches a quoted string as the second item.
JSON keys remain data even when they contain syntax.
The generated view may occupy up to 64 MiB of UTF-8 including its final newline.
Use the [JSON adapter](../../../../tools/json-sexp.dx) directly to inspect the same rendering in a checkout.

The JSON lines from `--json` include the written head and, when available, the name of a form.
The [import report](../../../../compiler/dependency.dx) reads regular `.dx` files under the granted directory using the [dX reader](../../../../std/reader.dx).
It skips links, hidden entries, `_build` and `node_modules`.
File IDs are relative paths without the extension.
The optional `--prefix` prepends a namespace to file IDs, so a grant for `std` can be limited to that directory.
Targets keep their source paths.
No manifest resolution or type checking occurs.

A file imports its inline namespaces.
Each namespace owns the imports in its body.
Supply one or more starting namespaces.
The report visits the distinct starts in argument order and then traverses breadth first, printing each namespace once.
Use `--reverse` to find namespaces that depend on any of the starts.
Use `--direct` to list only immediate neighbors in either direction, preserving the first occurrence across all starts.
A start appears in direct output only if it is also a neighbor.
Use `--component` or `-c` to keep only names that can both reach and be reached from at least one start.
The filter preserves the order of the ordinary, reverse or direct report.
With several starts it includes their strongly connected components and skips one-way paths between them.
An isolated start appears in its own component unless `--direct` excludes it.
An unknown namespace or a read or import error stops the report before it prints any names.

### Literal search

`./dx search [-i] [-l] [--] TERM [PATH ...]` matches one nonempty UTF-8 literal per query.
It prints each matching line once as path, one-based line number and text.
It handles LF, CR and CRLF.
Use `-l` for one path per matching file, `--` before a literal flag and `-` as a path to read stdin.
Use `-i` or `--ignore-case` to match a substring of each line after Unicode full case folding.
For example, `./dx search -i STRASSE` finds `Straße` and prints its original spelling.
This mode replaces each maximal subpart of malformed UTF-8 with U+FFFD and leaves normalization unchanged.
Literal search compares the original bytes, so searching for U+FFFD without `-i` finds only the encoded character.
Exit codes are 0 for matches, 1 for none and 2 for errors.

With no paths the command searches the current directory and then its `.claude/skills` if present.
Pass `.` explicitly to search just the visible tree.
Search and the file finder share `tools/repository.dx`.
The dX walker visits siblings in name order, descends depth first and skips hidden entries, `_build`, `node_modules` and symlinks.
Explicit files bypass traversal filters.
The command reads one file at a time and skips files containing NUL bytes.
It does not interpret ignore files or regular expressions.

An installation can search a short list of regular files, stdin, several directories or the default repository directly in dX.
A directory list shares one matcher and grants each root separately in argument order.
Repeated directories repeat their matches.
A default search can reach the skills tree through the same grant.
A later read error leaves matches from earlier files on stdout.
Linux checkouts with `sha256sum` can reuse the same command after verifying its compiler, tool and imported sources.
The host shares one matcher across longer file lists, mixed inputs and queries with an explicit compiler.
It also handles file lists in a checkout until a single-input search has prepared the dX command.
Use `./dx search --compiler FILE.wasm -l TERM` to compile the matcher directly with a trusted standalone compiler and Wasmtime.
The compiler receives the tool sources and standard library.
The host supplies search input separately, including stdin for `-`.
The host caches the compiled matcher in `_build/dx-modules-v2/` and reads fresh input on each invocation.
The reader shared by `select` and `fix`, the source map helper and the Wasm reader use the same cache.
Changing the compiler, a tool source, an import or the requested exports forces a fresh compilation.
A build with `--source-map` still regenerates the command and its positions.

### Loopback TCP

The Linux x86-64 embedded command host supports [bounded TCP exchanges](standard-library.md#tcp) through `std/tcp`.
The [server](../../../../app/serve.dx) and [client](../../../../app/request.dx) use the [JSON-RPC codec](standard-library.md#json-rpc).
Each peer sends one document and closes its write side.
Start the server in one terminal and run the client in another after the readiness message.

```sh
./dx run --allow-listen 127.0.0.1:9000 app/serve.dx 9000 --timeout 30000
./dx run --allow-connect 127.0.0.1:9000 app/request.dx 9000 hello
```

Place grants before the source name.
Each direction accepts at most one exact `127.0.0.1:PORT` with a decimal port from 1 through 65535 without leading zeros.
An absent or mismatched grant returns `Denied` before socket creation.
The host never resolves names.
A program that needs both operations must receive both grants.
A connection grant permits repeated exchanges with any service occupying that port.
A listener accepts local clients without authenticating them.

Native packaging embeds the grants on the recipient’s machine.

```sh
./dx build --allow-listen 127.0.0.1:9000 app/serve.dx --format native -o server
./dx build --allow-connect 127.0.0.1:9000 app/request.dx --format native -o request
```

Portable builds reject embedded grants.
Other hosts must implement the retained imports from the dX core Wasm module `dx_tcp_v1`.
The restricted prebuilt Wasm runner does not supply this adapter.
All arguments and return values below are i32.
The host transfers bytes at offset zero of the exported `dx_tcp_memory` page.

| Import | Operation |
| --- | --- |
| `exchange(port, size, timeout_ms)` | Sends the first `size` bytes and reads a reply through EOF into the same page. Returns the reply length. |
| `listen(port, count, timeout_ms)` | Checks the inbound grant and opens the sole listener for this instance. |
| `accept()` | Accepts one peer and starts its exchange deadline. |
| `read()` | Reads up to 65,536 bytes and returns the byte count or zero at EOF. |
| `reply(size, last)` | Sends the first `size` bytes. Set `last` to zero to continue writing or one to release the peer. The final peer also releases the listener. |
| `close()` | Releases any pending peer and listener. Repeated calls succeed. |

After accepting a peer, read until the protocol has a complete request or the peer sends EOF.
The host rejects reads after EOF or the first reply chunk.
Only a final reply chunk can be empty.
Each chunk fits one page and the host caps each direction at 1,064,960 bytes per accepted peer.
A read or reply timeout or connection reset releases the peer and leaves the listener available if the count allows another accept.
The guest must then call `accept` or `close`.
Other read or reply errors close both sockets.
An accept failure always closes the listener.
All chunks share the original peer deadline.

Operations without a byte count return zero on success.
Codes −1 through −5 mean denied access, invalid argument, oversized request, oversized reply and timeout respectively.
For `read` and `reply`, code −6 reports a disconnected peer.
The Linux host maps ECONNRESET, EPIPE, ENOTCONN and ECONNABORTED to this code.
An orderly EOF still returns zero from `read`.
Other OS failures return `-256 - errno`.
Run `tests/commands.sh --native tcp listener` to exercise the library and direct host calls.

### Child processes

Import `std/process`.
The following example passes an argument literally to the executable.

```lisp
(import std/process)
(import std/result)
(fn echo [(message text/T)] (result/T process/Status process/Error)
  (process/run "/bin/echo" (array/literal text/T message)))
```

Add `--allow-run /bin/echo` before the script name in `dx run`.
Repeat the flag for additional exact absolute paths.
No PATH search or shell expansion occurs.
The child inherits stdin, stdout, stderr, the working directory and only the environment names granted with `--env`.
The command waits for termination.
Match `(Ok (Exited code))` even on nonzero exit, `(Ok (Signaled number))` for a signal, or `Err` for a launch failure.
Errors include `Denied`, `InvalidArgument`, `TooLarge` and `(Host errno)`.

`process/shell` invokes `/bin/sh -c SCRIPT dx ARG...`.
Supply data through positional parameters such as `"$1"` or `"$@"` and keep it out of the script string.
See [shell.dx](../../../../app/shell.dx).
Empty arguments are preserved.
Embedded NUL characters and malformed text are rejected.
The adapter caps the full argument vector at 4,096 strings and 1 MiB of UTF-8 including terminators.
The OS can impose smaller limits.

**Use these grants only with trusted scripts and executables.**
A child runs with host user privileges, independently of the Wasm directory grants.
An executable may open other files or start more processes.
In particular, `--allow-run /bin/sh` permits arbitrary shell commands.
When building with `--format native`, the allowed paths are embedded in the binary and apply on the recipient's machine.

The first implementation uses the Linux x86-64 embedded host with the Wasmtime C SDK and glibc's `posix_spawn_file_actions_addclosefrom_np`.
Even a denied call needs that host.
Portable modules import `dx_process_v1.run(size, limit)` and export `dx_process_memory`.
Ordinary WASI Preview 1 runtimes need an additional adapter for this import.
Portable builds reject embedded grants.
The host reads a NUL-terminated sequence of program and arguments from byte zero, checks the path against the grants and closes nonstandard descriptors for the child.

### Capturing stdout

Use `(process/capture program arguments limit)` or `(process/capture-shell script arguments limit)` with the same grants as above.
The result is `(result/T process/Output process/Error)`.
Read `(get out stdout)` as exact bytes and `(get out status)` for exit or signal status.
Nonzero exits preserve output.
Stdin and stderr remain inherited.

The inclusive byte limit ranges from 0 through 2147483643.
Choose a small bound because the guest reserves space up front.
One byte over the limit produces `(Err (OutputLimit))` and discards the output.
The host drains the pipe before waiting and kills and reaps the direct child on overflow.
There is no timeout.
A descendant holding stdout open can delay completion.

The host takes limit -1 for inherited stdout.
For capture it reuses argument memory for a little-endian four-byte length followed by the payload.
See [capture.dx](../../../../app/capture.dx) for a complete command.

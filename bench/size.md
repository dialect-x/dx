# Command size and tree shaking

[Benchmarks](README.md) · [Documentation](../docs/index.md) · [Glossary](../docs/glossary.md)

## Command size

Run `bench/command-size.sh` to build and execute an empty command, a greeting and variants with unused globals or unused JSON and WebSocket imports.
Add `--optimize` to compare external pruning and size optimization with `wasm-opt`.
Add `--native` on Linux x86-64 with the Wasmtime SDK installed to measure the standalone greeting too.
Every stage checks stdout and exit status.
The [dX driver](command-size.dx) reads the code section length and interface from each module and counts result blocks in the `wasm-tools print` disassembly.
The command writes tab-separated rows to stdout and the optional native size to stderr.
The benchmark checks exports, compares binaries with and without an explicit export policy and requires all greetings to be the same size at each stage.
The default greeting must remain byte-identical in both variants.
One adds unused numeric and text globals and a callback to an unavailable host function.
The other imports JSON and WebSocket modules without calling them.

The [discard checks](../tests/wasm/discarded-branches/check.dx) compare discarded branches with equivalent commands that omit the unused work.
Removing a branch with a host call in the condition reduced the fixture from 150 to 85 bytes.
A nested conditional with no observable effects shrank from 94 bytes to the same 49 bytes as an empty command.

### Recorded greeting sizes

At `764d55dc` on Linux amd64 the empty command was 49 bytes and each greeting was 1,681 bytes.
Binaryen 132 produced 1,723 bytes with `--remove-unused-module-elements` and 1,408 bytes with `-Oz`.

At `8a9bf15e`, the self-hosted compiler produced a 49-byte empty command and a 1,486-byte greeting with or without unused globals and imports.
Binaryen 132 produced a 1,256-byte greeting with `-Oz`.
These are uncompressed Wasm sizes before adding a runtime.

## CLI argument conversion

Run `tests/commands.sh option-reachability` to check which commands include the signed integer and duration parsers.
To remeasure, use the [same fixtures](../tests/commands/option-reachability.sh) with `./dx build FILE.dx -o FILE.wasm` and count bytes with `wc -c FILE.wasm`.
Compare both commands that use a converter and those that omit it.

### Earlier conversion sizes

These are uncompressed Wasm bytes from the same command builds at `70dbc04` and after separating argument position from conversion.
Each small command parses a single field and discards the result.
This keeps validation reachable without adding a handler or output formatting.

| Declaration or example | Before | After | Bytes saved |
|---|---:|---:|---:|
| `flag` | 37,048 | 34,548 | 2,500 |
| `integer` | 37,886 | 37,068 | 818 |
| `required-integer` | 37,802 | 36,955 | 847 |
| `optional-integer` | 37,804 | 36,952 | 852 |
| `rest-integers` | 37,465 | 36,657 | 808 |
| `duration` | 40,675 | 38,211 | 2,464 |
| `decimal` | 42,410 | 39,973 | 2,437 |
| `app/repeat.dx` | 41,597 | 40,696 | 901 |
| `app/utf8-decode.dx` | 37,895 | 37,086 | 809 |

Moving conversion behind a callback alone increased integer command size in an intermediate build.
Sharing the same conversion rule across positions reduced both sizes.

## Constant byte literals

Run `bench/byte-size.sh` with Wasmtime on the search path.
The [dX driver](byte-size.dx) uses one compiler adapter to build all 40 commands and embeds the exact measured binaries in a Wasm test script.
Each command exports a function that builds a mutable byte buffer.
Wasmtime links each export to a separate module that calls it twice and checks reference identity with `ref.eq` before the runner prints the table.
Sizes include code and data.

A byte can use a signed i32 constant between −128 and 127.
Values between −64 and 63 take one immediate byte.
Others take two.
Each constant also needs an opcode.
A passive segment stores one byte per element.
For a single small segment with one-byte indices, the extra cost of `array.new_data`, the data count and the data section is 12 bytes relative to `array.new_fixed`.
The compiler chooses a segment when the estimated saving exceeds that cost.
The estimate ignores sharing and changes to section length encodings.
For two or more copies of one byte, `array.new` needs only a value and a count.

## Generated WASI adapters

The [line counter](../app/line-count/main.dx) measures the generated adapters in a program that reads files and standard input.
Build its component and its core module from `app/line-count`, then list each function with `dx size --functions`.
Add `--source-map` to a build of `adapter.dx` to include function names.

```sh
../../dx build --workspace ../.. --module adapter.dx --source-map -o "$work/named.wasm"
../../dx size --functions "$work/named.wasm"
```

On December 25, 2026, the component was 19,473 bytes and its core module was 12,611 bytes.
Binaryen reduced the core module to 10,016 bytes with `-Oz`.
The named build had 139 functions with 8,607 bytes of code.

| Source | Functions | Bytes |
| --- | ---: | ---: |
| Generated types, `wit-type.dx` | 42 | 1,741 |
| Generated imports, `incoming.dx` | 10 | 680 |
| `std/utf8` | 18 | 1,723 |
| `std/text` | 13 | 1,117 |

The remaining code belongs to the program, export adapter, compiler helpers and other library functions.
The build omits the generated helpers for lowering lists, tracking borrowed parameters and combining flags because the program never calls them.
Converting the 37 file error codes to and from ordinals takes 653 bytes, which is the largest cost in the generated types.

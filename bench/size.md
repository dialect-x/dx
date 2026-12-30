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

### Typed command decoders

Each typed field now builds one decoder that returns either the parsed value or a validation message.
`command/try-map` forwards the conversion result directly.
Only the command and subcommand boundaries wrap a message in `InvalidCombination` and add a command name when appropriate.

These stripped command sizes compare `d1a66cc9` with the revised decoders using the same standalone compiler on Linux amd64.
Build each entry with `dx build --compiler COMPILER.wasm FILE.dx -o command.wasm` in a temporary checkout.
Use `tests/fixtures/cli` for the greeting and decimal filter, `examples` for the CSV commands and [dialect-x/app](https://github.com/dialect-x/app) for the formatter and field reader.
Run `wasm-tools strip command.wasm -o stripped.wasm` and count bytes with `wc -c stripped.wasm`.
The [greeting](../tests/fixtures/cli/greet.dx) uses no validator and the [CSV reader](../examples/csv-json.dx) validates explicit names only when supplied.

| Command | Before | After | Bytes saved |
| --- | ---: | ---: | ---: |
| `greet` | 29,080 | 28,862 | 218 |
| `csv-columns` | 38,947 | 38,482 | 465 |
| `in-range` | 34,769 | 34,303 | 466 |
| `format-json` | 54,068 | 53,612 | 456 |
| `json-csv` | 48,416 | 47,892 | 524 |
| `json-field` | 43,433 | 42,805 | 628 |
| `paste` | 34,619 | 34,232 | 387 |
| `csv-json` | 35,254 | 34,452 | 802 |

Run [the parser tests](../tests/command.test.dx) for the order of nested validations and [the reachability checks](../tests/commands/option-reachability.sh) for callback effects.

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
| `tests/fixtures/cli/repeat.dx` | 41,597 | 40,696 | 901 |
| `tests/fixtures/cli/utf8-decode.dx` | 37,895 | 37,086 | 809 |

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

## Constant i32 literals

The second table from `bench/byte-size.sh` measures [modules](byte-size.dx) with a single indexed read from an `array/literal i32/T` starting at 305,419,896.
Wasmtime checks every index in ascending and descending order and verifies that −1 and the length both trap.
Using an index supplied by the caller keeps the compiler from replacing the read with a constant.

| Elements | Fixed constructor in bytes | Selected module in bytes |
|---:|---:|---:|
| 6 | 86 | 86 |
| 7 | 92 | 90 |
| 4,096 | 24,631 | 16,451 |

Each of these constants costs one opcode and five signed immediate bytes.
A passive payload uses four little-endian bytes per element.
The first small segment costs 12 extra bytes, so six values tie and seven save two bytes.
The [emitter](../compiler/emit.dx) allows for wider length prefixes, the segment index and the change from an unsigned count to a signed constant.
It budgets for a new segment even if a matching payload already exists.
Uniform literals can use `array.new` without any payload.

## Generated WASI adapters

The [line counter](https://github.com/dialect-x/app/blob/main/app/line-count/main.dx) measures the generated adapters in a program that reads files and standard input.
Build its component and its core module from `app/line-count` in the [application checkout](https://github.com/dialect-x/app), then list each function with `dx size --functions`.
Add `--source-map` to a build of `adapter.dx` to include function names.

```sh
../../dx build --workspace ../.. --module adapter.dx --source-map -o "$work/named.wasm"
../../dx size --functions "$work/named.wasm"
```

On December 25, 2026, sizes in bytes before and after shortening the generated enum and flag conversions were:

| Measurement | `388e82d7` | `30ee6073` |
| --- | ---: | ---: |
| Component | 19,473 | 18,940 |
| Core module | 12,611 | 12,078 |
| Core module after Binaryen `-Oz` | 10,016 | 9,406 |
| Code in the named build | 8,607 | 8,032 |

The named build at `30ee6073` has 147 functions.

| Source | Functions | Bytes |
| --- | ---: | ---: |
| Generated types, `wit-type.dx` | 44 | 1,143 |
| Generated imports, `incoming.dx` | 10 | 680 |
| `std/utf8` | 18 | 1,723 |
| `std/text` | 14 | 1,123 |

The remaining code belongs to the program, export adapter, derived methods, compiler helpers and other library functions.
The build omits the generated helpers for lowering lists, tracking borrowed parameters and combining flags because the program never calls them.

### Shared chunk functions

The three WASI 0.2 examples use [`stream/chunk`](https://github.com/dialect-x/app/blob/main/vendor/stream/chunk.dx) for the loops that read and write chunks.
Replacing a loop in each program with the generic functions and their callbacks increased the core modules.

| Core module | Own loops | `stream/chunk` |
| --- | ---: | ---: |
| `line-count` | 12,078 | 12,612 |
| `web-echo` | 17,732 | 18,530 |
| `web-fetch` | 17,729 | 18,328 |

Both versions of the line counter took between 0.15 and 0.17 seconds in four runs over a 93-megabyte file.
The `web-echo` figures also include splitting writes, which its own loop avoided by reading smaller chunks.

At `fccf1a5a`, the [shared line counter](https://github.com/dialect-x/app/blob/main/app/line-counter/counter.dx) added 265 bytes to the WASI 0.2 core module compared with `196edd10`.
Each adapter reads its own stream and the shared code visits arguments without copying the path array.
The figures below use `dx build --target command` for the component and `dx build --module adapter.dx` for the core module without source maps or postprocessing.

| Line counter | Core module | Component |
| --- | ---: | ---: |
| WASI 0.2 at `196edd10` | 12,612 | 19,474 |
| WASI 0.2 with shared counter | 12,877 | 19,739 |
| WASI 0.3 with shared counter | 14,702 | 21,324 |

The generated [byte transfers](../tools/wit-binding.dx) copy eight bytes per loop iteration between canonical memory and a WasmGC byte array.
Compared with the single-byte loop at `d0a5b1f98`, this added 296 bytes to each line counter.
The WASI 0.2 component grew from 20,120 to 20,416 bytes and the WASI 0.3 component grew from 21,701 to 21,997 bytes.

To measure the tradeoff, run each component with Wasmtime 48 on a 32 MiB file containing 1,048,576 lines of 32 bytes each.
Check the line count after every run.
On an Apple M1, median wall time over 15 pairs with shuffled order fell from 84.5 to 77.7 ms for WASI 0.2 and from 85.6 to 76.8 ms for WASI 0.3.
These times include process startup after one warmup for each component.
Short payloads still use individual byte transfers.

### Counting line feeds

The shared [line counter](https://github.com/dialect-x/app/blob/main/app/line-counter/counter.dx) uses [`byte-array/count`](../std/byte-array.dx) to scan up to eight bytes per iteration.
Relative to `266b376f4`, this added 340 bytes to each component.
Using the same 32 MiB workload, warmup and 15 shuffled pairs on an Apple M1 with Wasmtime 48.0.11 gave the following medians.

| Component | Bytes before | Bytes after | Time before | Time after |
| --- | ---: | ---: | ---: | ---: |
| WASI 0.2 | 20,416 | 20,756 | 80.7 ms | 62.6 ms |
| WASI 0.3 | 21,997 | 22,337 | 80.8 ms | 61.5 ms |

The isolated count of 16,384 empty chunks took 0.071 ms, up from 0.058 ms.
For seven-byte chunks the same batch took 0.171 ms, down from 0.215 ms.
An unused import left the stripped 61-byte probe unchanged.

### Enum conversion

The adapters derive `hash/Hash` and use the hash of a case as its ordinal.
Enums with nine or more cases derive `enum/Values`, keep the resulting list after the first decode and index it by ordinal.
Smaller enums decode with a match because it takes fewer bytes.
Together, the functions that convert the 37 file error codes shrank from 653 to 101 bytes.

In a loop of 50 million round trips through a 37-case enum, two matches took 0.75 seconds and the shared list took 0.25 seconds.
Building a fresh list for each decode took 5.25 seconds.
Each figure is one Wasmtime 48 run on linux.local, including startup.

# Script startup and cached search

[Benchmarks](README.md) · [Documentation](../docs/index.md) · [Glossary](../docs/glossary.md)

## Warm command launches

Run `bench/warm-run.sh 15` to time cached execution, compiler hashing, running the Wasm directly and writing Wasm and WAT.
Use `--runs-only` to omit the build and engine comparisons.
On Linux ARM64 and Apple Silicon macOS use a current checkout with the [native build tools](../docs/guide/scripts.md#native-build-tools).
The report records the operating system, CPU and checksum program.
If `sha256sum` is unavailable the driver times `shasum -a 256` and checks its output.
Keep the same checksum program when comparing times.
The [dX driver](warm-run.dx) selects one compiler before warmup and gives each launcher its own temporary command cache.
Pass `--compiler FILE.wasm` or set `DX_COMPILER` to select a command explicitly.
The full run times an empty Wasmtime command separately from the application modules.
The JSON report includes first launches for streaming workloads, individual samples in measurement order and median times in milliseconds.
One untimed round warms each task and the driver reverses task order after every round.
Pass a second launcher after the sample count to alternate measurements on the same workload.
This keeps each checkout's standard library path from invalidating the other launcher's warm entries.
Paired runs launch both commands through `/usr/bin/env` to select their respective caches.
They start in the same temporary directory and use absolute paths to the same source files.
This prevents one launcher from skipping directory resolution just because it runs from its checkout.
Run ordinary scripts separately from `--grants` to isolate the cost of a preceding host build.
Use the paired measurements when comparing two launchers.
Every invocation must reproduce the expected output.
Build timings include reading the output file and exclude the byte comparison.
The driver clears each destination before starting its timer so an old artifact cannot satisfy a later check.
Treat stage times as independent observations because some of the work overlaps.

### Repeated library commands

The [session report](../docs/guide/session-report.md) reads three pinned packages from a restored project.
To compare launchers, give each a separate empty `DX_CACHE_DIR` and use the same absolute path to `receiver/main.dx`.
Leave `DX_COMPILER` unset and omit `--compiler` to exercise default selection.
Run the command with three usage updates on stdin, compare the complete CSV output and check the same entry.
Repeat twice to warm both caches.
Alternate launcher order over 21 more rounds and record wall time including process startup.

These measurements used Linux amd64 on a Ryzen 9 7950X3D with Wasmtime 48.0.11.
The baseline was `ec1c1dd22`.
The checkout had only the seed and the unpacked archive used its bundled reader.
Times are in milliseconds.

| Command | First before | First after | Median before | Median after |
| --- | ---: | ---: | ---: | ---: |
| Checkout run | 817 | 840 | 108.4 | 50.6 |
| Checkout check | 83 | 97 | 84.2 | 44.8 |
| Installed run | 103 | 122 | 101.0 | 37.3 |
| Installed check | 90 | 93 | 23.9 | 23.9 |

The first run includes recording inputs and the first checkout run builds the compiler.
Installed checks already reused verified input reports.
A [library command](../docs/spec/launcher.md#library-commands) can now reuse the module while verifying its inputs on every launch.

### Selecting a project compiler

The [library command cache](../docs/spec/launcher.md#library-commands) also works with `DX_COMPILER` or `--compiler`.
On Linux amd64 with a Ryzen 9 7950X3D and Wasmtime 48.0.11, compare a checkout at `08ac038cf` with this change.
Use the same standalone compiler in both checkouts and keep each dX cache separate.
Leave the native hosts uninstalled.

Create a project with `(library "view" (target view (command "read.dx")))` in `lib.dx`.
Export `(export/fn view [] i32/T 42)` from `value.dx` and print `(value/view)` with `std/cli` in `read.dx`.
Put `(fn go [] i32/T (let unused 3 4))` in a separate file for linting.
Run each command twice and then alternate the launchers for 11 more pairs.
Compare stdout, stderr and exit status on every pair.
Times include process startup and are in milliseconds.

| Command | First before | First after | Second after | Warm median before | Warm median after |
| --- | ---: | ---: | ---: | ---: | ---: |
| `dx run read.dx` | 109 | 131 | 211 | 108.9 | 42.6 |
| `dx lint FILE` | 207 | 240 | 117 | 221.2 | 127.5 |
| `dx lint --rule flow FILE` | 261 | 302 | 125 | 253.5 | 137.3 |

The first run records its inputs.
The first repeat builds the checkout reader on demand and later commands share it.
In a separate pair of runs, `tests/commands.sh --compiler FILE.wasm --timings lint` fell from 53.15 s to 38.44 s with identical output apart from timings.
Each group started with an empty dX cache.

### Building and running Outline

[Outline](https://github.com/dialect-x/app/tree/631061b7b80f10296dfdbdedf28783a904090569e27fa92bac81fd00a36a5dff/app/outline) reads dX source from stdin and lists the public declarations with their line numbers.
From `app/outline`, use `dx check --workspace ../.. .`, `dx run --workspace ../.. .` and `dx build --workspace ../.. . -o FILE.wasm`.
For a named command, replace the final `.` with `--target outline`.
Give each installed launcher its own empty dX cache and Wasmtime cache.
Use the default compiler and leave the native build host uninstalled.

The table gives median wall times in milliseconds on Linux amd64 with a Ryzen 9 7950X3D and Wasmtime 48.0.11.
The baseline for `.` was `7fef6b55b`.
After three untimed rounds, rotate the four launchers through all 24 orders on the same input.
Remove the previous Wasm before starting each build timer.
Check the output bytes after stopping the timer.

| Installed command | Warm check | Warm run | Warm build | Run then build after editing | Build then run after editing |
| --- | ---: | ---: | ---: | ---: | ---: |
| v0.37.0 by name | 33.3 | 44.7 | 112.2 | 282.0 | 278.5 |
| Previous `.` | 33.4 | 44.5 | 112.4 | 281.7 | 283.6 |
| Shared command by name | 33.6 | 44.8 | 40.3 | 212.5 | 210.8 |
| Shared command with `.` | 33.4 | 44.3 | 40.3 | 209.8 | 209.6 |

For the last two columns, change the separator in `main.dx` from `"\t"` to `"00"` through `"23"` and restore the modification time after every edit.
Run a check before each pair and exclude it from the pair time.
Use each order of the two commands for 12 edits.
All four launchers produced identical Wasm for each revision and the first run printed the new separator.

With `.`, building first after an edit took 140.9 ms including recording the verified inputs, up from 114.8 ms.
The next run took 68.8 ms, down from 169.2 ms.
Running first brought the following build down from 114.6 ms to 41.6 ms.
An invalid edit failed all three requests and left the last good output intact.
Changing the command path in `lib.dx` immediately selected the new entry.

For a Linux checkout with only the v0.37.0 seed, repeat the comparison with `main.dx` and `.` on both revisions.
Against `ff4ebe0a2`, the median of 24 warm runs with `.` fell from 136.0 to 74.3 ms and the median build fell from 133.8 to 70.9 ms.
Direct runs took 50.4 and 50.8 ms and direct builds took 47.3 and 47.2 ms.
After an edit, the first run with `.` took 199.8 ms including input verification, up from 161.9 ms.
The median time to run and then build across six edits fell from 298.9 to 271.0 ms.
When the manifest selected a different entry, only `.` followed the change.
The direct invocation kept using `main.dx`.

### Starting a service again

Compare the unpacked [v0.43.0 tools](https://github.com/dialect-x/dx/releases/tag/v0.43.0) and a package with [service command reuse](../docs/spec/launcher.md#library-commands).
Use the default compiler, no optional native hosts and a different empty `DX_CACHE_DIR` per package.
In one empty directory run `dx example greet demo`, `dx example catalog api` and `cp api/greet.dx loose.dx` once.
Time a new process on each invocation.
Alternate the order of the two packages and compare their output bytes each time.
Send `{"jsonrpc":"2.0","id":1,"method":"greet","params":{"name":"Ada"}}` followed by a newline on standard input for the JSON-RPC case.

The measurements used Linux amd64 on a Ryzen 9 7950X3D with Wasmtime 48.0.11.
The first service call with reuse includes creation of the new record.
The warm times are medians of the next 15 calls.
The comparison leaves the system's Wasmtime cache in place.

| Command | First v0.43.0 | First with reuse | Warm v0.43.0 | Warm with reuse |
| --- | ---: | ---: | ---: | ---: |
| `dx run demo/main.dx Ada` | 116 ms | 111 ms | 36 ms | 36 ms |
| `dx cli api/greet.dx greet --name Ada` | 107 ms | 123 ms | 104 ms | 35 ms |
| `dx cli loose.dx greet --name Ada` | 121 ms | 131 ms | 128 ms | 48 ms |
| `dx jsonrpc api/greet.dx` | 102 ms | 123 ms | 105 ms | 36 ms |

The [portable cache check](../tests/portable-cache.sh) counts compiler and reader invocations separately.
It changes the arguments and request IDs on repeated calls to check that the service still runs each time.

### Streaming selectors

Run `bench/warm-run.sh --streams 9` to include CSV column selection and JSON Lines field selection.
Each process reads 1,024 records from stdin and must print the expected output byte for byte.
The first run includes compiling and caching that script with the selected compiler.
The compiler and operating system caches may already be warm.
The report includes the compiled Wasm size and separate medians for the cached script and direct Wasmtime execution.

### Source scripts with host grants

Run `bench/warm-run.sh --runs-only --grants 9 [BASELINE]` with the [native build tools](../docs/guide/scripts.md#native-build-tools).
On ARM64 both launchers must support child processes.
This adds three runs to the ordinary warm comparison.
One lists a temporary directory containing a single file.
The other two capture the output of `/bin/echo` and read a granted variable through `/usr/bin/printenv`.
Each must print exactly `hello` followed by a newline.
Keep each launcher’s matching C sources and headers when comparing revisions.
On ARM64 run `bash tools/build-host.sh` in one checkout to compare prebuilt runners with temporary runners in the other.
Time the build separately and report its cost alongside the launch times.

### Reusing compiled guest code across script hosts

The embedded runner can reuse the same verified Wasm as an ordinary run.
On Linux a directory grant does not change the cached command for a loose script.
Use a fresh absolute `DX_CACHE_DIR` and block `node` on the second run to check reuse when the directory changes.
Use `tests/commands.sh --native directory files` to check access rights on the reused command.
Each invocation validates the engine features and passes fresh grants to the selected host.
Wasmtime 48.0.11 includes the executable’s modification time in its cache directory name.
A new timestamp per temporary executable prevented reuse across launches.
Giving the temporary runner the linked SDK library’s timestamp lets Wasmtime reuse compiled guest code.
The timestamp plays no role in validating dX sources or selecting the compiler.

## Installed CSV and JSON filters

At [`830c938f`](https://github.com/dialect-x/dx/commit/830c938f42a1ad31e087b6ef2da8431a47024e52cb51e83d44e77e8d6c3165a6), the [four filters](../docs/guide/installation.md#run-an-installed-example) and their shared modules ship as dX source.
The development archive was 3,164,747 bytes, up 9,137 bytes from v0.22.0.
The following sizes are separate default Wasm builds in bytes.

| Command | v0.22.0 | With file inputs, limits and staged output |
| --- | ---: | ---: |
| `csv-columns` | 39,335 | 51,647 |
| `csv-json` | 35,411 | 50,392 |
| `json-csv` | 55,492 | 70,329 |
| `json-patch` | 71,292 | 84,271 |

### Launch and edit times

The measurements used Wasmtime 48.0.11 on Linux x86-64 with an AMD Ryzen 9 7950X3D and CPUs 2 through 5.
Each measurement started a new launcher process in an unrelated directory.
Both versions used their own unpacked archives, standard libraries, matching application sources and separate absolute `DX_CACHE_DIR` directories.
Each case ran once to warm the cache, followed by 15 measured rounds in alternating version order.
Each run had to reproduce the entire CSV and leave stderr empty.

| Median time for `json-csv` | v0.22.0 | Development archive |
| --- | ---: | ---: |
| Run a warm source file | 17.55 ms | 17.84 ms |
| Run a warm installed example | Unavailable | 18.05 ms |
| Run after changing the source | 144.51 ms | 165.27 ms |

For the source cases, copy the [JSON converter](../examples/json-csv.dx) and its imports from the corresponding revision.
Pass the absolute script path to `dx run` followed by `id name`.
For the installed example, use `dx run --example json-csv id name`.
Send `{"id":9007199254740993,"name":null}` and a newline on stdin.
The second row must preserve the integer and end in a comma.
For each edit, change the empty string in the `Null` case of `scalar` to a fresh string such as `missing-01` before starting the timer.
Require that exact value in the second column.
These times include launching, checking inputs, compiling on a miss and running the filter.

### Streaming beyond the heap

Run the built filters with fixed [GC heap settings](heap.md#script-heap-sizing).
The limit bounds the WasmGC heap, while code, linear memory and the runtime need additional space.

```bash
dx build --example json-csv -o report.wasm
wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y \
  -O gc-heap-initial-size=4194304,gc-heap-reservation=4194304,gc-heap-reservation-for-growth=0,gc-heap-may-move=n \
  --dir . report.wasm -i chain.jsonl -o chain.csv id name amount
```

Each filter ran in a separate process with those settings.
The JSON input consisted of three arrays of 120,000 objects each with the middle array on stdin.
For zero-based row `i`, `id` started at 9007199254740993 and increased by one, `amount` was `i` followed by `.7000` and `place` was `east` on multiples of seven and `λ,🙂` elsewhere.
`json-patch --array` moved `/place` to `/name` and wrote 22,054,603 bytes of JSON Lines.
The command above produced 13,671,760 bytes identical to an independent Python CSV writer.
Appending an input whose second object lacked `name` left the existing report and its inode intact.

For the reverse direction, three CSV files of 140,000 records each used different column orders, embedded quotes, line breaks and multibyte text.
The middle file again came from stdin.
`csv-json` wrote 23,513,890 bytes of JSON objects.
`csv-columns -nid -nname -namount` wrote 14,693,890 bytes of JSON arrays.
Python’s `csv` and `json` readers confirmed every output record and both stream lengths.

## Editing several documents

Run `bench/extension.sh 12` with the [native build tools](../docs/guide/scripts.md#native-build-tools) to measure the [extension host](../docs/guide/wasm.md#embed-a-text-extension).
The [driver](extension.dx) launches the same host and module with one document per process or one `--stdio` session per batch.
A session with no documents measures startup, module compilation, interface checks and shutdown without instantiating the guest.

Each document repeats `α->β`, a zero byte and a line feed once or 2,048 times, then ends with its zero-based decimal index.
The expected output replaces each `->` with `→`.
The driver checks every byte, including the frame sizes and reply numbers.
It warms the driver separately, runs one untimed round and reverses the order each round.

The JSON report includes every sample.
[Measured capture](../.claude/skills/dx/references/commands/processes.md#measuring-one-invocation) times child launch through exit and output collection.
It excludes staging the input and comparing the output.
For separate invocations, each sample sums the elapsed times and takes the largest peak resident size.
A missing memory reading gives `null` for that sample.
The `usage` control starts the same executable without arguments so it exits before loading any Wasm.
If its peak overlaps the measured workload, repeat with a warm driver cache and check memory independently.

On Linux amd64 with a Ryzen 9 7950X3D, Wasmtime 48.0.11 and the 4,339-byte [extension](../examples/extension.dx) at `58d720f2d`, 12 rounds gave these medians.

| Documents | Separate processes | One session | Separate peak | Session peak |
| --- | ---: | ---: | ---: | ---: |
| None | — | 4.35 ms | — | 20.92 MiB |
| One short | 4.17 ms | 4.46 ms | 20.51 MiB | 21.37 MiB |
| 32 short | 134.15 ms | 4.83 ms | 21.89 MiB | 21.92 MiB |
| 32 long | 142.16 ms | 13.68 ms | 22.24 MiB | 21.86 MiB |

The separate command finished a single edit slightly sooner.
Sharing the compiled module cut the time for 32 documents by a factor of 28 for short inputs and 10 for long inputs.
Both batches peaked near 22 MiB in either mode.
The control stayed below 18 MiB.

The same 4,339-byte extension at `f42194437` gave these medians over 12 rounds on an Apple M1 with macOS 27.3, Apple Clang 21 and Wasmtime 48.0.11.

| Documents | Separate processes | One session | Separate peak | Session peak |
| --- | ---: | ---: | ---: | ---: |
| None | — | 8.06 ms | — | 14.17 MiB |
| One short | 7.92 ms | 8.23 ms | 14.19 MiB | 14.72 MiB |
| 32 short | 253.54 ms | 9.19 ms | 14.51 MiB | 14.69 MiB |
| 32 long | 264.06 ms | 20.08 ms | 14.66 MiB | 14.84 MiB |

The M1 spent almost as much time starting an empty session as it did processing 32 short documents in one session.
Reusing the compiled module cut the time for 32 documents by a factor of 28 for short inputs and 13 for long inputs.
The control peaked at 1.89 MiB.

## Cached repository search

Run the [dX benchmark](search.dx) from the repository root with the clock and process hosts installed.
Supply an absolute standalone compiler path in `DX_COMPILER` or use the pinned seed.

```sh
HOSTNAME="$HOSTNAME" ./dx run --allow-clock --allow-run "$PWD/dx" \
  --env PATH --env HOME --env HOSTNAME --env TMPDIR --env DX_CACHE_DIR \
  bench/search.dx "$PWD/dx" --compiler "${DX_COMPILER:-$PWD/lib/dx.wasm}"
```

The `single` and `repository` workloads list paths while `compiler-rows` and `repository-rows` print every matching line.
The benchmark warms each workload once and alternates the order over twelve rounds.
Each sample measures the complete `dx search` invocation through stdout capture.
A failed command, output over 16 MiB or any byte difference from the warmup stops the run.
The JSON report includes the host, compiler path, search arguments, output count, byte length, SHA-256 digest, median and individual timings in milliseconds.
Avoid changing repository contents during measurement.

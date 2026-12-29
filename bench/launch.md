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

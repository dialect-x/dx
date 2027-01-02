# Compiler and script heap sizes

[Benchmarks](README.md) · [Documentation](../docs/index.md) · [Glossary](../docs/glossary.md)

## Compiler heap sizing

The compiler and its pipeline tests load enough of the same graph to make garbage collection a major cost.
The launcher normally starts the Wasmtime compiler with a 128 MiB GC heap for one-shot queries, test listings and test execution.
Listing batches use 512 MiB when at least 1 GiB is available per worker.
For more than 16 misses with multiple workers, the launcher warms the batch setting once and applies it to individual suites with smaller heaps too.
Each listing still records the heap chosen for a focused build of that suite.
If more than 16 suites need preparation after verification, parallel workers with the same memory allowance also use the 512 MiB setting for loose and library builds.
This lets the compiler reuse the Wasmtime cache entry from discovery even for a small entry with many imports.
Larger checkout compiler heaps still take precedence.
For a project entry of at least 32 KiB on a host with at least 1 GiB of available memory, the [standalone helper](../tools/standalone.mjs) uses 256 MiB for checks, inspections and builds.
A single setting lets Wasmtime reuse compiled code across these operations.
The direct shell path for simple inspections can match the larger heap on Linux.
It reads at most 32 KiB from the entry and checks host memory and the visible cgroup limits.
It keeps 128 MiB on constrained hosts and when the required information is unavailable.
A direct inspection and a helper query can then populate separate Wasmtime cache entries.
Small `check --stdio` sessions start with 64 MiB.
On Linux hosts eligible for the 1.5 GiB bootstrap heap they use 128 MiB to reuse Wasmtime’s compiled code across one-shot and resident project queries.
A long session can then retain more memory between edits.
The same 32 KiB input and 1 GiB memory thresholds raise the session heap to 256 MiB.
Either the saved entry or the first request can meet the size threshold.
This leaves room for a checked graph and its next revision at the cost of a larger possible resident set.
When querying this checkout’s compiler, it normally starts with 256 MiB for ordinary sources and uses the bootstrap heap for compiler test suites and bootstrap entries.
Evaluation sessions and ordinary batch workers start with 32 MiB.
For a project entry, `build --stdio` starts with 128 MiB or 256 MiB when the saved entry is at least 32 KiB.
It falls back to 32 MiB if less than 1 GiB of memory is available.
A matching heap lets Wasmtime reuse the compiled engine after a project check.
A resident builder can then retain more memory between edits and a switch to a different heap can require a separate warmup.
When a regular `.test.dx` file outside the launcher’s compiler directory is at least 64 KiB, all ordinary test files in that invocation share the 256 MiB project heap.
A symlink to a file does not trigger the larger heap.
Documentation examples and the checkout reader that collects them share the ordinary test heap.
Test listings, execution and the reader use 32 MiB when the system reports less than 1 GiB of available memory per requested worker.
The bootstrap heap starts at 512 MiB.
On Linux it starts at 1.5 GiB when at least 32 GiB is available and every visible cgroup allows unlimited memory.
Any visible `memory.high` or `memory.max` limit or an unreadable controller keeps the smaller setting.
On the 1.5 GiB tier a checkout command identical to its seed can share the bootstrap heap for saved checks and builds below 32 KiB.
This saves a cold compilation in Wasmtime but can increase peak memory when a small entry imports a large project.
The next command that needs a different heap can still incur a compilation.
Compiling or listing this checkout’s saved compiler suites uses the bootstrap heap, capped at 512 MiB when the runner has less than 1 GiB per requested worker.
The test runner uses the same bootstrap heap for `dx test --stdin-file compiler/NAME.test.dx` when at least 1 GiB is available per requested worker.
Below that threshold the runner keeps the ordinary 32 MiB worker setting for unsaved tests.
The direct Linux launcher for unsaved listings follows the inspection thresholds and keeps 128 MiB if memory is low or cgroup limits are present or unknown.
Builds, checks and sessions on this checkout’s `compiler/lookup.dx` and `compiler/adapter.dx` share the bootstrap heap.
On macOS the launcher selects 512 MiB for these two entries and for `.test.dx` files in the same compiler directory.
It checks the parent directory by identity, so a user project with its own `compiler` directory keeps the ordinary heap.
On an M1 this cut the median command build from 3.18 s to 0.94 s and raised peak resident memory from 312 MiB to 568 MiB.
The adapter build fell from 3.72 s to 0.70 s with a rise from 312 MiB to 490 MiB.
These are medians over four alternating pairs with a warm Wasmtime cache and a fresh dX cache for each build.

The [effect mutation checks](../verify/effect-mutation.sh) build a complete compiler for each distinct edit with the 512 MiB heap from [the bootstrap script](../tools/bootstrap.sh).
On Linux amd64 at `e15c512c9` with Wasmtime 48.0.11 and a warm engine cache, building the compiler with row substitution disabled took a median 16.56 s at 256 MiB over three runs and 1.56 s at 512 MiB over five runs.
Median peak resident memory per build rose from 304 MiB to 560 MiB.
Every build produced identical Wasm.
Use `verify/effect.sh --mutate --jobs 1` to limit concurrent builds on smaller machines.

The [bootstrap test](../tests/bootstrap-command.sh) runs three models with an empty compiler edit cache and then damages two entries and repeats the checks.
On the same host the first pass fell from 79.5 s to 11.5 s and the repair pass from 32.5 s to 4.8 s.
Both runs of the script made 285 Wasmtime calls and produced the same reports and compiler bytes.

With Wasmtime 48.0.11 and the same compiler selected through `DX_COMPILER`, `./dx test --jobs 3 compiler` ran 2,575 tests on the M1 in 54.88 s with 128 MiB, 19.98 s with 256 MiB and 15.96 s with 512 MiB.
Each time is the median of three runs with a warm engine and a fresh dX cache.
Repeats with verified test tables took about 5 s at all three settings.
The largest process grew from 312 MiB to 568 MiB with the bootstrap heap.
A separate sample of the three workers and their launcher showed a combined peak of 763 MiB with 128 MiB, 963 MiB with 256 MiB and 1,337 MiB with 512 MiB.
These sums of resident sizes can count shared memory more than once.

For a single saved compiler test, the macOS launcher builds the wrapper and reporter with the same heap as the suite.
This lets Wasmtime reuse the compiled command when preparing the test table.
With both caches empty, `./dx test --filter 'binding provenance' compiler/pipeline.test.dx` fell from 6.10 s to 4.10 s across four alternating pairs.

On hosts eligible for the 1.5 GiB setting, `check --stdio` and `build --stdio` also use it for a saved regular file of at least 64 KiB in this checkout’s compiler directory.
This can save an engine warmup after a compiler rebuild, while switching from a smaller session can require another warmup.
On the same tier a native `dx test --stdio` session for a regular `.test.dx` file of at least 64 KiB uses the bootstrap heap when it has a nonempty filter.
This applies to installed tools as well as a checkout.
Outside the compiler directory, unfiltered sessions and single runs for files that large keep 512 MiB when at least 4 GiB is available and the visible cgroups are unlimited.
Each active session can retain the full heap across edits.
Compare startup and the first edit after both a fresh save and a restore.
Record peak resident memory and the slowest later edits because a larger heap can lengthen individual pauses.
With at least 1 GiB available, other one-shot checks and inspection queries in the same compiler directory can share it too.
This includes source overlays and stdin with an explicit `--workspace compiler`.
Wasmtime caches each initial heap size separately, so a subsequent compiler test can reuse the code compiled for the inspection.
These settings apply to the compiler process and leave the application's runtime configuration unchanged.

To measure a checkout edit, change one diagnostic and time a check followed by a filtered compiler test in the same private Wasmtime cache.
Start each comparison with a fresh cache so the previous build cannot mask compiler startup.
The `--large` and `--position` edit benchmarks use a temporary checkout with ordinary session and one-shot settings.
The edit-query benchmark explicitly selects the bootstrap heap for both resident and fresh compiler sessions.
When comparing settings, record the host, Wasmtime version, worker count, peak resident memory and median elapsed time.
Measure pipeline suite compilation separately from test execution.

Use the same trusted command for every size and bypass the test cache when measuring heap changes.
Repeat with the sizes reversed to check sensitivity to host load and engine caches.

```sh
(
  set -eC
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  for mib in 128 256 512
  do
    time wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y \
      -O "gc-heap-initial-size=$((mib * 1024 * 1024))" \
      --dir compiler::. --dir std::std lib/dx.wasm \
      --std-preopen --entry pipeline.test.dx tests > "$work/$mib.wasm"
  done
  cmp "$work/128.wasm" "$work/256.wasm"
  cmp "$work/256.wasm" "$work/512.wasm"
)
```

## Reviewing a long observation history

The [dependency reporter](../compiler/dependency-report.dx) starts with a 4 MiB Wasmtime GC heap for all its queries.
The [age check](../docs/spec/dependencies.md#checking-the-age-of-git-pins) streams the history and keeps the earliest timestamp only for each changed pin.
The launcher uses temporary disk space proportional to the combined size of the inputs.
Check memory and elapsed time together because a small heap can spend more time collecting short-lived JSON objects.

In a checkout, set `checkout=$PWD` before following the [shipping example](../docs/guide/package-updates.md#try-a-consumer-waiting-period) through the waiting period.
For a 499-byte first record, run the example with `GIT_DEFAULT_HASH=sha256` exported before creating the repository.
Stay in the shop directory with the proposed lock in `../review/candidate.lock`.
The [generator](pin-history.dx) keeps the original observation first and changes the revision of both pins in each remaining record.
These synthetic records are only for benchmarking.
Keep them in the disposable example directory.

```sh
(
  set -euCo pipefail
  sample=$(mktemp -d "$lab/observations-XXXXXXXX")
  export DX_CACHE_DIR="$sample/cache"
  dx run "$checkout/bench/pin-history.dx" "$second" < ../review/observations > "$sample/rows"
  test "$(wc -l < "$sample/rows")" -eq 65537
  for n in 1 4097 65537; do
    head -n "$n" "$sample/rows" > "$sample/$n"
    time dx deps --json --compare-lock ../review/dx.lock --candidate ../review/candidate.lock --min-age 48h \
      --as-of 2026-12-30T12:00:00Z --observations "$sample/$n" > "$sample/report-$n"
    cmp "$sample/report-$n" ../review/proposal
  done
)
```

To compare heaps, use two fresh copies of the same tool archive.
Remove `-O gc-heap-initial-size=4194304` from `run_dependency_report` in one copy.
Give each copy a private dX cache, warm both commands and alternate execution order.
Run the memory measurement separately and compare each report with the same proposal.

On Linux amd64 with Wasmtime 48.0.11 and a Ryzen 9 7950X3D, the following medians use one CPU and a fresh Wasmtime cache warmed before sampling.
The measurements used an already installed candidate and omitted `--candidate`.
The large history occupied 32,702,963 bytes.

| Records | Pairs | Default (ms) | 4 MiB (ms) | Default peak RSS (MiB) | 4 MiB peak RSS (MiB) |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 24 | 14.4 | 14.1 | 21.7 | 21.8 |
| 4,097 | 24 | 81.5 | 44.2 | 21.7 | 25.8 |
| 65,537 | 6 | 1,090.1 | 482.3 | 21.8 | 25.6 |

On a different CPU core with an existing Wasmtime cache, the single record took 14.6 and 17.3 ms over 16 pairs.
The large history took 1,151 and 765 ms over ten pairs.
The improvement was consistent for large histories only.

## Compiler startup on macOS

On macOS the shell launcher, bootstrap and distribution scripts pass `-C native-unwind-info=n` to Wasmtime for compiler work.
This includes the launcher's target, dependency and component readers.
The [effect models](../verify/effect.sh) use the same setting for the compiler and the dX tools that generate requests, check replies and prepare replays.
The programs under test still run with the usual `wasmtime wast` options.
On the M1, `sample` showed time in `__deregister_frame` after the compiler returned.
A guest-only profile ends before this work.

The [Wasmtime option](https://docs.wasmtime.dev/api/wasmtime/struct.Config.html#method.native_unwind_info) affects the native tables a system profiler can use while walking through Wasm.
Wasmtime still reports Wasm frames.
To collect a native profile through the compiler's Wasm frames, invoke the compiler directly with Wasmtime's default setting.
The launcher leaves the guest settings for `dx run` and test execution unchanged.

On an Apple M1 running macOS 27.3 with Wasmtime 48.0.11, two checkouts used the same explicit compiler and the same source directory.
Each had a separate warm Wasmtime cache.
The table shows medians over 18 pairs with alternating order and a fresh dX cache for each command.

| Command | Default | Without native unwind tables | Time saved |
| --- | ---: | ---: | ---: |
| Check a small command | 155 ms | 104 ms | 33% |
| Build the command | 191 ms | 140 ms | 27% |
| Query a function's type | 112 ms | 60 ms | 46% |
| Build a graph of 256 modules | 190 ms | 138 ms | 27% |
| Run a one-case test file | 711 ms | 504 ms | 29% |

Checks, script launches and tests that reused verified dX results changed by at most 0.5%.
In eight more alternating pairs a first check with empty Wasmtime and dX caches took 1.90 s and 1.84 s respectively.
The next check with a fresh dX cache took 138 ms and 86 ms.
A verified repeat took about 21 ms with either setting.

## Script heap sizing

Plain source scripts launched with `dx run` start with an 8 MiB Wasmtime GC heap.
This reduces collections while the working set grows and still allows the heap to expand.
The compiler and the native host for granted scripts have separate settings.
Wasmtime caches compiled code separately for each initial heap size, so warm each launcher before comparing repeated runs.

Run `bench/warm-run.sh --compiler FILE.wasm --runs-only --streams 9` in each checkout to check small commands and streaming workloads.
To retain 15,000 inputs, run the following in Bash from [dialect-x/app](https://github.com/dialect-x/app) with the same `DX_COMPILER` on each revision.
Use separate caches, alternate launcher order between trials and compare elapsed time and peak resident memory after warmup.

```bash
set -o pipefail
time seq 0 29999 | dx run app/median.dx 15000 | cmp - <(seq 7499 22499)
```

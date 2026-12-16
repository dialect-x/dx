# WasmGC performance baseline

Run `node bench/run.mjs > /tmp/dx-bench.json` from the repository root.
The runner uses the MoonBit compiler from the current checkout, works in a temporary directory and writes JSON after the measurements pass their correctness checks.
The report includes raw wall-clock samples in milliseconds, their median, tool versions, CPU, kernel, binary sizes and SHA-256 hashes.

## Expression evaluation

Run `node bench/eval.mjs` with a current standalone compiler.
Repeat with `node bench/eval.mjs --timeout 100` to include the per-call deadline in both modes.
Alternate runs on the same host to account for load and engine cache variation.
Set `DX_COMPILER` to its absolute path to skip checkout rebuild checks.
The benchmark checks 12 different expressions in separate launcher processes and runs 251 in one resident session starting with those same expressions.
It reports the mean fresh process time including shutdown, the first resident reply including startup and the mean and 95th percentile of the 250 subsequent round trips.
The engine may cache compiler code between processes.

## Stored prefix lookup

Run `node bench/prefix.mjs` from the repository root.
The [Wasm workload](prefix.dx) compares a linear scan with a compressed radix trie for the longest stored prefix of each request.
It prepares numbered routes and a shared fallback before timing.
Each batch includes 4,096 requests split equally between exact keys, longer paths, fallback matches and misses.
The runner checks the sum of matched lengths against an independent calculation.
It alternates the lookup order, discards four warmup rounds and reports medians over nine rounds.
Construction time covers the trie alone and stays separate from both lookup timers.
Include construction cost when evaluating a short-lived command and use representative key distributions before choosing an index.

## Workloads

| Workload | Timed interval |
|---|---|
| Small module | Compile two functions that return 42 through a private helper. |
| Generic collection | Compile the [map client](map.dx), including its bundled dX dependencies. |
| Import graph | Compile 256 supplied source modules. Each imports its predecessor and shares a dependency on the first module. The root computes 256. |
| Map execution | Insert, replace, look up and remove 4,096 distinct three-code-unit text keys. Each phase has its own timer and runs its loop inside Wasm. Each round starts with a fresh map. Insertion includes table growth. Keys are prepared once and lookups sum the values. |

Compilation timing includes the MoonBit CLI process, WAT emission, assembly and reading the Wasm binary.
Each output is instantiated and exercised after the timer stops.
The runner checks byte reproducibility across rounds.
Map timings measure execution inside Wasm.

Each workload has ten warmup rounds and nine measured rounds.
Compare results on the same machine under similar load.

## Host-access bounds

Run `node bench/effect.mjs` with a self-hosted compiler that supports `:effects []`.
Set `DX_COMPILER` to compare compiler builds.
The benchmark checks one cycle of 500 functions with zero, one or all functions annotated.
The `choices` case passes a conditional callback through 500 immutable bindings.
Each step chooses between two references to the previous binding, so the checker should keep just two distinct targets.
The `ignored` case calls one local helper 500 times through a chain of 500 aliases.
Each call passes a fresh lambda that would read from the host.
The checker must reject a helper that invokes it and accept the edited helper that ignores it.
Reusing the proof for the same binding and parameter slot avoids walking the chain again at each call.
The `fields` case swaps two callbacks through 500 record constructions using reversed named fields.
The `nested` case repeats the same swaps with each callback inside its own immutable record.
Compare these medians to see how much the extra field traversal costs.
Each step reads both fields of the previous record.
The final record passes to a helper that calls the selected field.
The checker should reuse the targets stored with each binding.
Even the safe version stores a host import in the unselected field.

Before timing, the benchmark makes the import reachable through the cycle, a conditional branch or the selected field.
It checks the expected diagnostic for each bounded case and restores the safe program.
Each timed request changes an integer literal to avoid measuring an unchanged-file cache hit.
The report gives nine warm `check --stdio` samples per case and their medians in milliseconds.
The order rotates between rounds.
Outside the timed interval, the benchmark builds a text editing command with and without the bound and requires byte-identical output.

All annotated roots in the same cycle reach the same functions.
Checking every root should take time comparable to checking one root.
If the gap grows with graph size, check that `compiler/effect.dx` shares successful visits within one pass and clears them after an edit.

## Repeated call positions

Run `node bench/call-positions.mjs 7` from the repository root.
For a paired comparison, pass the path to an earlier WasmGC compiler artifact as the second argument.
Save the `artifacts_path` output file from `moon run src/cmd/dx --target wasm-gc --build-only --quiet` before editing the compiler.

The benchmark copies both artifacts into one temporary directory, alternates invocation order and excludes one warmup per compiler at each size.
Each timed `moonrun` invocation requests `--command-inputs`, including WAT with source markers, input tracking and JSON serialization.
The benchmark checks each call’s line and column and compares the complete replies byte for byte outside the timer.

Seven measured samples per compiler and size on Linux x86-64, Intel Core i9-9980HK, CPU affinity fixed to one logical CPU, Node 26.15.0 and Moon 0.1.20261207 gave these medians.

| Calls in one body | From the first token (ms) | From the previous match (ms) |
| ---: | ---: | ---: |
| 500 | 174.3 | 172.2 |
| 2,000 | 343.6 | 336.6 |
| 8,000 | 611.0 | 573.7 |
| 16,000 | 991.9 | 849.5 |

For adjacent calls to the same name, starting at the first token required one more comparison per call.
The reader now keeps a cursor per name within each function.
Adjacent calls take one comparison each.
Nested calls can finish in reverse order, so lookup also checks nearby earlier tokens.
Arbitrary jumps can still scan the entire group.
Token identity decides the match.

The 16,000-call case improved by 14%.
Small differences at 500 calls overlap run-to-run variation.
Ordinary checks skip instruction positions.
A separate seven-sample comparison on the 8,000-call file measured 374 ms before and 376 ms after for `--check-file`.
Cached launches bypass the changed lookup.
A separate `node bench/warm-run.mjs --runs-only 7` run with normal CPU affinity measured 90.4 ms for hello and 107.0 ms for completion, still above the 50 ms goal.

## Source checking

On the Wasm recovery client `tools/wasm-to-dx.dx`, the median elapsed time was 694 ms for checking and 761 ms for WAT compilation.
Both commands used `moon run src/cmd/dx --`, followed by `--check-file` or `--file` and the client path, with stdout redirected to `/dev/null`.
The comparison alternated command order, discarded two warmups per command and timed nine runs each.
It includes CLI startup and source loading.
The ordinary compiler emitted 1,524,366 bytes of WAT.
Its output matched the pre-change file byte for byte.

## Historical self-hosted reference run

The [recorded run](baseline.json) used Intel(R) Core(TM) i9-9980HK CPU @ 2.40GHz, Linux 7.3.8-1-cachyos, Node v26.14.0, MoonBit CLI 0.1.20261207 and wasm-opt 125.
These are medians for this machine.

| Workload | Median (ms) | Emitted Wasm (bytes) |
|---|---:|---:|
| Compiler rebuild | 494.016 | 125,691 |
| Small module | 0.160 | 53 |
| Generic collection | 4.860 | 1,926 |
| Import graph | 9.697 | 5,051 |
| Map insert | 0.366 | — |
| Map replace | 0.139 | — |
| Map lookup | 0.187 | — |
| Map remove | 0.122 | — |

## Import resolver comparison

The self-hosted resolver switched its loaded-name table from `SourceModules` to `(map/T unit/T)`.
The [before](baseline.json) and [after](resolver-map.json) reports used the same harness, host and tool versions.
Every sample rebuilt to a fixed point within its own revision.

| Measurement | Before | After |
|---|---:|---:|
| Compiler Wasm size | 125,691 bytes | 125,641 bytes |
| Median compiler rebuild | 494.016 ms | 494.933 ms |
| Median 256-module compilation | 9.697 ms | 10.699 ms |
| 256-module sample range | 8.170–12.619 ms | 8.138–13.214 ms |

All three client binaries matched byte for byte across revisions.
The compiler shrank by 50 bytes.
The graph median rose by about 1 ms in this run pair.
The overlapping samples and variation in map timings even for identical client bytes leave the timing effect uncertain.

## Editing one imported function

Run `node bench/edit-command.mjs` to compare the current launcher with and without a saved command record.
The command imports a chain of 64 source files and prints its result through `std/cli`.
The leaf returns an i32 literal.
Each edit changes only that literal.
Every measured pair must produce identical WAT.
Times below are local medians in milliseconds over ten paired edits after two warmups.

| Measurement | Fresh or previous | With reuse |
| --- | ---: | ---: |
| Compile inside one MoonBit process | 45 | 32 |
| Run `./dx build --format wat` with the WasmGC compiler | 338 | 330 |
| Run the previous launcher and the current launcher on the same edits | 586 | 332 |

The command measurements include startup, compiler lookup, cache validation and writing the WAT file.
They used fixed CPU affinity and alternating measurement order.
The previous launcher used a linear-memory Wasm compiler and reused whole-command WAT only.
The second row isolates generic-check reuse with the current compiler target.
A second same-target comparison measured 370 ms fresh and 324 ms with reuse.
Process startup and CPU scheduling contribute to the variation.

An earlier profile of the unoptimized edit path measured 24 ms parsing, 88 ms loading and resolving imports, 305 ms processing declarations and checking and 11 ms emitting WAT.
Symbolic generic checks and their setup accounted for 267 ms within the checking interval.
These internal measurements exclude process startup and assembly.

## Wasm source recovery

Run `node bench/recover.mjs` to recover 600 exported functions with one reader instance.
Each sample includes binary decoding, source emission and taking the final text snapshot.
Assembly, reader compilation and copying the result back into JavaScript take place outside the timer.
The benchmark checks the complete generated source and reports its digest and byte count alongside 45 samples after 40 warmups.

On the initial builder migration, the old and new readers both emitted 45,759 bytes from 15,704 bytes of Wasm.
Alternating readers on one CPU core gave medians of 1.80 and 1.78 ms on Node 26.14.0 across 44 measured calls per reader.
Treat the warmed throughput as comparable on this workload.

## Parsed source reuse

Run `moon bench src/session-bench_wbtest.mbt --target wasm-gc` to compare two edits at the leaf of a 64-module import chain.
Both cases keep generic checks warm.
One reparses all reachable source, while the other also retains matching parsed forms and their diagnostic locations.
Each timed call compiles the command in process and checks the full WAT against a fresh build for that revision.
On the initial run the means were 16.30 ms with reparsing and 11.88 ms with parsed source reuse.
The timer excludes CLI startup and file I/O.

## Editor check latency

Run `node bench/check-session.mjs --wasm` to edit a temporary copy of `tools/wasm-to-dx.dx`.
After three warmups it measures ten valid body edits, five invalid edits and a repeat of each check.
Each edit compares the entire session response with a fresh check, including the diagnostic location.
An initial local run measured warm medians of 246 ms for valid edits, 133 ms for invalid edits and 0.43 ms for unchanged checks.
Stage timings pointed to the function body pass as the largest cost.
Rerun locally before comparing changes.

With concrete body reuse, a later stdio run measured 22.3 ms for valid edits, 19.7 ms for invalid edits and 0.26 ms for unchanged checks.
To control for load, a separate comparison alternated two release compiler instances in one process with the same input in memory.
After six warmups, the medians for 20 valid edits fell from 165.8 ms to 39.8 ms and for ten invalid edits from 134.8 ms to 18.5 ms.
Both builds returned identical diagnostics.
The paired run used Linux x86-64, an Intel i9-9980HK, Node 26.15.0 and Moon 0.1.20261207.
These edits leave the specialization queue unchanged.
Dependency edits still use the full concrete pass.

Run `node bench/rename.mjs ADAPTER.wasm [OTHER.wasm]` from the repository root to measure local rename previews.
The benchmark checks the full output against explicit edits in a small tool and a compiler module.
It reports the first request and the median of six further requests in milliseconds.
Each request uses a fresh replacement name on the same snapshot to avoid answer cache hits.
Passing two adapters alternates their order between requests.

Add `--large` to `node bench/type-query.mjs --adapter ADAPTER.wasm` to query `compiler/position.dx` and its dependencies.
Add `--check` to start with whole-program validation and time the first cursor move separately.
Compare the combined cost of checking and moving the cursor as well as each phase.
Compare the initial visit separately from previously unseen positions in the same snapshot.
The first operation includes module startup, source transfer and checking.
The unseen positions bypass the reply cache while reusing the checked graph.
Repeated visits measure the reply cache itself.

Run `node bench/type-query.mjs` to measure three distinct local type queries in `tools/find-files.dx`.
The first request includes startup.
The next two first visits run the checker in the open session.
After two rounds, the benchmark reports medians for 15 revisits and 15 immediate repeats.
It also queries 14 previously unseen columns in two identifiers to measure uncached positions in the warm checker.
It checks every returned type.
Add `--offsets` to address the same tokens by their zero-based UTF-16 offsets with the self-hosted compiler or adapter.
This also compares the total latency of the 14 individual requests with the median latency of a single batch.
Each batch rotates the same positions to avoid reusing a cached reply and checks all answers in request order.

Run `node bench/type-query.mjs --adapter ADAPTER.wasm` for the same requests against an in-memory compiler built from `compiler/adapter.dx`.
The first request includes reading the adapter and packing the tool and standard library sources.
Unseen positions reuse the checked graph and its source reports after a successful check or lookup.
Repeated requests measure the snapshot reply cache.

The warm checker reuses imported generic body checks when the existing dependency and source checks succeed.
Entry-file generic bodies still run symbolically so their local types remain visible.
In a local comparison of two release compiler instances, alternating which ran first, the median of 44 direct `type_at` calls per instance fell from 35.0 ms to 26.2 ms.
This comparison bypassed the editor position cache.
Timing varies with concurrent builds.

With a single cached position, rotating through those three positions took a median 46.72 ms per revisit during a local runtime suite run.
With a bounded cache of 64 positions, revisits during another runtime suite run took 0.41 ms.
Treat these as illustrative timings under concurrent load.
These older timings measure reply reuse alone.
A changed entry or imported file invalidates both the replies and the checked graph.

Run `node bench/query-session.mjs` with `DX_COMPILER` pointing to a standalone command to measure unchanged queries on `app/json-total.dx`.
The first check includes process startup.
The benchmark verifies each answer during ten mixed rounds and reports first visits separately from revisit medians.
In one local comparison, median check, type, definition and effects times fell from 26.1, 28.4, 28.6 and 156.9 ms to 1.38, 1.41, 1.42 and 1.45 ms respectively.
The first effects request still checked the program and took 167 ms with reuse enabled.
Every revisit verified file contents including standard library sources.

Run `node bench/check-session.mjs` to compare `./dx check --stdio` with one-shot `./dx check` on a 64-module chain.
It alternates invocation order, edits a leaf on disk and checks both valid and invalid revisions.
Set `DX_COMPILER` to the candidate command and optionally set `DX_BASELINE` to a previous command to measure both sessions on identical revisions.
Both sessions must agree with the candidate’s one-shot diagnostics.
For example, compare a leaf edit with the default workload and an entry edit with `--payments`.

In one paired run against `2408857`, reusing unchanged syntax reduced median valid edit time from 176.4 to 24.6 ms on payments and from 48.9 to 9.6 ms on the import chain.
Invalid edits took 13.1 and 14.3 ms respectively, down from 175.8 and 63.8 ms.
These local timings exclude startup and vary with machine load.

After three warmup edits, the initial medians across 15 edits were 11.7 ms for the session and 226.9 ms for the one-shot command.
The first session check took 559 ms with a built checker artifact.
Session timing includes sending the request and reading its complete reply.
One-shot timing includes process startup.

The benchmark repeats each session request before the next edit.
On a local run with the runtime suite active, the median of ten unchanged requests fell from 14.7 ms to 0.84 ms after reusing the last successful result.
The 15 edited requests measured 15.4 ms before and 17.4 ms after.
These timings include file reads and the JSON reply.
A changed file still invokes the compiler.

The checker benchmark validates the complete diagnostic against the one-shot command after each edit.
Its `valid_edit` and `invalid_edit` fields separate the two workloads.
The first request includes startup with the current compiler build state.

Run `node bench/check-session.mjs --payments` to edit the payment amount expression in a temporary copy of `app/json-total.dx`.
The entry includes derived decoders and calls a generic fold.
A valid edit adds an integer to the amount and an invalid edit replaces the expression with a boolean.
The default workload edits a leaf in a chain of 64 modules.

The following local medians in milliseconds include I/O and the complete stdio reply.
Both runs compared every check and repeat with the one-shot CLI.
The last two columns compare repeating an invalid revision before and after retaining the last diagnostic.

| Workload | Valid edit | Invalid edit | Valid repeat | Invalid repeat before | Invalid repeat after |
|---|---:|---:|---:|---:|---:|
| Payment totals | 70.5 | 71.7 | 0.31 | 68.73 | 0.55 |
| Import chain | 36.1 | 33.7 | 1.46 | 10.86 | 1.45 |

These are separate runs on one machine.
Reusing a diagnostic saves work on identical inputs only.
At this stage changed payment expressions still exceeded the 50 ms goal.
Compare `invalid_edit.session_ms` and `unchanged_invalid_ms` separately.

### Analysis snapshots

Run `node bench/query-session.mjs FILE` with `DX_COMPILER` pointing to a standalone compiler.
It requests `calls --bindings` over `check --stdio` and checks the result against three independent CLI runs.
The first resident request includes startup.
The warm median covers ten unchanged round trips including input validation and receipt of the complete JSON line.

| Entry | S-expression bytes | Fresh CLI median | First resident | Warm median |
| --- | ---: | ---: | ---: | ---: |
| `app/json-total.dx` | 1,984 | 763 ms | 811 ms | 3.2 ms |
| `compiler/call-site.dx` | 7,140 | 4,919 ms | 4,239 ms | 4.1 ms |

These local samples used an Intel Core i9-9980HK with Node 26.15.0 and Wasmtime 48.0.11.
They measure unchanged inputs only.
An edit invalidates the checked graph and its replies.

### Flow rules

Build [check-flow](../pkg/check-flow.dx) once and compare one run with two separate runs using `--rule unit` and `--rule encoding`.
Use the same `dx calls --bindings` snapshot for all runs and compare the combined output byte for byte with the two individual reports in that order.
Alternate execution order and exclude the first warmup pair.

A local run with 200 copies of the [dual annotation test](../pkg/flow-lint.test.dx) entry function used a 62,477-byte snapshot with 800 calls.
Each copy called the same three shared declarations.
The output contained 400 unit warnings and 200 repeated encodings.
Across 11 measured pairs the median was 363 ms for the two processes together and 207 ms for one combined process.
These Wasmtime CLI timings include process startup, loading sources, validating the snapshot, indexing, tracing and printing.
They exclude compiler and snapshot generation time.

### Edits that preserve generic specializations

In an instrumented release checker, changing the payment amount inside `array/fold` took about 9.5 ms through declaration and trait preparation and 18.5 ms in concrete body checking.
A change confined to an independent scalar helper in the same file took about 10 ms overall.
The fold caused the checker to enqueue a generic function, which previously prevented reuse of the concrete body checks.

The checker now compares the ordered list of specializations added by each edited function, including structural type arguments.
When a list differs, it retries the full body pass against the same loaded source.
This preserves the order in which bodies can report errors.
Edits to explicitly typed functions in imported files use the same rule.

For a paired comparison, two release WasmGC compiler instances in one Node process checked the same payment revisions from memory.
The order alternated after each edit.
After 12 warmups, all replies agreed across 32 valid and 16 invalid changes.
Valid edit medians fell from 26.86 to 10.28 ms and invalid ones from 19.13 to 9.72 ms.
These timings exclude filesystem and stdio overhead.

The final stdio runs included file reads and checked each response against a fresh CLI invocation.
Median times in milliseconds on the same machine were as follows.

| `node bench/check-session.mjs` option | Valid edit | Invalid edit |
|---|---:|---:|
| `--payments` | 17.31 | 19.01 |
| Default 64-module chain | 7.19 | 7.15 |
| `--wasm` | 27.13 | 25.17 |

Measure again on the target machine.
These are warm checks.
Startup, queries for new cursor positions, signature edits and changes to the specialization queue have different costs.

### Checker regression suite

Run `node tests/check-session.mjs` for the edit sequence.
Each revision compares the real stdio process against a separate WasmGC instance running the driver without a compilation session.
The test keeps process checks for successful execution, a rejected call and file read errors.
Add `--verify-cli` to compare every revision with `./dx check` as well.

On an Intel Core i9-9980HK with Node 26.15.0 and MoonBit CLI 0.1.20261207, the same 36 comparisons took a median 12.05 s with a fresh CLI process for every revision and 3.62 s with the shared compiler.
Three paired runs alternated order with built artifacts.
The old run spent about 11.1 s waiting for one-shot processes.
These are suite times, distinct from the latency of an individual edit.

On the same machine, the 64-module benchmark measured 721 ms to the first session reply with built artifacts.
Median resident times were 12.7 ms for valid edits, 30.7 ms for invalid edits and 1.04 ms for unchanged successful requests.
The corresponding one-shot edit medians were 493 ms and 492 ms.
Treat these as local observations.
The two paths produced identical diagnostics.

### CLI argument conversion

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

Run `tests/commands.sh option-reachability` to check which commands include the signed integer and duration parsers.
To remeasure, use the [same fixtures](../tests/commands/option-reachability.sh) with `./dx build FILE.dx -o FILE.wasm` and count bytes with `wc -c FILE.wasm`.
Compare both commands that use a converter and those that omit it.
Moving conversion behind a callback alone increased integer command size in an intermediate build.
Sharing the same conversion rule across positions reduced both sizes.

### CLI file fixtures

Run `node tests/cli-files.mjs WORKDIR` with a fresh scratch directory.
The runner snapshots one build of the MoonBit CLI and launches it with `moonrun` for each fixture.
Each case sees current file contents and fresh process state.
The separate `./dx check` assertions still exercise the launcher and compare stderr exactly.

One local comparison with built artifacts took 50.4 s with `moon run` per fixture and 42.7 s with the shared build.
Both runs passed and all 44 files under the resulting fixture directories matched byte for byte.
Treat this as one observation of suite time.

Use `tests/run-wasm.sh cli-diagnostics` for name, trait, call, pattern and type alias diagnostics.
Run `tests/run-wasm.sh --compiler dx.wasm cli-diagnostics` to check the same cases with a standalone compiler.
Add `cli-imports` or `cli-recovery` to exercise more of the CLI with the same build.
Each fixture runs in a separate Node process with a private scratch directory and the same read-only compiler snapshot.
If a fixture fails, the runner waits for the others before returning a nonzero status.

On one local checkout with built artifacts, the focused diagnostics run took 26.2 s with a single fixture and 7.2 s with three independent fixtures.
The full runtime suite took 31.6 s and 35.7 s respectively.
These are single runs with variable scheduling.
The measured benefit was faster feedback for diagnostics.
The full run waited longest for CLI recovery.

On an Intel Core i9-9980HK with 16 logical CPUs, Node 26.15.0 and Moon 0.1.20261207, the original single process took 72.4 s.
Two parallel runs took 23.0 s and 21.1 s.
Running the three groups serially with the second snapshot took 71.0 s (15.5 s imports, 25.6 s diagnostics, 29.9 s recovery).
All 59 generated files matched byte for byte.
These are local wall times with built artifacts.

To repeat the serial comparison, use the snapshot from a successful parallel run.
Pass a fresh directory to each group as shown below.

```bash
work=$(mktemp -d)
time node tests/cli-files.mjs "$work"
time (for group in imports diagnostics recovery
do
  node "tests/cli-$group.mjs" "$work/serial/$group" "$work/cli-driver.wasm" || exit 1
  diff -r "$work/$group" "$work/serial/$group" || exit 1
done)
```

### Test runner feedback

Run `node bench/test-runner.mjs 5` with MoonBit dependencies available and wasm-tools on the path.
The benchmark copies the sources into a temporary directory, builds once and alternates the order of one and four workers.
It changes a diagnostic in the checker to force a real compiler rebuild and invalidate the test cache.
It then runs the same suite unchanged and after appending a comment to `tests/argument.test.dx`.
Each invocation must produce exactly the same test output.

Local median wall times in milliseconds for five runs with 68 test files and 735 cases on Linux, Node 26.15.0, 16 logical CPUs.

| Compilation limit | Compiler edit | Unchanged | One test file edited |
|---|---:|---:|---:|
| 1 | 7,516 | 598 | 880 |
| 4 | 2,676 | 666 | 772 |

A separate three-run profile of the original serial launcher at `a8fd91c` measured these median costs after a compiler edit.
Timers surrounded the individual steps in the test compiler.
The startup measurement includes waiting for Moon’s build pipe.
Checking includes WAT emission and decoding the compiler response.
Execution includes test reporting and the time between suites.
These measurements exclude Node startup and discovery.

| Step | Milliseconds |
|---|---:|
| Load rebuilt checker and initialize session | 734 |
| Inspect old cache entries | 18 |
| Check and emit suites | 4,035 |
| Assemble WAT with wasm-tools | 1,088 |
| Compile test modules and write cache records | 102 |
| Run and report cases | 396 |

Parallel compilation targets the two largest costs.
Workers share a compiled checker module and instantiate independent sessions.
The main thread validates cache entries, limits preparation to 32 suites at a time and consumes results in discovery order.
A fully cached run starts no workers.
A lone miss on an otherwise cached run uses the main thread.
Timings for these short runs varied between samples.
Use the compiler-edit column to evaluate parallel compilation.

### Full runtime suite

Run `time tests/run-wasm.sh` with built artifacts.
CLI fixtures and runtime checks use separate temporary directories and run concurrently.
The runner waits for both before cleaning up and checks both exit statuses.

In one local comparison on 16 logical CPUs with Moon 0.1.20261207, Node 26.15.0 and wasm-tools 1.264.0, the serial suite was still running at the last process sample of 85 seconds.
The concurrent suite took 56.5 seconds.
Both passed.
Treat the serial measurement as a lower bound.

## Focused runtime checks

Run `tests/run-wasm.sh wasm-bodies wasm-interface float-recovery` to exercise binary decoding, declaration recovery and floating-point round trips.
The focused runner and the full runtime suite reuse a WasmGC compiler instance across fixtures.
The float fixtures compare the first recovered module’s WAT with a fresh file compilation and execute each original and rebuilt module.

Local elapsed times in seconds for one pass per group were as follows.
Some passes overlapped other builds and waited on the MoonBit lock, so these measurements include scheduling delays.

| Group | Fresh compiler per fixture | Resident compiler |
| --- | ---: | ---: |
| wasm-bodies | 64.5 | 1.4 |
| wasm-interface | 188.2 | 3.6 |
| float-recovery | 16.6 | 1.6 |

## Command size

Run `node bench/command-size.mjs` to build and execute an empty command, a greeting and variants with unused globals or unused JSON and WebSocket imports.
Add `--native` on Linux x86-64 with the Wasmtime SDK installed to measure the standalone greeting too.
Every stage checks stdout and exit status.
The report includes the code section size and the count of result blocks in the disassembly.
The benchmark checks exports, compares binaries with and without an explicit export policy and requires all greetings to be the same size at each stage.
The default greeting must remain byte-identical in both variants.
One adds unused numeric and text globals and a callback to an unavailable host function.
The other imports JSON and WebSocket modules without calling them.

The self-hosted compiler produced a 49-byte empty command and a 2,051-byte greeting with or without unused globals and imports.
The external dead code removal pass produced 2,071 bytes and size optimization produced 1,705 bytes for each greeting.
These are uncompressed Wasm sizes before adding a runtime.

The [discard checks](../tests/discard.mjs) compare discarded branches with equivalent commands that omit the unused work.
Removing a branch with a host call in the condition reduced the fixture from 150 to 85 bytes.
A nested conditional with no observable effects shrank from 94 bytes to the same 49 bytes as an empty command.

### Reference compiler measurements

| Program | Default Wasm | Binaryen dead code removal | Binaryen size optimization |
| --- | ---: | ---: | ---: |
| Empty | 55 B | | |
| Hello | 1,893 B | 1,892 B | 1,584 B |
| Hello with unused globals | 1,893 B | 1,892 B | 1,584 B |
| Hello with unused JSON and WebSocket imports | 1,893 B | 1,892 B | 1,584 B |

These are uncompressed sizes with Moon 0.1.20261207 and wasm-tools 1.264.0.
The standalone greeting bundled Wasmtime 48.0.11 and measured 25,206,824 bytes.
Portable Wasm uses the host engine for GC.
The greeting at every stage imports just `fd_write` and `proc_exit`.

The [command reachability tests](../tests/command-reachability.mjs) compare whole binaries after pruning locals and nested captures.
A discarded text binding previously made an empty command 61 bytes.
It now matches the 55-byte empty command.
A lambda that mentioned an outer text binding only under `if false` dropped from 180 to 117 bytes, matching the version without the capture.

To reproduce the greeting, save this as `hello.dx`.

```dx
(import std/cli)
(fn main [] unit/T (cli/println "Hello, world!"))
```

```sh
./dx build hello.dx -o hello.wasm
moon-wasm-opt --all-features --disable-custom-descriptors -Oz hello.wasm -o small.wasm
wasmtime run -W gc=y,function-references=y small.wasm
```

The benchmark runs `--remove-unused-module-elements` and `-Oz` independently.
These external experiments use fixed programs.
Do not assume the optimizer preserves debug information or source maps.
Disable custom descriptors here because the optimizer can otherwise generate exact reference types unavailable in the tested host configuration.

Before tree shaking, default builds exported 127 names and measured 93,292 bytes for the greeting.
Pruning unreachable functions and literal initialization with explicit exports reduced that to 32,453 bytes.
Filtering heap declarations and text helpers brought the type section from 26,257 to 532 bytes and the code section from 1,748 to 1,348 bytes.
Commands now select this policy automatically.
Pruning eight unused WASI imports reduced the default greeting from 2,580 to 2,265 bytes.
The import section dropped from 362 to 70 bytes.
Omitting generated debug names saved another 216 bytes.
Emitting anonymous sequences directly and omitting discarded unit values reduced the code section from 1,348 to 1,202 bytes, with the same 20 defined functions.
The greeting went from 38 result blocks to zero.
The external dead code removal pass now saves one byte.
The [example script](../app/hello.dx) also reads command arguments and measured 3,923 bytes.

## Warm command launches

Run `node bench/warm-run.mjs` from the checkout.
The optional sample count defaults to 15.
The benchmark warms each case, reverses the order each round and checks every output, including the NUL after the completion candidate.
The cache case runs the compiler launcher and validates its WAT.
The engine cases run that WAT directly and as Wasm assembled once with wasm-tools.
The Node validation case supplies the previously selected compiler, excluding Moon lookup.
It includes Node startup and differs from the shell validation used for a full warm run.
The full case runs `./dx run` through exit.
Node startup is included in the cache case.
Compare paired runs on the same machine because absolute timings vary with host load and CPU frequency.

Linux x64, Intel Core i9-9980HK, Node v26.15.0, Moon 0.1.20261207 and Wasmtime 48.0.11 produced these medians in milliseconds.

| Workload | Cache | Engine | Full | Full repeat |
| --- | ---: | ---: | ---: | ---: |
| Hello with one literal argument | 195.3 | 59.8 | 265.9 | 267.9 |
| Test report completion for `list pro` | 195.9 | 65.7 | 278.2 | 275.8 |

The first run used 15 timed samples and the repeat used 7.
Node startup alone took 81.4 ms and 89.8 ms respectively.
Both full cases exceed the 50 ms target.
Investigate the launcher's fixed costs first, preserving source and compiler invalidation checks.

For quick comparisons, run `node bench/warm-run.mjs --runs-only 11 [BASELINE]`.
This keeps the compiler lookup, compiler hash and full script launches.
Omit the flag to include the separate Node, engine and build measurements.
The MoonBit benchmark allows Node during warmup and rejects a shell launcher that calls `node` through PATH during timed samples.
Install jq and GNU sha256sum for the shell path.

Use `node bench/warm-run.mjs --compiler FILE.wasm --runs-only 11` to measure repeated launches with a trusted standalone compiler.
An explicit path overrides `DX_COMPILER`.
This mode blocks MoonBit during setup and measurement and keeps the Node launcher in the timed path.
Omit `--runs-only` for Node startup, Wasm execution and repeated Wasm and WAT builds.
The standalone launcher checks the input hashes before reusing a command on each warm run.

On the same host, 11 paired samples with a 978,034-byte standalone compiler compared the cached launcher with the previous launcher using that same compiler.
Median hello time fell from 598.2 ms to 87.0 ms and completion fell from 613.4 ms to 72.1 ms.
These measurements include starting Node and executing the script in Wasmtime.

Before standalone command caching, 11 timed samples on the i9-9980HK with Node v26.15.0 and Wasmtime 48.0.11 gave the following medians.
The 977,424-byte standalone compiler took 488.0 ms for hello and 615.2 ms for completion.
The cached default launcher took 86.8 ms and 100.4 ms in a separate run on the same checkout.
Repeat both measurements on the same host when changing cache behavior.

With a 4,333,867-byte compiler, 11 paired samples of the same launcher took 6.4 seconds in focused mode on the i9-9980HK.
Median times were 55 ms for compiler selection, 39 ms for hashing, 88 ms for hello and 102 ms for completion.
Lookup and hashing overlap.
The lookup alone exceeded the 50 ms end-to-end goal on this run.
Measure the effect on complete launches before changing how the compiler is validated.

### Source scripts with host grants

Run `node bench/warm-run.mjs --runs-only --grants 9 [BASELINE]` on Linux x86-64 with the [native build prerequisites](../README.md#running-scripts) and the shared library from the same SDK.
This adds two scripts to the ordinary warm comparison.
One lists a temporary directory containing a single file.
The other captures the output of `/bin/echo`.
Both must print exactly `hello` followed by a newline.
Keep each launcher’s matching C sources and headers when comparing revisions.

Nine alternating samples against `d65f6d7` on Linux x86-64, Intel Core i9-9980HK, Node 26.15.0, Moon 0.1.20261207, GCC 16.2.1 and Wasmtime 48.0.11 gave these medians.
Both launchers shared the compiler and command cache.

| Workload | Previous run | Temporary runner with shared runtime |
| --- | ---: | ---: |
| Directory listing | 1,586 ms | 424 ms |
| Process capture | 1,721 ms | 430 ms |

The temporary host reads Wasm through a separate file descriptor and links the SDK’s shared runtime when available.
Each invocation still compiles a small C host with its own grants.
Native builds still embed the program and static runtime.
Ordinary hello and completion runs use the Wasmtime CLI and took 87 ms and 105 ms respectively.
Compiler selection took 54 ms in isolation.

### Reusing compiled guest code across script hosts

The embedded runner can reuse the same verified Wasm as an ordinary run.
It still validates the engine features and builds a fresh host with the requested grants.
Wasmtime 48.0.11 includes the executable’s modification time in its cache directory name.
A new timestamp per temporary executable prevented reuse across launches.
Giving the temporary runner the linked SDK library’s timestamp lets Wasmtime reuse compiled guest code.
The timestamp plays no role in validating dX sources or selecting the compiler.

Nine alternating samples with `node bench/warm-run.mjs --runs-only --grants 9 BASELINE` compared the launcher and C headers at `6592ff2` with this change on Linux x86-64, Core i9-9980HK, Node 26.15.0 and Wasmtime 48.0.11.
Both used the same checkout, compiler and command cache.

| Workload | Previous median | Updated median |
| --- | ---: | ---: |
| Directory listing | 444.0 ms | 281.3 ms |
| Process capture | 476.4 ms | 333.2 ms |
| Hello | 92.5 ms | 89.9 ms |
| Test report completion | 104.8 ms | 104.3 ms |

Directory listing improved by 37% and process capture by 30%.
The ordinary scripts use the Wasmtime CLI and showed little change.
Moon lookup took 56.9 ms and SHA-256 took 40.2 ms in isolation.
These stages overlap.
Run `tests/commands.sh --native directory process-host run-cache run-compiler` to check grant changes, module reuse and compiler invalidation.

### Verified warm runs

The launcher validates the command record while Moon refreshes the compiler.
It now hashes a private copy of the previous compiler in parallel and compares the bytes against the selected compiler after Moon finishes.
For a paired comparison, pass a previous launcher executable as the second argument after the sample count.
Keep the compiler checkout and command cache shared.
If cache formats differ, seed separate records from identical sources and compiler bytes.
Preserve each launcher's matching helpers, including `tools/cached-run.jq`.
Check that both launchers hit their expected cache paths before comparing times.
A mismatched helper can silently fall back to Node while producing identical output.

Nine alternating samples per case on Linux x64, Intel Core i9-9980HK, Node v26.15.0, Moon 0.1.20261207, Wasmtime 48.0.11 and wasm-tools 1.264.0 gave these medians in milliseconds.
The previous launcher validated after Moon finished and passed WAT to Wasmtime.
The updated launcher also reuses verified assembled Wasm.

| Workload | Previous full | New full | Node validation | WAT engine | Wasm engine |
| --- | ---: | ---: | ---: | ---: | ---: |
| Hello | 268.1 | 177.8 | 193.9 | 113.8 | 43.3 |
| Test report completion | 297.4 | 180.5 | 196.8 | 137.8 | 47.9 |

Full runs saved 34% and 39% respectively.
Compiler lookup alone took 72.7 ms and Node startup took 111.9 ms.
The 50 ms goal remains open.
Compare paired timings within a run as machine load can change substantially between sessions.

### Checking imports during cache validation

The record reader checks for clock and process imports in the same WAT string it writes to the private run directory.
Its header carries both digests and both import flags.
The remaining lines go straight to GNU sha256sum.
This removes two grep processes and a pipeline from each warm script launch.
Compiler selection and the assembled binary checks are unchanged.

In 25 alternating samples per case against `4956e05` with `node bench/warm-run.mjs --runs-only 25 BASELINE`, hello went from 93.8 to 91.0 ms and completion from 107.1 to 104.7 ms.
These are small differences.
This Linux x64 run used an Intel Core i9-9980HK, Node 26.15.0, Moon 0.1.20261207, Wasmtime 48.0.11 and a 4,459,868-byte compiler.
Isolated compiler lookup took 56.9 ms and hashing took 41.0 ms.
These costs overlap during launch.
The end-to-end goal remains 50 ms.

### Release compiler for scripts

The launcher requests Moon’s release build of the compiler.
The compiler shrank from 4,493,417 to 2,779,992 bytes on Linux x64.
This reduces the work to copy, hash and compare it on each launch.
It does not change the optimization settings of the generated dX module.

These medians in milliseconds come from 15 alternating pairs against `b1a72e6` using `node bench/warm-run.mjs --runs-only --grants 15 BASELINE` on an Intel Core i9-9980HK with Node v26.15.0, Moon 0.1.20261207 and Wasmtime 48.0.11.
Both launchers used the same checkout.
To compare compiler profiles, warm the baseline first, copy its JSON records and assembly sidecars to a separate directory and point the baseline launcher’s record lookup there.
Otherwise the two compiler hashes invalidate each other’s entries.

| Workload | Debug compiler | Release compiler |
| --- | ---: | ---: |
| Hello | 92.1 | 89.6 |
| Report completion | 104.7 | 102.6 |
| Directory listing | 274.9 | 274.7 |
| Process capture | 318.5 | 313.5 |

Release compiler lookup alone took 57.8 ms and SHA-256 took 28.9 ms.
They overlap, so the smaller artifact saves little on a cache hit.
The 50 ms goal remains open.
Merely changing the hash function cannot bring these launches under budget.

A separate check timed `node tools/compile-command.mjs` with each compiler already selected, including Node startup and cache updates.
After one warmup, nine alternating pairs of whitespace edits to hello took 606.4 and 556.4 ms respectively.
Changing a string literal in the report took 629.1 and 563.1 ms.
Each compiler used its own source copy and cache record.
The emitted WAT matched byte for byte after every edit.
These measurements exclude rebuilding the compiler and executing the script.

### Overlapping compiler hashing

A second comparison on the same machine and tool versions used seven alternating samples.
Both launchers used the assembled cache.
The baseline hashed the compiler after Moon returned.
The updated launcher takes a temporary copy of the expected artifact while Moon runs, verifies its SHA-256 digest and compares the copy with Moon's actual selection before use.
A missing copy, changed compiler or unavailable `cmp` falls back to hashing the selected artifact.
Moon still runs on every invocation.

| Workload | Sequential hash | Overlapping hash | Wasm engine |
| --- | ---: | ---: | ---: |
| Hello | 174.9 ms | 148.9 ms | 44.0 ms |
| Test report completion | 179.8 ms | 154.3 ms | 48.1 ms |

Standalone compiler lookup took 72.5 ms and SHA-256 took 38.2 ms.
The benchmark checks the digest against Node's crypto implementation.
The copy adds temporary I/O proportional to the compiler size (3.1 MiB here).
Measure again on disk-backed temporary directories before assuming the same benefit.
Run `tests/commands.sh run-compiler run-cache` to check concurrent rebuilds and cache integrity.

### Work after the compiler build

The launcher recognizes the exact build response for the usual compiler path.
Other JSON layouts and paths still use jq.
The process import check now runs during cache validation and runs again only if the compiler selection forces a fresh command.
The compiler snapshot still has to match Moon’s selected artifact byte for byte to reuse its hash.

Fifteen alternating samples against the launcher at `2cf72e0` gave the following medians in milliseconds.
Both launchers ran from the same checkout on Linux x64, Intel Core i9-9980HK, Node v26.15.0, Moon 0.1.20261207, Wasmtime 48.0.11 and wasm-tools 1.264.0.

| Workload | Previous launcher | Updated launcher | Wasm engine alone |
| --- | ---: | ---: | ---: |
| Hello | 107.8 | 96.8 | 13.2 |
| Test report completion | 119.8 | 107.6 | 22.7 |

Compiler lookup alone took 59.4 ms and hashing took 34.2 ms.
They overlap.
Reaching 50 ms on this machine requires reducing the cost of compiler selection itself.
Keep testing a compiler change during startup with `tests/commands.sh run-compiler run-cache`.

### Shared validation for runs and builds

The launcher starts Moon after checking arguments and before creating the temporary directory.
It reads the build reply through a separate pipe, waits for the exit status and checks the selected compiler.
Runs and ordinary builds now share the shell cache validator.
Builds still use the current assembler.
The benchmark includes writing and hashing each output and checks the digest against the baseline on every iteration.

These are medians in milliseconds for 15 alternating samples against the launcher at `b1e3df2` on Linux x64, Intel Core i9-9980HK, Node v26.15.0, Moon 0.1.20261207 and Wasmtime 48.0.11.
Both launchers used the same checkout and cache.
The report workload builds `tools/test-report.dx` and runs its completion request.

| Workload | Previous | Shared validation |
| --- | ---: | ---: |
| Hello run | 90.4 | 87.8 |
| Report run | 103.7 | 100.1 |
| Hello build Wasm | 227.9 | 93.6 |
| Report build Wasm | 268.1 | 130.5 |
| Hello build WAT | 212.9 | 75.4 |
| Report build WAT | 221.9 | 80.2 |

Compiler selection took 52.2 ms and hashing took 35.1 ms in isolation.
They overlap.
Wasmtime took 13.8 ms for hello and 23.5 ms for completion with assembled Wasm.
The largest savings came from avoiding Node startup and repeated validation on builds.
In an earlier 11-sample comparison, the run medians went from 92.5 to 88.8 ms and 102.8 to 98.8 ms.
The 50 ms run target remains open.

### Overlapping Wasm assembly with compiler selection

With the same setup, compare against `411e133`.
Once the launcher verifies the WAT and source digests, it assembles a private candidate while Moon finishes.
A changed compiler can cost one discarded assembly.
Source maps still need the compiler's mapping record and skip this optimization.

| Cached Wasm build | Samples per launcher | Sequential median | Overlapped median |
| --- | ---: | ---: | ---: |
| Hello | 15 | 108.9 ms | 70.4 ms |
| Report | 15 | 97.4 ms | 51.7 ms |
| Hello | 11 | 97.2 ms | 78.7 ms |
| Report | 11 | 147.5 ms | 116.5 ms |

Both comparisons checked every output digest.
Absolute times varied substantially between runs.
In the repeat, overlapping assembly saved 18.5 ms for hello and 31.0 ms for report.
Script execution and WAT builds changed by less than 1 ms in that repeat.

## Cached repository search

Run `node bench/search.mjs` on an idle checkout.
It warms the matcher once per workload and times 12 complete CLI invocations each, reversing the order between rounds.
The single-file search includes process startup and cache validation.
The repository search also includes traversal and matching.
Check the path counts and output digests on the same source tree before comparing medians.
Use `node tests/search.mjs` for behavior and `tests/commands.sh --native directory` to compare file discovery on a controlled tree.

Add `--profile` for six additional pairs per workload.
Each pair runs the launcher and the direct Node entry point in alternating order and checks both outputs.
With the MoonBit compiler the launcher starts Moon alongside Node.
Direct execution waits until JavaScript requests the compiler.
Both default paths use the same Moon build command and content key.

Use `node bench/search.mjs --compiler FILE.wasm --profile` or set `DX_COMPILER` for standalone search.
Run `tests/commands.sh --compiler FILE.wasm search-cache` to verify cache hits and invalidation independently of timings.

On an i9-9980HK with Node 26.15.0, ten paired standalone launches gave the following median times in milliseconds.
Each pair used the same compiler binary and checked identical output after warmup.
The order alternated between rounds.

| Invocation | Recompile tool | Reuse tool |
| --- | ---: | ---: |
| `search -l cli/println app/greet.dx` | 493.4 | 55.2 |
| `select '(form fn main)' app/hello.dx` | 447.3 | 92.9 |

The stage breakdown below uses the MoonBit compiler.

Stage medians are milliseconds.
`startup` covers Node startup through argument handling.
`compilerWait` covers the remaining build wait and reading the artifact.
`matcher` covers hashing, cache lookup and Wasm module loading.
`instance` covers instantiation.
`scan` includes pattern setup, traversal, matching and printing.
The parent measures `total` through process exit, including shell and process overhead.
The stage medians are independent.
Run `node tests/search-cache.mjs` to verify freshness on an isolated copy.

### Build history and startup

Run `node bench/warm-run.mjs 15` before and after a long editing session.
The benchmark reports compiler size and, when available, the size of Moon’s local build database after the first lookup.
If lookup slows down, compare with a fresh checkout of the same revision.
Use separate source directories because builds can rewrite embedded library files under `src/`.
Warm each checkout before timing and alternate which runs first.
Check that neither rebuilds during measurement.

On the same Linux machine and toolchain as above, 15 alternating samples per checkout gave these medians in milliseconds at `ba68321`.

| Workload | Existing checkout | Fresh checkout |
| --- | ---: | ---: |
| Moon compiler lookup | 62.8 | 51.0 |
| Hello | 95.4 | 83.4 |
| Test report completion | 105.5 | 94.7 |

The build databases were 913,373 and 5,661 bytes respectively.
Rebuilding the local database in the original checkout also reduced lookup from 61.5 to 51.5 ms, hello from 97.7 to 88.0 ms and completion from 109.6 to 99.7 ms in separate 15-sample runs.
Hashing the 3,969,326-byte compiler still took 34.9 ms and overlapped lookup.

A clean build costs time up front.
Compare the savings over repeated launches before resetting build state.
`moon clean` removes the entire local `_build/` directory, including command caches and any other files there.
Keep the launcher independent of Moon’s internal files.
Database size is a diagnostic only.

## Callback inputs in the resident checker

Run `node --liftoff-only bench/callback-inputs.mjs 15` on an idle machine.
An optional second argument names a saved checker Wasm file for a paired comparison.
The runner alternates session order, discards five warmups and reports median milliseconds per changed source.
Each session sees only literal edits.
Source generation, type queries, command output comparisons and diagnostic checks run outside the timer.

The workloads vary the number of independent callback calls, the length of a flat `let/*` alias chain and the depth of nested initializers.
Each has a control with an explicit callback parameter type.
The `results` workload instead binds many lambdas with typed parameters in a single `let/*` and calls one directly.
Its control writes each result type explicitly.
Use this pair to detect a checker that repeatedly scans the rest of the chain for a possible result hint.
Compare columns within a row.
CPU frequency and compilation tier can move absolute times considerably between runs.

A paired run against `676286f` on Linux, Core i9-9980HK, Node 26.15.0 and Moon 0.1.20261207 used 15 samples and `--stack-size=4096 --liftoff-only` for both versions.
The earlier checker overflowed at depth 256 with the default stack under Liftoff.

| Workload | Previous inferred | Current inferred | Previous annotated | Current annotated |
| --- | ---: | ---: | ---: | ---: |
| 128 calls | 13.36 | 11.89 | 10.71 | 10.11 |
| 1,024 aliases | 35.08 | 34.92 | 30.73 | 28.10 |
| 64 nested initializers | 1.29 | 0.99 | 0.92 | 0.85 |
| 256 nested initializers | 7.04 | 3.10 | 2.94 | 2.56 |

Repeated checks for unconditional exits accounted for most of the extra cost at depth 256.
With iterative binding checks already enabled, sharing the exit scan alone reduced the inferred median from 23.00 to 10.61 ms in a separate paired run.
Skipping use counting for an unrelated callee had a smaller effect on nesting.
Ordinary call timings varied across runs.

### Direct local calls with nested arguments

Run `node --liftoff-only bench/callback-inputs.mjs 7 '' direct` to check a conditional argument whose first branch contains nested initializers.
The surrounding addition keeps the call out of the immediate final-call optimization.
The lambda declares its result in both versions so the comparison isolates input inference.
The benchmark checks the parameter type, identical command WAT and agreement between fresh and resident diagnostics.
Earlier compilers that cannot infer a conditional argument cannot run this workload.

A seven-sample run after five warmups on Linux, Core i9-9980HK, Node 26.15.0 and Moon 0.1.20261207 used the default stack.
Times are median milliseconds per edit.

| Nested initializers | Inferred | Annotated |
| ---: | ---: | ---: |
| 64 | 4.20 | 3.26 |
| 256 | 11.59 | 8.48 |
| 1,024 | 33.53 | 23.96 |

### Many callbacks in one binding chain

The `local` workload binds independent callbacks in one `let/*`, then passes each to the same locally declared function in a `do`.
The `named` workload moves that receiver to the top level.
The receiver supplies the input type.
The control annotates every callback.
Both workloads edit a literal in the caller’s `do` so the checker revisits the callback bindings.
Editing only a top-level receiver body can leave the caller cached.
The runner checks the first and last parameter types, queries the last again after an edit, compares generated command WAT and checks a failing edit against fresh diagnostics.
To isolate a workload, pass its name after the baseline path, for example `node --liftoff-only bench/callback-inputs.mjs 15 base.wasm local`.
Use `''` in place of the path for one compiler.

The checker previously scanned the remaining bindings for every callback.
After a second inference request in a chain it now indexes first uses at local calls.
A prior mention, alias or nested use leaves inference to the full scope-aware scan.
The index stores syntax so the checker resolves types in binding order.

The original `local` workload edited the literal inside the local receiver.
Median milliseconds per edit against `dd6f2b5`, with five warmups and 15 samples on Linux, Core i9-9980HK, Node 26.15.0 with `--liftoff-only` and Moon 0.1.20261207.

| Callbacks | Previous inferred | Indexed inferred | Previous annotated | Indexed annotated |
| ---: | ---: | ---: | ---: | ---: |
| 16 | 7.91 | 4.21 | 3.67 | 3.88 |
| 64 | 37.86 | 5.57 | 5.28 | 5.01 |
| 128 | 158.73 | 13.02 | 12.93 | 12.36 |

A seven-sample run of all workloads measured 54.92 to 7.44 ms at 128 callbacks.
Compare within each run.
The separate 1,024-binding `results` workload varied from 60.29 to 113.38 ms in that run and from 35.24 to 34.01 ms in an isolated nine-sample repeat.
Its typed inputs and lack of callback arguments bypass the new index.

### Fixed signatures on named functions

The index also handles top-level functions with fixed signatures.
It matches labels in written order, skips omitted defaults and respects shadowing by any local binding.
The checker resolves each callback at its original binding.

Paired medians in milliseconds against `706add9` on the same machine and toolchain, with five warmups and 15 samples per row.
The two workloads ran separately.
Compare each new result with the baseline on its own row.

| Receiver | Callbacks | Previous inferred | Current inferred | Previous annotated | Current annotated |
| --- | ---: | ---: | ---: | ---: | ---: |
| Named | 16 | 1.97 | 1.15 | 0.98 | 0.98 |
| Named | 64 | 16.17 | 3.73 | 3.25 | 3.39 |
| Named | 128 | 55.51 | 7.30 | 6.08 | 6.04 |
| Local | 16 | 4.30 | 4.32 | 3.71 | 3.64 |
| Local | 64 | 12.15 | 12.32 | 10.31 | 10.12 |
| Local | 128 | 7.02 | 7.05 | 6.22 | 6.14 |

An independent nine-sample run measured 88.45 to 9.39 ms for 128 callbacks passed to the named function.

### Generic callback inputs

The `generic` workload passes each lambda to `(fn (through A B) [(f (-> A B)) (x A)] B (f x))` once.
Integer calls use positional arguments.
Boolean calls reverse the argument order with labels.
The control annotates the inputs.
Both versions leave the lambda result open, so both previously scanned the rest of the chain for result information.

For a single use with literal siblings, the index keeps the call syntax.
At the original binding the checker infers that call’s type arguments and lets the body determine any open result.
Another mention can supply additional constraints, so it sends the callback through the full scan.
This includes a later alias passed to a receiver with a fixed result.

Median milliseconds per caller edit against `b4a414a` on the same machine and toolchain.
Each workload used five warmups and 15 samples with `node --liftoff-only bench/callback-inputs.mjs 15 base.wasm generic` or the corresponding receiver name.
The runner compared the first and last parameter types, edited type queries, command WAT and diagnostics from a failing edit.

| Receiver | Callbacks | Previous inferred | Current inferred | Previous input annotated | Current input annotated |
| --- | ---: | ---: | ---: | ---: | ---: |
| Generic | 16 | 3.43 | 2.05 | 3.67 | 2.16 |
| Generic | 64 | 31.44 | 7.26 | 32.21 | 7.63 |
| Generic | 128 | 110.48 | 13.45 | 112.55 | 14.52 |
| Named | 128 | 8.03 | 7.83 | 6.76 | 6.79 |
| Local | 128 | 6.93 | 7.01 | 5.92 | 5.95 |

Timing varies with host load.
An independent nine-sample run measured 357.51 to 14.18 ms for 128 inferred callbacks.
Use paired comparisons within the same run.

## Derived enum equality

The [compiler fixture](../src/derive-equality_test.mbt) exports a comparison of two enum parameters and includes an empty command entry.
The table shows complete command sizes in bytes with wasm-tools 1.264.0, stripping the name section.
The previous build was `bb0ac89`.

| Cases | Generated matches | Direct tag comparison |
| ---: | ---: | ---: |
| 1 | 166 | 138 |
| 2 | 208 | 145 |
| 8 | 415 | 187 |
| 32 | 1,232 | 356 |
| 128 | 4,576 | 1,034 |

At this stage each case contributed a WasmGC subtype.
The comparison itself uses two field reads and one integer equality at every size.
The [greeting command](../app/greet.dx) shrank from 41,926 to 41,860 bytes.
Run `tests/commands.sh command-reachability` to exercise all pairs of 128 cases and verify that adding unused equality to a live enum leaves the binary unchanged.

## Derived enum hashing and ordering

Run `node bench/enum-size.mjs` to measure equality, hashing and ordering separately.
Each command exports one operation on dynamic enum inputs plus an empty command entry.
The script validates the assembled WasmGC module and reports total bytes and the sizes of the type and code sections.
These complete command sizes compare `3efd944` with direct tag reads using wasm-tools 1.264.0.

| Cases | Hash before | Hash after | Order before | Order after |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 126 | 109 | 235 | 194 |
| 2 | 148 | 116 | 288 | 257 |
| 8 | 239 | 158 | 718 | 299 |
| 32 | 602 | 327 | 2,254 | 467 |
| 128 | 2,115 | 1,005 | 8,612 | 1,146 |

Hashing uses the zero-based case tag.
Its code section stayed at 35 bytes.
Ordering delegates to integer comparison on the tags, taking 85 bytes of code for two or more cases.
A single case always compares equal and needs only 38 bytes of code.
Before the layout change below, the type section grew with the number of cases.
It accounted for 925 of the 1,005 bytes in the 128-case hash command.

## Payload-free enum layout

Run `node bench/enum-size.mjs` with wasm-tools 1.264.0.
For a 128-case enum declared in the entry file, the following sizes are in bytes.
The baseline is `33b3ac9`.

| Operation | Type section before | Type section after | Command before | Command after |
| --- | ---: | ---: | ---: | ---: |
| Equality | 943 | 46 | 1,034 | 131 |
| Hashing | 925 | 28 | 1,005 | 102 |
| Ordering | 1,011 | 97 | 1,146 | 225 |

The new commands have the same sizes at 2, 8, 32 and 128 cases.
At one case, ordering takes 170 bytes because it always returns `Equal`.
These fixtures take dynamic inputs and exclude the cost of constructing an array of every case.

Imported payload-free enums use a sibling function type in their recursion group.
Its result types encode the case count in base four, least significant digit first.
This preserves the distinction between different case counts without adding fields to instances.
As before, changing the order of cases can change the meaning of a tag even when the count matches.
Run `node verify/nominal-enums.mjs` to exercise independent producers and consumers.

## Derived enumeration

Run `node bench/enum-size.mjs`.
The `values` command exports a function that returns the array of all cases.
Sizes include the empty command entry and exclude the name section.
The baseline is `7f12628` with wasm-tools 1.264.0.

| Cases | Literal bytes | Loop bytes |
| ---: | ---: | ---: |
| 8 | 141 | 144 |
| 9 | 146 | 144 |
| 32 | 263 | 144 |
| 128 | 808 | 146 |
| 10,001 | 61,857 (rejected by V8) | 148 |

The compiler switches to the loop at nine cases.
The loop seeds every slot with case zero, then fills the remaining slots with fresh values in reverse index order.
Only the array length and starting index constants grow with the case count.
The literal exceeded the 10,000-element limit V8 enforces for `array.new_fixed`.
Wasmtime 48.0.11 and wasm-tools 1.264.0 accepted a separate 10,001-element i32 fixture.
Run `tests/commands.sh command-reachability` to inspect every tag and compare identities across two calls at 10,001 cases.

## Constant byte literals

Run `node bench/byte-size.mjs` with wasm-tools 1.264.0.
Each command exports a function that builds a mutable byte buffer.
The benchmark strips the name section, instantiates the result and checks that two calls return distinct objects.
Sizes include code and data.
The baseline is `f17e8b7`.

| Elements | Input | Before (bytes) | After (bytes) |
| ---: | --- | ---: | ---: |
| 12 | 0 through 11 | 104 | 104 |
| 13 | 0 through 12 | 106 | 105 |
| 7 | 64 through 70 | 101 | 99 |
| 128 | 0 through 127 | 403 | 223 |
| 10,001 | Cycling through 0–255 | 27,603 | 10,097 |
| 10,001 | Repeated 255 | 30,116 | 85 |

A byte can use a signed i32 constant between −128 and 127.
Values between −64 and 63 take one immediate byte.
Others take two.
Each constant also needs an opcode.
A passive segment stores one byte per element.
For a single small segment with one-byte indices, the extra cost of `array.new_data`, the data count and the data section is 12 bytes relative to `array.new_fixed`.
The compiler chooses a segment when the estimated saving exceeds that cost.
The estimate ignores sharing and changes to section length encodings.
For two or more copies of one byte, `array.new` needs only a value and a count.

Run `tests/commands.sh command-reachability` for byte-by-byte checks across startup, mutation and user segment drops.
The command also compares discarded literals, lengths and constant reads with the equivalent minimal binaries.

## Direct binary emission for fixtures

Run `node bench/binary-emission.mjs 21` with `wasm-tools` on PATH.
Both paths compile identical source in the same resident session.
The benchmark warms each path, checks that direct emission skips the WAT file, alternates timing order and compares every output byte outside the timed interval.
The constant workload returns negative integers.
The mixed workload alternates constants and identity functions to exercise two shared signatures.
Each arithmetic function computes `2 * x - (x + i)` for its own function index `i`.
The call chain starts at a constant and alternates tail calls with calls inside an addition.
Each countdown function calls itself in the final arm of an integer comparison until its argument reaches zero.
The bindings workload computes two dependent locals with `let/*` and returns their product.
The unit workload discards a division and shares one named callback signature.
Compare paths within each row.
The session stays warm across workloads.

| Functions | Wasm bytes | WAT and assembly | Direct |
|---|---:|---:|---:|
| 1 constant | 35 | 6.92 ms | 0.34 ms |
| 130 constants | 1,678 | 6.60 ms | 2.62 ms |
| 65 constants and 65 identities | 1,650 | 3.42 ms | 0.68 ms |
| 130 arithmetic functions | 2,849 | 15.29 ms | 5.41 ms |
| 130 functions in a call chain | 1,805 | 11.91 ms | 3.31 ms |
| 130 recursive countdowns | 3,761 | 17.05 ms | 5.82 ms |
| 130 functions with dependent bindings | 4,539 | 17.03 ms | 4.28 ms |
| 130 functions returning unit | 2,875 | 12.00 ms | 2.68 ms |
| Empty command | 55 | 5.80 ms | 0.25 ms |
| Empty command with 129 unused functions | 55 | 6.65 ms | 1.22 ms |

These are medians of 21 samples on Linux with Node 26.15.0, Moon 0.1.20261207 and wasm-tools 1.264.0.
Both WAT paths start the assembler.
Libraries use temporary files and `wasm-tools parse`.
Commands pipe the text through `wasm-tools strip -d '^name$' -` and check that the direct compiler returns a binary payload.
Direct emission includes the base64 transfer from the compiler to JavaScript.
These resident timings exclude compiler startup and CLI cache validation.
Ordinary CLI builds use direct emission for supported commands.

## Direct command builds

For `(fn main [] unit/T ())`, compare the complete `./dx build FILE -o OUTPUT` invocation with the release compiler already built.
Warm up once, then use 11 distinct entry paths and build each twice.
The first invocation at each path misses the command cache and the second hits it.
Verify the 55-byte output against `wasm-tools strip -d '^name$' -` applied to the WAT build.

| Median wall time | Cache miss | Cache hit |
|---|---:|---:|
| Before direct CLI emission | 655 ms | 90 ms |
| Direct CLI emission | 640 ms | 91 ms |

The samples were collected in separate runs on Linux.
The small differences do not establish a reliable end-to-end speedup.
The [cache tests](../tests/command-cache.mjs) verify that supported cold and warm builds work with the assembler disabled, that a dependency edit can switch to fallback WAT and back and that a failed assembly preserves the existing output.

## Structured text and dependency edits

Run `node bench/payment.mjs` with the self-hosted compiler and a warm compiler cache.
The [payment module](payment.dx) reads 512 payments from 22,861 bytes of UTF-8 JSON.
It decodes typed records and totals qualifying payments for Zürich while skipping unpaid items and other cities.
The driver computes the expected answer independently and checks invalid UTF-8, truncated JSON, a type error and an out-of-bounds length.

Each revision changes the [minimum](payment-rule.dx) in a temporary copy of an imported file.
The driver alternates build order and compares every output byte before running it.
Build medians cover seven edits after two warmups.
The first resident build is reported separately and includes process launch.
Every revision starts a fresh Node process for execution.
Startup measures Wasm compilation and instantiation from memory.
The first call includes the initial execution of the decoder.
Warm results use the median of the last eleven calls per revision.
Each call copies bytes from linear memory, decodes UTF-8, parses JSON and traverses the batch.

On one logical CPU of an i9-9980HK with Node 26.15.0, sharing the host process with compiler selection reduced median fresh builds from 229.7 ms to 196.7 ms.
Resident builds took 69.1 ms and 69.3 ms respectively.
The resulting 13,140-byte module took 0.39 ms to instantiate including compilation and 0.97 ms per warm call.
These are local observations and carry no timing threshold.

## Build sessions

Run `node bench/build-session.mjs 7` to compare a fresh launcher and a [resident build session](../.claude/skills/dx/references/commands.md#build-sessions).
Select the standalone compiler with `DX_COMPILER` or use the local compiler from a seeded checkout.
Set `DX_BASELINE` to another compatible standalone command for a second resident session.
Each workload alternates invocation order, excludes one warmup and compares the published Wasm bytes against a fresh launcher after every dependency edit.
Session times include the request, compilation, publication and the JSON reply.
They exclude startup.

A nine-round comparison against `61e7b44` measured the following local medians.
The tiny arithmetic workload paid a small validation overhead while edits importing `std/cli` benefited from syntax reuse.

| Workload | Previous session | New session | Fresh launcher |
|---|---:|---:|---:|
| Arithmetic command | 4.57 ms | 5.37 ms | 337 ms |
| Arithmetic module | 4.35 ms | 4.99 ms | 319 ms |
| CLI command | 76.75 ms | 14.23 ms | 510 ms |
| CLI module | 72.31 ms | 21.85 ms | 482 ms |

With `DX_MOONBIT=1` and neither compiler variable set, the reference benchmark checks command builds and verifies direct Wasm and fallback cache records.
The following earlier reference measurements include compiler selection and assembly when needed.

| Median per edit | One-shot build | Build session |
|---|---:|---:|
| Discarded integer division, direct Wasm | 718 ms | 86 ms |
| Imported CLI printing an edited string, WAT fallback | 1,074 ms | 299 ms |

A separate seven-sample profile on Linux x86-64 with Node 26.15.0 and Moon 0.1.20261207 used an empty command and a command printing a constant through `std/cli`.
Each row measures a separate invocation.
The intervals overlap and include process startup.
Use the release artifact selected by `moon run src/cmd/dx --target wasm-gc --release --build-only --quiet` for the compiler probes.

| Probe | Empty command | CLI print |
|---|---:|---:|
| `moonrun ARTIFACT -- --check-file FILE` | 317 ms | 675 ms |
| `moonrun ARTIFACT -- --command-binary-inputs FILE` | 219 ms | 685 ms |
| `dx build FILE` with no command cache record | 513 ms | 874 ms |

Compiler selection took 69 ms.
Starting Node with an empty script took 120 ms.
Running an empty Wasm module with moonrun took 28 ms and running the compiler with `--read 1` took 80 ms.
Assembling the CLI print WAT through `wasm-tools strip -d '^name$' -` took 2.2 ms.
Variation across fresh processes was large enough that subtraction cannot reliably isolate emission time.
Reusing the loaded compiler improved both edit workloads while preserving compiler selection and source validation.

## Fixed-step motion

Run `./dx run --workspace . --allow-clock bench/motion/main.dx` with the self-hosted compiler and Wasmtime C SDK.
The [benchmark](motion/main.dx) compares the [motion package](../pkg/physics/motion.dx) with a scalar loop that also uses separate arrays for each coordinate and velocity.
Both paths start from the same points, update vertical velocity before position and apply the same floor response.
The timed interval includes only repeated steps on resident arrays.
Each sample starts with fresh arrays and compares every final field bit for bit after timing.
The benchmark alternates execution order and reports the median of nine pairs after two warmup pairs.

On an Intel Core i9-9980HK with Wasmtime 48.0.11 on Linux x86-64, pinning the command to one logical CPU with `taskset -c 4` gave the following sample.

| Points | Steps | Scalar ms | SIMD ms | Speedup |
| ---: | ---: | ---: | ---: | ---: |
| 17 | 123,360 | 50.43 | 16.37 | 3.08× |
| 4,099 | 512 | 47.40 | 11.81 | 4.01× |
| 65,536 | 32 | 46.90 | 11.88 | 3.95× |

These numbers describe the integration loop for independent points.
Packing, snapshots, startup and interactions between bodies would change the cost of a complete frame.

## Paired indicators

Run `./dx run --workspace . --allow-clock bench/indicator/main.dx` with the self-hosted compiler and Wasmtime C SDK.
The [benchmark](indicator/main.dx) computes a period of 20 over two deterministic price histories of 65,536 observations each.
It compares two scalar binary64 passes with one SIMD pass over the same prices.
The arrays are resident before timing and each sample repeats the calculation 16 times.
After each pair it checks both output lanes against the scalar baseline with an absolute tolerance of 1e-12.
The benchmark alternates order and takes medians of nine samples after two warmup pairs.

On an Intel Core i9-9980HK running Linux x86-64 with Wasmtime 48.0.11 and `taskset -c 4`, the measured times for 16 repetitions were as follows.

| Indicator | Scalar ms | SIMD ms | Speedup |
| --- | ---: | ---: | ---: |
| Simple moving average | 12.33 | 5.44 | 2.27× |
| Exponential moving average | 9.52 | 4.72 | 2.02× |
| Relative strength index | 25.44 | 6.94 | 3.66× |

Building `indicator.dx` with `./dx build --module` produced an 847-byte module.
The [host adapter](../pkg/technical-analysis/kernel.dx) including all three algorithms and exported linear memory occupied 1,126 bytes.
A consumer exposing only the [twenty-observation SMA example](../pkg/technical-analysis/README.md) produced a 347-byte module.
These sizes are uncompressed and exclude the runtime.

For the adapter, run the [Python verification](../verify/README.md#paired-indicators) with `--timings`.
The median of 19 calls after four warmups was 0.752 ms for SMA, 0.724 ms for EMA and 0.851 ms for RSI on the same CPU with the Wasmtime 51 Python bindings.
Each call processes 65,536 pairs once and includes the host call, GC allocation and transfers between Wasm linear memory and the GC array.
Preparing the input in Python, copying it into linear memory and reading the results from Python are outside that timer.

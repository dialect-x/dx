# Measuring performance changes

## Reproducible comparisons

If a [benchmark](../../../../bench/workloads.md#lexical-paths) changes sharply after large allocations, run it first and in isolation with the same heap settings.
For [selector edits](../../../../bench/workloads.md#selector-edits), compare `duplicate` and `pair` separately with their results after the large replacements.
If a stage takes longer than the full operation, measure each in a fresh instance on the same input.
Report both the isolated and combined results when the order changes the conclusion.

When a shell reads a benchmark script from standard input, a remote command such as `ssh` can consume the remaining commands and still exit successfully.
Use a script file or redirect the remote command’s input from `/dev/null` when it needs no data.
Check the last local comparison and the expected sample counts on each host.

When validation allocates between samples, compare one operation with [several on the same input](../../../../bench/workloads.md#json-reading) before each check.
Repeat with a count check to see whether validation affects the next timed sample.
Vary the initial heap size separately.
Keep full output checks in the benchmark.

For a [word scan](https://github.com/dialect-x/pkg/blob/678b6ad759055616f3572b04070b5946b7e35eb915e266613c77df49e2ad5676/incubator/tooling/wit-c/native/wit.c), time the converter separately from the consumer at lengths just below, equal to and just above a word.
For UTF-8, include a multibyte character before a long ASCII run, consecutive multibyte characters and alternating runs.
Check malformed sequences after the second run and put the end of the slice at the allocation boundary under a sanitizer.

For byte searches, time the public call with a first match, a missing final byte and many false candidates.
Include a long repeated prefix with a mismatch near its end.
Use the same mapped file and verify offsets in both paths when comparing a guest search with a native provider.

When [streaming input](../../../../bench/heap.md#reviewing-a-long-observation-history) lowers peak memory but increases elapsed time, time decoding separately.
Compare initial heap sizes on the same binary with both a short input and a long stream.
Check the output bytes and measure peak memory separately from timing.

For [child memory comparisons](../../../../bench/launch.md#editing-several-documents), start the dX driver once before collecting measurements and measure a child that exits before loading the workload.
On Linux a cold driver can make every child report nearly the same peak.
If the control overlaps the workloads, check the child directly with an independent tool before reporting a difference.

When timing a precompiled [benchmark](../../../../bench/workloads.md), trace `dx run` and match the Wasmtime options on the invocation that runs the script.
The compiler and the script can use different initial heaps, which can reverse a timing result.

When timing the same Wasm gives different results across runs, repeat both versions with the engine cache disabled.
For warm launcher comparisons, start with private empty Wasmtime caches and warm both versions with the same commands before alternating timed runs.
Set `-C cache-config=FILE` on each `wasmtime run` and verify that each configured directory receives its own modules.
Changing `DX_CACHE_DIR` alone leaves the engine cache shared.
Give a Wasmtime wrapper an absolute configuration path because [compile-time evaluation](../../../../tools/scalar-exchange.sh) preserves only `PATH`.
Before a full replay, run `env -i PATH="$PATH" wasmtime run --invoke value FILE.wat` on a module that returns a known integer.
If system CPU time rises while a command waits for input, sample the process and check for a cache worker scanning files.

If an unchanged workload appears to regress, include a second copy of the original build with its own warm cache.
Rotate the three builds through all six orders and compare the measured change with the spread between identical builds.

When both the compiler and its [library inputs](../../../../docs/spec/elimination.md) change, build the same consumer from each library revision with each compiler.
Compare the two outputs for a fixed compiler and then the two for a fixed library to isolate the source of a size change.

When comparing incremental updates with a rebuild, measure a small edit, half the collection and a large batch.
State whether the caller already knows the survivors and check every surviving value outside the timer.

For [benchmarks with expected sizes](../../../../bench/workloads.md#utf-8-encoding), type-check the driver and calculate the expected counts independently.
Change one expectation at a time and verify that the run fails at the corresponding row.

For [paired launcher benchmarks](../../../../bench/launch.md#warm-command-launches), run both commands outside their checkouts with the same absolute input paths.
Swap the launchers and time plain scripts separately from `--grants` because a preceding host build can slow the next launch.

## Allocation and callback costs

For [reader allocation checks](../../../../bench/workloads.md#wasm-exports-and-sections) and [checks for intermediate copies](../../../../tests/wasm/arrays/small-heap.dx), run each case in a fresh instance with collection disabled.
Use the same fixture and compiler for both library revisions and confirm that the extra allocation fails at the chosen limit and succeeds when the heap grows.

For retained storage, keep collection enabled in [`run_fixed_heap`](../../../../tests/wasm/group.sh).
Choose the collector explicitly and verify that a single large item fits before testing reuse.
Keep the data structure reachable while removing entries that share large buffers, such as [trie labels](../../../../std/radix-trie.dx).
Disable the release step and check that only the modified version exhausts the small heap.
Run both versions again with a larger heap and verify that both pass.
If the [adapter driver fails to link](../../dx-compiler/references/backend/aggregates.md), check its seed before adjusting the heap.

For functions that adapt a callback signature, test each public entry alone and [both in one program](../../../../tests/wasm/arrays/small-heap.dx).
Check the emitted calls since a second caller can force indirect dispatch in a shared loop.
When both entry points [forward the same named function](../../../../docs/spec/elimination.md), reverse their order and compare the call instructions again.
Keep unrelated callbacks out of modules with [a check for indirect calls across the whole fixture](../../../../tests/wasm/arrays/projection-check.dx).

When [timing traversal methods](../../../../bench/workloads.md#vector-visits), match the number of callbacks for each loop.
A generic helper in the same benchmark can add a second callback to just one method.

For [host transfers](../../../../tests/host-transfer.test.dx), use direct calls in a tail-recursive loop to time empty inputs, single elements and lengths just below and above a full batch.
Iterator overhead can hide a regression on a single element.
For a negative offset that traps partway through a copy, compare the entire page and destination after the trap on both builds.

When a [component](libraries.md#wit-interfaces) can fetch one field or a complete row, measure both paths in the same guest.
Vary the number of fields independently of the bytes per field and include a caller that reads only one value.
Check the returned values against an independent client.
Time the scan separately from command startup and data preparation.

## Compiler and cache behavior

When testing invalidation between entries, [replace the file after a reply](../../../../tests/fixtures/lint-revision.c) so the next request sees a complete revision.
Check the [selection reasons](../../../../tests/commands/lint.sh) as well as the selected paths.
An unresolved input can select the same entry as a successful lookup.

For a [caller cache](../../../../compiler/caller.test.dx) change, include an ordinary reusable import alongside a lookup with a separate proof.
Compare diagnostics against a cold check and count reused bodies before and after changing the provider.
Drop the new guard in a disposable copy and confirm the test fails because a lookup that always runs can hide a broken cache key.

When investigating [cache misses](../../../../bench/tests.md#first-evaluator-reply), compare the runner clock with the modification times of the archived inputs.
An import dated after the cache record forces another check.
For execution time alone, precompile each trusted input in a private directory with matching options and check each result before comparing medians.

For a [trait lookup](../../../../bench/generics.md#trait-receivers) change, hold the calls fixed and vary how many unrelated implementations share the trait.
Measure the self-build and an application that uses the affected feature because their costs can differ sharply.

For [compiler heap changes](../../../../bench/heap.md#compiler-heap-sizing), measure a fresh test cache, a verified repeat and an empty Wasmtime cache separately.
Check the `-O` setting on the [Wasmtime command](../../../../tests/checkout-portable.sh) because the test listing also passes the heap size as data to the compiler.

For a long project scan, follow [the test host profiling procedure](../../dx-compiler/references/tooling/sessions.md) before sampling a whole workspace in Wasmtime.
Check the complete reply against Wasmtime and repeat the timing there with profiling off.

When a [short compiler run](../../../../bench/heap.md#compiler-startup-on-macos) takes much longer than its guest profile, sample the native process through shutdown.
Check compiler flags separately from the options used to run scripts and tests.

## Command and test timings

The [example and adapter timer](../../../../tests/bootstrap.mjs) includes parallel builds, [effect mutations](../../../../tests/bootstrap-command.sh) and helper packaging.
When it grows, compare the empty cache, repair and packaging times before changing worker counts.
For a slow mutation build, vary the heap on the same edited source with a warm engine cache and compare compiler bytes and peak memory per worker.

When an editor and a CLI share a planner, time the isolated plan, the complete command and requests against an open document separately.
Vary the number of matching modules, compare the full results and reverse the run order.
Report completion and Quick Fix separately because checking a proposed edit can dominate the second request.

When a [launcher change](../../../../docs/spec/launcher.md) shares code between checkout and installed commands, time both with fresh and warm engine caches.
A warm run can hide the cost of compiling code used only by the other entry point.
For installed comparisons, unpack both archives into fresh directories and give each its own cache.
Check the selected helper and any locally installed native hosts before attributing a difference to the compiler.

When [two commands share a result](../../../../bench/launch.md#building-and-running-outline), measure each order after a fresh edit and report both the first command and the pair.
Check the new output on the first request with the file size and modification time unchanged.
A faster repeat can hide a slower initial build.

For stdout changes, count successful writes with the [command fixture](../../../../tests/fixture.mjs) and compare the bytes.
Time the command separately because the observer checks the output file size after every write.

For [test table changes](../../../../bench/tests.md#resident-test-tables), vary the table initializer and element encoding independently.
Compare several sizes of cheap suites with real compiler tests and verify that every case still gets a fresh instance.

When timing many short processes, keep per-process tracing in a separate run.
Compare complete uninstrumented runs in both orders and check their output against the same baseline.

For a [Git fetch](../../../../bench/builds.md#packages-in-one-git-repository), vary both the number of packages and the number of selected files in each.
A change that saves a process per package can still slow down a large package by adding work per file.
Measure missing and existing snapshots separately and include a nested directory.
When the change retains input bytes, measure peak memory at several intermediate sizes as well as the largest input.
Use separate source and data batches to exercise the shared limit.

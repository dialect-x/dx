# Test runner and codecs

[Documentation](../../../../../docs/index.md) · [Compiler tooling](../tooling.md) · [Glossary](../../../../../docs/glossary.md)

When a dX test imports compiler modules, `DX_COMPILER` selects the command building the test.
The test itself exercises the imported sources in that checkout.
To compare checker revisions, run the same standalone input through both commands or load both [in-memory adapters](../../../../../docs/guide/embedding.md) and compare their replies.

For repeated edits to a large suite, run `./dx test --stdio --filter TEXT FILE.test.dx` and send `test` after each save.
Keep private helpers above the tests as in [the program suite](../../../../../compiler/program.test.dx).
Changing the length of an earlier test would shift a later helper and prevent the [checker](../../../../../compiler/test-case.dx) from reusing any checked test bodies.
Compare insertions, type errors and repairs as well as same-width edits.

After changing declarations or emitted Wasm, look for generated source and assumptions about the binary in `bench/` and `verify/`.
Run the affected benchmarks with small inputs and use the full mode of each affected proof.
For example, [build sessions](../../../../../bench/build-session.sh) need an exported entry in module mode and the [text pool proof](../../../../../verify/text-pool.md) reads the compiler's own initializer only in full mode.

When a compiler suite slows down sharply, compare [heap sizes](../../../../../bench/heap.md#compiler-heap-sizing) with the same command and input before changing the checker.
Compare the emitted bytes and measure a cold run because cached test modules skip compilation.
For discovery, measure an empty dX cache with both fresh and populated Wasmtime caches.
Include an external project because the checkout launcher recognizes its own compiler directory.
Trace both loose and library compilation after discovery because a different heap for either path can force another Wasmtime compilation.
For a checkout heap change, time a compiler edit followed by `./dx check` and a filtered `./dx test` in the same Wasmtime cache.
A heap size that saves memory for a single check can force the next command to compile the same compiler again.
For resident sessions, compare edits on both sides of a size threshold and repeat startup after a smaller session with the same explicit `--compiler`.
Record the actual heap in the engine arguments and sample the combined resident memory of concurrent workers.
Check the direct launcher and standalone helper with both a visible parent limit and an unrestricted host.

If one request slows down in a resident session, compare the whole edit and repair cycle.
On Wasmtime 48 with the copying collector, trace a separate run with `WASMTIME_LOG=wasmtime::runtime::vm::gc::enabled::copying=trace wasmtime run -D logging=y` before the usual flags.
Match `Begin copying collection` and `End copying collection` on stderr to request timestamps to see whether collection moved between steps.

For test runner changes, compare `./dx test --jobs 1` and the default on both cold and warm inputs.
Use the [isolated benchmark](../../../../../bench/tests.md#test-runner-feedback) so a warm second run cannot masquerade as a parallel speedup.
On Linux, use a fresh absolute `DX_CACHE_DIR` to isolate suite records and a separate fresh `XDG_CACHE_HOME` for the default Wasmtime code cache.
For first-run comparisons, time discovery, execution and repeated discovery with both caches empty, then repeat with only the engine cache warm and finally with both warm.
Compare complete ordered output and run the parser depth test before accepting changes to Wasmtime optimization or register allocation.
For alternating warm runs with two compilers, give each its own absolute `DX_CACHE_DIR`.
The test cache stores one compiler digest per entry, so sharing the directory can turn every switch into a rebuild.
Alternate edited listings and execution with the previous suite records in place.
When comparing cache readers, check the ordered plan and every staged source and Wasm module before timing the complete run.
Count `--table --siblings`, `--table --fences` and individual `--test-block tests` calls separately when tracing preparation.
Check for `--fences` first because a page batch also passes `--test-block tests`.
In a Wasmtime wrapper, use an absolute engine path because the compile-time evaluator can clear environment variables.
For [saved test sessions](../../../../../docs/spec/tests.md), compare each edited reply and the complete cached module with a fresh run.
Keep an independent dependency unchanged when checking invalidation because the [revision planner](../../../../../compiler/revision.dx) starts over if an edit affects every unit.
Include a type error in a standard function reachable only from an excluded test.
Compiling only selected roots can hide that error during lazy body checking.
Run another unfiltered process and check that the module stays reusable.
For a partial WASI selection, [check the imports](../../../../../tests/dx-test.mjs) of both cached tables.
Queue another request while a selected guest reads stdin and check that the guest sees EOF.
A matching compiler digest and initial heap can skip the startup probe even when an input changed.
When checking startup probes, count independent compiler groups per heap.
Give each file a worker slot or use distinct source roots to keep adjacent files from sharing a process.
The [launcher tests](../../../../../tests/local-compiler.mjs) check cold and warm probes with separate compiler and project heaps.
Run `node tests/local-compiler.mjs --compiler FILE.wasm --explicit` to check the selected compiler without rebuilding the checkout compiler.
Isolate the cache when an earlier probe could populate a record whose first compiler call the test measures.
Check failing output order with `tests/commands.sh dx-test doc-test`.
Use `tests/commands.sh markdown-input` for unsaved pages, `markdown-discovery` for guide trees and `markdown-fences` for saved pages.
Run `tests/commands.sh markdown-cache` to check independent fence invalidation.
Pin cached files with hard links across edits so inode reuse cannot hide a replacement.
When inspecting a runner’s cache, invoke that runner directly to populate its records.
Compare recursion diagnostics between worker counts on the same engine because stack limits vary.
For execution workers, measure wall time, CPU time and peak memory on a warm full run and a single filtered test.
Include [the list suite](../../../../../tests/list.test.dx) because its small module contains several allocation-heavy tests.
Compare the complete output with a single-worker batch and check a same-size edit with restored timestamps.
Keep imported suites on the main thread and finish queued results before moving to the next validation batch.
Keep the import digest map local to one synchronous validation batch.
The [batch tests](../../../../../tests/dx-test.mjs) change a shared import between batches and present conflicting digests within one batch.
Compare each Wasmtime batch with a fresh WASI instance per expected frame, including failing diagnostics and repeated documentation paths.
Pass a raw documentation block as `{block}` to [fixtureCommand](../../../../../tests/fixture.mjs) and keep the changing-import comparison on independent Wasmtime runs.
When a dX test needs private definitions in a module, include that file explicitly in the relevant command or bootstrap suite and verify its test name.
[Directory discovery](../../../dx/references/commands/tests.md) visits `*.test.dx` files by default and Markdown pages with `--markdown`.
When extracting pure logic from a command, keep host calls such as `cli/exit` in the caller.
When the checkout has a native test host, also check stderr with `node tools/test.mjs --compiler FILE.wasm SUITE.test.dx` while the bootstrap uses that fallback.
A reachable WASI import can trigger a warning there even when the native run passes silently.
The [discovery check](../../../../../tests/self-host-suite.mjs) expects empty stderr.

For binary codec changes, compare the emitted bytes with an independent reference such as a published vector or DataView.
A round trip can hide matching reader and writer mistakes.
Exercise the last valid offset, a one-byte shortage and unaligned offsets.
For incremental input, check each split and verify the state passed to the next chunk.
For immutable protocol state, branch from one checkpoint to test interleaved events, rejection without mutation and reset at completion.
For malformed text supplied by a Wasm host, pass [unchecked UTF-16](../../../../../tests/wasm/csv/check.dx) from a separate dX module.
dX text constructors validate the input before a consumer can see it.
For [LEB128](../../../dx/references/standard-library/encoding.md#leb128), run `tests/run-wasm.sh bytes wasm-bodies wasm-interface` and `tests/commands.sh source-map`.
For trapping reads, emit Wasmtime assertions from the [same offsets](../../../../../tests/wasm/bytes/order.dx) used for checked reads so the two sets of cases stay aligned.
See [packed fields](../../../../../tests/wasm/bytes/pattern.dx) and [WebSocket frames](../../../../../tests/wasm/websocket/frame.dx).

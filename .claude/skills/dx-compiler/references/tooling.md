# Compiler tooling and integration

## Source formatting

Keep source layout in [std/formatter.dx](../../../../std/formatter.dx).
The [source reader](../../../../compiler/span.dx) formats complete files strictly.
The [documentation reader](../../../../pkg/catalog.dx) formats closed Markdown examples as fragments without loading the source reader.
Use the reader’s lexical boundaries and report every diagnostic against the original input.
Check both output and a second pass with `./dx test tests/formatter.test.dx`.
Use `tests/commands.sh --compiler FILE.wasm format-errors select packaging launcher` for paths, unchanged files on errors, Markdown fences and distributed entry points.
Check several edited files together with `./dx fmt --check FILE...` to amortize startup.
Run `node tools/indent-dx.mjs --compiler FILE.wasm --check` to reuse each Wasm instance across the checkout.
A fresh checkout needs the trusted seed before this check.
Keep formatting and repair buildable with the pinned seed so both stay available while editing the compiler.
Bundled `dx fix` previews, `dx fmt -` and `dx fmt --check` on stdin or short lists of regular `.dx` files use the [preview command](../../../../tools/preview.dx) without directory grants.
On Linux, `dx fmt FILE.dx` can pass a private snapshot to that same formatter.
Check revisions shorter than their source, a removed input and a short final write in the launcher tests.
Keep the retry on the original descriptor so the host never reformats a partial source or recreates a removed input.
For multi-file checks, compare a clean last file after a failure and a later file that changes while an earlier one is reported.
Measure both checkout and installed launchers before adjusting the cutoffs for switching to one reader across the whole list.
On Linux with `sha256sum`, a checkout can reuse the preview command after checking its seed and source hashes.
Keep stdin untouched while building so the live reader can repair a broken preview tool.
Check warm reuse and dependency edits in the `local-compiler` group.
For a direct stdin path, start with its own empty cache and count Node launches on the first and second calls.
Use distinct input on each call so replaying a cached result or consuming stdin twice fails the test.
Compare file labels, invalid UTF-8, byte order marks and early pipe closure with the live reader in the `launcher` and `select` groups.
Use the current compiler built from that seed for broader launcher and guide checks because they exercise newer syntax.
When testing in a temporary archive, place a trusted seed at `lib/dx.wasm` even if the command runner has an explicit compiler.
The formatting and repair fixtures exercise the default seed path.
Use `tests/commands.sh --compiler FILE.wasm search-cache` to check that alternating selection with formatting or repair keeps both reader builds available.
Run the `local-compiler` command group to verify that `dx fix` can restore an unreadable compiler entry without rebuilding it.

## Checker sessions, caches and startup

For a saved file, `check-inputs` records the hashes of the exact sources seen by a successful check.
Use a new private `DX_CACHE_DIR` to time a miss and repeat the command in the same cache to time a hit.
Give each compiler its own cache for paired timings.
Two explicit compilers can otherwise replace each other’s source map helper on alternating runs.
For mapped builds, use matching output names and compare both Wasm and map bytes.
When changing path handling, test both a linked source directory and a linked output directory.
Use the resolved directory for cache keys and relative map URLs while checking the final file separately.
Run `tests/commands.sh --compiler FILE.wasm local-compiler source-map dx-test doc-test` with a symlink to a private temporary directory as `TMPDIR`.
Run `tests/commands.sh --compiler FILE.wasm local-compiler dx-test` to check invalidation on same-size edits, changed grants and a newly created lockfile.
When measuring checkout startup, compare a seed that reproduces itself with one that builds a different compiler.
Keep a verified digest with the bytes it describes and check for changes again before publishing results compiled from a file path.
The [launcher tests](../../../../tests/local-compiler.mjs) restore modification times after changing a compiler and a source file.

On Linux a loose file with a previous record can use `check-inputs`, `build-inputs` or `module-inputs` with `-- --proof ROOT REPO CHECKSUMS` after an edit.
The launcher verifies a private copy of the compiler and passes the seed checksum and any checkout inputs in `sha256sum` order.
The compiler combines these with digests of the sources it read and returns the same record as `saveProof`.
For a plain command or module the compiler emits the binary on stdout and its digest and record on stderr.
Only a successful compiler process with the matching `dx-run-v1` or `dx-module-v1` digest header can supply the binary.
The launcher validates and hashes its private copy before publishing the module and then the record.
A concurrent edit can land before the launcher publishes the record.
Never reopen source files to compute the digests of an earlier check or build.
Use the `local-compiler` group to exercise an edit during publication, compare a fresh record and check cleanup on failure.

For [selector sessions](../../dx/references/commands.md#selector-sessions), measure both interactive requests and a continuous batch from launch to exit.
Compare complete replies and peak memory as well as per-request time.
Temporary buffers can improve individual queries while slowing sustained use.
Run the `select` command group to cover late edits, invalid UTF-8, truncation and growth.

For a batch of diagnostic probes, start one `./dx check --compiler FILE.wasm --stdio ENTRY.dx` process in an isolated test workspace.
For entry edits, send `check-source ` followed by `JSON.stringify(source)` and a newline without writing the file.
For an inspection, append a space and the query before the newline.
Decode the source string before tokenizing the query so spaces and escapes inside the source cannot move the query boundary.
Key cached answers by the query within the validated snapshot, excluding the source payload.
Use an atom selector for rename anchors or pass the UTF-16 offset directly with `--offset`.
Compare rename previews with the one-shot command and invalidate them when an import, manifest or lockfile changes.
A structural patch can introduce imports that the original snapshot does not watch.
Reuse validated text through the preview loader and bypass the answer cache on any extra read.
Test a dependency moving into and back out of the original graph with an identical request.
Keep preview documents and checking history separate so a speculative edit cannot replace the original baseline.
For dependency edits, update the dependency on disk and resend the entry or use `check` for the saved entry.
Read one JSON reply before the next edit.
Run `node tests/check-session.mjs --compiler FILE.wasm --overlay` to check cache invalidation across these transitions.
Close standard input and wait for the process before removing its workspace.
Restart the checker when changing compiler binaries.
Compare the full diagnostic including its path and position with a fresh `./dx check --compiler FILE.wasm ENTRY.dx` when investigating a discrepancy.
See the [session helper](../../../../tests/check-session.mjs) and run `node tests/check-session.mjs --compiler FILE.wasm --names` for standard library diagnostics.

Keep concrete body reuse separate from symbolic success.
A later body or data declaration can still fail.
Check edits to same-named private functions across imports, multiple bodies and broken dependencies followed by repairs.
Compare specialization order and structural type arguments per caller.
Moving a request between callers can change its parent even when the combined queue looks identical.
The retry must read the same source snapshot exactly once from the loader.

Run `node tests/check-session.mjs --compiler FILE.wasm` to compare resident and one-shot checks across edits.
The resident checker always uses the public launcher.
With an explicit compiler, most loose references use a fresh WASI instance of a shared module.
Use `compareLauncher` for filesystem errors and launcher behavior because WASI hosts can report different error numbers for the same read.
Omit `--compiler` from the Node command to compare every revision through the public launcher.
Use `--suggestions` for name suggestions across dependency edits.
Use `--callbacks` during edits to lambda exits and callback inference.
Use `--annotations` for partial locals, nested ascriptions and imported aliases.
Use `--calls` for direct and indirect calls, constructor arguments and generic references across edits.
For binding diagnostics, run `node tests/check-session.mjs --patterns` to check moved, repeated and repaired patterns quickly.
Use `--propagation` for option, result and raise diagnostics.
Use `--items` for associated type constraints and edits to imported implementations.

Add repeated position assertions to the resident checker in `tests/type-query.mjs` so edits also test cache invalidation.
When sharing imported signatures, test two call sites and a dependency whose annotations resolve back into the recorded file.
Check that both calls retain their destinations and the annotations still produce reports.
Keep one-shot commands for output formatting, exit codes and launcher diagnostics.
Use `--growth` when changing specialization through trait defaults.
Use `--derivations` for inherited requirements on derived implementations, including unused declarations and partially specialized receivers.
Run `node tests/command-exports.mjs --compiler dx.wasm table-limits` to validate unsigned Wasm32 limits without allocating large tables.
Use `--constructors` for generic binding and call queries after edits.
Use `--bindings` for initializer diagnostics and the first malformed entry in a sequential binding list.
With `--compiler dx.wasm --bindings`, renaming a shadowing local must change both the inferred callback parameter type and the selected definition in fresh and resident queries.
Use `--results` to compare private return annotations across edits to helpers and their callers.
The command suite already runs the session and reachability groups.
Use `node bench/check-session.mjs` for first, unchanged, valid and invalid edit timings.
Add `--wasm` for edits in a library-heavy tool or `--payments` for a script with derived decoders.
After changing local imports in `tools/wasm-to-dx.dx` or `app/json-total.dx`, run the matching workload and check that its temporary project includes each dependency.
Use `--large` to edit an imported compiler file while checking `lookup.dx`.
Compare invalid edits separately from unchanged diagnostics and repairs.

For Wasmtime guest sampling, build the command with `--source-map` to retain function names.
Keep the profile in a private system temporary directory and check its size before parsing.
Host call markers can make even a short profile several gigabytes.
Read only the sample, stack, frame and function tables when possible.
If host markers dominate, run the mapped command through `fixtureResult` in [the test host](../../../../tests/fixture.mjs) under `node --cpu-prof --cpu-prof-dir="$work"`.
Check that the bytes match Wasmtime and repeat the comparison there without instrumentation because profiling can change allocation costs.

Keep the compiler host target separate from the dX output target.
When changing host backends, verify stdout, stderr and status for successful and failing commands with `tests/commands.sh launcher`.

When measuring script startup, include `node bench/warm-run.mjs --runs-only --grants 9` on Linux with the C SDK.
Plain scripts and granted scripts use different hosts.
Verify engine cache reuse across separate processes with different grants.
Check module files in an isolated cache, since usage counters update asynchronously.
Keep the baseline launcher’s C headers together when comparing revisions.
Run `tests/commands.sh --native files directory clock process-host packaging` for binary stdin, grant changes and standalone execution.

When caching parsed source metadata, run a check and a mapped command build on unchanged inputs in one session, then switch back.
Include a user import.
Verify both files retain their positions and plain compilation emits no markers.
For repeated calls, compare [compiler snapshots](../../../../bench/README.md#repeated-call-positions) with identical output options.

## Evaluator results

Trace [`evaluation/evaluate`](../../../../compiler/evaluation.dx) through the compiler session in `compiler/lookup.dx` and the [display runtime](../../../../tools/eval-runtime.mjs).
The session accepts `eval [--type] [--import std/path,std/option] JSON_STRING`.
For a single `eval --type EXPR`, the launcher can call `eval-type -- EXPR [std/NAME ...]` directly.
Keep the expression in one literal argument and use the same 32 MiB initial heap and standard loader as the session.
Exit 3 carries a checked diagnostic verbatim so the launcher can distinguish it from a compiler that needs the session protocol.
With imports the launcher preopens only the bundled standard library at descriptor 3.
Validate transitive names before loading them and reuse the session document cache.
Keep byte comparisons and reads on the same descriptor with symlink following disabled.
The evaluator reuses one prepared graph only when the import list and every dependency still match.
Rebuild the expression scope and inference tables for each pass and reuse the same library snapshot for display helpers.
Reuse checked dependency bodies for effect analysis only.
Run the proof for each expression because callback arguments can change the permitted calls.
Measure resident type and value costs separately with `node bench/eval.mjs --import std/path --type` and `node bench/eval.mjs --import std/path`.
Keep the default session free of directory grants.
Run `tests/commands.sh --compiler FILE.wasm launcher` to check the installed layout and workspace shadowing.
The launcher group gives session edits and command checks separate copies of the installed distribution.
Keep mutable compiler, engine, application and library inputs separate and wait for both branches before deleting the shared temporary home.

Infer the result type before generating typed accessors in [the preview planner](../../../../compiler/preview.dx).
For `eval --type`, finish `graph/check` before returning `Typed` and skip display validation, emission and execution.
Check that the compiler session itself returns only `ok` and `type` so a launcher that merely hides the Wasm cannot pass.
Generate helpers only for supported concrete types and check them together with the expression before emission.
Check which source owns a diagnostic before subtracting a generated wrapper’s header length.
Use the original library location for imported code and anchor generated helper errors at the start of the expression.
Test a short expression against a longer broken import and send a valid request in the same session afterward.
Compare short scalar requests against the previous compiler with `node bench/eval.mjs` because checking extra declarations on every request can dominate their cost.
Validate every leaf even when its branch is inactive or too deep to display.
Unwrap `Nullable` when planning accessors without adding a level or changing the inferred type.
For a reachable text leaf, send the cached [reader](../../../../compiler/text-op.dx) with each compiled reply so a replacement worker can read the next result after Ctrl-C.
Reuse the reader instance only while its bytes match and instantiate the expression afresh for every evaluation.
Use the [transfer bridge](../../../../tools/transfer.mjs) to copy complete strings or at most 128 UTF-16 units of a nested preview through the fixed page.
Check for null before reading lengths or text units and charge the containing slot even when a child is absent.
Use a strict null comparison to preserve zero, false and the unit result.
The compiler sends a finite shape tree with references to enclosing shapes and a shared slot limit.
Each leaf names its display type and each container carries a unique accessor ID followed by its child shapes.
A cut child is encoded as JSON `null` and has no accessor.
Recognize `std/map/T`, `std/set/T`, `std/range-set/T`, `std/range-map/T`, `std/rb-tree/T`, `std/bag/T`, `std/sorted-array/T`, `std/vector/T`, `std/list/T` and `std/pair/T` by their defining namespaces and declarations, independent of visible aliases.
Keep any generated import alias private to preview helpers and report the original inferred type.
For growable vectors, use the public `length` and `maybe-get` functions to generate `sizeN` and `itemN`.
For ordered bags and sorted arrays, use `size` and `maybe-at` so each occurrence costs one slot.
For sorted arrays, qualify the cached key type and its arguments in generated signatures but plan a display shape only for the item.
Guard both callbacks in tests so a projection or comparison during display would trap.
Qualify both generated calls and types when the collection namespace is a transitive dependency.
Keep the `vector` shape distinct from the packed byte array used for SIMD values.
For hash maps and sets, read the total with `sizeN` and generate `previewN` and `countN` only when a slot remains.
Use the public bounded snapshot for `entryN-I` accessors and count omitted entries against the original total.
A sparse table may exhaust the bucket budget before the slot budget.
For ordered trees, range sets and range maps, use `size` and `maybe-at` to read a bounded prefix without materializing all entries.
Generate a separate `entryN-I` accessor for each reachable field at position `I` in collection `N` because an earlier field can exhaust the budget.
Keep the provider's field names in display order and validate even the fields beyond the slot limit.
For list ID `N`, use `emptyN` to check the tag before spending a slot on `headN` and advancing through `tailN`.
At the depth limit generate only the tag check so the runtime can distinguish an empty list from a truncated suffix.
Resolve public record fields with `record/fields` in the evaluation context and retain their labels in declaration order.
For record ID `N` and zero-based field index `I`, generate `fieldN-I` only when the minimum cost of preceding fields leaves a slot.
Validate every field and guard against growing layouts because preview planning precedes the final program check.
Keep the standard containers ahead of general record handling.
Use the public enum planner for `std/option/T` and `std/result/T` so declarations supply the constructor order and payload types.
For public enums, `tagN` returns the checked constructor index and `payloadN-C-I` reads slot `I` of constructor `C`.
Read only payloads of the active constructor and omit accessors that cannot be reached.
Keep the tag at the budget boundary so the host can distinguish `(None)` from `(Some …)`.
An `ancestor` node reuses an enclosing record or enum ID for an identical specialization.
Every path to that reference must consume a slot so cyclic values terminate.
For pair ID `N`, `firstN` and `secondN` each cost one slot.
Plan the second field one slot deeper than the first because the host always visits them in order.
Check the remaining budget again after visiting the first subtree.
Keep `v128/T` out of host-facing signatures by packing the bytes inside the Wasm wrapper or the innermost item accessor.
Bind the source once before extracting the lanes and preserve the inferred type separately from the `byte-array/T` display leaf.
For fixed-size standard calendar, duration and UUID values, call `std/text/of` in the root wrapper or the leaf accessor with an empty effect bound.
Restrict this conversion to the selected opaque declarations because a general `Display` method can run arbitrary work.
Return nullable text for a nullable value and request the text reader only when the leaf is reachable.
Generate a length accessor at the budget boundary so an empty child is distinguishable from an omitted suffix.
Run `node tests/launcher.mjs --compiler FILE.wasm --previews` to exercise all preview shapes with the distributed launcher.
The launcher tests check exported accessors and supply modules that trap on a second evaluation or a read beyond either array boundary.
Prefer testing evaluator emission through the existing standalone session to avoid pulling the entire emitter into an editor test binary.
Run `tests/commands.sh --compiler FILE.wasm launcher command-exports` with a compiler built from the current sources.

## Source maps and runtime diagnostics

For [source maps](../../dx/references/commands.md#source-maps), verify positions against runtime trap offsets.
Run `./dx test tools/source-map.test.dx tests/source-map.test.dx` for fallback markers, coincident boundaries and unmapped gaps.
Compare direct trap lookup with the encoded map at each segment boundary and the bytes on either side.
Keep duplicate requests in frame order even when offsets are sorted for lookup.
For standalone changes, run `node tests/source-map.mjs --compiler FILE.wasm` and `node tests/arithmetic-map.mjs --compiler FILE.wasm`.
Run `tests/commands.sh --compiler FILE.wasm --native run-map` to check both hosts with the rebuilt compiler.
Compare the opcode at the reported offset with `wasm-tools print --print-offsets` before adjusting a mapping.
A runtime can blame the enclosing branch for an immediate trap.
Test the exact byte in the sidecar and use an unconditional trap for the runtime comparison.

Folded WAT lists an operator before its children, while Wasm encodes ordinary arithmetic after its operands.
Test two adjacent instances of the same opcode with different source locations.
For instructions with immediates, force an index of at least 128.
Use distinct field layouts to force wide heap type indices because the compiler can intern identical layouts.
In `emit/indexed-access`, mark the operation after emitting its operands and restore the enclosing location before emitting a unit result.
Keep `memory/access` and `memory/bulk` limited to one Wasm instruction so the emitter can restore the location before producing unit.
Include a nonzero memory index, a multibyte offset and a lane immediate when checking memory instruction boundaries.
Inspect the bytes at the runtime offset because printed WAT can substitute a symbolic name.
Check every encoded byte and the next instruction with `dx locate`.
Run `tests/commands.sh --native arithmetic-map source-map run-map launcher` and keep unmapped builds byte-identical.
When changing function order, check a module containing a zero-result or multi-result export, an argument adapter and a lambda.
Count each emitted body once, leave generated adapters unmapped and verify the lambda still resolves to its own source.
The Wasm name section uses absolute function indices including imports, while source maps use defined body ordinals.
Branch hints use absolute function indices and count local declarations in their byte offsets.
Resolve them after expanding call indices, alongside source markers whose offsets start at the first instruction.
Run `tests/run-wasm.sh --compiler dx.wasm branch-hints` for nested conditionals and `node tests/source-map.mjs --compiler dx.wasm` for mapped output.
When names are present, `wasm-tools print` can use symbolic call targets and export references.
Follow the printed reference to its definition before comparing instruction offsets.

For [segment encoding and lookup](../../dx/references/standard-library.md#wasm-source-map-segments), compare a two-file sidecar before and after the edit at the same output path.
Verify the final unmapped segment directly as one field.
Node 26.15 can return the preceding source for the last segment of `AAAA,C` even when it reports the correct byte offset.
Give the independent Node reader a line terminator and pass the original mappings to dX.

For runtime annotations, run `tests/commands.sh --native run-map launcher`.
Compare a real trap with an ordinary run on each host and separately check a valid, intentional nonzero exit.
Keep caller arguments, stdin and guest stderr intact, including output that resembles a backtrace.

## Test runner and codecs

When a compiler suite slows down sharply, compare [heap sizes](../../../../bench/README.md#compiler-heap-sizing) with the same command and input before changing the checker.
Compare the emitted bytes and measure a cold run because cached test modules skip compilation.
For a checkout heap change, time a compiler edit followed by `./dx check` and a filtered `./dx test` in the same Wasmtime cache.
A heap size that saves memory for a single check can force the next command to compile the same compiler again.
For resident sessions, compare edits on both sides of a size threshold and repeat startup after a smaller session with the same explicit `--compiler`.
Record the actual heap in the engine arguments and sample the combined resident memory of concurrent workers.
Check the direct launcher and standalone helper with both a visible parent limit and an unrestricted host.

For test runner changes, compare `./dx test --jobs 1` and the default on both cold and warm inputs.
Use the [isolated benchmark](../../../../bench/README.md#test-runner-feedback) so a warm second run cannot masquerade as a parallel speedup.
On Linux, use a fresh absolute `DX_CACHE_DIR` to isolate suite records and a separate fresh `XDG_CACHE_HOME` for the default Wasmtime code cache.
For alternating warm runs with two compilers, give each its own absolute `DX_CACHE_DIR`.
The test cache stores one compiler digest per entry, so sharing the directory can turn every switch into a rebuild.
Alternate edited listings and execution with the previous suite records in place.
A matching compiler digest and initial heap can skip the startup probe even when an input changed.
When checking startup probes, count independent compiler groups per heap.
Give each file a worker slot or use distinct source roots to keep adjacent files from sharing a process.
The [launcher tests](../../../../tests/local-compiler.mjs) check cold and warm probes with separate compiler and project heaps.
Check failing output order with `tests/commands.sh dx-test doc-test`.
For execution workers, measure wall time, CPU time and peak memory on a warm full run and a single filtered test.
Keep imported suites on the main thread and finish queued results before moving to the next validation batch.
Keep the import digest map local to one synchronous validation batch.
The [batch tests](../../../../tests/dx-test.mjs) change a shared import between batches and present conflicting digests within one batch.
Compare each Wasmtime batch with a fresh WASI instance per expected frame, including failing diagnostics and repeated documentation paths.
Pass a raw documentation block as `{block}` to [fixtureCommand](../../../../tests/fixture.mjs) and keep the changing-import comparison on independent Wasmtime runs.
When a dX test needs private definitions in a module, include that file explicitly in the relevant command or bootstrap suite and verify its test name.
[Directory discovery](../../dx/references/commands.md) only visits `*.test.dx` files.

For binary codec changes, compare the emitted bytes with an independent reference such as a published vector or DataView.
A round trip can hide matching reader and writer mistakes.
Exercise the last valid offset, a one-byte shortage and unaligned offsets.
For incremental input, check each split and verify the state passed to the next chunk.
For immutable protocol state, branch from one checkpoint to test interleaved events, rejection without mutation and reset at completion.
For malformed text supplied by a Wasm host, use `foreignText(work)` from [the UTF-8 tests](../../../../tests/utf8.mjs).
dX text constructors validate the input before a consumer can see it.
For [LEB128](../../dx/references/standard-library.md#leb128), run `tests/run-wasm.sh bytes wasm-bodies wasm-interface` and `tests/commands.sh source-map`.
See [packed fields](../../../../tests/byte-fields.mjs) and [WebSocket frames](../../../../tests/websocket.mjs).

## Command integration tests

On Linux the [bootstrap](../../../../tests/bootstrap.mjs) gives command checks a private `XDG_CACHE_HOME` by default.
For repeated runs, add `--engine-cache DIR` to share Wasmtime’s compiled code across clean checkouts.
Pass a dedicated directory under your control to both `--native-wasm` and `--commands-only` to reuse the same engine cache.
The bootstrap creates `DIR/wasmtime` and still gives each run a fresh home and separate dX caches.
Record whether the cache already contains the command when timing these groups.
Omit the option when checking cold startup.

When run directly on Linux, the `local-compiler` and `launcher` groups can share the caller's existing writable `~/.cache/wasmtime` directory.
Their temporary homes link only that directory and retain separate compiler fixtures.
The link requires an absolute home, unset `XDG_CACHE_HOME` and `XDG_CONFIG_HOME`, no Wasmtime configuration file and `DX_NATIVE_CACHE` other than `0`.
For a cold run, set `XDG_CACHE_HOME` to a new, empty absolute directory.

To include [effect mutations](../../../../verify/README.md#host-access-through-callbacks), run `tests/commands.sh --compiler FILE.wasm --mutate effect-model` or add `--mutate` to a full command run.
The bootstrap accepts `--mutate` with `--native` or `--commands-only`.
The verifier checks ordinary programs once and reuses their predictions for the mutants.
Keep separate compiler and adapter invocations when comparing the two entry points.

After changing compiler selection, test the packaged archive with `tests/release.sh RELEASE_DIRECTORY` and the affected checkout groups with `node tests/bootstrap.mjs FILE.wasm --commands-only GROUP ...`.

Run `node tests/self-host-suite.mjs FILE.wasm "$work/suites"` from the checkout with a fresh directory name inside your temporary workspace.
The [suite checks](../../../../tests/self-host-suite.mjs) inspect the generated module, match discovered names against execution and exercise failing tests.
They also pass absolute test roots in reverse order and verify that the listing keeps the supplied paths, argument order and source locations.
Run the full suite before listing it to reuse the compiled test bodies and source locations.
Keep a separate cold listing check for the path that skips code generation.
Keep a regression test in the compiler suite or a standalone runtime group.
When recovery gains a feature, check the full `wasm-interface` group for older rejection cases even if the focused group passes.
For module stdin checks, use a compiler rebuilt from the current sources.
Test a real pipeline under `set -o pipefail` and check both exit status and final byte count on failure.
A stream has no persistent entry path, so bypass the file cache and keep stdin separate from the resident session protocol.

For recovery launcher changes, run `node tests/cli-recovery.mjs "$work" FILE.wasm` with an absolute compiler path and a private temporary directory.
This compares WAT and binary recovery for whole modules and selected exports.
Use the `launcher` command group to verify that binary recovery still works without `wasm-tools`.

Run `node tests/application.mjs FILE.wasm` to build and exercise the selected applications.
The clean bootstrap passes its existing output directory as the second argument.
Register top-level module examples in `moduleExamples` in [application.mjs](../../../../tests/application.mjs).
Use Wasmtime for ordinary command checks and the Node WASI host with `returnOnExit` when checking exit codes above 125.
Wasmtime 48 rejects higher codes before the test can observe a signal exit such as 143.
Include any required host adapter in the clean checkout and run the example against the rebuilt module.
See `supervise` for a timer-driven host check.

Use `tests/commands.sh` for portable command checks and `tests/commands.sh --native` to add the Linux x86-64 runner and process host.
Pass `--list` with either mode to see the available groups.
Group names select the same checks used by the full suite.
Both runners select the checkout compiler before assigning each suite a private `DX_CACHE_DIR` under the system temporary directory.
Use `--compiler FILE.wasm` to select a specific compiler.
The Wasm runner accepts the selector after `--modules`, `--runtime` or `--abi`.
Check that `--list` works without a seed and that both default inventories match those for an explicit compiler.
Run `node tests/launcher.mjs --compiler FILE.wasm --cache` for distribution cache changes.
For Linux check or script startup changes, also run `tests/commands.sh local-compiler` to exercise the checkout path.
Verify a fast hit with Node blocked and verify fallback with a backdated edit of the same size.
Measure changed entries, changed dependencies and the first repeat separately because the cost of rejecting a cached check differs for each.
For a timing comparison, alternate the launchers with `node bench/warm-run.mjs --runs-only --streams 11 /path/to/previous/dx` using one compiler and separate tool directories.
To test concurrent publication, hold both launchers after a cache miss and verify both outputs against a fresh build.
Then block compiler invocation while allowing the guest to run so an accidental rebuild cannot pass as a cache hit.
When adding cache checks, use the shared cache location from `tools/cache-dir.mjs` unless the check creates an isolated checkout to test the default path.
Test both a cold and warm run under a `TMPDIR` containing spaces and check that the directory is empty after exit.

Use `tests/commands.sh --compiler FILE.wasm --list` to list the groups available for a standalone compiler.
Replace `--list` with `--timings` to run them.
Provide the Wasmtime C API SDK for native release checks.
In a clean environment use `WASMTIME_C_API` rather than relying on an SDK in the developer’s home directory.
Use `node tests/bootstrap.mjs SEED.wasm --native` to verify both portable and native commands on Linux x86-64.
To reproduce a command failure in the same isolated checkout with an existing compiler, use `node tests/bootstrap.mjs FILE.wasm --commands-only launcher packaging`.
When changing distribution inputs, run this check to catch files missing from the clean checkout before publishing.
For tests that replace a compiler, copy its bytes into a new private file and check that the copy is a regular file before writing to it.
Use a symlink to a disposable read-only compiler to verify the original stays unchanged.
Omit group names to replay all native command groups.
This skips the compiler rebuild, example builds and runtime checks.
When distribution inputs change, include them in the clean checkout and verify the installed files with the launcher group.
Keep the Wasmtime CLI cache separate from the embedded runner's cache when counting guest modules.
Check grants on every invocation, including cache hits.
For a new command host import, update import inspection and the runtime adapter together.
Verify that a warm run loses the permission after the grant is removed and that the distribution includes the adapter.
For stateful host resources, retry in one Wasm instance so process exit cannot mask a leak.
Keep request handling separate from CLI and listener imports so pure tests can instantiate the module without WASI or TCP bindings.
Check the handler with `dx effects` and run its `*.test.dx` file.
Synchronize network tests on the listener’s ready callback instead of a fixed delay.
For reset and deadline tests, wait for an acknowledgement from the handler before disconnecting or holding the handler past its deadline.
Verify the next request and port reuse in the same instance.
Include an exit-only command when changing host reachability because Wasmtime requires an exported memory even for `proc_exit`.
Check command import elimination with `command=true` or inspect the built command.
Plain modules can retain the whole set of host imports, so update their mock hosts to reject unexpected calls explicitly.
Use `tests/run-wasm.sh scoped-file` for open, short write, close, rename and cleanup failures.
Resolve diagnostic paths at the launcher boundary so `dx test --list` keeps the supplied file name.
When inspecting WAT, match complete immediates in both flat and parenthesized instructions.

| Change | Focused command |
| --- | --- |
| Search or shared compiler startup | `tests/commands.sh search search-cache dx-test check-edits` |
| Documentation examples and test replay | `tests/commands.sh doc-test dx-test` |
| External scripts, deep expressions, effects and mapped traps | `tests/commands.sh --compiler dx.wasm script` |
| Standalone compiler cache and diagnostics | `tests/commands.sh --compiler dx.wasm launcher check-edits callback-edits pattern-edits project-edits` |
| Basic CLI and repeated arguments | `tests/commands.sh arguments repeated` |
| Typed numeric, text and choice options | `tests/commands.sh option-reachability integer-options decimal-options duration-options text-options choice-options` |
| Subcommands, suggestions or completion | `tests/commands.sh subcommands test-report completion` |
| TCP grants, deadlines and descriptor cleanup | `tests/commands.sh --native tcp listener` |
| Embedded text extension, fuel and memory limits | `tests/commands.sh --native extension` |
| Files, environment or process grants | `tests/commands.sh --native files environment process-host clock` |
| Generated source positions | `tests/commands.sh --native run-map arithmetic-map source-map packaging` |
| Command test driver | `tests/commands.sh command-runner` |
| Standalone workspace grants and source tools | `tests/commands.sh --compiler dx.wasm libraries tree-tools test-report completion format-errors` |
| Standalone callback and global references | `tests/commands.sh --compiler dx.wasm command-references` |

When adding a command group, check the clean bootstrap copy for every script the group invokes.
Run `node tests/bootstrap.mjs dx.wasm --candidate --native` with the optional shells available to exercise their completion adapters.

The command runner and clean bootstrap default to at most 16 workers, bounded by available CPUs and one GiB of available memory per worker.
Use `--timings` to report each group’s output and duration as soon as it finishes, followed by the total wall time.
Group durations overlap in parallel runs.
Run `tests/commands.sh command-runner` after scheduling changes to check phase order, locking and failure handling.
Use `--jobs 1` to isolate groups and `--jobs 4` for a four-group run.
The launcher and local compiler groups can still run independent checks inside separate copies of the checkout.
When a worker fails, wait for its exit and the other check to finish before removing either copy.
Use `node --test tests/bootstrap-worker.test.mjs` to check failure order and cleanup.
Without `--timings`, results print in the order requested.
A failed group reports its name and exit code and the suite returns a failure after collecting the other results.
When limiting output, save both streams to a temporary log and check the exit status.
A trailing timing summary can hide the failing group and its diagnostics.

For isolated integration work, unpack `git archive HEAD` into a fresh temporary directory and overlay the intended edits.
Include new files and the trusted seed explicitly.
A partial copy can miss build inputs such as the scanner corpora or the example programs read by documentation checks.
Compare the candidate sources or compiler bytes with the main checkout before relying on the result.

Keep tests that consume one another’s files in the same group.
Each [shell group](../../../../tests/commands) creates a fresh working directory.
Verify driver changes in a checkout with no `_build` directory as well as with cached artifacts.

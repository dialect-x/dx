# Checker sessions, caches and startup

[Documentation](../../../../../docs/index.md) · [Compiler tooling](../tooling.md) · [Glossary](../../../../../docs/glossary.md)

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
The [launcher tests](../../../../../tests/local-compiler.mjs) restore modification times after changing a compiler and a source file.

On Linux a loose file can use `check-inputs`, `build-inputs` or `module-inputs` with `-- --proof ROOT REPO CHECKSUMS`.
To measure a first build, unset `DX_COMPILER` and use the installed command or a verified checkout with a new entry path.
Test direct checks, builds and runs with an empty cache and with prior host records in `dx-modules-v2` and `dx-standalone-v2`.
Block Node for the first invocation and block compiler startup for the repeat.
For explicit compiler runs, replace the selected file at the same path and restore its timestamp to check that only matching compiler bytes can reuse the record.
The launcher verifies a private copy of the compiler and passes the seed checksum and any checkout inputs in `sha256sum` order.
The compiler combines these with digests of the sources it read and returns the same record as `saveProof`.
For a plain command or module the compiler emits the binary on stdout and its digest and record on stderr.
Only a successful compiler process with the matching command or module digest header can supply a reusable binary.
For commands retaining clock, process or TCP imports, prefix the ordered checksums with the exact record tag and a newline.
List retained imports in clock, process and TCP order as in `dx-clock-process-tcp-v1` and check each grant after every hit.
Run `node tests/launcher.mjs --compiler FILE.wasm --cache` to exercise both indirect and extensionless scripts.
Preserve the shebang when replacing an extensionless fixture so the launcher reaches host selection.
A `dx-build-v1` digest allows one Wasm or WAT build of a command with retained custom host imports.
Keep this result out of the run cache and check grants again at execution.
The launcher validates and hashes its private copy before publishing the module and then the record.
A concurrent edit can land before the launcher publishes the record.
Never reopen source files to compute the digests of an earlier check or build.
Use the `local-compiler` group to exercise an edit during publication, compare a fresh record and check cleanup on failure.

For [selector sessions](../../../dx/references/commands/selectors.md#selector-sessions), measure both interactive requests and a continuous batch from launch to exit.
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
Run `./dx test compiler/rename.test.dx compiler/adapter.test.dx` after changing preview reuse.
Compare [rename timings](../../../../../bench/locations.md#renaming-and-type-queries) in both adapter orders and separate the first request from repeated previews.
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
See the [session helper](../../../../../tests/check-session.mjs) and run `node tests/check-session.mjs --compiler FILE.wasm --names` for standard library diagnostics.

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

Add repeated position assertions to the [local definition checks](../../../../../tests/commands/local-definitions.sh) so edits also test cache invalidation.
Use [repository queries](../../../../../tests/fixtures/repository-queries.dx) for offsets anchored to unique fragments in existing sources.
Use `tests/commands.sh snapshots` to check the compiler’s call and binding reports through the analysis library.
When sharing imported signatures, test two call sites and a dependency whose annotations resolve back into the recorded file.
Check that both calls retain their destinations and the annotations still produce reports.
Keep one-shot commands for output formatting, exit codes and launcher diagnostics.
Use `--growth` when changing specialization through trait defaults.
Use `--derivations` for inherited requirements on derived implementations, including unused declarations and partially specialized receivers.
Run `tests/run-wasm.sh --compiler dx.wasm table-limits limits-command` to validate unsigned Wasm32 limits without allocating large tables.
Use `--constructors` for generic binding and call queries after edits.
Use `--bindings` for initializer diagnostics and the first malformed entry in a sequential binding list.
With `--compiler dx.wasm --bindings`, renaming a shadowing local must change both the inferred callback parameter type and the selected definition in fresh and resident queries.
Use `--results` to compare private return annotations across edits to helpers and their callers.
The command suite already runs the session and reachability groups.
Use `bench/check-session.sh` for first, unchanged, valid and invalid edit timings.
Add `--wasm` for edits in a library-heavy tool or `--payments` for a script with derived decoders.
After changing local imports in `tools/wasm-to-dx.dx` or `tests/fixtures/cli/json-total.dx`, run the matching workload and check that its temporary project includes each dependency.
Use `--large` to edit an imported compiler file while checking `lookup.dx`.
Compare invalid edits separately from unchanged diagnostics and repairs.

When probing compiler sessions with `DX_SCALAR_HOST=session`, a build or test can issue `DXSCALAR1` requests before returning its JSON reply.
Follow [the session host](../../../../../tools/standalone-session.mjs) and start a fresh list of scalar answers for each public request.

The [native publisher](../../../../../tools/build-host.c) sets `DX_SCALAR_HOST=binary` on its private compiler pipe.
Read each `DXSCALAR2 ID SNAPSHOT KIND SIZE` line followed by exactly SIZE bytes of core Wasm.
Return `DXRESULT2 ID SNAPSHOT STATUS HEX` on one line with a dash for an empty payload.
Use [the shared engine options](../../../../../tools/scalar-options.txt) and the trusted wrapper for the requested type.
Rebuild with `tools/build-host.sh` after changing the options, host or script runners.
It links [the native command runner](../../../../../tools/native-command.c) into the publisher and installs hard links named `lib/clock-host`, `lib/process-host`, `lib/clock-process-host`, `lib/tcp-host`, `lib/read-host` and `lib/write-host`.
On Apple Silicon and Linux ARM64 the same build script installs only the directory and process runners under a platform directory.
All three systems use the same [grant reader](../../../../../tools/script-host.h).
When adding an entry point, update `.gitignore` and check `git status --short` after rebuilding the host.
Use `CC=false` and a missing `WASMTIME_C_API` path to verify execution with a clock grant, repeated executable grants or a single directory grant independently of the temporary runner.
For TCP, block Node and exercise both port grants through [installed scripts](../../../../../tests/release-loop.sh).
Include `--compiler FILE --source-map --target NAME` because mapped library targets can bypass loose-file cache proofs.
Test with Node blocked on the resident command and compare against fresh builds that retain their regular evaluator.
The [installed checks](../../../../../tests/build-session.mjs) also pipeline a failed computation and verify recovery.

For Wasmtime guest sampling, build the command with `--source-map` to retain function names.
Specify the sampling interval with a unit as in `--profile=guest,profile.json,1ms` and check that the profile contains samples.
A bare `1` means one second and can leave short runs empty.
Keep the profile in a private system temporary directory and check its size before parsing.
Host call markers can make even a short profile several gigabytes.
Read only the sample, stack, frame and function tables and the string table when possible.
For a single Wasmtime thread, memory-map the file and check whether the `markers` table immediately precedes `nativeSymbols`.
If so, omit that byte range before decoding JSON and verify the sample count and function names.
For a long project scan, start with a small fixture or profile the mapped command through `commandResult` in [the test host](../../../../../tests/fixture.mjs) under `node --cpu-prof --cpu-prof-dir="$work"`.
Use `fixtureResult` for a single source query.
Increasing the guest sampling interval does not bound the number of host markers.
Check that the bytes match Wasmtime and repeat the comparison there without instrumentation because profiling can change allocation costs.

Keep the compiler host target separate from the dX output target.
When changing host backends, verify stdout, stderr and status for successful and failing commands with `tests/commands.sh launcher`.

When measuring script startup, include `bench/warm-run.sh --runs-only --grants 9` on Linux with the C SDK.
Plain scripts and granted scripts use different hosts.
Verify engine cache reuse across separate processes with different grants.
Check module files in an isolated cache, since usage counters update asynchronously.
Keep the baseline launcher’s C headers together when comparing revisions.
Run `tests/commands.sh --native files directory clock process-host packaging` for binary stdin, grant changes and standalone execution.
When changing native packaging, check a cold build and a second build with different grants against the same Wasm record.
The [installed package check](../../../../../tests/release-loop.sh) compares the record inode and runs each executable with an empty `PATH`.
Also package stdin with an explicit compiler to cover the direct `build -- --native` response outside the cache.

When caching parsed source metadata, run a check and a mapped command build on unchanged inputs in one session, then switch back.
Include a user import.
Verify both files retain their positions and plain compilation emits no markers.
For repeated calls, compare [compiler snapshots](../../../../../bench/emission.md#repeated-call-positions) with identical output options.

# Rebuilding the compiler

[Documentation](../../../../../docs/index.md) · [Compiler testing](../migration.md) · [Glossary](../../../../../docs/glossary.md)

On Linux amd64, run `tools/bootstrap.sh NEW_DIRECTORY [TRUSTED_COMMAND.wasm]` to reproduce both compilers without Node.
The dX driver crosses the WasmGC module boundary with paths and source arrays so private workspace types stay inside the adapter.
The native clean bootstrap compares both files against independent builds with Node absent from the driver's path.
From a release checkout, run `tools/check-release.sh --local release` on the downloaded files and extract `release/dx-tools.tar.gz`.
Use `tools/bootstrap.sh --check-package dx-tools` on Linux amd64 and Apple Silicon macOS to [reproduce the pristine archive](../../../../../docs/guide/compiler.md#reproduce-a-downloaded-toolchain) before running its launcher.

With a trusted command seed, run `tools/bootstrap.sh --command OUTPUT.wasm SEED.wasm` or `tools/bootstrap.sh --module OUTPUT.wasm SEED.wasm` for a single generation without Node.
The [single-output checks](../../../../../tests/bootstrap-command.sh) compare both outputs and cover competing writers.
When changing a shell command used by these checks, verify it under the limited `PATH` in [the native bootstrap](../../../../../tests/bootstrap.mjs).
Include a focused model for each new mutation mode so the check exercises its shell dependencies without Node.
To reuse the driver from a trusted directory build, run `tools/bootstrap.sh --command OUTPUT.wasm --from-adapter DIR/adapter.wasm DIR/bootstrap.wasm`.
Use `--module` for an adapter output.
Only the adapter and driver path requires wasm-tools.
For the command path, run the portable bootstrap without wasm-tools to exercise [interface checks](../../../../../tools/bootstrap-interface.dx) and Wasmtime validation.
With only an adapter seed, use `node tests/bootstrap.mjs ADAPTER.wasm --save-command OUTPUT.wasm` to recover a verified command.
For repeated edits prefer a trusted import-free adapter seed when available.
After using a newer language feature in the compiler or its dependencies, build once with the [pinned release](../../../../../spec.md#current-bootstrap) before starting the full suite.
For v0.2.0, pass null references explicitly at the call site with their concrete type, such as `(ref/null signature/Contract)`.
Inferred `(ref/null _)` expressions and null defaults arrived after that release.
Use `verify/effect.sh --compiler COMMAND.wasm --model constructorAliases --mutate` to run both checkers from the same inputs.
Compare the candidate with a command-seeded rebuild from the same revision when changing seed formats.
Run `node tests/bootstrap.mjs SEED.wasm` for a clean rebuild with an older trusted compiler.
This copies the working sources into an isolated checkout, compares the second and third builds and runs the dX and documentation tests.
On Linux amd64 the native suites use the verified command and adapter from one directory build with Node absent from the bootstrap path.
The portable run builds the standalone adapter alongside the first `hello.dx` build that warms the launcher.
Both paths use the warm launcher to build a second adapter and the remaining examples.
Drain both build pools before the failure check edits `compiler/adapter.dx` so every process sees a consistent source tree.
Discovery, application suites, documentation and compiler checks run independently after source restoration and compiler reproduction.
The build, verification and native command phases share a concurrency limit.
For `--native` or `--native-wasm`, the eight portable checks and the Wasm fixtures can run together with at least 16 slots.
The Wasm runner uses the remaining slots and has its own path to the native tools.
With fewer slots the bootstrap runs Wasm afterward using the full limit.
The default uses up to 16 available CPUs and budgets one GiB of available memory per worker with a minimum of one worker.
Pass `--check-jobs N` to select a positive limit or `--check-jobs 1` to run each pool serially.
The nested `dx test` invocations retain their own scheduling.
Keep suite outputs outside the checkout so test discovery sees the same files regardless of timing.
Each suite receives a private `TMPDIR` and `DX_CACHE_DIR`.
Standard output replays in declaration order after the workers finish and standard error streams immediately.
Run `node --test tests/*.test.mjs` when changing failure handling or worker isolation.
When a benchmark or test edits a copied tree, pass the names of the files it changes to [copyForEdits](../../../../../tests/editable-copy.mjs).
A recursive copy alone can preserve a symlink back to the original source.

Add `--keep-adapter ADAPTER.wasm` with a fresh destination to reuse the verified module for later edits.
Add `--save-command COMMAND.wasm` to package the verified command directly with `tools/release.sh`.
Use distinct new paths when saving both outputs.
The clean test compares the adapter against the launcher build and checks that it reproduces itself and the command before saving it.
After changing emission, rebuild the first adapter with itself before comparing it to the saved adapter.
The first build still uses the previous compiler’s emission rules.
Compare full runs with the same seed, worker limit and engine cache policy.
The native compiler pair timing includes both self-builds and helper generation.
The portable timings separate the command generations and include the standalone adapter build in the example pool.
The `--commands-only` shortcut skips the rebuild and cannot save either output.
Use `--native` for both native suites locally.
The release workflow runs `--candidate --native-wasm` and `--commands-only` in parallel on the same downloaded compiler.
The first job checks that the rebuilt compiler matches the download byte for byte before running the Wasm suite.
The second job can expose command failures without waiting for the rebuild.
Pass `--candidate` only for an artifact emitted by this exact source revision.
After an emitter change, a single build with an older seed still reflects that seed’s encoding.
To check whether a refactor changed code generation, compile one frozen source tree with both compiler versions and compare those outputs.
The cached launcher binary is itself a seed output and can differ from both.
Rebuild once with the resulting compiler before checking a candidate.
A candidate must reproduce itself on its first rebuild.

When a compiler response changes, exercise that command with the pinned release as the checkout seed in a fresh cache.
Leave `DX_COMPILER` unset for this run and repeat with the pinned release selected explicitly.
Check tools that build helpers directly with the seed, including `./dx deps --json --wit tests/fixtures/component/viewport`.
A clean bootstrap can pass after replacing the seed with the rebuilt compiler while the original seed still fails on a helper.
The [launcher checks](../../../../../tests/launcher.mjs) expect incompatible fetch plans and source maps to fail before replacing files.

When trying new syntax in a standard library module used by the compiler, preserve its namespace in a temporary checkout with its own launcher and `std/` tree.
A loose copy can introduce a second nominal type when dependencies import the original module.
Check the edited module and a consumer with the rebuilt compiler and verify the supported seed can still load them before adopting the syntax there.

Use `node tests/bootstrap.mjs lib/dx.wasm --save-command OUTPUT.wasm` to rebuild the release compiler and build every example.
Check each standard module directly with `for file in std/*.dx; do ./dx check --compiler OUTPUT.wasm "$file" || exit 1; done` to include private helpers that imports can skip.
Compare a failing standard module with the same code reached through an import.
If only the direct check fails, inspect its namespace in `tools/standalone.mjs` and check for unused bodies before changing the library.
When a command depends on time or child processes, compare both builds with identical deterministic hosts as in the `time` example.
Build the initial command with `./dx build` and run it through Wasmtime to avoid a dependency on the native C SDK.
Run `tools/release.sh FILE.wasm NEW_DIRECTORY` on a Linux host with GNU tar and gzip to build the seed and toolchain assets.
For releases from v0.39.0, [build the editor downloads](../../../../../docs/spec/self-checks.md#editor-downloads) in the same directory before comparing all eight files.
After adding packaged examples or tools, run `bash tests/release-downloads.sh DIRECTORY` to check the archive members against the expected files before the upgrade tests.
Check the actual archive with `tests/release.sh DIRECTORY --native` before publishing.
When a test reads a new fixture format, include it in the clean bootstrap copy and verify with `node tests/bootstrap.mjs FILE.wasm --candidate --native`.
A passing checkout test alone can hide missing files.
Run portable example builds using only the tools in the [bootstrap path](../../../../../tests/bootstrap.mjs).
Keep commands that check WIT or build components in the native groups where `wasm-tools` is available.
Keep routine commits untagged.
Rehearse locally before pushing a `vX.Y.Z-rc.N` tag for the [hosted checks](../../../../../.github/workflows/compiler-release.yml).
After all three native jobs and the grammar pass, push the final version tag at the verified commit.
Follow the [release checklist](../../../../../docs/spec/organization.md#publishing-a-milestone) and keep the package until `tools/check-release.sh --with-editor --latest VERSION DIRECTORY` verifies the public downloads.
Run `tools/check-milestones.sh` after closing the corresponding GitHub milestone.

Keep the compiler and library sources unchanged until the run finishes.
First compare the standalone WASI command with its own rebuild.
Give each check its own fixtures outside the checkout so recursive discovery sees only the project’s suites.
Wait for every started check before removing the compiler, including on failure.
Run `tests/commands.sh command-runner` after changing phase ordering or failure handling.
The runtime, ABI and large recovery groups load the selected command once per process.
Keep a fresh WASI instance and private import tree per query.
Use Wasmtime for depth checks and for the launcher and direct CLI assertions.
Use the rebuilt command to emit the in-memory seed so that a successful rebuild also has to compile a different entry.
Build the [host interface](../../../../../compiler/adapter.dx) with `./dx build --module compiler/adapter.dx -o FILE.wasm`.
Its public functions and fixed transfer page define the Wasm interface used by [the JavaScript binding](../../../../../tools/in-memory.mjs).
After changing the transfer interface, use the command seed to rebuild the adapter before using it as an in-memory seed.
Keep signed offsets at 32 bits when packing UTF-16 input.
Test an odd final page, a surrogate pair across pages and attempted writes through both the input handle and the returned text.
Run `node tests/in-memory.mjs FILE.wasm` to verify the module without bootstrapping another generation.
An optional second path receives a new command built from `examples/hello.dx`.
Compare that file with a separate `./dx build --compiler COMMAND.wasm examples/hello.dx -o REFERENCE.wasm` using `cmp`.
When replacing a wrapper with a Wasm re-export, migrate dX callers to the defining module and run `./dx test compiler/pipeline.test.dx`.
The exported Wasm name alone does not define a dX binding.
Use `compiler.snapshot(files)` for repeated builds from fixed sources.
The snapshot exposes `compile(entry, names)` for selected exports, `compile(entry)` for plain modules and `buildCommand(entry)` for WASI commands.
Use [check and position queries](../lookup/positions.md) for editor requests against the same sources.
For effect query changes, compare named roots and structural selections with `node tests/editor.mjs FILE.wasm COMMAND.wasm`.
Run `verify/effect.sh --compiler COMMAND.wasm --mutate --model callbacks --model genericResults --model partial --model payloads` to exercise reporting, specialization and collision checks together.
Use `tools/bootstrap.sh --module NEXT.wasm --from-adapter FILE.wasm DRIVER.wasm` to rebuild the adapter or select `--command` for the command.
The clean rebuild independently exercises both in-memory builds with an empty `PATH`.
Compare bytes with an independent build and execute the command with real arguments.
Keep source preparation, export checks and editor state in [pipeline.dx](../../../../../compiler/pipeline.dx) so inspection tools can use them without importing the Wasm emitter.
Share command and module builds through [build.dx](../../../../../compiler/build.dx) and keep CLI dependencies in `lookup.dx`.
Use `build/prepared` to lower an editor snapshot.
Its call to `pipeline/with-build` checks the current graph and records an eligible baseline only after lowering succeeds.
Plain modules retain declared function imports from the source graph even if no exported function calls them.
Check `WebAssembly.Module.imports` on the actual plain module because selecting individual functions with `emit` can hide an unwanted dependency.
[Seed preparation](../../../../../tests/seed.mjs) builds the module and captures source snapshots.
The [fresh process](../../../../../tests/self-host-check.mjs) runs from a temporary directory with an empty `PATH`.
The two following generations take source text through the same in-memory loader.
Build both generations with the declared module interface so they export the transfer memory.
Use [rebuild](../../../../../tests/rebuild.mjs) to compare both generations with the original CLI output and reuse the last instance.
Run `node tests/signatures.mjs --compiler COMMAND.wasm --core --adapter ADAPTER.wasm` to exercise this check with a specific pair.
Use [the in-memory tests](../../../../../tests/in-memory.mjs) to compare selected functions with declared exports on a module that exports only functions.
Change the contents and imports at the same path across requests, remove a definition and follow failures with a successful request.
This catches stale state that isolated compiler runs miss.

Run `node tests/compiler-tools.mjs ADAPTER.wasm COMMAND.wasm` to exercise the tool checks without rebuilding the compiler.
Pass the matching adapter and command from the same checkout.
When changing a standard function exported by the [in-memory probe](../../../../../tests/self-host-check.mjs), pass every argument from the host, including defaulted options.
Construct typed option values in the dX probe so JavaScript need not know their WasmGC layout.
Use the pinned seed to rebuild first because running a newer test corpus directly on the seed can reject valid programs.
Compare diagnostics with explicit expectations so the clean bootstrap can detect drift independently.
When adding a test input outside the usual source extensions, include it in the clean copy in `tests/bootstrap.mjs`.

For command migration, separate the pure transformation from host I/O as in [the JSON adapter](../../../../../tools/json-sexp.dx).
Compile the real source graph and assert that the pure export has no imports.
Compile `main` separately and verify its exact WASI imports.
Also exercise `build` through the standalone command and run the output without `--invoke`.
Check stdout byte for byte so the host cannot accidentally append a unit result.
Run it with input that crosses a read boundary and compare success output, failure diagnostics and exit status with the production command.
Keep Wasmtime in the parent process so the fresh compiler process still runs with an empty `PATH`.

Run `node tests/signatures.mjs --exports` first for export order, shared helpers, argument normalization and the reader fixture.
Run `node tests/signatures.mjs --emit` to compare every emission request with the dX command built from the checkout.
The in-memory compiler requires a relative `.dx` entry path.
When comparing it with stdin, normalize the entry filename in both primary and secondary locations and preserve imported paths, coordinates and messages.
Use `node tests/signatures.mjs --compiler FILE.wasm --implementations --adapter ADAPTER.wasm` for the overlap cases.
A focused run with only `--compiler` skips the adapter comparison.
Run `tests/commands.sh type-query` when changing lookup errors.
Name the declaration kind in a diagnostic even when several query verbs select that kind.

If a rebuild fails, emit the nearest failing stage separately.
Start with `source/load`, `symbol/collect`, `program/check` and `emit/module` in dependency order.
Use the declaring file as `--entry` and the unqualified function name after `emit`.
Keep the entry namespace consistent across modules that exchange nominal types.
An entry’s local declarations and the same declarations imported from elsewhere can have different identity markers.

# Command integration tests

[Documentation](../../../../../docs/index.md) · [Compiler tooling](../tooling.md) · [Glossary](../../../../../docs/glossary.md)

Keep command-specific shell functions in the corresponding [test](../../../../../tools/test-command.sh) or [evaluation](../../../../../tools/eval-command.sh) script.
When splitting the launcher, update [distribution](../../../../../tools/distribute.sh) and check an unrelated command with the deferred files absent.
Keep helpers used by focused tests above the early return in the test script.
When changing how a test runner selects its compiler or forwards arguments, run `tests/commands.sh command-runner` to check the [isolated driver tests](../../../../../tests/command-runner.mjs) before full integration.
Use [command-groups.txt](../../../../../tests/command-groups.txt) for the mixed runner's ordered inventory.
Run `tests/commands.sh --scripts --list` to preview the script groups in that order.
On Linux amd64 with the build and test hosts, use `tests/commands.sh --scripts --native --timings` to detect Node fallbacks across the entire selection.
Each row lists the scope (`all`, `native` or `linux-amd64`), group name and runner with its arguments.
Use `@compiler` for the selected compiler path and `@native` or `@timings` for conditional flags.
The `emit` and `edit` runners select individual emission checks and checker scenarios.
Register a focused shell group as `all NAME script PATH` with an optional `--native` flag.
Use `--check` for proof inputs without the solver and `--compiler` to pass the selected compiler as a command argument.
The `--exports` flag forwards the selected compiler to the Wasm runner.
An explicit `--native` selection can include a `native NAME bash PATH` group without starting Node.
For example, `tests/commands.sh --native clock process-host` runs both Bash scripts directly.
An extra argument in the inventory or a mixed request still uses the full runner.
Run `tests/commands.sh script-runner GROUP` with Node blocked and `tests/commands.sh command-runner GROUP` for mixed dispatch.
After moving a handler, check both a single file and discovery with the installed launcher and Node blocked.
After changing [package contents](../../../../../tools/distribute.sh), run `node tests/launcher.mjs --compiler FILE.wasm --listings` to check the exact Wasm inventory and the listing paths with and without the test helpers.
Run `bash tests/portable-test.sh BUNDLE` before installing the native test host to check the [portable test runner](../../../../../docs/spec/tests.md#portable-test-execution).
Use `bash tests/release-project.sh RELEASE_DIRECTORY` to block Node across the portable Linux amd64 project checks.
Add `--native` to compare both guest output streams and status with the installed native test host.
For a focused comparison run `bash tests/guest-output.sh BUNDLE NEW_DIRECTORY` before native installation and repeat with the same directory and `--compare` afterward.
Keep shared release fixtures in `tests/release-loop.sh` so installation and extracted packages exercise the same inputs.
On Bash 3.2, `set -e` can continue after a failed bare subshell.
For an isolated check, define `check_case() ( ... )` and call `check_case` as a standalone command.
Force a failure inside the check and verify that the enclosing script exits before the next step.
When files must differ in the release checks, use `expect_status 1 cmp -s before after` to reject equal files and comparison errors.
A standalone `! cmp -s before after` lets the script continue in both cases under `set -e` on Bash 3.2 and 5.
Run `tests/commands.sh lint` to check the release example and annotation cases against a checkout.
When changing manifest syntax or diagnostics, run `./dx test compiler/manifest.test.dx` before the `deps` and `libraries` command groups.
For launcher changes with a portable fallback, use `node tests/bootstrap.mjs FILE.wasm --commands-only GROUP` to exercise it in a clean checkout without the local build host.
When a command group reads a fixture outside the copied source directories, add it to the [bootstrap inputs](../../../../../tests/bootstrap.mjs) and verify the group in a clean native run.

For changes to the [test reporter](../../../../../compiler/test-output.dx), run `./dx test compiler/test-output.test.dx` and check that stderr stays empty in portable discovery.
Keep decoding in the session formatter independent of CLI error reporting so a pure suite does not acquire WASI imports.
Time the first reply while the worker is still running so process shutdown stays outside the measurement.

On Linux the [bootstrap](../../../../../tests/bootstrap.mjs) gives command checks a private `XDG_CACHE_HOME` by default.
For repeated runs, add `--engine-cache DIR` to share Wasmtime’s compiled code across clean checkouts.
Pass a dedicated directory under your control to both `--native-wasm` and `--commands-only` to reuse the same engine cache.
The bootstrap creates `DIR/wasmtime` and still gives each run a fresh home and separate dX caches.
Record whether the cache already contains the command when timing these groups.
Omit the option when checking cold startup.

When run directly on Linux, the `local-compiler` and `launcher` groups can share the caller's existing writable `~/.cache/wasmtime` directory.
Their temporary homes link only that directory and retain separate compiler fixtures.
The link requires an absolute home, unset `XDG_CACHE_HOME` and `XDG_CONFIG_HOME`, no Wasmtime configuration file and `DX_NATIVE_CACHE` other than `0`.
For a cold run, set `XDG_CACHE_HOME` to a new, empty absolute directory.

Treat a compiler supplied with `--compiler` as read-only even when it is a symlink.
For replacement tests, write its bytes to an exclusive regular file in the fixture and verify that the original bytes and modification time survive a run with a linked compiler.

To include [effect mutations](../../../../../verify/mutations.md), run `tests/commands.sh --compiler FILE.wasm --mutate effect-model` or add `--mutate` to a full command run.
The bootstrap accepts `--mutate` with `--native` or `--commands-only`.
The full native run reuses the adapter verified during bootstrap.
For split runs, add `--shared-adapter FILE.wasm` to `--commands-only` when a separate bootstrap checks the command and adapter against the same sources.
Compare both files byte for byte with the independent outputs before accepting the result.
The verifier checks ordinary programs once and reuses their predictions for the mutants.
Keep separate compiler and adapter invocations when comparing the two entry points.

When timing [mutation builds](../../../../../verify/effect-mutation.sh), use `--jobs 1` for serial execution and repeat in reverse order.
Compare output bytes for every edit and record elapsed time, CPU time and peak memory for each process.

After changing compiler selection, test the packaged archive with `tests/release.sh RELEASE_DIRECTORY` and the affected checkout groups with `node tests/bootstrap.mjs FILE.wasm --commands-only GROUP ...`.

Run `node tests/self-host-suite.mjs FILE.wasm "$work/suites"` from the checkout with a fresh directory name inside your temporary workspace.
The [suite checks](../../../../../tests/self-host-suite.mjs) inspect the generated module, match discovered names against execution and exercise failing tests.
They also pass absolute test roots in reverse order and verify that the listing keeps the supplied paths, argument order and source locations.
Run the full suite before listing it to reuse the compiled test bodies and source locations.
Keep a separate cold listing check for the path that skips code generation.
Keep a regression test in the compiler suite or a standalone runtime group.
When recovery gains a feature, check the full `wasm-interface` group for older rejection cases even if the focused group passes.
For module stdin checks, use a compiler rebuilt from the current sources.
Test a real pipeline under `set -o pipefail` and check both exit status and final byte count on failure.
When checking help under `pipefail`, capture the complete output before using `grep -q` so an early match cannot give the launcher SIGPIPE.
When changing CLI help, update the exact output checks in [verify/help.dx](../../../../../verify/help.dx) and run `tests/commands.sh offline-help`.
A stream has no persistent entry path, so bypass the file cache and keep stdin separate from the resident session protocol.

For recovery launcher changes, run `tests/commands.sh --compiler FILE.wasm recover-format`.
This compares WAT and binary recovery for whole modules and selected exports.
Use the `launcher` command group to verify that binary recovery still works without `wasm-tools`.

Run `node tests/application.mjs FILE.wasm` to build and exercise the selected applications.
The clean bootstrap passes its existing output directory as the second argument.
Register top-level module examples in `moduleExamples` in [application.mjs](../../../../../tests/application.mjs).
Use Wasmtime for ordinary command checks and the Node WASI host with `returnOnExit` when checking exit codes above 125.
Wasmtime 48 rejects higher codes before the test can observe a signal exit such as 143.
Include any required host adapter in the clean checkout and run the example against the rebuilt module.
See the [supervisor tests](https://github.com/dialect-x/app/blob/main/tests/supervise.mjs) for a timer-driven host check.

Use `tests/commands.sh` for portable command checks and `tests/commands.sh --native` for the full Linux x86-64 run.
On Linux ARM64 and Apple Silicon macOS, run `tests/commands.sh --native clock process-host` with the [Wasmtime C SDK](../../../../../docs/guide/scripts.md#native-build-tools).
Run `tests/commands.sh --native checkout-commands` for one-shot commands with an unusable cache and Node blocked.
Change a diagnostic in the isolated compiler to distinguish a successful rebuild from accidentally running the seed.

Run `tests/commands.sh --native check-session` for resident checks of loose files, compiler sources, the standard library and local and workspace libraries.
The native checker boots an isolated checkout with Node blocked.
Before installing a native build host, run `bash tests/portable-check.sh BUNDLE` on Linux amd64 to exercise the [portable sessions](../../../../../tools/portable-session.sh) across directory replacement, manifest changes, failed builds and repeated tests.
Run `node tests/build-session.mjs --compiler BUNDLE/lib/dx.wasm --launcher BUNDLE/dx` before installing the native host to exercise portable publication and invalid worker replies.
When adding a packaged helper, update the expected library inventory in [the launcher test](../../../../../tests/launcher.mjs) and run `tests/commands.sh launcher`.
Each check comparison starts a fresh dX checker while the native session stays open across edits.
For direct toolchain builds this group compares the published module with the general builder and checks preservation after a failed edit.
The two library cases run in separate directories and can run concurrently.
Use `--jobs 1` to serialize them.
Run `tests/commands.sh --native build-session` for checkout compiler selection with Node blocked from the first build.
With at least six CPU and memory slots it runs checkout checks alongside standalone builds.
Each group of three slots allows one library build at a time across the four combinations of workspace selection and output kind.
Use `tests/commands.sh --native --jobs 1 build-session` to serialize the checks.
When changing validation reuse, exercise a valid frame, an identical repeat, two identical malformed frames of the same size and a repair in one session.
The test changes a compiler input during Wasm validation and checks that the previous proof survives.
It checks stale inputs with restored timestamps, compiler aliases introduced during the session and a directory grant change after replacing the cached command.
Pass `--list` with either mode to see the available groups.
Group names select the same checks used by the full suite.
Both runners select the checkout compiler before assigning each suite a private `DX_CACHE_DIR` under the system temporary directory.
Use `--compiler FILE.wasm` to select a specific compiler.
For launcher integration, use the default checkout rebuild unless testing a specific version.
The pinned bootstrap command can lack newer queries such as `fetch`.
The Wasm runner accepts the selector after `--modules`, `--runtime` or `--abi`.
Check that `--list` works without a seed and that both default inventories match those for an explicit compiler.
Run `node tests/launcher.mjs --compiler FILE.wasm --builds` for direct publication, stdin builds and Linux amd64 source maps with wasm-tools.
Run `node tests/launcher.mjs --compiler FILE.wasm --cache` for distribution cache changes.
When testing invalidation on a restricted path, verify that the first run published an input record.
A private rebuild can produce the right output on every invocation without exercising the cache.
The [recovery fixture](../../../../../tests/launcher.mjs) supplies `grep` for the first source scan and a writable cache directory.
Run `node tests/launcher.mjs --compiler FILE.wasm --evaluation` on Linux amd64 with sha256sum for one-shot evaluation.
Use the shared reference session for single-line expressions when the installation stays unchanged.
Up to eight installed commands run concurrently with Node blocked, each compared with the reply at its input index.
For a serial run on Linux, prefix the focused command with `taskset -c 0` or select another single available CPU.
Keep helper removal and process tracing checks separate so each reference uses the intended files and executable path.
Wait for every active child to exit before restoring helpers, the trace wrapper or the Node executable, including after a failed comparison.
When changing the comparisons, check the arguments, exit status and both output streams for every installed invocation.
The full launcher suite separates direct commands and cache checks into private copies.
With at least six CPU and memory slots it also separates program checks.
With ten slots it gives sessions and one-shot evaluation their own copies.
When moving checks between workers, run the full launcher suite at each concurrency level and compare the completed checks.
On Linux, restrict CPU affinity with `taskset` to exercise the smaller configurations.
For Linux check or script startup changes, also run `tests/commands.sh local-compiler` to exercise the checkout path.
Use `node tests/local-compiler.mjs --compiler FILE.wasm --cold` on Linux with sha256sum and wasm-tools to isolate first requests with empty caches.
Use `--explicit` in place of `--cold` for explicit compiler selection.
With at least six CPU and memory slots the full group runs cold requests in a private checkout alongside compiler edits and explicit selection.
Keep the requests sequential within that checkout so only one cold rebuild uses its launch log at a time.
Verify a fast hit with Node blocked and verify fallback with a backdated edit of the same size.
When reusing compiled binaries, start with an empty launcher cache and let the command create its own proof.
Check which binary actually ran by recording its digest at launch.
Measure changed entries, changed dependencies and the first repeat separately because the cost of rejecting a cached check differs for each.
For a timing comparison, alternate the launchers with `bench/warm-run.sh --runs-only --streams 11 /path/to/previous/dx` using one compiler and separate tool directories.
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
`--commands-only` uses the supplied compiler directly.
When a command group needs syntax added since the pinned seed, obtain `FILE.wasm` from `node tools/local-compiler.mjs` or a clean bootstrap of the same checkout.
Passing `lib/dx.wasm` from an updated checkout can also fail without naming the compiler, such as `Missing reply` from `checkout-build`, so repeat the group without `--compiler` before debugging it.
When a test reads a new fixture or helper, check the copy filter in [tests/bootstrap.mjs](../../../../../tests/bootstrap.mjs).
Include files outside the copied extensions in `hostChecks` and verify the affected group in a clean bootstrap.
When changing distribution inputs, check the exact compiler and library file lists in `tests/launcher.mjs` and run these groups before full integration.
When splitting a tool module, also check the input list in `tests/compiler-tools.mjs` and run the adapter comparison if the split affects that fixture.
For tests that replace a compiler, copy its bytes into a new private file and check that the copy is a regular file before writing to it.
Use a symlink to a disposable read-only compiler to verify the original stays unchanged.
Omit group names to replay all native command groups.
This skips the compiler rebuild, example builds and runtime checks.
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
When changing host reachability, include a command and a [test suite](../../../../../tests/dx-test.mjs) whose only WASI import is `proc_exit`.
Both hosts require an exported memory and another call such as `cli/args` can mask its loss.
Check command import elimination with `command=true` or inspect the built command.
Plain modules can retain the whole set of host imports, so update their mock hosts to reject unexpected calls explicitly.
After adding a WASI import to `std/cli`, run `tests/run-wasm.sh --runtime --compiler FILE.wasm` to instantiate the [stream fixture](../../../../../tests/runtime.mjs) with the full host interface.
Use `tests/run-wasm.sh scoped-file` for open, short write, close, rename and cleanup failures.
Resolve diagnostic paths at the launcher boundary so `dx test --list` keeps the supplied file name.
Run `node tests/launcher.mjs --compiler FILE.wasm --listings` with the target Bash first on `PATH` to check a complete first line, empty input, an initial NUL and a write-only descriptor.
Before Bash 5, `read -n 0` consumes the first line.
Exercise `launcher`, `local-compiler`, `deps` and `dx-test` together when changing workspace handling.
Define shared launcher functions before the first command that can call them.
When moving a private compiler build, run `local-compiler` and `search-reuse` to exercise early dispatch with an unavailable cache.
Pass the requested workspace unchanged to the filesystem so it follows a link before processing a subsequent `..` component.
When inspecting WAT, match complete immediates in both flat and parenthesized instructions.

| Change | Focused command |
| --- | --- |
| Search or shared compiler startup | `tests/commands.sh search cold-tools search-reuse search-cache dx-test check-edits` |
| Declaration summaries and Markdown links | `tests/commands.sh documentation` |
| Manual rendering and section extraction | `tests/commands.sh manual` |
| Plugin catalog, nested Markdown examples and the first command project | `tests/commands.sh guide-examples` |
| Attached examples and source locations | `tests/commands.sh comment-examples` |
| Per-fence cache reuse and imported helper edits | `tests/commands.sh markdown-cache` |
| Saved Markdown discovery, replay and formatting | `tests/commands.sh markdown-fences` |
| General runner cache and test replay | `tests/commands.sh doc-test dx-test` |
| External scripts, imported diagnostics, sessions and clock access | `tests/commands.sh --compiler dx.wasm script` |
| Standalone compiler cache and diagnostics | `tests/commands.sh --compiler dx.wasm launcher check-edits callback-edits pattern-edits project-edits` |
| Basic CLI and repeated arguments | `tests/commands.sh arguments repeated` |
| Typed numeric, text and choice options | `tests/commands.sh option-reachability integer-options decimal-options duration-options text-options choice-options` |
| Subcommands, suggestions or completion | `tests/commands.sh subcommands test-report completion` |
| TCP grants, deadlines and descriptor cleanup | `tests/commands.sh --native tcp listener` |
| Embedded text extension, fuel and memory limits | `tests/commands.sh --native extension` |
| Files, environment or process grants | `tests/commands.sh --native files environment process-host clock` |
| Generated source positions | `tests/commands.sh --native run-map arithmetic-map source-map packaging` |
| Command test driver | `tests/commands.sh command-runner` |
| Callback construction and invocation order | `tests/commands.sh callback-order` |
| Returned closures and multi-result callbacks | `tests/commands.sh callback-results` |
| Callback fields, enum payloads and export errors | `tests/commands.sh callback-fields` |
| Bounded callback parameters and higher-order arguments | `tests/commands.sh callback-parameters` |
| External scripts, effect paths and annotation erasure | `tests/commands.sh script-effects` |
| Iterator, ordering and forwarded effects | `tests/commands.sh library-effects` |
| Widened function references | `tests/commands.sh reference-widening` |
| Sealed reader inputs, UTF-16 transfers and range pages | `tests/commands.sh span-pages` |
| Reader ranges over generated and repository inputs | `tests/commands.sh span-corpus` |
| Inferred locals, mapped traps and Unicode source positions | `tests/commands.sh local-inference` |
| Deep projections, control flow and bindings | `tests/commands.sh expression-depth` |
| Deep enum and record constructors | `tests/commands.sh constructor-depth` |
| Batch scheduling and deadline diagnostics | [Run the application checks](https://github.com/dialect-x/app#check-a-change). |
| Namespace traversal, module names and graph diagnostics | `tests/commands.sh dependency-graph` |
| JSON conversion and tagged records | `tests/commands.sh tree-query` |
| Directory discovery, JSON projections and manifests | `tests/commands.sh tree-tools` |
| Standalone workspace grants and source tools | `tests/commands.sh --compiler dx.wasm libraries test-report completion format-errors` |
| Standalone callback and global references | `tests/commands.sh --compiler dx.wasm remapped-references` |
| Private and cross-module type markers | `tests/commands.sh --compiler dx.wasm command-markers` |

When adding a command group, check the clean bootstrap copy for every script the group invokes.
Run `node tests/bootstrap.mjs dx.wasm --candidate --native` with the optional shells available to exercise their completion adapters.

The full command runner and clean bootstrap default to at most 16 workers, bounded by available CPUs and one GiB of available memory per worker.
The [focused shell runner](../../../../../tests/commands.sh) defaults to the online processor count and starts a waiting group as soon as a worker finishes.
Use `--timings` to report each group’s output and duration as soon as it finishes, followed by the total wall time.
Group durations overlap in parallel runs.
Check completion order to see which group delayed the finish, since durations exclude time spent waiting for a worker.
Run `tests/commands.sh script-runner` and `tests/commands.sh command-runner` after scheduling changes to check completion order, locking and failure handling.
Use `--jobs 1` to isolate groups and `--jobs 4` for a four-group run.
The launcher, local compiler and `dx-test` groups can still run independent checks in separate workspaces.
If a native test unexpectedly falls back to Node after library edits, run `tools/test-host.sh --check` and use `tools/test-host.sh --refresh` for stale helpers.
Run `tests/commands.sh --native checkout-commands` to verify that imported modules invalidate the helpers and unrelated edits leave them current.
When changing the handling of stale test helpers, also run `DX_COMPILER="$PWD/lib/dx.wasm" node tests/test-host.mjs pages` with a current compiler.
The [page checks](../../../../../tests/test-host.mjs) change the reader source, record module, native host source and executable separately.
Check the Markdown output and the evaluator’s fallback independently.

For quick feedback on mixed Markdown and directory requests, run `DX_COMPILER="$PWD/lib/dx.wasm" node tests/test-host.mjs mixed` with a current compiler.
The same command accepts `core`, `scalarStream`, `unsaved`, `checks`, `mixed`, `discovery`, `filtered`, `cache`, `examples`, `library`, `workspace`, `modules`, `loose`, `pool` and `pages` in any combination.
Use `core` for all three single-file groups or choose `focused` for one-shot tests, `sessions` for resident edits and undo or `poolEdits` for pooled data and host changes.
Each group keeps the edits in order and checks them against fresh general runner processes.
Use `scalarStream` after changing evaluation helpers to compare the native session with the hosted evaluator, including traps and missing helpers.
The independent streams use up to eight processes in total for native and hosted evaluation.
Wait for all readers to finish before modifying the shared helpers.
When checking the parallel run against a serial trace, compare inputs and replies per stream because completion order varies.
The native host checks use up to ten batches with independent scratch directories and cold dX caches.
Parallel batches share one read-only installation except for `pages`, which modifies its own copy.
Within each comparison the general runner can overlap the installed commands because it uses a separate suite cache.
Keep automatic compiler selection before explicit selection and await the entire comparison before editing any inputs.
When changing these checks, compare the sequence of arguments, input, status and both output streams within each group, including calls through local aliases.
Compare concurrent references by request because their completion order can vary.
Add `--timings` to see the setup and individual check durations in either runner.
Use `--jobs 1` on `tests/test-host.mjs` or `tests/commands.sh --native test-host` to run all selected host checks serially in one checkout.
Keep `pages` last in its checkout because it invalidates helper stamps.
After changing the batches, compare the same selection with one worker and the default budget and check the total command suite time.
Use `tests/commands.sh --native test-host dx-test` after changing the [focused test host](../../../../../docs/spec/tests.md#native-focused-tests).
Run both groups with the optional host built locally to check that tests of the general cache still exercise its own records.
Use `general` or `generalArgs` in `tests/dx-test.mjs` before inspecting `dx-tests-v4` records because the native workspace runner can use `dx-resident-v1`.
Use `tests/commands.sh test-stdin` for [anonymous stdin tests](../../../../../tests/commands/test-stdin.sh) with and without a workspace.
Use `tests/commands.sh test-changed test-inline test-watch` for [Git selection](../../../../../tests/commands/test-changed.sh), [inline tests](../../../../../tests/commands/test-inline.sh) and [repeated runs](../../../../../tests/commands/test-watch.sh).
When validating file reuse on a Wasm host, change bytes without changing the length, restore the timestamp and require a fresh result.
The host can report identical metadata for both versions.
Check that rewriting the same bytes leaves the result current.
Use `cli/file-matches-at` with a saved `cli/FileContent` for exact comparisons across requests.
Use `tests/commands.sh test-session test-replay` for [escaped filters](../../../../../tests/commands/test-session.sh), [seed boundaries and shrinking replays](../../../../../tests/commands/test-replay.sh).
Use `tests/commands.sh test-filter` for [host import filtering](../../../../../tests/commands/test-filter.sh), including start functions, vector results and parallel batches.
The general runner’s separate broad and selected Wasm artifacts remain covered by `dx-test`.
Use `tests/commands.sh source-buffer` for [unsaved checks and builds](../../../../../tests/commands/source-buffer.sh).
Use `tests/commands.sh checkout-check deps git-libraries` for [checker drafts](../../../../../tests/commands/checkout-check.sh) across workspace libraries, local `std/` paths and immutable Git imports.
Use `tests/commands.sh test-buffer` to check [named buffers](../../../../../tests/commands/test-buffer.sh) independently of the general runner.
The [test runner checks](../../../../../tests/dx-test.mjs) compare a saved library with the general runner before starting suite discovery alongside session and batch tests.
Keep batch files outside the discovery workspace.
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
Each [shell group](../../../../../tests/commands) creates a fresh working directory.
Verify driver changes in a checkout with no `_build` directory as well as with cached artifacts.

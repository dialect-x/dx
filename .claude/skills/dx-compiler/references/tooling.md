# Compiler tooling and integration

## Checker sessions, caches and startup

For a batch of diagnostic probes, start one `./dx check --compiler FILE.wasm --stdio ENTRY.dx` process in an isolated test workspace.
Write each revision to the same entry or dependency, send `check` followed by a newline and read one JSON reply before the next edit.
Close standard input and wait for the process before removing its workspace.
Restart the checker when changing compiler binaries.
Compare the full diagnostic including its path and position with a fresh `./dx check --compiler FILE.wasm ENTRY.dx` when investigating a discrepancy.
See the [session helper](../../../../tests/check-session.mjs) and run `node tests/check-session.mjs --compiler FILE.wasm --names` for standard library diagnostics.

For repeated source compilations in one MoonBit process, create a `CompileSession` instance per active entry and pass it as `session` to `compile_source_with_loader`.
Every call reloads reachable import contents and reuses parsed forms and source locations for exact matches.
The checker revalidates symbolic bodies when an import, signature, generic body or other declaration changes.
See [generic check reuse](../../../../src/generic-checks.mbt).

Keep concrete body reuse separate from symbolic success.
A later body or data declaration can still fail.
Check edits to same-named private functions across imports, multiple bodies and broken dependencies followed by repairs.
Compare specialization order and structural type arguments per caller.
Moving a request between callers can change its parent even when the combined queue looks identical.
The retry must read the same source snapshot exactly once from the loader.
See `moon test --filter '*concrete body reuse*'`.

Run `node tests/check-session.mjs` to compare a resident checker against the uncached driver across edits.
Use `--suggestions` for name suggestions across dependency edits.
Use `--callbacks` during edits to lambda exits and callback inference.
Use `--annotations` for partial locals, nested ascriptions and imported aliases.
Use `--calls` for direct and indirect calls, constructor arguments and generic references across edits.
For binding diagnostics, run `node tests/check-session.mjs --patterns --verify-cli` to check moved, repeated and repaired patterns quickly.
Use `--propagation --verify-cli` for option, result and raise diagnostics.
Use `--items --verify-cli` for associated type constraints and edits to imported implementations.

Use `tests/commands.sh --compare dx.wasm --timings` for the five independent comparisons run during self-hosting.
Select `type-query`, `command-exports`, `deps`, `check-session` or `acceptance` to rerun a subset.
Only the first four groups run fresh cross-checks.
Add repeated position assertions to the resident checker in `tests/type-query.mjs` so edits also test cache invalidation.
Keep one-shot commands for output formatting, exit codes and launcher diagnostics.
The acceptance replay compares resident compilers and keeps exact diagnostic assertions for selected cases.
Select the MoonBit reference explicitly when adding a comparison and reuse the parent runner's Moon lock when nesting suites.

Run `tests/commands.sh --compiler dx.wasm check-edits callback-edits pattern-edits project-edits` to compare resident checks with fresh launcher calls in parallel.
The project group closes standard input to test a final unterminated request, so run it last when sharing a process.
Run `node tests/check-session.mjs --compiler dx.wasm --cross` for the subset that requires identical diagnostics from the bootstrap checker.
When a declaration has different types in the two compilers, assert both expected replies and compare the type at the call separately.
Use `--exits` to isolate nested lambda input and result diagnostics after an edit.
Run `node tests/check-session.mjs --exits --compare-acceptance dx.wasm --diagnostic-diff` to check locations across edits to raised payloads.
Run `node tests/check-session.mjs --exits --compare-acceptance dx.wasm` to compare both arm orders across `if`, `match` and `select`.
The generated callback pairs require identical replies, including diagnostics, and run in the two resident checkers to avoid per-case startup.
Keep representative failures and repairs in the `--exits --cross` checks to exercise fresh compiler processes too.
Use `--growth` when changing specialization through trait defaults.
Use `--derivations` for inherited requirements on derived implementations, including unused declarations and partially specialized receivers.
Run `node tests/command-exports.mjs --compiler dx.wasm --cross table-limits` to validate unsigned Wasm32 limits without allocating large tables.
Use `--constructors` for generic binding and call queries after edits.
Use `--bindings` for initializer diagnostics and the first malformed entry in a sequential binding list.
With `--compiler dx.wasm --bindings`, renaming a shadowing local must change both the inferred callback parameter type and the selected definition in fresh and resident queries.
Use `--results` to compare private return annotations across edits to helpers and their callers.
Run `node tests/check-session.mjs --compare-acceptance dx.wasm` to replay the full edit sequence through a second resident compiler.
This preserves bootstrap assertions and compares acceptance on each checked revision.
It also checks query success and compares successful type and definition answers exactly.
Add `--diagnostic-diff` to report each differing rejection as one JSON line on stderr with the revision number and both messages.
For example, run `node tests/check-session.mjs --callbacks --compare-acceptance dx.wasm --diagnostic-diff`.
The report counts rejected revisions, so repeated edits may exercise the same underlying difference.
Move resolved cases into a focused `--cross` group to enforce exact diagnostics.
Use a focused group with `--compiler dx.wasm --cross` to compare diagnostics as well.
The full bootstrap run includes the focused groups.
The command suite already runs the session and reachability groups.
Add `--verify-cli` to a focused group to check each revision against a separate CLI invocation.
Run the full CLI comparison for driver, launcher or cross-cutting diagnostic changes.
Use `node bench/check-session.mjs` for first, unchanged, valid and invalid edit timings.
Add `--wasm` for edits in a library-heavy tool or `--payments` for a script with derived decoders.
Compare invalid edits separately from unchanged diagnostics.

After changing exports in `src/cmd/check_session`, run `moon info --target wasm-gc src/cmd/check_session` and copy `_build/wasm-gc/debug/check/cmd/check_session/check_session.mbti` to `src/cmd/check_session/pkg.generated.mbti` if it differs.
Plain `moon info` skips that WasmGC-only package, and `moon check` can leave a stale interface.
Verify the exported name in the copied file.
Keep the compiler host target separate from the dX output target.
When changing host backends, verify stdout, stderr and status on both success and failure with `tests/command-cache.mjs` and `tests/cli-files.mjs` through the integration suites.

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

Trace `pipeline/evaluate` through the compiler session in `compiler/lookup.dx` and the [display runtime](../../../../tools/eval-runtime.mjs).
Infer the result type before generating accessors for text and array previews.
Generate helpers only for supported concrete types and check them together with the expression before emission.
Compare short scalar requests against the previous compiler with `node bench/eval.mjs` because checking extra declarations on every request can dominate their cost.
Validate the leaf even when the array is too deep to display it.
The compiler sends the leaf type, depth and shared slot limit only for arrays.
Generate a length accessor at the budget boundary so an empty child is distinguishable from an omitted suffix.
The launcher tests check exported accessors and supply modules that trap on a second evaluation or a read beyond either array boundary.
Prefer testing evaluator emission through the existing standalone session to avoid pulling the entire emitter into an editor test binary.
Run `tests/commands.sh --compiler FILE.wasm launcher command-exports` with a compiler built from the current sources.

## Source maps and runtime diagnostics

For [source maps](../../dx/references/commands.md#source-maps), verify positions against runtime trap offsets.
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
Run `tests/commands.sh --reference --native arithmetic-map source-map run-map run-cache` and keep unmapped builds byte-identical.
When changing function order, check a module containing a zero-result or multi-result export, an argument adapter and a lambda.
Count each emitted body once, leave generated adapters unmapped and verify the lambda still resolves to its own source.
The Wasm name section uses absolute function indices including imports, while source maps use defined body ordinals.
Branch hints use absolute function indices and count local declarations in their byte offsets.
Resolve them after expanding call indices, alongside source markers whose offsets start at the first instruction.
Run `tests/run-wasm.sh --compiler dx.wasm branch-hints` for nested conditionals and `node tests/source-map.mjs --compiler dx.wasm` for mapped output.
When names are present, `wasm-tools print` can use symbolic call targets and export references.
Follow the printed reference to its definition before comparing instruction offsets.

For [segment encoding and lookup](../../dx/references/standard-library.md#wasm-source-map-segments), run `./dx test tests/source-map.test.dx` and compare a two-file sidecar before and after the edit at the same output path.
Verify the final unmapped segment directly as one field.
Node 26.15 can return the preceding source for the last segment of `AAAA,C` even when it reports the correct byte offset.
Give the independent Node reader a line terminator and pass the original mappings to dX.

For runtime annotations, run `tests/commands.sh --reference --native run-map run-cache`.
Compare a real trap with an ordinary run on each host and separately check a valid, intentional nonzero exit.
Keep caller arguments, stdin and guest stderr intact, including output that resembles a backtrace.

## Test runner and codecs

When a compiler suite slows down sharply, compare [heap sizes](../../../../bench/README.md#compiler-heap-sizing) with the same command and input before changing the checker.
Compare the emitted bytes and measure a cold run because cached test modules skip compilation.

For test runner changes, compare `./dx test --jobs 1` and the default on both cold and warm inputs.
Use the [isolated benchmark](../../../../bench/README.md#test-runner-feedback) so a warm second run cannot masquerade as a parallel speedup.
Check failing output order with `tests/commands.sh dx-test doc-test`.

For binary codec changes, compare the emitted bytes with an independent reference such as a published vector or DataView.
A round trip can hide matching reader and writer mistakes.
Exercise the last valid offset, a one-byte shortage and unaligned offsets.
For incremental input, check each split and verify the state passed to the next chunk.
For immutable protocol state, branch from one checkpoint to test interleaved events, rejection without mutation and reset at completion.
For malformed text supplied by a Wasm host, use `foreignText(work)` from [the UTF-8 tests](../../../../tests/utf8.mjs).
dX text constructors validate the input before a consumer can see it.
For [LEB128](../../dx/references/standard-library.md#leb128), run `tests/run-wasm.sh bytes wasm-bodies wasm-interface` and `node tests/source-map.mjs`.
See [packed fields](../../../../tests/byte-fields.mjs) and [WebSocket frames](../../../../tests/websocket.mjs).

## Command integration tests

Keep reference-only shell functions in `tools/reference.sh` and load the JavaScript adapters through `referenceCompiler()` only on the reference path.
After changing compiler selection, test the packaged archive with `tests/release.sh RELEASE_DIRECTORY` and the affected checkout groups with `node tests/bootstrap.mjs FILE.wasm --commands-only GROUP ...`.
Both checks omit the reference adapters so static imports fail even when the host has MoonBit installed.
Run the matching `tests/commands.sh --reference` groups separately in the full checkout.

Run `node tests/self-host-suite.mjs FILE.wasm "$work/suites" --standalone` from the checkout with a fresh directory name inside your temporary workspace.
The [suite checks](../../../../tests/self-host-suite.mjs) inspect the generated module, match discovered names against execution and exercise failing tests.
They also pass absolute test roots in reverse order and verify that the listing keeps the supplied paths, argument order and source locations.
Run the full suite before listing it to reuse the compiled test bodies and source locations.
Keep a separate cold listing check for the path that skips code generation.
The release workflow uses `--standalone`.
Use `--reference` for optional comparisons of shared suites and named guide tests with both compilers.
For syntax supported only by the self-hosted compiler, show a callable function in the guide and execute it with the standalone compiler.
Keep a regression test in the compiler suite or a standalone runtime group.
When recovery gains a feature, check the full `wasm-interface` group for older rejection cases even if the focused group passes.

Run `node tests/application.mjs FILE.wasm` to build and exercise the selected applications without MoonBit.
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
Use `--reference` to opt into MoonBit or `--compiler FILE.wasm` to bypass the checkout build.
The Wasm runner accepts the selector after `--modules`, `--runtime` or `--abi`.
Check that `--list` works without a seed and that both default inventories match those for an explicit compiler.
Run `node tests/launcher.mjs --compiler FILE.wasm --cache` for distribution cache changes.
To test concurrent publication, hold both launchers after a cache miss and verify both outputs against a fresh build.
Then block compiler invocation while allowing the guest to run so an accidental rebuild cannot pass as a cache hit.
When adding cache checks, use the shared cache location from `tools/cache-dir.mjs` unless the check creates an isolated checkout to test the default path.
Test both a cold and warm run under a `TMPDIR` containing spaces and check that the directory is empty after exit.

Import `./reference.mjs` in test entry points that require MoonBit as an independent control.
Clearing `DX_COMPILER` alone still selects a local build when a seed exists.
Run the comparison with a seed installed and an invalid ambient `DX_COMPILER` to verify isolation.
Use `tests/commands.sh --compiler FILE.wasm --list` to list the groups available for a standalone compiler.
Replace `--list` with `--timings` to run them.
Provide the Wasmtime C API SDK to both release jobs.
The self-hosting script runs a command with `--allow-clock`, which exercises the native host before the standalone archive exists.
In a clean environment use `WASMTIME_C_API` rather than relying on an SDK in the developer’s home directory.
Use `node tests/bootstrap.mjs SEED.wasm --native` to verify both portable and native commands without MoonBit on Linux x86-64.
To reproduce a command failure in the same isolated checkout with an existing compiler, use `node tests/bootstrap.mjs FILE.wasm --commands-only launcher packaging`.
When changing distribution inputs, run this check to catch files missing from the clean checkout before publishing.
Omit group names to replay all native command groups.
This skips the compiler rebuild, example builds and runtime checks.
When distribution inputs change, include them in the clean checkout and verify the installed files with the launcher group.
Keep the Wasmtime CLI cache separate from the embedded runner's cache when counting guest modules.
Check grants on every invocation even when only one compiler supports the cache shortcut under test.
For a new command host import, update standalone import inspection, fresh WAT detection and the cached WAT header together.
Verify that a warm run loses the permission after the grant is removed and that the distribution includes the adapter.
For stateful host resources, retry in one Wasm instance so process exit cannot mask a leak.
Keep request handling separate from CLI and listener imports so pure tests can instantiate the module without WASI or TCP bindings.
Check the handler with `dx effects` and run its `*.test.dx` file under both compilers when it belongs to the shared suite.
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
| Reference compiler cache and diagnostics | `tests/commands.sh --reference check-session command-cache run-cache` |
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

The default uses up to four available workers.
Reference runs fall back to one when `flock` is unavailable.
Use `--timings` to report each group’s output and duration as soon as it finishes, followed by the total wall time.
Group durations overlap in parallel runs.
Use `tests/commands.sh --reference --timings self-host` to see phase durations after the group exits.
Use `--jobs 1 self-host` to serialize the phases while retaining each nested suite’s own worker settings.
Run `tests/commands.sh command-runner` after scheduling changes to check phase order, locking and failure handling.
Use `--jobs 1` to isolate failures and `--jobs 4` for a four-worker run.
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
Parallel runs use a suite-local `flock` for `moon run` and `moon build` so lock messages cannot change stderr assertions.
Leave recursive `moon tool embed` invocations outside that lock.
The `search-cache` group works on an isolated checkout and bypasses the suite lock so it can test concurrent cold builds.
Verify driver changes in a checkout with no `_build` directory as well as with cached artifacts.
Compiler execution through `moonrun`, Wasm validation and native packaging can overlap.

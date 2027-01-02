# Verifying test migrations

## Prepare an isolated checkout

For a recovery regression in `std/wasm.dx`, apply just the new fixture and assertions to a checkout of the previous revision and run the focused group there.
The [group driver](../../../../tests/wasm/recovery.sh) builds its recovery program against the checkout's standard library even with `--compiler OLD.wasm`.
Confirm the expected assertion fails there and passes in the repaired checkout.

Before dispatching [native ARM64 checks](../../../../.github/workflows/command-checks.yml), read the scope column of the [group inventory](../../../../tests/command-groups.txt).
Select `all` groups on either platform and add `native` groups only with the native host enabled.
Run `linux-amd64` groups locally on that architecture because one unavailable group rejects the entire request.

Run `node tests/bootstrap.mjs COMPILER.wasm --commands-only GROUP...` to reproduce command failures in the seed-only bootstrap checkout.
Register script fixtures in [the input manifest](../../../../tests/command-inputs.txt) so bootstrap copies inputs under `tests/fixtures/` and `examples/` even when their extensions differ from the source files.
For a Node or WASI group the manifest accepts only its own standalone entry point.
For a shell helper used by such a group, verify that the [bootstrap filter](../../../../tests/bootstrap.mjs) copies it and run the group in that checkout.
For helpers used by [the single compiler checks](../../../../tests/bootstrap-command.sh), run `node tests/bootstrap.mjs SEED.wasm --native` on Linux amd64 before merging.
The direct bootstrap grants a smaller set of shell tools than `--commands-only`.
For cache tests, pin the original artifacts with hard links and verify both reuse and invalidation in the portable and installed layouts.
Before damaging a [checkout compiler](../../../../tests/local-compiler.mjs), trace the first build and a repeat to identify which cache the launcher used.
When the direct launcher and the fallback use separate caches, exercise both routes with the same fixture.

Before running Git in a [disposable repository](../../../../tests/script-runner.sh), clear inherited repository variables listed by `git rev-parse --local-env-vars`.
Verify isolation with a temporary `GIT_INDEX_FILE` and compare its bytes before and after the fixture runs.
For a negative control, save the change with `git diff --output=FILE` and reverse it with `git apply -R` in place of `git stash`.
Worktrees share one stash list and `git stash push` succeeds when there is nothing to save, so the next `git stash pop` can apply work from another worktree.
For Node-free resident builds on Linux amd64, copy the matching `lib/build-host` executable into the private checkout as a regular file.
The launcher skips symlinks on this path, so run a command companion with Node blocked to verify the setup.
For groups that need native test sessions on Linux amd64, run `tools/test-host.sh` in the private checkout to build the test host and its Wasm helpers.
Check the exact command with Node blocked because a missing helper can trigger the JavaScript fallback.
For [portable checkout tests](../../../../docs/spec/tests.md#portable-test-execution), start with only the seed in the library directory and check both default and explicit compiler selection.
Repeat after changing a helper without changing its size or timestamp to verify cache invalidation.

## Moving shared test inputs

Trace each path from the checkout into a clean bootstrap, a temporary test project and an installed example.
A copied manifest still resolves paths relative to its own directory.
Compare plain test discovery with the explicit workspace run when moving a suite into a library.
A manifest that reaches a sibling can require a workspace grant even when the test only uses local modules.
Change the source of a copy separately from paths inside the copy and check both with the ordinary launcher.
Search for bare directory names in discovery lists as well as file paths.
For outputs derived from input filenames, use the basename so a longer directory prefix cannot change the output directory.
Keep one source for each program and put its behavior tests in the same repository.
Build each checkout independently and run the [packaging checks](../../../../tests/commands/packaging.sh) from outside the source tree.
Check registry selection with `dx deps --registry --affected DIRECTORY .` as well as plain discovery when a copied library imports a sibling.
Run the [documentation checks](../../../../tools/check-docs.sh) before the clean bootstrap.

## Compare the original behavior

For command test migrations, capture each invocation’s arguments, input bytes, exit status, stdout and stderr before removing the old runner.
Compare the number and order of invocations as well as their contents.
For parallel workers, write each invocation to a separate file because long argument lists can interleave in a shared append log.
Compare the argument lists with duplicates preserved and check ordering where the caller observes it.
When a [Wasm reader](../../../../tests/focused.mjs) moves between the parent and a worker, compare calls with [the runner fixture](../../../../tests/command-runner.mjs) or V8 coverage.
With two workers the interface reader runs callback recovery inline and prints no separate timing for it.
For [batched recovery](../../../../tests/wasm/cli-recovery-input/run.sh), queue a failure before an individual request and check that the later file never appears.
Time each affected group alone on both compiler interfaces because a second helper build can outweigh the saved process launches.
Also run the groups together to exercise [shared helper builds](../../../../tests/wasm/group.sh).
Send shell tracing to a separate descriptor with `BASH_XTRACEFD` so tracing leaves captured diagnostics unchanged.
When sampling command output under `pipefail`, let the reader consume the whole stream with a filter such as `sed -n '1,10p'`.
Even a short [installer message](../../../../tests/install.sh) can arrive in separate writes, so capture the output before checking individual lines with `grep -q`.
An early exit can interrupt the command with SIGPIPE and produce status 141.
Save the complete log of a full command run and check the runner’s own status before reporting a pass.
The last line can report a passing test after an earlier `GROUP failed (1)`, and a later command in the same shell can replace the failing status.
When tracing [scalar evaluation](../../../../tools/scalar-exchange.sh), send that descriptor through a pipe to a separate writer because the evaluator limits the size of files it can write.
When [sourced scripts](../../../../tests/wasm/cli-recovery-pipeline/run.sh) share a work directory, give each case a distinct output prefix and run the whole group with exclusive writes enabled.

When collecting several shell checks in one log, make an early command fail and verify the wrapper returns that status.
A subshell on the left of `||` can ignore `set -e` and return the last command's success.
Check each status explicitly or run the checks in a separate `bash -e` script and verify each expected result in the log.

When generating combinations for a reader comparison, draw from a fixed set of inputs and collect the results separately.
Check both the record count and a byte limit before running either reader.
Sampling earlier results can multiply the input size without changing the number of records.
For generated fixtures, compare each source revision byte for byte even when the expected diagnostic still matches.

For [source maps](../../../../tests/fixtures/source-map/check.dx), compare the generated offset and the original position independently.
Check the last one-field segment with `./dx locate --segments` because some readers retain the previous position at the right byte.
Replace the last gap with a four-field segment at the same byte and verify that the check fails.
For [repeated point queries](../../../../tests/fixtures/source-map/lookup.dx), include each mapped byte offset in the checksum.
Change the inclusive comparison to a strict one and check that the test catches shifted intervals with identical hit counts.
For [runtime call sites](../../../../tests/commands/arithmetic-map.sh), compare the frame number and its byte offset on every trapping input.
Check that substituting another call to the same function fails even when the callee and trap reason match.
When several exports use the same operator, [check each function body](../../../../tests/wasm/simd-recovery/check.dx) against its own expected operator.
Replace just one occurrence in a temporary copy and verify that the check names the affected export while the operator still appears elsewhere.
For [instruction metadata](../../../../tests/wasm/frequency-recovery/hint.dx), redirect an offset to another occurrence of the same opcode in that function.
Try duplicate and reversed sites even when direction and frequency entries agree.
When a launcher can retry an entire batch, include a supported file followed by one that needs the fallback.
Check the [compiler invocation trace](../../../../tests/local-compiler.mjs) for duplicate work even when the output matches.
For macOS shell workers, repeat a successful command with `LANG` and `LC_ALL` unset under both system Bash and Homebrew Bash.
Assert empty stderr as well as the status because a fallback can succeed after a worker crashes.
When a dX helper replaces JavaScript, count its build, its execution and the compiler requests separately.
Check each count and compare heap settings across compiler calls under the same worker budget.
For [affected test selection](../../../../docs/spec/compiler-tests.md), commit the candidate runner in a disposable checkout before replaying a real change.
Compare the exact group list and run it because editing the runner itself triggers full coverage.
After removing a driver, run `tools/check-docs.sh --links` across the checkout to find references in unchanged guides.
For nested schedulers, [count driver invocations](../../../../tests/command-runner.mjs) with enough workers to trigger delegation and request a group both explicitly and through its parent.

## Queries and resident sessions

For [position queries](../../../../tests/fixtures/local-definitions.dx), compare the requested line and column even when answers agree.
Two uses of the same type can resolve to the same declaration.
For [selector sessions](../../../../tests/commands/select-fixture.sh), split captured requests on literal LF so Unicode line and paragraph separators inside queries survive.
Keep captures outside the selected directory because file queries can see them.
Compare partial output on a late failure separately for fresh commands and resident replies.
For [resident module builds](../../../../tests/wasm/cli-recovery-session/run.sh), verify the source bytes before forwarding each request and again before delivering its reply.
When a [resident edit](../../../../tests/wasm/cli-recovery-session/check.dx) adds a library import, check its presence in the reply and its absence after the next independent edit.
When a Wasmtime trap differs after recovery, inspect the emitted instructions and the effects before the trap.
For example, a [proven upcast](../../../../tests/wasm/cli-null-recovery/run.sh) can leave just a null check.
For a [non-null parameter](../../../../tests/wasm/cli-null-recovery/tables.sh), invoke the export with null directly and check the argument error.
An incompatible result can mask a widened parameter in a negative link test.
When [two dispatch paths](../../../../tests/wasm/values-recovery/protected.wast) use the same target, add one case with distinct targets.
Redirect one path to the other in a private build and verify that the new case fails.
When successful and exceptional paths return the same number, keep the original inputs and add [distinct payloads](../../../../tests/wasm/catch-recovery/legacy.wast).
Replace a payload with the original constant in a private build to check that the new assertion distinguishes them.
When checking [generated WAST](../../../../tests/commands/component.sh), resolve Wasmtime's failing line number against the exact script and confirm both the directive and the reason.
In a disposable build, let only empty slices bypass the bounds check and verify that a zero-length read beyond memory fails its assertion.
When splitting a Wasm group, compare the moved WAST directives and all generated binaries with the original group on both compiler interfaces.
Run the public entry point with Node blocked and verify that a single fixture edit selects only its new group with `--list --changed`.
For [visitor dispatch](../../../../tests/wasm/callback-group-recovery/visitor.sh), replace the tail call with a direct return of its argument.
The [body check](../../../../tests/wasm/callback-group-recovery/check.dx) must reject this shortcut even though the returned callback is identical.
For function identity, substitute a different function with the same body and verify that the [identity check](../../../../tests/wasm/cli-recovery-session/check.dx) still rejects it.
For [imported aliases](../../../../tests/wasm/cli-callback-recovery/reexports.sh), try a forwarding wrapper that passes every call and observation.
Verify that the identity check rejects the wrapper even with a non-function import between functions.
Read [table entries](../../../../tests/wasm/aggregate-recovery/identity.wast) after the same mutations as the original test and check that an unintended write to a neighboring slot fails.
When an externalized Wasm struct supplies an initializer, also pass an opaque host reference through the reader and writer.
For an immutable import that WAST cannot initialize with `ref.extern`, use the [native host](../../../../tests/wasm/opaque.c) to check opaque identity and verify that replacing the result with null fails.
A cast to `eqref` can succeed for the struct and fail for the host value.
If the script runner cannot pass a null-only argument, [construct it inside Wasm](../../../../tests/wasm/cli-null-recovery/external.wast) and import the exact signature.
When migrating function identity checks, [inspect the referenced function index](../../../../tests/wasm/callback-entry-recovery/check.dx) and call the linked function.
Wasmtime 48 accepted different expected indices and even a null result for WAST `(ref.func)`.
Use [an observer](../../../../tests/wasm/callback-entry-recovery/cast.wast) with `ref.is_null` and `call_ref` to verify nullness and behavior independently.
Substitute a forwarding function and verify that the identity check fails even when all calls return the same results.
When the provider supplies the only compatible function, [check the import list and local body count](../../../../tests/wasm/global-recovery/function.sh) and link every local function at its incompatible signature.
For [dynamic calls](../../../../tests/wasm/callback-tail-recovery/multiple.dx), supply a second callback of the same type with different results and check that only the dynamic calls change.
When WAST cannot distinguish a null reference by its narrower static type, [test nullness inside Wasm](../../../../tests/wasm/cli-recovery-session/edits.sh) and extract the non-null value for an exact assertion.
For [resident checkers](../../../../tests/commands/local-definitions.sh), preserve file paths, edit order, process reuse and whether the client waits for each reply.
Trace the process ID and input bytes at each request to verify that a fresh process cannot hide stale state.

## Callbacks and fixtures

When replacing a host callback with no Wasm result, use [`export/values`](../../../../tests/wasm/trace.dx) for its dX implementation.
An ordinary dX function returning `unit/T` exports one `i32` result.
Use [`:wasm/type`](../../../../tests/wasm/element-segments/check.dx) on the importing side when a fixture needs to preserve that dX result.
Link both ends and check the complete event trace.

A dX `bool/T` import converts any nonzero Wasm result to true.
When the original host compares the raw integer, [forward it as an integer](../../../../tests/wasm/import-sections/group-status.wat) while preserving the function type and its recursion group.
Change the successful return to `0` and then to `2` and require both changes to fail.

Wasmtime 48 creates an instance for each call to a preloaded command.
For large inputs, [copy the payload in bulk](../../../../tests/wasm/type-sections/check.dx) and compare the bytes at the reader boundary.
Count calls across the entire suite since [many small inputs](../../../../tests/wasm/section-inspection.dx) can reach the same limit.
Run the command companion at the default instance limit as well as the module fixture.

For [callback traces](../../../../tests/commands/callback-results.sh), check host calls after each invocation, including calls that discard a callback.
Move an expected event across an invocation boundary and confirm the check fails even though the combined trace stays the same.
For [line ending tests](../../../../tests/commands/comment-examples.sh), capture fixture bytes before each invocation because text readers can silently normalize CRLF and CR to LF.
When deleting migrated tests by script, require a unique start and end in the same function before writing.
Review the size and boundaries of every deletion and run the remaining suite as well as the replacement.
Check the original cases separately from any added coverage so a new case cannot mask an omission.

## Streams and edits

Match the original stream types because seekable files can hide bugs in pipe handling.
When checking child failures, distinguish signal termination from an ordinary exit with the same shell status.
The [mapped run fixture](../../../../tests/commands/run-map.sh) exercises both pipes and legitimate high exit codes.
For editing commands, compare file bytes after each preview, rejection and write.
For closed pipes, make the reader exit before the writer starts and check status and stderr with a [shared fixture](../../../../tests/commands/edit-fixture.sh).
For a [resident worker](../../../../tests/portable-check.sh), close its input before the first reply and check the next failure and recovery on the same public stream.
Bash 3.2 can replay a failed write on stdout even when stderr is redirected.
When rejection must preserve stdin, let the command and a subsequent byte comparison inherit the same open file descriptor.
Check that consuming a byte before the comparison makes the test fail.

## Node removal and generated inputs

For Node removal, run the original command cases with a failing `node` first on `PATH` inside the test driver.
Record which launcher calls still invoke it after installing matching native helpers and check those cases again after migration.
For a [shared Wasm group](../../../../tests/wasm/values-recovery/run.sh), block Node at the [public runner](../../../../tests/run-wasm.sh) with both `--compiler` and `--adapter`.
Invoking the group script directly skips discovery, which requires a local `check.dx` and `run.sh`.
When moving a Wasm group to `module`, list it before the first `focused` group and run `tests/commands.sh command-runner test-report`.
The runners must agree on group order as well as membership.
When replacing a reference library, check the generated inputs too, since a different encoder can change the cases under test.
When comparing builds of [rewritten fixtures](../../../../tests/commands/callback-parameters.sh), check that the intended rewrite occurred before comparing the bytes.
Disable one rewrite and verify that the test rejects the unchanged input.
When [testing a re-exported tag](../../../../tests/wasm/continuation-link-recovery/workers.sh), have one client import the original tag directly.
Replace the provider’s import with a fresh tag of the same signature and verify that this client traps.
Probe differences in what the decoders accept, such as whether an escaped slash in a source URL can become a path separator.
For [recovered operations](../../../../tests/wasm/cli-array-recovery/immutable-packed.sh) with shared prefixes, match the complete token.
Remove just `get` in a private copy and check that `get-signed` cannot satisfy its assertion.
When extracting [upstream assertions](../../../../tests/wasm/float-recovery/literals.sh), compare the sorted invocation names with the sorted exports, keeping duplicates.
Check binary export order separately because the upstream assertions may follow a different order.
When checking exit status 1 under Bash `noclobber`, [redirect the enclosing group](../../../../tests/wasm/recovery.sh) and capture only the command’s status inside it.
Give repeated invocations separate output paths and change just the second expected diagnostic to verify that both ran.
Deliberately perturb one result to confirm the new check detects the error.
For a Bash function that relies on `set -e`, run the negative control in a separate Bash process and check its exit status.
Calling the function as an `if` condition disables early exit inside it and can hide a failed assertion.
When wrapping `cmp` to trace a failure under Bash 3.2, resolve its executable with `type -P cmp` before defining the wrapper.
In a subshell with `set -e`, `command cmp "$@" || status=$?` can exit before recording the failure.
Check the logged operands and return the original status.
For example, add a byte to the output of a rejected command and check that the comparison fails even when its exit status and diagnostic match.

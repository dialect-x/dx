# Reviewing launcher changes

## Bash and macOS

When reviewing macOS launcher changes, put `/bin` first on `PATH` and verify `command -v bash` prints `/bin/bash`.
Running only the parent script with Apple's Bash can leave child launchers on Homebrew Bash and hide failures.
Switch shells in separate subshells or clear Bash's command cache with `hash -r` after removing a temporary executable.
Check `bash --version` in each environment.

For a [loopback service check](../../../../tests/release-loop.sh), start the listener directly and wait for a complete readiness line from that child before connecting.
Check failure cleanup with a child that prints a partial line and ignores termination.
Confirm that no client ran and that the child was reaped within the test deadline.

The [command runner](../../../../tests/commands.sh) exports `DX_COMPILER` to script groups.
For a fast path that depends on default compiler selection, unset it inside the fixture and trace the actual compiler requests.
Compare the [same inputs](../../../../tests/commands/lint.sh) with explicit selection and check both output streams and status.

For a [Bash 3.2 test run](../../../../tests/portable-test.sh), check the expected names, summary and diagnostic stream alongside the exit status.

For a Linux amd64 check of Bash 3.2 session handling, use the [installed tools](../../../../docs/guide/installation.md) and compare them with a Bash 5 checkout.
Only the installed Linux launcher selects [named pipes](../../../../tools/portable-session.sh) on Bash 3.2.
Check the macOS checkout separately on Apple Silicon.

For a checkout command that restarts with a private compiler, [pipe an ordered selection](../../../../tests/checkout-portable.sh) through the default command and compare it with explicit compiler selection.
A named input file can be opened twice and hide a second read of stdin.
Use a list that differs from default discovery so a lost selection fails the comparison.
Run [the checkout fallback check](../../../../tests/commands/checkout-suite.sh) too so an internal compiler path cannot leak into the original argument list.

For timed sessions and [native hosts](../../../../tests/component-string.c), repeat the macOS checks with a private `PATH` where `command -v timeout` fails.
A newer Mac can supply `/usr/bin/timeout` even when the release runner has no such command.
Run `tests/commands.sh --native clock process-host` on Linux ARM64 and Apple Silicon after changing [process imports](../../../../tools/process-host.h).
Check that the Apple host rejects an interactive start before the callback and that both hosts preserve exact input with descriptor zero closed.

When checking [a preloaded pilot](../../../../tests/commands/dusk.sh), run a successful guest first and require the looping guest to report fuel exhaustion.
Wasmtime 48.0.11 can interrupt a preload before the first call with `-W timeout`.
Apply the wall clock limit outside Wasmtime so a preload failure cannot pass as a guest timeout.

For [nested redirection](../../../../tests/stream-scope.sh), write a prefix before splitting two aliased streams and have a child write distinct bytes to both after restoration.
Check every byte in the combined file because reopening both descriptors at the saved offset overwrites the first child write.
Run the native executable directly with stdin closed and check a WASI file read during redirection.
A launcher can supply an open null device before the process starts, hiding reuse of descriptor zero by the directory grant.

When [testing a failed restore](../../../../tests/fixtures/cli/stream-fault.h), write again after receiving the error and compare the actual bytes at the original destination.
A dangling pipe can raise SIGPIPE and a WASI stdout write can report success even when the caller receives nothing.
For a [combined output limit](../../../../tests/project-tasks.sh), show that the same input succeeds alone and exceeds the limit only when repeated.

For [child deadlines](../../../../tests/process-host.sh), test both orders of process exit and stream closure.
Have a descendant keep a pipe and an observable resource open after the leader exits.
Remove the group signal in a disposable build and require the resource check to fail even when the call still reports a timeout.
For [multiple stages](../../../../tests/fixtures/cli/pipeline-deadline.py), close the upstream leader’s stdout on exit and let the downstream reader wait for EOF before closing its output.
Keep a descendant of the first stage observable through stderr while the second stage outlives the budget.
For a [shared launch deadline](../../../../tests/fixtures/cli/pipeline-clock.h), advance the clock after each spawn and assert both the timeout and the number of launches.
Keep test logs outside the directory grant so a redirect cannot create a file that the command must reject as missing.

Check [helper failures](../../../../tests/script-runner.sh) with and without `flock` and verify that both paths preserve the builder's exit status.
Use [count_forms](../../../../tests/wasm/recovery.sh) for repeated forms in recovered dX and check a fixture with several matches on one line.
Compare `wc` results numerically because macOS pads counts with spaces.
Allow a missing match only at `grep` and check that a counter which prints the right count and exits with an error still fails the group.

For a suggested target command, run the printed arguments in a copied project and compare its output with a direct invocation.
Include a sibling library or WIT directory that needs `--workspace` and copy the full dependency closure for execution.
Remove the dependencies separately to verify that listing targets and pressing Tab only need the manifest.

When testing shell completion on Bash 3.2, check `type complete` first because a build without Readline can lack this builtin.
Sourcing a process substitution can succeed without registering a completion.
Verify `complete -p` and the actual candidate words with the same setup shown to users.

On Bash 3.2, deliberately change an expected value and check that the group fails because `set -e` alone can miss a false `[[ ... ]]` or `(( ... ))`.
Use `|| false` for a bare assertion so a function used in a condition can still return failure to its caller.
For [generated Wasm assertions](../../../../tests/wasm/json/run.sh), use a distinct file per case and stop explicitly on a failed redirection.
Break each case separately because Bash 3.2 can repeat a stale file after a `noclobber` error.
Run `bash -n` on the script because an EXIT trap can hide a late syntax error.

Exercise optional arguments with an empty array and a populated array.
An empty expansion under `set -u` can [stop the script with status zero](../../../../tests/script-runner.sh) before the first check runs.

Use explicit exits for failed `[[ ... ]]` assertions and [call subshells through named functions](../../dx-compiler/references/tooling/commands.md) because Bash 3.2 can ignore both failures under `set -e`.
Break a [release example](../../../../tests/release-loop.sh) locally and check that both the installer and external project stop at the changed output.

When injecting an external command failure, use a temporary executable on `PATH`.
On Bash 3.2 with `set -e`, even `command false || status=$?` can exit before saving the status.
For [comparison checks](../../../../tests/release-loop.sh), verify that different files pass and a comparison error reports status 2.
For a [selector session](../../../../tests/commands/select-directory.sh), fail the copy and rename separately between successful queries in one process.

For [multi-file rollback](../../../../tests/commands/project-rename.sh), fail the second installation and replace the first target between the identity check and withdrawal.
Compare the editor's original inode, permissions, link count and bytes after recovery.
Remove the check on the withdrawn file in a disposable copy to confirm the test catches a lost save.

When adding a command form, check the expected syntax count in [the help verifier](../../../../verify/help.dx).
Use one `contains` assertion per syntax line because it checks terms in order after joining wrapped lines.
Run `tests/commands.sh offline-help` to compare `dx help COMMAND` and `dx COMMAND --help`.

After editing [completion rules](../../../../support/command-completion.dx), test `support/command-completion.test.dx` and [regenerate the pinned reader](compiler.md#command-help-and-self-hosting) before checking the launcher.
For nested options, check the same prefix before its prerequisite, after the prerequisite and after an option that ends the group.
For a repeatable group, complete a second occurrence after supplying every value of the first.
Run `tests/commands.sh completion offline-help` to compare the checkout suggestions and the packaged help text.

## Portable tools and native runners

For [terminal job checks](../../../../tests/job-control.sh), keep the driver in a separate process group and verify the foreground group before sending a control key.
Use an input reader that retries `EINTR` after a stop because the system `cat` and `sort` can exit on macOS after `SIGCONT`.
For a [resumable report](../../../../examples/tasks/name.dx), send one distinct name only before the stop and another only after resuming, then check both in the output.
Keep the child diagnostics available on failure because a prompt can accept more input and exit normally after a stage fails.
For a resume race, make two stages stop themselves and hold them at separate gates after continuation.
Release the last stage first and verify the other still owns the terminal until its gate opens.

When tracing [checkout cache checks](../../../../tests/checkout-portable.sh) on Bash 5, keep `BASH_XTRACEFD` off descriptor 3.
The launcher opens its compiler there and a cold trace can cause a second compilation.
Use a separate descriptor such as 19 and compare the second invocation with an untraced run from another empty cache.

When checking the [embedded runner cache](../../../../tests/commands/directory.sh), give the compiler and guest separate homes on macOS and separate `XDG_CACHE_HOME` directories on Linux.
Run the same guest with two different directory grants and check the output for each grant and the total number of cached modules.
Use the [native ARM64 rehearsal](../../../../docs/spec/self-checks.md#release-checks) for Linux launcher changes.
Check the runner architecture and the number of tests that ran because a platform guard can skip a suite with status zero.

For a [portable command group](../../../../tests/command-groups.txt), run `tests/commands.sh --compiler FILE.wasm GROUP` with an empty `XDG_DATA_HOME`, no installed host and `WASMTIME_C_API` unset.
Restore the SDK for a [clean bootstrap](releases.md#milestone-and-version) because `--commands-only` selects native checks.
The [lint group](../../../../tests/commands/lint.sh) runs its reader with Wasmtime and compares the same snapshot through the directory host when [native checks](../../../../.github/workflows/command-checks.yml) are enabled.

Repeat discovery without `sha256sum` on macOS because the stream path compiles before the test cache lookup.
Check optional tools with separate `type -P` calls because Bash 3.2 can report success for a list containing a missing command.
Run [checkout helpers](../../../../tests/checkout-portable.sh) with Node blocked and `DX_CACHE_DIR` under a regular file to exercise the private compiler fallback.

For new launcher dependencies, run [the direct build checks](../../../../tests/launcher.mjs) with `--compiler FILE.wasm --builds`.
They exercise the installed launcher on a private path that must include each required utility.

For [external projects](../../../../tests/commands/project-fixture.sh), run with `TMPDIR` linked to a directory with spaces and compare the physical paths in diagnostics and [definition results](../../../../tests/release-loop.sh).

For a prebuilt runner, follow a granted launch with the same command and an empty executable list under Apple’s Bash.
Require the guest’s denial result because a shell expansion error can stop the launcher before the guest runs.
Hold stdin open without sending bytes to check the native reader's deadline.

## Cold and warm launches

For a [checkout launcher change](../../../../tests/local-compiler.mjs), trace process starts with only the seed installed and repeat with a broken compiler input.
Give each [first listing, target lookup or checked source edit](../../../../tests/checkout-portable.sh) its own empty cache.
An earlier build can hide a Node fallback or supply a compiler the edit failed to prepare.
Check unsaved output byte for byte and verify that its named path was never created.

For a [nested command](../../../../tests/commands/new-project.sh), give its directory and the declaring library different implementations of the same import.
Run the loose file, the target and the loose file again with one cache.
Check all three results with default and explicit compiler selection because the two paths can reach different build helpers.

For a [portable walkthrough](../../../../host/README.md#offline-scene-player), run the exact commands with a fresh home, an empty cache and both `XDG_DATA_HOME` and `WASMTIME_C_API` unset.
Keep normal shell utilities on the path, including `mkfifo` and `timeout` on Linux.
When the guide omits wasm-tools, check the documented compiler selection with Node blocked.
An explicit seed can build the same project even when the checkout's automatic rebuild needs extra tools.
When reviewing a copied checkout on ARM, put failing executables at the Linux amd64 host paths and check the call log after one-shot commands and sessions.
Isolate the test cache so an earlier suite cannot satisfy a later reporter build check.

For a [dependency preview](../../../../tests/commands/component-contract.sh), start with an empty cache and check that the preview leaves no library check record.
Then use the default installed Linux launcher and verify that an ordinary check actually creates a record.
Save its identity and contents before comparing a valid preview and a stale one.
An explicit compiler in a checkout without the record reader can bypass caching entirely.

Count both `build` and `build-inputs` for the compiler and each helper in the [warm checkout checks](../../../../tests/checkout-portable.sh) because a failed rebuild can precede a successful cache hit.
A warm compiler can still rebuild a helper on every call.

For [proposed suites](../../../../tests/commands/manifest-review.sh), mix a module example with two fenced tests.
Make only the last fence require a new export.
Compare the ordinary diagnostic and position before and after a successful parallel preview.
Filter out a whole file and check the remaining names before testing an empty selection across all files.

For [saved suite changes](../../../../tests/portable-suite.sh), count `test-list`, module builds and guest invocations separately.
A cached module can still trigger a full listing on every run.
Check a filter matching no tests and a [dependency imported only inside a marked example](../../../../tests/commands/changed.sh).

For macOS cache changes, record `type -P sha256sum` because the system can provide `/sbin/sha256sum`.
Repeat with only `shasum` and edit an imported source without changing its size or timestamp.

For an [installed launcher](../../../../tests/portable-cache.sh), switch between the shell and bundled reader in both directions without clearing the cache.
Trace the same test request on each pass because [explicit Markdown tests](../../../../tools/test-command.sh) use a separate cache from saved dX suites.

For [macOS checkout batches](../../../../tests/checkout-portable.sh), switch from automatic selection to an identical compiler supplied with `--compiler` and count compilations.
A correct report can hide a cache miss when a record contains the compiler's temporary path.

## Offline browser pages

Open a [bundled page](../../../../host/README.md#play-dusk-ferry) from disk in a browser and exercise the worker from a user control.
A rendered canvas and a passing headless replay can both miss a worker that fails to load from a local file.
Switch away while a worker is pending and check that it cannot resume a paused game.
Check one downloaded recording against the other host and try an invalid recording with a live voyage paused.

## Concurrent helpers

For [shared session helpers](../../../../tests/commands/checkout-session.sh), open a checker and a test session together with the same empty cache.
Vary the inherited descriptors and force another compiler to publish between a build and its verification.
[Trace the allocated directory](../../../../tests/commands/checkout-workspace.sh) before cleanup because macOS `mktemp -d` can ignore `TMPDIR` without an explicit template.
Point `TMPDIR` at an empty directory and check that `rmdir` succeeds after the command because a helper can replace the compiler's cleanup trap.

For helpers shared with a command, [check stderr with the Node test runner](../../dx-compiler/references/tooling/testing.md) to catch unexpected WASI imports.
For [parallel helper builds](../../../../tests/commands/checkout-stdin.sh), delay each helper in turn and verify the exact build counts under both start orders.
Fail both helpers together to check which error reaches the caller and whether it waits for both processes.
Check stderr and fallback calls even when the full test output matches.

## Evaluation and guide examples

Before running the [scalar evaluator](../../../../tools/scalar-exchange.sh) under emulation, try `(ulimit -c 0 && ulimit -f 4 && wasmtime --version)` in Bash.
If the engine receives `SIGXFSZ` before loading a guest, repeat the check on the native host with the same limit.

When tracing the [scalar evaluator](../../../../tools/scalar-exchange.sh), embed the real Wasmtime path in the wrapper because only `PATH` survives.
Run [the compile-time tests](../../../../tests/compile.test.dx) through the wrapper before tracing the full checkout.

For [guide timings](../../../../tests/commands/guide-examples.sh), block Node and use physical absolute input paths on both sides.
A logical path through `/var` on macOS can select a different runner from its resolved path under `/private/var`.

For a macOS failure on an absolute source path, reproduce it on Linux by passing that path through a linked parent.
Use the same input and workspace for both spellings and compare the output bytes.
Check [candidate builds](../../../../tests/commands/git-libraries.sh) and [unsaved files](../../../../tests/commands/source-buffer.sh) alongside [services](../../../../tests/commands/service.sh), which reject linked parents.
Keep a case where the link leads outside the workspace and confirm that the rejected command leaves its input unread.

## Checking repeat transfers

For [Git snapshot exports](../../../../docs/guide/package-updates.md#send-only-new-snapshots), move two pins but change the files of just one package.
Compare the full pin report, the one exported digest and the receiver's build against a fresh fetch.
Remove a reused snapshot on the receiving side and corrupt it separately on the sending side.
Both [checks](../../../../tests/commands/git-graph.sh) must stop before copying new packages.

After changing the [vendor layout](../../../../support/README.md#keeping-relative-imports-in-a-vendor-tree), compare a tree with relative imports against `fetch --locked --unpack-tree`.
Remove the cache and the origin, run a consumer in the staged tree and compare its export with `fetch --locked --export`.
Include a root and nested package with an overlapping file and a second repository claiming the same destination.
Check that a rejected collision leaves both output directories absent.

## Reviewing provider transfers

For [build selection](../../../../docs/spec/providers.md#choosing-a-provider-build), reverse the order of the offers and request several builds.
Combine a missing build and an ambiguous one in a single request.
Check the diagnostic order, empty standard output and unchanged lock before copying any files.

For [reviewed imports](../../../../tests/commands/provider.sh), change a file alone and then change the file and its digest together.
Only the second case distinguishes agreement with a separate review copy from consistency within the delivery.
Compare the published generation before and after each rejected import.

## Paths and grants

For [affected lint](../../../../tests/commands/lint-changed.sh), delete a nearer import while a caller can supply another implementation with a different unit.
Check that the unchanged module gets a new warning and an unrelated sibling edit leaves it out of the selection.
Compare the selected paths with compiler inputs, since a diagnostic report can omit transitive files.
Run `tests/commands.sh lint-changed test-changed` to check both Git consumers.

When changing one-shot output checks, run [`deps`](../../../../tests/commands/deps.sh) and [`component`](../../../../tests/commands/component.sh) together.
Check both a hard link to the manifest and a missing lockfile.
The launcher and the component publisher can reject the same destination with different exit statuses.

For a [manifest proposal](../../../../tests/commands/manifest-review.sh), put different working dependencies at the paths relative to the project and to the proposal.
Keep the same proposal path, change its dependency twice and repeat the second review with a fresh cache.
Check the ordinary result after each review.
A local-only graph must omit `dx.lock`.
Run [the Git cases](../../../../tests/commands/git-libraries.sh) too so a missing proposed lock cannot fall back to the live one.

When changing both a suite and its graph, give the saved and edited tests different names and make each expect a different return type from the same function.
Check that the mixed pairs report opposite type errors, the original passes and the edited pair reaches a deliberate assertion failure.
Verify the listing and the failure excerpt against the revised source.

For [component previews](../../../../tests/commands/component-review.sh), warm the cache with the same entry and a different result.
Invoke each component, compare the cache before and after review and match the preview to a fresh build after acceptance.
Change the source root, entry and world in a second proposal at the same path.

When widening the accepted arguments to `dx test`, run `tests/commands.sh test-buffer manifest-review git-libraries` together.
Check the [usage errors](../../../../tests/commands/test-buffer.sh) for former single-file limits and verify that newly accepted combinations reach lock validation.

When resolving a parent link for [saved tests](../../../../tests/commands/test-filter.sh), switch the link between suites with equal file sizes, timestamps and imports.
Change one name and the outcome of a shared test, then compare both the listing and assertion report under the original label.
Run `node tests/local-compiler.mjs --compiler FILE.wasm --explicit` to catch extra workers when a batch includes a link to the compiler directory.

When a command [lists package directories](../../../../docs/spec/dependencies.md#passing-package-directories-to-another-command), pass the results to the installed test runner.
Include a leading dash and a trailing newline in separate names and check the exact test labels.
To reproduce descriptor exhaustion cheaply, repeat an empty directory under a [lower soft limit](../../../../tests/markdown-discovery.sh) and compare the ordered results with a single walk.
Check argument limits separately with a [path list](../../../../docs/spec/tests.md#reading-test-paths) larger than `getconf ARG_MAX`.
On Linux, run the consumer in a subshell with `ulimit -Ss 1024` and compare the saved and piped selections with the same inputs under the original limits.

For launcher path changes, repeat [the standard library checks](../../../../tests/build-session.mjs) in both the checkout and the installed package.
Compare a link to the library itself with a direct library under a linked installation home.

When changing directory grants for [checked edits](../../../../tests/commands/select-typed.sh) or [package transfers](../../../../tests/commands/git-graph.sh), compare siblings whose names differ only by a trailing newline.
Check both directories after the operation because shell command substitution can silently select the wrong one.
Also pass the same path through a directory link followed by `..` to the editor and its tests.
Use distinct contents at the two possible destinations so a lexical path cleanup cannot silently run the wrong suite.

For publication through staging directories, run the [project rename checks](../../../../tests/commands/project-rename.sh) on Linux and macOS.
Vary the directory link count when a regular file appears and verify that cleanup still succeeds.
Vary the directory permissions separately and confirm that publication stops with the original files intact.

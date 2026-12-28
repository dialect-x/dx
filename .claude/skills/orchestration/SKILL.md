---
name: orchestration
description: Always use this skill for dX repository work to decide when to delegate, verify contributions and sample model quality. Update it when new evidence changes the guidance.
---

# Orchestrating dX development

Keep a small task local when a handoff and independent verification would cost more than doing it directly.
For independent work, follow the session's delegation permissions and check which models and reasoning efforts are available.
The primary agent owns design decisions, review, integration and publication.

## Choose a worker

| Task | Model | Reasoning effort | Verification |
| --- | --- | --- | --- |
| Locate callers or list explicit fixture cases | `gpt-6-luna` | `medium` | Check tracked references and indices mechanically. Exclude inferred signatures and execution counts. |
| Test one pure call against a fixed example | `gpt-6-luna` | `low` | Start with one request and no tools. Break the targeted case and check the failing label. |
| Implement a bounded fast path with existing helpers | `gpt-6.1-terra` | `medium` | Run model checks and time both the shortcut and the path that still does all the work. |
| Design independent tests for boundary behavior | `gpt-6.2-sol` | `medium` | Remove duplicate coverage and break each new case independently. |
| Port a bounded fixture with a known baseline | `gpt-6.2-sol` | `medium` | Compare old and new outputs and run a negative control. |
| Audit a bounded test migration against the original | `gpt-6.2-sol` | `medium` | Replay the old and new sequences and verify reported gaps independently. |
| Find a counterexample for a dependency or cache rule | `gpt-6.2-sol` | `medium` | Reproduce the sequence in the real tool and show which wrong result the case detects. |
| Port interacting fixtures with traps and shared state | `gpt-6.2-sol` | `high` | Check every observable effect, trap and byte comparison. |
| Independently review a sample or resolve ambiguous semantics | `gpt-6.3-astra` | `medium` | Check conclusions against source and executable evidence. |

Treat these as starting points for the tasks shown.
If a model is unavailable, use the primary agent or another permitted worker with the same checks.

## Bound the handoff

Give each worker the relevant revision, input paths, exact output boundary, acceptance checks and exclusions.
Provide only the context needed for that assignment.
For a test of a new output format, give the worker the exact expected bytes and an example in that format.
Check the empty output and the final separator independently.
For a review of several declarations, try a single structural query in the assigned copy and give the worker the working query.
Confirm the returned page includes the last declaration the worker needs.
Before assigning an API review, [verify checker availability](references/thin.md#check-the-result) and compare the result pages with the same installation’s [structured help](references/thin.md#compare-standard-interfaces).

Before a [thin assignment](references/thin.md), check the selected paths and run the named test by filename.
Check `thin dx` before overriding `DX` because the launcher path affects whether thin can reuse its cached engine.
For a [named session](references/thin.md#measure-a-handoff), check the `flock` result from `thin doctor --json` even when the command succeeds.
For a nested loose test, set the [import root](references/thin.md#check-the-import-root) explicitly when two directories supply the same module.
When reusing a plan, [compare the original selection](references/thin.md#check-the-assigned-copy) with both the Git index and working files.
For a bounded edit, preflight the selected files with the same compiler and sandbox the worker will use.
When a worker runs a test through a task, check the job state, exit code and discovered tests.
Inspect uncovered files in the affected test list.
For a bug fix with a changed test, [run the proposed assertions on both revisions](references/thin.md#check-a-regression-before-approval) and verify which assertion catches the bug.
With Node blocked, [select suites with `thin affected`](references/thin.md#find-callers-of-a-standard-module) and run them directly with dX.
Check the [size of selected compiler files](references/thin.md#select-compiler-tests) and their total before staging them.
For a focused regression, select the test and its imports for the worker and check callers of the implementation in the full checkout.
When [selecting libraries from a registry](references/thin.md#select-libraries-by-subject), compare the selected test files with the requested directories because the manifest list also includes dependencies.
For [installed Git packages](references/thin.md#check-a-locked-project), verify the lock with the dX executable selected by thin and check whether any root nicknames share a target.
If an installed library explicitly pins another commit, check the affected listing before assigning the test.
For [loose tests beside the standard library](references/thin.md#find-callers-of-a-standard-module), pass both `--std-root std` and `--loose-root tests` during discovery.
Verify a caller reached through a sibling even if `uncovered` is empty because a direct caller can hide a missing import.
Run the selected suites with the intended dX installation and check callers outside the scanned directories separately.
When comparing an affected run with full discovery, check each file’s ordered test names and outcomes.
For a helper that runs as a separate program, exercise its [launcher](../../../tests/markdown-discovery.sh) because an import graph can miss that dependency.
If the selection lacks a needed form, [verify a short example](references/thin.md#check-the-assigned-copy) with the worker’s compiler before sending it.
When changing a traversal, give the worker both visit orders and one syntax example.
Ask for the smallest input with [different first errors](../../../compiler/program.test.dx) and check both predictions with separate builds.
Keep short tests that combine mutations and nested ranges local.
For a proposed sequence of mutations, check each call’s return type and trace the expected state after each write.
For range writes, vary the destination offset independently and check untouched bytes on both sides.
Write a short regression locally when the failing case is known and a neighboring test already gives the pattern.
For a longer assignment, identify the relevant example and check how many calls the worker spends finding it.
Reserve a call for a checked proposal and count a returned answer without the requested edit as unaccepted.
For a read-only review, ask for a specific counterexample and verify it against the real code and a deliberately incorrect alternative.
Use a private checkout and cache for each writer and share verified compiler artifacts read-only.
Run negative controls in a separate copy while a worker still owns its checkout, even after it reports a file ready for review.
Use the [test migration checklist](references/test-migrations.md) for checkout isolation, command traces, resident sessions and Node removal.
Have workers return their changes, verification results and unresolved assumptions to the primary agent.

Review each change against the original behavior and correct omissions before integration.
For edits to `copy-units` or `builder-units` in [std/text.dx](../../../std/text.dx), run `tests/commands.sh list-law` before broad tests.
Check the [builder proof](../../../verify/builder-prefix.md) with `bash verify/text-prefix.sh` because a type-correct change can invalidate its source pattern.
For generated test matrices, trace assertion calls by kind in the original runner before assigning a port.
When batching requests, compare successful and failing calls in one ordered trace.
Check side effects separately from return values, including memory that must remain untouched.
For branch elimination, compare [diagnostics in unreachable arms and effects in discarded results](../dx-compiler/references/backend/lowering.md) as well as the code for a returned value.
Check the original cases separately from new coverage and use a negative control to show the checks detect a regression.
When a regression test should return false on an earlier implementation, run the unchanged test with the same [test session](../dx/references/commands/tests.md#test-sessions) tools on both revisions.
Send `results` and require `false` on the intended label and `pass` after the fix.
A trap can produce the same exit status and failure count.
For host imports, verify the number, order and types of both parameters and results and link a real call with the target runtime.
When Wasmtime rejects two identical printed signatures, compare their recursive type groups, including [markers for unit results](../../../docs/spec/external.md).
When the [representation of an opaque type](../../../verify/abi.md#opaque-records-across-upgrades) changes, link a producer and consumer built with each toolchain and test both mixed pairs.
Check the recommended migration with the same inputs before documenting it.
For a typed import that fails to link, repeat the test with an unchanged type to distinguish a layout change from a general toolchain incompatibility.
When a test expects a raw boolean result of `1`, [try returning `2`](references/test-migrations.md#callbacks-and-fixtures) as well as `0`.
When a provider returns fixed values, [count calls](../../../tests/wasm/wide-recovery/run.sh) around each invocation and check that skipped and repeated calls both fail.
When several instructions share an opcode, redirect a metadata entry to another matching opcode and verify that the site check fails.
For [source maps](references/test-migrations.md#compare-the-original-behavior), check both the start and the contents of each gap against the disassembly.
For repeated lookups, verify that shifting all intervals by one byte changes the expected result.
Review each new library suite with `./dx test FILE.test.dx` before integration.
When checking a package, compare the public modules in its [declaration](../dx/references/commands/dependencies.md) with the imports reached by its tests.
A passing suite can omit a public module, while standalone tools can legitimately fall outside both sets.
After changing a standard library import, run affected fixtures with `--adapter` as well as `--compiler`.
The command can find a transitive dependency missing from the [adapter’s explicit inputs](../../../tests/wasm/adapter.dx).
When [batching independent modules](../../../tests/wasm/derivations/run.sh), compare every output with its isolated build.
Keep the declared library name fixed when comparing generated projects because renaming a library can change the Wasm type of an imported record even after stripping.
When comparing [standard library revisions](../../../spec.md#standard-library-policy), copy the launcher and its tools into each checkout and test an API that exists in only one revision.
A symlink to the other checkout's tools can redirect the general runner to its standard library.
Default discovery uses the library directory as its import grant, so a passing `--workspace` run can hide a dependency outside that directory.
When a [launcher change](../../../docs/spec/launcher.md) shares code between checkout and installed commands, time both with fresh and warm engine caches.
A warm run can hide the cost of compiling code used only by the other entry point.
After an emitter change, run [the portable checkout check](../../../tests/checkout-portable.sh) with `--compiler lib/dx.wasm` from the pinned release.
The seed can emit different bytes on its first pass, so compare the checkout compiler’s own build with the [verified bootstrap](../../../tools/bootstrap.sh).
For [command help](../../../tools/command-help.sh), include [the expected output](../../../verify/help.dx) in the assignment and run `tests/commands.sh offline-help` before the full bootstrap.
Before merging a compiler or standard library change, check [the compiled help reader](../../../tools/offline-help.sh) on Linux with `--check` and the pinned seed.
If a tracked helper changes, regenerate it with `--write`, repeat the check and run [the offline examples](../../../tests/offline-help.sh) with Bash.
For changes to collection growth, compare [small heap failures](../../../tests/wasm/arrays/small-heap.dx) and time sparse and dense results across several sizes.
Include sizes just beyond a growth boundary to expose extra copies.
When an allocation change slows a later [benchmark case](../../../bench/workloads.md#lexical-paths), run it alone and first in the same sequence with the same heap settings.
Report both the isolated and full results when the order changes the conclusion.
For a bounded snapshot, [test the same heap limit](../../../tests/wasm/iterators/map.dx) with a dense result and a large request that can reach only one item.
Place the only reachable member in the first and last eligible buckets in separate runs.
Check that a later collision chain can still fill the result after a sparse start.
For [graph walks](../../../tests/wasm/trees/walk.dx), check a long cycle and a dense graph separately with the same heap limit.
Keeping the old queue can pass the dense case and copying each neighbor list can pass the cycle.
For [malformed UTF-16 tests](../../../tests/semver.test.dx), assemble the input with packed units or `text/join` and assert the raw unit at the expected offset.
Using `text/format` on an isolated surrogate can trap before the call under test.
For [hash set operations](../../../tests/map.test.dx), compare membership with an independent model and mutate each result to check that the inputs stay unchanged.
Run [repeated copies](../../../tests/wasm/iterators/map.dx) after deleting all but one member because ordinary dense cases can hide the cost of retaining empty buckets.
For [map intersections](../../../bench/workloads.md#map-intersections), put that survivor at either end of the table and reverse the arguments.
Check which key object and value survive when a scan changes direction.
For [range operations](../../../tests/range-set.test.dx), use distinct endpoint objects that compare equal.
Change the selected object in one operation at a time and require its identity check to fail even when membership is unchanged.
When skipping a [shared prefix](../../../tests/text.test.dx), include a string that ends with the high surrogate of a pair in the other string.
When removing [text copies](../../../tests/text.test.dx), compare `ref/same` as well as contents on misses and empty inputs.
Callers can observe sharing through a packed array reference.
When changing [literal comparisons](../../../bench/workloads.md#literal-matching), time misses at each end as well as complete matches.
Exercise each caller because a suffix and an opening delimiter can reject candidates at different ends.
To check [text pattern order](../../../tests/standalone/pattern.test.dx), make two pooled literals equal through a packed array alias and restore the changed units before returning.
Reverse the comparisons within one length group and require the test to distinguish which arm won.
For a [prepared path](../../../tests/path.test.dx), change the backing buffer after preparing the base and check the next result against the original names.
Time long names as well as short ones to catch extra passes over the output.
If a [benchmark](../../../bench/workloads.md#lexical-paths) changes sharply after other cases allocate large results, run it first and in isolation before attributing the change to the code.
For [selector edits](../../../bench/workloads.md#selector-edits), compare `duplicate` and `pair` separately with their results after the large replacements.
Report both orders if they disagree.
When timing a precompiled [benchmark](../../../bench/workloads.md), trace `dx run` and match the Wasmtime options on the invocation that runs the script.
The compiler and the script can use different initial heaps, which can reverse a timing result.
For [reader allocation checks](../../../bench/workloads.md#wasm-exports-and-sections) and [checks for intermediate copies](../../../tests/wasm/arrays/small-heap.dx), run each case in a fresh instance with collection disabled.
Use the same fixture and compiler for both library revisions and confirm that the extra allocation fails at the chosen limit and succeeds when the heap grows.
For functions that adapt a callback signature, test each public entry alone and [both in one program](../../../tests/wasm/arrays/small-heap.dx).
Check the emitted calls since a second caller can force indirect dispatch in a shared loop.
When [timing traversal methods](../../../bench/workloads.md#vector-visits), match the number of callbacks for each loop.
A generic helper in the same benchmark can add a second callback to just one method.
When optimizing a shared parser, compare the stripped size of each reader alone and a neighboring reader that only shares the low-level decoder.
If a changed helper feeds a [compiled library proof](../../../docs/spec/proofs.md), run its command group before merging.
For example, `tests/commands.sh hex-law` checks how the hexadecimal scanner supplies the digit fallback even when only a URL caller motivated the change.
Check [malformed inputs and fixed heap limits](../../../bench/workloads.md#wasm-imports) alongside ordinary and grouped inputs.
For [sorting benchmarks](../../../bench/workloads.md#array-sorting), shuffle each small input independently before timing and repeat the comparison with text keys that share a long prefix.
Repeating one permutation can hide the cost of an extra comparison.
For an ordered prefix, also time `last-low` and count comparisons to catch a scan that restarts at the beginning.
To isolate sort storage without collection, [reuse one comparator result](../../../tests/wasm/arrays/sort.dx) across comparisons and verify the limit against the original implementation.
When timing the same Wasm gives different results across runs, repeat both versions with the engine cache disabled.
For warm launcher comparisons, start with private empty Wasmtime caches and warm both versions with the same commands before alternating timed runs.
When checking the [embedded runner cache](../../../tests/commands/directory.sh), give the compiler and guest separate homes on macOS and separate `XDG_CACHE_HOME` directories on Linux.
Run the same guest with two different directory grants and check the output for each grant and the total number of cached modules.
Use the [native ARM64 rehearsal](../../../docs/spec/self-checks.md#release-checks) for Linux launcher changes.
Check the runner architecture and the number of tests that ran because a platform guard can skip a suite with status zero.
If a [release retry](../../../bench/tests.md#runner-availability) lists a job created after it finished, match its start and finish to the earlier attempt and count that execution once.
Before running the [scalar evaluator](../../../tools/scalar-exchange.sh) under emulation, try `(ulimit -c 0 && ulimit -f 4 && wasmtime --version)` in Bash.
If the engine receives `SIGXFSZ` before loading a guest, repeat the check on the native host with the same limit.
When investigating [cache misses](../../../bench/tests.md#first-evaluator-reply), compare the runner clock with the modification times of the archived inputs.
An import dated after the cache record forces another check.
For execution time alone, precompile each trusted input in a private directory with matching options and check each result before comparing medians.
For a [trait lookup](../../../bench/generics.md#trait-receivers) change, hold the calls fixed and vary how many unrelated implementations share the trait.
Measure the self-build and an application that uses the affected feature because their costs can differ sharply.
For stdout changes, count successful writes with the [command fixture](../../../tests/fixture.mjs) and compare the bytes.
Time the command separately because the observer checks the output file size after every write.
For [paired launcher benchmarks](../../../bench/launch.md#warm-command-launches), run both commands outside their checkouts with the same absolute input paths.
Swap the launchers and time plain scripts separately from `--grants` because a preceding host build can slow the next launch.
When reviewing macOS launcher changes, put `/bin` first on `PATH` and verify `command -v bash` prints `/bin/bash`.
Running only the parent script with Apple's Bash can leave child launchers on Homebrew Bash and hide failures.
For [test table changes](../../../bench/tests.md#resident-test-tables), vary the table initializer and element encoding independently.
Compare several sizes of cheap suites with real compiler tests and verify that every case still gets a fresh instance.
For [compiler heap changes](../../../bench/heap.md#compiler-heap-sizing), measure a fresh test cache, a verified repeat and an empty Wasmtime cache separately.
Check the `-O` setting on the [Wasmtime command](../../../tests/checkout-portable.sh) because the test listing also passes the heap size as data to the compiler.
When a [short compiler run](../../../bench/heap.md#compiler-startup-on-macos) takes much longer than its guest profile, sample the native process through shutdown.
Check compiler flags separately from the options used to run scripts and tests.
When timing many short processes, keep per-process tracing in a separate run.
Compare complete uninstrumented runs in both orders and check their output against the same baseline.
Repeat discovery without `sha256sum` on macOS because the stream path compiles before the test cache lookup.
Check optional tools with separate `type -P` calls because Bash 3.2 can report success for a list containing a missing command.
Run [checkout helpers](../../../tests/checkout-portable.sh) with Node blocked and `DX_CACHE_DIR` under a regular file to exercise the private compiler fallback.
For [shared session helpers](../../../tests/commands/checkout-session.sh), open a checker and a test session together with the same empty cache.
Vary the inherited descriptors and force another compiler to publish between a build and its verification.
[Trace the allocated directory](../../../tests/commands/checkout-workspace.sh) before cleanup because macOS `mktemp -d` can ignore `TMPDIR` without an explicit template.
Point `TMPDIR` at an empty directory and check that `rmdir` succeeds after the command because a helper can replace the compiler's cleanup trap.
For new launcher dependencies, run [the direct build checks](../../../tests/launcher.mjs) with `--compiler FILE.wasm --builds`.
They exercise the installed launcher on a private path that must include each required utility.
When changing Wasmtime features, check both the [shell launcher](../../../dx) and the [Node fallback](../../../tools/standalone.mjs) on each affected architecture.
On ARM64, compare one-shot and resident continuation builds before checking that Wasmtime 48 reports disabled stack switching at run time.
For [component reports](../../../tests/commands/component.sh), compare a cold checkout without GNU `sha256sum` with the installed archive.
For batched input checks, change a file in a full batch and one in the last partial batch while preserving size and modification time.
Verify each change invalidates the cached result and restoring the bytes permits reuse.
Check both `deps --json --wit` and `deps --json --target NAME` because only the target also requires the component input reader.
On macOS, alternate these queries twice with distinct seed and checkout compiler bytes and count builds of `component-report.dx`.
Repeating either query alone can hide eviction of the other build.
Repeat the target query in the [checkout check](../../../tests/checkout-portable.sh) with Node blocked and `DX_COMPILER` unset because the command runner exports a compiler.
Trace which Wasm module resolves a local component and one with a named WIT dependency because identical output can hide a fallback to the full compiler.
The archive ships prebuilt helpers and can pass even when the checkout cannot build them.
When tracing a regression across revisions, run the same command with the same seed on both sides of the change.
Repeat with each rebuilt compiler because some helpers use `lib/dx.wasm` directly.
For a [Bash 3.2 test run](../../../tests/portable-test.sh), check the expected names, summary and diagnostic stream alongside the exit status.
When testing an [unsaved dependency](../../../tests/commands/test-buffer.sh), make it shorter than the failing test's position and compare the exact expression in the report.
Repeat after changing the saved suite during compilation to verify that the reporter uses the compiler's snapshot.
For [checked writes](../../../tests/commands/select-typed.sh), make a marked example fail while an ordinary test passes.
Check the listing, failure location and original bytes because a skipped example can allow the write.
Cancel just the launcher during a successful check and wait for the output pipe to close before comparing the source.
Stopping the whole process group can hide a child that would still replace the file.
Use the [two-pipe fixture](../../../tests/stdio-session.sh) for command checks that need a reply before EOF.
For [closed output](../../../tests/commands/edit-fixture.sh), open the writer with a temporary read/write descriptor and close that descriptor before starting the command.
Repeat the check under both Bash versions because a background reader can interrupt or block the writer as it opens.
For [external projects](../../../tests/commands/project-fixture.sh), run with `TMPDIR` linked to a directory with spaces and compare the physical paths in diagnostics and [definition results](../../../tests/release-loop.sh).
When adding a [selector option](../../../tools/selector-command.dx), check both the launcher and the [comparison reader](../../../tools/span.dx) on a file whose result depends on the option.
The reader must either pass the option to its host or reject it before a write.
For [reference queries](../dx/references/commands/types.md), start at both the declaration and a use and compare all returned spans.
Include an unrelated declaration with the same spelling because checking only uses can miss a declaration with no definition target.
When changing [entry namespaces](../../../docs/spec/commands.md#checking-a-file-as-a-library-module), check a saved file and an unsaved edit through both rename and patch previews.
Include a workspace with [local siblings under `std/`](../../../tests/commands/deps.sh) because a preview can lose the project path even when `check-source` succeeds.
When reviewing [checker session reuse](../../../tests/commands/checkout-check.sh), send identical drafts to two imported files for which only one replacement type-checks.
Switch back to the first file and check the saved entry again.
For [test sessions](../../../tests/commands/test-session.sh), prime a saved record in a separate process before starting a new session on a failing draft.
Return to the saved suite and compare the reported values and record contents with a fresh run.
When a large [filtered suite](../../../docs/spec/tests.md) slows down, compare its resolved UTF-16 source size with the [reuse limit](../../../docs/spec/sessions.md).
Time a second edit to the same literal separately from the first change to the expression.
For a [literal pool](../../../compiler/literal-pool.dx) change, verify reuse separately from code, data and test location equality with a fresh build.
Try a transitive library edit and redirect one of its importers to another already loaded module.
The loader can rebuild an unchanged importer while a changed binding can leave the file order fixed.
After splitting a compiler module, check which tools have become [independent entry points](../dx-compiler/references/migration/comparisons.md).
Run `tests/commands.sh --compiler FILE.wasm source-emission` to verify that `compilerEntries` still covers every declaration.
After a [session protocol change](../../../tests/commands/checkout-session.sh), pair a new compiler with an old checkout host and an old compiler with the new host.
Verify that the first reply reflects the draft or explicitly rejects it and the next request sees the saved file.
For [publication checks](../../../tests/commands/checkout-build.sh), build twice with a draft dependency that has never been saved.
Try its own name through a linked directory as the output and check that the file stays absent.
For timed sessions and [native hosts](../../../tests/component-string.c), repeat the macOS checks with a private `PATH` where `command -v timeout` fails.
A newer Mac can supply `/usr/bin/timeout` even when the release runner has no such command.
Run `tests/commands.sh --native clock process-host` on Linux ARM64 and Apple Silicon after changing [process imports](../../../tools/process-host.h).
Check that the Apple host rejects an interactive start before the callback and that both hosts preserve exact input with descriptor zero closed.
For a prebuilt runner, follow a granted launch with the same command and an empty executable list under Apple’s Bash.
Require the guest’s denial result because a shell expansion error can stop the launcher before the guest runs.
Hold stdin open without sending bytes to check the native reader's deadline.
Check [helper failures](../../../tests/script-runner.sh) with and without `flock` and verify that both paths preserve the builder's exit status.
Use [count_forms](../../../tests/wasm/recovery.sh) for repeated forms in recovered dX and check a fixture with several matches on one line.
Compare `wc` results numerically because macOS pads counts with spaces.
Allow a missing match only at `grep` and check that a counter which prints the right count and exits with an error still fails the group.
On Bash 3.2, deliberately change an expected value and check that the group fails because `set -e` alone can miss a false `[[ ... ]]`.
For [generated Wasm assertions](../../../tests/wasm/json/run.sh), use a distinct file per case and stop explicitly on a failed redirection.
Break each case separately because Bash 3.2 can repeat a stale file after a `noclobber` error.
Run `bash -n` on the script because an EXIT trap can hide a late syntax error.
Exercise optional arguments with an empty array and a populated array.
An empty expansion under `set -u` can [stop the script with status zero](../../../tests/script-runner.sh) before the first check runs.
For a [checkout launcher change](../../../tests/local-compiler.mjs), trace process starts with only the seed installed and repeat with a broken compiler input.
Give each [first listing or target lookup](../../../tests/checkout-portable.sh) its own empty cache because an earlier build can hide a Node fallback.
When reviewing a copied checkout on ARM, put failing executables at the Linux amd64 host paths and check the call log after one-shot commands and sessions.
Isolate the test cache so an earlier suite cannot satisfy a later reporter build check.
Count both `build` and `build-inputs` for the compiler and each helper in the [warm checkout checks](../../../tests/checkout-portable.sh) because a failed rebuild can precede a successful cache hit.
A warm compiler can still rebuild a helper on every call.
For macOS cache changes, record `type -P sha256sum` because the system can provide `/sbin/sha256sum`.
Repeat with only `shasum` and edit an imported source without changing its size or timestamp.
For an [installed launcher](../../../tests/portable-cache.sh), switch between the shell and bundled reader in both directions without clearing the cache.
Trace the same test request on each pass because [explicit Markdown tests](../../../tools/test-command.sh) use a separate cache from saved dX suites.
For [Markdown batches](../../../tests/commands/checkout-markdown.sh), mix ordinary fences with a compile-time call and confirm that only its fence retries individually.
When testing a page offset, put two fences on a page after the first full group and count compiler calls on a warm run.
A single fence can reuse its own cache entry even when the group reader restores the wrong position.
Compare the same shell and compiler selection across revisions and count `--table --fences` calls alongside the saved proofs.
A grouped reader can run successfully on an empty cache.
When a [cache slot](../../../tests/markdown-discovery.sh) holds a module and a separate proof, interrupt publication between the two renames.
Use two selections with different compiled bytes and check for a miss followed by a hit after repair.
Repeat the [installed check](../../../tests/release-project.sh) before and after installing the native test host because its tables use a separate directory.
For a [suite cache change](../../../tests/commands/checkout-suite.sh), compare case invocations on cold and warm runs and edit one range of a parallel listing without changing the file size or timestamp.
For [macOS checkout batches](../../../tests/checkout-portable.sh), switch from automatic selection to an identical compiler supplied with `--compiler` and count compilations.
A correct report can hide a cache miss when a record contains the compiler's temporary path.
To check isolation in [module tests](../../../tests/run-wasm.sh) and [portable test batches](../../../tools/test-portable.sh), deliberately reuse an instance across calls that mutate a global and confirm that the combined script fails.
For WAST assertions, change an expected return value and a trap message separately and require both runs to fail.
Check which scripts succeeded because replaying individual cases can hide the mistake in the final report.
Check that tests growing a table or linear memory run individually because a script keeps all instances alive.
For [guide timings](../../../tests/commands/guide-examples.sh), block Node and use physical absolute input paths on both sides.
A logical path through `/var` on macOS can select a different runner from its resolved path under `/private/var`.
When [suite preparation](../../../tests/portable-test.sh) can retry, interrupt a group after the first reply and check that every case still runs exactly once.
For helpers shared with a command, [check stderr with the Node test runner](../dx-compiler/references/tooling/testing.md) to catch unexpected WASI imports.
For [parallel helper builds](../../../tests/commands/checkout-stdin.sh), delay each helper in turn and verify the exact build counts under both start orders.
Fail both helpers together to check which error reaches the caller and whether it waits for both processes.
Check stderr and fallback calls even when the full test output matches.
Run each [collection preview](../dx/references/commands/previews.md) with its documented imports alone before comparing a batch.
An unrelated import can supply a missing dependency of the generated wrapper.
When tracing the [scalar evaluator](../../../tools/scalar-exchange.sh), embed the real Wasmtime path in the wrapper because only `PATH` survives.
Run [the compile-time tests](../../../tests/compile.test.dx) through the wrapper before tracing the full checkout.
Use explicit exits for failed `[[ ... ]]` assertions and call subshells through named functions because Bash 3.2 can ignore both failures under `set -e`.
Break a [release example](../../../tests/release-loop.sh) locally and check that both the installer and external project stop at the changed output.
For a [line protocol](../../../tests/portable-check.sh) behind a shell, wait for a reply to CR before writing LF and include NUL followed by a digit.
Compare the exact replies with the previous host because Bash can silently join the bytes on either side of NUL.
For a [terminal interrupt](../../../tests/eval-terminal.sh), replay with the runner's Bash version and check the next request through the same compiler.
For [package upgrades](../../../tests/release-loop.sh), save the lock and dependency report with the old toolchain before switching.
Use the upgraded toolchain to compare a fresh fetch with offline reuse of the old cache, including the built programs.
For an [installer change](../../../tests/install.sh), force both checksum and sample program failures and check the old launcher and the caller's directories.
Keep one checker open across those failures and verify that it sees a dependency error and its repair.
When changing the session host, exercise the installed Linux checker with Node blocked under both Bash 5 and an older Bash that uses named pipes.
Use a linked `TMPDIR` and check relative and absolute source names through a linked project directory with Node blocked.
For a [binary session](../../../tests/portable-check.sh), send adjacent payloads in one write and check the final delimiter on both platforms.
Include the failing command or missing reply in a timeout diagnostic so the next run can isolate the stalled exchange.
For launcher path changes, repeat [the standard library checks](../../../tests/build-session.mjs) in both the checkout and the installed package.
Compare a link to the library itself with a direct library under a linked installation home.
When changing directory grants for [checked edits](../../../tests/commands/select-typed.sh) or [package transfers](../../../tests/commands/git-graph.sh), compare siblings whose names differ only by a trailing newline.
Check both directories after the operation because shell command substitution can silently select the wrong one.
Also pass the same path through a directory link followed by `..` to the editor and its tests.
Use distinct contents at the two possible destinations so a lexical path cleanup cannot silently run the wrong suite.
For [library callers](../../../docs/spec/commands.md#checking-a-file-as-a-library-module), export `select` and use the three-argument built-in inside the module.
Verify the ordinary entry rejects the reserved name and the module check reaches the proposed dependency.
Run the [affected groups and integration checks](../../../AGENTS.md) in the primary checkout.
For a process timeout, test both a slow sequence with steady replies and a worker that stops responding.
For [session shutdown](../../../tests/portable-check.sh), check a worker that stalls after the last reply with stdout open and another that closes it first.
Include a delayed cleanup marker to catch premature termination.
If a synchronous [fixture tool](../../../tests/fixture.mjs) stalls, sample both processes and check who still holds the input pipe open before raising the timeout.
When migrating to file input, reject stdin in a test wrapper and compare the command, input bytes and result with the original run.
If the first reply is late, time cold and warm starts under the same CPU limit and compare [the probe and worker options](../../../tests/test-host.mjs).
When counting [compiler warmups](../../../tests/local-compiler.mjs), give each invocation the same available memory and check the heap arguments.
Cross the worker memory threshold in a separate assertion because changing heaps can legitimately add a probe.
For a [discovery timeout](../../../tests/self-host-suite.mjs), compare the Wasmtime heap option with the preceding application checks and time the first two module compilations separately.
Check that shutdown preserves the first failing request and its diagnostic.
When dividing [command checks](../../../tools/release-group.dx) across runners, compare the combined names with the full native inventory and keep all emission groups in one job.
Check the logs for a self-build comparison in every emission group because a partial run can pass with that comparison skipped.
For a timeout on the first checkout request, repeat the hosted groups with a cold engine cache and the same worker count on fewer CPUs.
Time automatic selection and the [alternate compiler](../../../tests/commands/checkout-session.sh) separately from warm requests before changing a deadline.
Record the helper heap options because one compiler can require several Wasmtime compilations before the first reply.
For a cancelled job, [check the runner assignment and steps](../../../bench/tests.md#runner-availability) before attributing a delay to the tests.
The general macOS capacity warning can appear on successful jobs too.
Verify operating system and shell behavior on the target platform with a cold cache.

Review a [planned release](../../../docs/spec/organization.md#publishing-a-milestone) against a complete user workflow.
For a [walkthrough](../dx/references/commands/markdown.md#read-complete-shell-examples), use `./dx select --forms '(nth (form fence "sh") 3)' FILE.md` and check the number and order of the scripts before replaying them.
A here-document can quote a complete `@example` fence before the end of the shell script.
Group its related changes in one milestone and keep later prototypes unversioned.
Check the [package marker](../../../tools/version.txt) separately from the [seed](../../../tools/seed.txt).
Between milestones, verify that a development archive reports only the compiler digest even if its compiler matches the last release.
Before tagging, check every exit condition in the [roadmap](../../../docs/spec/milestones.md#release-roadmap).
Match the tag to the tested commit and compare the public downloads with the local package.
Run `tools/check-docs.sh --links --release TAG` in that checkout because relative links in the source file can break on the release page.
For [concurrent packaging](../../../tools/distribute.sh), pause one build until the other finishes and check that the destination is still absent.
Let each build fail in turn and verify cleanup waits for the other one.
Run [archive checks](../../../tests/release.sh) from a clean copy of the artifact's revision when editing package tests.
The runner loads child scripts as it goes and a newer test can call a helper missing from the archive.
Check the latest installer route separately because a historical release can intentionally stay off that channel.
Rehearse the first [verification job](../../../.github/workflows/compiler-release.yml) with `WASMTIME_C_API` unset and an empty `XDG_DATA_HOME`.
Extract a fresh archive before each portable installation trial because an earlier directory grant can leave a working native host in the unpacked copy.
For [fixtures that create files](../../../tests/deployment.sh) without the C SDK, build a command and grant just the fixture directory with `wasmtime run --dir`.
The [roadmap check](../../../tests/release-downloads.sh) must run before the Linux bootstrap jobs install the SDK.
For a portable [release rehearsal](../../../tests/release.sh), block Node before the download checks and check the log after the installers exit.
Run `tests/release.sh --from-seed DIRECTORY` to exercise the published updater before changing the seed.
As a negative control, give [the installer test](../../../tests/install.sh) a different archive with `--previous FILE DIRECTORY` and require a checksum failure before the switch.
Exercise the checkout and installed launcher separately because Apple's Bash can select a different host for the same build.
For [portable builds](../../../docs/guide/installation.md#supply-a-host-function-at-run-time), link a custom import after saving both Wasm and WAT.
Change the provider without rebuilding the command and check that `dx run` still diagnoses the unavailable import.

## Sample quality

Occasionally pick a completed task at random from a batch of comparable tasks, before looking at which ones needed fixes.
Give an independent `gpt-6.3-astra` reviewer at `medium` effort the same inputs and acceptance criteria without revealing the worker's conclusions.
For a large implementation, sample one self-contained behavior.
Compare both answers against the same evidence, including missing cases, incorrect assumptions, rework and verification time.
Record the revision, host, sampled behavior, full model identifiers, reasoning efforts and verified discrepancies in `.local`.
Track accepted results, retries, requests, tool calls and the primary agent’s review and correction effort.
Before removing thin jobs, [record the timing samples](references/thin.md#measure-a-handoff) and count failed checks separately.
Record how many replies supplied usage and leave missing costs unknown.
If a provider reports all requests together on the final answer, count that total once and record which requests it covers.
A matching result alone establishes no cost saving.

At the [retrospective](../../../AGENTS.md#periodic-retrospective), narrow a role when errors recur or checking costs outweigh the savings.
Before repeating a handoff, check whether a local test already answers the question.
Compare accepted findings and edits with the effort of assigning, verifying and correcting the work.
Expand a role after repeated verified successes.
Update this skill when a lesson transfers to other tasks and recheck the affected advice when model versions change.

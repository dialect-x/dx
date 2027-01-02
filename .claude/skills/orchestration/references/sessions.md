# Checking sessions and test execution

## File watchers

When a [watch check](../../../../tests/commands/test-watch.sh) expects one edit, stage the complete file under an unwatched suffix beside its destination and rename it into place.
An in-place copy can expose an empty file for one scan and trigger another run after the copy finishes.
Keep the quiet check after an identical replacement and verify a same-length edit with its timestamp restored.

For an extra cycle after a deletion, remove an imported data file between the directory listing and its read.
On Linux, watch for the importing source to open during the scan and make it large enough to finish removing the data file before the reader checks it.
Expect `changed` once and then `same` from the [watch reader](../../../../tools/test-files.dx).
Repeat for a subdirectory removed before descent and check that restoring the input still triggers a run.

Also change unrelated temporary files during enumeration.
A missing child can make the host report the containing directory as missing.
Check the [simulated listings](../../../../tools/test-files.test.dx), then run the reader with continuous file creation and removal beside an imported file.
Require silence for unrelated changes and exactly one cycle per saved input after each observation settles.

## Overlapping editor requests

When an editor caches a document across asynchronous reads, give a reviewer the read, invalidation and response paths together.
Ask for one event order that could return a stale result and the smallest observable difference.
Include alternate inputs such as a completion query on repaired text.

Reproduce the result by blocking a later read, changing an earlier dependency and waiting for the server to acknowledge the new value before releasing the read.
Check the obsolete value on the previous build, then require a content change error and a fresh result on the next request.
The [worker tests](../../../../plugins/vscode/tests/runtime.test.mjs) exercise this without a timing threshold.

For an editor query that depends on a directory listing, [count compiler preparations](../../../../plugins/vscode/tests/runtime.test.mjs) on an unchanged second pass.
Add and remove a caller between checks without sending a file notification.
Check that a changed listing refreshes the module while unrelated entries retain their previous results.

For an affected test preview, ask the reviewer to change an excluded suite into a caller before the first compile.
Delay the filesystem notification and check that the old selection stops and a new selection includes the caller.
Also add a new suite to check the inventory separately from the contents of existing files.

For test runs after saving, deliver a late filesystem change for the open buffer while an import read is paused.
Repeat with a real buffer edit and with a closed import in the same change batch.
Only the first request should complete.
Exercise the [Test Explorer listener](../../../../plugins/vscode/tests/test-explorer.ts) separately because the client can cancel the run before the server sees it.
For continuous tests, delay the first read of a closed dependency past the client's notification batch.
Check that cancellation is immediate and the next run starts after the matching notification is sent.
Use the [installed host probe](../../../../plugins/vscode/tests/installed.cjs) to check that order without relying on the delay.

For a Boolean setting synchronized by the [language client](../../../../plugins/vscode/src/extension.ts), subscribe to its containing section.
The client skips false values when a subscription names just the leaf.
Toggle the setting both ways in the [desktop and web hosts](../../../../plugins/vscode/tests/editor.ts) because a direct protocol test bypasses that conversion.

When a [project generator](../../../../plugins/vscode/src/starter.ts) stages files in a watched workspace, exclude its private directories from searches and file events.
Creation events can arrive after publication and cancel the first test.
[Run a new test immediately](../../../../plugins/vscode/tests/test-explorer.ts) in both hosts and check that a real dependency change still cancels a run.

For an [editor](../../../../plugins/vscode/tests/editor.sh) setting change, put a temporary `.code-workspace` file outside the watched folder and wait for the configuration event.
A folder setting can write `.vscode/settings.json` and deliver a second event during the next scan.
Check that toggling the setting removes a closed test item and that a real dependency change still cancels the run.

When a selection outlives editor items, check two files with the same test name and recreate one group after a syntax error.
Include one item and exclude the other.
Check each choice after repair because an identifier can be unique only among siblings.

## Installed editor clients

When a CLI change adds an import to a shared compiler module, check the editor before pushing.
A module build can retain an unused host import through a transitive dependency such as `project-rename` and `cache-record`.
From `plugins/vscode`, run `npm run build && node --test tests/grammar.test.mjs` to check that all three Wasm modules still load without host imports.
Keep stdin and filesystem access in the command entry points and pass readers to shared code.

For a packaged extension, place the test entry point inside the extracted extension and assert the actual host kind and the final test message.
A successful wrapper exit can precede test execution.
When changing workers, check cancellation during startup and exercise a real nested worker in the web host.
Keep its script URL alive through disposal because the host can load it after construction.

For editor builds, run the [packaged host checks](../../../../plugins/vscode/tests/editor.sh) with `--testing` on desktop and web.
For `--testing`, set `DX_VSCODE_ARCHIVE` only for a trusted archive with a [stable version](../../../../plugins/vscode/src/release.ts).
An archive marked `unreleased` can supply the ordinary CLI comparison.
Unset the variable for Test Explorer on development builds to use the [same fixture as CI](../../../../.github/test-vscode.sh).
Verify the exact caller ranges in the [greeting project](../../../../examples/greet/main.dx) and compare all four saved builds across both tools before and after the rename.
For development runs, use the checkout compiler for the preview even when the editor build fixture still uses an older seed.
Include `wasm-tools` when the [editor workflow](../../../../.github/workflows/vscode.yml) builds the checkout's test discovery helpers.
Repeat the comparison with `DX_VSCODE_ARCHIVE` set at a release because the archive already contains those helpers.
Shift just one CLI range in an unopened test file and require the editor check to name that file before it applies the edit.
A count alone misses shifted locations and the editor process can exit successfully without saving a build.

Between successive Quick Fixes, wait for a diagnostic change that distinguishes the new buffer from the old one.
Replacing a single letter with `_` leaves later ranges unchanged.
Check that the first warning disappeared and the next one remains before requesting its edit.
Compare the final unsaved text with the CLI preview and test delayed change delivery on the web host.
When the web host returns no actions for a visible warning, wait for the provider within the same document version.
Reject a different range or replacement before applying the edit.

For a VS Code picker, exercise duplicate labels on desktop and web in isolated test profiles.
Fill the visible filter input, check the remaining row and verify the URI after accepting it.
The editor's `type` command can leave the picker unfiltered and accept the first result.

For [standalone LSP changes](../../../../plugins/vscode/tests/lsp.test.mjs), open the extracted server with [a second client](../../../../plugins/vscode/README.md#connect-neovim) outside VS Code.
Jump from a project call into the bundled standard library and find the original caller from there.
Use `iter/range` to exercise the cycle between `std/iter` and `std/array`.
Compare references at both ends with a same-named project module present.
Sort by URI and range first because the caller and declaration can return the same locations in different orders.
When changing how the editor identifies an entry, run the [sweep of all bundled modules](../../../../plugins/vscode/tests/runtime.test.mjs) as well.
Check the exact word and line in the opened file because a protocol test can resolve a virtual URI that the client cannot display.
Wait for the client to send an unsaved change before checking the refreshed workspace symbols.
After a multi-file edit in headless Neovim, observe `LspNotify` for `textDocument/didChange` on each affected open URI before checking the whole workspace.
A synchronous request for the caller can leave a change to its imported declaration pending.
For a versioned rename, verify the client's advertised `workspace.workspaceEdit.documentChanges` and compare the applied buffers with the terminal preview.
Check a closed document's null version on the wire because clients can omit null fields when decoding the response.
When a Neovim script makes several edits in one Lua call, finish each undo block with `vim.cmd("let &g:undolevels = &g:undolevels")` before the next edit.
Check both the restored lines and their diagnostics after undo and redo.
When testing cancellation through Neovim, wait for progress to end and the request to leave the pending set.
Neovim consumes the cancellation response internally, so a synchronous handler can time out even after the server has stopped.

For [navigation caches](../../../../plugins/vscode/tests/runtime.test.mjs), measure an unrelated edit and a change two imports away.
Prime an open caller through diagnostics before asking for its calls and references.
Break an import in a previously valid graph and restore it, checking exact ranges on both sides.
An unresolved import alone can fail before the server saves any result.

For [workspace timings](../../../../bench/editor.md#comparing-loose-files-and-a-library), compare the same sources with and without a library manifest.
Measure the first check, an edit with no importers and a change to a shared dependency followed by its repair.
Compare distinct error locations with the CLI because many callers can fail at one imported use.

For an explicit workspace check, change a closed dependency on disk without sending a file notification.
Compare the result with a fresh compiler and repeat after creating or removing a manifest.
When two entries report errors in the same file, invalidate one and verify that each remaining error still has a caller.
Compare a whole checkout with its source subtree under the same grant.
Include a manifest without consumers and a nested loose module whose import resolves to different files from two roots.
Change only the second file and require a type error at the original use.

For a [rename across files](../../../../compiler/project-rename.test.dx), make the second module export both the original and proposed names with the same type and different results.
Check which declaration the shared call reaches from each root before and after the proposed edits.
Both programs can still type-check after a shared call silently switches to a different function.
For insertable hints, [check every proposed edit](../../dx-compiler/references/tooling/models.md#apply-every-suggested-edit-in-the-checkout) and inspect the skipped files.
Compare the raw hints and the offered actions in the [packaged server](../../../../plugins/vscode/tests/lsp.test.mjs).
A command that checks its proposed source can hide an invalid edit still offered by a hint.
Include a generated function around a handwritten call so filtering the whole expression fails.

For named arguments, call a function with `:x x` while `y` holds a different value of the same type.
Rename the parameter to `y` and check that the argument reads `:y x` and the program returns its original result.
When checking a label insertion, have the reviewer give a legal alternative that type-checks and returns a different value.
For [four defaulted parameters](../../../../compiler/editor.test.dx) named `a` through `d`, compare `(f :c 1 2)` with both `(f :c 1 :d 2)` and `(f :c 1 :b 2)` using a function that returns `d`.
For record shorthand, include a function that could silently supply the field after a parameter moves and try the reverse capture too.
Compare the automatic export warning with the actual exports of a module build, including a function in an inline namespace.
Test the accepted edits in both VS Code hosts and compare them with the CLI preview.
Include a [marked example](../../../../tests/commands/project-rename.sh) whose only import is inside the fence.
Check the first and last code lines with CRLF and a non-BMP character, then change either reviewed source before applying.
Use a nested loose module that resolves only through a caller to catch a skipped example entry.
Start from the alias and a reported member offset and compare both previews with the declaration's preview.
In the [same checker session](../../../../tests/commands/position-queries.sh), move an example-only dependency, break it and restore it before repeating the original request.

For [batched definition queries](../../../../compiler/position.test.dx), compare paired requests with the answers for each file alone.
Use the reader's written symbols to enumerate positions in a small import cycle from both roots.
Include duplicate positions, reverse the groups and test adjacent declarations at their shared boundary.
Check the number of positions separately so a missing case cannot look like a wrong answer.

For [caller reuse](../../../../compiler/caller.test.dx), alternate an ordinary check with one queried source and then with two.
The single-source pass keeps the queried file fresh while a multi-file pass can share unrelated bodies in that file.
Compare answers and diagnostics with the cache disabled before interpreting hit counts.
Fill the remaining budget with late cursor positions and check the next ordinary request.

## Unsaved tests and checked writes

When testing an [unsaved dependency](../../../../tests/commands/test-buffer.sh), make it shorter than the failing test's position and compare the exact expression in the report.
Repeat after changing the saved suite during compilation to verify that the reporter uses the compiler's snapshot.

For [a proposed lock with Markdown tests](../../../../tests/commands/checkout-markdown.sh), use two fences and one preparation worker.
Replace the lock and page as the first fence compiles.
Check that both fences report their original results and a fresh command sees the replacement lock.

For [checked writes](../../../../tests/commands/select-typed.sh), make a marked example fail while an ordinary test passes.
Check the listing, failure location and original bytes because a skipped example can allow the write.

Cancel just the launcher during a successful check and wait for the output pipe to close before comparing the source.
Stopping the whole process group can hide a child that would still replace the file.
Use the [two-pipe fixture](../../../../tests/stdio-session.sh) for command checks that need a reply before EOF.

For [closed output](../../../../tests/commands/edit-fixture.sh), open the writer with a temporary read/write descriptor and close that descriptor before starting the command.
Repeat the check under both Bash versions because a background reader can interrupt or block the writer as it opens.

## Reuse and publication

For [project checks](../../../../tests/commands/project-check.sh), compare each session reply with a fresh check under the same grant.
Change the consuming project's lock, restore it and remove a caller that supplied an import root.
Test the input limit with enough result space for a full diagnostic and a smaller unrelated entry.
Otherwise a second eviction can hide whether the unrelated result was reusable.

When reviewing [checker session reuse](../../../../tests/commands/checkout-check.sh), send identical drafts to two imported files for which only one replacement type-checks.
Switch back to the first file and check the saved entry again.

For [named entries](../../../../docs/spec/commands.md#checking-several-named-buffers), alternate libraries that bind the same alias to different types and count the compiler workers.
Compare full replies with `--stdin-file`, including an empty buffer and a missing import below a loose directory.
Those cases can disagree on success or on the path after the first source position.

For [test sessions](../../../../tests/commands/test-session.sh), prime a saved record in a separate process before starting a new session on a failing draft.
Return to the saved suite and compare the reported values and record contents with a fresh run.

When a large [filtered suite](../../../../docs/spec/tests.md) slows down, compare its resolved UTF-16 source size with the [reuse limit](../../../../docs/spec/sessions.md).
Time a second edit to the same literal separately from the first change to the expression.

After a [session protocol change](../../../../tests/commands/checkout-session.sh), pair a new compiler with an old checkout host and an old compiler with the new host.
Verify that the first reply reflects the draft or explicitly rejects it and the next request sees the saved file.

For [publication checks](../../../../tests/commands/checkout-build.sh), build twice with a draft dependency that has never been saved.
Try its own name through a linked directory as the output and check that the file stays absent.

## Batches and test isolation

When a suite reader changes its arguments or stdin, run both `test-affected` and [mixed Markdown discovery](../../../../tests/markdown-discovery.sh).
The mixed path can invoke the same reader outside ordinary dX discovery.
Check the extracted package too because the checkout can fall back to a different reader.

For [Markdown batches](../../../../tests/commands/checkout-markdown.sh), mix ordinary fences with a compile-time call and confirm that only its fence retries individually.
When testing a page offset, put two fences on a page after the first full group and count compiler calls on a warm run.
A single fence can reuse its own cache entry even when the group reader restores the wrong position.

Compare the same shell and compiler selection across revisions and count `--table --fences` calls alongside the saved proofs.
A grouped reader can run successfully on an empty cache.

When a [cache slot](../../../../tests/markdown-discovery.sh) holds a module and a separate proof, interrupt publication between the two renames.
Use two selections with different compiled bytes and check for a miss followed by a hit after repair.
Repeat the [installed check](../../../../tests/release-project.sh) before and after installing the native test host because its tables use a separate directory.

When a suite first uses WASI, compare its output and diagnostics through both [checkout paths](../../../../tools/test-command.sh).
Force the fallback with a non-executable `lib/test-host` in a temporary copy and verify that a guest diagnostic still passes through.
After changing Node arguments run `tests/commands.sh checkout-suite` to check the [fallback invocation](../../../../tests/commands/checkout-suite.sh).

For changes to the evaluation host, run `DX_COMPILER=FILE.wasm node tests/test-host.mjs pages` with a current compiler alongside [checkout commands](../../../../tests/checkout-commands.sh).
The [page checks](../../../../tests/test-host.mjs) trace the portable line reader because a blocked Node executable still lets both native and portable requests succeed.

For a [suite cache change](../../../../tests/commands/checkout-suite.sh), compare case invocations on cold and warm runs and edit one range of a parallel listing without changing the file size or timestamp.

For an [input selector](../../../../tests/commands/test-affected.sh), tell the reviewer which loader rule can redirect an import and which request saves the original graph.
Exercise both an ordinary listing and a filtered miss before adding just the new manifest.
Verify that the first stored test names and the second stored only inputs before checking that both find the new dependency.

To check isolation in [module tests](../../../../tests/run-wasm.sh) and [portable test batches](../../../../tools/test-portable.sh), deliberately reuse an instance across calls that mutate a global and confirm that the combined script fails.
For WAST assertions, change an expected return value and a trap message separately and require both runs to fail.
Check which scripts succeeded because replaying individual cases can hide the mistake in the final report.
Check that tests growing a table or linear memory run individually because a script keeps all instances alive.

When [suite preparation](../../../../tests/portable-test.sh) can retry, interrupt a group after the first reply and check that every case still runs exactly once.

## Session protocols and interrupts

For a [line protocol](../../../../tests/portable-check.sh) behind a shell, wait for a reply to CR before writing LF and include NUL followed by a digit.
Compare the exact replies with the previous host because Bash can silently join the bytes on either side of NUL.
For an [installed prompt transcript](../../../../tests/commands/eval-prompt.sh), use the [pseudoterminal host](../../../../tests/terminal.py) and compare the command echoes as well as the replies.
Run `eval-prompt` on Apple Silicon because macOS `script` can reject piped input before starting the launcher.
For a [terminal interrupt](../../../../tests/eval-terminal.sh), replay with the runner's Bash version and check the next request through the same compiler.
When a new request can refresh imports, change the result of an imported function without changing its type.
Send the new request between two identical calls and check that the second call returns the edited result.

When changing the session host, exercise the installed Linux checker with Node blocked under both Bash 5 and an older Bash that uses named pipes.
Use a linked `TMPDIR` and check relative and absolute source names through a linked project directory with Node blocked.

For a [binary session](../../../../tests/portable-check.sh), send adjacent payloads in one write and check the final delimiter on both platforms.
Include the failing command or missing reply in a timeout diagnostic so the next run can isolate the stalled exchange.

## Timeouts and shutdown

For a process timeout, test both a slow sequence with steady replies and a worker that stops responding.
For [session shutdown](../../../../tests/portable-check.sh), check a worker that stalls after the last reply with stdout open and another that closes it first.
Include a delayed cleanup marker to catch premature termination.

When a [relay](../../../../tests/commands/eval-prompt.sh) simulates a missed EOF, run it against the original launcher with a space in the temporary path.
Require the relay to find a named pipe and the original launcher to miss the wakeup before accepting a passing result.

If a synchronous [fixture tool](../../../../tests/fixture.mjs) stalls, sample both processes and check who still holds the input pipe open before raising the timeout.
When migrating to file input, reject stdin in a test wrapper and compare the command, input bytes and result with the original run.

If a Node check times out only on a busy Linux host, run `chrt -p PID` on Node and its Wasmtime child before changing the limit.
A process manager such as `ananicy-cpp` can put Node in the idle scheduling class, which its children inherit, so any other busy process can stall the check.

If the first reply is late, time cold and warm starts under the same CPU limit and compare [the probe and worker options](../../../../tests/test-host.mjs).
When counting [compiler warmups](../../../../tests/local-compiler.mjs), give each invocation the same available memory and check the heap arguments.
Cross the worker memory threshold in a separate assertion because changing heaps can legitimately add a probe.

For a [discovery timeout](../../../../tests/self-host-suite.mjs), compare the Wasmtime heap option with the preceding application checks and time the first two module compilations separately.
Check that shutdown preserves the first failing request and its diagnostic.

For a timeout on the first checkout request, repeat the hosted groups with a cold engine cache and the same worker count on fewer CPUs.
Time automatic selection and the [alternate compiler](../../../../tests/commands/checkout-session.sh) separately from warm requests before changing a deadline.
Record the helper heap options because one compiler can require several Wasmtime compilations before the first reply.

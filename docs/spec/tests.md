# Test workers, caches and host setup

[Specification](../../spec.md) · [Testing and verification](index.md#testing-and-verification) · [Glossary](../glossary.md)

## Selecting tests by input

`dx test --list --affected FILE` finds the saved dX suites whose current input graph includes `FILE`.
Omit `--list` to run the matching tests.
Use a file or directory argument to narrow discovery or pass a [list of paths](#reading-test-paths) to control the order.
Repeat `--affected FILE` or provide a [NUL-terminated list](#reading-test-paths) with `--affected0-from FILE` for a union of inputs.
Use `--filter TEXT` to keep matching names within the selected suites.
One suite can match several inputs and still runs once.
Add `--explain` to report one matching input per selected suite on standard error.
Only suites with matching names receive a reason.
The first match follows the suite's input order and uses the first spelling supplied for that path.
For example, `dx test --list --affected greeting.dx --explain` can report `greeting.test.dx: input greeting.dx`.
Reasons follow discovery order even when fresh and cached listings share a parallel request.
An empty selection follows the ordinary no-tests diagnostic and exits with status 1.

Resolve each input relative to the working directory and follow links to its parent.
The parent must exist and the final name must be a file or an absent path.
Naming an input grants no additional access.
A suite matches its own entry, direct or transitive imports and the manifests and locks consulted during resolution.
An absent `dx.lock` can be an input because adding it can change the result.
A renamed or removed import with no callers in the current graph selects nothing.
The command reports errors that prevent discovery or dependency resolution.
It can skip type checking and execution after proving that the requested paths are absent from a suite's graph.

The [command checks](../../tests/commands/test-affected.sh) compare fresh discovery with validated listing records.
A stale or damaged record forces fresh resolution.
The selector needs neither Git nor a previous test run.
See the [package collection comparison](../../bench/tests.md#previewing-tests-after-a-change) for a reproducible preview.
It accepts saved dX sources, including their marked examples.
Use [draft selection](#selecting-tests-before-saving) for an unsaved import.
Use the ordinary test command for Markdown, proposed lock changes and resident sessions.
See the [installed walkthrough](../guide/cli.md#test-a-change) for a small project and [checkout selection](#native-test-discovery) for comparing revisions with Git.

### Discovering inline tests

By default the directory walker selects regular `*.test.dx` files.
Use `dx test --inline` to also find [named tests and marked examples](../../.claude/skills/dx/references/commands/tests.md#testing-source-examples) in ordinary `.dx` files.
For example, `dx test --workspace . --inline --list app` lists both kinds of tests under `app` and allows sibling libraries under the workspace root.
The flag leaves directory order, exclusions, explicitly named files and import permissions unchanged.

The [walker](../../tools/test-files.dx) looks for a top-level `test` form or one inside `export/*`.
It also checks the source with runnable documentation exposed.
It ignores lookalikes in strings, ordinary comments and nested expressions.
A test with an unfinished body still reaches the compiler.
Unreadable sources and invalid UTF-8 reach the usual file diagnostics.
Use `dx check --all` to check modules with no tests.

Combine `--inline` with a name filter, path list, [Git selection](#testing-a-git-working-tree), [watcher](#watching-a-project) or [revised import](#selecting-tests-before-saving) for a directory.
Use `--markdown` separately for Markdown directory discovery.
The [command checks](../../tests/commands/test-inline.sh) compare discovered and explicit tests, including their positions.

### Testing a Git working tree

Use `dx test --changed` inside a Git working tree to run saved dX suites that read a changed file.
The command compares current files with `HEAD` and includes untracked files that Git does not ignore.
Use `--base REV` to compare against another commit, branch or tag.
Before the first commit the default selection includes both staged and untracked files.
A staged edit reversed on disk leaves the file unchanged against the base.
The command never checks out a revision or writes to the index.

Git reports both paths of a move.
The selector compares these paths with the same current inputs as [explicit selection](#selecting-tests-by-input).
A removed directory can occur in the change list.
Removing a required module still reports the import error.
The command only runs tests that exist in the working tree.
It does not enter nested Git repositories to ask about their changes.

Test discovery starts in the current directory or uses the specified roots.
Git supplies input names across the repository, including sibling libraries.
The usual `--workspace` and directory grants still apply.
Use `--explain` to see the selected input relative to the repository root even from a subdirectory.
Use `--list` for a preview and `--files0-from` to supply test roots.
The Git source is an alternative to `--affected`, `--affected0-from` and an unsaved buffer.

An unfiltered check with no affected tests exits successfully.
It prints `No affected tests` on standard error unless listing without explanations.
A name filter with no matches still reports an error.
If Git is unavailable or a comparison fails, no tests run.
The [command checks](../../tests/commands/test-changed.sh) cover empty selections, moves, missing imports and comparison with a parent commit.
See the [package benchmark](../../bench/tests.md#previewing-a-git-working-tree) for a comparison with an explicit input.

### Watching a project

`dx test --watch` runs a saved dX test selection immediately and repeats the same command after an edit.
Use the [walkthrough](../guide/cli.md#rerun-after-each-save) for a small example.
Each run starts with the current files and uses the ordinary test caches.
The watcher reports readiness on standard error after each run, including after a failed test or a compilation error.
Press Ctrl+C to stop it.

- Use `--watch --changed` to recompute the [Git selection](#testing-a-git-working-tree) after every observed change.
  An edit followed by a revert can leave no affected suites.
  The watcher also checks whether `HEAD` or the revision passed to `--base` resolves to a different commit.
  Committing the last change can clear the selection without another save.
  If a named branch disappears during a session, the watcher reports it once and resumes when the branch returns.
  Resolving the same commit after staging a file or packing Git references does not by itself trigger a run.
- Use `--watch --list` for a preview or `--watch --filter TEXT` to keep the same test name filter.
  Explicit `--affected FILE` inputs and directory or file arguments also retain their meanings.
- The watcher needs repeatable input.
  It accepts saved dX tests and rejects stdin, path lists, Markdown, proposed dependencies and `--stdio`.

With `--workspace DIR` the observer watches the workspace, so a sibling dependency can trigger a run.
Without a workspace, it watches the supplied directories and the parent directories of named files.
With no roots it watches the current directory.
It follows visible `.dx` files and `dx.lock` recursively and includes vendored libraries in `.deps`.
It also follows quoted [JSON](data-imports.md) and [CSV](csv-imports.md) imports in source and marked examples.
A data path can start at the directory of a loose entry or at a library source root.
The watcher checks the path under each ancestor of the importing module within the watched directory.
When several of those files exist, a save to any of them can trigger a run.
It skips other hidden directories, `node_modules`, `_build` and links encountered during traversal.
The observer grants no additional access to a test.

The [dX reader](../../tools/test-files.dx) compares names and bytes with its previous observation.
It checks before the first run and immediately after each run.
It checks again at short intervals during active editing and about every quarter second while idle.
An edit during a run is visible to the next scan.
Several saves between scans produce one new run for the resulting files.
A file or directory removed after its parent was listed counts as absent in that scan, so the next listing does not repeat the run.
A child can also disappear while the host lists its parent.
The reader retries a missing directory listing once.
If both reads fail with a missing path while the directory still exists, the next poll compares against the last complete scan.
Replacing a file atomically with identical bytes produces no run.
Truncating it before copying the same bytes back can expose an empty file to a scan.
To publish one complete edit, write a temporary file beside the destination and rename it into place.
The launcher replaces the reader when a watched directory is replaced.
The [command checks](../../tests/commands/test-watch.sh) exercise same-length edits with restored timestamps, data imports, failures and repairs, adding and deleting suites, Git selection and shutdown.
See the [timings](../../bench/tests.md#running-tests-while-editing) for observation and test execution costs.

### Selecting tests before saving

Run `dx test --stdin-import MODULE.dx DIR < draft.dx` to discover and run the saved `*.test.dx` files under one directory that read the proposed source.
Use `--list` for names and locations, `--filter TEXT` for matching cases and `--explain` to show which suites use the import.
The [terminal example](../guide/cli.md#test-a-change) pipes a proposed edit straight from `dx select`.
Use a [single named suite](#unsaved-native-tests) to require that suite to import the module.
A directory skips noncallers and reports an empty selection if none match.

The runner reads one UTF-8 draft and uses it for both dependency resolution and execution.
The saved module may be broken or absent.
The parent directory must exist and the usual source grants apply.
Use `--workspace DIR` for sibling libraries and `--find-library` for suites nested below their manifest.
A direct or transitive import must read the local project file.
Neither the suite itself nor a pinned snapshot at the same path counts as a caller.
A resolution error that prevents classifying a suite remains a file error.

The runner leaves saved listings, suite tables and project files untouched.
Other inputs come from disk when the compiler loads each suite.
Keep them stable for the duration of the command.
A draft already supplies the input to select and the directory to search.
Do not combine it with `--affected`, `--affected0-from`, `--files0-from`, Markdown or another test root.

[Run affected tests](../../plugins/vscode/README.md#run-affected-tests) from a trusted editor with one active dX input.
The [editor compiler](../../compiler/editor.dx) follows the current import graph of each `*.test.dx` file in the innermost workspace folder.
With `dx.tests.includeInline` enabled, it also looks for [inline tests](#discovering-inline-tests) in ordinary modules.
It reads those modules to identify tests before resolving imports.
Changing the setting clears the preview.
It records only paths read during the final resolution pass, including absent manifests and locks.
The editor uses open buffers over disk sources and returns expression ranges without opening closed suites.
For test discovery and execution, the editor exposes [marked examples](../../.claude/skills/dx/references/commands/tests.md#testing-source-examples) in the entry only.
An import in a marked example can select a suite and resolve [navigation inside the example](positions.md).
Ordinary builds and checks ignore the example imports.
Keeping each original line ending preserves UTF-16 offsets in both the example and later tests.
A failed read or unresolved import stops the selection.
Each suite follows the [project limits](../../plugins/vscode/README.md#navigate-code).
A single scan also limits the saved sources, paths, error replies and entry overhead it retains to 16,777,216 UTF-16 units.

The [language server](../../plugins/vscode/src/project.ts) holds one selection per connection.
A new selection, a buffer change or a workspace change invalidates it.
Before the first successful compile, the server checks the suite inventory and every saved input again.
This includes suites that did not match because an edit can turn one into a caller before a file notification arrives.
In inline mode the same check covers ordinary modules that had no tests at discovery time.
Later compiles recheck the selected suite’s saved inputs.
Each suite gets a fresh Wasm instance of the same release compiler.
The extension verifies the names and offsets in the compiled module before running the chosen tests in a separate worker.
The [worker checks](../../plugins/vscode/tests/runtime.test.mjs) and [editor checks](../../plugins/vscode/tests/test-explorer.ts) cover cancellation and stale inputs.

### Continuous tests in the editor

The [continuous run profile](../../plugins/vscode/README.md#rerun-after-a-save) in a trusted folder follows tests in open documents.
It starts on request and refreshes the current selection on a dX save or a watched input change on disk.
It uses the same unsaved imports as a single run.
Edits can interrupt the current pass.
Each request runs one pass at a time and collects saves during a run for the next pass.
Stopping the request cancels active work and releases the save listener.

The [selector](../../plugins/vscode/src/test-run.ts) preserves inclusions and exclusions by file URI and item ID when a repair creates fresh items.
Each pass reports a separate result with the current items.
The [editor checks](../../plugins/vscode/tests/test-explorer.ts) follow a saved dependency through failure and repair, an incomplete suite, a closed dependency and a burst of saves.
Temporary closed suites from an affected test selection expire on edits.

## Native test discovery

On Linux amd64, [tools/test-host.sh](../../tools/test-host.sh) builds the [directory walker](../../tools/test-files.dx) for `dx test`, including `--list` and `--filter TEXT`.
A native installation builds the executable and reuses the archive’s walker and both test reporters without starting Wasmtime to rebuild them.
A checkout still rebuilds the helpers from its own sources.
Use [`tests/changed.sh`](../../tests/changed.sh) for fast feedback on checkout edits after a full `./dx test` run.
With only the checkout seed installed, the selector builds the walker on demand and builds the listing reader only when it can narrow the selection.
Both builds use the seed directly so a broad `--list` preview still works during a compiler edit.
Run `tests/commands.sh checkout-changed` to check both compiler selections without Node.
When the installed test helpers are stale, the selector runs `tools/test-host.sh --refresh` before discovery, including for `--list`.
This rebuilds the Wasm helpers and reuses the native executable if its sources and identity still match the installation record.
The checkout records the union of the source paths read by the discovery, listing and reporting helpers.
Each helper build checks the seed compiler’s input proof against the emitted Wasm, the seed and its source files.
A change to a transitive input invalidates the record even if the file timestamp goes backwards.
Edits to unused standard modules leave the helpers current.
The selector still checks the dependencies of each test suite separately.
The selector runs regular dX suites with changed direct or transitive inputs, including manifest and lockfile presence.
Pass `--compiler FILE.wasm` to reuse a current command, then optionally `--list` to preview the selection and a base commit to compare against instead of `HEAD`.
The selector includes untracked files, staged edits and both paths of a move.
Use `tests/changed.sh --explain --list` to see why the selector chose each suite.
For example, editing `std/xml.dx` can produce `tests/xml.test.dx: changed input std/xml.dx`.
The first matching input follows the order in the saved listing.
A missing or stale listing means the selector could not verify reuse.
When a shared input or missing cache selects every suite, the command gives one reason for the entire checkout.
Reasons go to standard error in discovery order and leave the ordinary output unchanged.
Put `--explain` after `--jobs N` if present and omit `--list` to run the tests.

The runner distributes saved listings round-robin across up to 12 workers, using one worker per 32 suites rounded up and respecting the available CPU count.
Workers verify every recorded input as before.
The runner waits for all workers and restores discovery order before printing or running the selection.
If any worker fails, the runner exits without publishing a partial list.
Use `tests/changed.sh --jobs 1 --list` to verify listings serially.
Put `--jobs N` after any explicit compiler and before `--list` or a base commit.
The same limit applies to the selected multi-suite run.
It keeps suites with missing, stale or unreadable listings and runs all suites on compiler or test infrastructure changes.
When a compiler edit or a missing cache selects every suite, `--list` skips building the checkout compiler.
When exactly one loose suite is selected, the runner refreshes its listing in parallel with the focused test and waits for both.
The test runs once and provides the diagnostic if both operations fail.
Library suites retain workspace discovery.
A verified listing describes dependencies, so a clean selection says nothing about a previous failure.
Use the full suite at integration and keep explicit Markdown, command and Wasm checks separate.

By default the walker visits regular `*.test.dx` files in directory order and merges them with explicit files.
Each absolute path keeps its first position and its last display spelling.
For an explicitly named dX suite, the launcher resolves a linked parent before checking the workspace and finding the library.
The listing and assertion reports keep the path you supplied.
The same rule applies when [testing a proposed lock](#testing-a-proposed-lock).
Explicit Markdown pages, loose dX files and directories can share one listing or execution request.
The walker opens large selections in smaller groups of directories and combines their paths in request order.
Each walk receives only the requested roots in its group and each compiler receives the import grant for its group of sibling files.
With `--markdown` the walker selects regular files ending in `.md` regardless of ASCII letter case.
This changes only directory selection and preserves traversal order, hidden entry exclusions and explicit file handling.
The [discovery checks](../../tests/markdown-discovery.sh) exercise nested pages, duplicates, symlinks, mixed inputs and empty selections.
The native host checks the imports of all selected suites before it runs the first test.
A module and its documentation examples form one suite while each Markdown fence forms a separate suite.
Several invalid fences in one page count as one file error.
Run `tests/commands.sh markdown-fences` to [check replay, import edits and diagnostics on a saved page](../../tests/commands/markdown-fences.sh).
Workers use a single compiler snapshot and resolve imports relative to each source file.
For requests with Markdown pages, `--compiler` and `DX_COMPILER` share a separate cache under `explicit/dx-test-v1` so they cannot evict the default compiler's suites.
The [cache checks](../../tests/commands/markdown-cache.sh) change one fence and then its neighbor’s import while preserving file sizes and timestamps.
The launcher verifies checkout helpers before using either compiler selection.
On Linux amd64, an edit to a shared input can invalidate an installed test reader.
When a directory walk needs a new reader, the launcher builds a private copy with the selected compiler and shares it across the suites.
A focused saved file containing `@example` and a Markdown page can also run before a refresh.
These requests use the portable helpers and keep their compiled tables separate from native tables.
The [checkout checks](../../tests/checkout-commands.sh) exercise both compiler choices with an unusable installed reader and Node blocked.
The launcher reports an empty selection only after combining listings from all files.
The [record reader](../../compiler/test-record.dx) checks the general runner's `dx-tests-v4` records before launching compilers.
It verifies the full record digest, selected compiler and input hashes before filtering names.
A fresh `--affected` request can save the resolved inputs of an unrelated suite without checking its tests.
Such a record omits the test table and can only exclude a suite after verifying every input.
A matching request or an ordinary run needs the complete table even when the suite has no tests.
The [record format](../../compiler/cache-record.dx) is shared with the compiler so callers can validate a listing without loading the command’s file readers.
For one explicit dX file the launcher can print a verified nonempty listing before starting the file walker or scheduling workers.
When the filter matches no saved names, the walker supplies the diagnostic without recompiling the suite.
The [installed suite checks](../../tests/portable-suite.sh) count compiler and guest starts and compare both output streams with a fresh run.
The launcher splits large requests into contiguous ranges within the job limit and assigns smaller ranges to suites in the checkout's compiler directory.
Listing and filtered name selection use up to 16 record readers by default when CPU and memory allow.
Each reader stages a fully verified nonempty range as plain text so the launcher can concatenate it in order without copying test names through shell variables.
If a different range needs compilation the verified text stays staged until the entire request finishes.
Each reader shares input digests only within the directory grant that validated the path.
If any reader fails, the launcher discards every partial result and sends the original list to the compiler.
Library entries also require the same workspace, manifest and lockfile state.
The launcher batches consecutive misses under identical directory grants and preserves diagnostics from files with no selected names.
For more than 16 misses with multiple workers, it reads the sizes of just the uncached files and schedules suites of at least 64 KiB individually.
Missing size data restores ordinary batching without changing which files the compiler reads.
The launcher [warms a shared compiler heap setting](../../bench/heap.md#compiler-heap-sizing) before starting the workers.
A successful compilation publishes a complete listing and never persists test outcomes.
Workers can finish out of order and the launcher publishes both streams in discovery order after all workers finish.
For loose and library modules, [`std/comment`](../../std/comment.dx) exposes runnable documentation examples alongside ordinary tests.
The listing records the physical file and every import used by the expanded module, including imports inside an example.
The [affected suite checks](../../tests/commands/changed.sh) follow those imports through transitive edits.
The executable proof separately checks the hash of the expanded module.
The reporter reads the same expanded source for failure excerpts.

For execution, discovery returns each file containing selected tests and all file diagnostics in order.
An empty filter selects every test.
The launcher prepares selected modules in parallel and reuses verified loose and library modules.
On Linux amd64 the default allows up to 12 compiler processes during discovery and up to 32 threads for loading and executing a batch.
Both phases respect available CPUs and budget one GiB of available memory per worker.
An explicit `--jobs` limit applies to both phases.
After verification the launcher counts the remaining suites that need individual preparation.
It raises the default compiler limit from 12 to 24 for this phase when more than 16 remain.
In that case, if multiple workers have at least 1 GiB each, loose and library compilers use at least the 512 MiB discovery heap.
A single changed suite keeps its usual heap even in a large selection.

After more than 16 misses, an unfiltered run outside a workspace can prepare consecutive loose suites smaller than 64 KiB under one directory grant.
With the larger heap on Linux, each group holds up to four suites.
A macOS checkout with `sha256sum` keeps the [usual heap for the directory](../../bench/heap.md#compiler-heap-sizing).
It divides the misses by the worker limit, rounds up and caps each group at twelve suites.
The [compiler](../../compiler/lookup.dx) reuses parsed sources across siblings and builds a fresh graph for each entry.
It writes a module, an input proof and finally a source snapshot to a private directory under the slot number.
The launcher compares the snapshot with the focused input before using the module and checks its digest before publication.
Examples, compile-time host requests and missing or changed snapshots take the individual path.
If a bulk cache read fails, each suite gets its own cache check before recompilation.

Without a workspace, each [reader](../../compiler/test-record.dx) verifies loose files and local libraries together and shares import digests within each physical directory grant.
When the source directory contains `lib.dx`, the reader checks the library record for that directory and reads the entry through the same grant as its imports.
From 32 selected suites the launcher can start one reader per 16 suites up to the compiler worker limit.
With three readers, the first checks positions 0, 3, 6 and so on while the others start at positions 1 and 2.
Every reader uses the same directory grants and writes only to the original positions it checks.
The launcher waits for all readers and falls back to individual verification if any reader fails.
A changed source, damaged module or missing record for the current layout sends that suite through individual preparation.
After the walker resolves duplicate paths, a verified nonempty module for every selected file lets the host skip the separate test name lookup.
For a filtered directory run that starts with a loose suite, the launcher checks the filter hints in both of that suite's cache slots.
If neither matches, it selects test names before trying to restore modules.
A matching hint only changes the order of work.
The verifier still checks the exact filter, module and dependencies before accepting each suite.
On a partial hit the launcher reuses those modules only when the discovered plan has identical labels and positions.
When every listing is current, the launcher writes the selected labels directly to one ordered plan.
The host runs every selected test again with the requested seed and case count.
When a loose suite needs compile-time evaluation, the host answers the compiler's binary requests before accepting a framed test module.
When the compiler reads the entry from disk, the launcher verifies the module proof again.
Documentation examples use a private source snapshot instead.
For a selected library suite, the launcher supplies the captured source separately from the manifest and standard library grants.
The compiler binds the module digest to the import root, relative entry, standard library root, compiler digest and exact filter.
A workspace run verifies cached library modules in one reader that shares hashes of common imports.
When all explicit paths are distinct and have matching modules, the host can prepare the entire batch without rediscovering test names.
Duplicate arguments or a missing module restore normal discovery so a stale suite cannot suppress file errors.
The launcher publishes the digest and module together by rename under `dx-test-v1`.
On a later directory run, the [dX verifier](../../compiler/test-record.dx) checks the embedded input hashes, including the manifest and lockfile state, and compares the expanded source with the captured entry.
A miss recompiles the suite before execution.
If evaluation fails, the launcher replaces that suite's execution slot with its diagnostic before starting the other tests.
The host checks every module before scheduling any tests.
A rejected suite keeps its position in the report while later suites run.
A single pool of workers claims individual tests across the prepared suites within the job limit.
Each worker tries the seeds of one property in order until the first failure or the case limit.
Run `tests/commands.sh test-replay` to check [signed seed wraparound, generator failures and shrinking](../../tests/commands/test-replay.sh) against single-case replays.
A worker can move to the next suite while earlier tests finish.
The host sends two lines per compiled suite through an in-memory stdin stream.
The first contains the JSON test list and the second contains the corresponding array of results.
If linking fails, the second line contains an object with an `imports` array of triples in declaration order.
Each triple gives the kind followed by the hexadecimal UTF-8 bytes of the module and field names.
The [shared dX classifier](../../compiler/test-import.dx) identifies the first unavailable import.
If all names are available, the reporter diagnoses an incompatible WASI test import.
The reporter reuses the engine in a fresh store with read-only access to the staged files.
Only failures need source excerpts, so successful suites skip reading their source during reporting.
Once execution starts, the [reporter](../../compiler/test-output.dx) combines results and diagnostics in discovery order and the launcher never retries the request.

## Reading test paths

Use `dx test --affected0-from FILE` to name the inputs that changed.
Use `dx test --files0-from FILE` to select the suites and directories to search.
Both lists contain UTF-8 paths, each ending in a NUL byte.
Supply each option at most once and use `-` for at most one of the two lists.
The [terminal example](../guide/cli.md#test-a-change) pipes changed inputs from a build job.

The runner combines changed inputs with any `--affected FILE` arguments in command-line order.
The first spelling of each path is used in explanations.
Run `dx test --affected0-from changes --files0-from suites --list` to restrict discovery to a saved set of suites.
The launcher validates the lists before running tests.
It sends resolved changed inputs to fresh and cached readers on stdin so large sets need no extra process arguments.
An empty union selects no tests even when a directory is given.

Use `--files0-from FILE` for a saved suite list.
Use `--files0-from -` to read the list from stdin.
For example, pipe [registry directories](dependencies.md#passing-package-directories-to-another-command) straight into discovery.

```sh
dx deps --registry --print0 . | dx test --workspace . --list --files0-from -
```

The runner resolves relative paths from its working directory, even when the list lives elsewhere.
It treats every path literally, including a leading dash, spaces or newlines.
The same options for filtering, Markdown discovery, workspace imports and parallel jobs apply.
A suite list replaces positional files and directories.
Both list options require saved inputs and one-shot discovery.

A zero-byte list selects no tests and reports the usual empty selection with status 1.
Omitting all inputs searches the working directory.
An empty record or a missing final NUL byte rejects the list before running any tests.
Discovery preserves the same order and duplicate handling as [explicit paths](#native-test-discovery).

## Unsaved native tests

The Linux amd64 test host runs unsaved suites from `dx test -`, `dx test --stdin-file FILE.dx` and `dx test --stdin-file FILE.md`.
An anonymous suite sees an empty import directory unless the caller supplies `--workspace`.
Run `tests/commands.sh test-roots` to check [two checkouts sharing one cache](../../tests/commands/test-roots.sh) and one external suite.
Changing the standard library root or the contents of an imported module must invalidate the previous result even when sizes and timestamps match.
Run `tests/commands.sh test-filter` to check [host imports after filtering](../../tests/commands/test-filter.sh) on saved suites, stdin and named buffers.
An unused host import can disappear when the selected tests do not need it.
A start function still runs before the selected tests and an unselected test must still type-check.
Run `tests/commands.sh test-buffer` to check [named buffers, library imports and saved record preservation](../../tests/commands/test-buffer.sh).
With an explicit compiler, the [listing checks](../../tests/commands/saved-listing.sh) compare the saved record's contents, identity and modification time before and after a buffer edit.
On macOS without `sha256sum`, the checkout reads these suites directly and leaves the listing cache empty.
Run `tests/commands.sh test-stdin` to check [anonymous suite input](../../tests/commands/test-stdin.sh), listing positions, seed replay and invalid argument combinations.
Use [`dx test --as-module`](commands.md#checking-a-file-as-a-library-module) to list or run tests under the module’s library import name.
Name the `.dx` files explicitly so each module has a path relative to the library’s source directory.
The module can use private functions in its tests.
Tests in imported modules stay out of the selection.
Saved listings and compiled tests use separate caches for `--as-module` and `--find-library`.

A named suite can replace the source of an existing test in memory.
Pass `--as-module --stdin-file FILE.dx` to run a draft module’s tests or `--as-module --stdin-import DEP.dx FILE.dx` to try a dependency change with the module’s own tests.
The portable and native Wasmtime hosts include marked `@example` tests when listing or running dX source from `-` or `--stdin-file FILE.dx`.
A loose entry resolves imports beside the entry.
A library reads the manifest beside the entry and can import siblings under an explicit workspace.
The compiler reads a private snapshot through a separate directory grant so standard input stays available for compile-time replies.
The reporter uses that same snapshot for failure excerpts.
The launcher never reads or updates saved test records for these requests.

When an unsaved dX suite contains `@example`, a Linux amd64 checkout checks the native helpers before extracting examples.
If the helpers are stale, the [launcher](../../tools/test-command.sh) builds the portable helpers with the selected compiler and reuses the captured source.
The same check applies to the saved suite when its dependency comes from stdin.

Use `dx test --stdin-import MODULE.dx SUITE.dx` to run a single saved suite against a [revised dependency](commands.md#checking-a-change-to-an-imported-module).
The same workspace, library search and import restrictions apply as for `dx check --stdin-import`.
The runner snapshots the suite separately from the replacement so a failed assertion quotes the expression the compiler saw.
The [example reader](../../tools/test-files.dx) expands the suite's marked `@example` fences before compilation and reporting.
The compiler expands them directly for a listing.
Both paths retain the original line and column even for CRLF input.
The filter, seed and case count apply as usual.
The command skips saved test records and accepts neither a second entry nor a Markdown page.
Use `--list` to check the revised dependency and return the saved suite's test positions without running it.

For repeated revisions, use [test sessions](../../.claude/skills/dx/references/commands/tests.md#test-sessions) with a saved suite.
`test-import`, `list-import` and `results-import` each replace one project dependency for one request.
Follow the verb with `PATH_JSON SOURCE_JSON` on the same line.
All three use the same path rules as [`check-import`](commands.md#checking-a-change-to-an-imported-module) and retain the original filter, seed and case count.
A subsequent `test`, `list` or `results` reads the saved inputs, even after a failed draft.

For an [unsaved Markdown page](../../tests/markdown-input.sh), the runner reads stdin once and extracts the same closed dX fences as a saved page.
Each fence gets a separate namespace and preserves its line numbers in the original document.
The runner leaves `@example` comments inside a Markdown fence alone.
The supplied path identifies the page in listings and diagnostics and selects the import directory.
The page may be absent and a saved copy may contain different text.
A malformed UTF-8 buffer reports the supplied path and exits with status 1.
For saved and unsaved pages the [diagnostic formatter](../../tools/test-files.dx) reports a fence error as `path:line:column: message`.
It replaces only a leading location for the compiler entry and preserves paths quoted in the message.
An error in a sibling module retains the module location after the page label, as in `guide/notes.md: helper.dx:4:7: message`.

### Testing a proposed lock

Use `dx test --candidate LOCK SUITE.dx` or `dx test --candidate LOCK README.md` to run a saved library file against a [proposed lock](dependencies.md#preparing-a-candidate-lock).
Check behavior that a [type check](commands.md#checking-a-caller-before-accepting-a-lock) alone cannot verify.
For example, a [shipping fee](../guide/package-updates.md#see-the-effect-of-one-edit) can change without changing the function's signature.

```sh
dx test --list --candidate proposed.lock shop/quote.test.dx
dx test --filter shipping --candidate - shop/quote.test.dx < proposed.lock
dx test --jobs 2 --candidate proposed.lock shop/README.md
dx test --jobs 2 --candidate ../proposal shop/quote.test.dx shop/README.md
```

Use a file relative to the calling directory or `-` for standard input.
A lock file keeps the current manifest.
With dX v0.33.0 or later, pass a [proposal directory](dependencies.md#keeping-the-current-project-usable) to run or list the tests with a different manifest.
For example, `dx test --candidate ../proposal shop/quote.test.dx` looks up the imports from the shop using the proposed `lib.dx`.
Include a `dx.lock` in the proposal exactly when the new manifest has Git pins.
The runner leaves both accepted files untouched.
A missing or damaged snapshot fails the request even when a saved result exists.
Listing and running both skip saved test records.
The suite can include marked `@example` tests and use the usual filter, seed and case count.
Use `--workspace DIR` and `--find-library` or `--as-module` as for a [saved caller](commands.md#checking-a-caller-before-accepting-a-lock).

With dX v0.50.0 or later, [try one revised suite](commands.md#trying-an-unsaved-caller-with-a-proposal) with `dx test --candidate ../proposal --stdin-file shop/quote.test.dx < revised.dx`.
Add `--list` to check the proposed imports and see the tests without running them.
Both commands use the bytes from stdin for source locations, including the excerpt for a failing test.
This form takes a proposal directory and a single dX file.

The runner reads the proposed files once per request, including a lock on stdin.
Each file uses its own library root and the original workspace.
The runner expands each Markdown page once and shares the proposal across all workers.
Each [Markdown fence](../guide/package-updates.md#see-the-effect-of-one-edit) gets separate declarations and keeps its original path and positions.
Use `--workspace DIR --find-library` when the README is in a subdirectory of the library.
Use `--as-module` only for dX files.

When `dx test --help` lists `--candidate LOCK PROJECT`, pass one project directory to discover its `*.test.dx` suites.
Use a directory containing `lib.dx`.
The search stops at nested library declarations and linked manifests and ignores the usual [excluded directories](#native-test-discovery).
A source module such as `src/lib.dx` can sit beside a suite without hiding it.
Use `--workspace` for sibling libraries.

```sh
dx test --workspace . --list --candidate review shop
dx test --jobs 2 --workspace . --candidate review shop
dx test --inline --candidate review --workspace . shop
dx test --markdown --workspace . --candidate review shop
```

These examples use the same proposal for every selected file in `shop`.
The first two commands select the same suites.
The third also includes tests in regular modules and their marked examples.
The last tests Markdown pages.
Use `--candidate -` to read a lock once from stdin even when several workers run the tests.
For one unsaved suite, use a proposal directory and `--stdin-file` instead of a project directory.

To select files explicitly, name one or more saved dX or Markdown files after the proposal.
A filter can skip a whole file and still match a later test.
Only an empty selection across all the inputs reports no matches.
The runner cannot combine a proposed lock with affected tests, watch mode, an unsaved input or a resident session.
Use `--list` to check the imports and inspect test names before running the suite.
[Accept the reviewed lock](dependencies.md#accepting-a-reviewed-lock) separately.

## Portable test execution

On Apple Silicon macOS, an installed command can reuse a compiled test module for a single loose file.
Run [the same selection twice](../guide/installation.md#repeat-commands-after-an-edit) with the system Bash.
The launcher stores the full suite and the last filtered selection separately.
Each invocation runs every selected case again and reports its current output and status.
The [reader](../../compiler/test-record.dx) compares the saved module's ordered inputs with the current files and the captured source.
Changing the filter or an import, introducing a library or damaging the module prevents reuse of that record.
An unsaved test never publishes a record.
The [focused test checks](../../tests/portable-suite.sh) count compiler launches and case invocations and compare both output streams and status with fresh runs.
See [time a repeat and an edit](launcher.md#time-a-repeat-and-an-edit) for the cost of recording and reusing one filtered suite.

On Apple Silicon macOS with the system Bash, a source checkout with only the compiler seed can [run tests without Node](../guide/compiler.md#test-and-evaluate-in-a-checkout).
The launcher keeps a private copy of the [checkout compiler](../guide/compiler.md#select-a-checkout-compiler) for the request or session.
It prepares the test wrapper and reporter together using that compiler or the one you supply with `--compiler`.
The launcher lists and compiles `.test.dx` files in the checkout’s `compiler` directory with the [bootstrap heap](../../bench/heap.md#compiler-heap-sizing).
A focused test uses the same compiler heap for its wrapper and reporter.
The [portable checkout checks](../../tests/checkout-portable.sh) compare both phases with an identically named file in an unrelated `compiler` directory.
On macOS with `sha256sum` and `wasm-tools`, the launcher can reuse a verified copy of each helper, including the directory walker.
It compares the selected compiler, the helper module and the sources the compiler read, even when a file keeps its size and timestamp.
If verification is unavailable, the launcher builds a private copy for the request.

With `sha256sum`, macOS checkouts can also reuse verified test listings and compiled test tables.
A repeat runs the selected tests again, including when automatic selection and `--compiler` choose identical compiler bytes.
The portable tables stay separate from tables built for the native host.
Run `tests/commands.sh checkout-portable` for [discovery, listings, editor buffers, Markdown and sessions](../../tests/checkout-portable.sh) with both selections.
The check blocks Node and verifies that a broken compiler edit stops automatic selection while the explicit command still works.

The focused checkout tests below also exercise verified helper reuse on Apple Silicon macOS and on Linux amd64 and ARM64 with Bash 5.
They require `sha256sum` and `wasm-tools` and block Node while checking the portable paths.

With Bash 5 on Linux amd64 or ARM64, a source checkout with only the compiler seed in `lib/` can run `dx test -` and `dx test --stdin-file FILE.dx` without Node.
The launcher uses the native test host when installed.
Otherwise it verifies the [table adapter generator](../../compiler/test-wrapper.dx) and [reporter](../../compiler/test-output.dx) against the selected compiler before consuming stdin.
It retains verified builds in the command cache and runs private copies without installing files into `lib/`.
Run `tests/commands.sh checkout-stdin` for [cold builds, warm reuse and reporter edits](../../tests/commands/checkout-stdin.sh).

A checkout without the native test host can also list or run a single loose test file with optional filtering.
On Linux amd64 and ARM64 with Bash 5, `dx test --list FILE.dx` can be the first command in a checkout with only the seed and no Node installation.
The same command recognizes a [library manifest](dependencies.md) beside the test file.
Listing checks the entire file even when a filter excludes the test with a type error.
The portable runner shares compiler and helper builds with other checkout commands.
It stores the test tables in `portable/dx-test-v1` under the cache root because a native table can refer to literals held by the host.
Run `tests/commands.sh checkout-suite` to check [two warm filter selections and dependency edits](../../tests/commands/checkout-suite.sh) for runtime and compile-time expressions.
For a loose module containing `@example`, the compiler expands the examples directly when listing.
Execution builds the [example reader](../../tools/test-files.dx) from checkout sources and verifies its inputs before reuse.
Both paths preserve the original source positions.

For `dx test DIR` and `dx test --list DIR`, the checkout builds the dX file walker on demand.
Multiple roots keep their argument order and overlapping roots list each suite once.
A batch shares one compiler snapshot, walker, wrapper and reporter across the selected suites.
Run `tests/commands.sh checkout-batch` to check [report order, file errors and edits between runs](../../tests/commands/checkout-batch.sh).

Use `dx test --jobs 1` to run serially or `dx test --jobs N` to limit both compilation and execution to at most N workers.
The portable runner can run independent suites at the same time.
It tries the cases in each suite in order and gives each suite a private directory.
On macOS the default uses one compiler process at a time and runs up to four suites on the available CPUs.
With Apple's Bash, each worker takes every Nth suite so it can start its next one while other workers finish longer suites.
The launcher waits for all active workers before fallback and gives the reporter every completed result in discovery order.
The [package check](../../tests/portable-test.sh) holds the first case until a second worker reaches the fourth suite and compares the output with a serial run.

Use `dx test FILE.md` for a saved page, `dx test --stdin-file FILE.md` for an editor buffer and `dx test --markdown DIR` to include Markdown pages during discovery.
On a checkout with saved tables, the [record reader](../../compiler/test-record.dx) verifies all the fences on a page together.
Explicit pages in one directory can share a reader invocation and the hashes of their common imports.
The runner still executes every selected test and reports results in source order.
Run `tests/commands.sh checkout-markdown` to check [filtered listings, block locations, warm verification and buffer isolation](../../tests/commands/checkout-markdown.sh).

Use `dx test --workspace DIR FILE` or `dx test --workspace DIR LIBRARY` when a suite imports a sibling library.
The checkout builds the [record reader](../../compiler/test-record.dx) to verify cached library suites against the compiler, filter and imported sources.
Run `tests/commands.sh checkout-workspace` to check [sibling imports, provider edits and warm reuse](../../tests/commands/checkout-workspace.sh).

With Bash 5 on Linux amd64 or ARM64, the installed command can discover, list, filter and run dX suites without a native test host.
The [portable runner](../../tools/test-portable.sh) uses the same file walker, compiler proofs and [reporter](../../compiler/test-output.dx) as the native runner.
It keeps compiled modules under a separate `portable` cache directory because these suites need their literal data inside the module.
The [scalar relay](../../tools/scalar-stream.sh) also handles compile-time expressions in saved tests and tests from stdin.
An anonymous input has no sibling imports without a workspace.
With `--stdin-file`, the compiler resolves imports relative to the supplied path and leaves the saved file unchanged.
A single saved library file uses the discovery path so it gets the same import roots as a directory request.

The [adapter generator](../../compiler/test-wrapper.dx) reads the exported table name and the `dx.test-list` section for a one-shot suite.
It escapes the name byte by byte and adds only the comparison readers present in that module to the [Wasmtime wrapper](../../tools/test-case.wat).
Each test and property seed gets a fresh module instance.
The reporter receives the original source positions, operand bits and UTF-16 code units.
For import-free suites up to 4 MiB, the [portable runner](../../tools/test-portable.sh) can group 8 to 128 calls in one Wasmtime test script.
These limits bound the escaped binary and the number of live instances.
The script keeps each table and linear memory alive until the group ends.
Only modules with the compiler's fixed test table and no other tables qualify.
They can omit linear memory or declare a single fixed 64 KiB page in the compiler's standard encoding.
The script compiles the suite and its typed adapter once and instantiates both for every call.

For ordinary tests the script checks the table size against the listing and requires a zero-argument function at every selected slot.
A property in that range, a failed assertion or an unsupported script sends the runner back to individual calls at the start of the group.
The same fallback applies if the adapter cannot prepare a script.
A resident table has no listing and starts each test individually.

A group of at least eight prepared suites can also share a Wasmtime invocation across [single-test modules](../../tests/portable-test.sh).
Each worker considers up to 16 of its suites at a time.
It runs four or more eligible scripts together, with separate module definitions and instances for each file.
Each module must be at most 64 KiB and meet the same import, table and memory restrictions as a batch within one suite.
If any script fails, the runner retries those suites individually and reports results in source order.

The first individual call identifies a property and checks its first seed.
The runner can then group the remaining seeds for that slot.
On a failed group it resumes individual calls at the first seed of that group to recover the earliest failure and its operands.
Tables with host imports always run individually so their output and exits are observed only once.
The [checkout checks](../../tests/commands/checkout-suite.sh) count launches and verify isolated globals, seed wraparound, later failures, ordered output and the fallback without script support.

When a saved page has at least two missing fences per worker, the [launcher](../../tools/test-command.sh) distributes them across `--table --fences` requests.
Each request contains at most 16 fences.
The [compiler](../../compiler/lookup.dx) shares parsed imports while loading each padded block as an independent entry under its original filename.
It stages each module and input record before writing the source that marks the slot complete.
The launcher checks the captured source before using the slot and prepares any missing or changed slot individually.
For a loose page, the [record reader](../../compiler/test-record.dx) verifies the staged modules together against the compiler, padded source, filter and imported files.
It places each verified module in its test directory before publishing the module and input record in the cache.
Two filtered selections share the same slot for a fence.
If a [write stops between the two renames](../../tests/markdown-discovery.sh), the next lookup treats the mismatched pair as a miss.
The saved module contains the tests and each run executes them again.
A single remaining fence and all fences from unsaved pages keep their individual requests.

The launcher stages all results before printing so a source checkout can redirect an unsupported suite to the general runner without duplicating output.
The runner sends Markdown fences to the reporter in source order alongside tests from directories and modules.
It keeps Wasmtime warnings in `case.stderr` because the reporter reserves each fence's `error` file for compilation failures.
The [import check](../../compiler/test-capture.dx) inspects the selected module before starting any guest code.
An import outside the WASI Preview 1 function set produces a JSON string in place of the result array.
The reporter labels the first missing import with its file, kind, module and field and continues with later suites.
Multiple failing fences in one Markdown page count as one file error.
For valid Preview 1 functions outside the adapter's subset, use a checkout with the general runner or install the Linux amd64 native host.
The [portable archive](../guide/installation.md#test-the-unpacked-archive) reports missing inputs and test preparation errors directly.

For `dx test --stdio FILE`, the [portable session](../../tools/portable-session.sh) pins the compiler image until the session ends.
The Linux runner with Bash 5 opens the project and standard library by directory descriptor.
The system Bash on macOS uses private files and named pipes.
A seed-only checkout builds the [line reader](../../tools/session-line.dx) and [test wrapper](../../compiler/test-wrapper.dx) with that same image before accepting requests.
Run `tests/commands.sh checkout-session` to verify [one compiler worker across provider edits and recovery](../../tests/commands/checkout-session.sh).
The compiler retains source locations and sends a counted `DXTEST1` module for a new revision.
A zero byte count asks the host to rerun the previous module with fresh instances.
Only the most recent test revision can request this reuse.
Both Wasmtime hosts require `DXDRAFT1` for `test-import` and `list-import` before accepting a table or diagnostic.
For `results` and `results-import` they require `DXRESULTS1`.
They reject a response from an older worker that would run the saved tests instead.
Before invoking a case, the wrapper records its arity in bit zero and whether it occupies the last table slot in bit one.
The host can return the correct number of rows even when the last test traps.
The [live edit checks](../../tests/portable-check.sh) verify that one worker handles a sequence of requests, including a broken import and recovery.

The [dX adapter](../../compiler/test-capture.dx) redirects WASI Preview 1 writes, descriptor closes, exits and argument access to a [capture module](../../tools/test-capture.wat).
Closing stdout or stderr affects only the current guest.
Further writes or closes on that descriptor return the bad descriptor error while the runner keeps its reporting channel.
Wasmtime handles the filesystem calls used by `std/cli` without any preopened directories.
A guest cannot open the project files or the staged suite through those calls.
The portable runner also supports `fd_prestat_get` and `fd_prestat_dir_name` to inspect that restriction.
The [interval test](#check-a-monotonic-clock) uses `clock_time_get` and `sched_yield` with an exported memory.
Use `clock_res_get` to read the clock resolution.
If the linker rejects a supported import signature before the first case starts, the reporter prints `Incompatible WASI test import` for the suite and continues with later suites.
The [stream comparison](../../tests/guest-output.sh) checks these calls and diagnostics against the native host in batches and sessions.
Guests see the program name `dx-test` and no user arguments.
Wasmtime handles reads from empty stdin and supplies an empty environment.
Neither the next session request nor the property seed is visible through those interfaces.
The capture module supplies the standard one-page scratch memory for writes and keeps its output buffer in a separate memory.
It returns the length of the first nonempty vector and sends bounded hexadecimal records so arbitrary guest bytes cannot become test results.
The runner accumulates both streams across seeds, including partial lines before a trap or exit.
The [guest output checks](../../tests/guest-output.sh) compare portable and native stdout, stderr and status for discovery, saved tests, Markdown pages, resident requests and both forms of stdin.

The [package regression](../../tests/portable-test.sh) exercises discovery, typed comparisons, mixed file errors and seed wraparound with Node blocked by the [external project check](../../tests/release-project.sh).

### Check a monotonic clock

Save this program as `interval.test.dx` in an empty directory.
Clock 1 measures elapsed time.
Each read writes an unsigned 64-bit count of nanoseconds into the exported memory.
The two readings can be equal if the scheduler returns before the next tick.

```dx
; Reads a clock into guest memory at the requested address.
(import/fn read-clock "wasi_snapshot_preview1" "clock_time_get" [i32/T i64/T i32/T] i32/T)

; Yields to the host scheduler.
(import/fn yield "wasi_snapshot_preview1" "sched_yield" [] i32/T)

(memory scratch 1)
(export "memory" (memory scratch))

(test "monotonic readings stay in order"
  (and
    (= (read-clock 1 (i64/literal "1") 0) 0)
    (= (yield) 0)
    (= (read-clock 1 (i64/literal "1") 8) 0)
    (i64/greater-equal-unsigned (memory/load-i64 scratch 8) (memory/load-i64 scratch 0))))
```

Run `dx test interval.test.dx` from the same directory.

```text
ok interval.test.dx · monotonic readings stay in order
1 passed, 0 failed, 0 file errors
```

## Native focused tests

On Linux amd64, `dx test --workspace DIR --list FILE.dx` prints matching names and positions without executing tests or starting Node.
With the native walker installed, a workspace listing can combine several dX files and directories.
Libraries can import siblings under the workspace while loose suites keep their own directory grant.
File errors leave successful listings visible and suppress the empty selection message.
For libraries, the native reader verifies the workspace, compiler and input digests before reusing names and positions.
Each listing preserves the caller's path spelling in the output.

On Linux amd64, `dx test FILE.dx` uses the [resident test protocol](#resident-test-execution) for a library or an explicit workspace.
The launcher sends one test request and the [dX reporter](../../compiler/test-output.dx) relays its stdout, stderr and status without directory access.
The import root and relative entry participate in cache selection so a narrower workspace cannot reuse a wider grant.
Only a redirect before execution permits replay through the general runner.

With [the optional Linux amd64 host](../../tools/test-host.sh) installed, the launcher compiles a loose file outside an explicit workspace with `tests -- --table --proof ROOT REPO COMPILER LABEL FILTER`.
The compiler checks the whole file before selecting tests and emitting their table and source ranges.
The `dx-test-v1` proof binds the filter, emitted bytes, compiler and source hashes to the same request.
The launcher checks a private copy before reusing a cached suite.
For a loose suite it chooses the compiler heap size only after a cache miss.
For an individual saved `.test.dx` file of at least 64 KiB outside the checkout compiler directory, a focused run or `--stdio` session starts the compiler with a 512 MiB heap when at least 4 GiB is available and visible cgroups are unlimited.
This lets the compiler retain a large checked graph across edits with fewer collections.
Parallel discovery and unsaved input keep their existing budgets.
For a loose source without expanded examples, the launcher keeps the full suite and up to two filtered builds.
A new selection can replace the older filtered build.

Single-file runs keep separate lookup hints for full and filtered builds in `dx-test-v1`.
Each hint names the entry path and a candidate key so a repeat request can skip hashing the path.
A missing or rejected hint leads back to the canonical key derived from the path and selection.
Only the canonical key and its second filtered slot can receive new builds.
The quoted filter in the first line of the input record only helps locate a candidate.
Verification uses the actual requested filter, module bytes and current inputs before running any tests.
For a single loose checkout suite with a large input list, three workers hash the compiler seed and two groups of dependencies while the launcher copies the module and hashes the private copy.
The launcher waits for all workers to succeed.
It verifies the filter first, followed by the module digest, the seed digest and the source digests in their original order.
Markdown fences and expanded examples retain a single filtered build.
If a focused test requires compile-time evaluation, the host exchanges binary requests with the compiler and verifies the saved inputs again before execution.
An evaluation error returns the same source diagnostic as the general runner.

The [Wasmtime host](../../tools/test-host.c) resolves WASI Preview 1 function imports and verifies their signatures before instantiation.
Every case gets a fresh store with empty stdin, no environment variables and no preopened directories.
A guest exit, including exit zero, fails that case.
The host collects writes across property seeds in order.
When either output stream is nonempty, the result row adds two hexadecimal byte strings for stdout and stderr.
The [dX reporter](../../compiler/test-output.dx) decodes each as UTF-8 with replacement and emits the guest output before the corresponding result.
This keeps partial lines inside the same response and preserves declaration order across concurrent tests.
For saved test modules it leaves trailing `dx.test-list` and `dx.inputs` sections out of the bytes passed to Wasmtime.
Moving a test or editing an unrelated case can then reuse native code when the executable bytes stay identical.
The launcher still verifies the whole file.
The host copies the first `dx.test-list` payload while scanning that same module so the reporter can read the current locations without reopening the file.
For every selected test and property seed the host creates a fresh store and instance.

The direct native launcher can request a [literal pool](../../compiler/literal-pool.dx) for a filtered loose file with at least 1,024 checked functions.
An eligible table with at least 32 text literals and no other memory or host imports stores up to 2 MiB of literal data in a final `dx.test-pool` custom section.
One cache proof covers the entire file.
The host passes the executable prefix to Wasmtime and copies the pool into fresh private memory for each case.
Edits that change only pool contents and reporting metadata can therefore reuse native code across separate invocations.
The compiler still checks the complete source and lowers the selection on a cache miss.
Small suites and standalone builds keep the ordinary layout.

The [dX reporter](../../compiler/test-output.dx) matches outcomes with the embedded test list in declaration order.
Floating-point operands cross as bit patterns and text operands as hexadecimal UTF-16 units so diagnostics can distinguish negative zero and unpaired surrogates.
The [comparison checks](../../tests/test-host.mjs) run with Node blocked and compare both output streams and exit status against the general runner.

## Resident test execution

On Linux amd64, the native test host retains the active module for `dx test --stdio FILE.dx`.
A checkout [verifies the executable](../../tools/test-host.sh) once before handing it the request stream.
If the executable is stale, the [portable session](../../tests/commands/checkout-session.sh) reads the first request and all subsequent requests.
Run `tools/test-host.sh --refresh` to update the local host and helpers.
With `--workspace DIR`, the native host grants the workspace to libraries and the entry directory to loose files.
The host checks the manifest beside the entry on every request and keeps the original directory grants for the whole session.
The [compiler worker](../../compiler/lookup.dx) checks the source snapshot on each request and retains the test table's source ranges.
A resident test session watches the physical entry and uses [the comment parser](../../std/comment.dx) to expose its marked `@example` fences.
The expanded entry preserves the coordinates of both documentation examples and ordinary tests.
Other compiler sessions keep the unexpanded source.

The [encoder](../../compiler/binary.dx) appends a fixed, nullable function table after the suite’s own tables.
It uses the implicit null initializer and an active segment of function indices in test order.
For a suite with no other tables, Wasmtime can defer creating function references until the host selects a slot in a fresh instance.
The [resident test benchmark](../../bench/tests.md#resident-test-tables) checks that each test starts with fresh global state and measures repeated requests at different suite sizes.

Send [`results`](../../.claude/skills/dx/references/commands/tests.md#test-sessions) to run the saved suite with the current filter, seed and case count.
Send `results-import PATH_JSON SOURCE_JSON` to collect the same report with a [draft dependency](#unsaved-native-tests).
The [reporter](../../compiler/test-output.dx) adds `outcome` and `results` to the usual `status`, `stdout` and `stderr`.
The suite outcome is `passed` when every selected test passed and `failed` when any test failed.
A compiler diagnostic gives `compile-error`, no matching tests gives `empty` and a rejected host import gives `host-error`.
These three replies have no test rows.
A launcher or worker failure can return only the usual fields, so clients should check that both added fields are present.

The `results` array has one row per executed test in execution order.
Each row contains the exact `label`, one-based `line` and `column` of the body and an `outcome` of `pass`, `false`, `trap`, `exit` or `error`.
A guest that explicitly exits produces `exit` and a WebAssembly execution error without a trap or valid exit status produces `error`.
Each property row also gives the number of attempts in `cases` and, on failure, the first failing signed `seed`.
Guest output and diagnostics stay in the two text streams.
The [session checks](../../tests/commands/test-session.sh) compare all three original fields across requests, including a trap after a guest prints a fake result.

When a test edit restores the checked entry’s UTF-16 length after a change in size, the reader starts from the checked entry’s syntax if available.
This lets an edit recover unchanged forms after removing a temporary prefix.
The reader compares the new text before sharing forms and the loader resolves imports again.
A length match alone never validates a test body or a source location.

If the first execution uses `test`, the host can reuse a suite saved under `dx-resident-v1` for the same import root, entry, standard library root and filter.
Starting with `results`, `test-import` or `results-import` disables record reads and writes for that session.
Listings never install a module and can precede any first execution.
A single run can use [the dX verifier](../../compiler/test-record.dx) to check the saved input hashes and lockfile presence before starting the compiler.
On a hit it reports fresh outcomes using the saved test locations and the verified entry text.
A miss starts the normal compiler worker.
The host checks the compiler and module by content and the worker compares the ordered input hashes before skipping emission.
The worker rebuilds the checked baseline and source ranges so subsequent edits can reuse checked functions.

A large filtered suite can use the same [literal pool](../../compiler/literal-pool.dx) layout on the first save and later edits.
The native host also accepts literal data separately from the executable for `results`, `test-import` and `results-import`.
This optimization starts at 1,024 checked functions with a nonempty filter and follows the same limits on literals, memory and imports as a saved table.
The worker can update eligible literals after a restore or keep the layout in memory when the session starts with `results` or a draft.
For repeated edits to one import the worker checks the whole revision before updating literal slots in that file.
The entry and every other dependency must keep the same source, parsed forms and resolved imports.
An edit outside the recorded sites falls back to ordinary lowering.
Draft requests and detailed reports never write a saved record.

The saved module includes the final `dx.test-pool` section under the same checksum as the code.
The host verifies the complete image before restoring it and compares the executable prefix separately when an edit supplies new data.
A fresh build keeps the literal positions in memory for later edits.
A saved layout records text lengths, fixed words and the source positions of comparison tables, integer operands and binary operators.
The compiler reconstructs those tables from the newly checked tests.
When only table rows or eligible scalar words change, the worker sends the new prefix and the host keeps the original text suffix.
The compiler checks that a replacement operator resolves to a primitive in the same family and preserves specialized zero tests.
This lets the first such edit after a restore reuse the compiled module.
An absent layout or an edit outside the recorded sites falls back to ordinary lowering when a new selection must be emitted.

For ordinary text edits the worker records each eligible position, its pool slot and the total number of uses.
Every use of a shared literal must change to the same nonempty value.
Different slots must stay distinct.
A hash match with any existing literal, including an eager global, forces fresh lowering even if the strings differ.
The worker sends the new offsets and the changed strings in slot order.
The host fills the gaps from the original verified pool on every edit, including undo.

An unchanged suite sends only a [reuse frame](../../.claude/skills/dx-compiler/references/lookup/sessions.md#native-test-sessions).

When only comments or separators between top-level forms change, the worker can skip body checking and lowering for a previously validated suite.
It compares every written form in order, including unselected tests, and requires the same ordered selection, resolved imports and dependency units.
The saved check must have no compile-time computations or predictions.
The worker uses the new test declarations to report current lines, columns and excerpts.
The host runs the tests again.

After an edit to an unselected test, the worker checks every test before comparing selected declarations in order.
The worker can skip lowering when the selected declarations retain their identities and there are no compile-time computations or predictions.
If offsets shift, the worker can also compare the exact spelling of selected tests and all other top-level forms except unselected tests.
This comparison requires original reader snapshots, corresponding test slots, identical resolved imports and the same dependency units in order.
Only the executable module is reused this way.
The current checks and source ranges still supply every diagnostic.
If lowering produces identical Wasm, the host can still reuse the compiled module with new source ranges.
For a filtered session where the last execution took under 10 ms and each module exceeds 256 KiB and fits in 2 MiB, the host compiles changed Wasm with single-pass register allocation and no optimization.
This mode skips the Wasmtime disk cache and can cost more execution time if an edit makes a test expensive.
The host keeps the preceding module for undo when both versions fall within this size range and either used this mode.
The host compares every module byte before restoring that module.

For edits after a quick filtered run, the host can request the [literal pool](../../compiler/literal-pool.dx) separately.
The [emitter](../../compiler/emit.dx) uses this path for at least 32 lazy text literals when all data and offsets fit in 2 MiB and the suite has no retained host imports or linear memory.
Call sites supply a literal index so changing the length of one string can leave the rest of the code identical.
After validating the suite, the [literal pool](../../compiler/literal-pool.dx) can rebuild the data without lowering reachable functions again.
It compares selected tests and function bodies with the last full emission and requires unchanged dependencies and function headers.
Each text replacement must cover every load of the old text and preserve distinct pool slots.
A changed pattern, an empty replacement or a collision with an existing literal requires fresh lowering.
Direct i32 operands of binary scalar operations and primitive test comparisons can change independently, even when two operands had the same value.
A change that enables or disables a zero comparison optimization needs fresh lowering.
A transient module can also take its binary i32 operator from the pool.
Ordering comparisons can replace one another, as can addition, subtraction, multiplication, bitwise operations, shifts and rotations.
The compiler verifies that the new token resolves to the primitive in the checked body.
A shadowing declaration, a change to equality or a potentially trapping operation requires fresh lowering.
Each operand still runs once in source order.

Within a selected test, [adjacent i32 comparisons or text equalities](../../compiler/check-run.dx) in an `and` can share a loop when they use the same operator and literal right operands.
The left operands can be integer literals or the same local, global read, direct call or call through a local function.
Local function calls require positional integer literals and the same lexical binding.
Each text row carries its expected UTF-16 value separately from the ordinary literal cache.
Calls to `std/validation` diagnostics retain their special failure reporting.
Direct calls can vary their integer literals, text literals and label order when they resolve to the same function and specialization and omit the same parameters.
They can also read a fixed local binding in a parameter slot.
The compiler places the supplied literals in parameter order and keeps ordinary call handling for defaults and optional values.
Text arguments select the same cached or global references that ordinary literal expressions would load.
Changing the number of distinct text inputs or their sharing with other literals can require fresh lowering.
Computed arguments keep their original evaluation order and use ordinary lowering.
Adding or removing rows within such a group changes the data while keeping the loop intact.
A call or read runs again for each row reached.
The first failure ends the loop and an observed equality retains the two values from that row.
Splitting a group, merging groups or removing the entire group can require fresh lowering.
Array indices and other literals outside these operand positions keep their ordinary lowering rules.
The host copies the current pool into private memory before instantiating each case, including after undo.
The loader caches the resulting text references within that instance.
Changes to control flow or literal sharing can still require a new compilation.
The resident worker sends the pool separately from the module.
The host creates fresh instances and the compiler formats each new outcome.
Listings check the complete file without requesting execution.

The worker and the general runner share the selected checkout compiler for the session.
A local library session grants the worker the directory containing `lib.dx` and the standard library separately.
The compiler compares the manifest, the lockfile or its absence and the loaded sources before reusing a saved module.
Editing the manifest in place keeps the same directory grant.
Native Linux amd64 installations omit the portable test runner and pass zero helper arguments for resident tests.
A changed directory grant or manifest layout produces a framed request to restart the session.
A missing import fails that request and leaves subsequent listings and edits available.
A checkout with the portable helper can redirect a request before execution.

Both native modes schedule independent tests concurrently, including tests in small modules.
The host uses the selected table size to limit work and reports in declaration order.
The single-file host uses at most twelve threads within the process CPU affinity and runs a single test on the calling thread.
The same thread runs all seeds of a property until the first failure or the end of the requested range.

## Worker setup

On Linux the [launcher tests](../../tests/bootstrap-worker.mjs) can share the caller's default Wasmtime cache across temporary home directories.
The [worker checks](../../tests/bootstrap-worker.test.mjs) exercise configuration overrides, cache isolation and cleanup.

The [launcher](../../tests/launcher.mjs) and [local compiler](../../tests/local-compiler.mjs) checks run independent operations in separate directories.
The [worker tests](../../tests/bootstrap-worker.test.mjs) check that a failed check reports its diagnostic after both copies are idle.

`dx test --list -`, `dx test --list --stdin-file FILE.dx` and `dx test --list --stdin-file FILE.md` can send stdin to the [dX compiler](../../compiler/lookup.dx) and print matching names and positions without starting Node.
A named listing keeps the caller’s file spelling and resolves import paths and diagnostics from the entry’s directory.
The [suite checker](../../compiler/suite.dx) checks every test before applying the same substring filter it uses for emission.
Listing from stdin skips build-time execution and leaves the saved test cache untouched.
A loose import needs the usual workspace grant.
The [launcher tests](../../tests/launcher.mjs) cover malformed UTF-8, unreadable input and errors in excluded tests.

On Linux a saved `./dx test --list [--filter TEXT] FILE.dx` can use the default dX command directly after an edit to a loose file.
The [launcher](../../dx) considers this path when the entry is newer than the suite cache directory or the directory is absent.
It leaves potential cache hits, documentation examples, libraries, explicit compilers and multi-file requests to the test runner.
Timestamps alone cannot validate a cached result.
The checker keeps the saved entry's namespace and checks its declarations even if there are no tests.
The compiler returns the requested display names and a complete v4 listing for the same source snapshot.
Before publishing, the launcher checks the source bytes again and skips publication if it sees that another writer has replaced the record.
A failed check leaves the previous artifact available.

The [test runner](../../tools/test-compiler.mjs) prepares cached modules in parallel up to the job limit.
Its [command checks](../../tests/dx-test.mjs) cover a rejected module, cache eviction and discovery order across batches.

A [test session](../../.claude/skills/dx/references/commands/tests.md#test-sessions) serializes requests for one saved dX file.
Run `tests/commands.sh test-session` to check [argument errors and an escaped multiline filter](../../tests/commands/test-session.sh) independently of the general runner.
The [runner](../../tools/test.mjs) checks the compiler, workspace and source inputs on every request.
The [host](../../tools/standalone-cache.mjs) can retain up to 8 MiB of the selected compiler, its build record and verified compiler inputs for byte comparisons.
It rereads each file under the current grants and hashes inputs that do not fit.
A session can reuse the last verified record and its decoded Wasm module when the complete cache file is byte-identical.
After a successful cache write the next request can reuse the compiled module while reading the test names and ranges from disk.
It retains no test results or guest instances.

On a test or listing miss the [session](../../tools/standalone-session.mjs) can keep one compiler alive for later edits.
Changing the compiler image, heap or granted directories starts another worker.
The worker can retain the [compiler heap](launch-cache.md) even if the client only lists tests.
Low-memory runs and documentation blocks use a separate invocation.
An older explicit compiler that lacks the session request can still handle `test-list` as a standalone command.

The [compiler](../../compiler/suite.dx) can keep one checked baseline for suites with at most 4,194,304 UTF-16 source units.
An edit normally rechecks its file and all importers while allowing reuse in independent dependencies.
When every dependency is unchanged and every ordinary declaration retains its syntax and location, the [checker](../../compiler/test-case.dx) can also reuse individual tests.
A retained test must still occupy the same slot with its entire original form and diagnostic coordinates.

After a helper changes, the resident host can retain one additional successful check under the same source limit.
The [pipeline](../../compiler/pipeline.dx) consults this check only when the original baseline cannot supply test bodies.
It compares the entry path, namespace, imports and dependencies before applying the same syntax and location checks.
A failed build, a pass that records call predictions or a pass that reuses test bodies cannot replace this additional check.

The compiler checks all names and validates the whole suite before applying the filter.
An unsupported edit falls back to a fresh check.
A `test-list` request returns all names, ranges and input digests without emitting Wasm or running build-time computations.
After a listing, the first successful build of the same revision can retain additional standard library functions checked during code generation.
Failed builds and later edits leave the baseline intact.
Execution emits a complete suite so later unfiltered runs and listings can reuse the same artifact.

For a partial selection from a suite importing WASI, the portable [test compiler](../../tools/test-compiler.mjs) requests a second table with only the selected roots.
The [compiler session](../../compiler/lookup.dx) accepts the filter as a JSON string after `tests --filter` so spaces and line breaks stay inside one request.
Both requests finish their [build-time evaluations](compile.md) before the session reads the next command.
If the selected table drops WASI, the tests run in the session.
If it still imports WASI, the runner switches to a child process before opening a WASI host.
The child has closed stdin and its two output streams are captured in the reply.
The [session checks](../../tests/dx-test.mjs) cover backdated edits to a local library, hidden test errors, repairs and a guest reading while another request is pending.

The [test runner](../../tools/test-runtime.mjs) shares workers across ready suites that have no Wasm imports.
Within a large suite it assigns selected tests to tasks in round-robin order so adjacent expensive tests can run in parallel.
Results still follow discovery order.
The [command tests](../../tests/dx-test.mjs) compare ordered results across a missing host import, repeated test names and a property with a wrapping seed.

The [test compiler](../../compiler/suite.dx) can emit only the selected test roots while checking every test body.
The [runner](../../tools/test-compiler.mjs) retries a partial selection that needs an unavailable import and keeps its cache entry separate from the complete suite.

On Linux, [bootstrap checks](../../.claude/skills/dx-compiler/references/tooling/commands.md) accept `--engine-cache DIR` to share compiled Wasmtime code across runs.
Each run retains a separate home and dX caches.

The [test runner](../../tools/test-compiler.mjs) verifies the compiler once before caching the first eligible result from each completed worker process.
Each result still checks its own source and workspace inputs.

The [test runner](../../tools/test.mjs) shares a larger Wasmtime heap across ordinary suites when discovery finds a large test file.
The [launcher checks](../../tests/local-compiler.mjs) cover mixed suites, documentation examples, file links and memory limits.

The [test compiler](../../tools/test-compiler.mjs) keys a suite by its resolved source directory and the supplied file name.
A directory link shares the suite with its physical path.
The [source map writer](../../tools/mapped.dx) computes relative URLs from the physical output directory, including when a link names that directory.

The [bootstrap heap](../../tools/standalone.mjs) increases on large Linux hosts for compiler builds, compiler tests and inspections of compiler sources.
The [launcher tests](../../tests/local-compiler.mjs) exercise the memory threshold, parent limits and limits at the cgroup mount root.
Ordinary projects keep the same settings.

The [test runner](../../tools/test-compiler.mjs) shares a Wasmtime compiler configuration across ordinary listings and execution.
The [launcher checks](../../tests/local-compiler.mjs) verify that switching after an edit can reuse compiled code while a smaller worker heap still gets its own warmup.

For explicit Markdown listings, the [portable runner](../../tools/test-command.sh) uses the same Wasmtime heap to build the reader and compile the examples.
The [reader](../../tools/test-files.dx) runs separately to extract the examples and to discover paths for mixed batches.
[Launcher tests](../../tests/local-compiler.mjs) compare the effective settings at ordinary and constrained worker budgets.

The [batch tests](../../tests/dx-test.mjs) reuse one compiled command with fresh WASI instances for the expected frames.
The full batch still runs under Wasmtime and the changing-import test still compares against separate Wasmtime runs.

The [Linux bootstrap](../../tests/bootstrap.mjs) lets launcher and compiler checks reuse Wasmtime code in the job’s own cache.
[Isolation checks](../../tests/bootstrap-worker.test.mjs) cover unusable cache paths and the tests still use separate homes and dX caches.

Batched test compilation rereads each source and shares parsed documents and UTF-8 digests with the last complete import graph when the path and text match.
Each suite checks inline namespace conflicts and builds its own declaration index.
The [changing import test](../../tests/dx-test.mjs) compares module bytes, input hashes and diagnostics with independent compilations after edits and recovery.

Large test modules materialize text literals on first use and reuse each reference within the instance.
Literals used by global initializers keep direct reads at every site.
Ordinary modules and commands keep their original literal layout.

The [test host](../../tests/fixture.mjs) reuses compiled code with private streams and a fresh WASI instance for each runtime, signature and emission query.
The [ABI checks](../../verify/abi.md) run dX drivers and Wasmtime scripts without Node.js.
Parallel Wasm runs schedule the function interface checks separately from the other runtime checks.
Depth checks still exercise Wasmtime's default stack.
[Checker edit tests](../../tests/check-session.mjs) compare the resident CLI with fresh compiler instances and keep separate launcher checks for filesystem errors, library roots and overlays.
The command runner, Wasm suite and clean bootstrap default to at most 16 workers within CPU and memory limits.
When multiple test workers need the same compiler and initial heap, [the runner](../../tools/test-compiler.mjs) starts it once without directory grants to populate Wasmtime’s cache.
An existing test record for the same compiler and initial heap can skip this step even when an input changed.
The [effect verifier](../../verify/effect.sh) runs up to one model per available processor by default.
Use `--jobs 1` on either suite for serial execution or set `--check-jobs N` on the clean bootstrap to bound its worker pools.

The [test runner](../../tools/test-compiler.mjs) batches cold listings and documentation examples under identical directory grants.
Repeated paths keep separate source text, locations and input hashes.
The [batch checks](../../tests/dx-test.mjs) compare Wasmtime output for each module, listing and diagnostic with a fresh WASI instance of the same compiler.
For documentation the instance reads one block on its own input stream.

Run `tests/commands.sh --native directory-entries` to exercise [file and link removal, empty directories and symbolic links](../../.claude/skills/dx/references/commands/directories.md#removing-entries-and-creating-symbolic-links).
The [fixture](../../tests/fixtures/directory-entries.dx) checks read-only and writable grants, distinct descriptors, multibyte paths, embedded NULs and preservation of link targets.
The command import checks require each operation alone to retain exactly its own WASI function.

Run `tests/commands.sh snapshots` to check the [call snapshot fixture](../../tests/fixtures/snapshot/calls.dx) through `dx calls` without Node.
Two `wait` declarations start at the same UTF-16 offset in different files.
The [analysis library](../../support/vendor/analysis/call.dx) checks source revisions and links calls to declarations before the fixture compares argument slots in written order.
An edit to the dependency must produce the source diagnostic and no partial snapshot.
The [binding fixture](../../tests/fixtures/snapshot/bindings.dx) checks each read against the declaration selected through shadowing, record shorthand and closure capture.
The combined `dx calls --bindings` report must contain the exact standalone reports joined into one expression.

Run `tests/commands.sh type-reports` for [S-expression reports](../../tests/commands/type-reports.sh) without Node.
The [dX fixture](../../tests/fixtures/type-reports.dx) checks spans, definition paths and effect rows for callback fields and returned functions.
The runner pipes the report into `select --forms` and compares both flag orders in one checker session.
Invalid columns must print the usage line from `type --help` and exit with status 2.
For a valid position without a type, a fresh checker returns JSON null and the command exits with status 1.

Run `tests/commands.sh position-queries` for [selector, offset and reference checks](../../tests/commands/position-queries.sh) without Node.
The [dX fixture](../../tests/fixtures/position-queries.dx) specifies the expected spans and declarations for a function, an import and a parameter with the same name.
Rename previews must preserve CRLF separators and leave the file unchanged.
One checker stays open through the edit that moves the imported function.

Run `tests/commands.sh repository-queries` to compare batched UTF-16 offsets with one-based line and scalar column requests without Node.
The [dX fixture](../../tests/fixtures/repository-queries.dx) finds each unique source fragment and resolves the token on the same line.
It checks 20 types and definitions in `tools/find-files.dx`, `std/map.dx`, `std/fold.dx` and `std/lookup.dx`.
A supplementary character after a CRLF distinguishes offsets from scalar columns.

Run `tests/commands.sh local-definitions` to check shadowing, closure captures, function aliases and enum constructor resolution without Node.
The type hole checks first verify that the seven requested columns point to underscores, including two reversed parameters in a result alias.
One resident checker answers 94 requests across eight rewrites of `sample.dx`, including changes to both imported modules.
The client waits for each reply before sending the next request and starts a new checker for `inline.dx`.
The [dX fixture](../../tests/fixtures/local-definitions.dx) checks declarations at fixed positions or locates the final use on a line.
Function queries check generic calls, references, missing type information and the inferred effect row of a shadowing callback.
An explicit function reference and a same-named parameter resolve to separate declarations in the same expression.
Generic defaults resolve `None` to the declaration in the checkout’s `std/option.dx`.
A shorthand record pattern refers to the field at the label and to the new local at its next use.
Two enums declare the same constructor name.
The session checks each use against its own enum and the standalone type command checks the constructor signature.
The [imported definition fixture](../../tests/fixtures/imported-definitions.dx) follows renamed imports and distinguishes repeated field names from local values.
Standalone queries stop at an alias declaration and resolve the second field on a line to its own module.
The same checks follow `Self`, static calls and default methods and distinguish two imported traits with identical signatures by module and line.
For inline namespaces the fixture checks the same declaration coordinates through the resident checker and stdin lookups on CRLF source.
The stdin checks also verify the exact status and diagnostic for private, unknown, unavailable and duplicate names.

[Local inference checks](../../tests/commands/local-inference.sh) share the [inference suite](../../tests/step-inference.test.dx) with ordinary dX test discovery.
The launcher checks both types and definitions in the same snapshot and exercises guest execution, exit status and source mapping.

[Launcher tests](../../tests/launcher.mjs) share a process for printed previews with identical imports.
The packaged checker and [standalone checks](../../tests/check-session.mjs) exercise the same [callback edits](../../tests/session-edits.mjs) and compare exact diagnostics.
Native integration schedules the long launcher and effect model groups early.

[Text tests](../../tests/text.test.dx) check that repeated reads in a test instance share the original value even when a mutable global changes.
[Compiler checks](../../compiler/pipeline.test.dx) compare data segments in large test suites and standalone modules.

The [test runner](../../tools/test-runtime.mjs) can run independent cases from a large import-free suite on spare workers.
The [dX compiler](../../compiler/suite.dx) writes the same test names and source ranges for listings and runner modules.
Every nonempty runner module exports one function table indexed in declaration order.
A filtered suite with an unavailable host function can omit the tests that require it.
The narrowed table uses its own declaration order and keeps module initialization intact.
Each case and property seed still gets a fresh instance.
The ordinary standalone `tests` query keeps its named exports.
The `dx-tests-v4` cache records source ranges and table indices.
Only a failed check needs the expression text, which the runner slices from its validated source snapshot.
If the compiler read a newer file, the runner reloads it and verifies the digest before using any range.
If that revision is already gone, the suite reports the concurrent edit.
A compiled suite or documentation example belongs to its standard library root, even if two installations share the entry path, compiler and cache directory.
[Runner checks](../../tests/dx-test.mjs) compare reports, property replay and fresh state across serial and concurrent execution.

The [test compiler](../../tools/test-compiler.mjs) can warm distinct Wasmtime heap configurations together before starting multiple workers.
Preparation respects the requested job count and runs serially under memory pressure.
The [example checks](../../tests/commands/comment-examples.sh) preserve locations across LF, CRLF and CR input.
Addresses and escaped examples in test strings no longer trigger a catalog build.

The [test emitter](../../compiler/emit.dx) follows the test result through setup forms and nested `and` operands.
Short-circuit evaluation lets only the first false operand record comparison details.
Comparisons inside `or` or `!` can fail without making the test fail, so they never record operands.

The [test compiler](../../compiler/text-op.dx) shares the text equality loop with a prefix reader for failed comparisons.
The [writer](../../compiler/binary.dx) emits one set of text readers per test module that captures text.
The [runner](../../tools/test-runtime.mjs) asks Wasm for the matching UTF-16 length, adjusts the offset to a scalar boundary and reads only nearby excerpts.
It keeps a surrogate pair together if either operand contains a pair across the difference.
An isolated unit at the difference or an excerpt edge counts as one unit.
Validation failures still include the complete report.

The [clean bootstrap](../../tests/bootstrap.mjs) builds the standalone adapter while the first example warms the launcher.
The launcher then builds the other adapter alongside the remaining examples.
Both phases respect `--check-jobs` and wait for active work to finish before editing or removing sources.
The bootstrap still compares both adapters and reproduces the command from the pinned seed.

The [Wasm runner](../../tests/run-wasm.sh) accepts `--adapter` or `--compiler` for `continuation-recovery`, `values-recovery` and `float-recovery`.
The [float](../../tests/wasm/float-recovery/run.sh) and [multiple result](../../tests/wasm/values-recovery/run.sh) groups build the reader and recovered modules without Node.
The [continuation checks](../../tests/focused.mjs) use the JavaScript host with the selected compiler.

The [test runner](../../tools/test-compiler.mjs) uses the native filesystem resolver to check every cached input path.
Even a [filtered-out suite](../../tests/dx-test.mjs) reports a dependency moved outside the compiler's directory grant when the new file has the same contents and timestamp.

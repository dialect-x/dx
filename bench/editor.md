# Checking edits to compiler sources

[Benchmarks](README.md) · [Documentation](../docs/index.md) · [Glossary](../docs/glossary.md)

## Finding callers

The [VS Code host checks](../plugins/vscode/tests/editor.sh) run three searches for `greeting/arguments` before opening the file containing two of its calls.
After [building the extension](../plugins/vscode/README.md#build-from-source), run `bash tests/editor.sh desktop --testing` and `bash tests/editor.sh web --testing` from `plugins/vscode` with a display.
Set `DX_VSIX` to the absolute package path and `DX_VSCODE_ARCHIVE` to a trusted `dx-tools.tar.gz` to compare installed releases.
Each pass checks both ends of three call sites and four references, including the definition.
The same run saves the command from VS Code, compares its bytes with `dx build .` and runs it under Wasmtime.

For a larger project, run the [standalone server](../plugins/vscode/README.md#use-another-lsp-client) with `compiler/` as the workspace root.
Open only `pipeline.dx` and prepare the call hierarchy at the declaration of `prepare`.
Request incoming calls and then references with `includeDeclaration` set to `false`.
Repeat the pair twice without edits.
At [this revision](https://github.com/dialect-x/dx/commit/bcd1e1362326d89cabe2db6a09363c6e5b945b49753380a770f08102afeb8377) all 38 uses are direct calls in a workspace of 146 files.
Check the paths and half-open UTF-16 ranges against `./dx select '(atom pipeline/prepare)' compiler` from the checkout root.
Subtract one from the selector's line and column for the protocol and add the length of the matched name for the end column.

With the 0.1.4 server on Linux amd64, Node.js 26.15.0 and a Ryzen 9 7950X3D, three fresh processes gave the following median round-trip times in milliseconds.
The first request in the table starts after initialization, opening the buffer and preparing the call hierarchy.

| Request | First | Second | Third |
| --- | ---: | ---: | ---: |
| Incoming calls | 2,823 | 56 | 50 |
| References | 2,179 | 39 | 37 |

All 18 responses matched the independent locations.
Measure first and repeated requests separately because the server retains checked edges and reference results.

### Editing an unrelated file

Repeat the first two pairs of queries above.
Open a new `unrelated-buffer.dx` with `(fn independent [] i32/T 1)`, replace the final value with `2` and close the buffer without saving.
Request the same pair immediately after each of the three notifications.
The compiler project never imports this file.

The table shows median response times in milliseconds for three fresh server processes per build on the same machine.
The [original server](https://github.com/dialect-x/dx/commit/1664189a855886aba4dca60a08f1b1930d547a9a61707ebed001988254160f38) discarded every checked caller after a workspace edit.
The revised server records the inputs of each checked caller, including transitive imports and missing manifests.

| Query | First | Repeat | Open | Edit | Close |
| --- | ---: | ---: | ---: | ---: | ---: |
| Original incoming calls | 2,849 | 55 | 2,550 | 2,556 | 2,539 |
| Revised incoming calls | 2,819 | 54 | 50 | 49 | 49 |
| Original references | 2,149 | 38 | 2,098 | 2,081 | 2,074 |
| Revised references | 2,133 | 38 | 38 | 37 | 38 |

All 60 replies contained the same 38 paths and UTF-16 ranges as the independent selector.
The [worker tests](../plugins/vscode/tests/runtime.test.mjs) also count dependency reads and change a module two imports away.
The [stdio tests](../plugins/vscode/tests/lsp.test.mjs) check that a caller disappears when a change breaks type checking and returns at the correct range after repair.

## Checking a workspace

Start the [standalone server](../plugins/vscode/README.md#use-another-lsp-client) with the [v0.39.0 compiler directory](https://github.com/dialect-x/dx/tree/v0.39.0/compiler) as its workspace.
Send `workspace/executeCommand` with `{"command":"dx.checkWorkspace"}` twice.
Open a new `other-not-saved.dx` with `(fn probe [] i32/T 1)`, replace `1` with `false` and close it without saving.
Repeat the check after each notification.

These are medians from three fresh server processes on Linux amd64 with Node.js 26.
Each time covers the request through the final reply, including discovery and validation of closed inputs.

| Measurement | First | Repeat | Open | Edit | Close |
| --- | ---: | ---: | ---: | ---: | ---: |
| Elapsed milliseconds | 9,682 | 55 | 50 | 52 | 48 |
| Entries checked | 146 | 146 | 147 | 147 | 146 |
| Errors | 0 | 0 | 0 | 1 | 0 |

No files were skipped.
The single error belonged to the unsaved buffer.
The [worker test](../plugins/vscode/tests/runtime.test.mjs) counts compiler requests independently of disk reads.
It verifies that a repeated check prepares no entries and changing a dependency prepares just that file, its caller and the caller's test.

### Comparing workspace checks

Repeat the sequence above, then open the unsaved `session-request.dx` replacement from [the terminal comparison](#rechecking-in-a-terminal).
Check it twice and close it without saving before the last check.
The server reports a single error in `lookup.dx` for the old name and clears it after closing the draft.

These medians cover five fresh server processes per build on the same two logical CPUs with Node.js 26.
The baseline uses [0067d8c30](https://github.com/dialect-x/dx/tree/0067d8c308b3ed3057d874a0a4ed9a8aa2cee585f7f53b3b4d83a9cf78e70008).
The updated worker shares [independent checks](../docs/spec/sessions.md#project-checks) within one folder and yields between expensive entries to process cancellation.

| Request | Baseline milliseconds | Updated milliseconds |
| --- | ---: | ---: |
| First check | 13,263 | 9,103 |
| Repeat | 57 | 58 |
| New file | 52 | 41 |
| Error in new file | 54 | 42 |
| Drop new file | 49 | 39 |
| Rename exported function | 661 | 692 |
| Repeat rename | 57 | 42 |
| Restore saved project | 656 | 639 |

The largest saving came from the initial 146-file check.
The dependency edit was slower in the fresh sessions and slightly faster when repeated six times in the same process.

### Checking a workspace with unread name warnings

With `dx.lint.unusedLocals` enabled, the [editor](../docs/spec/editor-reuse.md#unread-names-in-editor-checks) can share successful checks of independent imported functions.
Each entry still supplies its own binding report, including its parameters, local reads and tests.

Use [the 163 compiler files at 8f47be008](https://github.com/dialect-x/dx/tree/8f47be0082635d9013add54b0d3d2703be34d46554be237cc999eb63cb44524c/compiler) as the workspace for both servers.
Pass `{"lint":{"unusedLocals":true}}` as `initializationOptions` and run `dx.checkWorkspace` twice.
Open `session-request.dx` with all three occurrences of `clock-import` replaced by `clock-role` in memory.
Check twice and close the draft before checking again.
The two checks with the unsaved name report one error at the call in `lookup.dx`.
The other checks report no errors or warnings.
All five requests check 163 entries and skip none.

These are median request times in milliseconds across five fresh processes per build on the same two Linux amd64 cores with Node.js 26.
The first check includes workspace discovery and excludes starting the server.

| Request | Check every body | Share import checks |
| --- | ---: | ---: |
| First check | 13,337 | 9,113 |
| Repeat | 49 | 53 |
| Rename exported function | 615 | 690 |
| Repeat rename | 50 | 48 |
| Restore saved project | 588 | 476 |

The first check took 32% less time.
Reporting the broken call took longer and restoring the saved project took less time.
In a separate pair of processes, seven consecutive cycles of the last three requests took a median of 1,270 ms per cycle before sharing and 1,172 ms after sharing.

### Comparing loose files and a library

Repeat the five requests above with the same 163 files, then add a `lib.dx` containing only `(library "workspace")` beside them and restart both servers.
The manifest changes how imports resolve and does not count as a source entry.
Every request checks all 163 entries with the same errors and no skipped files in both layouts.

The [earlier server](https://github.com/dialect-x/dx/tree/c0b4c995447661d8152c87cd5b70465176314d0633d536c195bb2027453089dd) shared checks for loose files and compared source digests.
The updated server compares [text and resolved imports](../docs/spec/sessions.md#project-checks) within the same limit and can also share checks in a library.
Each row gives medians from three fresh processes on the same two Linux amd64 cores with Node.js 26.
Times are in milliseconds and the last column gives the peak resident memory reported by GNU time for the whole session.

| Project | Server | First | Repeat | Rename | Repeat rename | Restore | Peak MiB |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Loose | Earlier | 9,208 | 50 | 658 | 48 | 467 | 856 |
| Loose | Updated | 8,501 | 57 | 627 | 47 | 427 | 754 |
| Library | Earlier | 14,023 | 52 | 654 | 49 | 631 | 980 |
| Library | Updated | 8,874 | 56 | 653 | 49 | 449 | 859 |

The first library check took 37% less time and the repair took 29% less time.
The broken call took about 650 ms to report on both builds.
The repeat request without an edit was 4 to 7 ms slower.

### Rechecking in a terminal

Run the development checkout's [project session](../docs/spec/commands.md#rechecking-a-project) against the same 146 files.
From the checkout root, set `src` to the absolute path to the unmodified v0.39.0 compiler directory.

```sh
./dx check --all --stdio "$src"
```

Send `check` twice.
Next send `check-entry "other-not-saved.dx" "(fn probe [] i32/T 1)"`, then replace `1` with `false` and repeat the request.
Send `check` to drop the draft.
For an edit with callers, obtain the replacement source with this selector in a second terminal.

```sh
./dx select --source '(replace (atom clock-import) clock-role :expect 3)' "$src/session-request.dx"
```

Send `check-entry "session-request.dx"` followed by a space and the JSON string containing the entire replacement.
Send that line twice and finish with `check`.
Read each reply before timing the next request.

These are medians across three fresh Linux amd64 sessions with Wasmtime 48.0.11 and a prebuilt compiler.
The first request includes startup.
Every request includes reading the current inputs.

| Request | Milliseconds | Checked | Reused | Errors |
| --- | ---: | ---: | ---: | ---: |
| First check | 15,352 | 146 | 0 | 0 |
| Repeat | 19 | 146 | 146 | 0 |
| New file | 21 | 147 | 146 | 0 |
| Error in new file | 19 | 147 | 146 | 1 |
| Drop new file | 19 | 146 | 146 | 0 |
| Rename exported function | 1,211 | 146 | 142 | 1 |
| Repeat rename | 19 | 146 | 146 | 1 |
| Restore saved project | 1,488 | 146 | 142 | 0 |

The rename rechecked `session-request.dx`, its test, `lookup.dx` and the indirect caller `resident-command.dx`.
Both the fresh check of `lookup.dx` with `--stdin-import` and the project session located the unbound name at line 412, column 4.

This comparison repeats the same eight requests in three fresh sessions per command with a warm Wasmtime engine.
The baseline is [0067d8c30](https://github.com/dialect-x/dx/tree/0067d8c308b3ed3057d874a0a4ed9a8aa2cee585f7f53b3b4d83a9cf78e70008).
Both variants ran on the same Linux amd64 core and returned identical bytes for every request.
The table gives medians in milliseconds.

| Checks within each scan | First check | Repeat | Rename exported function | Restore saved project |
| --- | ---: | ---: | ---: | ---: |
| Check every body again | 14,355 | 20 | 1,126 | 1,363 |
| [Share independent checks](../docs/spec/sessions.md#project-checks) | 9,150 | 20 | 1,051 | 1,224 |

## Renaming an exported function

Use the [151 compiler files at 9f51b1678](https://github.com/dialect-x/dx/tree/9f51b1678043b34de014e13672885e82aae69872531f309fc17084f5a2780998/compiler) as a fixed project for both commands.
Extract `git archive 9f51b1678 compiler` in a fresh temporary directory and set `src` to the absolute path of the extracted `compiler` directory.
Set `compiler` to the command Wasm file being measured.

```sh
./dx references --compiler "$compiler" --workspace "$src" --all "$src/symbol.dx" 836 12
./dx rename --compiler "$compiler" --workspace "$src" --all "$src/symbol.dx" 836 12 resolve-binding
```

The [reference search](../.claude/skills/dx/references/commands/types.md#find-project-references) and rename must agree on `definition` and the complete `files` array.
Verify that every span selects just `lookup` in the original source.
A run of the ordinary launcher with a warm Wasmtime cache on Linux amd64 took 12.52 seconds for the search.
The [standalone server](../plugins/vscode/README.md#use-another-lsp-client) returned the same 140 locations including the declaration and 139 without it.
Compare the final six UTF-16 units of each editor range because it includes the qualifier.

The [preview](../.claude/skills/dx/references/commands/types.md#preview-an-exported-function-rename) changes `symbol/lookup` at 140 locations across 31 files.
Check the automatic export warning and compare the JSON byte for byte, including all source digests and UTF-16 spans.
On a disposable copy, save the output in a new file and inspect it before using the same compiler to apply the edits.

```sh
./dx rename --compiler "$compiler" --workspace "$src" --review "$plan"
./dx rename --compiler "$compiler" --workspace "$src" --apply "$plan"
```

When comparing with v0.40.0, exclude only the new `reviewSha256` property from the development preview.
Check the original digests, replace the indicated UTF-16 spans independently and compare all 151 files and their permission bits.
Building `lookup.dx` before and after the rename must produce identical compiler bytes.

The measurements below used Wasmtime 48.0.11 on Linux amd64 with a 128 MiB initial GC heap.
Both commands were compiled ahead of time with Wasmtime and ran on the same CPU core.
Each request included discovery, checks before and after the proposed edit and a final comparison with the files on disk.

| Reuse within one checking pass | First run | Second run | Peak resident memory |
| --- | ---: | ---: | ---: |
| Exclude every file containing a requested position | 51.96 s | 51.54 s | 555 MiB |
| Exclude the declarations containing those positions | 37.49 s | 37.82 s | 299 MiB |

Both versions resolve each caller under its own imports.
The second version can reuse a signature or member list from another declaration in the same file if checking it produced no cursor reports.

The next comparison uses the [reviewed rename command at 0067d8c30](https://github.com/dialect-x/dx/tree/0067d8c308b3ed3057d874a0a4ed9a8aa2cee585f7f53b3b4d83a9cf78e70008) as its baseline.
Run the version with [shared caller checks](../docs/spec/sessions.md#project-checks) first and last, with two baseline requests in between.
Both commands use the same precompiled Wasmtime settings as above and produce exactly the same JSON.

| Body checks across entries | First run | Second run | Peak resident memory |
| --- | ---: | ---: | ---: |
| Check every body again | 35.00 s | 36.81 s | 300 MiB |
| Share independent checks | 25.71 s | 27.59 s | 300 MiB |

A separate invocation of the packaged launcher applied the 140 edits in 28.95 seconds.
All 151 files matched the independently edited sources and original permissions.
The command built from `lookup.dx` matched byte for byte before and after the rename.

To verify the result of `--review`, check the saved plan again through the development launcher.
Compare the original and applied source line by line and count the Unicode scalars up to the first difference.
For this input each replacement changes its first character.
The resulting 140 line pairs, positions and automatic Wasm export warning matched all 28,534 bytes of the report.

The next comparison measured that report with the ordinary launcher and a warm Wasmtime cache on one Linux amd64 core.
Run the [baseline](https://github.com/dialect-x/dx/tree/eb246fa51b8a1b95bc9e9e55f1026e09db46c50a33c71176a36affd82f4b065e) first and last with two requests to the changed compiler between them.
Each invocation starts a separate process and reads the same plan and original files.
Compare the report bytes after each invocation and regenerate the preview separately to check all source digests and spans.

| Imported trait implementations | First review | Second review | Peak resident memory |
| --- | ---: | ---: | ---: |
| Check every body again when a project supplies an implementation | 28.28 s | 28.25 s | 560 MiB |
| Share checks when the same namespaces supply the same implementations | 23.75 s | 25.03 s | 304 MiB |

Resident memory includes Wasmtime and its heap growth on these particular runs.

### Searches with one caller

Use the same 151 files and compare two names with a single caller against the more common `lookup`.

```sh
./dx references --compiler "$compiler" --workspace "$src" --all "$src/view.dx" 404 12
./dx references --compiler "$compiler" --workspace "$src" --all "$src/symbol.dx" 100 12
```

Check each JSON response byte for byte and compare the editor locations with and without the definition.
Both searches have two locations including the declaration.
The compiler still checks all 151 entries for errors.

The [baseline](https://github.com/dialect-x/dx/tree/da780c7ef914bf6d6c0006b6dafa4ddfb98b39337d31ed93ce2958401f2e5ef6) counted the active entry and its importers against the snapshot budget even though the checker must revisit them.
The cache ran out while reading `program.test.dx` and the final 56 entries could share no results.
The following runs used the same limit and the same core, with the baseline first and last.

| Symbol | Count all inputs | Count only potentially reusable imports |
| --- | ---: | ---: |
| `view/needs-expansion` | 12.13 s and 12.14 s | 9.36 s and 9.32 s |
| `symbol/remember-targets` | 13.07 s and 12.91 s | 9.87 s and 9.91 s |
| `symbol/lookup` | 13.05 s and 12.65 s | 12.54 s and 12.30 s |

### Sharing imports between checks and lookups

Run the three searches above with the [baseline compiler](https://github.com/dialect-x/dx/tree/2a79bf6213126fc9216f3f4b7e3bb93bd4be8fa38e967e5634b995076b2b6707) and a compiler with [separate validation and lookup groups](../compiler/caller.dx).
Keep the project fixed at `9f51b1678`.
Warm each compiler before timing and check every result against the same saved JSON.
Run baseline, change, change and baseline on one CPU core.

Some entry graphs import `library.dx` without reaching `symbol.dx`.
The checker validates those graphs without asking where `lookup` resolves.
Other graphs request ten positions in the same `library.dx`.
The baseline treated those requests as a changed snapshot and checked ten entire graphs again.
Sharing the source identity and separating the checked bodies [preserves the positions](../compiler/caller.test.dx) under the same cache limit.

| Symbol | Baseline | Separate groups |
| --- | ---: | ---: |
| `symbol/lookup` | 12.33 s and 12.28 s | 10.93 s and 10.87 s |
| `view/needs-expansion` | 9.28 s and 9.41 s | 9.41 s and 9.40 s |
| `symbol/remember-targets` | 9.88 s and 9.86 s | 9.78 s and 9.67 s |

The common search returned the same 140 locations in all four runs.
Peak resident memory rounded to 303 or 304 MiB across the twelve searches.

## Editor check latency

Run `bench/check-session.sh --wasm` to edit a temporary copy of `tools/wasm-to-dx.dx`.
After three warmups it measures ten valid body edits, five invalid edits and a repeat of each check.
Each edit compares the entire session response with a fresh check, including the diagnostic location.

Run `bench/check-session.sh --large` to check `lookup.dx` while editing the fallback in `position/offset` in a temporary copy of the compiler.
Each cycle changes a valid integer, introduces a type error and repairs it.
The `recovery_edit` medians cover the five repairs included in `valid_edit`.
The `edit_cycle` medians sum the three changed checks in each cycle before comparing cycles.
Use that total alongside the individual steps because collection pauses can move from one edit to the next.
The edit invalidates `position`, `pipeline`, `rename` and `lookup`.

Set `DX_BASELINE` to an earlier compiler command to compare both sessions against fresh checks on the same files.

Run `bench/check-session.sh --position` to use the same edits with `position.dx` as the entry.
This puts a type error before its dependencies in loader order.
The checker must still diagnose dependencies first and match the fresh diagnostic.
Both workloads use a temporary project outside the compiler checkout, so the entry size and available memory determine the initial heap.

### First request after an edit

Run `bench/edit-query.sh COMMAND.wasm [BASELINE.wasm]` to measure the first request after an edit check.
The [driver](edit-query.dx) copies the workload into a private workspace and makes six valid edits to `position/offset`.
Resident and fresh compilers use the same 1,536 MiB initial Wasmtime heap.
The driver locates the declaration and reference independently of the query results.
It alternates which request follows `check` immediately, giving three samples each for `type` in `lookup/spelling` and `calls --bindings`.
It also asks for the definition and compares all four replies byte for byte with a fresh session on every revision.

Add `--site gap` to change a comment before `position/offset` and move every declaration after it.
The first edit inserts the comment and the following five replace it.

Add `--files` to edit `revision/common-prefix` in addition to the selected site in `position.dx`.
The two files share importers in the compiler graph.
Each check sees both edits together and the benchmark compares every response with a fresh session.

Add `--multiple` to change both the fallback in `position/offset` and the diagnostic in `position/spelling-at` on each revision.
The first replacement shifts the second function by one UTF-16 code unit relative to the original source.
Compare the median check time with a compiler built before support for multiple body edits.

Add `--site validate-offset` to edit a diagnostic in `position/validate-offset`, which returns `(result/T unit/T text/T)`.

Use `--site spelling-at` to change a diagnostic in the public function `position/spelling-at`.

Use `--site record` to introduce a local binding in the generic function `position/record`.

Keep position recording enabled when measuring normal editor behavior.

### Earlier editor measurements

In the `--large` workload, a temporary counter comparing checked function identities found 1,578 of 1,692 records shared with the initial successful pass on each valid edit.
This count includes host declarations and will change as the compiler grows.

For the edits to `position/offset`, the comparison used the following medians.

| Median time | Before (`d2faf5a`) | Shared pass |
| --- | ---: | ---: |
| Edit check | 260 ms | 134 ms |
| First type query | 1,400 ms | 14 ms |
| First call report | 1,629 ms | 163 ms |

#### Diagnostic in `position/validate-offset`

Against `1aa3319`, the median check fell from 987 to 120 ms across six edits.
The median first type query took 8 ms in both versions and the first call report took 71 ms before and 62 ms after.
All replies matched fresh sessions.

#### Public function `position/spelling-at`

Across six edits the median check fell from 1,054 ms at `ba678df` to 123 ms.
The first type query took 9 ms in both versions and the first call report fell from 85 to 68 ms.
Every reply matched a fresh session.

#### Generic function `position/record`

Across six edits the median check fell from 1,074 ms at `1837c62` to 129 ms.
The first type query took 9 ms before and 10 ms after while the first call report took 65 ms before and 67 ms after.
Every reply matched a fresh session.

#### Rotating the first request

A separate run rotated the first request across all four commands for 100 edits.
Resident memory stayed at 558 MiB at the initial check and every 25 edits.
All four replies matched a fresh session at each sampling point.
These local measurements used Wasmtime 48.0.11 on Linux x86-64 during concurrent tests.
Treat the small samples as indicative.

#### Time inside the checker

A local Wasmtime probe timed nine warm edits in a temporary instrumented command.
It wrote markers to standard error around the input scan, source loading, declaration preparation and validation in `compiler/lookup.dx`.
The median times were 6.5 ms for the scan, 5.8 ms for loading and 8.1 ms for preparation.
The interval from invoking the prepared check through receiving its reply took 1,712 ms.
This includes body checking and recording positions for subsequent queries.
The probe excluded process startup and the initial check.

A follow-up guest profile of `2c52914` showed repeated alias sorting during type rendering and repeated resolution of enum payloads across match arms.
The checker now indexes preferred aliases when registering a namespace and shares resolved constructors across arms for the same subject.
A separate probe alternated ten valid edits with editor position recording enabled and disabled.
The local declaration and body pass took a median of 1,299 ms with recording and 1,280 ms without it.
The specialization check took about 41 ms and the final effect check through the reply took less than 1 ms.
Individual functions can also check callback contracts during the body pass.
These results apply to the compiler workload on Linux x86-64 with Wasmtime 48.0.11 and concurrent tests.

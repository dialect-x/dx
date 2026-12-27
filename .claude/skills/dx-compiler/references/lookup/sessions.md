# Resident inspections and saved reads

[Documentation](../../../../../docs/index.md) · [Compiler inspection](../lookup.md) · [Glossary](../../../../../docs/glossary.md)

## Installed checker replies

The [release check](../../../../../tests/release-loop.sh) sends the same requests through a shell pipeline and the [dX session driver](../../../../../verify/stdio.dx).
The driver waits for a full line before writing each subsequent request.
The test peer polls stdin before its first reply so a batched writer fails even if the final transcript matches.
The [reply verifier](../../../../../verify/check-replies.dx) reads one JSON object per line and parses the nested effect report with `reader/read-one`.
When changing a reply, test both the valid shape and a misleading or misplaced value in [the negative cases](../../../../../verify/check-replies.test.dx).
Run `./dx test verify/check-replies.test.dx` before the installed package checks.

## Single library checks

The Linux amd64 launcher requests `check-inputs -- --library-proof ROOT REPO COMPILER_DIGEST` for a cacheable library check.
The first line binds the second line's input report to the entry, grants and compiler.
[The record verifier](../../../../../compiler/test-record.dx) reads both lines with `--check-library` and compares the original entry text without expanding example fences.
Without a writable cache or verifier the launcher uses `check -- --locations ROOT REPO` for the same diagnostic paths.

On an empty cache `target -- --check-command ROOT REPO NAME --proof` reads the compiler digest from stdin while Wasmtime starts from the same private copy.
The compiler emits the two-line record on stdout and `dx-check-v1 KEY` on stderr.
The key hashes the manifest directory, a zero byte and the absolute entry path, matching a direct file check.
Without a digest the combined check returns `checked` and publishes nothing.
The [release loop](../../../../../tests/release-loop.sh) checks reuse across named and direct requests, damaged records, changes to backdated inputs and workspace boundaries.

## Single library builds

The Linux amd64 launcher invokes `build-host --once` with a private record path or an empty string.
The publisher requests `build-once` or `module-once` from the binary worker.
A diagnostic goes directly to stderr and the worker replies with `DXERROR1`.
When the launcher supplies `DX_BUILD_KEY`, a successful worker prefixes its publication frame with `DXCACHE1`, a digest and a JSON input report.
The launcher publishes the record by rename after successful output.
On a hit, `test-record.wasm --load-build` checks the digest and every input before forwarding the frame to `build-host --replay`.
Replay accepts a publication frame only and cannot request compile-time execution.
For single-invocation commands the compiler inspects the final Wasm imports and uses `DXWASI1` when the plain runner can provide all of them.
The digest covers this tag along with the source paths and module.
Single-invocation builds accept `DXBUILD1` and all runnable tags.
When staging a command for execution, the publisher returns status 5 for `DXCLOCK1`, 6 for `DXPROC1` and 7 for `DXCPROC1`.
TCP commands return 8 for `DXTCP1`, 9 for `DXCTCP1`, 10 for `DXPTCP1` and 11 for `DXCPTCP1`.
Subtract 4 to recover the import mask with bit values 1 for clock, 2 for process and 4 for TCP.
The launcher checks the clock grant and supplies current executable and port grants according to this mask.
For `--run-once` and `--run-replay` it returns status 4 for a build-only frame so the launcher can select the general runner without starting the guest.
Exercise cold, warm and damaged records with the [installed project](../../../../../tests/release-loop.sh).

## Builds from standard input

With the native build host installed, the launcher passes `build -- --stream ROOT REPO` or `module -- --stream ROOT REPO` with `DX_SCALAR_HOST=binary`.
Descriptor 5 grants the source snapshot named `input` separately from workspace and standard imports.
The [shared worker](../../../../../tools/compiler-worker.h) answers scalar requests, then checks the byte count in the `DXWASM1` frame before the launcher validates the staged Wasm.
A `DXERROR1` reply reports a resolved diagnostic on stderr.
An unsupported protocol can retry from the same snapshot.

## Native test discovery and execution

The [record reader](../../../../../compiler/test-record.dx) receives the cache on descriptor 3, the standard library on 4 and one preopen per physical suite directory from 5 onwards.
Keep [cache keys and proofs](../../../../../compiler/cache-record.dx) independent of file access.
The compiler and the record reader use the same format.
For listing only, status 3 returns a complete nonempty range as plain text.
Wait for every reader before publishing any of those ranges and discard all of them on failure.
Status 0 returns a NUL-delimited plan starting with the empty selection diagnostic.
In this plan an empty path introduces the ready text for a contiguous group of hits.
Every other path still requires a compiler.
A fully cached listing can finish without launching the compiler.
For a single explicit file the launcher sends the label directly to the reader with an empty diagnostic field.
Only a complete nonempty result skips discovery.
Use `DX_COMPILER="$PWD/lib/dx.wasm" node tests/test-host.mjs cache` to exercise stale imports and failed readers.

Pass `--selected` in place of `--discover` to both the record reader and the compiler to prepare execution with an optional filter.
An empty path from the reader then introduces one matching label.
The launcher combines these hits with the compiler's NUL-terminated entries prefixed by `T` for a suite or `E` for a diagnostic.
The host preflights all selected modules before execution.
The reporter uses each entry's zero-based position to find the staged source on failure.
With `--report` the host sends the test list and results on consecutive JSON lines for each compiled suite, including empty arrays for a filtered Markdown fence.
Check this path with a source-only staging directory and compare the output with the general runner.
Raw host requests still return only results.
Diagnostic entries consume no results.
Only preflight may return status 2 to request fallback.
A reporter failure must end the invocation without replaying the tests.

For loose modules, `--local-suites INDEX COUNT CWD STANDARD COMPILER_STAMP FILTER ROOT ...` reads the selected plan and uses the same directory order as the listing reader.
Each reader starts at its zero-based index and advances by the reader count.
Grant the private staging directory after the last source root.
The stamp contains the compiler digest, two spaces and the absolute compiler path.
Verify the proof with the exact filter even when the shell hint suggests a match.
When measuring filtered discovery, include a filter matching every suite and one matching only the first suite.
Use `DX_COMPILER="$PWD/lib/dx.wasm" node tests/test-host.mjs loose filtered` to check both cache slots, skipped file diagnostics and changes to the first selected suite.
The compiler writes `[]` for an empty `dx.test-list` section.
Return such entries to discovery so the whole request reports an empty selection once.
When a partial hit is followed by discovery, compare both plans byte for byte before reusing the numbered modules.
Use `DX_COMPILER="$PWD/lib/dx.wasm" node tests/test-host.mjs loose` to count individual preparations on mixed hits and misses.

If a loose suite defers compile-time evaluation, `test-host --prepare` invokes `tests -- --table --proof` with `DX_SCALAR_HOST=binary` and the saved entry.
The worker reserves stdin for evaluation replies and returns a counted `DXTEST1` frame after all scalar requests.
Stderr holds the ordinary input proof for revalidation before the module enters the batch.

For library suites, use `--library --test-block` with `tests -- --table --stream` and grant the private snapshot directory on descriptor 5.
Keep the manifest and standard library on their own grants.
During directory discovery, `--save-library ROOT STANDARD COMPILER` returns the module digest bound to the root, relative entry and selection on stderr.
For a loose file with `--test-block`, use `--save-test ROOT STANDARD COMPILER` and replay the result through `--load-test`.
Keep the layout check separate because a library report tracks the manifest and lockfile.
The launcher stores its 64 hexadecimal bytes and the framed module payload in a single file.
The dX record reader checks the digest, the embedded `dx.inputs` and the captured source before returning the module to the batch host.
For workspace runs, `--libraries CWD ROOT STANDARD COMPILER FILTER` reads the ordered plan from stdin and stages complete hits on descriptor 6.
Grant the workspace, standard library and module cache on descriptors 3 through 5.
Only a complete verified batch of distinct explicit library suites can bypass discovery.
Use `DX_COMPILER="$PWD/lib/dx.wasm" node tests/test-host.mjs modules workspace` to verify hits with compiler startup blocked.
A framed evaluation failure becomes an error in the suite's discovery slot before the native host executes any tests.
Run `DX_COMPILER="$PWD/lib/dx.wasm" node tests/test-host.mjs filtered examples workspace` to compare imported computations, example fences and unsaved library sources with the general runner.

For `test-list -- --list-file ROOT REPO COMPILER HEAP FILTER LABEL`, pass the full workspace-relative library entry via `--entry`.
An empty compiler digest disables record creation.
Check record publication with `node tests/dx-test.mjs` in a clean checkout without the optional native reader and check reuse with `node tests/test-host.mjs cache workspace` after building it.
The workspace reader checks the manifest and lockfile beside the entry even when the grant starts several directories above it.
The entry selects the saved source and the label preserves the caller's spelling.

For `test-list -- --discover ROOT REPO COMPILER HEAP FILTER LABEL ...`, group only consecutive siblings under identical directory grants.
Descriptor 5 of the compiler worker holds the optional cache for both loose and library suites.
The compiler reads the graph under the entry and standard grants and compares the input report before accepting cached rows.
For `--discover-workspace`, the reader receives the workspace before the suite directories and checks each manifest beside its entry.
Pass the compiler the full workspace-relative library entry and only the containing directory grant for loose suites.
Each label supplies the display name and its leaf selects a sibling of the first entry.
The compiler shares parsed imports and keeps checking siblings after a diagnostic.
Status 3 reports suite errors and status 2 asks the launcher to discard staged output and use the general runner.
Use [the external project comparisons](../../../../../tests/test-host.mjs) to check both streams and exit status with Node blocked.

## Native test sessions

The launcher runs `session -- tests FILE FILTER SEED CASES` with the compiler and import roots selected at startup.
For a single library or workspace suite, `test-host --report` uses `--once` with an optional `test-record.wasm --run` verifier and sends the completed reply to `test-output.wasm --reply`.
For a resident session the counted helper command runs the general runner on fallback.
Reserve host status 2 for a redirect before execution.
Compare both launcher paths with `DX_COMPILER="$PWD/lib/dx.wasm" node tests/test-host.mjs library workspace`.
For a library, the launcher passes `--library` after the entry relative to the workspace or the entry directory.
The native hosts share [directory identity checks](../../../../../tools/compiler-worker.h) for the import root, standard library and explicit workspace.
Pass the manifest path beside the physical entry and preserve the original workspace spelling in the fallback command.
The host checks whether a regular manifest is still present for a library or absent for a loose file.
The compiler tracks the manifest and lockfile contents as part of the snapshot.
Only the dedicated test session enables example expansion in its snapshot cache.
The worker watches physical bytes for edits and hashes the expanded entry for module reuse.
For `test-import` and `list-import`, the worker sends `DXDRAFT1` before parsing the two JSON strings or handling any compile-time calls.
For `results` and `results-import`, require `DXRESULTS1` even when an older compiler can handle ordinary drafts.
Reject a missing acknowledgement without running a module or forwarding the draft to the general runner.
Older compilers can answer unknown verbs with the saved test table.
A zero-length `DXTEST1` refers to the host's current module, so the [test worker](../../../../../compiler/lookup.dx) tracks one revision across saved and draft requests.

The host can send `save` or `restore RECORD` only when the first execution uses `test`.
After a first `test-import` or `results-import`, the active module can already contain a draft when a saved request arrives.
A miss can prepend a `DXSAVE1 RECORD` line before the module frame.
The record contains three tab-separated JSON arrays for the ordered inputs, checked function hints and test listing.
The single-run verifier checks the current inputs and uses the saved listing to report fresh outcomes without launching the compiler.
The host stages the record and module together and replaces the cache file by rename.
On a filtered save the `DXTEST1` frame can contain a trailing `dx.test-pool` section.
Keep the complete image length for storage and checksum verification and the executable length for compilation and edit comparisons.
The first hint can be `["slots",lengths,words,sites,texts,hashes]` for a reusable literal pool layout.
It records UTF-16 lengths in cache order, fixed words before inserting table pointers and one source offset and tag per word.
A tag of −2 identifies a comparison table and −1 marks an uneditable slot.
Integer tags 0 and 1 allow any value and only nonzero values respectively.
Operator tags 2 and 3 require a checked comparison and arithmetic or bitwise primitive respectively.
The text triples give the source position, pool slot and total use count.
The sorted hashes of all original literals can veto reuse but never establish equality.
If these two arrays exceed the remaining budget, both stay empty and scalar edits can still reuse the layout.
The [pool encoder](../../../../../compiler/literal-pool.dx) omits this hint above 8,192 integers and rebuilds the actual tables from checked source.
Measure startup and the first edit together and separately after both save and restore.
Compare the pool prefix and unchanged text suffix with a fresh emission after resizing an earlier table.
Use the `pool` group in `tests/test-host.mjs` to check damaged literal data, stale source and undo.
The worker compares the full ordered input report before reusing the module.
It rebuilds the test locations and checks the standard functions named by the hints to retain an editing baseline.
Later edits stay in memory.
The compiler answers a listing or diagnostic with a single public JSON reply.
For execution it writes `DXTEST1 N` and a newline followed by exactly N raw bytes.
Zero means the worker has checked the snapshot and the host should reuse the last module and its literal bytes.
For the internal `edit` request the compiler can precede a nonempty module with `DXPOOL1 N`, a newline and N bytes.
The native [launcher](../../../../../tools/test-command.sh) also opts into this frame for filtered `results` with `DX_TEST_POOL=1`.
After `DXRESULTS1` the worker can send the pool for a large suite under the same limits as a filtered save.
A host that accepts separate literal data for `test-import` and `results-import` must also set `DX_TEST_IMPORT_POOL=1`.
Check the corresponding `DXDRAFT1` or `DXRESULTS1` acknowledgement before reading the frame.
An older host can set `DX_TEST_POOL` alone and still require `DXTEST1` for either draft.
Keep draft layouts in memory and compare source positions only within the same imported file.
Switch files with identical operand offsets and return to the saved suite to check that one draft cannot update the other.
After restoring a pooled module it can instead send `DXROWS1 N`, a newline and N bytes without a module frame.
The first offset gives the prefix size including the directory, scalar words and comparison tables.
If it equals N the host appends the original saved text suffix.
Otherwise a little-endian 32-bit string count follows the prefix, then ordered 32-bit slot numbers each followed by the new UTF-16 bytes.
Adjacent directory offsets give the length of each replacement.
The host checks the bounds and the sizes of all unchanged gaps against the immutable saved image.
The frame and the combined pool each have a two MiB limit.
The first little-endian u32 gives the first UTF-16 byte offset.
For T text slots, the first T + 1 offsets delimit each literal and the last offset equals N.
Fixed slots for i32 operands, operator codes and comparison table pointers follow the offsets.
The [comparison tables](../../../../../compiler/check-run.dx) precede the UTF-16 units and store a row count followed by fixed-width i32 rows.
The expected value comes last, after a left literal or the explicit literal inputs of a call in parameter order.
A fixed local read consumes no word.
For a direct call each text argument word indexes a Wasm array of ordinary literal references in order of first use within that run.
Check `ref/same` against eager globals and repeated arguments and compare the updated pool with a fresh build after changing which rows share an input.
For `text/=` the expected value word indexes an offset directory immediately after the rows.
Its entries are absolute byte offsets to UTF-16 data and the final offset excludes padding to the next word.
The [expected text loader](../../../../../compiler/text-op.dx) reads that directory without indexing the per-instance literal cache.
Test empty strings, odd code unit counts and a changed row count before another table.
For local function calls, preserve the enclosing bindings when adding slots for the supplied arguments.
Keep the callee, specialization and omitted parameters fixed within a run.
Check reordered labels, optional payloads and an effectful argument against ordinary execution.
The [emitter](../../../../../compiler/emit.dx) binds supplied payloads to locals so the ordinary call path handles defaults and wrapping.
Each pointer is an absolute byte offset to the count.
When testing changes to a run of comparisons, resize an earlier table and check the later table against a fresh build.
Use a stateful call that traps after the first failing row to verify short-circuiting and equality snapshots.
If late imports or size limits disable the pool, the emitter must lower again without table loads.
When extending [operator reuse](../../../../../compiler/literal-pool.dx), verify the replacement against the checked primitive because local bindings can shadow ordinary operators.
Exercise shadowing with a function whose result differs from the primitive.
Keep operations with failure snapshots, specialized zero tests or traps out of the shared dispatcher.
When changing scalar lowering, check both directions of edits through zero against fresh code.
The [emitter](../../../../../compiler/emit.dx) must exclude a replacement that could change the choice of instruction.
Only this frame permits a single private `dx.text` memory import.
Each pool belongs to the new execution even when the host reuses the active or preceding module.
Check both the pool and code frames with a suite that reaches the lazy text loader.
Ordinary global initializers exercise a different path.
When optimizing text-dependent emission, check [pool reuse](../../../../../compiler/literal-pool.dx) before treating a direct literal as a simple load.
Count shared uses from patterns and dependencies and compare code, pool bytes and source locations with a fresh build in the [pipeline suite](../../../../../compiler/pipeline.test.dx).
A filtered session can send zero after edits to unselected tests once the [suite checker](../../../../../compiler/suite.dx) verifies every body and confirms the same ordered selection.
Exercise an edit before a helper that shifts a failing test and compare the new locations with a fresh run.
Before skipping body checks for a shift, require [the full comparison](../../../../../compiler/revision.dx) with `:include-tests true` and verify the ordered export names.
Test an invalid change in a filtered-out body, a filter swap with equal counts and a moved failure after a supplementary scalar and CRLF.
Keep the retained selection tied to the module the host actually loaded, including on restore, failed checks and listing requests.
For [large filtered edits](../../../../../docs/spec/tests.md#resident-test-execution), keep each compiled module with its own engine and restore only on a complete byte match.
Run `DX_COMPILER="$PWD/lib/dx.wasm" node tests/test-host.mjs sessions` to compare edits, undo and refreshed diagnostics with the general runner.
Use `poolEdits` for pooled literals and `core` to include all single-file groups.
The host returns a JSON line of outcomes in table order before the compiler sends the public reply.
Native installations report unsupported imports in the current reply and keep reading test requests.
The [host tests](../../../../../tests/test-host.mjs) supply different outcomes for identical inputs to check that a repeated request still reads the new results.

## Inspection requests

Use `session` with `--entry` to run repeated `check`, `build`, `module`, `effects NAME [NAME ...]`, `type LINE COLUMN` and `definition LINE COLUMN` requests over stdin.
The public build session accepts only `build` and sends the internal `module` request when launched with `--module --stdio`.
After a successful inspection the internal `build` and `module` requests can reuse functions for the identical prepared graph and symbol index.
When copying a `pipeline/Prepared` value, retain validation and selector data only for the same graph and symbol index.
Use `./dx test --filter "prepared " compiler/pipeline.test.dx` to check each identity separately and confirm that a display path override preserves the answers.
A planned edit without a recording or usable prior build can offer the independent baseline to the ordinary checker before verification.
Test a position query on the original program followed by a direct build of the edited command and plain module without a check in between.
Include an export that the initial position query did not validate.
The revision planner invalidates changed namespaces and their transitive importers before the checker compares declaration identities.
Check current exports and command requirements even when every body matches.
Use `./dx test --filter "fresh builds" compiler/revision.test.dx` to cover stale symbols, failed edits and targets that require fresh predictions.
A successful build can also supply the next [revision plan](../../../../../compiler/revision.dx) without recording editor cursors.
Test the reverse order with a build as the sole request on the original program.
After editing an import, compare the first check or position response with a fresh session.
For a build that changes the set of namespaces, run `./dx test --filter "resident builds retain" compiler/revision.test.dx`.
Check that an unchanged importer receives fresh definitions and only independent units keep their identities.
Exercise both directions of an import change because a removed declaration can invalidate reuse just as an added one can.
Include an invalid test body that the initial build did not check.
Only retain a build after lowering because lazy standard bodies can add call target predictions.
For [member reuse](../../../../../compiler/symbol.dx), require a revision plan before comparing scope identities.
An unchanged source file can still import a changed definition.
Run `./dx test compiler/symbol.test.dx compiler/layout.test.dx compiler/revision.test.dx` to cover editor reports, recursive layouts and transitive edits.
Keep the [callback storage checks](../../../../../compiler/program.dx) tied to the exact checked signature.
Run `./dx test --filter "native storage checks" compiler/program.test.dx` to cover a changed field and a nested enum payload at the same function offset.
Limit this extra baseline to multi-unit programs with at most 1,048,576 UTF-16 code units across distinct files by default.
Use the 4,194,304 limit for resident binary publication and test workers.
Run `./dx test --filter "resident builds bound" compiler/revision.test.dx` to check both boundaries.
Compare a body type error with a whole-file replacement at the same point in the edit sequence and record peak worker memory.
Time the first edited request as well as warmed medians because retaining large graphs can force the engine to grow its heap.
Check both the saved pass and its independent baseline for call target predictions before sharing a body with a fresh symbol table.
Compare emitted bytes after an edit and a failed check with `tests/commands.sh build-session`.
The dX handler in `compiler/lookup.dx` shares the one-shot checker and emits one JSON reply per line.
Both `session check` and `session inspect ROOT STANDARD` use `compiler/session-request.dx` to validate coordinates and reject build and evaluation requests.
The [native check host](../../../../../tools/build-host.c) uses `inspect` to receive diagnostics with resolved paths.
For a library, `--library` takes an entry relative to the explicit workspace or the manifest directory by default.
The launcher passes the original workspace spelling and a private compiler image to both resident hosts.
Keep the manifest path beside the entry even when the grant covers sibling libraries.
Expand source positions against the active grants, including positions in `lib.dx`.
Keep metadata errors without positions relative to the resolver.
The checker preserves the original diagnostic when its leading position is ambiguous.
When a manifest appears or disappears or a directory changes identity, reopen the worker under the current grants using the session’s private compiler.
Exercise a missing directory between two successful requests and compare the old output after the failure.
Normalize parent steps in the entry before checking its physical directory.
A symlink to `std/` must still fail the direct toolchain path check.
Use `tests/commands.sh --native check-session` on Linux amd64 to compare saved and unsaved edits with fresh checker replies.
Include `build-session` in the same invocation to compare command and module builds with fresh Wasm bytes.
Check the missing lockfile beside the entry manifest through a directory alias because creating it changes the next library resolution.
For nested libraries, distinguish that directory from the workspace root when checking output paths.
The host retains the selected compiler across that switch and forwards each completed reply once.
Preserve spaces in selector text and quoted overlays when normalizing argument separators.
The launcher supplies the same display roots as one-shot queries.
The compiler caches successful inspection replies as UTF-8 bytes after resolving any definition paths.
Compare a large repeated reply with a fresh query using `bench/query-session.sh compiler/body.dx` and rerun `tests/commands.sh check-edits project-edits` for dependency changes.
Exercise malformed requests followed by valid ones with `node tests/check-session.mjs --compiler FILE.wasm --overlay`.
For zero-based UTF-16 positions, send `type --offset N` or `definition --offset N` to the session.
Use `source/create` for new text and `source/lines` for repeated conversions in a checked snapshot.
The parsed document cache retains the original source and its lazy index only while the path and contents match.
Compare the results with `reader/location` at every offset in `tests/line-index.test.dx` and exercise edited imports with `tests/editor.mjs`.
When invoking the compiler binary directly, pass `type-at -- --offset N` or `definition-at -- --offset N` so the option parser leaves the coordinate marker intact.
Use `--offsets N ...` in place of `--offset N` to share one pass across a batch.
A mixed session returns Base64 Wasm and distinct paths from the same input list as one-shot builds, excluding absent files.
Use `session publish ROOT STANDARD` for a dedicated binary build worker.
A successful reply starts with `DXBUILD1 PATH_BYTES WASM_BYTES` and LF, followed by the NUL-separated absolute UTF-8 paths, raw Wasm and one final LF.
Count bytes before looking for the final LF because paths and Wasm can contain line breaks.
Keep the scalar evaluator enabled for both session modes and exercise a compile-time value before a frame larger than the pipe buffer.
Use a fresh `symbol/for-pass` index for each emission and keep artifacts out of the inspection reply cache.
When reusing a validated prefix of the previous input list, compare each file’s old position with the first change and record its new position for the next request.
Exercise reordered imports followed by a leaf edit and compare both bytes and paths with a fresh build.
Only the host publishes the module and returns the public status reply.
Use a compile-time scalar request to distinguish a fresh build from a replay after undo.
Answer any scalar request before asserting that it was expected so a failed assertion can still close the worker.
See `restoredBuild` in the [build session tests](../../../../../tests/build-session.mjs) for a missing import, a stale lockfile and a partial restoration.
Run `node tests/build-session.mjs --compiler FILE.wasm` to compare repeated builds with one-shot output and exercise publication failures.
Exercise edit recovery through `tests/launcher.mjs` with a rebuilt compiler.

For resident inspections, record actual reads including manifests, pinned sources and the absence of an optional lockfile.
An expanded namespace graph alone misses resolution inputs and can include synthetic sources.
Keep only the last successfully loaded graph’s documents in `source/Cache`.
Reuse a complete document by path and exact text.
On an edited file, `reader/snapshot` can preserve individual forms at unchanged offsets.
The last successful parse can be newer than the checked baseline.
For resident tests, use `pipeline/test-documents` to let the reader recover baseline forms when the entry returns to its original length.
Measure same-width edits both directly and after removing a temporary prefix.
Also alternate edits to a selected test, a shared helper and an unselected test in one session.
A helper edit can invalidate the initial baseline for every subsequent request.
Check the full reply against an independent run after a type error outside the filter and after recovery.
Include a different failing body at the original width and check its current line and column.
For `reader/reparsed-root`, test repeated edits to one group and a fork where the branches change different groups.
Resolve declarations against the new source even when a form is shared.
Compare roots, written occurrences and the first error with `reader/read` after insertions, changes to separators or strings and edits that move a closing delimiter.
When both paths use the changed scanner, compare those same outputs with the previous standard library on the same inputs.
Use `text/builder` to assemble malformed UTF-16 test inputs because formatting several fragments validates the result.
Share collected namespaces only when the owner matches and both loads omit a custom resolver.
Rerun custom resolvers and check inline namespace conflicts on every load.
Check object identity, changed bindings and entry names with `./dx test compiler/source.test.dx`.

When changing saved file storage, measure first reads, unchanged checks and repeated edits separately.
Include a whole-file reader that never saves bytes and compare its stripped size and latency.
Measure memory at a power-of-two input size and one byte above it because growing a buffer can double its capacity at that boundary.

Before reusing an entire editor pass, check the plain entry and every resolved unit.
An unchanged entry can still have a different transitive import.
For a reparsed file, compare its path and complete text once and check every namespace and resolved import in order.
Require each entry document to share the roots of its own entry unit.
Run `./dx test --filter restor compiler/revision.test.dx` after changing these checks.
Exercise undo after a successful edit, a failed edit and a switch to a new independent baseline.

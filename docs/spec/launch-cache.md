# Compiler caches and launch latency

[Specification](../../spec.md) · [Iteration and execution](index.md#iteration-and-execution) · [Glossary](../glossary.md)

Small interactive checks can [reuse compiled code](../../bench/heap.md#compiler-heap-sizing) from ordinary queries on Linux hosts with ample memory.
The [editing benchmark](../../bench/check-session.sh) includes the Wasm recovery helper when building a temporary project.

The single-source commands `check`, `type`, `definition`, `references`, `rename`, `effects`, `calls` and `bindings` accept `-` for stdin.
Diagnostics and local definitions retain `<stdin>`.
Standard imports work directly and loose local imports require `--workspace DIR`.
Rename rechecks edited text against the original dependency snapshot.
The external project checks pipe a rename into a check and verify that a rejected edit leaves stdout empty.
Resident sessions use a file path to resolve imports.
Send `check-source` followed by a JSON string to `dx check --stdio FILE` to check one unsaved revision.
Send [`check-import`](commands.md#checking-a-change-to-an-imported-module) with a JSON path and a JSON source string to check a saved caller against an unsaved dependency.
Append a checker query after the last string to inspect the entry, for example `type --with-definition --select (atom total)`.
The next plain request reads the saved file.
Use `bench/query-session.sh --unsaved` to time mixed queries on the same unsaved source.
Repeated identical revisions reuse answers only after validating dependencies, including manifests and lockfiles.
Use `bench/check-session.sh --unsaved` to measure repeated edits against `dx check -`.

For [several named buffers](commands.md#checking-several-named-buffers), send `check-entry` followed by the path and source as JSON strings.
Each request reuses the compiler process and resolves its own inputs without changing the saved entry or its cached replies.

The launcher defaults to a 128 MiB Wasmtime compiler heap for one-shot queries, test listings and test execution.
Evaluation sessions and ordinary batch workers start with 32 MiB.
For a project entry, `build --stdio` starts with 128 MiB or 256 MiB when the saved entry is at least 32 KiB.
It falls back to 32 MiB if less than 1 GiB of memory is available.
Small `check --stdio` sessions use 64 MiB by default.
On Linux hosts eligible for the 1.5 GiB bootstrap heap they use 128 MiB to reuse compiled code across project queries.
A long session can then retain more memory between edits.
The checkout builds the documentation reader with the same heap as its examples so Wasmtime can reuse one compilation.
The [standalone helper](../../tools/standalone.mjs) uses 256 MiB for one-shot project checks, inspections and builds when the entry spans at least 32 KiB and the host reports at least 1 GiB available.
A resident checker can also meet the size threshold with its first request.
When discovery finds a regular `.test.dx` file of at least 64 KiB outside the launcher’s compiler directory, ordinary suites share a 256 MiB heap setting for that invocation.
Documentation examples and their reader use the same setting.
A symlink to a test file cannot trigger the larger heap.
Ordinary test listings, execution and documentation collection fall back to 32 MiB when the available memory per requested worker is below 1 GiB.
Resident checks of this checkout’s compiler sources normally use 256 MiB.
Compiler test suites and bootstrap entries use the bootstrap heap.
The bootstrap heap starts at 512 MiB and rises to 1.5 GiB on Linux when at least 32 GiB is available and every visible cgroup allows unlimited memory.
When a checkout rebuild reproduces its seed byte for byte, checks and builds of saved entries below 32 KiB on this larger tier can reuse the bootstrap heap.
The checkout also builds the streaming formatter and repair command with its seed on that heap.
This lets Wasmtime reuse the code it compiled for the seed.
A changed compiler command, an explicit compiler and an installed command keep their ordinary project settings.
On that larger tier, resident checks and public builds of regular files of at least 64 KiB in this checkout’s compiler directory share the bootstrap heap.
On the same tier, native `dx test --stdio --filter TEXT` sessions for regular `.test.dx` files of at least 64 KiB also use the bootstrap heap when the filter is nonempty.
The [launcher checks](../../tests/local-compiler.mjs) exercise both sides of the file and memory thresholds.
For `--stdin-file FILE.test.dx` the test runner checks the resolved parent directory to identify a compiler suite, even before the file exists.
It uses the bootstrap heap for these suites when at least 1 GiB is available per requested worker.
Below 1 GiB per requested worker, saved compiler tests use 512 MiB and unsaved tests keep the ordinary 32 MiB setting.
The direct Linux launcher keeps its 128 MiB listing heap if memory is below 1 GiB or it cannot confirm unlimited cgroups.
See [compiler heap sizing](../../bench/heap.md#compiler-heap-sizing) for the benchmark settings.

The [command, module and test caches](../../tools/artifact.mjs) store raw Wasm after a JSON metadata line.
A single SHA-256 digest covers both fields.
Within the test cache a listing can reuse an executable record, while an entry with no Wasm bytes can serve only another listing.

A successful `dx check FILE` records the source hashes reported by `check-inputs`.
[`--as-module`](commands.md#checking-a-file-as-a-library-module) and `--find-library` use separate records because public names can be valid in only one context.
The launcher checks the selected compiler, directory grants and every source digest before reusing that result.
Unused imports, library manifests and the absence of a lockfile participate in invalidation.
Failed checks, source streams and editor requests never publish a successful file check.
The [SHA-256 implementation](../../std/sha256.dx) reads complete blocks with [signed word getters](../../std/byte-array.dx) to avoid allocating an option per word.
Use `read-i32-be` or `read-i32-le` when four bytes might be missing.

Checkout evaluation, recovery and resident checks and builds select the compiler in the command process.
The [startup tests](../../tests/local-compiler.mjs) count launches, check complete rebuild diagnostics and protect compiler aliases from session output.
The shell rejects invalid session input and output paths before rebuilding.

On Linux, `check`, `build` and `run` with `--target` can reuse a checkout compiler verified against the current seed and sources.
The launcher compares the published command with the verified copy and keeps its path for both manifest resolution and compilation.
This protects the selected compiler and its aliases from build output.
The compiler reads the manifest on every invocation.

The launcher uses [the dX import reader](../../tools/host-import.dx) after fallback validation for modules the host engine cannot inspect directly.
It decodes the full import section before reporting any functions, including those after memory64 limits and custom page sizes.
The compiler adapter, source and documentation readers, host import reader, source mapper and recovery tool use [one fixed transfer page per instance](../../std/transfer.dx).
`transfer/seal-text` shares the packed input as text and prevents further writes through the original handle.
The compiler and both readers validate the sealed text before accepting it, including pairs that cross page boundaries.
The [source reader](../../tools/span.dx) reports invalid labels, source files and selectors separately.
After a successful format or repair, `edit-source` returns null when the host can reuse its original input.
An empty text result still replaces the source or reports that no insertions are needed.
Run `tests/commands.sh span-pages` to [exercise the reader directly](../../tests/commands/span-pages.sh) without Node.
The [dX client](../../tests/fixtures/span/check.dx) verifies both sealed handles and reads every offset before the next page can overwrite it.
It checks exact and partial batches of 8,192 ranges and surrogate pairs split between pages of 32,768 UTF-16 units.
The reader and client share [the preview handle type](../../tools/selector-command.dx) returned by `find-matches`.
The client checks each replacement during its callback and then reads the complete edited source across multiple pages.
It supplies malformed UTF-16 through both direct query input and a command argument callback.
An unpaired surrogate must identify the same selector column in both cases.
Run `tests/commands.sh span-corpus` to compare every range reported by [the dX client](../../tests/fixtures/span/corpus.dx) with [the standalone command](../../compiler/range.dx).
The client reads each project file separately before joining files in name order for a second pass.
The [range checks](../../tests/fixtures/span/range.dx) compare literal filters on a fresh document and on the same source after an index has been built.
They check nested forms in closing order and preview slices around the 512-unit threshold.
Both clients use [the same typed reader imports](../../tests/fixtures/span/session.dx).

On hosts with at least 1 GiB available, one-shot checks and inspection queries in this checkout’s compiler directory can share the bootstrap heap with compiler test workers.
This lets Wasmtime reuse compiled code across an edit, a check and a focused test.
The [launcher tests](../../tests/local-compiler.mjs) check both sides of the file size threshold and the low-memory fallback.

The [module cache](../../tools/standalone-cache.mjs) keeps one build for the bundled seed and one for another compiler per entry and export selection.
Alternating `dx select` with `dx fmt` or `dx fix` can reuse both builds while editing the compiler.
[Cache tests](../../tests/search-cache.mjs) check reuse across equivalent compilers and invalidation after edits to the reader or its dependencies.

The [focused launch benchmark](../../bench/launch.md#warm-command-launches) checks cached scripts and compiler selection with `bench/warm-run.sh --runs-only 11`.
[Scripts with host grants](../../bench/launch.md#reusing-compiled-guest-code-across-script-hosts) reuse verified Wasm and Wasmtime’s compiled guest code.
A loose Linux script with `--read-dir` or `--write-dir` can use the [same input checks](../../dx) as a plain run when its imports need no separate clock, process or TCP adapter.
Each invocation validates the guest and rebuilds the host with fresh permissions.
The [directory tests](../../tests/commands/directory.sh) change the grant between runs with Node blocked on the second invocation.

Keep the 50 ms goal open and preserve compiler and source invalidation.

On Linux with `sha256sum`, repeated checks and runs of loose files can skip Node startup.
For a loose extensionless script the default bundled or verified checkout compiler can also handle the first check and subsequent edits directly.
The launcher hashes the compiler or checkout seed and every recorded input.
A newer timestamp can reject a saved check or run but cannot establish a cache hit.
The [launcher checks](../../tests/launcher.mjs) block Node on a cache hit and require a fresh check or build after an input changes.
They exercise independent edits to a script and its same-stem import, a missing interpreter marker and the addition of a library manifest.
The [checkout checks](../../tests/local-compiler.mjs) cover changes to the compiler’s own dependencies.

Within the installation’s standard directory, only a one-shot `dx check` of a regular `std/NAME.dx` file can skip Node this way.
The [launcher](../../dx) requires a canonical directory path, a lowercase `.dx` suffix, no `lib.dx` and no explicit workspace.
A symbolic link to the entry, standard directory, tools directory or selected host script keeps the check with the host.
After an edit the [compiler](../../compiler/lookup.dx) receives the original `std/NAME.dx` entry so imports and diagnostics keep their namespace.

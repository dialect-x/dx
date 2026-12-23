# dX language specification

## Current bootstrap

dX is a statically typed language that compiles S-expressions to WasmGC.
The [self-hosted compiler](#self-hosting) in `compiler/` builds a standalone command and an [in-memory compiler](docs/guide/embedding.md).
The [bootstrap checks](tests/bootstrap.mjs) rebuild both from the same sources and compare the resulting Wasm bytes.

On a [fresh Linux amd64 checkout](docs/guide/compiler.md#bootstrap-the-standalone-compiler), run `tools/bootstrap.sh` to build and verify both compilers without Node.
Run `node tools/seed.mjs` to install just the seed when `lib/dx.wasm` is absent.
With a trusted seed in place, leave `DX_COMPILER` unset so `./dx` rebuilds changed compiler sources.
Use `./dx test --filter TEXT FILE` for a focused test and `./dx test` for discovery.
The [test runner](.claude/skills/dx/references/commands/tests.md) can report the values of the first failed comparison in a final `and`.
Run unsaved tests with `./dx test -` or give them a library path with `./dx test --workspace . --stdin-file FILE.test.dx`.

The [type system](.claude/skills/dx/references/types.md) supports generic functions, traits, typed callbacks and pattern matching.
The [effect checker](#typed-effects) follows host calls through known callbacks and checks explicit bounds.
General row unification and quantification remain planned.
[Host grants](.claude/skills/dx/references/commands/grants.md) control access at runtime.

The [standard library](.claude/skills/dx/references/standard-library.md) lives in `std/` and the [example applications](app/README.md) exercise it in scripts, services and embedded extensions.
Use [structural editing](.claude/skills/dx/references/commands/select.md) to query and patch source or [Wasm recovery](.claude/skills/dx/references/commands/wasm.md) to inspect a compiled module.
Use the [documentation index](docs/index.md) to find a guide and the [glossary](docs/glossary.md) to locate an implementation by term.
The [bootstrap details](#bootstrap-details), [implementation notes](#implementation-notes) and [milestones](#milestones) describe coverage and remaining work.

The [pinned seed](tools/seed.txt) is [dX v0.3.0](https://github.com/dialect-x/dx/releases/tag/v0.3.0).
The public compiler rebuilds itself byte for byte at `01680b53`.
The [release run](https://github.com/dialect-x/dx/actions/runs/51013348536) checked every standard module, native commands, the Wasm runtime and installation on Linux and Apple Silicon macOS.
The [external project checks](tests/release.sh) run an extensionless script through the installed launcher, including a spaced argument and a literal `--help`.
Keep the [milestone workflow](.github/workflows/compiler-release.yml) as the gate for a tagged release.
The [v0.4.0 milestone](docs/spec/milestones.md#v040-release-milestone) covers the everyday dX development loop without Node.

The Node-free bootstrap builds the driver and evaluation helpers in one compiler invocation.
The [batch decoder](tools/unpack-builds.dx) checks each signed length and Wasm section layout before the bootstrap publishes the directory.

With a current compiler on Linux amd64, [piped type queries](docs/spec/evaluator.md) run without Node.
Plain input supports multiline expressions and cancellation while `--stdio` returns an independent JSON reply per line.

The evaluator reuses successful [effect proofs](docs/spec/evaluator.md) for direct monomorphic standard calls without caller-specific facts.
Each request still validates the imported source bytes, and each new expression undergoes callback checks.

[Resident sessions](docs/spec/sessions.md) compare saved file contents with 16-byte SIMD blocks.
They check all bytes across short reads and partial blocks, including edits with unchanged file size and timestamps.

One-shot [evaluation](docs/spec/evaluator.md) displays numeric and text options and results with one text and one signed 32-bit integer payload without Node on Linux amd64.
The compiler checks each constructor and payload before selecting a helper and preserves the inferred type spelling.

The [launcher checks](.claude/skills/dx-compiler/references/tooling/commands.md) run up to eight independent installed evaluations concurrently on Linux amd64.
Each traced invocation finishes alongside its hosted reference before the next change to the installation.

The [native test checks](.claude/skills/dx-compiler/references/tooling/commands.md) compare each edit against a fresh general runner.
The `core` selection runs one-shot tests, resident edits and pooled data edits in three independent batches.
The reference can run alongside the installed command while the default and explicit compiler checks still exercise the same cache in order.

For [single-file tests](docs/spec/tests.md#native-focused-tests) on Linux amd64 the launcher remembers where it found the full and filtered builds.
Focused requests skip parsing the listing, Markdown and batch handlers.
It still verifies the module, filter, compiler and current source bytes before running the tests.

On Linux amd64 the [piped `dx eval` session](docs/spec/evaluator.md) with or without `--stdio` uses the native host when available.
It starts Node only for general previews and reuses that process across requests.
With `--compiler` or `DX_COMPILER`, the installed launcher skips the protocol probe for its own compiler and byte-identical copies.
Other selections get a private blank line to check the multiline protocol before reading user input.
Older compilers and execution deadlines keep using the hosted value stream.

On Linux amd64 [native evaluation](docs/spec/evaluator.md) displays signed 31-bit references in standard options and lists.
Options and lists also support nullable 31-bit references and nullable text.
Null references display as `null` and the string `"null"` keeps its quotes.

The [native host checks](.claude/skills/dx-compiler/references/tooling/commands.md) run evaluation streams alongside the core tests in separate scratch directories.
Up to eight processes compare independent evaluation streams before the missing-helper tests change the helper files.
Use `DX_COMPILER="$PWD/lib/dx.wasm" node tests/test-host.mjs scalarStream` with a current compiler to check evaluation in isolation.

The [Linux amd64 release rehearsal](docs/spec/milestones.md#v040-release-milestone) at `d5743c4a` passed the upgrade and reproduced both compilers.
The installed package ran all 5,645 tests without Node and improved median first replies by 26% to 37% over v0.3.0.

The [repeatedRows model](verify/helper-rows.md#independent-calls-across-a-library-boundary) checks two independent uses of an imported helper at the same concrete type.
It compares both inferred signatures, the root’s effect report and the host calls made by the compiled program.
The `importedRows` model checks both call orders for `read` and `tick`, including all four combinations of host grants.
The `importedCaptures` model checks that skipping a callback still accounts for calls made while constructing its captures.

Use `./dx run verify/site.dx --models TERM` to [find effect models](verify/effects.md#select-models) by selector, generator or fixture.
The listing needs no directory grant and runs without Node on Linux amd64.

[Nested JSON settings](docs/spec/data-imports.md#nested-arrays) support rows of scalars with different lengths and leading empty rows.
The [JSON readers](docs/spec/json.md) can retain one additional level of array locations with `:locate-nested-arrays true`.

[JSON and CSV selectors](docs/spec/selector.md) report original UTF-16 ranges alongside generated ranges in `--json` and `--stdio` replies.
CSV ranges preserve original quotes, multiline fields and empty records.

[Selector sessions](docs/spec/selector.md) index decoded string literals for repeated exact text queries.
Prepared inputs keep original ranges in a flat vector of UTF-16 offsets.

Indexed `any` queries with two or three alternatives compare bucket numbers directly and visit each bucket once.

The [distribution tool](tools/distribute.sh) builds a complete release directory without Node.
The [dX generator](tools/operation-example.dx) expands operation examples once for both installed help readers.

[Checkout help](docs/spec/launcher.md) on Linux amd64 now uses the seed to prepare the native documentation command and built-in examples without Node.
The examples and reader share one verified cache entry.

The [v0.4.0 Linux amd64 rehearsal](docs/spec/milestones.md#v040-release-milestone) at `90ffcd47` passed the upgrade from v0.3.0 and all 5,647 installed tests without Node on the new command path.
First replies improved by 27% to 36% across the five resident workloads.

[Native value previews](docs/spec/evaluator.md) now display all 64 combinations of scalar fields in standard pairs, optional pairs and results without Node.
Present pairs share one formatter and absent pairs skip field conversion.

Resident evaluation now reuses the [analysis of local reads](docs/spec/evaluator.md) for previously checked standard library bodies.
Fresh expressions still receive independent effect checks and emission analysis.

On Linux amd64 [native evaluation streams](docs/spec/evaluator.md) can reuse compiled Wasm across edits to text, integer and floating-point literals.
Typed loads preserve the exact bits of floating-point operands, including signed zero and NaN payloads.
The evaluator now uses the written forms from validation to predict literal edits and retains one bounded pattern with the previous module.
The compiler still checks each changed expression and pools direct operands after instruction selection.
The host keeps the 16 most recently used small expression modules so alternating between expressions can reuse code in fresh instances.

A [resident test session](docs/spec/tests.md#resident-test-execution) can retain one additional set of checked tests after a helper changes.
Later test edits can reuse unchanged bodies while preserving validation outside the filter.

Resident tests can now add or remove adjacent [text comparisons](docs/spec/tests.md#resident-test-execution) without recompiling the module when only the comparison data changes.
Calls through a local function can share a loop over integer arguments and expected results.
Failures still report the first mismatched values.

Direct calls in a comparison loop can now share text arguments and read the same locals on each iteration.
The loop uses the module’s ordinary literal references so `ref/same` still observes sharing with globals and other calls.

A [saved test session](docs/spec/tests.md#resident-test-execution) can reuse the executable after changing ordinary text literals, integer operands, operators and comparison tables.
The worker sends only changed strings alongside the updated directory and comparison data.
The host copies untouched strings from the original saved image so undo works across changes in UTF-16 length.

The [trait checker](docs/spec/trait-pass.md) now reuses successful implementation checks for simple concrete receivers within a single pass.
An associated type constraint still requires a separate check at its call site.

The [pattern checker](docs/spec/patterns.md) skips earlier arms that cannot overlap a nested constructor, record or array pattern.
It still combines the remaining arms to detect unreachable patterns and keeps every retained arm for exhaustiveness checks.

On Linux amd64 [`dx eval`](docs/spec/evaluator.md) displays two-dimensional arrays of all supported scalar elements without Node.
This includes unit values, nullable 31-bit integers and nullable text.
Rows and elements share 16 slots and each visible string has its own limit of 128 UTF-16 code units.

When the Linux amd64 checkout builds its native test host, it checks whether the seed supports [evaluation streams](docs/spec/evaluator.md).
Selecting the same compiler bytes with the same Wasmtime executable can skip a second compiler process at startup.

Linux amd64 evaluation streams can reuse compiled [display helpers](docs/spec/evaluator.md) through Wasmtime’s cache.
The host loads only requested helpers and keeps expression modules in memory for the session.

Native [vector previews](docs/spec/evaluator.md) display up to 16 appended scalar or text elements and report the logical length independently of spare capacity.

The [Linux v0.4.0 candidate](docs/spec/milestones.md#v040-release-milestone) at `b1e075fc` reduced median first replies by 29–35% across five resident workloads on linux.local.

The [launcher](docs/spec/self-entry.md) loads test and evaluation functions only for their respective commands.

[Resident Wasm builds](docs/spec/launcher.md) can compile direct checkout compiler and standard library files on Linux amd64 without Node.
The publisher reuses validation for identical bytes while rechecking grants and output aliases.

[Build sessions](docs/spec/sessions.md) can replay the last successful command or module after a failed edit when every watched input matches again.

Resident binary builds can reuse checked dependencies across edits to the compiler itself.
For loose files, adding or dropping an import can preserve checked bodies outside the affected files and their importers.

The compiler resolves bare type parameters directly when checking record fields and enum payloads.
[Generic layout](docs/spec/specialization.md) reuses distinct copies of type arguments without children during recursive growth checks.

On Linux amd64, [native evaluation](docs/spec/evaluator.md) displays direct and optional pairs with nullable text or signed 31-bit references in either field.
One-shot and piped requests distinguish `(None)`, `(Some (Pair null null))` and quoted text.

The [native result helper](docs/spec/evaluator.md) displays nullable text and signed 31-bit references in either constructor.
The compiler checks both payload types before choosing the helper.

On Linux amd64, the [native record helper](docs/spec/evaluator.md) displays flat public records of scalar fields without Node.
One-shot and piped requests preserve field order, inferred types and the shared preview limits.

The [native enum helper](docs/spec/evaluator.md) displays public enums with scalar payloads on Linux amd64.
It checks every constructor before matching the expression once and reading only the active payloads.

The [resident evaluator](docs/spec/evaluator.md) reuses a checked record or enum wrapper across literal edits when the library and inferred type still match.
It skips general accessors for native outer records and enums and checks every edited expression against its host effect bound.

The [resident evaluator](docs/spec/evaluator.md) reuses native wrappers for mixed pairs, optional pairs and results across literal edits.
It recognizes a pair inferred through a generic callback such as `option/map` and checks both field types against the current standard library.

The [native evaluator](docs/spec/evaluator.md) emits the checked result of a growable vector or nested array directly as `eq/T`.
One-shot and resident requests avoid a second compiler pass and keep the inferred type for display.

On Linux amd64, the [native SIMD helper](docs/spec/evaluator.md) reads a top-level `v128/T` directly from the expression module and extracts all 16 bytes inside Wasm.
General and nested previews still pack the bytes before crossing into JavaScript.

On Linux amd64, the [native evaluator](docs/spec/evaluator.md) displays packed byte arrays on either side of a standard result.
Calls to `utf8/encode` and `utf16/encode-bytes` show up to 15 bytes or the error offset without Node.

Standard options of mutable and immutable byte arrays use the same 15-byte limit.
The native stream distinguishes `(None)` from `(Some [])` and reports truncation on the option.

The Linux amd64 v0.4.0 rehearsal passed with the published v0.3.0 seed and a live builder during upgrade.
Independent builds reproduced the release files and the installed package ran all 5,680 tests without Node.

On Linux amd64, uncached loose suites share the compiler image and digest captured during discovery.
When more than 16 selected suites need preparation, the default compiler limit rises from 12 to 24 within the CPU and memory budget.
Explicit `--jobs` settings still apply across all phases.

On Linux amd64, broad unfiltered test runs can prepare up to four small loose siblings in one [compiler process](docs/spec/tests.md#native-test-discovery).
Each module keeps its own input proof and source snapshot.
If an entry changes during preparation, only that entry needs a focused retry.

[`dx lint FILE`](docs/spec/bindings.md) reports unread parameters and local names without executing the program.
The installed [dX rule](pkg/analysis/README.md#finding-unread-names) checks the source digest and ignores the placeholder `_`.
Use [`dx lint --sexp FILE`](pkg/analysis/README.md#finding-unread-names) for a versioned report with the source revision and half-open UTF-16 ranges.
Add `--deny-warnings` to exit with status 3 after reporting warnings in either format.

[Unit and encoding rules](pkg/README.md#running-the-flow-rules) check annotated calls with `dx lint --rule unit FILE` and `dx lint --rule encoding FILE`.
Use `--workspace DIR` before `--rule` to follow declarations across local libraries.
The checker validates source revisions and distinguishes incomplete inputs from warnings.
Use `dx lint --rule flow --explain FILE` to run both on one snapshot and see why a trace stopped.
The [duration accessors](.claude/skills/dx/references/standard-library/time.md#durations-and-monotonic-time) identify raw counts so the unit rule can catch passing milliseconds to `duration/of-nanoseconds`.
The [unread name example](pkg/unread.dx) reads a [checked lint report](pkg/analysis/README.md#reading-lint-reports) against a caller-selected source file.

[Multi-file lint](pkg/analysis/README.md#checking-several-files) keeps argument order and continues after a failed check.
With `--sexp`, each successful entry produces one `(source "PATH" REPORT)` record.
A failed check takes precedence over denied warnings.

The [unread name script](pkg/unread.dx) checks multi-file lint reports against its arguments in order.
A missing report, an unexpected path or a changed source revision stops the script before any names are printed.

On Linux amd64, [library runs](docs/spec/launcher.md) resolve internal parent steps in a `.dx` path before selecting the native host.
The [installed checks](tests/release-loop.sh) read a lint report with Node blocked and distinguish a lexical parent from the parent of a link target.

[Directory lint](docs/spec/bindings.md) discovers visible regular dX files in repository order.
It keeps spaces and newlines intact and emits one machine record per successful source with `--sexp`.

[Dependency previews](docs/spec/dependencies.md) print direct Git pins, authorized repositories and local directories as JSON with `dx fetch --plan [DIR]`.
The installed launcher reads the root manifest with Node and Git blocked, even when the lockfile is stale or providers are missing.

The compiler now computes [Git snapshot inventories](docs/spec/dependencies.md) in dX for both fetching and offline verification.
A locked fetch validates the complete graph without staging a replacement lockfile.

The [Git tree reader](compiler/git-tree.dx) selects source and data blobs in dX from NUL-delimited tree output.
It checks full object IDs, file modes and paths before the host requests the selected contents.

The [Git batch reader](compiler/git-blob.dx) checks object IDs, payload boundaries and UTF-8 before creating snapshot files exclusively.
[`utf8/scalar-count-range`](.claude/skills/dx/references/standard-library/encoding.md) validates a byte range without copying or decoding it into a string.

[Directory creation](.claude/skills/dx/references/commands/directories.md#creating-directories) supports one new directory or a relative path with missing parents under a WASI grant.
Git snapshot staging uses `cli/ensure-directory` for each distinct parent after validating the batch.

The [compiler](compiler/lookup.dx) validates a proposed dependency graph before replacing the selected library’s lockfile by sibling rename.
A locked fetch checks the graph without staging a replacement, even when the project root is read-only.

[Git dependency installation](docs/spec/dependencies.md) runs in one dX process with Git and a small Bash adapter.
The [traversal](compiler/fetch-graph.dx) checks grants and locked edges before requesting providers, shares previously fetched revisions and reports both paths to conflicts.
The [installed checks](tests/release-loop.sh) fetch and replay a lock with Node blocked.

[File and directory renames](.claude/skills/dx/references/commands/directories.md#renaming-files-and-directories) use the exact destination under one WASI grant.
When [concurrent fetches](docs/spec/dependencies.md) install a shared snapshot, both verify the directory published first.

[Directory formatting checks](docs/spec/formatting.md) walk dX and Markdown files with a separate grant for each root.
The installed command and whole-checkout checks work with Node blocked.

[Recursive formatting](docs/spec/formatting.md) validates all selected directories before changing any file.
Run `./dx fmt .` to format the checkout without Node.

[Explicit formatter builds](docs/spec/formatting.md) handle stdin and named checks with Node blocked.
The installed command builds the editing module before reading the input stream.

[Explicit compiler selection](docs/spec/formatting.md) now covers Linux writes to regular files through the same batch writer as default builds.
The installed checks exercise successful and rejected batches with Node blocked.

[Named formatting checks](docs/spec/formatting.md) use Wasmtime across batch boundaries and handle missing files, unusual extensions and embedded NULs in argument order.

[Source formatting](docs/spec/formatting.md) now uses the dX formatter with Bash and Wasmtime for every input.
The launcher stages writes outside the Linux batch limits in private files and validates them before publication.
The JavaScript formatter has been removed.

[Delimiter repair](docs/spec/formatting.md) previews and edit lists now run with Wasmtime for both automatic and explicit compiler selection.
The independent [repair entry](tools/repair.dx) can repair a broken checkout preview command without Node.

[Repair writes](docs/spec/formatting.md) use the dX command with Wasmtime, including explicit compiler selection.
The launcher rechecks the file identity, contents, permissions and link count before replacing the source.
The JavaScript repair launcher has been removed.

[Literal search](.claude/skills/dx/references/commands/search.md) with an explicit compiler handles named files and stdin in argument order without Node.
Search and selection sessions can also build directly with the supplied compiler.

[Directory searches](docs/spec/selector.md) with an explicit compiler now run through Wasmtime, including the implicit skills tree.
The walker reads files named `-` literally and reports traversal errors without replaying earlier results.

[Literal search](docs/spec/selector.md) now uses the dX command for every launcher path, including uncached builds and sessions.
The [dX benchmark](bench/launch.md#cached-repository-search) verifies each timed run against the public command’s warm output.

[Structural queries and edits](docs/spec/selector.md) run through the dX selector with either compiler.
[Sessions](.claude/skills/dx/references/commands/selectors.md#selector-sessions) preserve argument order and publish no partial matches on error.
Checked edits use the same compiler for selection and validation, including workspace imports and stdin previews.
The launcher stops on staging or publication failure without retrying the edit.
The installed package omits the JavaScript selector and reader.

[Wasm recovery](docs/spec/sections.md) now prepares the dX reader before consuming input and discards unsuccessful WAT assembly output.
Help, usage errors, cold builds and cache invalidation work without Node on Linux amd64.
The JavaScript recovery command has been removed.

The [v0.5.0 lint rehearsal](docs/spec/milestones.md#v050-release-milestone) on Linux amd64 passed live upgrades from published v0.3.0 and tagged v0.4.0.
Existing builders observed dependency edits across the upgrade and new lint invocations followed changes to imported annotations.
[Lint source paths](docs/spec/bindings.md) now resolve parent steps consistently while reports retain the supplied spelling.

The [v0.5.0 notes](releases/v0.5.0.md) demonstrate an unread parameter and a unit mismatch in a timeout.
The [installed checks](tests/release-loop.sh) compare the documented diagnostics with the command output and verify that the repaired function preserves one second.
The seed stays at v0.3.0 until a newer published compiler has been verified.

[Source inspections](docs/spec/launcher.md) resolve source paths and workspace grants using the same rules as lint.
Malformed requests take precedence over missing directories without consuming stdin.
The installed command no longer ships the JavaScript workspace helper.

The launcher resolves [source diagnostics](docs/spec/launcher.md) from selected compilers without Node.
Inspection, test discovery and build failures share the same path handling and preserve embedded NULs.

[Module help](docs/spec/launcher.md) rejects invalid requests before preparing the reader.
The [offline checks](tests/offline-help.sh) verify the exit status and both output streams with Node blocked.

Installed [declaration help](docs/spec/documentation.md) uses the dX reader and its prepared examples through Wasmtime.
The package omits the JavaScript help reader and example loader.
[Release checks](tests/help.mjs) compile every numbered example and reject gaps.

[Local help](docs/guide/inspection.md) searches public names and Markdown with `dx help --file FILE --search TERM`.
Use `-` for unsaved edits and `--sexp` for signatures with original source locations.
Search ignores the filename and never loads imports.

[Stdin builds](docs/spec/launcher.md) validate the full core Wasm header and can use Wasmtime without Node or wasm-tools.
The fallback compiles the staged bytes without running the guest or rereading stdin.

One-shot [execution deadlines](docs/spec/evaluator.md) work without Node for scalar results and native display helpers on Linux amd64.
The isolated display host limits the expression call and leaves result formatting outside the deadline.

[Timed evaluation streams](docs/spec/evaluator.md) keep the compiler alive across timeouts and traps.
Native scalar and display calls on Linux amd64 have independent execution deadlines in plain and `--stdio` mode.

[Hash map previews](docs/spec/evaluator.md) display up to eight scalar pairs without Node on Linux amd64.
One-shot and streamed evaluation use a single bounded snapshot and count omitted entries against the original table size.

## Next small milestone

Display top-level hash sets with scalar members through the native evaluator without Node.
Use one bounded `set/preview` snapshot and preserve the full size, sparse omissions and text limits.
Compare one-shot and streamed output with the general preview renderer.

## Bootstrap details

On Linux amd64 with wasm-tools, the [checkout launcher](docs/spec/launcher.md) can build the checkout compiler from an empty cache without Node.
The launcher can reuse the previous verified compiler after undo and reduces Wasmtime startup time for filtered tests of a changed checkout compiler.
Loose-file runs, checks, builds, inspections, dependency queries, search and selection share this path.
A small dX reporter uses the compiler's library loader for `dx deps` and `dx deps --json` on local and workspace libraries.
Checks, builds and inspections also accept stdin.
[One-shot evaluation](docs/spec/evaluator.md) runs `i32/T`, `i64/T`, `bool/T` and `unit/T` expressions without Node on Linux amd64.
The launcher, bootstrap and packaged installation share a [list of dX helpers](tools/eval-helpers.txt) for text, nullable text, packed arrays and arrays of `i32/T`, `i64/T` or `bool/T`.
The compiler checks the generated module for host imports before execution.
Explicit standard imports grant only the compiler access to the bundled standard directory.
Other one-shot previews without deadlines pass the checked module and its display description directly to the general runtime.
Loose scripts and library entry files that use only WASI Preview 1 and the monotonic clock can run without Node using `--allow-clock`.
The native installation includes a clock-only runner that needs no C compiler or SDK at run time.
The launcher verifies separate records for ordinary and mapped clock commands and checks the grant on each run.
Loose files and local or workspace library commands can use `dx build --source-map` with the default compiler to produce both the module and its sidecar without Node.
A WASI command in any of these layouts can also use `dx run --source-map` without Node and resolves positions only after a trap.
For loose files, mapped builds and runs share verified commands and source positions across output destinations.
Local and workspace library commands using only WASI Preview 1 functions and optionally the monotonic clock can [reuse verified builds](docs/spec/launcher.md#library-commands) across `dx build` and `dx run`.
Single-invocation library checks accept local and workspace imports and verify saved inputs against the original source, manifest and optional lockfile.
Loose Wasm and WAT builds can publish commands with custom host imports while keeping them out of the direct-run cache.
Repair and formatting use the bundled seed even when the checkout compiler cannot build.
On Linux amd64 the [native host](docs/spec/launcher.md) can stream long lists of explicit files to search, selection and formatting checks without granting access to the parent directories.
[Format checks](docs/spec/formatting.md) preserve diagnostic order across multiple groups.
Multi-file formatting writes use one stream of up to 8 MiB and verify every source before writing.
Search and selection split streams larger than 8 MiB and preserve result and error order across groups.
The [v0.4.0 Linux rehearsal](docs/spec/milestones.md#v040-release-milestone) passed with the library development loop included.

With an empty library check cache, the compiler resolves and checks a local command target in one invocation with the manifest directory and standard library as separate grants.
Named and direct checks share verified results and reread the manifest on every request.
The [launcher](docs/spec/launcher.md) can also build and run these targets without Node when the retained imports require only WASI Preview 1 and optionally the monotonic clock.
A small dX command resolves named command entries from the current manifest on each default build and run.
Named targets share verified Wasm builds with direct entry files and support `--source-map`.
The optional native build host supports compile-time expressions.
On Linux amd64, single-invocation and [resident Wasm builds](docs/spec/sessions.md) support local and workspace library commands and modules under the same directory grants as the checker.
The [native publisher](docs/spec/launcher.md#single-file-publication) validates saved modules again after dX verifies the recorded inputs.
A failed request preserves the previous output and the publisher rejects aliases of loaded inputs and the library's lockfile path.
Single-file Wasm and WAT builds [publish by rename](docs/spec/launcher.md#single-file-publication) on Linux amd64.
The [upgrade guide](docs/guide/installation.md#upgrading-from-v030) describes migration from v0.3.0 and the remaining host requirements.

On Linux amd64 the packaged [selector](.claude/skills/dx/references/commands/select.md) checks a piped edit before publishing source or match rows.
A rejected edit leaves stdout empty.
Piped checks and checked edits resolve imported diagnostics against the workspace grant without Node.

[Focused tests](docs/spec/tests.md#native-focused-tests) can evaluate compile-time expressions in loose files and library suites with the Linux amd64 test host.
The host checks the saved inputs again after evaluation and preserves the diagnostic when a computation traps.
[Unsaved suites](docs/spec/tests.md#unsaved-native-tests) use a private source snapshot for evaluation and failure excerpts without touching saved test records.

[Managed installation](docs/guide/installation.md) and upgrades use wasm-tools and GNU mv on Linux amd64 without Node.
With the Wasmtime C API SDK configured, the installer builds and exercises the native session hosts before switching the launcher.
Running `dx upgrade` can add those hosts to an existing installation of the same release.
The [external project](tests/release-loop.sh) exercises both the upgraded launcher and the unpacked toolchain with fresh caches and Node blocked.

The optional [Linux amd64 build host](docs/spec/compile.md#evaluation) evaluates compile-time expressions for loose files and standard input without Node.
For saved commands and modules, the launcher verifies the generated Wasm against the compiler’s input record before caching it.
The compiler reads a private source snapshot separately from scalar replies and keeps the `<stdin>` diagnostic label.
The launcher validates the resulting Wasm before publication.

The optional [native checker](.claude/skills/dx/references/commands/check.md) handles `dx check --stdio` for loose files and local libraries without Node on Linux amd64.
Direct checks of regular files in the installation’s own `std/` directory preserve their standard module identity across saved and unsaved edits.
Direct checks in `compiler/` keep the selected compiler running even when a saved edit breaks the next bootstrap.
[Resident checks](docs/spec/sessions.md) preserve the saved graph and type-checking history across unsaved import changes and revalidate all saved inputs on return.
The checker can also reuse one previous unsaved import set for undo after validating its dependencies.
Run `tests/commands.sh --native check-session` on Linux amd64 for isolated resident checker comparisons against fresh dX processes.
Use `tests/commands.sh --native --timings test-host` for setup and individual test durations across independent batches with private caches.
The [offline help checks](verify/help.dx) cover command topics and direct help flags for tests, inspections, evaluation, recovery, dependency listing and fetching without Node, a usable compiler or a valid cache path in the launcher under test.
With `--workspace DIR`, the resident checker resolves sibling libraries while keeping loose imports under the entry directory.
A cold checkout can start the checker directly from its seed before running any build session.
The native checker runs the same dX request validator as the general checker and resolves diagnostics against the active directory grants.
Changes to a library manifest or lockfile invalidate saved and unsaved checks.
Adding or removing the manifest or replacing a granted directory redirects the pending request and the rest of the session to the general runner.
The [packaging checks](tests/release.sh) block Node while running an external project through one-shot commands and resident check, build and test sessions.

[Native test discovery](docs/spec/tests.md#native-test-discovery) runs import-free suites across directories and libraries without Node on Linux amd64.
Use `./dx test` to run all discovered tests or `--filter TEXT` to select names.
The native evaluator handles compile-time expressions in discovered loose files and library suites.
The launcher reuses verified modules for both loose and library suites.
The dX verifier compares each cached library module's input report with the current files and captured source before execution.
The launcher checks large listings in parallel within the requested job limit and skips unselected suites.
A failed cache reader discards the partial plan before the compiler rechecks the original files.
The host checks every selected module before starting execution and dX reports results and file errors in discovery order.
A shared worker pool runs independent tests across suites within the job limit.
Each property keeps its seeds in order through the first failure.
The exhaustive [editor checks](verify/editor-boundary.md) divide cursor inputs by leading unit and edit batches by first insertion value so independent tests can run in parallel.

Run `tools/test-host.sh` to install the optional native test helpers.
The dX walker preserves discovery order and the compiler checks sibling suites together under identical directory grants.
Loose files and library suites share listing records with the general runner.
For a single explicit file, `dx test --list` can print verified matches without starting discovery.
The [record reader](compiler/test-record.dx) verifies shared inputs once per directory grant and sends only misses to the compiler.

[Native test sessions](docs/spec/tests.md#resident-test-execution) reuse the last compiled module after checking the source snapshot.
On a new session's first execution the host checks the selected compiler and the worker checks every source before reusing a saved suite.
The compiler keeps the source ranges and requests new test results on every run.
Large import-free suites can run independent tests in parallel while preserving declaration order and the first failing seed.

The optional [Linux amd64 test host](docs/spec/tests.md#native-focused-tests) runs a single loose file or library suite of import-free tests without Node.
Library suites and explicit workspace runs reuse the resident cache for the same import root, entry and filter.
On a verified hit, the dX test record reader runs the saved suite with fresh cases and reports the results without starting the compiler.
The compiler checks the entire suite before selecting names, the engine isolates every case and dX reports failures from the matching source snapshot.
Cache hits verify the filter and input hashes and always rerun the selected tests.
The native launcher keeps up to two filtered builds alongside the complete suite for a loose dX file without expanded examples.

The [bootstrap driver](tools/bootstrap.dx) supplies the same source snapshot to an import-free compiler preloaded in Wasmtime.
It uses WasmGC arrays of paths and source texts so the adapter can keep its workspace representation private.
The launcher publishes both compilers together after the command reproduces itself and the adapter reproduces both outputs.

The optional [Linux amd64 build host](.claude/skills/dx/references/commands/check.md#build-sessions) validates Wasm with the Wasmtime C API and replaces output through a private staging directory.
Loose files can use the packaged or explicitly selected compiler without starting Node.
Checkout sessions can also build a missing or stale compiler from the seed without Node when wasm-tools is available.
The launcher validates the Wasm and checks the seed, sources and command against the recorded hashes before publishing the cache entries.
A verified private copy keeps that session on the same compiler generation across changes to directory grants.
[Compile-time scalar expressions](docs/spec/compile.md#evaluation) run in fresh Wasmtime processes with the same limits and typed wrappers as one-shot builds.
The compiler checks each answer against the request identity and source snapshot before accepting it.
A change of directory grants or a proposal outside the validator's supported features can switch the session to the regular publisher.

Dedicated build workers return raw Wasm and absolute input paths in a [binary frame](.claude/skills/dx-compiler/references/lookup/sessions.md).
The compiler constructs and caches that frame while the host validates the module and publishes it by atomic rename.
Mixed inspection sessions retain their JSON replies.

Large generic nominal markers now reference interned identities for their ordered type arguments.
The Wasm reader names those identities when recovering a module and retains the exported type boundary.
Rebuild both sides of a link when changing the encoding of a shared marker.

The layout resolver follows direct argument dependencies without copying the descendants of shared type aliases.
When a dependency can introduce a new application, the resolver separates the remaining occurrences before checking recursive growth.
Wide function signatures match their projected slots in order, with a bounded search when the order differs.

The closed-type check remembers completed branches of shared type aliases during emission.
It still follows aliases to find variables and associated types in later slots.

Constructor counts reuse completed subtrees within a branching input.
Each occurrence spends its full budget, including arguments behind a named native type during growth checks.
Heap layout also retains completed counts across lookups while type arguments stay fixed.

The [v0.4.0 release notes](releases/v0.4.0.md) cover the Linux amd64 development loop and upgrade path.
The Linux amd64 hosts list and filter tests across Markdown fences with one compiler instance.
Each block has a separate namespace and keeps its original positions.
Execution reuses compiled Wasm per fence after verifying its padded source, compiler, filter, imports and module bytes.
Tests run with the current seed and case count.
The native host checks every module before execution and the reporter emits results in fence order.
A single dX process verifies cached modules across a page and shares import digests within that request.
Only missing or invalid blocks need compiler workers.
A source checkout pins one verified compiler for the request and uses its digest across runs.
Rebuild with `tools/test-host.sh` after changing helper sources or the standard library.
Missing or stale helpers leave the page to the general runner.
`dx test --list guide.md examples.md` combines explicit pages in input order.
A repeated path keeps its first position and last spelling.
The runner reports valid tests alongside errors and diagnoses an empty selection once.
`dx test guide.md examples.md` checks all selected modules before starting any test.
The native runner reuses per-fence cache entries across individual and combined requests.
It reports results in page and fence order and counts each page with compilation errors once.
Loose Markdown pages in one directory share one extractor and one cache verifier.
The verifier reuses import digests under the same directory grant for that request.
The native host omits trailing test metadata from Wasmtime compilation while keeping the complete file for verification and reporting.
Large filtered [saved suites](docs/spec/tests.md) can keep a literal pool in the same verified file and reuse native code across separate invocations.
Each property seed starts with its own private copy of that data.
The native host passes ordered test results directly to the dX reporter in memory.
The reporter shares the engine and uses a separate store with read-only staging access.
Only failed tests require source excerpts.
On Linux amd64, native discovery lists tests from `@example` fences alongside ordinary tests in loose and library modules.
The compiler and documentation reader share [`std/comment`](std/comment.dx) for example ranges and source expansion.
The native runner also executes these examples, including compile-time expressions and ordinary tests in the same module.
It checks the expanded source and imports by content while ordinary builds continue to ignore documentation tests.

On Linux amd64, `dx test guide.md sample.dx` runs mixed inputs without Node and accepts `--list` for discovery.
Workers share a compiler snapshot and resolve imports separately for each source directory.
The native host checks support for all selected suites before executing any of them.
Directory roots can accompany explicit pages and contribute only `*.test.dx` files.
Overlapping roots and explicit paths share a single discovery order.
An absolute `--compiler` path or `DX_COMPILER` selects a prebuilt compiler for these requests without displacing the default compiler's cached suites.
The [native test host checks](.claude/skills/dx-compiler/references/tooling/commands.md) run independent batches in private checkouts and accept `--jobs 1` for serial verification.

Resident `dx test --stdio` sessions for local and workspace libraries track the manifest and lockfile alongside the source files.
A switch between a loose file and a library redirects the session before executing a test.
Both `list` and `test` reflect edits to entry-module `@example` fences and preserve their physical source coordinates.

On Linux amd64, `dx test --workspace DIR --list --filter TEXT FILE.dx` lists a saved suite without Node.
The native test host lists and runs multiple dX suites and directories under the same workspace while preserving argument order and per-file diagnostics.
A batch of explicit library suites with verified modules can run without starting the compiler or walking directories.
For loose suites, the reader verifies modules together and shares import digests within each physical source directory.
A complete set of nonempty verified modules skips the test name lookup after the walker resolves duplicate paths.
Repeated library listings verify the compiler, workspace and current input bytes before reusing names and positions.

The Linux amd64 [release checks](docs/spec/self-checks.md) verify the managed installation and the unpacked project concurrently on multicore hosts.
Use `tests/release.sh --jobs 1 release --native` to reproduce both checks serially.

On Linux amd64, `dx run --read-dir DIR FILE.dx` and `dx run --write-dir DIR FILE.dx` use separate installed entry points for a single directory grant.
Each runner preopens the requested directory on every invocation and keeps script arguments separate from the grant.

A loose Linux amd64 script that adds only `std/process` to WASI can run with repeated `--allow-run` grants without Node or a C build.
The launcher verifies the process command separately and supplies the exact executable paths afresh on every run.
[Binary child input](.claude/skills/dx/references/commands/processes.md#capturing-stdout) lets `process/capture-input` supply stdin and capture bounded stdout in a single call.
The [dX session driver](verify/stdio.dx) uses this call to exercise installed check and test sessions with Node blocked.
A [dX verifier](verify/check-replies.dx) checks the ordered JSON replies and parses the reported effect paths in both portable and native release checks.
It checks that a failed overlay leaves the saved definition available to later requests.
The [timing command](app/time.dx) combines `--allow-clock` with `--allow-run` through a separate installed entry point that checks both grants independently.
Source-mapped process scripts support both combinations in loose files and library entry files.
Mapped builds and runs of loose commands share verified frames under separate tags for each combination of retained imports.
Local and workspace library builds record the retained clock and process imports so later runs can use the installed hosts with fresh grants.
Installed process runners pass the current values of explicit `--env` grants to the guest and its children without saving the values in cache records.
Directory and clock runners also accept environment grants.
Directory paths travel separately from the script’s arguments and environment.
The installed directory runners can also link the clock and child process imports.
A directory preopen leaves child processes in the launcher’s working directory.
Loose `.dx` runs can request verified input records from an explicit current compiler and reuse them without Node.
Changing the compiler bytes at the same path invalidates the saved result even if the timestamp is unchanged.
Loose file checks can also request input reports directly from a selected compiler on Linux amd64.
The launcher falls back to the general runner if the compiler cannot report inputs.
On Linux amd64 a selected current compiler can also build loose Wasm and WAT commands without Node.
The same command record serves output in both formats and later runs.
Loose `--module` builds also share a verified compilation across Wasm and WAT, separate from the command record.
Extensionless scripts with a shebang can use the same direct checks, runs and builds with a selected compiler.
Mapped builds and runs of loose `.dx` commands also share a compilation when a selected compiler reports the mapping inputs.
For repeated mapped builds, source checkouts verify the mapper and guest in parallel and regenerate paths for the requested output.
Mapped builds and runs also accept extensionless scripts with a shebang and preserve the interpreter line in source positions.
The [Linux amd64 release rehearsal](docs/spec/milestones.md#v040-release-milestone) reproduced both compilers from v0.3.0 and verified the packaged tools against all five resident workloads.
Use `node tests/launcher.mjs --compiler FILE.wasm --builds` for a focused check of direct builds, publication and source locations.
[JSON settings](docs/spec/data-imports.md) use `f64/T` for finite numbers written with a fraction or exponent and `i32/T` for signed 32-bit integer tokens.
A single JSON settings record can include immutable arrays of scalars.
`json/read-object` accepts `:locate-field-arrays true` to retain the offsets of their elements.
JSON table rows can have scalar array fields of different lengths.
The first row supplies the element type and later arrays may be empty.
During a build the compiler resolves one layout per mapped JSON table and shares checked row initializers within the same pass.
Each field still has its own source location and type check.
After a client edit, a build can reuse [checked JSON rows](docs/spec/revisions.md) when the revision plan preserves the declaration and its imports.
The [v0.4.0 Linux amd64 candidate](docs/spec/milestones.md#v040-release-milestone) passed the installed development loop and reproduced both compiler binaries from v0.3.0.
On Linux amd64, [native test discovery](docs/spec/test-discovery.md) shares checked imports between sibling suites and schedules module builds as workers become available.
The native test host loads independent modules concurrently and checks their status in discovery order before running any test.
The signature checker handles small constructors directly when rebinding repeated unary aliases.
The [layout resolver](docs/spec/specialization.md) reuses keys for nested built-in types and projected fields that share the same constructor and argument array.
The [line index](docs/spec/embedding.md) shares row lookup across coordinate systems and skips surrogate searches at line starts and in documents without pairs.
[Resident sessions](docs/spec/sessions.md) reuse declaration lists across edits and compare unchanged files in chunks of up to 65,520 bytes.
[Focused tests](docs/spec/tests.md#native-focused-tests) use a larger compiler heap for large saved suites on Linux hosts with sufficient available memory.
[Filtered test sessions](docs/spec/tests.md#resident-test-execution) compile edits to large, quick tests with a faster Wasmtime configuration and retain one module for undo.
After edits outside the filter, a resident worker checks every test and can skip emission even when source offsets shift.
It verifies the selected tests and other declarations against the loaded module and keeps current failure locations.
For large filtered tests on Linux amd64, a separate [literal pool](docs/spec/tests.md#resident-test-execution) lets literal edits reuse native code when the module bytes stay identical.
The [compiler](compiler/literal-pool.dx) can refresh that pool without lowering dependencies again when all loads of an edited text literal change together and preserve distinct slots.
Direct i32 operands of scalar operations can change independently when the compiler can keep the same instructions.
A private dispatcher handles edits between nontrapping i32 arithmetic and bitwise operations or between ordering comparisons after the checker confirms the new primitive.
[Adjacent i32 comparisons](compiler/check-run.dx) in a selected test can share a loop over private input rows, preserving the first failure when rows are added or removed.
Direct calls in those rows can vary their integer arguments and label order while sharing the same specialization and omitted parameters.
The [binary writer](docs/spec/reader.md) keeps private type markers short behind independent scalar, text and byte-array interfaces, including generated test tables and failure readers.
The [Wasm reader](docs/spec/recursive-types.md) recovers private record casts across canonical text and byte-array interfaces.

[Nominal type markers](verify/abi.md#nominal-record-identity) use a distinct separator in place of the `std/` prefix.
When upgrading from v0.2.0, recompile linked modules together if they exchange values carrying these standard type identities.

The [bootstrap checks](docs/spec/bootstrap.md) compare each rebuilt command and adapter with its own previous build.
The [test and verification guides](docs/spec/index.md#testing-and-verification) describe the checks for each subsystem.

## Implementation notes

Find the subsystem in the [specification index](docs/spec/index.md) or look up a [term and its implementation](docs/glossary.md).

| Area | Coverage |
| --- | --- |
| [Direction and open work](docs/spec/index.md#direction-and-open-work) | Delivery order, exit conditions and runtime plans |
| [Bootstrap and distribution](docs/spec/index.md#bootstrap-and-distribution) | Release checks, command entry points and library loading |
| [Reader and developer tools](docs/spec/index.md#reader-and-developer-tools) | Forms, source locations, structural edits and diagnostics |
| [Iteration and execution](docs/spec/index.md#iteration-and-execution) | Caches, snapshots, editor checks and evaluation |
| [Type checking](docs/spec/index.md#type-checking) | Inference, calls, patterns and propagation |
| [Traits and generics](docs/spec/index.md#traits-and-generics) | Methods, projections, layouts and specialization |
| [Typed effects](docs/spec/index.md#typed-effects) | Bounds, rows, variance and reachability |
| [Higher-order effects](docs/spec/index.md#higher-order-effects) | Stored, returned and forwarded callbacks |
| [Code generation](docs/spec/index.md#code-generation) | Lowering, layout, binary encoding and optimization |
| [Wasm types and recovery](docs/spec/index.md#wasm-types-and-recovery) | Reference types, imports, control flow and decoding |
| [Standard library](docs/spec/index.md#standard-library) | Collections, text, codecs, numbers and parsers |
| [Services and data](docs/spec/index.md#services-and-data) | Streams, protocols, scheduling and data formats |
| [Testing and verification](docs/spec/index.md#testing-and-verification) | Test groups, models, mutation checks and proofs |

## Design goals

Accelerate development for people and coding agents by using dX to build dX.
Measure the time to locate code, inspect data, preview a change and verify it alongside compilation and runtime speed.
Turn repeated tasks into small dX programs that read and write reusable data.
Keep structured records in S-expressions where the same selectors can inspect source, query data and preview patches.
Exercise each tool on real repository work and preserve correctness checks as it gets faster.

Prioritize the standard library and programs that use it while maintaining [self-hosting](#self-hosting).
Use the default Wasmtime runtime for routine development.
Revisit engine comparisons when a reproducible failure affects a workload or a new deployment needs qualification.

Make CLI authoring a first-class use of dX.
A small script should declare inputs once, receive typed values and get useful help, errors and shell completion automatically.
Keep parsing pure and testable.
Exercise both scripts and packaged executables.
Use real tools to identify boilerplate and prefer composable declarations as commands grow.

Design dX for one-off scripts, everyday tools, reusable libraries, embedded extensions, production services and full applications including games.
Use the compiler as the first large application to exercise the language.
Check design decisions against other workloads as well.

Use WebAssembly as the common foundation across browsers, servers and embedded hosts.
Keep portable logic independent of the host and document the Wasm features and imports each deployment requires.
Let hosts limit what plugins and AI-generated scripts can access and bound the resources they can consume.
Keep the S-expression grammar small, preserve sound static types and target WasmGC throughout.
Develop the self-hosted compiler under conformance tests and keep the pinned seed usable.
Use the [compiler coverage milestones](#milestones) to identify gaps.

Read the [delivery order and library roadmap](docs/spec/goals.md) for priorities and [programs that guide the design](docs/spec/applications.md) for use cases.

### Standard library policy

Prefer a comprehensive standard library for widely useful, reusable functionality.
Use recurring tasks, established APIs and package demand to find gaps.
Check whether a popular dependency solves a general problem, supplies a framework convention or works around a missing runtime feature.
Keep vendor integrations and application-specific policy outside the core library.

Prioritize stream processing, path matching, structured decoding errors and version comparison.
Follow with time and identifiers, compression and bounded concurrency as programs need them.
Build pure operations independently of host adapters so a caller can use a parser or matcher without acquiring I/O capabilities.

Tree shaking should keep unused functions, data and host calls out of a standalone command.
Compare a small command with and without the new imports and measure checking time separately.
When checking a library, compare [selected functions](docs/guide/wasm.md#build-selected-functions) as well.
[Plain modules](docs/spec/wasm-imports.md) retain declared imports in order because the host can observe each lookup.
Avoid eager initialization that would make an unrelated feature observable.

Before a stable release, improve an API when the new contract is clearer.
Migrate the library, compiler, packages, examples, tests and documentation together and remove superseded names.
Search the whole repository for the module before narrowing the search to specific functions or constructors.
For changes that cross many projects, consider a structural rewrite with a preview and a type check.

### Typed effects

An effect describes what a program might do.
The host still controls which resources it may use and enforces limits at runtime.
Distinguish absence of host access from stronger claims about mutation, traps, termination and determinism.

The [effect design](docs/spec/host-effects.md) describes the supported bounds on host calls and the remaining work.

#### Row-polymorphic host effects

The checker supports [rows indexed by callback position](docs/spec/row-polymorphism.md).
See [helper positions and variance](docs/spec/helper-positions.md) for forwarding rules and the limits of inference.

### Formal verification

Build on the [existing proof checks](verify/README.md#library-laws-and-integer-proofs) for list operations and integer lowering.
Choose a precise law with each suitable library feature and test it with generated examples before attempting a proof.
The [path law](verify/paths.md) distinguishes a source argument about idempotence from finite checks of the compiled program.
The [effect model](verify/patterns.md#record-patterns-and-alternatives) checks record patterns inside enum payloads against reachable host calls.

Prefer checks over the actual dX definitions or emitted Wasm.
Use SMT solvers for bounded arithmetic and evaluate a proof assistant for structural or type-system arguments.
Document the trusted assumptions, include a failing mutation and replay counterexamples where practical.
Track which guarantees cover the standalone compiler separately from proofs about the bootstrap or a model.

### Tree shaking and initialization

Keep the cost of unused functionality close to zero.
Check all declarations, then emit the command reachable from `main`, explicit host exports and observable initialization.
Public visibility within dX alone should never force code into a command.
Preserve function identity, nominal type identity, traps, evaluation order and host effects.

Keep global initializers in the constant expression subset.
Put effectful setup in `start` or `main`.
An unused function may contain effects and can still be removed if it cannot run.
Do not drop an executed expression just because its result is unused.
Active data and element segments can modify imported storage or trap during instantiation.
Preserve them unless their removal is proven unobservable.
Measure binary size and compile time together when extending these rules.

### Development tools

Make command authoring a first-class workflow.
Aim for one declaration per argument and pass checked values directly to ordinary dX functions.
Keep scripts, portable WasmGC commands and native launchers consistent.
Extend command declarations with typed defaults and more shell adapters.
Keep help, validation and completion in sync by deriving them from the same data.
Evaluate ergonomics by migrating real tools and checking how much manual parsing remains.

Use the compiler reader as the shared source of syntax and ranges for structural tools.
Prefer small, composable dX scripts when the necessary library and host capabilities exist.
Keep the selection and editing rules independent of filesystem access.
Evolve the selector language toward reusable dX transformations as common edits establish a need.
Measure repeated use on the standard library.
Keep previews, exact original source outside edited ranges and regression tests for rejected edits.

### Data modules

The [built-in mappers](compiler/content.dx) expose [JSON settings](docs/spec/data-imports.md) and [CSV columns](docs/spec/csv-imports.md) through typed declarations with source ranges.
Keep the mapping read-only and require an explicit import or a named data file as the entry.
Check diagnostics, incremental queries, dependency tracking and tree shaking before adding another format.
Keep the mapper interface internal while these formats establish the requirements.

Use lazy child adapters for hierarchical data and explicit identity for graphs.
Keep application metadata, persistence and policy outside the traversal primitives.
Model shared parents, references and cycles without copying entire subtrees.
For example, a hierarchical knowledge store could keep its records in typed tables and index relationships by stable IDs.
Prefer read-only file adapters until a format has a reliable mapping from view positions back to source.
Measure the effect on recurring repository tasks before adding query syntax.

Keep small, human-maintained tables in importable dX modules when typed columns and reusable views help.
Use an immutable row struct, literal constructors, a fresh iterator per query and pure functions for filtering and projection.
Put reporting and persistence in thin commands.
Support source inspection and patch previews without evaluating code.
Use the compiler to check types and compiled views to compute values.
Keep external CSV and JSON interchangeable at the boundaries where practical.
Explore schema-driven import and export when another dataset needs them.

### Protocols and host access

See [protocols and host access](docs/spec/protocols.md) for grants, message framing and runtime adapters.

## Milestones

Development velocity is a project-wide goal alongside WebAssembly coverage, type soundness and WasmGC runtime quality.
Spend time early on improvements that shorten a recurring edit–check–run cycle.
Measure representative changes before and after, prioritizing time to the first useful failure and time to a verified milestone.
Use the same behavioral assertions for focused runs and full conformance.
Batch related changes for the broad run and retain negative cases, cross-module checks and executable round trips.

The [milestone table](docs/spec/milestones.md) describes how to check progress in each area.

## Organization and website

See [organization and website](docs/spec/organization.md) for repository ownership, releases and the planned package layout.

## Self-hosting

The dX compiler can rebuild its [standalone command and in-memory compiler](compiler/lookup.dx).

Keep compiler sources compatible with the supported seed until a replacement passes the [bootstrap checks](docs/spec/self-checks.md).

Follow the [bootstrap procedure](docs/spec/self-checks.md) for the first build and [release checks](docs/spec/bootstrap.md) before publishing.
The [compiler entry points](docs/spec/self-entry.md) describe the standalone queries, source loader and test discovery.
The [reader and declaration index](docs/spec/representation.md) connect source forms to checked definitions.

# Compiler pipeline coverage

[Specification](../../spec.md) · [Testing and verification](index.md#testing-and-verification) · [Glossary](../glossary.md)

Use [`tests/changed.sh`](tests.md#native-test-discovery) for regular dX tests, including transitive library changes.
Run `tests/commands.sh --list` for the [ordered command inventory](../../tests/command-groups.txt) or add `--native` to include host checks.
The native list adds the component, process, terminal input, TCP and listener checks on all supported platforms.
Only Linux amd64 includes the resident checker, evaluator terminal, checkout host, test host and restricted linker groups.
Both listings and full change previews run without Node or a compiler seed.

Use [Native command checks](../../.github/workflows/command-checks.yml) for a focused run on a Linux ARM64 or Apple Silicon host.
Select `native` to install the pinned Wasmtime C API for the job and build the command host.
For example, `service` checks the offline catalog by default and adds real TCP, HTTP and WebSocket clients with `native` selected.
Use `tests/commands.sh --scripts --list` to see all groups registered as `script`.
On Linux amd64 with the build and test hosts installed, run `tests/commands.sh --scripts --native --timings` to check them together.
The runner puts a failing `node` command first on `PATH` before preparing the compiler and reports even an ignored invocation.
Use `--jobs N` to limit concurrency or `--compiler FILE.wasm` to reuse a specific compiler.
Use `--scripts` separately from `--changed` and named groups.
Keep `tests/commands.sh --native --timings` for full integration, including groups that still require Node.
For edits to [command scripts](../../tests/command-groups.txt), preview the selected groups with `tests/commands.sh --list --changed` or run them with `tests/commands.sh --changed`.
Put options such as `--native` or `--compiler FILE.wasm` before `--changed` and an optional base commit after it.
The [command input list](../../tests/command-inputs.txt) maps an exact repository path to the groups that use it.
For a standalone Node or WASI test, list the entry point only after verifying that no other group imports or runs it.
For example, editing `tests/dx-test.mjs` selects `dx-test`.
The launcher sends the entire selection to the mixed runner once if it includes such a group.
Outside the [VS Code extension](../../plugins/vscode/README.md#build-from-source), unlisted JavaScript files still select the full suite.
Run `npm test` in `plugins/vscode` for editor changes.
The command selector still checks the extension guide with `guide-examples` and the installable dX skill with `guide-examples` and `offline-help`.
Deleting a listed input still requires the full command suite.
An edit to `verify/help.dx` selects `offline-help` so expected output changes can be checked independently.
Edits to `verify/array-law.dx` select `array-law` and edits to `verify/option-law.dx` select `list-law`.
For example, editing `support/vendor/analysis/combined.dx` selects `lint` for the analysis tests and release examples.
Editing `tests/fixtures/cli/number-lines.dx` selects `lines`.
The runner schedules each group once even when several paths match.
Run `tests/commands.sh type-query` to compare [resident type and definition queries](../../tests/commands/type-query.sh) with [expected positions](../../tests/fixtures/type-query.dx) across entry and dependency edits.
The group runs the standalone compiler through Wasmtime and compares the initial project probes with the embedded hosts when installed.
For example, `examples/shared/csv-input.dx` selects `formats`, `csv-json` and `packaging`.
The projection in `examples/json-csv.dx` also serves `locate` and `size`.
Run `tests/commands.sh offline-help completion packaging` to exercise the help catalog, Bash completions and packaged command output without Node.
Add `--native` to include the native executable in the packaging check.
Run `tests/commands.sh directory environment` to check directory listings and WASI argument and environment reads without Node.
The [empty vector checks](../../tests/fixtures/environment/empty.wast) supply zero or one entry for each vector and trap if the program tries to read data for an empty vector.
Run [`tests/commands.sh dusk`](../../tests/commands/dusk.sh) to [record the same route with two pilots](../../examples/README.md#record-a-ferry-voyage) and replay their decisions without either pilot.
Pair it with `frame-page` to compare every tick with the [offline game's browser host](../../host/README.md#play-dusk-ferry).
For the [standalone applications](https://github.com/dialect-x/app#check-a-change), run `bash tests/check.sh` in their own checkout.
That suite exercises command diagnostics, JSON directory writes, stream codecs and independent host comparisons.
Run [`tests/commands.sh proposals`](../../tests/commands/proposals.sh) without Node to check continuations, custom page sizes and wide arithmetic.
Wasmtime 48 runs the continuation examples on x86-64.
On ARM64 the group compares one-shot and resident builds, validates the Wasm with stack switching enabled and checks that `dx run` reports disabled stack switching.
Custom page sizes and wide arithmetic run on both architectures.
Add `--native` to check native builds and the expected stack switching diagnostic.
Use [`bash tests/commands/descriptors.sh --check`](../../tests/commands/descriptors.sh) for exact reference and custom descriptor validation with `wasm-tools`.
The full `descriptors` group also checks linking, execution and diagnostics with Node.
Run `tests/commands.sh script-runner` to check that each listed example or command fixture includes all shell groups and browser tests that use its literal path.
Check indirect imports separately before adding a shared module.
Keep shared files out of this list unless the mapped groups cover all their command checks.
The command runner includes staged, unstaged and untracked paths.
It skips the project and example overviews, specification, agent instructions and Markdown under docs and skills unless the input list names the file.
For example, editing the [generic method guide](../guide/method-effects.md) selects `packed-view` because that group runs the guide's example.
Deleting a listed guide selects the full suite, just like deleting any other listed input.
Use [the packaging group](../../tests/commands/packaging.sh) for the built-in commands and editable copies.
Adding a script group selects `script-runner` and the new group.
Use a unique name and a regular file directly under `tests/commands/`, as in `all motion script tests/commands/motion.sh`.
The optional flag can be `--compiler`, `--native` or `--check`.
Adding a fixture under `tests/fixtures/` or a shell helper directly under `tests/commands/` to the input inventory selects `script-runner` and every newly listed consumer.
The same applies to `.dx` and `.test.dx` files directly under `examples/`, `examples/shared/` and `verify/`.
An example library with a `lib.dx` in the base revision can also register files directly under `examples/NAME/` and contracts under `examples/NAME/wit/`.
An existing library in `support/` or `support/vendor/NAME/` can register its direct source and test files.
The support guide can register the groups that check its examples.
A mapping for a support manifest still selects the full suite.
List every consumer, including any browser group registered with `node --test`.
A listed file under `host/` or `support/vendor/` can select the same browser group.
A new library or a linked directory still needs integration.
For example, when extracting a shared JSON reader, include the groups that run every application importing it.
You can insert consumers into an existing mapping for any of these inputs.
If the file itself changes, the runner selects all its consumers.
Run `tests/commands.sh --native --list --changed` to include the native Bash groups for changed scripts, fixtures and examples.
The [example catalog](../../tools/examples.txt) and its [copy script](../../tools/example.sh) also select the terminal checks.
Changing the [tasks example](../guide/scripts.md#run-project-tasks) selects both `packaging` and `terminal-input` with `--native`.
The [terminal tests](../../tests/terminal-input.sh) exercise live editing, 500 immediate interrupts, restoration of modes and foreground group, independent stdin and grant changes between cached runs.
The [job tests](../../tests/job-control.sh) check suspension, resumption, collection while editing and cleanup after injected launch failures.
Changing either pipeline fixture selects `process-host` with `--native` and prints a reminder when the native checks are disabled.
For example, adding a group to the `binary.sh` mapping selects that group and `script-runner`.
Editing `binary.sh` also selects every existing group that embeds Wasm in a WAST script.
You can add groups and mappings together and the runner schedules each affected group once.
You can also move a consumer between fixture or helper rows while keeping the other consumers in order.
Each removal needs a separate addition of the same group on another row.
For example, moving `select-directory` from `edit-fixture.sh` to `query-fixture.sh` selects `script-runner` and `select-directory` even if the helpers are unchanged.
Keep all earlier rows in their original order and only add or only remove consumers within each row.
An unmatched removal, a replaced or reordered consumer list or a missing or duplicate row selects the full command suite.
Adding a mapping for another kind of input also selects the full suite.
A deleted script or any other unrecognized input also selects the full command suite.
Executing the full suite still requires Node.
Keep full integration checks for shared changes.

Run `tests/run-wasm.sh --shared` for every `module` group in the [Wasm inventory](../../tests/wasm-groups.txt) without Node.
When multiple groups use the same compiler selection, the [group runner](../../tests/wasm/group.sh) shares completed builds of the adapter driver, recovery command and batch unpacker within that run.
Each worker uses a private copy.
With `flock`, only one worker builds a given helper.
Without it, concurrent workers can start the same build, but each publishes a complete module by atomic rename.
Use `--shared --list` to validate the selection before building a compiler.
Both `--shared --compiler FILE.wasm` and `--shared --adapter FILE.wasm` use the same groups in inventory order.
Append `--jobs N` to limit concurrency.
A missing entry point, duplicate group or empty selection fails before any group starts.
The [group runner](../../tests/wasm/group.sh) builds the [adapter driver](../../tests/wasm/adapter.dx) with `lib/dx.wasm`.
The [release workflow](../../.github/workflows/compiler-release.yml) keeps both outputs from one bootstrap for this check.

Use `compile_batch` in the [group runner](../../tests/wasm/group.sh) for independent sources that use the same standard library.
Pass entry names without extensions, as in [the closure fixtures](../../tests/wasm/closures/run.sh).
The adapter receives all standard modules in one request and the command compiler writes a stream of framed modules.
Compare each generated Wasm file with its isolated build before switching a group.
Keep a separate `compile_provider` call when checking a fresh command against a resident one.

Run `tests/run-wasm.sh --exports` to check the command builds of shared fixtures without Node.
Use `--exports --list` to print the registered command names or `--exports --compiler FILE.wasm --jobs N` to reuse a build with a worker limit.
The optional third column on a `module` row names its command check.
Use either column directly with the command compiler, for example `tests/run-wasm.sh literal-arrays literal-array-command`.
Both groups check runtime behavior through linked dX clients and Wasm trap assertions.
The command group also compares stripped binaries for discarded expressions, constant reads and unused imports.
Command names and group names must be unique across the inventory.
The `tests/commands.sh command-exports` group runs the same inventory as `tests/run-wasm.sh --exports` without Node.
Use `tests/commands.sh --jobs 1 command-exports` to serialize the command fixtures for troubleshooting.
For a single migrated check use its command name directly through `tests/run-wasm.sh`.

Run `tests/run-wasm.sh --changed` for edits inside `tests/wasm/GROUP/`.
Use `tests/run-wasm.sh --list --changed` to preview the same selection without building a compiler or running a test.
The preview prints one group per line and nothing for an empty selection.
A broad change prints `@full` or, with `--adapter FILE.wasm` before `--list`, `@runtime`.
These markers identify suites that include checks beyond the focused group inventory.
The runner compares the working tree with `HEAD`, adds untracked fixtures and runs each affected group once.
With the command compiler, an edit to `tests/wasm/scalar-memory/check.dx` selects both `scalar-memory` and `scalar-command`.
With `--adapter FILE.wasm` the same edit selects only `scalar-memory`.
Pass a base commit after `--changed` to include committed work.
A move between groups selects both, even if Git would report a rename.
For example, changing `tests/wasm/cli-recovery-input/run.sh` alongside a fixture under `tests/wasm/cli-indirect-recovery/` selects both groups from the [Wasm inventory](../../tests/wasm-groups.txt).
A shared helper such as `tests/focused.mjs` still triggers the full suite.
Edits under `plugins/vscode` and `plugins/dx-language` select Wasm groups only through the [fixture input list](../../tests/wasm/inputs.txt).
The same change can still select other groups through files outside those directories.

The [mixed runner](../../tests/focused.mjs) reserves up to three workers for `wasm-interface`.
When there are too few slots to run the reader and driver pools together, it gives the independent drivers the full job limit once the readers finish.
With `--jobs 1` it still runs the selected groups serially.

Run `tests/run-wasm.sh cli-recovery-pipeline` to check the [launcher pipelines](../../tests/wasm/cli-recovery-pipeline/run.sh) and [custom descriptor options](../../tests/wasm/cli-recovery-pipeline/casts.sh) without Node.
A dX group needs both `check.dx` and `run.sh` so edits to its build steps and assertions select the same checks.
The runner also selects every consumer of a [shared fixture](../../tests/wasm/inputs.txt).
Editing `tests/wasm/recovery.sh` selects all groups that use the shared recovery helper.
For example, editing `tests/wasm/wasi.wast` selects `directory`, `scoped-file` and `stdin`.
An edit to the input list itself, an unknown path or a missing entry point selects the full Wasm suite or the full runtime suite with `--adapter`.
Changes confined to the main guides, specification, skill Markdown or documentation pages do not start a compiler.
Use the ordinary full command for integration.

The [field tests](../../tests/fields.test.dx) check evaluation order and the [pipeline tests](../../compiler/pipeline.test.dx) compare implicit array defaults with explicit initializers.
The [session checks](../../tests/check-session.mjs) track inferred types across edits to an imported declaration whose alias reverses type parameters.
The [array checks](../../tests/wasm/arrays/link-check.dx) exercise captured closures across module boundaries.
The [reference array matrix](../../tests/wasm/arrays/matrix.dx) checks casts, type tests and patterns for every pair of 20 element types in independently compiled modules.

Run `tests/run-wasm.sh element-segments element-segment-command` to check the [element section reader](../../tests/wasm/element-segments/reader.dx) as a module and a command.
The [driver](../../tests/wasm/element-segments/check.dx) compares ordered events for all eight flag encodings, empty sections and an [assembled table](../../tests/wasm/element-segments/table.wat).
Malformed inputs must report one error with the expected byte offset.

Run `tests/run-wasm.sh type-sections type-section-command` for the [type section reader](../../tests/wasm/type-sections/reader.dx) and its command exports.
The [driver](../../tests/wasm/type-sections/check.dx) checks every callback in a 20,000-type recursion group, both directions of descriptor links and the exact offsets of malformed headers.
The [host checks](../../tests/wasm/type-sections/run.sh) validate [custom descriptors](../../tests/wasm/type-sections/descriptors.wat), reject a descriptor on an array and execute a function whose type follows a recursive group.

Run `tests/run-wasm.sh import-sections import-section-command` for the [import section driver](../../tests/wasm/import-sections/check.dx).
The [reader](../../tests/wasm/section-reader.dx) reports module and field names one UTF-16 unit at a time before reporting each descriptor.
The [recorder](../../tests/wasm/section-recorder.dx) checks every callback and both words of each memory limit for all 16 flag combinations.
Each malformed payload ends immediately before a custom section and must report the exact error and byte offset without emitting an import.
The [compact import checks](../../tests/wasm/import-sections/compact.dx) compare the same six imports in [grouped](../../tests/wasm/import-sections/compact.wat) and [expanded](../../tests/wasm/expanded-imports.wat) form.
The group reader must preserve empty groups and shared type indices and [return exactly one](../../tests/wasm/import-sections/group-status.wat) on success.
The expansion check compares every name and descriptor in a group of 12,000 fields.
The [reference type checks](../../tests/wasm/import-sections/reference.dx) cover the short and padded encodings of abstract heap types and all 256 possible final bytes of a five-byte signed 33-bit value.
They distinguish a type index with its high bit set from a negative heap type, overflow and an unterminated encoding.
The [descriptor checks](../../tests/wasm/import-sections/descriptor.dx) include exact functions, tags, vector globals and 12,000 consecutive function indices.
The [heap checks](../../tests/wasm/import-sections/small-heap.dx) expand 8,192 ordinary imports in 3,584 KiB and locate 8,192 names sharing a descriptor in 1,024 KiB.
Each check runs with collection disabled in a fresh instance.
See the [import measurements](../../bench/workloads.md#wasm-imports) for a comparison with the previous reader.
The [V8 checks](../../tests/wasm-sections.mjs) still link 32-bit, shared and 64-bit memories and reject a 32-bit memory for a 64-bit import.
They also link imported tables and globals and compare the expanded imports with `WebAssembly.Module.imports`.

Run `tests/run-wasm.sh export-sections export-section-command` for [export names, kinds and unsigned indices](../../tests/wasm/export-sections/check.dx).
The [re-export fixture](../../tests/wasm/reexport-kinds.wat) exposes all five external kinds and includes an empty name, a zero byte, a supplementary character and a leading byte order mark.
V8 compares the same fixture with `WebAssembly.Module.exports`.
The dX driver checks every name and index in a separate section of 12,000 functions.
The [fixed heap fixture](../../tests/wasm/export-sections/small-heap.dx) checks 12,000 distinct three-letter names and their function indices in 3,072 KiB.

Run `tests/run-wasm.sh section-layout section-layout-command` for [header and section framing](../../tests/wasm/section-layout/check.dx).
Each header byte is damaged in turn at every length that includes it.
The driver checks the order of all standard sections and verifies every offset in a run of 12,000 custom sections.
The [fixed heap fixture](../../tests/wasm/section-layout/small-heap.dx) verifies all 12,000 header and payload offsets in 1,024 KiB.
Both [heap measurements](../../bench/workloads.md#wasm-exports-and-sections) use a fresh instance with collection disabled.
The [runner](../../tests/wasm/section-driver.sh) stages the [inspection module](../../tests/wasm/section-inspection.dx) beside the selected driver for import, export and layout checks.

Run `tests/run-wasm.sh arithmetic wide wide-recovery` to check module operators and the two-word operations.
The [operator checks](../../tests/wasm/arithmetic/check.dx) cover qualified calls, local shadows, private operators and forward references.
The [recovery driver](../../tests/wasm/wide-recovery/check.dx) compares both result words with portable arithmetic and checks that dropping one word still evaluates each operand in order.
The [host counter](../../tests/wasm/wide-recovery/run.sh) checks that each two-word read calls its provider exactly once and that instantiation makes no call.

Run `tests/run-wasm.sh startup start-recovery` to compare [start functions](../../tests/wasm/start-recovery/run.sh) before and after recovery.
Each instance must call the host exactly once or update its own [mutable counter](../../tests/wasm/start-recovery/shared.dx).
Calling the initializer directly updates the same counter and a second recovery preserves the module bytes.
The `wasm-interface` group includes `wide-recovery`, `start-recovery` and `frequency-recovery`.

Run `tests/run-wasm.sh frequency-recovery` to check conditional and loop frequencies before and after recovery.
The [hint reader](../../tests/wasm/frequency-recovery/hint.dx) follows each recorded offset to its opcode and rejects duplicate and reversed sites even when the opcode matches.
The [driver](../../tests/wasm/frequency-recovery/check.dx) compares branch directions with frequencies and verifies that annotations preserve the loop code.
The [reference checks](../../tests/wasm/frequency-recovery/reference.wast) exercise null, equal and distinct operands.

The same group checks [indirect calls](../../tests/wasm/frequency-recovery/call.dx), target renumbering and prediction records with invalid indices or weights.
The [padded module](../../tests/wasm/padded-table.wat) forces two-byte type and table indices.
Wasmtime 48 limits a module to 100 tables, so it runs the recovered version with a single table.
The focused group also runs the original 131-table module when `wasm-opt` provides `--fuzz-exec-before`.
The `wasm-interface` group always runs that original module on V8.

The [metadata checks](../../tests/wasm/frequency-recovery/metadata.dx) compare the encoded targets of direct calls before and after selection reduces 130 imports to one.
They check the priority payloads, compare the recovered source for nine malformed priority records with a plain module and match branch directions against the disassembly.
An invalid frequency must leave a valid direction intact and an invalid direction must leave a valid frequency intact.

The [reachability checks](../../tests/commands/command-references.sh) verify that pure standard modules introduce no host imports and that importing the whole library leaves the empty command unchanged.
The [diagnostic tests](../../compiler/diagnostic.test.dx) cover imported trait signatures, overridden defaults, array literals and named arguments.
The [pipeline tests](../../compiler/pipeline.test.dx) compare inferred and explicit array layouts and verify that ordinary builds omit named tests.
The [argument tests](../../tests/discards.test.dx) check evaluation order across skipped defaults.
Run `tests/run-wasm.sh args` to check [optional calls](../../tests/wasm/args/provider.dx), parser diagnostics and completions across Wasm modules without Node.
The [argument driver](../../tests/wasm/args/check.dx) generates insertions, deletions, replacements and transpositions at every position in a long option.

The [pipeline tests](../../compiler/pipeline.test.dx) compare imported record shorthand with explicit option constructors and default values in both modules and commands.
The [diagnostic tests](../../compiler/diagnostic.test.dx) check field locations, partial type inference, opaque records and names visible in each failing file.
The [session tests](../../tests/check-session.mjs) compare fresh and resident checks after changes to generic bounds and unused bodies.
The [source map tests](../../tests/fixtures/source-map/check.dx) follow nested named arguments in evaluation order across two specializations of an imported function.
Run `tests/commands.sh --compiler FILE.wasm source-map` to compare the emitted map with an independent [instruction listing](../../tests/fixtures/source-map/listing.dx) and execute the [mapped modules](../../tests/fixtures/source-map/invoke.wast).
Add `arithmetic-map` to check the [arithmetic and memory operations](../../tests/fixtures/source-map/arithmetic.dx) against actual trap frames.
This group runs successful calls and independent conversion instructions in WAST and collects a separate backtrace for each trapping call to a dX export.
The [reference wrapper](../../tests/fixtures/source-map/narrow.wat) passes a boxed integer and a null to the same exported cast.

The [pipeline tests](../../compiler/pipeline.test.dx) check unused generic bodies in dependencies and distinguish implicit entry exports from explicit reexports.
The [Wasm tests](../../tests/standalone/wasm.test.dx) distinguish an empty recovery request from an unknown export.
Run `tests/commands.sh recover-format` to compare [text and binary recovery](../../tests/commands/recover-format.sh) without Node.
The group checks the exact formatting of both export selections and executes the original and rebuilt modules, including a quoted export containing binding syntax.
The [link tests](../../tests/wasm/link/result/run.sh) verify import order and function identity across aliases of a multi-result host function.

The [program tests](../../compiler/program.test.dx) check missing reference patterns, cast eligibility through nested callbacks and opacity after narrowing.
The [reference tests](../../tests/standalone/reference.test.dx) distinguish generic applications even without payloads.
The [link tests](../../tests/wasm/link/cast/run.sh) exercise recursive callback signatures, nullable i31 imports and direct host references across independently compiled modules.

The [specialization tests](../../tests/standalone/specialization.test.dx) exercise packed methods returning `Self` and default methods returning a fixed record type.
The [diagnostic tests](../../compiler/diagnostic.test.dx) check trait object visibility, inherited requirements and distinct packed types with identical methods.
Run `tests/run-wasm.sh trait-objects` to check [packed dispatch](../../tests/wasm/trait-objects/check.dx), receiver evaluation order and private exports without Node.
The [diamond fixture](../../tests/wasm/trait-objects/diamond/main.dx) mutates a shared receiver and reads it through both inherited methods.

The [continuation checks](../../tests/signatures.mjs) exercise partial binding, imported tags, aliased reply types and native reply destructuring.
Run `tests/commands.sh continuations-emission` to validate the generated modules and check their return values and traps.
When ARM64 Wasmtime reports that its compiler lacks stack switching, the runner cross-compiles those modules for x86-64 and reports how many went unexecuted.
Run the same group on x86-64 for execution coverage.
The [program tests](../../compiler/program.test.dx) distinguish exception payloads from suspension replies and check switch signatures, handler scope and wide arithmetic operands.

The [import tests](../../tests/standalone/import.test.dx) exercise qualified short-circuit operators and indexed conversions through aliased iterators.
Run `tests/run-wasm.sh iterators` to check [shared cursors](../../tests/wasm/iterators/check.dx), queue identity and callback order across Wasm modules without Node.
The [vector trap checks](../../tests/wasm/iterators/vector.wast) reuse the same vector after each rejected append to detect partial writes.
The [snapshot check](../../tests/wasm/iterators/vector.dx) converts 131,073 consecutive indices with `list/of-vector` and checks their order in a fixed 3,840 KiB heap with collection disabled.
The [alias tests](../../tests/standalone/alias.test.dx) exercise derived operations on opaque keys and reordered generic arguments.
The [CLI diagnostics](../../tests/wasm/cli-diagnostics/names.dx) locate visitor errors in local and imported code.
The [trait diagnostics](../../tests/wasm/cli-diagnostics/traits.dx) trace nested requirements through fields, payloads and handwritten implementations.
The [emission checks](../../tests/signatures.mjs) verify that byte and floating-point loads retain the maximum Memory64 offset and trap on address overflow.

The [pipeline tests](../../compiler/pipeline.test.dx) compare pair parameters with explicit bindings and check packed masks on fresh nested records.
The [aggregate tests](../../tests/wasm/aggregates/run.sh) verify initializer order, traps and delayed reads through shared references.
The [link tests](../../tests/wasm/link/result/check.dx) compare native procedure identities and call two-result entries through table defaults and overrides.
The [program tests](../../compiler/program.test.dx) verify that a reported missing constructor pattern completes its original match.

The [diagnostic suite](../../compiler/diagnostic.test.dx) checks source positions after sequential binding expansion, nested trait requirements, conditional joins and match coverage in imported files.
The [checker session](../../tests/check-session.mjs) exercises aliases, generic inference and iterator errors across revisions.
Use `tests/run-wasm.sh conditional-depth conditional-command` to [nest conditionals](../../tests/wasm/conditional-depth/generate.dx) 2,048 levels deep in either arm and in a predicted condition.
The [command check](../../tests/wasm/conditional-depth/run.sh) replaces one file between resident builds and compares each result with its independently batched binary.
Run `tests/run-wasm.sh branch-hints` to check the [branch hint payload](../../tests/wasm/branch-hints/check.dx) and compare hinted and plain execution.
A return in the condition must leave no prediction metadata.
The [placement check](../../tests/wasm/branch-hints/placement.dx) reads the independent `wasm-tools print` output to verify that each prediction immediately precedes its conditional instruction.

The [pipeline tests](../../compiler/pipeline.test.dx) check command entry validation, shared native unit exports and tail calls that forward two results.
The [program tests](../../compiler/program.test.dx) preserve private implementation bounds when either the trait or receiver is private.
The [lookahead tests](../../tests/lookahead.test.dx) exercise unsigned byte reads, optional elements, signed ranges and typed folds.
The [command checks](../../tests/commands/command-references.sh) verify that a file reader omits rename and unlink imports.

The [diagnostic suite](../../compiler/diagnostic.test.dx) checks opaque enum access, deep call chains, nested constructors and projections.
The [queue tests](../../tests/queue.test.dx) combine persistent updates with iterator selection, scanning and collection.
The [Wasm reader tests](../../tests/standalone/wasm.test.dx) inspect an exported function by name, index and byte offset.
The [pipeline tests](../../compiler/pipeline.test.dx) verify native result types for opaque enums and text.

The [diagnostic tests](../../compiler/diagnostic.test.dx) track callback types through multiple results, exception payloads, nullable slots and array transfers.
The [table tests](../../tests/standalone/table.test.dx) copy native callbacks into nullable arrays and replace them from a passive segment.
The [exception tests](../../tests/standalone/exception.test.dx) invoke a typed callback from a generic handler.
The [session tests](../../tests/check-session.mjs) check vector encapsulation, element bounds and iterator collection through import aliases.

The [pipeline tests](../../compiler/pipeline.test.dx) inspect every reference in a 3,000-link record chain and distinguish cyclic dependencies from finished siblings.
They compare public and private recursive array layouts and check native tail calls.
The [diagnostic tests](../../compiler/diagnostic.test.dx) check relaxed lane selection at every integer width and enforce callback signatures in globals, imports, tables and element segments.

The [pipeline tests](../../compiler/pipeline.test.dx) inspect callback adapter reuse and compare diamond dispatch with a direct ancestor call.
The [diagnostic tests](../../compiler/diagnostic.test.dx) cover nested nullability and generic bounds on references in functions, globals, tables and element segments.
The [specialization tests](../../tests/standalone/specialization.test.dx) resolve generic default methods through the declaring namespace's import alias.
The [session tests](../../tests/check-session.mjs) distinguish equality, hashing and ordering requirements on map keys.
The [map tests](../../tests/map.test.dx) enumerate ordered keys with unordered values.
The [source tests](../../compiler/source.test.dx) verify that a cyclic import graph reads each file once.

The [session tests](../../tests/check-session.mjs) build and run a 10,000-link alias chain, follow a definition in the middle and check edits that introduce and repair a cycle.
They also verify that making a record opaque prevents construction through an unchanged alias in another namespace.
The [alias tests](../../tests/standalone/alias.test.dx) exercise nominal identity, recursive layouts and nested native references.

The [pipeline tests](../../compiler/pipeline.test.dx) decode emitted Wasm to check signature sharing, grouped locals, parameter indices, tail calls and conditional arms.
The [link checks](../../tests/wasm/link/events.dx) exercise arithmetic operand order, host exceptions and boolean normalization in modules and commands.
The [import checker](../../tests/wasm/link/check.dx) checks the original import order and changes only the last repeated name in a copy.
The copy can bind two different host functions so the test can detect a reversed call or export index.

The [pipeline checks](../../compiler/pipeline.test.dx) preserve export diagnostics across position queries and count displayed columns after non-BMP text.
Run `tests/run-wasm.sh export-declarations` to [check export names and diagnostic locations](../../tests/wasm/export-declarations/check.dx) in plain modules.
The `export-errors` companion also checks that rejected commands report the exact location and message without emitting partial Wasm.
The [evaluator](../../tests/launcher.mjs) recovers from out-of-range literals and invalid calls in one session.
The [in-memory checks](../../tests/in-memory.mjs) instantiate empty modules and verify that comment-only input produces identical bytes.

The [reader checks](../../tests/reader-emission.mjs) replay the shared scanner and leaf fixtures through the generated reader.
They compare UTF-16 token spans for valid input, decoded leaf values, binary64 bits and the first diagnostic for malformed input.
The [dX tests](../../tests/reader.test.dx) distinguish unfinished strings from invalid escapes and check the sign of zero.

Use `tests/commands.sh checkout-portable` for [library runs and checks](launcher.md#library-commands) with the checkout seed.
The Linux check counts reader calls, changes a file without advancing its timestamp, adds a stale lock and exercises an unavailable cache.
Run `bash tests/portable-cache.sh DIR` on an unpacked tools directory to check repeated script, library and service commands without Node or GNU checksums.
For services it checks the generated entry, a nested manifest, a vendored dependency and the lockfile.
It also switches between CLI, JSON-RPC and MCP with new arguments and request IDs.
It compares the output, diagnostics and exit status with explicit compilation after changing the source, manifest or saved record.

The [frontend suite](../../tests/frontend.mjs) checks reader diagnostics and symbol lookup across independently emitted modules during clean bootstrap.
It checks all six reader errors, scalar columns at UTF-16 offsets, declaration locations, visibility and invalid names.
The [reader tests](../../tests/reader.test.dx) also cover synthetic collection heads, escaped strings and numeric spellings.

## Batching recovery fixtures

Use the [shared recovery helpers](../../tests/wasm/recovery.sh) for groups that turn Wasm back into dX and compile the result.
Register the group for `tools/batch-recovery.dx` in the [input inventory](../../tests/wasm/inputs.txt).
Use `source "$work/recovery.sh" --batch` for a group that queues requests.
This builds one driver for file batches and individual stdin requests, including failures.
Omit `--batch` for groups that exercise the standalone recovery command directly.

Queue the same input stem, output stem and optional arguments as `recover_source`.
The single-request helpers and `compile_recovered` finish queued work before they start.
Call `recover_queued` before inspecting the output files directly.
The [frequency checks](../../tests/wasm/frequency-recovery/run.sh) use a second batch for sources that depend on the first build.

```bash
queue_recovery module all
queue_recovery module one run
compile_recovered all one
```

The [dX driver](../../tools/batch-recovery.dx) uses the [command's selection rules](../../tools/recover.dx) and creates each output exclusively.
It stops at the first failure and keeps the preceding results.
The driver takes `--files` or `--stdin` before the request so a file or export can have either name.
The [callback fixtures](../../tests/wasm/callback-group-recovery/mixed.sh) mix batched requests with individual failure checks in the same loop.
Run `tests/run-wasm.sh cli-recovery-input frequency-recovery` to check the exact output, diagnostic and file handling.

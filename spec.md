# dX language specification

## Current bootstrap

dX is a statically typed language that compiles S-expressions to WasmGC.
Save [dX source](.claude/skills/dx/references/language/syntax.md) as UTF-8 without a byte order mark.
The [self-hosted compiler](#self-hosting) in `compiler/` builds a standalone command and an [in-memory compiler](docs/guide/embedding.md).
The [bootstrap checks](tests/bootstrap.mjs) rebuild both from the same sources and compare the resulting Wasm bytes.

On a [fresh checkout](docs/guide/compiler.md#bootstrap-the-standalone-compiler) on Linux amd64, Linux ARM64 or Apple Silicon macOS, run `tools/bootstrap.sh` to build and verify both compilers without Node.
The [milestone rehearsals](docs/spec/self-checks.md#release-checks) run on native Linux amd64, Linux ARM64 and Apple Silicon macOS runners.
Run `tools/seed.sh` to install just the checkout reader when `lib/dx.wasm` is absent.
If your checkout uses the v0.25.0 release binary, [update its reader](docs/guide/compiler.md#update-an-existing-checkout) before building the new sources.
With a trusted seed in place, leave `DX_COMPILER` unset so `./dx` rebuilds changed compiler sources.
[Check, run or build a project](docs/guide/compiler.md#select-a-checkout-compiler) and use `--compiler lib/dx.wasm` to compare the result with the installed checkout reader.
Use [`--as-module`](docs/spec/commands.md#checking-a-file-as-a-library-module) with `dx check` or a [source inspection](.claude/skills/dx/references/commands/types.md) to resolve a library source under its import name.
Pass `--stdin-file FILE.dx` to inspect an unsaved revision with the same imports.
With dX v0.20.0 or later, [check several named buffers](docs/spec/commands.md#checking-several-named-buffers) in one `dx check --stdio` session while keeping each library's imports separate.
Use [a checked patch](docs/spec/selector.md) with `--against ENTRY` to check a caller or `--test SUITE.dx` to run tests before writing.
With dX v0.38.0 or later, `dx check .`, `dx run .` and `dx build .` select the [only command](docs/spec/components.md#named-commands) declared by the current project's `lib.dx`.
Use `--target NAME` to choose among several commands.
With `--project` in `dx run --help`, `dx run --project DIR --target NAME` keeps the caller’s working directory and selects `DIR/lib.dx`.
List the [declared targets](docs/spec/documentation.md#project-targets) with `./dx help --targets [DIR]` and enable [Tab completion](docs/guide/installation.md#complete-commands-with-tab) for Bash, Zsh or Fish.
Find a command from a flag with [`./dx help --commands --watch`](docs/spec/documentation.md) and add `--sexp` before `--commands` to query its usage lines.
Check the [installation](docs/guide/installation.md#check-the-installation) with `./dx doctor` before building a project.
Use `./dx test --filter TEXT FILE` for a focused test and `./dx test` for discovery.
Use [`dx test --as-module FILE.dx`](docs/spec/tests.md#unsaved-native-tests) for tests inside a library module that needs its import name.
Send [`results`](.claude/skills/dx/references/commands/tests.md#test-sessions) to `dx test --stdio FILE.dx` to distinguish a failed assertion from a trap, a compilation error or an empty selection.
Run unsaved tests with `./dx test -` or give them a library path with `./dx test --workspace . --stdin-file FILE.test.dx`.
Both commands include marked `@example` tests in the dX source.
Use [definition, references or project rename](docs/spec/positions.md) directly on a call inside a marked example.
With [v0.51.0](releases/v0.51.0.md), [rename a named parameter](docs/guide/inspection.md#rename-a-named-parameter) from its declaration, a body read or a call label.
Review the labels, checked examples and parameter tags with `dx rename --review` before applying the changes.
On Linux amd64, a checkout can [run these examples](docs/spec/tests.md#unsaved-native-tests) and [start test sessions](docs/spec/tests.md#resident-test-execution) through Wasmtime while its native tools are out of date.
On Linux amd64, Linux ARM64 and Apple Silicon macOS, use the [Wasmtime C SDK](docs/guide/scripts.md#native-build-tools) to build native executables or run source scripts with a directory grant.
The same hosts support [loopback clients and servers](docs/spec/network.md#loopback-tcp) with independent grants for each direction.
Use [`http/exchange`](.claude/skills/dx/references/standard-library/http.md#http-responses) with a loopback client or an in-memory transport to handle a single HTTP request and response.
Copy the [change feed](docs/guide/rpc.md#relay-file-changes-to-local-workers) with `dx example service relay` to try acknowledged deliveries and cancellation.
The [JSON-RPC and HTTP servers](docs/guide/rpc.md#connect-over-tcp) keep accepting connections after a peer timeout or disconnect while slots remain.
On ARM64, native builds and [provider composition](docs/spec/providers.md#composing-a-guest) require v0.15.0 or a current checkout.
With that SDK, v0.16.0 and later can [run, capture and measure child processes](docs/guide/cli.md#run-a-child-process) on Linux ARM64 and Apple Silicon macOS.
Run `bash tools/build-host.sh` on either ARM64 system to [reuse the embedded runner](docs/guide/scripts.md#native-build-tools) across invocations.
Use [`process/capture-with-timeout`](.claude/skills/dx/references/commands/processes.md#limiting-a-childs-lifetime) to bound launch, output and completion on all three hosts.
Interactive child sessions require Linux.

If two Wasm modules exchange compiled `glob/T` patterns, rebuild both when [upgrading from v0.16.0](docs/guide/installation.md#upgrading-from-v0160).
When [upgrading from v0.15.0](docs/guide/installation.md#upgrading-from-v0150), restart open sessions and update local paths into the former `pkg/` directory.
When upgrading from v0.14.0, [rebuild both Wasm modules](verify/abi.md#opaque-records-across-upgrades) if they exchange `glob/T` or `semver/T`.

The [type system](.claude/skills/dx/references/types.md) supports generic functions, traits, typed callbacks and pattern matching.
The [effect checker](#typed-effects) follows host calls through known callbacks and checks explicit bounds.
General row unification and quantification remain planned.
[Host grants](.claude/skills/dx/references/commands/grants.md) control access at runtime.

Find reusable libraries in [the package registry](https://github.com/dialect-x/pkg) or [list any checkout](docs/spec/dependencies.md#discovering-packages) with `dx deps --registry DIR`.
Use `dx deps --registry --subject NAME DIR` to [browse by subject](docs/spec/dependencies.md#finding-a-package-by-subject) and keep the same directory in each Git pin.
Use `dx deps --registry --pin-group PACKAGE DIR` to [find packages to pin together](docs/spec/dependencies.md#finding-packages-to-pin-together) through local dependencies.
With dX v0.20.0 or later, [compare direct pins, editable paths and repository grants](docs/spec/dependencies.md#comparing-root-fetch-plans) before downloading anything with `dx fetch --plan --compare FILE [DIR]`.
Use `dx fetch --print-lock` to [prepare a candidate](docs/spec/dependencies.md#preparing-a-candidate-lock) and `dx deps --compare-lock BASE --candidate FILE` to verify it without replacing `dx.lock`.
After review, `dx fetch --accept-lock FILE` [rechecks and installs the reviewed lock](docs/spec/dependencies.md#accepting-a-reviewed-lock) offline.
Use `dx deps --compare-lock FILE [DIR]` to [review changed Git pins and nickname bindings](docs/spec/dependencies.md#comparing-git-locks) against an earlier lock offline.
With v0.20.0 or later, add `--observe-at TIME` to record changed Git pins or `--min-age 48h --as-of TIME --observations FILE` to [check how long the consumer has known each one](docs/spec/dependencies.md#checking-the-age-of-git-pins).
Use `dx fetch --locked --export SNAPSHOTS [DIR]` to [export the verified packages](docs/spec/dependencies.md#exporting-reviewed-snapshots) to a new directory.
With dX v0.21.0 or later, add `--since-lock FILE` after the export destination to [send only new snapshots](docs/guide/package-updates.md#send-only-new-snapshots) to a project that retained an earlier lock and cache.
Use `dx fetch --locked --from SNAPSHOTS [DIR]` to [restore missing packages](docs/guide/package-updates.md#restore-from-another-project) offline.
With dX v0.22.0 or later, [plan a shared transfer](docs/spec/dependencies.md#planning-a-snapshot-transfer) with `dx fetch --locked --plan DIR...` and export those snapshots once.
[Restore a clean project](docs/guide/package-updates.md#start-a-new-project-from-both-transfers) with `--locked --from ORIGINAL --from UPDATE` and build it after removing both transfers.
The compiler tools and examples use [pinned offline copies](support/README.md#offline-packages).
The [standard library](.claude/skills/dx/references/standard-library.md) lives in `std/` and the [offline examples](examples/README.md) exercise it in scripts, services and embedded extensions.
Use [structural editing](.claude/skills/dx/references/commands/select.md) to query and patch source or [Wasm recovery](.claude/skills/dx/references/commands/wasm.md) to inspect a compiled module.
Use the [documentation index](docs/index.md) to find a guide and the [glossary](docs/glossary.md) to locate an implementation by term.
The [bootstrap details](#bootstrap-details), [implementation notes](#implementation-notes) and [milestones](#milestones) describe coverage and remaining work.

The [seed file](tools/seed.txt) names the published compiler and its SHA-256 digest.
On a fresh checkout, [install that compiler](tools/seed.sh) before rebuilding from source.
The [external project checks](tests/release.sh) run an extensionless script through the installed launcher, including a spaced argument and a literal `--help`.
Keep the [milestone workflow](.github/workflows/compiler-release.yml) as the gate for a tagged release.
The [release roadmap](docs/spec/milestones.md#release-roadmap) links each version to its GitHub milestone and verification requirements.

The Node-free bootstrap builds the driver and evaluation helpers in one compiler invocation.
If an existing checkout has recursive evaluation helpers from before labeled rows, rebuild both with `./dx build tools/eval-tree.dx -o lib/eval-tree.wasm` and `./dx build tools/eval-tree-array.dx -o lib/eval-tree-array.wasm`.
The [batch decoder](tools/unpack-builds.dx) checks each signed length and Wasm section layout before the bootstrap publishes the directory.

The [historical v0.4.0 release](https://github.com/dialect-x/dx/releases/tag/v0.4.0) and [v0.5.0 prerelease](https://github.com/dialect-x/dx/releases/tag/v0.5.0) preserve their Linux-tested files and list the known limitations.
The [v0.5.1 maintenance release](docs/spec/milestones.md#v051-release-milestone) fixes test discovery on Apple Silicon macOS and interrupt handling in the Linux evaluator.
The [v0.6.0 milestone](docs/spec/milestones.md#v060-release-milestone) covers generated component adapters and WASI 0.3 streams.
See [installation and upgrades](docs/guide/installation.md) for the managed toolchain.

The [versioned installer](releases/v0.13.0.md) and `dx upgrade` share release selection, saved digests and local archives.
Use [`dx upgrade --check`](docs/guide/installation.md#check-for-a-different-release) to compare digests without switching.
The next plain `dx upgrade` follows the latest release.

In a current checkout, run `./dx` in a terminal for the [interactive evaluator](.claude/skills/dx/references/commands/evaluate.md) or `./dx --help` for [command help](docs/spec/launcher.md).
Use `dx --version` to identify the installed toolchain and `tools/bootstrap.sh --check-package dx-tools` to [reproduce an extracted release](docs/guide/compiler.md#reproduce-a-downloaded-toolchain).
On Apple Silicon, rerun the [quick installer](README.md#quick-install) once to upgrade from an earlier release without Node.
Apple Silicon macOS and Linux ARM64 can run [timed scripts](.claude/skills/dx/references/commands/grants.md#monotonic-clock) such as `./dx run --allow-clock bench/prefix.dx` through Wasmtime.

For compiler development, see [resident sessions](docs/spec/sessions.md), [the launcher](docs/spec/launcher.md) and [native tests](docs/spec/tests.md#native-focused-tests).
The [specification index](docs/spec/index.md) links to the detailed rules for each command and language feature.

Use `./dx test --markdown .claude/skills/dx/references` to [run nested guide examples](.claude/skills/dx/references/commands/tests.md#testing-markdown).
Pipe a draft page to `./dx test --stdin-file guide.md` to check it without saving.
Use [command/validate](.claude/skills/dx/references/commands/supplied-arguments.md#validate-combinations) to report invalid combinations before running a command.
If a [text report](.claude/skills/dx/references/commands/targets.md) cannot finish writing, `cli/print` and `cli/println` report the WASI error on stderr and exit with status 1.
Typed fields now use a single decoder and [report validation errors](bench/size.md#typed-command-decoders) at the command or subcommand boundary.
The [CSV column filter](examples/csv-columns.dx) checks for exactly one of `--column` and `--name` before reading stdin.
The [decimal filter](tests/fixtures/cli/in-range.dx) builds a predicate from ordered bounds and the [JSON formatter](https://github.com/dialect-x/app/blob/main/app/format-json.dx) selects one mode before scanning files.
The [JSON Lines filter](https://github.com/dialect-x/app/blob/main/app/json-field.dx) accepts `--default JSON` to replace missing fields or paths without changing explicit nulls.
Use `--pointer` with [json-csv](examples/json-csv.dx) to select [nested values](docs/guide/filters.md#stream-json-lines-and-csv) and `--missing TEXT` to fill absent cells.
Convert [CSV to JSON Lines](docs/guide/filters.md#convert-csv-to-json-lines) with `./dx run examples/csv-json.dx` or supply column names for headerless data.
Use `--no-header` for the reverse direction and [command/map](.claude/skills/dx/references/commands/supplied-arguments.md#transform-one-argument) to transform a single parsed argument.
The [iterator guide](.claude/skills/dx/references/standard-library/iterators.md) covers grouping runs, dropping adjacent duplicates, forming pairs and inserting separators.
Use [text/join-iter](.claude/skills/dx/references/standard-library/text.md) to join the remaining fields of a text iterator.
Constant [i32 arrays](bench/size.md#constant-i32-literals) can share passive data while each evaluation creates a fresh mutable array.
Run the [array literal](bench/size.md#constant-byte-literals) and [enum size](bench/enums.md) benchmarks with `bench/byte-size.sh` and `bench/enum-size.sh` without Node.
Compare [generic layout checks](bench/generics.md#generic-layouts) with `bench/generic-layout.sh ADAPTER.wasm ...`.
Run the [prefix benchmark](bench/workloads.md#stored-prefix-lookup) with `./dx run --allow-clock bench/prefix.dx`.
Use `iter/zip-longest` to [align unequal streams](.claude/skills/dx/references/standard-library/lookahead.md) without losing trailing items.
The [fallible array operations](.claude/skills/dx/references/standard-library/results.md#collecting-results) grow the output as calls succeed so early failures can return before a large allocation.
The [array filters](.claude/skills/dx/references/standard-library/packed.md#array-traversal) also grow as they find matches and keep the original order in a single pass.
Plain and indexed predicates can keep [direct calls in the same program](bench/workloads.md#array-filters).
Run `./dx run --allow-clock bench/array-filter.dx` to compare filter signatures and match rates.
Use [`array/partition`](docs/spec/collections.md) to collect both matches and nonmatches with one predicate call per element.
Use [paste](docs/guide/filters.md#join-two-inputs-by-line) to pair lines with `cli/file-lines` and `iter/try-zip-longest`.
Use [option/transpose and result/transpose](.claude/skills/dx/references/standard-library/results.md#transposing-nested-options-and-results) to exchange nested wrappers while preserving errors.
Use `source-map/segments` to [inspect mapped call positions](bench/emission.md#repeated-call-positions) with `bench/call-positions.sh`.
Run `bench/binary-emission.sh` to [measure ten binary emission fixtures](bench/emission.md#direct-binary-emission-for-fixtures) without Node.
Use `bench/recover.sh` to [measure Wasm recovery](bench/emission.md#wasm-source-recovery) with and without transfer costs.
List every segment of a Wasm source map with [dx locate --segments](.claude/skills/dx/references/commands/wasm.md#looking-up-a-backtrace).
Use `dx locate --json` with point queries or `--segments` for [JSON Lines output](.claude/skills/dx/references/commands/wasm.md#looking-up-a-backtrace).
The portable and native launchers now share the [dX mapper](tools/mapped.dx) for mapped builds and trap reports.
Use `dx locate --source URL LINE` to [find Wasm offsets for a source line](docs/spec/mapping.md) with `source-map/effective-segments`.
The [command size benchmark](bench/size.md) compares default and explicit exports, unused declarations and optimized greetings without Node.
Use [dx size](.claude/skills/dx/references/commands/wasm.md#measuring-wasm-sections) to measure core and component sections as a table or JSON Lines.
Use `dx size --functions` to [list core function sizes](docs/spec/sections.md) with type indices and debug names.
Use the adapter’s [prepare-queries callback](docs/guide/compiler.md) to [measure definition batches](bench/locations.md#batched-definition-locations) in dX.
Use `prepare-renames` to [preview local replacements](docs/guide/compiler.md) on one immutable snapshot and [measure repeated requests](bench/locations.md#renaming-and-type-queries) in dX.
Cached [rename previews](docs/spec/positions.md) reuse the original parsed dependencies and check each replacement in a private revision.
Use [dx rename --edits](.claude/skills/dx/references/commands/types.md) for checked UTF-16 replacements in files, stdin and resident editor sessions.
Use [prepare-editor](docs/guide/compiler.md) to edit in-memory files and inspect types and definitions on the last accepted revision.
The [snapshot](bench/edits.md#in-memory-document-edits), [command edit](bench/builds.md#editing-one-imported-function), [expression](bench/workloads.md#expression-evaluation) and [resident query](bench/queries.md) benchmarks run without Node.
Use [open-positions](docs/guide/compiler.md) for point, offset and batch lookups with a shared [bounded cache](.claude/skills/dx/references/standard-library/maps.md#bounded-caches).
The [type query benchmark](bench/locations.md#local-and-batched-positions) measures resident and in-memory lookups without Node.
The [test runner benchmark](bench/tests.md#test-runner-feedback) verifies the test inventory, output and rebuilt compiler binaries without Node.
The [build session benchmark](bench/builds.md#build-sessions) compares dependency edits against one-shot builds in both output modes without Node.
The [checker benchmark](bench/edits.md#valid-and-invalid-edits) compares whole diagnostics across repeated edits, rejections and recoveries without Node.
The [post-edit query benchmark](bench/editor.md#editor-check-latency) checks every resident reply against a fresh compiler after one or two files change.
The [pipeline benchmark](bench/generics.md#pipeline-depth) compares adapter diagnostics, [structural navigation](docs/guide/compiler.md) and Wasm bytes and runs all boundary programs without Node.
The [payment benchmark](bench/builds.md#structured-text-and-dependency-edits) compares fresh and resident modules byte for byte and checks totals and invalid inputs in Wasmtime.
The [core workload runner](bench/workloads.md#workloads) checks every emitted module and times map operations through typed imports in Wasmtime.
The [benchmark drivers](bench/README.md) run without Node and check cached launch output, emitted modules and streaming results in dX.
The [time zone installer](.claude/skills/dx/references/standard-library/time.md#refreshing-time-zone-data) checks and compiles pinned IANA releases with dX and supports offline archives.
The [arithmetic and call checks](docs/spec/depth.md) run without Node through both the standalone compiler and the in-memory adapter.
The [depth checks](docs/spec/depth.md) compare inferred and annotated binaries and verify evaluation order through the standalone compiler and adapter without Node.
The [module name checks](docs/spec/scope-tests.md) read emitted metadata and execute named and anonymous entries through Wasmtime without Node.
The [branch hint tests](docs/spec/compiler-tests.md) compare the exact custom section, independent Wasm disassembly and runtime results without Node.
The [boolean ABI tests](docs/spec/optimizer.md) preserve raw host bits and compare conditional binding effects and output bytes without Node.
The [loop checks](docs/spec/patterns.md) verify cursor reads, label resolution, short-circuit exits and compiler diagnostics without Node.
The [initializer checks](docs/spec/external.md) exercise global identity, signed 31-bit wrapping and segment order without Node.
A [typed import](docs/spec/external.md) can call a dX export returning `unit/T` directly with `:wasm/type (FnRef unit/T)`.
The [trait object checks](docs/spec/compiler-tests.md) exercise inherited methods and shared receivers on both compiler interfaces without Node.
The [CSV host checks](docs/spec/xml.md) pass malformed text across modules and compare encoded records with Python without Node.
The [byte checks](.claude/skills/dx-compiler/references/tooling/testing.md) exercise packed matches, both byte orders and signed and unsigned LEB128 without Node.
The [Wasm runner](docs/spec/compiler-tests.md) selects affected groups with `tests/run-wasm.sh --changed`, including consumers of shared fixtures.
The [changed-suite runner](docs/spec/tests.md#native-test-discovery) selects dX suites by verified dependencies and refreshes stale helpers.
Use `tests/changed.sh --list` to preview the selection during compiler edits.
Use `tests/run-wasm.sh --exports` to run registered [command export checks](docs/spec/compiler-tests.md) without Node or `--list --changed` to preview affected fixtures and their command builds.
Use `dx lint --rule all` to [check unread names, units and encodings](https://github.com/dialect-x/pkg/blob/1b355beef9e670dfdec206e2613199f59b961fef37a57924f7d0c952ed1b1e86/incubator/tooling/analysis/README.md#reading-combined-lint-reports) on one snapshot per entry.
Run `tests/commands.sh lint` to check the release examples directly against a checkout.
The changed-suite runner verifies listings in parallel and restores discovery order before running tests.
Use `tests/changed.sh --jobs 1 --list` to compare a serial preview.
Use `tests/commands.sh --list --changed` to preview [affected command checks](docs/spec/compiler-tests.md) for analysis or median edits.
Use `tests/changed.sh --explain --list` to [identify changed inputs or stale listings](docs/spec/tests.md#native-test-discovery) before running affected suites.
Editing the shared CSV reader now selects both filter groups and editing the JSON projection also selects source location and size checks.
Use `tests/run-wasm.sh --changed` to [select affected module and command fixtures](docs/spec/compiler-tests.md) and `tests/run-wasm.sh --exports` to run every shared command fixture without Node.
The [recovery fixtures](docs/spec/compiler-tests.md#batching-recovery-fixtures) can build one driver for batched files and individual stdin diagnostics.
Run `tests/run-wasm.sh type-sections` to check [recursive type groups, descriptor links and function signatures](tests/wasm/type-sections/check.dx) without Node.
The [emission checks](docs/spec/emission-tests.md) cover optimization and control flow while the [runtime checks](docs/spec/runtime-tests.md) cover active data segments, memory limits and instruction encodings.
Use `tests/run-wasm.sh memory-access` for [unaligned scalar accesses, floating-point payloads and traps](tests/wasm/memory-access/check.dx) without Node.

Use [`dx deps --select-provider ID`](docs/spec/providers.md#choosing-an-implementation) with `--resolve` to choose among implementations of the same interface.
The report retains all candidates and checks the chosen provider against the target and grants.
The [viewport package](tests/fixtures/component/viewport/wit) defines its interface and worlds in separate WIT files.
The [viewport walkthrough](host/README.md#viewport) builds two dX providers and runs the same guest with either published component.

Run [`dx deps --json --wit`](docs/spec/components.md#indexing-a-wit-package) to index `wit/` or add `--target NAME` to index the package selected by `lib.dx`.
Use [`--discover-providers`](docs/spec/providers.md#discovering-implementations) to check every `host/<id>/provider.json` against the versioned interfaces without building a guest.
Repeat `--provider FILE` instead to check a subset.
Use `--plan-providers TRIPLE PROFILE` with `--json --wit --target NAME` to list [package-relative output destinations](docs/spec/components.md#component-output-directories).
Use `--check-provider-artifacts TRIPLE PROFILE ID FILE` to validate a staged inventory and its files against one destination.
Use `dx build --target NAME --publish-provider TRIPLE PROFILE ID FILE` to [publish a completed stage](docs/spec/components.md#publishing-a-provider-build) without invalidating earlier inventories.
Use `--plan-provider-build TRIPLE PROFILE ID` to [plan an explicitly declared builder](docs/spec/components.md#planning-a-provider-builder) for an implementation and exact triple.
Use `dx build --target NAME --build-provider TRIPLE PROFILE ID` to [run the builder and publish its validated stage](docs/spec/components.md#running-a-provider-builder).
Published Wasm components must [export the exact advertised interface](docs/spec/components.md#component-output-directories) and function signatures.
Use `--resolve PLATFORM ABI --discover-providers` to [resolve a guest against the local implementations](docs/spec/providers.md#checking-an-application) without listing their manifests.
Add `--json` and `--artifacts TRIPLE PROFILE` to [verify and report the selected published files](docs/spec/providers.md#locating-published-artifacts).
Use `dx build --target NAME --compose-providers` to [wire exact selected components to guest imports](docs/spec/providers.md#composing-a-guest) and publish the checked component.
Use `dx run --target NAME --compose-providers ... --invoke CALL` to [invoke a composed export](docs/spec/providers.md#running-a-composed-guest) with Wasmtime without keeping an output file.
The [component export reader](docs/spec/sections.md) checks the exact instance name in provider binaries before validating WIT signatures.
The same [binary section reader](docs/spec/sections.md) now checks provider and composed guest imports directly.
The [component composer](docs/spec/providers.md#composing-a-guest) now writes its binary wrapper in dX for exact selected providers.
Use `dx deps --json --wit --provider-dependency NAME` to [index providers owned by an editable or pinned dependency](docs/spec/providers.md#indexing-a-dependency).
Repeat `--provider-dependency NAME` with `--resolve` to [compare editable, pinned and local providers](docs/spec/providers.md#resolving-providers-from-dependencies) and choose a dependency provider as `NAME/ID`.
Use `--provider-target NAME TARGET` with `--artifacts TRIPLE PROFILE` to [verify published files owned by a selected dependency](docs/spec/providers.md#locating-published-artifacts).
Use the same dependency and build target flags with [`dx build --compose-providers`](docs/spec/providers.md#composing-a-guest) and [`dx run --compose-providers`](docs/spec/providers.md#running-a-composed-guest) to use those components.
Use [`dx build --publish-pinned-provider`](docs/spec/providers.md#publishing-artifacts-for-a-pinned-dependency) to publish checked files for a Git pin from the consuming package before composing with them.
Use [`dx build --export-pinned-provider`](docs/spec/providers.md#exporting-a-published-provider) to transfer the current inventory and files of one selected build separately from the sources.
Use [`dx build --import-pinned-provider`](docs/spec/providers.md#importing-a-published-provider) to copy one previously published build for the same verified pin without running its builder.
Pinned provider artifact reports and composition verify the per-file digests recorded at publication.

Git snapshots now include [root WIT and provider manifests](docs/spec/dependencies.md) alongside dX sources.
If the same commit was locked without its `wit/*.wit` or `host/<id>/provider.json` files, [regenerate and compare the lock](.claude/skills/dx/references/commands/dependencies.md) before using `dx fetch --locked`.

Library discovery now reads [`lib.dx`](docs/spec/dependencies.md#checking-a-library-declaration) beside the entry file.
Rename `dx.lib` to `lib.dx`, update Git pins to migrated providers and run `dx fetch` to rebuild the lockfile.

Rename `dx deps --wit --target NAME --enum-types` to `dx deps --wit --target NAME --type-declarations` and regenerate the shared `wit-type.dx` module when upgrading from the enum-only generator.
Regenerate the shared module and WIT adapters to use one canonical memory for indirect parameters and results.

Custom `--module` hosts that link `std/cli` need the WASI Preview 1 functions `path_remove_directory`, `path_symlink`, `path_link` and `fd_pread`.
The [binary file readers](.claude/skills/dx/references/commands/streams.md) use `fd_pread` for reads at an explicit offset.
Command builds keep only the functions they use.
Standalone module hosts that link `std/process` need `dx_process_v1.child` for interactive calls and `dx_process_v1.capture-streams` for [separate stderr capture](.claude/skills/dx/references/commands/processes.md#capturing-stdout-and-stderr).
They also need [`dx_process_v1.measure-streams`](docs/spec/launcher.md#measured-process-capture) for [per-invocation duration and peak memory](.claude/skills/dx/references/commands/processes.md#measuring-one-invocation).
For [timed capture](docs/spec/launcher.md#timed-process-capture), add `dx_process_v1.capture-with-timeout` with a fifth i32 argument for the millisecond budget.
On this checkout, [stream between executables](.claude/skills/dx/references/commands/processes.md#streaming-a-pipeline) with `process/pipeline`.
[Rebuild existing runners](docs/guide/installation.md#upgrading-from-v0520) and add [`dx_process_v1.pipeline`](docs/spec/launcher.md#process-pipeline-protocol) to standalone module hosts.
Existing commands using only `process/capture-streams` keep their original host import.
For [scoped redirection](.claude/skills/dx/references/commands/processes.md#sharing-open-streams-with-a-callback), link [`dx_process_v1.streams`](docs/spec/launcher.md#scoped-stream-protocol) in standalone module hosts.

After updating a checkout with a native test host, rerun `tools/test-host.sh` to refresh its recorded inputs.
After updating a checkout that has a native build host, rerun `tools/build-host.sh` to match the launcher's session arguments and refresh the process host.
Rebuild native commands that use `process/capture-input` to pick up the fix for closed stdin.
Rebuild commands that nest [interactive child scopes](.claude/skills/dx/references/commands/processes.md#interactive-children) to use up to 16 live children on Linux amd64.
Older hosts reject a second scope with `InvalidArgument`.

## Next small milestone

With [v0.54.0](releases/v0.54.0.md), a fresh installation can supply its own Wasmtime on Linux amd64, Linux ARM64 and Apple Silicon macOS.
Upgrade an older managed launcher with `dx upgrade` or `dx update` before using the new options.
Use `dx upgrade --tools native` for the SDK and runners and `dx doctor` to check the private tools.
Save the [installed release](docs/guide/installation.md#save-dx-for-an-offline-machine) with `dx upgrade --save project.tar --installed` to take a [project task](docs/guide/scripts.md#run-project-tasks) offline.
When upgrading from v0.46.0 or earlier, [regenerate WIT adapters](docs/spec/components.md#generating-all-adapter-modules) that bind empty results or unused callback arguments before checking the generated text.

In [dialect-X 0.14.0](plugins/vscode/README.md#install-a-compiler-offline), run **dX: Select Workspace Compiler...** and paste the saved `--release` line.
Choose the verified inner archive to build, run and test in a fresh workspace without network access.

With [dX v0.56.0](releases/v0.56.0.md), [trace a shared library](docs/spec/dependencies.md#explaining-a-dependency) with `dx deps --why NAME`.
[Propose a removal offline](releases/v0.56.0.md#remove-a-direct-dependency-offline) and [check the project before accepting](releases/v0.56.0.md#repair-the-caller-before-accepting).
With dialect-X 0.16.0, [follow editable dependencies](docs/spec/dependencies.md#following-editable-dependencies-in-an-editor) in both directions.

With [dX v0.57.0](releases/v0.57.0.md), [configure each pipeline stage](.claude/skills/dx/references/commands/processes.md#configuring-individual-stages) with environment edits and ordered redirections.
Run the [project tasks](docs/guide/scripts.md#run-project-tasks) example from a pipe or grant an [editable prompt](.claude/skills/dx/references/commands/streams.md#editing-terminal-input) with `--allow-terminal`.
Recall and edit completed commands without taking over stdin.
For [one edit at absolute offsets](docs/spec/embedding.md), use `text-change/replace-at` to keep UTF-16 pairs and CRLF intact.
The [dialect-X 0.17.0 extension and language server](releases/v0.57.0.md#edit-source-without-losing-text) preserve partial UTF-16 edits.

With [dX v0.58.0](releases/v0.58.0.md), [read one stdin record](.claude/skills/dx/references/commands/processes.md#handing-off-stdin-after-a-header) with `process/read-record` before handing the remaining bytes to a child.
Use [`process/capture-stages`](.claude/skills/dx/references/commands/processes.md#capturing-a-pipeline) to collect bounded stdout and every stage’s status.
Use [`process/with-jobs`](.claude/skills/dx/references/commands/processes.md#terminal-jobs) to suspend a foreground pipeline, retain its stage statuses and resume it with its own terminal settings.
Use [`process/capture-job`](.claude/skills/dx/references/commands/processes.md#capturing-a-foreground-job) to collect a foreground result and cancel the group on Ctrl-C or Ctrl-Z.
Try `stream` and `jobs` in [the tasks project](docs/guide/scripts.md#read-a-report-and-its-names-from-one-pipe) to run a report from another directory, suspend it and save a second report.
The [dialect-X 0.18.0 extension and language server](releases/v0.58.0.md#upgrade-process-code-and-editor-tools) include these operations.

For the [v0.59.0 milestone](docs/spec/milestones.md#v0590-release-milestone), [combine several reports](docs/guide/scripts.md#combine-several-report-files) with the `files` command in `dx example tasks`.
Give each pipeline a separate timeout with `--timeout-ms` and create a new file with `--output` only after the whole batch succeeds.

In the checkout, [supply generated bytes](.claude/skills/dx/references/commands/processes.md#feeding-generated-bytes-to-a-pipeline) to a stage or a callback with `(variant _ Input bytes)`.
Use [`process/with-streams`](.claude/skills/dx/references/commands/processes.md#sharing-open-streams-with-a-callback) to share that input or an open file.
Read the header in dX, pass the rest to a child and continue with the caller’s stdin.
[Give all stages one deadline](.claude/skills/dx/references/commands/processes.md#giving-a-batch-pipeline-a-deadline) when running a batch with inherited or captured output.
[Capture a callback’s stdout](.claude/skills/dx/references/commands/processes.md#capturing-a-whole-callback) with `process/with-capture` and check its result before writing a report.
Standalone module hosts need [`dx_process_v1.streams`](docs/spec/launcher.md#scoped-stream-protocol), [`dx_process_v1.pipeline-with-timeout`](docs/spec/launcher.md#batch-pipeline-deadlines) and [`dx_process_v1.capture-output`](docs/spec/launcher.md#callback-output-capture) for these operations.

Run `dx new hello`, `dx run hello Ada` and `dx test hello` to try a command and its first test.
[Build an HTML greeting and transfer it offline](docs/guide/first-package.md) with a local library and a Git package.
[Try a proposed dependency](.claude/skills/dx/references/commands/evaluate.md#try-a-proposed-dependency) before [accepting the change](docs/spec/dependencies.md#accepting-a-manifest-and-lock-together).

Use [the interactive prompt](releases/v0.46.0.md) to explore standard functions with `:search`, `:help`, `:type` and `:take`.
Type `:` in an unfinished call to complete a label or use [signature help](docs/spec/editor-reuse.md#signature-help-in-unfinished-calls) with an external language client.
Keep a [stable Wasm export](docs/guide/cli.md#keep-a-stable-wasm-export) explicit when the host name needs to survive a dX rename.

With [v0.44.0](releases/v0.44.0.md), preview the suites for Git changes with [`dx test --changed --list --explain`](docs/spec/tests.md#testing-a-git-working-tree).
[Follow a project](docs/spec/tests.md#watching-a-project) with `dx test --watch` or follow just the Git selection with `dx test --watch --changed`.
Include marked examples and tests in ordinary source files with [`--inline`](docs/spec/tests.md#discovering-inline-tests) or `dx.tests.includeInline` in the editor.

[Preview affected tests](docs/guide/cli.md#test-a-change) with `dx test --list --affected FILE --explain` and omit `--list` to run them.
Use `--affected0-from -` for [NUL-terminated paths](docs/spec/tests.md#reading-test-paths) or pipe an edit into `dx test --stdin-import MODULE.dx DIR` to [test its callers](docs/spec/tests.md#selecting-tests-before-saving).
VS Code offers [the same selection in Test Explorer](plugins/vscode/README.md#run-affected-tests).

Repeated calls to one [typed service](docs/guide/service.md) over the CLI, MCP or JSON-RPC [reuse a verified command](docs/spec/launcher.md#library-commands).
Try `dx example catalog demo` and `dx cli demo/greet.dx greet --name Ada` offline.
Use `--workspace .` for a [nested module](docs/guide/service.md#write-a-service) that needs its library.

With [v0.40.0](releases/v0.40.0.md), check an unsaved change across a project and rename an exported function from the editor.
Pipe an unsaved source into [`dx check --all --stdin-file FILE.dx`](docs/guide/cli.md#check-all-callers-before-saving) or [check the workspace](plugins/vscode/README.md#check-a-project-before-saving) in VS Code.
Use [`dx rename --all`](.claude/skills/dx/references/commands/types.md#preview-an-exported-function-rename) to preview the changes or [F2](plugins/vscode/README.md#rename-an-exported-function) to apply them in the editor.
The preview flags changes to automatic Wasm export names and preserves quoted labels.

With [v0.39.0](releases/v0.39.0.md), follow a call into another module, fix a failing test and build a Wasm command from [VS Code](plugins/vscode/README.md).
Use the [standalone language server](plugins/vscode/README.md#use-another-lsp-client) for Neovim or another LSP client.
Run `dx upgrade` to update a managed CLI installation.
The editor and CLI manage their compilers separately.

With [v0.38.0](releases/v0.38.0.md), use `dx example greet demo` to [make a project](docs/guide/cli.md#start-a-command-project) and try a tested edit before saving it.
Choose the only command with `dx run .` and [hand off the Wasm](docs/guide/cli.md#share-the-command) from `dx build .`.
[Outline](bench/launch.md#building-and-running-outline) shares a verified Wasm command across portable builds and runs.
One-shot builds protect saved `.dx` files and reserve the library's lockfile path even when the lockfile is missing.
Use `dx skill install --copilot` to install the project skill for GitHub Copilot.

With [v0.37.0](releases/v0.37.0.md), run `dx` in a terminal for the REPL or use `dx --help` for a command overview.
Use `dx upgrade` or `dx update` to refresh a managed installation.
[Install the bundled skill](docs/guide/installation.md#install-the-dx-skill) for one project or your account.
Use `dx example dusk harbor` to copy [Dusk Ferry](docs/guide/installation.md#play-dusk-ferry) into a new workspace.
Record a voyage with either pilot and replay the same decisions on both hosts.
The [standalone applications](https://github.com/dialect-x/app) and their tests have their own repository.
When [updating from v0.36.0](docs/guide/installation.md#upgrading-from-v0360), use [examples](examples/README.md) for the built-in commands and [fixtures](tests/fixtures) for compiler tests.

In [v0.36.0](https://github.com/dialect-x/dx/releases/tag/v0.36.0), run a bounded loopback service and client on each native host.
Copy the [editable service](docs/guide/rpc.md#relay-file-changes-to-local-workers) with `dx example service relay`.
Run `dx test` in the copy before trying a slow subscriber over HTTP.
[Check a change](docs/guide/rpc.md#run-a-check-before-acknowledging) with an explicit executable and keep the same delivery queued while fixing a failing test.
[Try the order example](releases/v0.36.0.md) with separate port grants.
When [upgrading from v0.35.0](docs/guide/installation.md#upgrading-from-v0350), refresh installed runners and add the new capture import to standalone module hosts.

[Propose a dependency update](releases/v0.35.0.md) while the working project remains usable in v0.35.0.
Compare both builds and [send only the changed snapshots](docs/guide/package-updates.md#send-only-new-snapshots) to accept the update offline.
When [upgrading from v0.34.0](docs/guide/installation.md#upgrading-from-v0340), start from a new update directory and keep its baseline intact.

[Select the library types](docs/spec/components.md#selecting-a-type-from-another-module) that belong in a replaceable Wasm component in [v0.34.0](releases/v0.34.0.md).
Use `export/type` in `wasm.dx` to share a dX record, enum or variant while keeping its WIT spelling stable.
When [upgrading from v0.33.0](docs/guide/installation.md#upgrading-from-v0330), check both generated outputs after changing the model.

In [v0.33.0](releases/v0.33.0.md), [review a package update](docs/guide/package-updates.md) in a separate directory.
Use `--candidate DIR` to check the caller, run tests and build a preview while ordinary commands continue using the accepted files.
When [upgrading from v0.32.0](docs/guide/installation.md#upgrading-from-v0320), keep existing locks and update the launcher and compiler together.

In [v0.32.0](releases/v0.32.0.md), several interfaces in a component can [share a type](docs/spec/components.md#sharing-a-type-between-generated-interfaces).
Try [the market example](docs/guide/shared-types.md) to compare a source library and two implementations of its component.
When [upgrading from v0.31.0](docs/guide/installation.md#upgrading-from-v0310), keep existing locks and compare the component as well as its bindings.

When [upgrading from v0.30.0](docs/guide/installation.md#upgrading-from-v0300), review [new shared files](docs/spec/dependencies.md#reviewing-new-files-at-the-same-commit) before accepting a lock with a changed digest.
See [the installed examples](docs/guide/installation.md) for earlier upgrades and [the release milestones](docs/spec/milestones.md#release-roadmap) for their checks.

In [v0.26.0](releases/v0.26.0.md), declarations are private by default.
[Publish dX names](.claude/skills/dx/references/language/namespaces.md#source-exports) with `export/fn`, `export/type` or `export/*` and generate a separate [WIT contract](docs/spec/components.md#generating-wit-from-dx) from `wasm.dx`.
Follow the [v0.25.0 source migration](releases/v0.26.0.md#upgrading-from-v0250) before compiling older sources.
Keep the [portable checkout and installation checks](releases/v0.14.0.md) running with Node blocked.
Leave fixed-length lists and maps until the pinned Wasmtime accepts them without an extra option.
Keep the exact import runtime checks on V8 while Wasmtime lacks custom descriptors.

## Bootstrap details

On Linux amd64 with wasm-tools, the [checkout launcher](docs/spec/launcher.md) can build the checkout compiler from an empty cache without Node.
The launcher can reuse the previous verified compiler after undo and reduces Wasmtime startup time for filtered tests of a changed checkout compiler.
Loose-file runs, checks, builds, inspections, dependency queries, search and selection share this path.
Checks and tests can [find the enclosing library](docs/spec/commands.md#finding-the-library-for-a-nested-entry) for each nested source or named buffer within the granted workspace.
[Named command and component targets](docs/spec/components.md#named-commands) can use nested entry files with the declaring package's import context and their own source locations.
A small dX reporter uses the compiler's library loader for `dx deps` and `dx deps --json` on local and workspace libraries.
The root can select different commits of one repository for distinct [Git packages](docs/spec/dependencies.md#resolving-dependencies).
Each package directory has one revision and sibling path dependencies follow their declaring package's commit.
The [offline package index](docs/spec/dependencies.md#indexing-packages-offline) adds versioned WIT contracts and checked host provider declarations to that graph.
The index includes the verified WIT contract and selected world for each component target.
The package and dependency indexes validate provider declarations against the root and target contracts that define their exact interfaces.
[Pinned provider publication](docs/spec/providers.md#publishing-artifacts-for-a-pinned-dependency) uses the declared build target's WIT when it names a component target.
Package [WIT dependencies](docs/spec/components.md#declaring-wit-dependencies) work transitively in component builds and indexes for editable libraries and locked Git snapshots.
[Manifest-selected WIT directories](docs/spec/components.md#named-commands) inside pinned packages are captured and verified by the lock before offline builds.
[Provider composition](docs/spec/providers.md#composing-a-guest) verifies and links published providers in dependency order and shares the selected instance for each exact interface.
Composition links type-only imports from the guest and its providers to one verified instance without a function grant.
The [import generator](docs/spec/components.md#generating-import-declarations) emits dX declarations from the target's verified WIT world.
The [export generator](docs/spec/components.md#generating-export-adapters) checks the dX implementation's parameter and result types through generated wrappers.
WIT [enum and flags adapters](docs/spec/components.md#sharing-nominal-types-between-adapters) share nominal types and check ordinals and bit masks in both directions.
[Record parameters](docs/spec/components.md#record-parameters) use the same nominal dX declaration across aliases, and signatures above 16 flat slots pass an aligned parameter block in canonical memory.
[Exported record results](docs/spec/components.md#record-results) use a direct core value or an aligned result buffer that is released by the canonical post-return hook.
[Imported record results](docs/spec/components.md#record-results) use caller-owned return areas in the same canonical memory as exports.
[Exported strings](docs/spec/components.md#strings) use dX text with checked UTF-8 conversion and canonical post-return storage.
[Lists](docs/spec/components.md#lists) use byte arrays or typed dX arrays of any supported element with independent storage across calls.
[Options and results](docs/spec/components.md#options-and-results) use dX sum types and copy the active payload.
[Tuples](docs/spec/components.md#tuples) use `pair/T` or a generic struct for each other size and share the record field layout.
[Resources](docs/spec/components.md#resources) use opaque dX values that track ownership and trap after a drop or transfer.
One command [writes or checks all generated adapter modules](docs/spec/components.md#generating-all-adapter-modules) of a component target.
The [line counters](docs/spec/components.md#wasi-command) share the same counting logic across WASI 0.2 and 0.3.
The [WASI 0.3 command](https://github.com/dialect-x/app/blob/main/app/line-count-p3/main.dx) opens files asynchronously and checks each transfer's completion future.
The [WASI 0.3 directory command](https://github.com/dialect-x/app/blob/main/app/list-directory-p3/main.dx) reads batches of records and sorts their names before printing.
The [WASI 0.2 HTTP service](docs/spec/components.md#wasi-http-service) implements `incoming-handler` and streams request bodies back.
The [WASI 0.2 fetch command](docs/spec/components.md#wasi-http-client) sends requests through `outgoing-handler` and waits with a pollable.
The [WASI 0.3 echo service](https://github.com/dialect-x/app/blob/main/app/web-echo-p3/main.dx) forwards the request stream and trailers future directly to the response.
The [WASI 0.3 fetch command](https://github.com/dialect-x/app/blob/main/app/web-fetch-p3/main.dx) streams the response directly to stdout and checks both completion results.
[Exported resources](docs/spec/components.md#exported-resources) keep a dX value behind each handle until its destructor runs.
A component can [import and export the same interface](docs/spec/components.md#interfaces-on-both-sides-of-a-world) to wrap another implementation.
An asynchronous export can [continue after it returns](docs/spec/components.md#continuing-after-an-export-returns) to write a stream or future that it handed out.
Generated adapters [call and export asynchronous functions](docs/spec/components.md#asynchronous-functions) one at a time.
A component can [read a byte stream](docs/spec/components.md#byte-streams) from another component or pass it on.
[Typed streams](docs/spec/components.md#typed-streams) transfer batches of values such as records containing strings and lists.
[Streams without a payload](docs/spec/components.md#streams-without-a-payload) pass counts of events with no per-event memory use.
A component can [create and write a stream](docs/spec/components.md#byte-streams) and [start a call without waiting](docs/spec/components.md#starting-a-call-without-waiting) so that the callee reads while it writes.
It can [wait for any of several calls or poll them](docs/spec/components.md#waiting-for-any-call) and read their results in a different order.
It can also [create a future or wait for one](docs/spec/components.md#futures), which is enough to filter standard streams through WASI 0.3.
[Named variants](docs/spec/components.md#variants) share that case layout and keep one nominal dX type across aliases.
[Imported strings](docs/spec/components.md#strings) share the canonical allocator with exports and reclaim their argument and result buffers after each call.
[Provider composition](docs/spec/providers.md#composing-a-guest) binds world-level WIT aliases to exact versioned provider types and preserves their identity in public function signatures.
Provider publication checks type-only exports against the selected WIT contract before it switches the inventory.
A [composition plan](docs/spec/providers.md#inspecting-a-composition-plan) reports the verified artifacts, binding edges and instantiation order without running the guest.
Builds and runs can compare the staged guest and every selected implementation against a [recorded composition plan](docs/spec/providers.md#verifying-a-recorded-composition-plan).
A [composed bundle](docs/spec/providers.md#publishing-a-composed-bundle) publishes the component and its plan from the same staged inputs and switches the inventory after both files are available.
[Direct bundle runs](docs/spec/providers.md#running-a-published-bundle) verify the inventory, plan and captured component bytes before invoking an export on Linux amd64.
[Bundle inspection](docs/spec/providers.md#inspecting-a-published-bundle) uses the same verification to report the captured plan or the component's WIT without invoking it.
Checks, builds and inspections also accept stdin.
[One-shot evaluation](docs/spec/evaluator.md) runs `i32/T`, `i64/T`, `bool/T` and `unit/T` expressions without Node on Linux amd64.
The launcher, bootstrap and packaged installation share a [list of dX helpers](tools/eval-helpers.txt) for text, nullable text, packed arrays and arrays of `i32/T`, `i64/T` or `bool/T`.
The compiler checks the generated module for host imports before execution.
Explicit standard imports grant only the compiler access to the bundled standard directory.
Other one-shot previews without deadlines pass the checked module and its display description directly to the general runtime.
Loose scripts and library entry files that use only WASI Preview 1 and the monotonic clock can run without Node using `--allow-clock`.
The native Linux amd64 installation includes a clock-only runner that needs no C compiler or SDK at run time.
The Linux launcher verifies separate records for ordinary and mapped clock commands and checks the grant on each run.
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
Named and direct checks of sibling entries share verified results and reread the manifest on every request.
The [launcher](docs/spec/launcher.md) can also build and run these targets without Node when the retained imports require only WASI Preview 1 and optionally the monotonic clock.
A small dX command resolves named command entries from the current manifest on each default build and run.
Named targets with sibling entries share verified Wasm builds with direct entry files and named commands support `--source-map` for nested entries too.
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
The [native session host](docs/spec/sessions.md) retains installed and explicitly selected compilers in a sealed memory-backed file across worker restarts.
Default installed sessions use a smaller resident worker when its digest and the general compiler's digest match the packaged pair.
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
The [dX session driver](verify/stdio.dx) uses [interactive children](.claude/skills/dx/references/commands/processes.md#interactive-children) to exercise installed check and test sessions with Node blocked.
A [dX verifier](verify/check-replies.dx) checks the ordered JSON replies and parses the reported effect paths in both portable and native release checks.
It checks that a failed overlay leaves the saved definition available to later requests.
The [timing command](tests/fixtures/cli/time.dx) combines `--allow-clock` with `--allow-run` through a separate installed entry point that checks both grants independently.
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

The [release roadmap](docs/spec/milestones.md#release-roadmap) maps these checks to planned versions and published downloads.

## Organization and website

See [organization and website](docs/spec/organization.md) for repository ownership, releases and the planned package layout.

## Self-hosting

The dX compiler can rebuild its [standalone command and in-memory compiler](compiler/lookup.dx).

Keep compiler sources compatible with the supported seed until a replacement passes the [bootstrap checks](docs/spec/self-checks.md).

Follow the [bootstrap procedure](docs/spec/self-checks.md) for the first build and [release checks](docs/spec/bootstrap.md) before publishing.
The [compiler entry points](docs/spec/self-entry.md) describe the standalone queries, source loader and test discovery.
The [reader and declaration index](docs/spec/representation.md) connect source forms to checked definitions.

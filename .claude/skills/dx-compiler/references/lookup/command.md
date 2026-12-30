# Building a WASI command

[Documentation](../../../../../docs/index.md) · [Compiler inspection](../lookup.md) · [Glossary](../../../../../docs/glossary.md)

Use `compiler/lookup.dx` to exercise one migrated stage at a time.
For ordinary program queries use [type and definition](../../../dx/references/commands/types.md).
See [self-hosting checks](../migration.md) for stage-specific tests.

## Building a WASI command

See [compiler usage](../../../../../docs/guide/compiler.md) to bootstrap the standalone command.
When starting from an older seed after changing code generation, use the first build to compile the checkout twice in succession.
Compare the second and third builds byte for byte because the older seed emitted the first build.
For the ordinary launcher, use `./dx build --compiler FILE.wasm examples/hello.dx` or `./dx run --compiler FILE.wasm examples/hello.dx`.
The launcher uses `tools/standalone.mjs` to supply the entry directory or explicit library workspace on descriptor 3 and the standard library on descriptor 4 with `--std-preopen`.
The compiler opens files relative to each descriptor explicitly.
A second WASI grant alone cannot redirect a lookup relative to descriptor 3.

When a compiler build or test module becomes slow, sweep the initial Wasmtime GC heap size on the same inputs.
Measure peak resident memory and compare emitted bytes, diagnostics and exit codes before changing `compilerArgs` in `tools/standalone.mjs`.
Use its `heap` option when a benchmark needs the bootstrap heap outside this checkout’s compiler directory.
Pass only one initial heap setting so an implicit default cannot override the benchmark.
Compare a checkout build session with a detached copy of the same sources and record the actual heap argument in both runs.
The bootstrap entry can select a larger heap and hide the cost of keeping the checked graph live during lowering.
Measure cold listings with a fresh cache because a previous test run can serve all names without invoking the compiler.
Check the boundary with `tests/local-compiler.mjs` and include the memory cost of parallel workers.

Run `node tests/launcher.mjs --compiler FILE.wasm` to exercise the distribution in a fresh directory with a restricted tool path.
When adding a launcher dependency, include it in `tools/distribute.sh` and exercise that command from an external project.
For a new bundled compiler command, update the package inventory in `tests/launcher.mjs` and [register its compiler graph](../migration/comparisons.md).
Run `tests/commands.sh --compiler FILE.wasm launcher source-emission` to check both.
Keep the compiler under `lib/` so clearing build caches preserves the toolchain.
The distributor builds `lib/documentation-reader.wasm` from [the example reader](../../../../../support/documentation-reader.dx) using the supplied compiler.
Run `./dx test support/documentation-reader.test.dx` for page transfers and `tests/commands.sh doc-test` for the host interface.
Build the checkout reader and packaged reader as modules so the exports in `support/documentation-reader.dx` include the shared transfer page and its helpers.
After changing fence or example handling, run `tests/commands.sh doc-test launcher` to cover both the source checkout and the package without its build sources.
After changing public declaration syntax, compare `dx help --sexp std` in a checkout and a bundle with compiler selection disabled.
The launcher test compares the full output, including source signatures, documentation and built-ins.
The installed [help command](../../../../../support/help.dx) uses [the catalog](../../../../../support/catalog.dx) for a single module on stdin.
Run `bash tests/help-catalog.sh` to compare fresh checkout and installed readers with the pinned snapshot on small inputs in both output formats.
The distributor expands the examples once and the installed reader consumes numbered files in declaration order.
Run `bash tests/help-examples.sh BUNDLE` to check the installed examples and execute the array checks in Wasmtime.
Run `bash tests/help-examples.sh BUNDLE --sources` for the independent [template comparison](../../../../../verify/help-operation.dx) alone.
When adding a numbered example to [the generator](../../../../../support/operation.dx), update the verifier and the expected counts in the shell test.
The checkout reader expands the same templates in memory.
Check that a template edit with an unchanged timestamp reaches both the module and library search without recompiling the reader.
When changing the help command’s imports, check its `build-inputs` report with [the dX unpacker](../../../../../tools/help-build.dx).
Use `tests/commands.sh offline-help` to check the pages with Wasmtime and no C SDK.
Run `tests/commands.sh --native offline-help` to exercise concurrent starts, reuse after unrelated source edits and invalidation after a reader edit.
Capture new help cases in [offline-help.sh](../../../../../tests/offline-help.sh) and check the pages in [the dX verifier](../../../../../verify/help.dx).
Use [the shared inputs](../../../../../tests/help-inputs.sh) for edits that compare help locations with selector spans and type queries.
Run `bash tests/offline-help.sh --package BUNDLE` for the installed reader, selector, type queries and compiled examples with Node blocked on Linux amd64.
Keep the plain `std` index usable with only Bash on the search path.
The [offline test](../../../../../tests/offline-help.sh) checks prefix order and test exclusion before preparing any reader.
Run `node tests/launcher.mjs --compiler FILE.wasm --previews` to check installed listings, module and file help before Node joins the path.

Write built-in help as [example modules](../../../../../tools/builtin) with one direct qualified call per public function.
The reader derives each signature from the typed parameters, result and call.
When editing [command help](../../../../../tools/command-help.sh), update the expected direct output in [the verifier](../../../../../verify/help.dx) and run `tests/commands.sh offline-help` for the plain command pages and help aliases.
The [capture script](../../../../../tests/offline-help.sh) blocks Node and supplies invalid compiler and cache paths to each invocation.
The [dX verifier](../../../../../verify/help.dx) checks the captured streams and exit statuses using the selected compiler.
When adding a direct help alias, reuse `command_forms` and check both flags against the topic page.
Keep the dispatch limited to commands that accept help flags so `dx search --help` remains a literal search.
When a change affects [the checkout reader](../../../../../support/checkout-help.dx) or the example generator, use `tools/seed.sh PINNED.wasm` in a private directory to obtain the pinned release.
Run `tools/offline-help.sh --write PINNED.wasm` to refresh the checkout snapshot, then `tools/offline-help.sh --check PINNED.wasm` to verify its bytes.
The snapshot builder uses a compiler rebuilt from the pinned seed so the reader can use the current package conventions.
Verify the full catalog with `bash tests/offline-help.sh` before publishing.
Check selection for a caller with its own `lib/dx.wasm`.
Run `tests/commands.sh --compiler "$(node tools/local-compiler.mjs)" local-compiler launcher` to check both source and distribution selection.
In a source checkout, [localCompiler](../../../../../tools/local-compiler.mjs) builds `compiler/lookup.dx` through the standalone build cache and publishes the result by content hash under `_build/dx-compiler-v1/`.
Keep one-shot checks, builds and runs in the same Node process as compiler selection.
Check output and source-map aliases against the rebuilt compiler once its path is known.
Use the local compiler test to catch extra process launches and the [payment benchmark](../../../../../bench/builds.md#structured-text-and-dependency-edits) to measure edit latency.
Clearing `_build` keeps the seed intact.

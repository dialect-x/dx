# Installation, native packages and upgrades

[Specification](../../spec.md) · [Bootstrap and distribution](index.md#bootstrap-and-distribution) · [Glossary](../glossary.md)

[Native packages](../../.claude/skills/dx/references/commands/packaging.md) can reuse compiled guest code through Wasmtime’s optional cache.
Each launch creates a fresh store and applies its own grants.
The [packaging checks](../../tests/commands/packaging.sh) exercise repeated launches, an empty environment, invalid configuration and the `DX_NATIVE_CACHE=0` opt-out.

The [installer](../../install.sh) manages a complete release under the user’s home directory on Linux and Apple Silicon macOS.
Run `dx upgrade` from that installation to check the latest archive and switch toolchains after a successful compilation check.
Use [a named release](../guide/installation.md#install-a-specific-release) for a single transaction with `bash install.sh --release vX.Y.Z [--sha256 HEX]`.
The managed launcher forwards `dx upgrade --release vX.Y.Z [--sha256 HEX]` to the same installer bundled in its toolchain.
Only the installer parses the selection, so both commands reject the same malformed options before downloading anything.
The selection leaves the next plain `dx upgrade` on the latest channel.

With [`--check`](../guide/installation.md#check-for-a-different-release) before the release options, the installer reads the current link and archive digest under the installation lock.
It returns 0 for a matching digest or 3 for a different digest and prints the target digest in both cases.
It reports malformed metadata, a failed request or a missing managed install as errors.
It checks a supplied local archive in a temporary directory and never fetches or extracts a tool archive in this mode.
The comparison needs no Wasmtime, compiler or session SDK.
It does not verify the unpacked files or predict whether a new installation will pass its smoke test.

The installer validates the version spelling before fetching either file and accepts a saved digest only with a version.
Both downloads use that tag, including the checksum used to recognize an existing installation.
The saved digest must match the published archive digest before the installer can reuse a toolchain or extract a new one.
The installer verifies the embedded version on releases from v0.9.0 onward and checks a new toolchain before publishing its launcher.
An unavailable release never falls back to the latest one.

With [`--archive FILE`](../guide/installation.md#install-from-a-saved-archive), both the version and saved digest are required.
The installer copies the readable file into a private directory and checks that copy before reusing a toolchain or extracting the archive.
This path skips the curl prerequisite and both requests.
As with a download, archives older than v0.9.0 have no embedded version to compare.
Use the saved digest to identify those versions.

The [packaged help checks](../../tests/offline-help.sh) verify [compiler identity](../guide/installation.md#identify-the-compiler) with only Bash and a checksum reader on the path.
The launcher hashes the selected file on every request.
It adds the checkout seed version or packaged release version only when the recorded digest matches.
Neither the caller's directory nor its Git revision determines the label.

The [installation check](../guide/installation.md#check-the-installation) uses the same compiler selection and digest as `dx --version`.
It checks the Wasmtime version and passes one fixed function on standard input without granting access to any directories.
It reports a missing runtime even if the compiler is also missing.
A different or missing `dx` on `PATH` leaves a working installation usable by its full path.
The [launcher checks](../../tests/commands/doctor.sh) require status 0 for a working compiler and runtime, 1 for a failed check and 2 for invalid arguments.

Use `dx help` to browse commands and `dx help std` to inspect the standard library without a compiler or network connection.
[`dx help --sexp std`](../../.claude/skills/dx/references/commands/scripts.md) emits module and member forms with queryable signatures and quoted Markdown.
Use `dx help --file FILE [SYMBOL | --search TERM]` for public declarations in a local module or `--file -` for unsaved source.
The same `--sexp` format uses the supplied path or `<stdin>` in place of the standard library name.
Local documentation requires no compiler, import resolution or execution.
Local search compares the Unicode lowercase forms of the term and each public name and its Markdown.
The path labels the results and stays out of the search.
Plain results list each matching name and its first documentation line in source order.
If nothing matches, the command reports the source and term on stderr and exits with status 2.
Each local member carries `(location LINE FORM-OFFSET NAME-OFFSET)` in its structured output.
The line counts from one and both offsets count UTF-16 units from zero in the original source.
The [packaged help checks](../../tests/offline-help.sh) use the installed selector to recover form and name spans.
The [dX verifier](../../verify/help.dx) compares the positions and checks definitions queried at the reported name offsets.
On Linux amd64 the full packaged help suite runs with Node blocked.
Use `(clause :effects [])` in a structural selector to find groups with an explicit empty host bound.
Select quoted strings with `(text)` or match a decoded value with `(text "name")` while retaining the original source spelling.
Module pages and search include scalar arithmetic, comparisons, integer bit operations and both mutable and immutable array operations.
Function signatures retain declared `:effects` clauses.
The [release test](../../tests/help-examples.sh) checks the numbered examples and their imports with the installed launcher.
Only the formatting example imports `std/text`.
Wasmtime validates each compiled module and runs the exported checks for both array types.

Pass `--compiler FILE.wasm` immediately after `fetch`, `deps`, `eval`, `check`, `build`, `run`, `test`, `search`, `select`, `fix`, `locate`, `recover`, `effects`, `bindings`, `calls`, `type`, `definition`, `references` or `rename` to select the [standalone dX compiler](../guide/compiler.md#bootstrap-the-standalone-compiler).
Set `DX_COMPILER` to an absolute path to select a trusted compiler for a shell session.
An explicit `--compiler` takes precedence and an invalid selection fails without fallback.
Both selections use the supplied binary directly.
Use a compiler from the same revision as the launcher when requesting [source maps](mapping.md) or [Git dependencies](dependencies.md).
An older compiler can build a plain command yet return a different source map or fetch plan format.
If the launcher reports an incompatible response, omit `--compiler` and unset `DX_COMPILER`.

Without either override, the [launcher](../../dx) identifies a source checkout by the presence of [tools/bootstrap.sh](../../tools/bootstrap.sh).
A checkout uses `lib/dx.wasm` as a trusted seed to rebuild the current compiler.
The [checkout checks](../../tests/checkout-commands.sh) put a failing Node executable first on the search path and verify that a broken compiler edit stops both builds and tests.
The [release checks](../../tests/release-project.sh) verify that the distribution omits the shell bootstrap and uses the bundled command directly.

The build cache checks the seed and compiler input graph including standard library imports.
A cached self-build can reuse the seed digest when its bytes match exactly.
When a native installation cannot cache a loose file, the launcher asks the compiler for an explicit check result or sends the source to the [build host](../../tools/build-host.c).
An empty reply cannot certify a check or replace a previous build.
The checkout's JavaScript [standalone cache](../../tools/standalone-cache.mjs) uses the selected bytes for a cache miss.
The [test compiler](../../tools/test-compiler.mjs) verifies the command file again before publishing newly compiled tests.
Search, test and source query commands select the checkout compiler in the process that serves the request.
The [launcher checks](../../tests/local-compiler.mjs) count host starts and exercise failed rebuilds.
Each session keeps one compiler generation and a failed rebuild stops the new invocation.
If the seed is missing, commands that need a compiler stop with setup instructions.

`dx recover [--compiler FILE.wasm] [--wat] [--custom-descriptors] [--exports-json JSON] (FILE.wasm | FILE.wat | -) [EXPORT ...]` writes [recovered dX source](../../.claude/skills/dx/references/wasm-reader.md) to standard output.
The installed command uses the bundled reader and treats the input module as data.
Use `--compiler FILE.wasm` or set `DX_COMPILER` to build the reader with a different compiler.
If the bundled reader is missing, the launcher can rebuild it from the installed sources.
The `--wat` flag selects WAT for stdin and files regardless of their names.
Pass `--custom-descriptors` before the input to allow ordinary cast branches between types in the same reference hierarchy.
The default rule requires the target to be a subtype of the source.
The default stdin format is binary, including when the header is malformed.
Use `--exports-json '["a\u0000b","run"]'` before the input to select names that include an embedded null.
The argument must be a nonempty JSON array of strings and cannot be combined with positional names.
Both forms preserve the first occurrence of each selected export.
A failed selection reports a diagnostic without emitting partial source.
Each WAT request runs the assembler at most once and discards partial output on failure.
WAT syntax diagnostics retain the input file name and source location.
Assembly drops source comments.
Header and section directory errors report the cause and zero-based byte offset in the binary.
Duplicate exports and unknown function indices identify the offending name or index.

A distribution uses its bundled binary directly.
The [distribution tool](../../tools/distribute.sh) copies a trusted compiler into a new directory with the launcher, standard library, editing parser and host tools.
The resulting directory can move independently of the source checkout.
Bash invokes the compiler through Wasmtime to build the helper commands and modules.
One batch rebuilds the supplied compiler and its resident companion while the other helpers compile.
The package includes the companion only when the rebuilt compiler matches the supplied bytes.
In that case a failure to build the companion stops publication.
Target discovery, dependency reporting and the three test helpers share a batch.
The flow checker, help reader and [example generator](../../support/operation.dx) share another.
The [batch decoder](../../tools/unpack-builds.dx) checks the compiled commands before the generator writes the numbered examples for the installed reader.
The packager creates the destination only after these steps succeed and refuses an existing path.
The [release script](../../tools/release.sh) adds the reproducible archive and checksums without invoking Node.
The [archive inventory](../../tests/release-files.txt) lists the fixed files.
The [download check](../../tests/release-downloads.sh) adds the standard modules, generated helpers and directories before comparing every archive entry.
It rejects duplicate names and compares each copied source with the checkout.
Only the browser host for [Dusk Ferry](../guide/installation.md#play-dusk-ferry) ships JavaScript, in `frame.mjs` and `voyage.mjs`.
The [launcher comparisons](../../tests/launcher-reference.sh) restore the JavaScript references and their two Wasm modules only in a private test copy.
The [clean bootstrap test](../../tests/bootstrap.mjs) rebuilds that file from a trusted seed and runs examples and tests with no compiler environment setting.
Formatting, inspection and running prebuilt Wasm bypass compiler selection.

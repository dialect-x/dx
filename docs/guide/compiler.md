# Compiler usage

[Documentation](../index.md#walkthroughs) · [Quick start](../../README.md#quick-start) · [Glossary](../glossary.md)

For a first build, follow the [quick start](../../README.md#quick-start) or [bootstrap from a local seed](#bootstrap-the-standalone-compiler).
Run `node tests/bootstrap.mjs lib/dx.wasm` to verify the [self-hosting milestone](../../spec.md#self-hosting).
The bootstrap builds a compiler command that rebuilds itself byte for byte in Wasmtime.
The rebuilt command then emits a single WasmGC module containing the compiler and its in-memory host interface.
The test supplies that module with a snapshot of the compiler and standard library sources.
The clean bootstrap checks that the in-memory compiler reproduces its own WasmGC bytes.
The final in-memory generation rebuilds the original WASI command byte for byte.
The test also checks that edits, deletions and failed requests leave the compiler ready for the next program.
The test uses the rebuilt compiler to build the JSON command used by `./dx select` and the scanner used by `./dx search`.
It runs the JSON command in Wasmtime with WASI input and output and compares both tools with their production counterparts.
The rebuilt compiler also builds [find-files](../../tools/find-files.dx), [test-report](../../tools/test-report.dx) and [locate](../../tools/locate.dx).
These commands exercise directory traversal, argument parsing and typed JSON decoding.

## Bootstrap the standalone compiler

With a compatible local Wasm seed you can rebuild the compiler and run its dX tests.
Install Wasmtime 48 and curl.
Use Bash 5 on Linux amd64 or ARM64 and the system Bash on Apple Silicon macOS.
Keep Perl available on macOS for publishing the completed directory.
Run `tools/bootstrap.sh` from a fresh checkout to build the full toolchain.
It downloads the [pinned seed](../../tools/seed.txt), verifies its SHA-256 digest and creates a new `lib` directory containing `dx.wasm`, `adapter.wasm`, `bootstrap.wasm` and the [evaluation helpers](../spec/evaluator.md) listed in [the helper manifest](../../tools/eval-helpers.txt).
The command rebuilds itself and the [dX driver](../../tools/bootstrap.dx) passes the same source snapshot to the in-memory compiler.
The compiler builds the evaluation helpers in one batch and the [dX decoder](../../tools/unpack-builds.dx) checks each frame and its Wasm section boundaries.
The directory appears only after every helper succeeds and both compiler outputs match byte for byte.
This bootstrap runs without Node.
For an offline build, pass a new directory and a trusted WASI compiler command.

```sh
tools/bootstrap.sh verified /path/to/seed.wasm
```

### Update an existing checkout

The pinned v0.25.0 binary predates [source exports](../../.claude/skills/dx/references/language/namespaces.md#source-exports).
If your existing `lib/dx.wasm` is that binary, use it to build a reader for the current sources.
The following commands keep the original under a separate name.
Run them once from the repository root with no builds in progress.

```sh
set -eu
unset DX_COMPILER
link lib/dx.wasm lib/dx-v0.25.0.wasm
tools/bootstrap.sh --command lib/next.wasm lib/dx-v0.25.0.wasm
mv lib/next.wasm lib/dx.wasm
./dx check app/hello.dx
```

The [bootstrap](../../tools/bootstrap.sh) recognizes the exact release digest and builds an intermediate reader from a temporary copy of the compiler and standard library.
The reader then compiles the checkout sources with their actual declarations.
A fresh `tools/seed.sh` installation performs this step automatically.
Pass an explicit output path to `tools/seed.sh` to save the original release binary for offline use.
For existing projects see [upgrading the source](../../releases/v0.26.0.md#upgrading-from-v0250).

### Select a checkout compiler

To start from a compiler alone, install wasm-tools and run these commands from the root of a fresh checkout.

```sh
tools/seed.sh
./dx check app/hello.dx
./dx run app/hello.dx checkout
./dx run --compiler lib/dx.wasm app/hello.dx pinned
```

The two runs print `checkout` and `pinned`.
Leave `DX_COMPILER` unset to try changes under `compiler/` with `./dx check`, `./dx run`, `./dx build`, `./dx test` or `./dx eval`.
Use `--compiler lib/dx.wasm` to compare the same program with the installed checkout reader after a change.
Both selections work without Node on Linux amd64, Linux ARM64 with Bash 5 and Apple Silicon macOS.
The [portable checkout checks](../../tests/checkout-portable.sh) run on [native Linux ARM64 and Apple Silicon runners](../spec/self-checks.md#release-checks).
The full integration suite uses Node for independent comparisons.

For repeated command builds, run `tools/bootstrap.sh --cached-command NEW.wasm lib/dx.wasm` with a new output path each time.
This is the automatic build used by the checkout launcher on Apple Silicon.
Search, selection, type inspection and Wasm recovery can reuse a verified command from an earlier build.
The bootstrap hashes the compiler sources in parallel with the seed and standard library.
It checks both results and keeps the same cache keys as a serial build.
A cache hit skips copying the seed and sources.
On a miss, the bootstrap hashes the private copies used for the build so an edit during lookup cannot put a command under the wrong key.
The [checkout checks](../../tests/checkout-portable.sh) block a second compiler build while running these queries and a checked edit.
They also replace the seed and edit a compiler input without changing the file size or modification time.
The cache lives under `DX_CACHE_DIR` or the checkout's `_build` directory.
If you override `DX_CACHE_DIR`, use an absolute path.
The bootstrap checks the digest of a private copy before publishing that copy as the output.
An unavailable cache triggers a private build and a failed compiler edit stops the command.
Use `--command` to request an independent build.

Compare the adapter built with the launcher against the output of that independent compiler.
Both builds should produce identical Wasm.

```sh
(
  set -eu
  work=$(mktemp -d)
  trap 'rm -rf -- "$work"' EXIT
  export DX_CACHE_DIR="$work/compiler cache"
  ./dx build --module compiler/adapter.dx -o "$work/adapter.wasm"
  tools/bootstrap.sh --command "$work/command.wasm" lib/dx.wasm
  tools/bootstrap.sh --module "$work/reference.wasm" "$work/command.wasm"
  cmp "$work/adapter.wasm" "$work/reference.wasm"
)
```

### Test and evaluate in a checkout

Start from the repository root with the pinned seed in `lib/dx.wasm`.
Try an unsaved test and then compare both compiler selections on the [saved shipment example](installation.md#test-the-unpacked-archive).

```sh
printf '%s\n' '(test "order" (= (* 14 3) 42))' | ./dx test -
./dx test --list docs/guide/installation.md
./dx test docs/guide/installation.md
./dx test --compiler lib/dx.wasm docs/guide/installation.md
```

Both selections run `two full boxes` and `one spare`.
A failed compiler edit stops automatic selection.
You can keep testing the project with the explicit compiler while repairing the edit.
Use `./dx test --jobs 2` to run independent suites concurrently and report their results in discovery order.

Use the [evaluator](../spec/evaluator.md) to try a value and check its type.
The final command sends two expressions to the same compiler.

```sh
./dx eval '"dX"'
./dx eval --compiler lib/dx.wasm --type '"dX"'
printf '%s\n' '"dX"' '(text/code-unit-length "dX")' | ./dx eval --import std/text --stdio
```

The first command prints `"dX" : text/T` and the second prints `text/T`.
The last command returns a JSON reply for each expression.

```json
{"ok":true,"type":"text/T","value":"\"dX\""}
{"ok":true,"type":"i32/T","value":"2"}
```

Omit `--stdio` for plain output and multiline expressions.
The checkout builds display helpers on demand in a private directory and leaves the seed directory unchanged.
An installed toolchain uses its bundled helpers.

### Reproduce a downloaded toolchain

Use a checkout of the release tag and put the four downloaded files in `release/`.
Run these commands on Linux amd64 or Apple Silicon macOS with Bash and Wasmtime 48.
The [local check](../../tools/check-release.sh) compares each file with its checksum and checks that the archive contains the same compiler.

```sh
tools/check-release.sh --local release
tar -xzf release/dx-tools.tar.gz
tools/bootstrap.sh --check-package dx-tools
```

The last command downloads the [pinned seed](../../tools/seed.txt) and uses it to rebuild the compiler in a private directory.
For an offline check, append the path to a trusted compiler, such as `release/dx.wasm` from a verified release.
The [bootstrap](../../tools/bootstrap.sh) compares the command and in-memory compilers across generations.
It checks every evaluation helper against a separate batch build and compares the entire extracted tree with a newly packaged copy.
The extracted launcher must be executable and the tree can contain only regular files and directories.
Use a fresh extraction because running the launcher can create extra cache files.
The check leaves the extracted directory and the checkout's `lib` directory unchanged.

### Build a single compiler

To build just one compiler from a trusted WASI command, add `--command` or `--module` and choose a new output file.
These modes run the seed with a private copy of the compiler and standard library sources.
With a local command seed they need Bash, core utilities, a SHA-256 utility and Wasmtime.
The v0.25.0 transition also uses sed.
If wasm-tools is unavailable, the seed builds a [dX interface reader](../../tools/bootstrap-interface.dx) and Wasmtime validates the new compiler without executing it.
Omit the final seed argument to download the pinned command.
Each build validates the result and checks the expected exports before creating the destination.
Use the directory build above when you need to verify that successive generations reproduce the same bytes.

```sh
tools/bootstrap.sh --command next-command.wasm /path/to/seed.wasm
tools/bootstrap.sh --module next-adapter.wasm /path/to/seed.wasm
```

To rebuild after a compiler edit without Node or a command seed, reuse the adapter and driver from a trusted directory build.
This adapter path requires wasm-tools.
The driver reads a fresh snapshot of `compiler/` and `std/` on each invocation.
Wasmtime preloads the adapter and links its `build-files` export to the driver.
Use a matching pair if the interface changes.

Other dX clients can pass the same entry path, path array and source array to `check-files` and `query-files`.
Each call opens a fresh workspace and requires one source per path.
Supply standard modules under their `std/` paths.
A successful check returns empty text and a failed check returns the diagnostic in `Err`.
For a query, append a one-based line, a one-based Unicode scalar column and a boolean selecting a definition (`true`) or type (`false`).
See the [callback driver](../../bench/callback-input.dx) for WasmGC import signatures.

For repeated editor queries, call `prepare-queries` with the entry, paths and sources.
The adapter checks the snapshot once and returns a callback in `Ok` or a diagnostic in `Err`.
Pass the callback an array of zero-based UTF-16 offsets and a boolean selecting definitions or types.
Each successful batch returns JSON text with one string or `null` per offset in the original order, including duplicates.
The callback holds its own snapshot and can answer more batches after the caller edits the source array.
The [definition benchmark](../../bench/definition-batch.dx) shows the callback type and a first batch.

Use `open-positions` for a mix of line and column queries, individual offsets and batches.
Pass the entry, paths, sources and a boolean selecting whether to verify all bodies before the first lookup.
Match the result with `(Ok [point [offset batch]])`.
Call `point` with a one-based line and Unicode scalar column, `offset` with a UTF-16 offset or `batch` with an array of offsets.
Append a boolean to each call to select definitions when true or types when false.
Single lookups return an empty string for a miss and batches return JSON with nulls.
The callbacks share the checked graph and a [cache](../../.claude/skills/dx/references/standard-library/maps.md#bounded-caches) of the 64 most recently used replies.
The [type driver](../../bench/type-adapter.dx) shows the import signature and callback order.

For structural navigation, pass the same three snapshot arguments to `open-selections`.
Call the returned function with a selector such as `(atom total)`.
It returns JSON text in `Ok` with each selected atom’s UTF-16 start and exclusive end offsets, type and definition.
A selector that matches no atoms returns `[]`.
Invalid selectors and matches that are not atoms return a diagnostic in `Err` and leave the callback usable.
The [pipeline benchmark](../../bench/pipeline.dx) compares navigation results across compiler revisions.

For sequential edits, call `prepare-editor` with the entry, paths and sources.
It checks the entry and returns a pair of callbacks in `Ok` or a diagnostic in `Err`.
Match the success case with `(Ok [edit inspect])`.
Pass `edit` a supplied file path and an array of [text changes](../../std/text-change.dx).
Each range uses zero-based lines and UTF-16 columns in the text produced by the preceding change.
The callback checks the original entry against the revised files and returns the complete edited file in `Ok`.
An unknown path, invalid range or failed check leaves the last accepted revision intact.
Pass `inspect` an array of zero-based UTF-16 offsets in the latest accepted entry.
It returns JSON text in `Ok` with one object per offset, including duplicates, or a diagnostic in `Err` for an invalid offset.
Each object contains `type` and `definition`, with `null` for missing answers.
A successful dependency edit updates both fields even if the entry text is unchanged.
The [edit benchmark](../../bench/snapshot-edit.dx) shows how to import the callback pair and query a moved definition.
Rebuild adapters and clients that used the earlier edit-only export.

For local rename previews, `prepare-renames` accepts the same entry, paths and sources and returns a callback in `Ok`.
It copies the file table immediately and opens the entry on the first preview.
Call the callback with an original UTF-16 offset and a replacement name to receive the complete revised source in `Ok` or a diagnostic in `Err`.
Each preview starts from the original source, including after a rejected rename.
The [rename driver](../../bench/rename.dx) checks every preview against independently applied edits.

```sh
tools/bootstrap.sh --command edited.wasm --from-adapter verified/adapter.wasm verified/bootstrap.wasm
tools/bootstrap.sh --module edited-adapter.wasm --from-adapter verified/adapter.wasm verified/bootstrap.wasm
```

For a fresh checkout, `tools/seed.sh` installs the pinned command directly at `lib/dx.wasm` without Node.
The installer uses Bash, curl, link and either sha256sum or shasum.
It refuses to replace an existing file.
Use `tools/seed.sh FILE.wasm` to install the same seed at a new path.
Use `tools/seed.sh --latest FILE.wasm` to try the latest release with its own checksum.

Run `node tools/test-discovery.mjs` after installing the seed to build the dX test discovery module in the checkout cache.
Directory tests reuse it while its source inputs match.
Cached directory listings hash the saved source bytes and decode text only when a test or example needs it.
Repeat preparation after editing the discovery module or its dependencies.

For an offline checkout with a trusted local command, use the shell bootstrap.

```sh
unset DX_COMPILER
mkdir -p lib
tools/bootstrap.sh --command lib/dx.wasm /path/to/seed.wasm
./dx run app/hello.dx "Hello from dX!"
```

The bootstrap command creates a new file and refuses to overwrite an existing compiler.

To reuse a trusted [in-memory compiler](embedding.md) with its matching dX driver, build a verified pair once and keep both files together.
This workflow also requires wasm-tools.

```sh
tools/bootstrap.sh verified /path/to/seed.wasm
tools/bootstrap.sh --module next-adapter.wasm --from-adapter verified/adapter.wasm verified/bootstrap.wasm
tools/bootstrap.sh --command next-command.wasm --from-adapter next-adapter.wasm verified/bootstrap.wasm
```

Install only a command with `build-inputs` support at `lib/dx.wasm` and keep the adapter for JavaScript hosts.
The launcher still uses Wasmtime for standalone compilation and script execution.
On first use, `./dx` compiles `compiler/lookup.dx` with that seed.
Later invocations reuse the build until the seed or an input changes, including imported standard library sources.
A failed rebuild reports the error and stops.
Restart a running session to pick up a new compiler.
You can clear `_build` without losing `lib/dx.wasm`.

## Choose a specific compiler

To use a fixed compiler directly and skip local rebuilds, select it for the current shell.

```sh
work=$(mktemp -d)
tools/bootstrap.sh --command "$work/dx.wasm" /path/to/seed.wasm
export DX_COMPILER="$(cd "$work" && pwd)/dx.wasm"
./dx search 'fn main' app/hello.dx
./dx select '(form fn main)' app/hello.dx
./dx check app/hello.dx
printf 'check\ntype 5 5\ndefinition 6 6\n' | ./dx check --stdio app/hello.dx
./dx type app/hello.dx 5 5
./dx definition app/hello.dx 6 6
./dx run app/hello.dx "Hello from dX!"
./dx test
```

To verify a local seed against the checkout, run `node tests/bootstrap.mjs /path/to/seed.wasm`.
It compares successive compiler builds, runs the dX tests and documentation examples and executes a mapped script in a temporary workspace.
Add `--save-command FILE.wasm` to save the verified standalone compiler or `--keep-adapter FILE.wasm` to save the in-memory compiler.
Both options can be used together with distinct new paths outside the checkout.
The test saves the outputs only after all requested checks pass.
For the next compiler edit, pass the saved command to `tools/bootstrap.sh --command OUTPUT.wasm SAVED_COMMAND.wasm`.
The launcher continues to use its ordinary command seed.

On Linux x86-64, add `--native` to verify packaging, runtime grants and mapped traps with the rebuilt compiler.
This also requires the [native build tools](scripts.md#native-build-tools), wasm-tools, Python 3 and the SQLite 3 shared library.

## Test with the rebuilt command

Choose a trusted compiler by absolute path so changing directories keeps the same selection.
An explicit `--compiler FILE.wasm` immediately after the command overrides the shell setting for one invocation.
An invalid compiler selection stops the command.
To inspect the generated module as text, run `./dx build app/hello.dx --format wat`.
Standalone WAT output requires `wasm-tools` on your path.
Standalone builds and runs support `--source-map` without a WAT assembler.
For a profiler that reads Wasm function names, use `./dx build --module api.dx --source-map -o api.wasm` and keep `api.wasm.map` beside the binary.
Run `unset DX_COMPILER` to restore automatic selection.
If the seed is missing, run `tools/seed.sh` from the checkout root or supply a trusted compiler explicitly.
Use a trusted compiler because Wasmtime gives it access to the source workspace and this checkout’s `std/` directory.
Scripts receive their own runtime grants separately.
The standalone compiler resolves local library imports when `lib.dx` sits beside the entry file.
The workspace defaults to the entry directory.
For [sibling libraries](../../.claude/skills/dx/references/commands/dependencies.md), grant their shared parent explicitly with `./dx run --compiler "$work/dx.wasm" --workspace . calculator/main.dx`.
Use `./dx deps --compiler "$work/dx.wasm" --workspace . calculator` to inspect the same graph.
For pinned Git libraries, run `./dx fetch --compiler "$work/dx.wasm" --locked calculator` to install an existing lockfile.
Subsequent builds verify the cached sources offline.
The standalone compiler runs all discovered `*.test.dx` suites in this checkout.
Pass a Markdown path explicitly to run its named examples, as in `./dx test --compiler "$work/dx.wasm" README.md`.

## Rebuild and verify a compiler

Keep the standalone `dx.wasm` from a [release](https://github.com/dialect-x/dx/releases) as a seed for the next build.
The shell bootstrap uses Wasmtime to compile the checkout and requires a new output path.

To build a separate compiler from the latest release, run `tools/seed.sh --latest release.wasm` followed by `tools/bootstrap.sh --command dx.wasm release.wasm`.
The installer compares the downloaded bytes with `dx.wasm.sha256` before publishing the seed.
This detects corrupt downloads and mismatched release files.
You still need to trust the release publisher.
Supply a trusted local command after the output path for an offline build or an older checkout.
For a reproducible build, use the pinned seed from the [quick start](../../README.md#quick-start).

Use [the compiler guide](../../.claude/skills/dx-compiler/references/lookup/command.md#building-a-wasi-command) to compile a different entry or emit a library.
Run `node tests/signatures.mjs --emit` to compare the dX command with the rebuilt in-memory compiler across the emission suite.
Run `tests/run-wasm.sh` from the checkout for the standalone module, CLI, runtime and ABI suites.

## Run focused tests

The [standard library](../../std) is written in dX.
For example, `(import std/list) (import std/option) (option/value-or (list/head (list/prepend 42 (list/empty))) 0)` compiles a program that returns 42.

For a short feedback loop, run `./dx test --filter "test name" FILE.test.dx` and a focused WasmGC group.
For example, `tests/run-wasm.sh iterators float-recovery` runs the same iterator and floating-point round-trip assertions used by the full suite.
Use `gc-recovery` for GC references, records, arrays and function tables, `callback-recovery` for nested typed function references, `atomic-recovery` for atomic memory, `continuation-recovery` for continuations and suspension handlers, `simd-recovery` for vector arithmetic and memory round trips, `wasm-bodies` for instruction decoding and expression recovery, or `wasm-interface` for module declarations and interop.

Run `tests/commands.sh --list` to find command checks.
Pass one or more groups to focus on a change, for example `tests/commands.sh check-edits launcher`.
Use `tests/commands.sh --native --timings` for the full suite with native packaging and per-group timings.
Both runners use the current dX sources and reuse the compiler until its inputs change.
Pass `--compiler FILE.wasm` to select a particular build.
Use `--jobs 1` to run serially.
[Command test guide](../../.claude/skills/dx-compiler/references/tooling/commands.md)

The `csv` test group uses Python 3’s standard CSV reader as an independent check.

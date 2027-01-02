# Running and distributing scripts

[Documentation](../../../../../docs/index.md) · [Commands and scripts](../commands.md) · [Glossary](../../../../../docs/glossary.md)

Use `./dx help` to browse commands and `./dx help run` for command syntax.
Search the [command catalog](../../../../../docs/spec/documentation.md) with `./dx help --commands --watch` to find a command from a flag.
Pipe `./dx help --sexp --commands --watch` to `./dx select --forms '(form usage)' -` to see every matching command's syntax without line wrapping.
List modules with `./dx help std`, browse signatures with `./dx help std/array` and read a declaration with `./dx help std/array/maybe-get`.
Use `./dx help std/argument/parse` to see a declared `:effects []` bound.
Help shows written bounds while `dx effects` follows calls in a checked program.
Module pages show example calls and their types under built-in operations.
Use `./dx help std/i32/less-equal-unsigned` for an unsigned comparison that needs no import.
Use `./dx help std/text/format` for a variadic example and its required import.
Compare `./dx help std/immutable-array/get` with `./dx help std/immutable-array/maybe-get` for trapping and checked lookups.
Quote shell metacharacters when looking up a symbol, as in `./dx help 'std/i64/*'`.
Use `./dx help --search TERM` to search public names and documentation without building the compiler.
On Linux amd64 a checkout with `lib/dx.wasm` prepares the reader and built-in examples on the first documentation request.
Later requests reuse them while the inputs match.
Before seed installation, [offline help](../../../../../docs/spec/documentation.md) needs Wasmtime for declaration queries and only Bash for the module list.

Use `./dx help --library DIR [--search TERM]` to [inspect a library](../../../../../docs/spec/documentation.md#library-help) with the compiler installed.
The reader uses the library name from `lib.dx` and follows only its exposed module paths.
To see the caller's names, use `./dx help --library DIR --dependency NAME` with a direct nickname from `DIR/lib.dx`.
Add `--workspace ROOT` after the name for a sibling library.
For a Git dependency, [fetch the locked snapshots](dependencies.md) before requesting help.
To [review an update](dependencies.md#reviewing-a-changed-lock) before accepting it, put `--candidate FILE` immediately after the nickname and before any workspace or search option.
Append `--search TERM` to search those qualified names and their documentation.
Add `--sexp` before `--library` for signatures with full Markdown and stable qualified names.

Use `./dx help --file FILE [SYMBOL | --search TERM]` to inspect public top-level declarations without checking the source, loading imports or running the module.
Pass `-` for stdin, including unsaved edits.
A module summary shows the first line of each declaration’s documentation.
A symbol lookup shows the full Markdown.
Search matches public names and full Markdown case-insensitively and prints a summary for each match.
Add `--sexp` before `--file` to keep signatures, documentation and original locations for matching declarations.
The reader omits function bodies, private declarations, opaque layouts, initializers and segment contents.
Use `./dx check` separately to validate the program.

Add `--sexp` before the library topic or `--search` to get one `(module "std/NAME" ...)` form per matching module.
An optional `(doc "MARKDOWN")` header precedes the members.
Each `(member "std/NAME/SYMBOL" SIGNATURE (doc "MARKDOWN"))` contains a declaration without its body or a `(builtin CALL TYPE)` example.
For `text/format`, the type is the result of the example call because the operation accepts any number of arguments.
Documentation stays inside strings so examples in the prose cannot match a declaration query.
Modules appear in name order and members retain declaration order followed by built-ins.
For `--sexp --file FILE`, the supplied path replaces `std/NAME` in both forms.
Stdin uses `<stdin>` and local files never inherit standard built-ins.

Each local member includes `(location LINE FORM-OFFSET NAME-OFFSET)` between its signature and documentation.
The one-based line and first offset point to the opening parenthesis.
The second offset points to the name token, including inside a generic parameter list.
Both offsets count UTF-16 code units from zero in the original source.
Use the name offset with `dx type --with-definition FILE --offsets N` on the same revision.
A name can appear on a later line than its declaration.

```sh
./dx help --file support/catalog.dx catalog
./dx help --library examples/limits --search overlaps
./dx help --library examples/viewer --dependency limits --workspace . --search overlaps
./dx help --sexp --file - --search 'structured local' < support/catalog.dx | ./dx select --forms '(form location)' -
./dx help --sexp --file support/catalog.dx catalog | ./dx select --forms '(child (form member) (form location))' -
./dx help --sexp --file - < support/catalog.dx | ./dx select --forms '(form fn)' -
./dx help --sexp std/immutable-array
./dx help --sexp --search maybe-get | ./dx select --forms '(form fn maybe-get)' -
./dx help --sexp std | ./dx select --forms '(enclosing (form member) (child (form member) (clause :effects [])))' - |
  ./dx select --forms '(child (form member) (text))' -
```

The final pipeline prints the quoted paths of members whose signatures explicitly declare an empty host bound.
Using `child` excludes nested callbacks that declare their own bounds.

Run `dx upgrade` only through the [managed launcher](../../../../../README.md#quick-install).
Start with [`dx upgrade --check`](../../../../../docs/guide/installation.md#check-for-a-different-release) to compare the recorded archive digest without switching.
Status 0 means the archive matches and 3 means it differs.
Use [`dx upgrade --release vX.Y.Z`](../../../../../docs/guide/installation.md#install-a-specific-release) to select one version and add `--sha256 HEX` to compare the archive with a saved digest.
After the digest, add [`--archive FILE`](../../../../../docs/guide/installation.md#install-from-a-saved-archive) to use a local copy offline.
The next plain `dx upgrade` uses the latest release.
From v0.54.0, choose [private host tools](../../../../../docs/guide/installation.md#choose-the-host-tools) with `--tools runtime` or `--tools native` before `--release`.
Plain upgrades preserve this choice.
[Save the release and host downloads](../../../../../docs/guide/installation.md#save-dx-for-an-offline-machine) with `dx upgrade --save kit.tar`.
For a different host, add `--target linux-amd64`, `--target linux-arm64` or `--target darwin-arm64`.
Add `--tools native` for the SDK and validator.
To copy the active release offline, use `dx upgrade --save kit.tar --installed`.
This checks the original dX archive and cached downloads and keeps private native tools by default.
Check the printed digest before extracting the kit and run `bash dx-offline/install.sh` at the destination.
Use `dx doctor` to check the selected Wasmtime and `--tools system` to return to the copy on your search path.
Use `bash tests/install.sh RELEASE_DIRECTORY` to exercise updates with local archives in a temporary home.
On Linux amd64 this check blocks Node and simulates failure during the final launcher rename.
Append `--native` with the Wasmtime C API SDK configured to check managed session setup and rollback when the C compiler fails.
The [release checks](../../../../../tests/release-loop.sh) run the same external project through the upgraded launcher and the unpacked bundle with fresh caches.
Run `tests/release.sh RELEASE_DIRECTORY --native` to check both routes.

To try a [standalone compiler](../../../../../docs/guide/compiler.md#bootstrap-the-standalone-compiler), put `--compiler FILE.wasm` immediately after `fetch`, `deps`, `eval`, `check`, `build`, `run`, `test`, `search`, `select`, `fix`, `locate`, `recover`, `type` or `definition`.
For example, `./dx run --compiler dx.wasm examples/hello.dx world` prints `world`.
For a whole shell session, set `export DX_COMPILER="$PWD/dx.wasm"` and run ordinary commands like `./dx check examples/hello.dx`.
The path must be absolute and readable.
Pass `--compiler FILE.wasm` to override the setting once or `unset DX_COMPILER` to restore the default.
The [standalone distribution](../../../../../docs/guide/installation.md) defaults to its bundled compiler.
A source checkout builds the current compiler from its own `lib/dx.wasm` when present.
Explicit compiler paths bypass this rebuild.
On Linux amd64, loose `.dx` runs and ordinary Wasm and WAT command builds can share a verified compilation with a current explicit compiler without Node.
The same applies to extensionless scripts starting with `#!`, including scripts that import a sibling `.dx` file with the same name.
With `--module`, Wasm and WAT builds share a separate compilation that preserves module exports.
The launcher checks the current clock and process grants at execution.
The launcher checks the seed and imported sources before reusing a cached build.
Restart resident sessions after compiler edits.
If the seed is missing, run `tools/seed.sh` in the checkout root.
Use a trusted compiler because it receives the source workspace and the launcher’s standard library directory.
The script itself needs separate grants.
This path supports Wasm, WAT and native builds.
For a command that imports a sibling library, run `dx run --workspace . app/main.dx` from the workspace root.
On Linux amd64 with the native hosts installed, library builds and runs can share a verified command under `dx-library-build-v1`.
This path supports WASI Preview 1 functions, the [monotonic clock](grants.md#monotonic-clock) and [child processes](processes.md#child-processes).
For a portable library command using WASI Preview 1, the clock, processes or loopback TCP, the [library cache](../../../../../docs/spec/launcher.md#library-commands) can share plain Wasm builds and runs even with `--compiler` or `DX_COMPILER`.
Use a fresh absolute `DX_CACHE_DIR` when comparing against an independent compilation.
The general runner shares unmapped builds and runs in `_build/dx-standalone-v2/`.
The launcher verifies the compiler, workspace and input contents on each invocation and applies the current runtime grants.
It compiles again if a record is missing, damaged or stale.
For `--format wat`, the launcher runs `wasm-tools print` on the validated Wasm binary.
A build of `FILE.dx` writes `FILE.wasm`, `FILE.wat` or `FILE.bin` beside the source by default.
Use `-o FILE` to choose a path or `-o -` for a one-shot command or module build that writes Wasm or WAT to stdout.
One-shot command and module builds reject an existing `.dx` file as the destination, even if the entry never imports it.
Build sessions, source maps, components and native builds require file output.
Use `-o ./-` for a literal file named `-`.

Use `-` as the source for `check`, `type`, `definition`, `references`, `rename`, `effects`, `calls` and `bindings` to inspect generated code.
Diagnostics and local definitions use `<stdin>`.
For multiple positions in one generated program use `dx definition - --offsets N ...` or `dx type - --offsets N ...` to share the compiler startup and check.
Count offsets in UTF-16 code units, including comments and line endings.
Use `--workspace DIR` to grant local imports.
Pipe the preview from `dx rename - LINE COLUMN NAME` into `dx check -` to check an edit without a temporary file.

Use `dx build -` to read a command from stdin or `dx build --module -` to read a module.
Command builds require `main` and omit unreachable helpers and imports.
Wasm and WAT default to stdout.
Use `-o FILE` to save the result or to build a native command.
Standard imports and inline namespaces work directly.
For a loose local import such as `(import helper)`, use `dx build --workspace DIR --module -` with `DIR/helper.dx`.
The virtual entry has no adjacent `lib.dx`.
Use a named buffer or saved entry for manifest dependencies.
Source maps and resident `--stdio` sessions require a file path without a stdin buffer.
An empty stream or invalid UTF-8 fails before any module is written.
The standalone compiler supports `--source-map` for portable builds and script runs.
It maps instructions directly from the binary and requires no WAT assembler for source maps.

## Named source buffers

Use `--stdin-file FILE.dx` in place of `-` to check or build the text of an unsaved file in an existing directory.
The file may be absent or have different contents on disk.
For a library, the adjacent `lib.dx` resolves aliases and `--workspace` can include sibling dependencies.
For a loose file, local imports start in its own directory.
These commands use the same draft and write only the requested module.

```sh
./dx check --workspace . --stdin-file app/edited.dx < draft.dx
./dx build --workspace . --module --stdin-file app/edited.dx -o module.wasm < draft.dx
```

Omit `--module` to build a command with a `main` function.
Use [named test buffers](tests.md) to run tests in the draft.

Use `--stdin-import MODULE.dx ENTRY` to build a saved consumer against a draft of one [direct or transitive import](../../../../../docs/spec/commands.md#checking-a-change-to-an-imported-module).
For example, try a new implementation of the price module in the [discount example](../../../../../docs/guide/inspection.md#test-a-module-before-saving-it).

```sh
dx build --stdin-import shop/src/price.dx shop/quote.dx -o preview.wasm < draft.dx
wasmtime preview.wasm
```

Both kinds of buffer send Wasm or WAT to stdout by default and require `-o FILE` for a native build.
Use `--find-library` after the workspace and before `--module` or any native grants to look for an enclosing library.
This search also works with [proposed dependencies](../../../../../docs/spec/commands.md#building-a-caller-before-accepting-a-lock).
Use `dx build --candidate DIR shop/quote.dx -o preview.wasm` to compile the saved caller with a proposed manifest and lock.
Pass a lock file or `-` instead to keep the manifest.
Choose a fresh output path for each preview or omit `-o` for Wasm or WAT on stdout.
For a component, run `dx build --candidate DIR --target NAME -o preview.wasm` in the project directory.
A component preview always needs a new file, including with `--module` before `--candidate`.

## Building commands and modules

For a quick type check, put a single expression such as `(+ 40 2)` after any imports and run `./dx check FILE`.
The expression must produce `i32/T`.
For `./dx run` or ordinary `./dx build`, write a command with an explicit `(fn main [] unit/T ...)`.

Use `./dx build --module FILE.dx` to [call dX from a Wasm host](../../../../../docs/guide/wasm.md).
Place `--module` after any compiler and workspace selection and before the source path.
For [JSON settings](../../../../../docs/spec/data-imports.md#check-a-settings-file-directly), run `./dx check settings.json` before importing the file.
Building it directly with `./dx build --module settings.json` exports a getter for every key.
For a [CSV table](../../../../../docs/spec/csv-imports.md), `./dx build --module labels.csv` exports an immutable text array getter for each column.

Public monomorphic functions become exports alongside any explicit exports.
Add `(module/exports explicit)` to expose only the declared exports.
An entry expression exports a function named `main`.
The compiler adds no `_start` wrapper.
Use `-o OUTPUT` to choose a destination or `--format wat` to inspect the module.
Use `--source-map` with a file and Wasm output to keep function names and write a [source map](wasm.md#source-maps).
Native builds require command mode.
For a workspace library, use `dx build --workspace . --module app/api.dx -o api.wasm`.
On Linux amd64 the [native publisher](check.md) can build library commands and modules without Node and verify saved Wasm before reuse.
The general runner keeps plain modules in `_build/dx-modules-v2/` separately from commands.
For repeated loose-file Wasm builds on Linux, it can verify a module in `_build/dx-module-v1/` or share the command in `_build/dx-run-v1/` with `dx run`.

Ordinary `./dx build` binaries omit the Wasm `name` section.
Use an explicit `(module/name "daily counts")` to retain the module name with either compiler.
The compiler retains function names for `--source-map`.
Standalone traces use local names in the entry file and the defining namespace for imported functions.
For example, `support/capture<i32/T>/lambda@39` identifies a closure in the integer specialization of `support/capture`.
The suffix counts UTF-16 units from the beginning of the defining file to the opening parenthesis of the lambda.
Use the source map for the actual failing line and column.
Generated adapters have names but no source range.
When testing tree shaking, compare ordinary binaries and inspect imports and exports.
Generated WAT identifiers can change when a dead declaration shifts the original indices.
For local or capture pruning, pair a byte comparison with an execution test that leaves a live binding after a removed one.
Include ignored handler payloads and a side effect or trap in an unread binding.

Set `DX_CACHE_DIR` to an absolute private directory to relocate dX command, compiler, module, test and tooling caches.
The launcher and Node workers use the same directory across working directories.
Project dependency snapshots stay in `_build/dx-deps`.
For disposable jobs, keep the cache inside a unique temporary directory and remove it when the last child exits.

```sh
(
  work=$(mktemp -d) || exit 1
  trap 'rm -rf -- "$work"' EXIT
  export DX_CACHE_DIR="$work/cache"
  ./dx test tests/vector.test.dx
)
```

The launcher checks the compiler binary and the contents of the entry and every file import read by the compiler.
[Local library](../language/namespaces.md#local-libraries) manifests are compiler inputs too.
Cached commands, tests and resident checks track creation and deletion of the optional entry manifest as well as edits to existing manifests.
Redirecting a nickname to another library already in the graph counts as an import change even if all source files are unchanged.
Changes to a command’s arguments or its directory grants take effect at launch.
On Linux with `sha256sum` and `wasm-tools`, a previously run loose script can return directly to the dX compiler after an edit.
This also works on macOS with `sha256sum`, `wasm-tools` and Perl.
The launcher validates the newly compiled command before running it.
A loose Wasm or WAT build can publish a command with custom imports without starting Node.
Unused imports disappear before the compiler decides whether to cache the command for direct execution.
Running a script with retained function imports outside WASI Preview 1 uses the ordinary host selection path.

On Linux amd64 the installed runners combine a directory grant with the monotonic clock, child processes and explicit environment grants.
Each invocation reads the current values of the granted variables.
A directory grant changes what the Wasm guest sees at `.`.
A child process keeps the launcher’s working directory and runs with the host user’s access.
On Apple Silicon macOS and Linux ARM64, use `bash tools/build-host.sh` to [prepare runners](../../../../../docs/guide/scripts.md#native-build-tools) for directory grants, [process imports](processes.md#child-processes) and [loopback TCP](processes.md).
They also accept clock and environment grants.
A missing runner selects a temporary C build.
The temporary runner links the SDK’s `libwasmtime.dylib` on macOS or `libwasmtime.so` on Linux when available and falls back to `libwasmtime.a`.
It reads the validated module on a separate descriptor, closes it before execution and leaves stdin available to the script.
When the SDK supports caching, the host uses Wasmtime’s default compilation cache for guest code.
The temporary executable takes the linked runtime’s timestamp so separate processes share the same engine cache directory.
Cache configuration errors leave execution available without caching.
Native packages always embed the Wasm and static runtime.
See [launch timings](../../../../../bench/launch.md#source-scripts-with-host-grants).

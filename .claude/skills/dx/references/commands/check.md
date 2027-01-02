# Formatting, checking and build sessions

[Documentation](../../../../../docs/index.md) · [Commands and scripts](../commands.md) · [Glossary](../../../../../docs/glossary.md)

`dx fmt` requires Bash and Wasmtime.
Use `./dx fmt -` to format dX from stdin and print the full result, even when unchanged.
Use `./dx fmt --check -` to check the same input without printing source.
Supply stdin on its own.

Use `./dx fmt FILE...` to format one or more files with two-space indentation.
Pass related files together to share one Wasm instance, for example `./dx fmt std/formatter.dx tests/formatter.test.dx README.md`.
You can mix source files and [Markdown examples](tests.md#testing-markdown).
Paths resolve from the caller’s working directory.

`./dx fmt --check FILE...` leaves files unchanged.
It prints each path that needs formatting and any diagnostics to stderr in argument order.
It exits with status 1 if any input needs formatting or fails to load or format.

Write mode reads and formats every input before changing any file.
An input error leaves the entire batch untouched.
A filesystem failure during writing can leave earlier files updated.

In a checkout, formatting uses the cached [dX formatter](../standard-library/source.md#source-formatting) built with `lib/dx.wasm`.
On Linux with `sha256sum`, `./dx fmt -`, checks on stdin or a list of regular files and `./dx fix` previews can reuse one compiled command after verifying its inputs.
The installed command bundles the same dX formatter.
File checks pass the requested files on standard input without granting access to their directories.
With Bash and Wasmtime, the installed launcher checks named files without Node, including inputs outside the batch limits.
Explicit checks treat any filename except one ending in `.md` as dX source, including `lib.dx` manifests, `.sexp` files and [extensionless scripts](targets.md).
For example, run `./dx fmt --check examples/dusk/lib.dx examples/dusk/scene.dx`.
The Markdown suffix accepts any combination of uppercase and lowercase letters.
Use `./dx fmt --check std` for the standard library or `./dx fmt --check .` for the entire checkout without Node.
Directory checks visit regular dX and Markdown files in depth-first name order and skip symlinks, `_build`, `node_modules` and hidden directories except `.claude`.
You can mix directories and named files in one check.
Use `./dx fmt std tests` to format both directory trees or `./dx fmt .` to format the whole checkout.
For writes, pass directories and individual files in separate commands.
The formatter checks every directory in the same command before writing changes in place.

The [launcher](../../../../../docs/spec/launcher.md) groups up to 64 files totaling at most 512 KiB for each formatter invocation.
The Linux amd64 native build host can send longer lists in a single stream of up to 8 MiB including the length headers.
It records each file’s byte range and decodes each one independently, so a partial UTF-8 sequence cannot continue in the next file.
On Linux, `./dx fmt FILE` can also use this formatter to update any of these regular files.
With the Linux amd64 build host, multiple regular files can share one formatter for writes up to 8 MiB including four bytes per path.
A repeated path is written once and an edit or replacement detected before publication stops the batch.
Without the host, Bash 4.4 or newer can combine up to sixteen files of at most 64 KiB each and 256 KiB in total.
The launcher verifies the output lengths and compares each source snapshot with its open file before writing through the original descriptors.
For larger batches and named symlinks, the launcher stages sources and revisions in private temporary files.
Formatting a named symlink updates its target while directory scans skip symlinks.
Use `./dx fmt --compiler FILE.wasm --check FILE` to supply another trusted compiler.
With Wasmtime, this also works without Node for lists of files, directories and stdin.
Run `./dx fmt --compiler FILE.wasm -` to format stdin with that compiler.
On Linux, `./dx fmt --compiler FILE.wasm FILE...` uses the same batch limits and file checks as a multi-file write, even for one input.
Formatting ignores `DX_COMPILER`, so pass `--compiler` when the checkout has no seed.
The formatter can run while the compiler under development fails to build.
An unexpected, mismatched or unclosed delimiter or an unterminated string in dX source prevents all writes.
Both modes return status 1 with a path, one-based line and Unicode scalar column in the original input.
Use `dx check` for full syntax and type checking.

Use `./dx check FILE` to validate a library or script and its imports.
With dX v0.40.0 or later, use [`./dx check --all DIR`](../../../../../docs/spec/commands.md#checking-a-project) for every source and test in a project.
Pipe a proposed edit to `./dx check --workspace . --all --stdin-file prices/rate.dx shop` to find affected commands and tests without saving or running them.
If `dx check --help` lists `--all --candidate`, run [`dx check --all --candidate review shop`](../../../../../docs/spec/commands.md#checking-a-proposed-project) to catch remaining imports in untested modules before accepting a removal.
Add `--stdin-file shop/src/order.dx` after the proposal directory to try the unsaved repair with the same graph and all its project callers.
For repeated edits use [`./dx check --all --stdio DIR`](../../../../../docs/spec/commands.md#rechecking-a-project) and send `check` or `check-entry PATH_JSON SOURCE_JSON` on separate lines.
Read each reply's `ok` field and compare `reused` with `checked` to see how many source results were reused.
For a single command target, `./dx check .` keeps its existing meaning.
Use `./dx check --workspace . app/main.dx` to allow imports from sibling libraries inside the workspace.
On Linux amd64, single-file checks can check libraries without Node and reuse a successful check after verifying its inputs.
A single-file check is silent on success and reports compilation errors on stderr.
The compiler checks every function body in the entry and reachable project modules without rendering WAT.
[Standard imports](../../../../../docs/spec/lowering.md) supply declarations and signatures, so check a standard module directly to validate its bodies.
Checking never invokes the script.

A successful file check can be reused while the compiler, directory grants and all recorded source hashes still match.
Editing an unused import or changing the project manifest or lockfile invalidates the check.
On Linux with `sha256sum`, a previously checked loose file can go straight to the dX compiler after an edit.
On Linux amd64 and ARM64 the first loose `.dx` check can also use a current compiler selected with `--compiler` or `DX_COMPILER` without Node.
The next check verifies the contents that the compiler actually read.
Errors and piped inputs are checked afresh.

For a loose file in this installation’s standard directory, `check`, `type` and `definition` preserve its standard library namespace.
For example, `std/map.dx` belongs to `std/map` in the installation, while a project’s own `std/map.dx` remains a project source.
You can query the local declaration of `get` and still use `(get table size)` for field access.
Local type names stay unqualified.
An importing file sees them through its import alias.
[Cached standard checks](../../../../../docs/spec/launch-cache.md) keep the same namespace after an edit.

Use [`dx check --workspace . --as-module app/src/items.dx`](../../../../../docs/spec/commands.md#checking-a-file-as-a-library-module) when an imported member such as `items/select` needs its qualified name.
Place `--as-module` before `--stdio` or `--stdin-file` to check an unsaved edit in the same namespace.
For a command or test entry, `--find-library` resolves the same dependencies and keeps ordinary entry names.
Use either option with [a single inspection](types.md) to query a saved file or a named buffer without starting a session.

An unbound local can include a spelling suggestion.
For example, `(let count 3 coutn)` reports `unbound name 'coutn'. Did you mean 'count'?` at the misspelled token.
The checker looks for one visible name a single insertion, deletion, substitution or adjacent swap away.
It counts Unicode scalars and skips qualified names, spellings shorter than three scalars and ties.
The nearest binding shadows outer bindings before the checker filters for callables.
Calls with explicit type arguments consider only generic aliases.
[Record field suggestions](../types/records.md) use the same one-edit rule after checking visibility and mutability.
For enum cases the checker searches only the resolved enum.

For a qualified name the checker can suggest the local alias of a direct import.
With `(import model/item :as line)`, a call to `item/make` or `model/item/make` can suggest `line/make`.
The member must match exactly, be public and have the required declaration kind.
The checker skips ambiguous matches and leaves an already bound prefix alone.

Use `./dx check --workspace . --stdin-file app/main.dx` to check an unsaved revision from stdin.
The [named buffer](scripts.md#named-source-buffers) uses the imports and diagnostic path of the named file without replacing it.
Use [`--stdin-import MODULE.dx ENTRY`](../../../../../docs/spec/commands.md#checking-a-change-to-an-imported-module) to check a saved entry with a revision of a direct or transitive import instead.

Run `./dx check --stdio FILE` to keep a checker open for edits to one entry.
On Linux amd64 with Bash 5 and procfs, a checkout with only the compiler seed in `lib/` can start the [portable checker](../../../../../docs/spec/sessions.md) without Node.
On Linux amd64, run `tools/build-host.sh` to enable native check and build sessions with the Wasmtime C API SDK.
Loose files and local libraries can use the resident checker without Node.
This includes direct paths to regular files in `std/` and `compiler/` at the checkout root without a workspace or manifest.
A session keeps its initial compiler across saved edits.
If those edits prevent rebuilding the compiler, start a new native session with an absolute seed path such as `./dx check --compiler "$PWD/lib/dx.wasm" --stdio compiler/lookup.dx`.
Use `dx check --workspace . --stdio app/main.dx` to resolve sibling libraries within the workspace.
Without `--workspace`, the library resolves dependencies under its manifest directory.
A loose file always resolves local imports under its own directory.
Changes to the manifest or lockfile take effect on the next request, including requests with unsaved source.
Adding or removing the manifest or replacing a granted directory reopens the worker under the current grants.
If the directory is temporarily unavailable, the request fails and you can retry after restoring it.
Send `check` followed by a newline after saving.
To check an unsaved revision, send `check-source`, a space and a JSON string containing the entire entry.
Escape LF and CR inside JSON strings as `\n` and `\r`.
The `--stdio` protocols for `check`, `build`, `eval`, `search`, `select` and `test` use LF, CRLF or CR to end a request.
U+2028 and U+2029 inside a string are ordinary data.
Read replies through LF even when a string contains a Unicode line or paragraph separator.
The checker resolves imports from the original entry location and validates the current contents of all dependencies.
Use `check-source` on the named entry when module identity matters.
For example, `try/result` inside `std/result.dx` needs the identity `std/result` even when checking an unsaved replacement.
It never writes the revision to disk.

To [try a dependency edit](../../../../../docs/spec/commands.md#checking-a-change-to-an-imported-module) in the same session, send `check-import "src/price.dx" "(export/fn price [] i32/T 8)"`.
The first JSON string names a direct or transitive project import and the second supplies its complete source.
Use a `.dx` path relative to the import root, without `.` or `..` components.
By default, use the directory containing the entry.
For a library with `--workspace DIR`, use `DIR`.
With `--find-library` or `--as-module`, use the workspace or the working directory when no workspace was given.
Only the current request sees the dependency edit.
A plain `check` uses the saved files.

Append a space and a `type`, `definition`, `references`, `rename`, `patch`, `effects`, `bindings` or `calls` query to inspect either revision.
Queries and patches still target the entry when you supply an imported file.
Use the same arguments as a saved query, including `--with-definition` and `--select` where supported.
Offsets and spans refer to the decoded source in UTF-16 code units.
Repeat the draft and its path where applicable for each request that needs it.

For [several independent entries](../../../../../docs/spec/commands.md#checking-several-named-buffers), send `check-entry "app/main.dx" "(fn price [] i32/T 8)"` with dX v0.20.0 or later.
Use the same import root as `check-import` and omit the trailing query.
Read one reply before sending the next buffer so you can stop at the first error.
The next `check` still uses the original file.

The following session checks an invalid revision, inspects the corrected version and returns to the saved file.

```sh
./dx check --stdio examples/hello.dx <<'EOF'
check-source "(fn answer [] i32/T\n  true)"
check-source "(fn answer [] i32/T\n  42)" type --with-definition --select (atom answer)
check-source "(fn answer [] i32/T\n  42)" type --sexp --with-definition --select (atom answer)
check-source "(fn answer [] i32/T\n  42)" definition --offset 4
check
EOF
```

Each request writes one JSON line to stdout, either `{"ok":true}` or `{"ok":false,"diagnostic":"..."}`.
Requests run in order.
A diagnostic leaves the session available for the next edit.
Close stdin to exit.

Use `./dx check --compiler FILE.wasm [--workspace DIR] --stdio FILE` or set `DX_COMPILER` to run the same protocol with the standalone compiler.
Wasmtime keeps the compiler loaded and dX compares the current file bytes before reusing work.
The session keeps the current graph, up to 16 successful replies and one independent snapshot as a baseline for edits.
After an eligible public or private function body edit, checks, position queries and analysis reports can share checked functions from independent namespaces.
Generic functions and functions with explicit host permissions qualify when the header stays unchanged and the result type has no inference holes.
The checker revisits every importer because the new body can require different host permissions even when its type stays the same.
The checker records positions in the current entry even when a query arrives before the first check.
Changing a source, manifest or lockfile invalidates prepared declarations and replies.
The checker can reuse syntax from unchanged files while resolving imports and checking the new graph.
The checker reuses a whole-program diagnostic only after verifying all inputs again.
It retries failed reads on the next request.
Adding or removing a manifest beside the entry reopens the compiler with the appropriate workspace.
Restart the session after replacing the compiler binary.

## Build sessions

Use `./dx build --stdio FILE [-o OUTPUT] [--format wasm|wat]` for repeated edits to a command.
The [portable publisher](../../../../../docs/spec/sessions.md) supports a seed-only checkout on Linux amd64 with Bash 5 and procfs.
For a library or plugin use `./dx build --module --stdio FILE [-o OUTPUT] [--format wasm|wat]`.
Send `build` followed by a newline and wait for one JSON line before making the next edit.
To build with [a proposed dependency](../../../../../docs/spec/commands.md#checking-a-change-to-an-imported-module), send `build-import "src/price.dx" "(export/fn price [] i32/T 8)"`.
Use JSON strings for the import path relative to the session’s import root and the complete source.
The next `build` uses the saved project.
The default output is the same as a one-shot build.
A reply of `{"ok":true}` means the output has been replaced.
A failure returns `{"ok":false,"diagnostic":"..."}` and leaves the previous output intact.
Close stdin to end the session.
Use ordinary builds for native packaging and source maps.

For Wasm or WAT output use `./dx build --compiler FILE.wasm [--workspace DIR] --stdio FILE [-o OUTPUT] [--format wasm|wat]` or select the compiler with `DX_COMPILER`.
The standalone session keeps Wasmtime running and validates source bytes before each build.
Unchanged files can retain their syntax trees across edits.
While all inputs remain identical, a repeated build can reuse a successful reply for the same output kind.
After an edit, a resident binary build can reuse checked dependencies even for projects the size of the dX compiler.
For loose files, independent dependencies can stay checked when you add or remove an import.
A source, manifest or lockfile change prevents reuse while it differs.
After a failed build, restoring all previous inputs lets the session reuse the last successful output of the requested kind.
The launcher validates the module before publication and rejects symbolic links and outputs that alias the compiler, a source, a manifest or a loaded lockfile.
Restart the session to use a different compiler binary.

On Linux amd64, run `tools/build-host.sh` with the Wasmtime v48.0.11 C API SDK in `WASMTIME_C_API` to build the optional `lib/build-host` publisher.
Run it again after updating the compiler tools.
It uses Wasmtime and dX for resident Wasm and WAT builds of loose files and local libraries with the packaged compiler, an explicit `--compiler` path or a verified checkout compiler.
Use `dx build --workspace . --module --stdio app/api.dx -o api.wasm` to build a module that imports sibling libraries.
Both commands and modules use the same workspace and standard library grants as the resident checker.
The publisher reserves the library's `dx.lock` path even when there is no lockfile yet.
With wasm-tools available, the first checkout session builds the compiler from lib/dx.wasm in a private cache.
It validates the Wasm and rechecks the seed, sources and command against the compiler's recorded hashes before publication.
Later sessions reuse a verified copy while those files still match.
If direct bootstrap is unavailable the launcher can use Node to select the compiler.
For repeated self-builds use `./dx build --compiler "$PWD/lib/dx.wasm" --stdio compiler/lookup.dx -o lookup.wasm` from the checkout root.
The selected compiler stays open across broken edits and the last successful output remains available.
Direct regular files in `compiler/` and `std/` can use the native host without a workspace or manifest.
WAT output requires wasm-tools and uses the same publication checks as Wasm.
Compile-time expressions use an isolated Wasmtime process and keep the native session running.
If the embedded engine lacks a requested Wasm proposal, the host can validate the binary with wasm-tools.

The session stages output beside the destination and renames it into place.
Choose a regular file in a writable directory.
Run `tests/commands.sh build-session` to verify dependency edits, compiler and assembler failures, repair and output parity.

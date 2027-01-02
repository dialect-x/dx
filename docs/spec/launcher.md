# Launcher paths and loose scripts

[Specification](../../spec.md) · [Iteration and execution](index.md#iteration-and-execution) · [Glossary](../glossary.md)

With no arguments, `dx` enters the [interactive evaluator](../../.claude/skills/dx/references/commands/evaluate.md) when stdin and stdout are terminals.
Otherwise, it prints the same command overview as `dx --help` and exits with status zero without reading stdin.
Use `dx eval` to evaluate a stream explicitly.
An unknown command prints a short usage message on stderr and exits with status two.

When the [launcher](../../dx) is a symbolic link, it follows the chain with `readlink -f` before looking up the compiler, library and tools.
Relative source and output paths still start in the caller’s working directory.
The [script example](../../tests/release-loop.sh) checks the version and runs a project through a relative link to another link.

The launcher passes source from stdin to a selected Wasmtime compiler for `dx build -` and `dx build --module -`.
On Linux amd64, Linux ARM64 and Apple Silicon macOS the [portable scalar relay](../../tools/scalar-stream.sh) can handle compile-time values without the native build host.
A source containing neither `compile` nor `import` uses the direct command after capture.
An import can introduce a compile-time computation through a dependency.
Before publishing output it checks all eight bytes of the core Wasm header and validates the private binary with wasm-tools.
If wasm-tools is unavailable or validation fails, `wasmtime compile` checks the same binary without running the guest or reading stdin again.
The launcher discards the native artifact and publishes only the original bytes on success.
WAT output still requires wasm-tools for printing.
[Command tests](../../tests/launcher.mjs) check the entry point, local import grants, unused host imports and output preservation.

For `dx check` and `dx build`, [named source buffers](../../.claude/skills/dx/references/commands/scripts.md#named-source-buffers) use the same entry and library roots as an unsaved test.
The compiler passes a replacement for the entry or one reachable project import to [source/load-entry](../../compiler/source.dx).
The launcher skips saved entry proofs and supplies the buffer to the scalar relay for compile-time values.
[Buffer tests](../../tests/commands/source-buffer.sh) compare saved and unsaved output, check diagnostics and exercise dependency changes.

The [launcher](../../dx) runs single-source previews before reading the helper functions for project inspection.
It loads the [stream helpers](../../tools/stream.sh) for directory queries, multiple files and staged edits.
The [distribution checks](../../tests/launcher.mjs) exercise single-source commands with those helpers blocked.

A one-shot check or [source inspection](inspection.md) can use a path starting with `../` from a physical working directory.
The launcher removes only leading parent components and keeps the supplied file name for position diagnostics.
A relative compiler path can use the same shortcut for inspections.
An extensionless script can use the same direct inspections and checked edits as a `.dx` file.
The [compiler](../../compiler/source.dx) checks for a leading `#!` in the saved file or staged revision and keeps the script distinct from a sibling module with the same stem.
The host resolves logical working directories, paths with an interior parent component and linked parent directories.
The [inspection checks](../../tests/local-compiler.mjs) cover links whose parents differ from their lexical paths.

On Linux and macOS, [checked structural edits](selector.md) can reuse the staged selector and the compiler used for file inspections.
The selector receives no directory grants.
Only the compiler receives the [source root](inspection.md) and standard library directories when it checks the proposed source.
The check does not publish a cache entry for an unsaved revision.
An explicit compiler builds the selector and checks the revision even when the installation has no bundled compiler or selector.
The [launcher tests](../../tests/launcher.mjs) remove both bundled commands for cold file and stdin previews.
When the checkout needs a fresh private compiler for the selector, the same build checks the revision.

The [launcher](../../dx) can search or select across several directories in one dX process with a separate grant for each path.
The [directory traversal](../../tools/repository.dx) keeps repeated paths and combines match results without skipping later inputs.

The Linux [launcher](../../dx) reads each cache record in one pass and checks every listed input before using the saved command.
The [cache tests](../../tests/launcher.mjs) cover an unfinished last path, linked files and edits with unchanged timestamps.
On Linux amd64 with wasm-tools, a first checkout search or selection builds its dX command through the checkout launcher without Node.
The build reads from an empty stream and the launcher verifies the saved command against its inputs before reading the query.
If the cache cannot supply a verified search or selection command, the launcher builds a private copy with the selected compiler or a fresh checkout compiler.
On macOS the [checkout launcher](../../tests/checkout-portable.sh) can reuse `select`, `search` and `recover` with wasm-tools and either `sha256sum` or `shasum -a 256`.
It checks the private tool, selected compiler and all imported sources by content.
An explicit compiler builds the requested tool directly.
On a query cache miss, the launcher [checks the validator](../../tests/commands/select-cache.sh) on an empty Wasm module before publishing a query command.
It still validates each new artifact before publication.
If wasm-tools rejects the required features, `DX_CACHE_TRACE=1` prints the first diagnostic line and reports the private fallback on stderr for `select`, `search` and `recover`.
Warm cache hits skip the probe.
A failed private build reports the compiler diagnostic and exits with status 2 without consuming stdin.

Checkout checks, compiler lookups, searches, selections and previews can reuse their [entry path keys](../../tools/standalone-cache.mjs).
A hint includes the full entry path so files with the same basename can safely share a slot.
The key only chooses a candidate.
The launcher verifies every input and any private copy of a saved command.
If the hint points elsewhere, the launcher retries the canonical path key.
The [search cache checks](../../tests/commands/search-reuse.sh) and [compiler selection checks](../../tests/local-compiler.mjs) exercise this retry without Node.

[Checkout compiler selection](../../tools/local-compiler.mjs) shares the verified command bytes with the build cache and the digest with the test runner for the current invocation.
When a self-build reproduces the seed byte for byte, the [build cache](../../tools/standalone-cache.mjs) can refer to the verified seed without storing another copy.
The launcher still checks every compiler input and verifies the published command separately.
[Launcher tests](../../tests/local-compiler.mjs) change file contents while preserving length and timestamps and check that a failed compiler cache write is reported.

With a packaged or explicitly selected compiler, [`dx check -`](../../dx) sends piped input straight to the dX command.
A Linux checkout can also do so after verifying its cached compiler against the seed and every source input.
A newer source can rule out a cache hit early.
Matching timestamps alone never select a command.
The [launcher tests](../../tests/launcher.mjs) check access to the standard library, isolation from nearby files and source locations for broken imports.
An explicit workspace keeps the ordinary layout and import rules.

Large project checks, inspections and builds share a [compiler heap setting](../../bench/heap.md#compiler-heap-sizing) so Wasmtime can reuse its compiled code.
The [launcher](../../dx) uses the same setting for direct inspections on Linux when memory is available and every visible cgroup is unrestricted.
The [launcher checks](../../tests/local-compiler.mjs) cover the byte threshold, limited hosts and a cap inherited from a parent.

On macOS the launcher skips [native unwind tables](../../bench/heap.md#compiler-startup-on-macos) for the compiler and its helpers to shorten process shutdown.
Wasmtime still reports Wasm backtraces.
The [checkout checks](../../tests/checkout-portable.sh) distinguish the compiler options from the options used to run a test.

On Linux amd64 the [checkout helper](../../tools/checkout-help.sh) builds the [checkout reader](../../support/checkout-help.dx) with `lib/dx.wasm`.
The [report reader](../../tools/help-build.dx) extracts the command and its input checksums from one `build-inputs` reply.
Before publication the launcher compares those checksums against the current files and rechecks the seed, lock file and report reader.
It caches the reader under `dx-help-v3` in the absolute `DX_CACHE_DIR` or the checkout’s `_build` directory.
The saved list identifies which paths to hash on the next request.
Each hit verifies the reader bytes before use.
An edit to a standard module outside those dependencies changes the live page without rebuilding the reader.
Preparation leaves stdin untouched and ignores `DX_COMPILER`.
The launcher checks module help syntax before starting the reader.
Invalid requests, unknown modules, directories and missing files under accessible directories report status 2 without starting Node.

`dx help std` lists the live standard modules using only Bash, even before seed installation.
The launcher skips `.test.dx` files and sorts names after removing `.dx` so `byte` precedes `byte-array`.
It runs before reader preparation and leaves stdin untouched.

`dx help std/MODULE` and `dx help --file FILE` can show a module or a single symbol without Node.
The [shared help reader](../../support/help.dx) reads one source on stdin.
The checkout reader expands [operation examples](../../support/operation.dx) directly from the live templates needed for each standard module.
Changing a template updates module pages and search results without rebuilding the reader.
The installed reader uses the numbered examples that the same code produces during packaging.
For `dx help --search TERM` and `dx help --sexp std`, the reader sorts the module names under `std` and reads every page before printing.
The dX reader replaces malformed UTF-8 in a standard module for both direct queries and full searches.
Local files and unsaved sources report invalid UTF-8.
Installed declaration queries require Wasmtime and report a failure if the reader cannot load the requested documentation.
Before seed installation or when the checkout cache is unavailable, Wasmtime runs [the offline reader](../../tools/offline/help.wasm).
The snapshot handles both single modules and library searches in one invocation without scratch files.
Local files and stdin require no template directory.
If Wasmtime is unavailable, declaration queries report status 2 and the module name index still works.
Help never needs a compiler rebuild.

Installed `dx fix` previews, `dx fmt -` and formatting checks on stdin or lists of source files can run the [bundled dX formatter](../../tools/preview.dx) without Node or directory access.
`dx fmt` uses Wasmtime for all [named writes](formatting.md).
The launcher checks the output lengths and compares each source with its open file before writing through the original descriptors.
[Launcher tests](../../tests/launcher.mjs) check file names, invalid input, unchanged files and interrupted writes.
The [repair and formatting checks](../../tests/commands/fix.sh) and [selector tests](../../tests/commands/select-output.sh) cover closed output pipes.

Linux checkouts with `sha256sum` can reuse the same [preview command](../../tools/preview.dx) across repairs and formatting checks.
On Linux amd64 with wasm-tools, the first repair or formatting check can build it directly from the bundled seed without Node.
This keeps repairs available when the checkout compiler sources are broken.
The [launcher](../../dx) verifies a private copy against the current seed, command and imported sources.
If it cannot verify the command, the independent [repair entry](../../tools/repair.dx) can still repair it from the original input.

On Linux ARM64 with Bash 5, `sha256sum` and `wasm-tools`, the launcher can reuse verified loose-file checks, commands and modules with an explicit compiler.
On macOS with `sha256sum`, `wasm-tools` and Perl, it can do so with the installed compiler, an explicit compiler or a [private checkout build](../../tools/bootstrap.sh).
A private compiler can move between requests.
For an explicit or private compiler on macOS the launcher copies the compiler from its real path and records the hash of that copy under a stable descriptor name.
It opens the current compiler on that descriptor to verify a cache hit.
The installed compiler keeps its installation path so the shell and the bundled reader can share records.
For checkout tools, a saved path and key can avoid hashing the entry path again.
If the hinted lookup fails, the launcher reopens the compiler before trying a different key derived from the path.
The [portable checkout checks](../../tests/checkout-portable.sh) cover edits with restored timestamps, a damaged command and a retained clock import.
Only Linux amd64 uses native build, test and script hosts directly in `lib/`.
Both ARM platforms ignore those executables and can use [script hosts in their platform directories](#installed-script-grants).

On Linux amd64 with wasm-tools and sha256sum, the first loose check, run or core build can bootstrap the checkout compiler with an empty cache.
The launcher stages the compiler privately and verifies its input hashes before using it.
It keeps the previous bootstrap alongside the current one so undo and redo can reuse either command.
A newer timestamp alone does not invalidate a checkout compiler.
Both candidates must pass the same checks on the private binary, seed and source contents.

With a native build host, [checkout commands](../../tests/checkout-commands.sh) can also rebuild when the shared cache cannot be created.
The launcher keeps the verified compiler in a private copy or pins it with an open file descriptor before removing the temporary directory.
On Linux the descriptor path names the shell that opened it, including when that shell is a subshell.
On Bash 3.2 the launcher reads that process ID from `/proc/self/stat` and uses a free literal descriptor.
A named target uses the same compiler for its manifest and source.
A failed rebuild stops the command before it can replace an output.
An explicit `--compiler` bypasses the checkout rebuild.
Source maps can use a private cache for the mapper and trace reader.

For a filtered test file directly in the checkout’s `compiler/` directory, Wasmtime uses `-O opt-level=0` to run a rebuilt compiler whose bytes differ from the seed.
This shortens the first compilation after a compiler edit but can slow subsequent test edits with that compiler.
The setting leaves explicit compilers, bootstrap builds and test execution unchanged.
If the rebuilt command matches the private seed byte for byte, the launcher reuses the seed digest and Wasmtime validation.
Any difference or unavailable comparison requires separate validation and hashing.
A later command that needs the general runner can reuse those bytes after checking the seed, compiler and source hashes.
[`dx check -`](../../dx) and `dx build -` select the compiler before reading the first byte of input.
[Checkout tests](../../tests/local-compiler.mjs) cover changes to the seed, a damaged copy, backdated dependencies and a compiler that no longer builds.

The [launcher](../../dx) passes inspection requests directly to the dX compiler.
Source paths follow the [lint path rules](bindings.md), including the distinction between source and workspace parent components.
A failed position query uses the original label while a declaration location uses its resolved path.
If the directory cannot be opened, the launcher asks the compiler to validate the request without a directory grant or access to stdin.
A malformed query reports usage before any path error.
The launcher prints final compiler diagnostics directly.
For an unresolved position it expands the leading entry name or a relative dX, JSON or CSV path against the original directory grant.
Paths under `std/` use the installation root.
Quoted positions in the message and embedded NUL bytes survive unchanged.

On Linux amd64, file and stdin inspections can build the checkout compiler from an empty cache before reading the query.
With wasm-tools and sha256sum the launcher can reuse a verified compiler.
When verification is unavailable it rebuilds from the seed in a private directory.

For warm `dx search` and `dx select` commands on Linux, the launcher copies the cached tool into a private directory.
Queries using a checkout compiler make the same checks on the current build and can retry the previous build after an edit or undo.
For large input lists three workers hash the compiler seed and two groups of sources while the launcher copies the tool and hashes the private copy.
The launcher waits for all workers to succeed and verifies the digests in their original order before starting the tool.
A failed check leaves stdin untouched for a rebuild or fallback.
When a build needs the verified input list to publish its own result, the launcher saves the parallel results in a private file and reads the list from that same file after verification.

For `dx deps` and `dx deps --json` the default Linux amd64, Linux ARM64 and Apple Silicon macOS launchers use a [dX reporter](../../compiler/dependency-report.dx) built with the compiler's [library loader](../../compiler/library-input.dx).
The reporter receives only the workspace directory and reads the current manifests and lockfile on every request.
An explicit compiler handles its own reports.
On macOS, `dx fetch` and `dx deps` can both select the checkout compiler without Node.
The [fetch host](../../tools/fetch.sh) uses the same temporary directory as the private compiler.
For a local command target, `dx check --target NAME` uses the selected compiler to check the saved entry and its imports under the manifest directory.
With an empty library check cache, the [compiler](../../compiler/lookup.dx) resolves and checks a local command with a sibling entry in one invocation with the manifest directory and standard library as separate grants.
When the verifier is available, the launcher saves that result under the same key as a direct file check.
Once the cache directory exists, the launcher resolves the current manifest before verifying the saved entry, compiler, input contents and directory grants.
Nested entries and components go through the target plan, which keeps the declaring manifest as the import context.
The native launcher resolves the manifest on every `dx build --target` and `dx run --target` request.
The default [target helper](../../compiler/target-entry.dx) on Linux amd64, Linux ARM64 and Apple Silicon macOS resolves commands and components whose WIT paths are local to the manifest.
It reads only the current library directory and uses its physical path to compare WIT directories.
The dependency reporter handles read errors with the workspace path and resolves WIT packages that need the dependency graph.
An explicit compiler handles its own target plans.
An installation bundles both helpers.
A checkout with `sha256sum` and wasm-tools verifies their builds against the selected compiler and source contents.
Otherwise the launcher asks the full compiler for the plan or report.
Both helpers build with the project compiler's 128 MiB heap so they can reuse its Wasmtime cache entry.
The launcher passes the resolved file and selected compiler to the [library command path](#library-commands) so direct and named invocations share verified Wasm builds.
With `--source-map` it uses the same mapped compiler and trap reporting as a direct invocation.
The launcher validates the resulting Wasm before printing, saving or executing it.
Component builds evaluate compile-time expressions over the same binary protocol as loose builds.
A checkout and an installation can both use the portable relay.
If evaluation traps, the launcher reports the source position and keeps the previous output.
On Linux amd64 and Apple Silicon macOS the installed compiler and wasm-tools support `dx build --source-map` on loose files and local or workspace library commands and modules without Node.
For a loose `.dx` file or an extensionless script with a shebang, a selected compiler can also serve mapped builds and runs when it reports the mapping inputs.
The launcher grants the physical workspace root only to libraries and uses that same root to resolve the compiler's source labels.
The compiler sends the core binary, source names and position markers to the [mapped build command](../../tools/mapped.dx) in three length-prefixed frames.
The command receives physical roots as labels without filesystem grants and emits one JSON line followed by the module with its sourceMappingURL section.
The launcher validates the final module and publishes the sidecar before the module.
On Linux the launcher stages both files under the pinned output directory.
On macOS it records the physical destination directory before compilation and checks its device and inode again before staging both files there.
Compilation or validation failure preserves the previous pair.
The two renames are separate and readers can observe the new map before the new module.
For [mapped runs](mapping.md) the compiler checks the imports that survive tree shaking.
The launcher extracts and validates the executable frame and retains the complete compiler response for a possible trap.
Mapped commands can combine the monotonic clock, child processes and loopback TCP.
Search, selection and preview commands use the same private build and input verification functions without starting a second launcher.
Only the compiler opens a linked or missing entry under the selected workspace grant.
The launcher skips its size probe for these entries.
The [request validator](../../compiler/session-request.dx) rejects invalid queries before reading piped source.
Except for literal searches, the Bash launcher answers direct `-h` and `--help` requests before compiler selection and cache validation.
Use `dx help COMMAND` for the full command page.
Options following a script name still go to the script.
Successful command help goes to stdout.
The Bash launcher wraps command syntax and descriptions at word boundaries in 80 columns with a four-space continuation indent.
It leaves source documentation and structured replies unchanged.
`dx search --help` searches for the literal text `--help`.
The [offline checks](../../verify/help.dx) compare both output streams and exit statuses with Node blocked.
For a seeded Linux amd64 checkout or an installed bundle, the [runner](../../tests/offline-help.sh) prepares one reader before querying modules, symbols and search terms in parallel.
The dX verifier checks private declaration filtering, effects, built-in examples and alternative spellings of a symbol path.
It compares the plain module list and search order with the structured catalog and checks quoted documentation against plain module and symbol pages.
For local files and unsaved edits it compares complete pages, including escaped paths, opaque types and UTF-16 locations.
The [shared inputs](../../tests/help-inputs.sh) keep the bytes identical for the verifier and release type queries.
The compiler resolves leading source positions in diagnostics from inspections, direct loose-file checks, command or module rebuilds and checked edits.
It uses the same display roots as a definition.
Paths quoted inside the message stay as written.
The host still handles engine failures and ambiguous source labels.

A [loose file check](../../.claude/skills/dx/references/commands/check.md) can return directly to the dX compiler after an edit on Linux.
The bundled command or a verified checkout compiler can also check a new entry directly, creating the check cache when needed.
The first direct check records its inputs even if an earlier workspace check populated the general runner’s cache.
On Linux amd64 and ARM64 a current explicit compiler can also perform the first loose file check directly.
If it cannot report the checked inputs, the launcher falls back to the general runner even when an older record exists at the same path.
The [launcher](../../dx) verifies a private compiler copy and publishes the digests of the sources that the compiler actually read.
The [launcher tests](../../tests/local-compiler.mjs) cover a second edit during publication, invalid UTF-8 and cleanup after failure.

Loose checks, runs and builds can reuse nested sources, [JSON settings](data-imports.md) and [CSV tables](csv-imports.md) such as `shared/rpc.dx`, `config/local/options.json` and `labels.csv`.
Use ASCII letters, digits, hyphens or underscores for each directory and the filename before the suffix.
The launcher checks each local directory for links before verifying the bytes of every dependency.
The launcher skips direct reuse for linked paths, more complex names and local imports under the reserved `std/` and `compiler/` prefixes.
The launcher can also refresh either data file checked directly or built with `--module`.

For `dx check`, `dx run` and Wasm builds with `--workspace DIR`, a loose file keeps its own directory as its import root.
After verifying that directory is inside the workspace, the launcher can reuse the same proof as a command without `--workspace`.
It can resolve leading `../` components from a physical working directory for proof lookup while keeping the requested build output path.
For Linux amd64 library runs, the launcher also resolves internal parent steps in a `.dx` entry before selecting the native host.
For example, `dx run linked/../direct/main.dx` selects `direct/main.dx` even if `linked` points into another directory.
The launcher checks the resulting library against the requested workspace and leaves guest directory grants unchanged.
On Linux amd64, a single `dx check FILE` can check a library directly under the same grants as the resident checker.
A successful check saves an input report when the cache and the dX verifier are available.
Before reusing it, the verifier checks the compiler digest, entry, directory grants and contents of the recorded inputs, including the manifest and optional lockfile.
An unreadable or stale record triggers a fresh check.

On Linux amd64, `dx check --stdio FILE` and `dx build --stdio FILE` can process loose files in the installation’s own `std/` directory with the native build host.
The host grants that directory as both the entry root and the standard library.
The launcher keeps the `std/` prefix on the compiler entry so saved and unsaved revisions share the same module identity.
A workspace, manifest or symlink at the standard entry precludes this direct path.
Direct checks and resident Wasm builds of loose files in the checkout’s `compiler/` directory use a separate entry root alongside the standard library.
The worker keeps the compiler it opened at startup even if a saved edit breaks the next bootstrap.
To start a new session with broken compiler sources, run `./dx check --compiler "$PWD/lib/dx.wasm" --stdio compiler/lookup.dx` from the checkout root.
For repeated self-builds, run `./dx build --compiler "$PWD/lib/dx.wasm" --stdio compiler/lookup.dx -o lookup.wasm` and send `build` after each edit.
Nested compiler paths and explicit workspaces for compiler sources still use the checkout’s general runner.

A resident publisher can retain one successfully published module of at most 16 MiB in memory.
Only a byte-for-byte match in the same engine can reuse validation.
The host still checks grants, input aliases and the destination before every atomic replacement.
The [checkout tests](../../tests/build-session.mjs) compare native replies with the general checker after dependency edits and recovery.

The native build host also supports resident checks of local libraries.
The compiler reads the manifest and optional lockfile from the entry directory and accesses the standard library through a separate grant.
With `--workspace DIR`, the checker grants the workspace to a library and only the entry directory to a loose file.
The host checks the workspace, granted directories and manifest presence before each request.
A change of directory identity or manifest presence reopens the worker with the original workspace argument.
If the directory disappears, the host reports the failed request and checks again on the next one.
The compiler tracks content changes, including changes to the paths behind dependency aliases.

On macOS the installed launcher groups adjacent files up to 8 KiB each when checking formatting for four or more regular files.
It checks larger files individually and preserves diagnostic order.

On Linux the [launcher](../../dx) can send regular files to one dX command without a directory grant.
With either compiler, [literal search](../../.claude/skills/dx/references/commands/search.md) can alternate named files and stdin without Node.
The launcher gives the compiler an empty stdin and supplies the original stream to the matcher at the requested position.
The selected compiler and the checkout compiler use separate cache records.
Search and selection sessions with an explicit compiler use the same command builder.
Selection can batch two or more files while search and formatting checks can batch four or more.
The [input reader](../../tools/source-batch.dx) accepts up to 64 files totaling 512 KiB per shell batch and validates the byte boundaries before publishing any output.
For longer formatting checks the launcher reuses one verified formatter across batches.
On Linux amd64 with the native build host installed, search and selection first try a single [framed stream](formatting.md) for six or more regular files.
Formatting checks use this stream for more than 16 regular files.
The stream can hold 8 MiB including the four-byte length of each file.
The reader rejects incomplete streams before publishing results.
Search and selection split a rejected group in half until each group fits or a single file can use stdin directly.
With temporary storage the launcher runs the first two halves concurrently and holds the second half’s output until the first finishes without error.
A source error after decoding begins keeps the matches already printed and stops selection.
The native host also stages [formatting writes](formatting.md) for multiple regular files in one stream of up to 8 MiB.
It holds the original files open and rechecks every source before writing.
Each query uses the captured files in argument order and keeps repeated paths.

A mixed list of 2 to 64 files and directories can also share one dX search or selection command on Linux.
Only the explicit files count towards the byte limit.
The [reader](../../tools/repository.dx) consumes a directory descriptor only for a directory argument and traverses it in place.
It verifies all stream boundaries before reporting the first match.
Both commands report the first directory error directly and exit with status 2.
Earlier matches remain on stdout exactly once.

For two to five paths the launcher can also run the dX search or selection command once per path.
An installation uses the bundled command and a Linux checkout can reuse one prepared by a single-input query.
The [launcher tests](../../tests/launcher.mjs) cover repeated files and an error after an earlier match.

## Terminal hangups

During preparation the launcher registers its private directories for removal on exit.
A terminal hangup during a command substitution goes through the same cleanup.
The [repair check](../../tests/commands/fix.sh) sends `SIGHUP`, `SIGINT` and `SIGTERM` while the removal command is running.
Only the removal process ignores these signals, so it can finish deleting the staged files.

Before starting a guest, `dx run` restores the launcher's normal hangup handling.
A hangup sent only to the launcher lets it exit while the guest is still running.
On macOS, a checkout command without an explicit compiler starts a second launcher with a private copy of the compiler.
The first launcher keeps its cleanup handler, so it waits for the second launcher to finish before handling a hangup sent only to the first process.
Closing a terminal can signal the entire foreground process group.
Killing a process before it registers a new directory or sending `SIGKILL` can still leave files behind.

## Single-file publication

On Linux amd64 the [native publisher](../../tools/build-host.c) can build local and workspace library commands and modules as core Wasm in one invocation.
It supports file output and `-o -` and uses the resident builder's compile-time evaluator.
With the [record verifier](../../compiler/test-record.dx) installed, the launcher saves the module and its source paths under `dx-library-build-v1` in the dX cache.
The verifier checks the entry, directory grants, compiler, build mode, module bytes and recorded inputs before reuse.
The publisher validates Wasm and checks output aliases on every request.
It rejects hard links to loaded files and reserves the entry library's lockfile path even when the lockfile is absent.

On Linux amd64, one-shot core Wasm and WAT file builds publish by rename inside the destination directory.
A new file uses mode `0666` filtered by the caller's umask, including on a cache hit.
The launcher stages a complete artifact before replacing a writable regular file and preserves its read, write and execute bits.
It rejects symlink destinations, nonregular files and aliases of the entry or selected compiler.
An existing reader keeps the previous file while a new reader opens the replacement.
Other hard links to a replaced output retain the previous bytes.
One-shot command and module builds refuse to overwrite an existing file with a `.dx` suffix, regardless of capitalization.
The launcher checks before reading a source buffer or reusing a saved command.
One-shot library builds reserve the manifest and lockfile for direct entries, named commands and `.`.
The check follows directory aliases and protects an absent lockfile without reserving `dx.lock` in unrelated directories.

The launcher pins the parent directory for file builds when its descriptor is accessible through `/proc`.
For an existing temporary workspace, including a streamed input, it copies into a private directory beside the output before renaming.
The [publication checks](../../tests/launcher.mjs) exercise interrupted staging, a moved parent directory and open readers.
Standard output and builds with source maps keep their own publication paths.

An ordinary Wasm or WAT build can retain [imports supplied by another host](../guide/installation.md#supply-a-host-function-at-run-time).
The portable launcher passes the entry through the named source buffer so the compiler preserves the file name and resolves its imports.
Only execution and native packaging require the launcher to supply the retained host functions.

The [native packager](../guide/scripts.md#native-build-tools) uses the same verified Wasm and retained imports as a run.
For stdin and uncached inputs, the compiler sends a counted command and its host tag through the native build host.
The launcher checks the clock grant and links the current executable, TCP, environment and directory grants on every build.
It stages the executable beside the destination and publishes it with mode `0755` only after linking succeeds.
A library build also protects its manifest and lockfile path while the publisher stages the intermediate Wasm privately.

## Library commands

On Linux amd64 with the native build host, `dx run` and `dx build` share the verified command record for a local or workspace library.
The compiler selects the plain runner for commands that import only WASI Preview 1 functions.
The record identifies commands that additionally import the monotonic clock, process host operations or both.
The launcher checks `--allow-clock` before starting a command that reads the clock and passes the current `--allow-run` list and independent `--allow-terminal` grant to the process runner.
Unused declarations do not affect this decision.
The publisher checks the marker on fresh and saved modules before staging the guest.
Other imports redirect the request to the general runner before execution.
The launcher keeps guest stdin separate from compiler input and applies the current environment and directory grants for each invocation.

With the portable launcher, `dx run` and plain Wasm `dx build` can [share a verified library command](../../bench/launch.md#building-and-running-outline).
The command can import WASI Preview 1 functions, the monotonic clock, child processes and the loopback TCP host.
A direct file, a named target and `.` can share a command in the manifest directory under the same workspace grant.
The launcher saves the validated module and input report together under `dx-library-run-v2`.
With [`--compiler` or `DX_COMPILER`](../../bench/launch.md#selecting-a-project-compiler), it hashes the same private copy it uses for compilation.
Replacing the compiler changes the key even if the file size and modification time stay the same.
Module builds, source maps, unsaved buffers and commands with other host imports stay separate.
The [reader](../../compiler/test-record.dx) checks the compiler identity, directory grants, entry, module bytes and every recorded input before returning a private copy.
This includes the lockfile or its absence and files verified as part of a Git snapshot.
A miss compiles the command again.
On a hit the reader [identifies the required hosts](../../compiler/command-host.dx) from the imports of the verified module.
The launcher validates the module and applies the current arguments, stdin and grants on every run.
Saving a command never saves permission to launch a program, use the clock or open a socket.

For [service files](../guide/service.md), `dx cli`, `dx mcp` and `dx jsonrpc` over standard input can [reuse a compiled command](../../bench/launch.md#starting-a-service-again) under `dx-service-run-v1`.
Each transport has a separate entry keyed by the compiler, source location, module and generated entry path.
For a standalone file the original location remains stable across private copies.
The launcher regenerates the entry in a private directory for every request.
The reader checks its exact bytes separately from the project's files.
It verifies the search for the owning manifest from the entry directory through each parent, including missing manifests and the owning library's lockfile or its absence.
An input change triggers compilation and only a successful build can replace a saved command.
An explicit compiler or a listener with `--port` skips this cache.

A Linux checkout with only the seed can [reuse library builds, runs and checks](../../bench/launch.md#building-and-running-outline) with `sha256sum` and `/proc/self/fd`.
For a named command or `.`, the launcher hashes a private copy of the compiler selected during target resolution.
This gives a command in the manifest directory the same record as a direct invocation.
The checkout builds the reader on demand with that compiler.
If the cache is unavailable the launcher can still keep the compiler in a temporary directory for this invocation.

## Repeating a script or check

The installed `dx run` and `dx check` can reuse loose file records even when the shell lacks the tools to verify them.
The [bundled reader](../../compiler/test-record.dx) and the shell verify every input in the compiler's original order.
Each record binds the compiler path and bytes, the entry path and bytes and the contents of each imported file.
A check also binds the standard directory and a run binds the exact command bytes.
For a script with host imports, the shell looks up each candidate record with the same entry key and verifies the matching host requirements.
The shell uses `sha256sum` when it can verify named inputs.
For the portable path the launcher uses OpenSSL for file digests when available and otherwise uses the bundled reader.
Neither path relies on file timestamps to accept a record.

A hit executes the verified copy with the current arguments and grants or returns a successful check.
A miss builds with the private compiler copy whose bytes were hashed.
The launcher validates a new command with wasm-tools or Wasmtime before publishing it.
Incomplete records, changed inputs and a missing cache cannot make a failed check pass.
The [installation tests](../../tests/portable-cache.sh) count compiler invocations and compare outputs and errors with a separate compiler run.
They include a same-size edit with an unchanged timestamp and a loose directory that becomes a library.
On macOS they also switch readers in both directions and repeat a build with a retained process import.

Try the [repeated commands](../guide/installation.md#repeat-commands-after-an-edit) to compare a saved result with a fresh run after editing a dependency.
Writing and checking the record adds work on the first invocation and after an edit.
The [test runner](tests.md#portable-test-execution) can reuse the checked module for a loose test file while still running the selected cases on every invocation.

### Time a repeat and an edit

The table gives median wall times in milliseconds for the [two-file program and filtered test](../guide/installation.md#repeat-commands-after-an-edit).
The comparison used the [published v0.13.0 package](https://github.com/dialect-x/dx/releases/tag/v0.13.0) and a development build with the portable reader.
Both ran on Linux amd64 with Bash 3.2 and the macOS utility interfaces supplied by local wrappers.
Measure on Apple Silicon separately to estimate native macOS latency.

| Command | Package | Empty dX cache | Unchanged | Import edited |
|---|---|---:|---:|---:|
| `dx run` | v0.13.0 | 75 | 75 | 75 |
| `dx run` | Portable reader | 86 | 30 | 91 |
| `dx check` | v0.13.0 | 62 | 62 | 62 |
| `dx check` | Portable reader | 74 | 25 | 79 |
| `dx test --filter` | v0.13.0 | 87 | 86 | 86 |
| `dx test --filter` | Portable reader | 96 | 37 | 98 |

The measurement used one logical CPU of an AMD Ryzen 9 7950X3D, Wasmtime 48.0.11 and OpenSSL without Node or GNU checksums.
Each build used its own Wasmtime cache and ran two warmups before 11 alternating pairs.
Each sequence started with a fresh directory and an empty dX cache.
The edit changed `42` to `43` in `state.dx` and preserved the modification time.
Every edited run printed the new value and every edited test failed as expected.
The Linux path with Bash 5 and GNU checksums already reused unchanged modules.
Its median repeats stayed within one millisecond of the previous build for all three commands.

## Loose scripts

The [example inventory](../../tools/examples.txt) lists a name, a kind and source paths on each line.
A `command` row starts with `NAME.dx` and a `project` row can include a host in another language.
Both kinds take paths relative to `examples/`.
A `package` row lists files relative to `examples/NAME/` and copies them to the root of the new project.
Use `dx example greet demo` to [test, edit and build a command](../guide/cli.md#start-a-command-project) in `demo` without a network connection.
A `workspace` row lists checkout paths under `examples/`, `support/vendor/` and `host/`.
Both installation and workspace copies preserve those paths so relative dependencies resolve in either location.
Use `dx example frame player` to copy just the [browser host](../../host/README.md#offline-scene-player) or `dx example dusk harbor` for the [game](../../examples/dusk/play.md) and its dependencies.
[`dx example --list`](../guide/installation.md#copy-an-example-to-edit) prints every name.
`dx example NAME DIR` checks the selected files and copies them into a new directory.
The launcher rejects existing destinations, linked inputs and paths outside the permitted directories.
The [archive builder](../../tools/distribute.sh) uses the same file list.

The archive also contains the [project skill](../../plugins/dx-language/skills/dx/SKILL.md) from the language plugin.
`dx skill show` writes the bundled Markdown to standard output without reading a project copy or creating files.
It takes no installation options and works without a compiler or runtime.
[`dx skill install`](../guide/installation.md#copy-the-skill) copies it to `.agents/skills/dx/SKILL.md` in the chosen project or the current directory.
Use `--global` to select the home directory or `--claude` to select `.claude` in either location.
Use `--copilot` to select `.github` in a project or `.copilot` with `--global`.
The two agent flags are mutually exclusive.
The launcher requires an existing project root, rejects links below it and leaves existing skills untouched.

The [published commands](../guide/installation.md#run-an-installed-example) share the loose script path.
`dx run --list-examples` lists just the commands.
Neither listing nor copying needs a compiler.
For `run` and `build`, `--example NAME` selects the corresponding `examples/NAME.dx` relative to the resolved launcher.
Only an exact inventory name is accepted and `--workspace` is unavailable for this form.
The command uses the ordinary runtime grants and the caller’s working directory.
A build requires `-o OUTPUT` to avoid writing beside the packaged source by default.

For loose scripts with directory grants the [launcher](../../dx) checks the saved guest against its compiler and source files.
The [native runner](../../tools/native-command.c) receives the current permissions on every invocation.

Native commands and scripts using the embedded runner handle `wasi_snapshot_preview1.proc_exit` in the command process.
A status from 0 through 255 terminates the command with that exact exit code and runs the cleanup handlers for scoped children.
Any other value traps without wrapping.
Portable Wasm retains the WASI import and the receiving runtime sets the supported range.
The standalone Wasmtime v48.0.11 runner accepts 0 through 125.

With `sha256sum` and `wasm-tools` on Linux, the installed command or a verified checkout compiler can build a new loose command or module directly.
This includes extensionless scripts with a shebang.
On Linux amd64, `dx run` and Wasm and WAT builds can request a proof directly from a selected compiler for a loose `.dx` file or an extensionless script with a shebang.
Both output formats reuse the same verified Wasm, with separate records for `--module` exports and runnable commands.
A missing proof or an unsupported request defers to the general runner.
The cache binds the command to the selected compiler’s path and bytes, including when the path comes from `DX_COMPILER`.
The host also checks existing build records and handles build-time evaluation.
A command and a module use separate records even when both come from the same script.
The [emitter](../../compiler/emit.dx) reports the retained host functions and the [launcher](../../dx) validates the compiled bytes before running them.
On Linux amd64, Linux ARM64 and Apple Silicon macOS a loose command that needs only WASI Preview 1 and the monotonic clock can run without Node.
The compiler recognizes the exact `now` import from `wasi:clocks/monotonic-clock@0.2.0` after tree shaking.
The launcher checks `--allow-clock` on every run before starting the command.
On macOS and Linux ARM64 the launcher preloads a [clock adapter](../../tools/monotonic-clock.wat) in Wasmtime when a script needs the clock and no other grants require an embedded runner.
The adapter reads the Preview 1 monotonic clock into its own memory and traps if the host reports an error.

On Apple Silicon and Linux ARM64, a directory grant or a process or TCP import selects an [embedded runner](../../tools/native-command.c).
It preopens a directory only when the caller grants access.
The runner links the clock when required.
If the matching runner is absent, the launcher builds a temporary one that can use the SDK's shared library.
[Native builds](../guide/scripts.md#native-build-tools) link the static runtime and package the selected grants with the guest.
The installed `tcp-host` shares its executable with the other runners under `lib/darwin-arm64` or `lib/linux-arm64`.
[Loopback sockets](network.md#loopback-tcp) use nonblocking I/O and close on exec.
Linux sets both flags at creation and macOS sets them before using each new or accepted socket.

On Linux amd64 [the host build](../../tools/compile-host.sh) installs `lib/clock-host`, `lib/process-host`, `lib/clock-process-host`, `lib/tcp-host`, `lib/read-host`, `lib/write-host` and `lib/build-host` as hard links to one executable.
The script entry points dispatch by executable name before parsing host options so script arguments pass through unchanged.
Each reads the validated private module from descriptor 3 and starts a fresh WASI instance with the current arguments and standard streams.
The clock runner links the monotonic clock without granting directory access.
Both directory runners preopen the current path as `.`.
Only the `write-host` entry point enables mutation.
The launcher supplies the directory runners with the retained imports so they can also link clock, process and TCP calls.
Both `process-host` and `clock-process-host` link `dx_process_v1.run`, `dx_process_v1.capture`, `dx_process_v1.capture-streams`, `dx_process_v1.capture-with-timeout`, `dx_process_v1.measure-streams`, `dx_process_v1.pipeline`, `dx_process_v1.pipeline-stages`, `dx_process_v1.capture-stages`, `dx_process_v1.pipeline-with-timeout`, `dx_process_v1.read-record`, `dx_process_v1.streams`, `dx_process_v1.capture-output`, `dx_process_v1.job`, `dx_process_v1.child` and `dx_process_v1.terminal`.
The [two-stream operation](../../.claude/skills/dx/references/commands/processes.md#capturing-stdout-and-stderr) drains both pipes concurrently and limits each stream independently.
The `run` and `capture` operations inherit stderr.

### Terminal input protocol

The [line editor](../../.claude/skills/dx/references/commands/streams.md#editing-terminal-input) calls `dx_process_v1.terminal(operation, handle, size)` with three i32 arguments and one i32 result.
The [host](../../tools/terminal-host.h) requires `--allow-terminal` for every operation.
It opens `/dev/tty` separately from stdin, checks the foreground group and leaves that group unchanged.
Each successful open gets a fresh positive handle for this invocation.
Only one handle may be live.

| Operation | Request | Success |
|---|---|---|
| 0 | Open with handle zero | New handle |
| 1 | Begin a read with echo, canonical mode and signal keys disabled | Column count or 80 when unknown |
| 2 | Display `size` bytes | Zero |
| 3 | Read up to `size` bytes | Byte count or zero at EOF |
| 4 | Restore the settings saved by operation 1 | Zero |
| 5 | Restore if needed and close | Zero |

Operations 2 and 3 require an active read and transfer 1 through 16,384 bytes at offset zero of the exported `dx_terminal_memory`.
All other operations take size zero.
The guest decodes UTF-8 across reads and treats Ctrl-C as cancellation even if it arrives immediately after echo.
It owns prompt text, history, editing and continuation policy.

Failures return −1 for denial, −2 for an invalid request, −3 for no terminal, −4 for a background group, −5 for a busy session or −6 for a closed handle.
An operating system failure returns `-256 - errno`.
The host also restores active modes at process exit and before repeating a terminating HUP, INT, QUIT or TERM signal with its default action.

### Stdin record protocol

`dx_process_v1.read-record(delimiter, limit)` reads from the inherited stdin descriptor, one byte per system call.
It requires the [process host](../../tools/process-host.h) and uses the same stdin available to the command.
It grants no access to the controlling terminal or to additional programs.
Use [`process/read-record`](../../.claude/skills/dx/references/commands/processes.md#handing-off-stdin-after-a-header) before any buffered stdin access.
The host cannot return bytes already held by another reader.

The two arguments and the result are i32 values.
Reject a delimiter outside 0 through 255, a negative limit or a missing or short `dx_process_memory` with -2.
Reject a limit greater than 1048576 with -3.
Validate capacity before taking any input.
Start writing payload bytes at offset zero.
Return twice the payload length plus one on a delimiter or twice the length on EOF.
An immediate EOF returns zero and an immediate delimiter returns one.
A payload at the exact limit still accepts either terminator.
On the first excess payload byte, consume that byte and return -4.
Inside a [job scope](#terminal-job-protocol), return −6 on a pending caller interrupt and leave it pending for operation 9.
Discard any partial result and keep the bytes already read consumed.
Retry other interrupted reads and report remaining errors as -256 minus the host errno.
Never read ahead after the delimiter.

### Process pipeline protocol

The [pipeline operation](../../.claude/skills/dx/references/commands/processes.md#streaming-a-pipeline) calls `dx_process_v1.pipeline(size, count)` with two i32 values and one i32 result.
The [host](../../tools/pipeline-host.h) reads `size` bytes from offset zero in `dx_process_memory`.

1. Reserve one little-endian i32 per stage for its exclusive end offset from the start of memory.
2. Write the NUL-terminated UTF-8 working directory after these words.
   An empty string inherits the host's working directory.
   A relative path walks the directory grant without parent components or symbolic links.
3. Append the NUL-terminated UTF-8 strings of each argument vector in order.
   Each vector starts with a granted absolute program path.
   Empty arguments after the path occupy one zero byte.
   The offsets must increase, the first vector starts after the working directory and the final vector ends at `size`.

The limits are 32 stages, 4,096 strings across the vectors and 1 MiB for the entire request.
At least one stage is required.
Check the entire request and every executable grant before launching.
Connect adjacent stages with blocking pipes, close unused descriptors and start every stage before waiting.
The launcher preserves the outer standard streams and gives each stage only the granted environment.
A broken pipe uses the default signal handling in the child even when the parent ignores SIGPIPE.

On success, replace each end offset with the corresponding exit code or 256 plus the terminating signal number and return zero.
The caller ignores these words on failure.
Return −1 for a denied grant, −2 for invalid framing, −3 for a size or count limit and −256 minus the host error number for an operating system failure.
After a partial launch failure close the pipes, kill the direct children and reap them before returning.
This does not undo side effects or stop descendants that a program launched itself.

Run `tests/run-wasm.sh process` for the shared memory layout.
Run `tests/commands.sh --native process-host` for [streaming, grant and cleanup checks](../../tests/pipeline.sh).

### Configured pipeline stages

The [stage form](../../.claude/skills/dx/references/commands/processes.md#configuring-individual-stages) uses `dx_process_v1.pipeline-stages(size, count)` with the same memory, counts and status codes.
Reserve three consecutive little-endian i32 offsets per stage.
They mark the exclusive ends of that stage’s arguments, environment edits and stream actions.
The shared NUL-terminated working directory follows the complete table.
Stage zero starts after the directory and every subsequent stage starts at the preceding stage’s final offset.
An empty environment or action list repeats the preceding offset.
The final offset must equal `size`.

Each argument vector has the same encoding as in `pipeline`.
Follow it with up to 128 NUL-terminated UTF-8 environment edits.
A bare name removes that variable and the first equals sign separates a name from its value when setting it.
A name matches `[A-Za-z_][A-Za-z0-9_]*`.
Apply the edits in order to a private copy of the granted environment for this stage.

Encode up to 128 stream actions with one byte for the operation and one byte for the target.
Stream numbers 0, 1 and 2 select stdin, stdout and stderr.

| Operation | Remaining bytes | Effect |
| --- | --- | --- |
| 1 | NUL-terminated UTF-8 path | Open for reading. |
| 2 | NUL-terminated UTF-8 path | Create or truncate for writing. |
| 3 | NUL-terminated UTF-8 path | Create or append. |
| 4 | One source stream number | Duplicate the current source onto the target. |
| 5 | Little-endian u32 length followed by that many raw bytes | Supply stdin with exactly those bytes. |

Operation 5 requires target 0 and needs no directory grant.
Count its six-byte header and payload toward the 1 MiB request limit.
Reject a short header or a payload crossing the end of the current action list before any side effects.
Use the same staging as `capture-input` when applying the action, including for an empty input.
A later action can replace it without waiting for a writer.

Preflight all stages, grants, path components and existing file types before starting a program or truncating a file.
Resolve file actions relative to the selected directory or to the directory grant if the working directory was omitted.
Reject parent components, symbolic links and nonregular files.
Require a writable grant for operations 2 and 3.
After connecting the pipes, apply the actions in order, including actions whose targets will be replaced.
This lets an earlier action create a later input.
Creation requests mode `0666` subject to the process umask.

On success, write the same contiguous array of `count` status words starting at byte zero.
On failure, write the stage index, environment edit index and stream action index into the first three words when the request provides that space.
Use zero-based indices and −1 for each inapplicable field.
Return the error code separately, with the same cleanup rules as `pipeline`.

### Scoped stream protocol

[`process/with-streams`](../../.claude/skills/dx/references/commands/processes.md#sharing-open-streams-with-a-callback) calls `dx_process_v1.streams(handle, size)` with two i32 arguments and an i32 result.
To enter, pass handle zero and a request of 5 to 1,048,576 bytes in `dx_process_memory`.
Reserve four bytes for a signed little-endian action index, followed by a NUL-terminated UTF-8 base directory and at most 128 [stream actions](#configured-pipeline-stages).
An empty base uses the directory grant directly.
Changing the base only affects file actions in this request.

The [host](../../tools/stream-host.h) checks each action before opening files.
It applies the actions in order starting from the command’s current stdin, stdout and stderr.
Both the callback and children inheriting these streams use the same open file descriptions.
A child’s own redirections take precedence.
The command retains private close-on-exec copies of the replaced descriptors for restoration.

Entry returns a fresh positive handle or a negative process error.
On failure, write the zero-based action index or −1 for a setup error when the request has room.
No callback runs on failure.
Return −3 if another entry would exceed 16 live scopes, exhaust positive handles or exceed the request limit.
Return −2 for an invalid request.

Pass the newest live handle with size zero to leave.
Reject a stale or out-of-order handle with −2 without popping a scope.
Consume a valid handle, attempt every restoration and return zero or the first host error.
Keep shared offsets intact.
Reserve closed standard descriptor numbers before opening directory grants so redirections cannot replace a grant.
A closed stream remains unavailable for duplication or ordinary I/O and its reservation closes on exec.
The dX wrapper also attempts restoration when an exception propagates.

Run `tests/commands.sh --native stream-scope job-control` for [shared offsets](../../tests/stream-scope.sh) and [interrupted reads](../../tests/job-control.sh).

### Callback output capture

[`process/with-capture`](../../.claude/skills/dx/references/commands/processes.md#capturing-a-whole-callback) calls `dx_process_v1.capture-output(handle, limit)` with two i32 arguments and one i32 result.
Reserve `4 + limit` bytes of `dx_process_memory`.
Return −2 for a negative limit, a frame larger than 2147483647 bytes or insufficient memory.

Use handle zero to replace stdout with a pipe and start draining it into a private buffer.
Share the [stream stack](#scoped-stream-protocol), nesting limit and positive handle sequence with ordinary redirections.
Only the newest live capture handle with the original limit can finish a capture.
Reject a stale handle, a different limit or a release through the wrong operation with −2 without popping the scope.

Restore stdout before joining the reader and look up the guest memory again after the callback.
Return zero on successful restoration and write the signed little-endian byte count followed by the raw bytes.
A negative count is a collection error with no payload.
Use −4 for the first byte beyond the inclusive limit.
A restoration failure returns its negative code directly.
If replacing the descriptor fails, the host closes the redirection and tries to recover the saved stream in the free slot.
The caller still receives the original error.

Continue draining after overflow while the callback runs so guest writes cannot block on a full pipe or raise SIGPIPE.
While launching, draining or waiting for synchronous children, check every enclosing capture for a failure.
Use waitable private groups as for [batch deadlines](#batch-pipeline-deadlines).
Observe the exit of each leader without reaping it and stop the rest of that group even on success.
Otherwise a surviving writer can keep the next stage or a nested capture waiting for EOF.
Check `si_code` after `waitid` because macOS also reports a stopped child when only `WEXITED` is requested.
Reject terminal job launches with −1 during a capture.
An escaped writer that keeps the pipe open after restoration can cause a collection error with `EBUSY`.

Run `tests/commands.sh --native stream-scope pipeline-deadline job-control` for [ordered writes](../../tests/fixtures/cli/capture-output.dx), [descendant cleanup](../../tests/fixtures/cli/pipeline-deadline.py) and [interrupts](../../tests/fixtures/cli/terminal-job.dx).

### Pipeline output capture

`dx_process_v1.capture-stages(size, count, limit)` accepts the [typed pipeline](../../.claude/skills/dx/references/commands/processes.md#capturing-a-pipeline) request and an inclusive stdout byte limit.
Reserve the larger of the request size and `4 * count + 4 + limit` bytes in `dx_process_memory`.
Reject a negative limit, a response larger than 2147483647 bytes or insufficient memory with −2 before starting a stage.

Connect the last stage’s stdout to a pipe before applying that stage’s stream actions.
Start all stages, close the parent’s write descriptors and drain the pipe before waiting.
On success, write the status words as in `pipeline-stages`, followed by a little-endian i32 length and that many raw bytes.
Report a nonzero exit or signal in the corresponding status word.
On failure, return the same indexed errors as `pipeline-stages`.
For excess output, report −4 with the final stage index, stop and reap the direct children and discard the partial frame.

### Batch pipeline deadlines

[`process/pipeline-stages-with-timeout` and `process/capture-stages-with-timeout`](../../.claude/skills/dx/references/commands/processes.md#giving-a-batch-pipeline-a-deadline) call `dx_process_v1.pipeline-with-timeout(size, count, limit, timeout-ms)`.
All four arguments and the result are i32 values.
Use the [configured stage plan](#configured-pipeline-stages) and reserve the same space for the response.
With a limit of −1, inherit the last stdout and return status words only.
A nonnegative limit selects the [capture layout](#pipeline-output-capture).
Return −2 for a lower limit or a nonpositive timeout before starting any child.

After preflight, start a single monotonic budget in milliseconds.
Check the remaining time before each launch, while draining stdout and while waiting for every child, including after EOF.
Launch each stage in a new process group and keep its leader unreaped until all stages finish and the capture pipe closes or a failure requires cleanup.
The host needs waitable children and rejects automatic child reaping before launch.
The deadline does not interrupt a blocking operating system call or bound cleanup time.

For timeout, return −5 with all three error indices set to −1.
For overflow, return −4 with the final stage index.
On failure signal every started group, stop the direct children and reap them before returning.
A descendant that leaves its group can outlive the pipeline.
The [native checks](../../tests/pipeline-deadline.sh) cover a leader that exits before its descendant and a stage that closes stdout before it stops.

### Terminal job protocol

The [job API](../../.claude/skills/dx/references/commands/processes.md#terminal-jobs) uses `dx_process_v1.job(op, scope, job, size, count)`.
All operands and the result are i32 values.
Require `--allow-terminal` and a foreground controlling terminal to open the single active scope.
Scope and job handles are positive, invocation-local identifiers.
Never accept a host PID or a process group number as authority.
Require zero for unused operands.

| Op | Input | Successful result |
| --- | --- | --- |
| 0 | None | A new scope handle. |
| 1 | Scope | Zero after closing the scope. |
| 2 | Scope, size and count | A new background job handle. |
| 3 | Scope, size and count | A new foreground job handle after a stop or completion. |
| 4 | Scope and job | Zero and a status snapshot. |
| 5 | Scope and job | A snapshot and one for an interrupted wait or zero for a stop or completion. |
| 6 | Scope and job | Zero and a snapshot after returning the terminal to the caller. |
| 7 | Scope and job | Zero after continuing stopped stages in the background. |
| 8 | Scope and job | Zero after forgetting a finished job. |
| 9 | Scope | One if an interrupt was pending or zero otherwise, clearing the flag. |
| 10 | Scope, limit, size and count | A bounded foreground capture, an interrupt or a stop signal. |

For all three launches, use the [configured pipeline request](#configured-pipeline-stages) and the same indexed failure fields.
Check executable and directory grants before launch.
Prepare the stages in one new process group and hold them until all stages are ready and any foreground handoff has succeeded.
On a setup failure, stop and reap all prepared children without releasing the group.
Opening a redirection can still create or truncate a file.
On Linux an `execve` failure after release becomes exit 127 for a missing file or 126 for other errors.
On macOS the suspended spawn can report a launch error before the barrier opens.

Write one little-endian i32 per stage from offset zero in `dx_process_memory`.
Use −1 for running, 512 plus the stop signal for stopped, 0 through 255 for exit and 256 plus the terminating signal for signal death.
Retain final statuses in input order until forgotten, including during an unrelated terminal read.
Resuming a group immediately invalidates its stopped statuses.
Foreground waits preserve the stopped group’s terminal modes separately from the caller’s modes and restore the caller on return or error.

For operation 10, pass the inclusive stdout limit in the job operand.
Check the [capture capacity](#pipeline-output-capture) and use one job slot until the call returns.
Drain the final pipe while observing every direct stage, even if the pipe has already closed.
On completion return zero and the same frame as `capture-stages`.
An actual SIGINT death returns one and a stop returns 512 plus its signal.
Cancel the group on either event, discard partial output and reap its direct children before returning the terminal.
A nonzero exit, including 130, remains a status in a completed capture.
Return −4 at the final stage for excess output.
Once all direct stages exit, drain any buffered bytes and report a host error with `EBUSY` if another process keeps the pipe open without data.
Release the slot on every outcome and never expose a handle.

Closing sends hangup and continue to live groups, shares a grace period of about 100 milliseconds among them and kills and reaps any remaining direct children.
Limit a scope to 32 retained jobs and a job to 32 stages.
Return −1 for denial, −2 for stale handles or invalid requests, −3 for exhausted capacity and `-256 - errno` for host errors including a busy scope or unfinished job.
The [job control test](../../tests/job-control.sh) uses isolated controlling terminals and injects launch and handoff failures into a separate host build.

### Timed process capture

The [timed call](../../.claude/skills/dx/references/commands/processes.md#limiting-a-childs-lifetime) appends a positive i32 timeout in milliseconds to the four operands of `capture-streams`.
The executable grant, argument layout, input and both output frames are unchanged.
Return −2 for an invalid budget and −5 for expiry.
On failure the guest ignores both frames.

Stage the input before starting the monotonic budget.
Launch the command in a fresh process group.
Use the remaining budget for both pipes, including the last open pipe and any wait for termination after EOF.
Keep the leader unreaped until both streams have closed or the operation has failed.
A descendant can keep either stream open after the leader exits.
On timeout or overflow signal the group, stop the direct child and reap it before returning.
A descendant that leaves the group can outlive the call.

Run `tests/run-wasm.sh process` for the import layout and frame checks.
Run `tests/commands.sh --native process-host` for binary input, full pipes, a closed stream, exit after EOF and a descendant that holds the pipe open.

### Measured process capture

The [measured call](../../.claude/skills/dx/references/commands/processes.md#measuring-one-invocation) uses the same four i32 operands, status codes and stream frames as `capture-streams`.
Reserve 16 additional bytes after the two frames at offset `8 + stdout-limit + stderr-limit`.
The offset uses the requested limits even when both streams are empty.
On success the host writes two little-endian signed i64 values there, elapsed nanoseconds followed by peak resident bytes.
These values may be unaligned.
Write −1 for an unavailable peak.
Other negative peaks and negative durations produce `InvalidArgument`.
On error the guest ignores the entire response buffer, including any partial output and counters.

The [process adapter](../../tools/process-host.h) takes two monotonic readings and reports the peak from `wait4`.
It converts KiB to bytes on Linux and uses the byte count directly on macOS.
The [native checks](../../tests/process-host.sh) compare a large child with a smaller one in the same command.
They also check a larger descendant against its own peak.
On Linux they let an interactive child expire while each capture runs.
The [Wasm checks](../../tests/wasm/process/check.dx) cover unavailable peaks, 64-bit values, a page boundary and host failures including `TimeLimit`.

### Interactive process protocol

The [interactive host](../../tools/child-host.h) uses a full-duplex socket for input and separate pipes for output on Linux with pidfd and close_range support.
The [child API](../../.claude/skills/dx/references/commands/processes.md#interactive-children) calls `child(op, id, a, b)` with four i32 arguments and an i32 result.
Start (0) takes the packed argument size in place of the ID, the combined output limit in a and the lifetime in milliseconds in b.
It returns a positive ID valid until release.
On macOS the host returns `-256 - ENOTSUP` for interactive requests.
The Linux host can keep 16 scopes open and returns -3 (`TooLarge`) for a further start.
Each start checks its own executable grant and keeps separate stream queues, byte limits and deadline.
A handle remains valid during a nested callback and returns -2 (`InvalidArgument`) after release.
The host joins each deadline watcher before reaping its process and assigning the slot a fresh ID.
Write (1) reads a bytes from offset zero of `dx_process_memory`.
Close input (2), interrupt (3), terminate (4) and release (5) take just the ID.
These operations and write return zero on success.
Read (6) takes the wait in milliseconds in a and returns a packed process status, 512 for idle, 513 for stdout or 514 for stderr.
Each output event writes a little-endian u32 length at offset zero followed by at most 16384 bytes.
Pass zero for unused operands.
Negative results follow the batch convention with -5 for the child lifetime limit.

Run `tests/run-wasm.sh process` to check [argument packing, binary stdin and captured results](../../tests/wasm/process/check.dx) without spawning a child.
The [test host](../../tests/wasm/process/host.dx) forwards calls through a table so the checker can inspect the provider’s memory after linking.
The `clock-process-host` runner also links the monotonic clock after the launcher checks `--allow-clock`.
After checking the executable grant, the [process host](../../tools/process-host.h) supplies explicit binary input on descriptor zero.
Linux seals an anonymous file and closes nonstandard descriptors with `posix_spawn_file_actions_addclosefrom_np`.
On macOS the host opens a read-only handle to a temporary file, unlinks it and verifies both handles before writing the input.
It closes the writer before spawning and uses `POSIX_SPAWN_CLOEXEC_DEFAULT` to pass only the selected standard streams.

### Installed script grants

On Apple Silicon and Linux ARM64, [the host build](../../tools/build-host.sh) links the static runtime once for `read-host`, `write-host`, `process-host`, `clock-process-host` and `tcp-host`.
These five names share one executable under `lib/darwin-arm64` or `lib/linux-arm64`.
The platform directory keeps a copied checkout from selecting a runner built for a different system.
Clock-only scripts still use the Wasmtime CLI.

An installation with [private tools](../guide/installation.md#choose-the-host-tools) uses its own Wasmtime and any bundled validator before searching the user's path.
A script granted `PATH` receives the original value, including any directory the caller already selected.
The [installed file check](../../tools/host-inventory.sh) hashes the common runner once and checks that the other entry points still name the same file.
`dx doctor` checks the recorded hashes before invoking the private runtime.
An upgrade checks them before reusing the current installation.
Ordinary builds and runs skip this inventory.

Each installed [script runner](../../tools/script-host.h) reads its grants from descriptor 5 and closes it before starting the guest.
Directory runners first read the preopen path and import selection as two NUL-terminated strings.
The import selection is `wasi`, `clock-host`, `process-host`, `clock-process-host` or `tcp-host`.
The TCP entry point and a directory runner selecting `tcp-host` read three more NUL-terminated fields.
These encode the connect port, listen port and remaining non-TCP import selection.
Each port is a canonical decimal integer from 0 through 65535 and zero denies the corresponding operation.
The executable list contains only exact absolute paths and must be empty when the command does not import process calls.
An empty executable list denies every child request.
When the process host has terminal access, the NUL-terminated marker `--allow-terminal` follows the end of the executable list.
It precedes the environment list and cannot be an environment name.
The environment list contains only the names requested with `--env`.
It is optional unless the terminal marker is present.
Each entry ends in NUL and an empty entry terminates each list.
The host reads the current values once and supplies the same environment to the guest and every child.
It skips absent names and preserves empty values.
Only the TCP selection links the [bounded loopback operations](../../tools/tcp-host.h).
For mapped runs the installed runner sends trap offsets over descriptor 4 and keeps the guest’s stderr separate.
A missing script host selects the temporary runner.
Other custom imports still use the general runner.
The [launcher tests](../../tests/local-compiler.mjs) check an edit during compilation and a newly reachable clock import.

On Linux a [Wasm or WAT build](../../.claude/skills/dx/references/commands/scripts.md) can reuse a verified loose command or module without starting Node.
A fresh build lets the compiler decide which host imports survive tree shaking.
A command with only WASI Preview 1 function imports can seed the run cache.
The retained imports select `dx-clock-v1` for the clock, `dx-process-v1` for child processes and `dx-clock-process-v1` for both.
Loopback TCP adds `tcp` after any clock and process names in the tag.
Each input digest starts with the record tag and a newline so moving the files into the plain cache fails verification.
Other retained custom host imports yield a `dx-build-v1` digest for this build alone.
After checking the binary and its digest the launcher can publish it without granting host access or saving a run record.
For WAT the launcher runs `wasm-tools print --name-unnamed` on the verified binary and publishes the result only after the printer succeeds.
A newer command in the general runner’s cache does not prevent a direct build or run from checking the current sources.
The [launcher tests](../../tests/launcher.mjs) check first builds, separate binaries, backdated edits and damaged outputs.
[Compiler selection tests](../../tests/local-compiler.mjs) require the standard directory on a cache hit and reject text in place of binary Wasm.

The [dX compiler](../../compiler/lookup.dx) can refresh a loose module after an edit without starting Node.
A prior module in `dx-modules-v2` does not prevent the first direct build from creating its own `dx-module-v1` record.
The [launcher](../../dx) checks the module header and the validated binary against the digests returned for this compilation.
[Integration tests](../../tests/local-compiler.mjs) edit an import during a build and compare the resulting record with a fresh compilation.

Short `dx fmt --check` lists can reuse the [dX preview command](../../tools/preview.dx) without granting directory access.
[Launcher tests](../../tests/launcher.mjs) check diagnostic order and failures that precede clean files.

Use `dx build -` to compile a command or `dx build --module -` to compile a library from stdin.
Wasm and WAT default to stdout.
A native command requires `-o FILE` and a source map requires a file entry.
For example, `dx build --module counter.dx -o - | dx recover - increment | dx build --module - -o rebuilt.wasm` rebuilds one export.
The compiler resolves standard imports directly and loose local imports only under an explicit `--workspace DIR`.
It labels stream diagnostics `<stdin>` and rejects empty input so an upstream failure cannot turn into an empty module.
The launcher bypasses the file cache for this virtual entry.
The optional [native build host](../../tools/build-host.sh) captures that entry once and evaluates [compile-time expressions](compile.md#evaluation) without Node on Linux amd64.
If the compiler declines the native protocol, the ordinary driver reads the same snapshot.

The self-hosted launcher runs executable scripts beginning with `#!/usr/bin/env dx`.
The launcher and formatter recognize `#!` only as the first two bytes, with no leading byte order mark or intervening NUL.
When loading [dX source](../../.claude/skills/dx/references/language/syntax.md), the compiler reports a leading `U+FEFF` at line one, column one of the affected module.
This check leaves imported data files to their own readers.
Formatting and delimiter repair leave the mark in place.
The reader ignores a leading `#!` line at offset zero and preserves source offsets.
[Shared cases](../../tests/reader-boundary.test.dx) check the reader and [Tree-sitter](../../tree-sitter-dx/test/boundary.mjs) against the same written forms and UTF-16 ranges.
An extensionless script can import a sibling `.dx` module of the same name.
Arguments after the entry path belong to the guest, including strings that look like grants.

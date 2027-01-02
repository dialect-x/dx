# Resident checks and session inputs

[Specification](../../spec.md) · [Iteration and execution](index.md#iteration-and-execution) · [Glossary](../glossary.md)

## Project checks

Each [project request](commands.md#rechecking-a-project) scans the directory again.
The [checker](../../compiler/project-check.dx) compares the contents or read error of each input against the previous request, including absent manifests, locks and transitive imports.
It keeps the first diagnostic and the resolved module paths for each reusable entry.
It recomputes the set of distinct errors because adding or removing another caller can change how a loose module resolves.
Reading a former dependency to validate a cached result does not make an unused draft part of the project.

The session reserves separate limits of 8,388,608 UTF-16 units for input contents and for results including paths and estimated entry overhead.
An entry with a missing snapshot is checked again.
The [session tests](../../compiler/project-check.test.dx) use a small limit to force this case while an unrelated file stays reusable.
The [command tests](../../tests/commands/project-check.sh) change files between replies without restarting the process.

Within one scan, the [caller cache](../../compiler/caller.dx) shares successful checks of ordinary imported functions across loose entries and workspace libraries.
Each entry still loads and resolves its entire graph, including the standard library.
For each reusable namespace the cache compares the source path, complete text and ordered pairs of import aliases and resolved targets against the first snapshot seen by that name.
The scan counts the full text against its limit even when two callers already share the same input.
Changing a dependency's library name can change a resolved target without changing the importer.
The checker then checks the whole caller again and keeps the original snapshot for later callers.

[Validation and position queries](../../bench/editor.md#sharing-imports-between-checks-and-lookups) use separate groups of checked bodies under one limit.
An ordinary check leaves cursor positions unset.
The first query records the positions per reusable source, including an empty list for any source without a request in that graph.
A later query with different positions falls back to a full check without replacing the earlier positions.
The set of standard modules, the set of imported namespaces with `impl` declarations and the presence of checked storage must agree.
A method can depend on an implementation outside its own import graph.
The entry and all modules that import it, including cycles, always get fresh checks.
They cannot supply an import to the remaining modules, so their source snapshots use none of the caller cache budget.
If one of them supplies a global implementation or is a standard module, the checker checks the entire graph again.
A missing reader snapshot or a nonstandard recursive type group also requires a full check.
With a resolver, sharing requires a workspace graph with valid module names and no inline namespaces.
A resolver can otherwise assign the same name to different bodies within an unchanged file.

The checker omits a body only if it is monomorphic, has no local specialization edges and needs no effect or staging proof.
Checked standard generics must have no outgoing specialization edges.
Direct cursor requests and indirect reports both require a fresh body.
The current caller can still demand a body for a proof, including a call through a helper to an effectful import.
Only a successful check of the entire caller and its requested answers publishes reusable function names.
The cache expires after one scan and charges its limit for input lengths, points, keys and saved names.
Reaching the limit resumes ordinary checking without changing the count of whole entries reused from the previous request.
The [caller tests](../../compiler/caller.test.dx) compare failures with fresh checks and exercise cycles, rebound library imports, changed sources, different standard libraries and small limits.

The [editor worker](../../plugins/vscode/src/project.ts) starts a separate body cache for each workspace check and replaces it when the folder changes.
Ordinary diagnostics and navigation use the complete document pass.
The [host tests](../../plugins/vscode/tests/runtime.test.mjs) check folder boundaries, cancellation between expensive checks and publication after the last entry.
The [editor tests](../../compiler/editor.test.dx) compare diagnostic positions and query a definition after a shared check.

## File checks

The [REPL loader](../../compiler/lookup.dx) uses the same saved file contents as editor requests when checking standard library imports.
The [namespace collector](../../compiler/module.dx) remembers which declarations can provide exports, packed traits or standard library functions that need checking before use.
These lists preserve source order and malformed forms so later passes can report their original diagnostics.
The compiler treats declaration arrays as immutable and rebuilds the lists when an editor query or trait expansion replaces the array.
Files that may contain compile-time evaluation still use the full standard library declaration scan.
The [launcher tests](../../tests/launcher.mjs) edit a dependency without changing its length or timestamp and corrupt a UTF-8 character across a read boundary.

The [file watcher](../../compiler/lookup.dx) compares each file with an [immutable copy](../../std/cli.dx) of its bytes, comparing eight 16-byte SIMD blocks at a time where possible.
The comparison combines differing bits with bitwise OR and checks individual bytes at partial block boundaries.
Each comparison requests up to 65,520 bytes starting with the first read, so an unchanged file can cross several 16 KiB snapshot pages in one call.
A mismatch near the start can read more bytes before it is detected.
The [file tests](../../tests/wasm/scoped-file/reader.dx) cover short reads across block boundaries, length changes and mutations of the original byte array.

[Build sessions](../../tools/build-session.mjs) reuse the initial Wasmtime heap setting of ordinary project builds when at least 1 GiB is available.
The [launcher tests](../../tests/local-compiler.mjs) exercise the memory threshold and check that batch workers keep their smaller heap.

The public resident checker uses `session check` or `session inspect` to validate requests in [dX](../../compiler/session-request.dx).
It preserves selector text and source overlays and rejects build and evaluation requests without closing the session.

The resident checker accepts `type --sexp [--with-definition] --select QUERY` for saved and unsaved entries.
The `forms` field holds the same text as the one-shot command without the final newline.
The [overlay tests](../../tests/check-session.mjs) compare local and standard definitions and revalidate edited dependencies.

The [resident checker](../../tools/standalone-session.mjs) considers the entry size and the first request when choosing its starting heap.
If either spans at least 32 KiB and the system has at least 1 GiB available, a project check starts with 256 MiB to hold its snapshot during an edit.
Later edits keep the same worker and the [launcher tests](../../tests/local-compiler.mjs) check the threshold and low-memory behavior.

On Linux amd64 with Bash 5 and procfs or Apple Silicon macOS with the system Bash, an installation without the native build host uses the [portable session host](../../tools/portable-session.sh) for direct layouts.
On macOS the launcher opens two private pipes, unlinks their names and compares directory device and inode numbers between requests.
When a check, build or test worker retires on macOS, the launcher closes the request pipe and gives the worker time to exit before stopping a stuck reader.
This limit applies only to shutdown after the exchange ends.
A macOS reader can miss the last writer closing a named pipe and stay blocked.
`dx eval` therefore opens and closes its request pipe again until the evaluator exits, which keeps its final diagnostics and status.
A Linux amd64 installation under Bash 3.2 or 4 uses the same pipes for check, build and test sessions.
The Linux launcher with Bash 5 and procfs uses a coprocess and compares each directory with its open descriptor.
Both launchers keep the selected compiler image for the lifetime of the session.
A source checkout with only the compiler seed in `lib/` can also run `dx check --stdio FILE` and `dx build --stdio FILE` this way.
The launcher builds the line reader on demand and selects the worker heap when the first request arrives.
On Linux, [checker and test sessions](../../tests/commands/checkout-session.sh) can share that reader even when they open the same compiler on different file descriptors.
If another compiler replaces a helper before verification, the launcher rebuilds and verifies it in a private directory.
Run `tests/commands.sh checkout-check` for [dependency diagnostics, positions and overlays](../../tests/commands/checkout-check.sh).
The session restarts the worker when the manifest appears or disappears or a granted directory changes identity.
The [dX line reader](../../tools/session-line.dx) separates requests on LF, CRLF or CR and escapes backslashes and NUL bytes for the shell.
The compiler handles checks in `session inspect` mode and resolves diagnostics using the original display paths.
In `session publish` mode the [portable publisher](../../tools/publish-module.sh) reads the counted input names and Wasm bytes from a private pipe.
It validates each module and stages Wasm or printed WAT beside the destination before replacing the output.
Run `tests/commands.sh checkout-build` to [execute both output formats before and after a failed edit](../../tests/commands/checkout-build.sh).
The [package checks](../../tests/portable-check.sh) cover recovery after a trapped computation and rejection of a new hard link to an import.
The [general session host](../../tools/standalone-session.mjs) uses the same record boundaries.
Unicode line and paragraph separators inside a string survive a [rename preview](../../tests/check-session.mjs) without changing the next request.
The public selector, evaluator and builder use the same framing on pipes.

With a standalone compiler, `./dx check --stdio FILE` keeps a Wasmtime process open for checks, position queries, effects and analysis snapshots.
Send `bindings`, `calls` or `calls --bindings` to retrieve the same S-expression as the corresponding standalone command.
Use `./dx build --stdio FILE` for repeated command builds or `./dx build --module --stdio FILE` for libraries and plugins.
Each [`build-import` request](commands.md#checking-a-change-to-an-imported-module) uses the selected output kind and supplies one import revision.
A draft can reuse a reply for the same path and source after validating its inputs.
Only saved builds can read or replace the recovery frame for the project on disk.
Checks, queries and builds for the same revision share one prepared graph and up to 16 successful replies while every recorded source, manifest and lockfile remains byte-identical.
The prepared graph stores the result of whole-program validation, including a deterministic diagnostic if validation failed.
Display path overrides can reuse validation and selector spans for the same graph and symbol index.
Replacing either input requires a fresh check and source positions.
Cursor queries can still resolve symbols independently.
The session also checks whether a previously absent lockfile appeared.
A changed or unreadable input invalidates the replies for that revision.
The first unsaved edit shares the saved syntax and checked baseline but keeps later replacements separate.
When an unsaved edit changes the set of source paths, the checker can retain one previous working copy for undo.
The first and most recent edits of that copy guide selection.
A [dependency draft](commands.md#checking-a-change-to-an-imported-module) matches only when both the path and the supplied bytes agree.
Identical text supplied as the entry or as a different dependency starts a distinct check.
The checker still revalidates the recorded inputs before using a reply and resolves imports again for changed text.
Returning to disk drops both working copies and revalidates every saved input in its original read order, including imports absent from the last edit.
This also preserves the baseline for the next edit after undo.
Each revision keeps one independently prepared snapshot as a baseline and resolves all inputs before considering reuse.
On the next load the checker can reuse syntax for identical paths and text from the last complete source graph.
It resolves imports and checks declarations again.
Resident builds use the same source validation and syntax reuse as checks.
The session stores the complete encoded replies for command builds and module builds under separate keys.
The launcher [validates the Wasm and checks the output path](../../tests/build-session.mjs) on every publication, including a repeated build after an independent change to the output.
Successful builds report distinct input paths before namespace expansion, including manifests and present lockfiles.
On Linux amd64 the native publisher accepts local library command and module builds under the same grants as the native checker.
For an installed or explicitly selected compiler, the native host copies its bytes into a sealed memory-backed file on startup.
When a package reproduces the general compiler from its sources, it also ships a [smaller command](../../compiler/resident-command.dx) restricted to native resident checks and builds.
For default installed sessions the host verifies the SHA-256 digests of both sealed images before choosing the smaller worker.
Explicit compiler selections, missing or mismatched pairs and hosts without the kernel hash interface use the general compiler.
The host uses that copy when restarting a worker after a grant changes and continues to check output aliases against the original compiler path.
The [installed session checks](../../tests/release-loop.sh) overwrite the compiler in place, replace the source directory and exercise fallback when either paired image changes.
With `--workspace DIR`, libraries can resolve sibling dependencies under that directory while loose files retain their own import root.
The publisher verifies the directory identities and library layout before requesting a build and again before publishing the result.
An output cannot alias a loaded input or occupy the reserved `dx.lock` path beside the entry manifest.
For a draft build, the compiler places the proposed path first in the publication so the host can accept a missing source.
The publisher checks its parent directory and file name even when the file has never been saved.
The publisher compares directory identities so a link to the entry directory preserves that restriction.
Field, argument and function result mismatches show both types using the caller’s import aliases.
For a transitive standard type without a direct import, the standalone checker shows the conventional name such as `option/T`.
It keeps `std/option/T` when another namespace owns `option`.
The host reopens the compiler when the entry gains or loses a manifest or a granted directory changes identity.
On Linux amd64 the launcher keeps a private copy of the selected compiler open for this purpose.
Replacing the compiler path takes effect only in a new session.
If the source directory is missing, the current request fails and the next request can reopen it.
The checker preserves an ambiguous diagnostic verbatim in its JSON reply.

For WAT, the publisher sends the verified Wasm to `wasm-tools print --name-unnamed` and captures its diagnostics separately.
It rechecks the grant and destination after printing and publishes the staged file by rename.
A failed printer leaves the old file intact and produces one JSON error in a resident session.
One-shot library builds share the same Wasm record across both output formats and stage printed stdout until the printer succeeds.

The default [resident checker](../../.claude/skills/dx/references/commands/check.md) verifies inputs before reusing either a success or a diagnostic.
The [editor benchmark](../../bench/editor.md#editor-check-latency) measures valid edits, invalid edits, repairs and repeated requests separately.
The self-hosted checker reuses unchanged source text and syntax across edits.
Editor requests can reuse independent checked bodies after additions, removals and replacements of free functions, type aliases and tests.
Comments and separators between declarations can also change.
If a file or namespace changes its declaration count, the other forms must retain their order and meet the [usual reuse rules](embedding.md) for each edit.
The loader shares the original top-level forms across namespaces from each file.
The planner compares them in written order, including every import and module directive.

An isolated check requires the complete header to stay byte-identical, including generic parameters, trait constraints, effect permissions and priority hints.
The result may be a simple name, a type application or a callback type.
An edit to a function with an inference hole at any depth in its result requires ordinary checking of its file and every importer.

The [revision planner](../../compiler/revision.dx) compares resolved imports and walks back through every importer of the edited namespaces, including cycles.
It falls back to a complete check if the affected set includes a standard namespace or explicit trait implementation.
Otherwise, effect analysis can reuse standard helper bodies checked in the independent baseline.

The [effect checker](../../compiler/effect.dx) reuses a completed proof only when every function with an explicit `:effects` bound retains its checked body in the same relative order.
A single scan of the earlier functions allows unrelated helpers to shift a bounded function to a different slot.
The checker repeats the proof in declaration order when a bounded function is new, changes its checked body or moves past another bounded function.
The checker still validates callback arguments and results in [edited functions](../../compiler/revision.test.dx).
It can reuse a list of generic references and method calls only for the identical checked function in its original slot.
Every pass rebuilds the specialization graph and revalidates growth, exports and tests.
Generic declarations, calls to local generic functions and method dispatches remain candidates whenever the graph includes a generic declaration.
For other callers only checked standard generic declarations can contribute a specialization.
The [revision tests](../../compiler/revision.test.dx) check collisions, saturated masks and the distinction between growth and effect diagnostics.
Namespaces in the same source file are rechecked together.

Position queries and analysis reports share the recorded pass with checks in any request order.
A resident command or module build can reuse checked functions after an inspection of the same prepared graph and symbol index.
A direct build after an edit can also use independent bodies from a previous position query or check.
A successful build of a multi-unit program can supply one independent baseline for later edits.
The first editor check or query after an edit can reuse those functions while checking current test bodies and recording new source positions.
The [revision planner](../../compiler/revision.dx) identifies unchanged declarations before the compiler reuses a checked body.
The baseline includes standard functions reached during lowering.
When a revision plan retains a declaration and its imports, a build can also reuse checked record fields and enum cases without type arguments.
Both passes must share the defining scope and neither may observe editor positions.
The compiler resolves specialized members separately and assigns heap indices anew for every module.
It can also retain successful checks that a native function boundary exposes no checked callback fields or payloads.
A matching declaration offset only selects a cache slot.
Reuse requires the same checked signature object, so a rechecked declaration must pass the storage check again.

When a loose build adds or removes namespaces, the planner can match units by namespace and loader identity across both graphs.
It rechecks changed files and all their transitive importers, including cycles.
Changed source files must contain only imports, ordinary functions, type aliases or simple record and enum declarations.
A change affecting a standard namespace, explicit implementation or recursive group on either side requires a fresh check.
This fallback starts from a successful build without a recorded editor pass or test suite.

If checking or lowering records call target predictions, the next build checks those bodies again to reproduce their metadata.
The extra build baseline covers multi-unit programs with up to 1,048,576 UTF-16 code units by default.
Resident command and module publication sessions and test workers allow up to 4,194,304 code units.
Each distinct source file counts once.
Larger programs still compile and skip this reuse.
On a reply cache miss it checks exports and layout and emits a new binary.
A repeated build of the same kind can reuse a successful reply after rechecking the inputs.

After an error the binary publication session can retain the watched inputs and completed frames of one successful revision.
An exact undo reuses a frame only after checking every input, including imported sources, manifests and the absence of optional lockfiles.
The recovery record keeps no prepared graph and supplies no diagnostics.
Command and module frames have separate keys and one-shot requests never consume a recovery frame.
A new successful build replaces the recovery opportunity.
The host still validates the result and checks the destination before publishing.

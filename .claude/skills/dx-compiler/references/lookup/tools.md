# Source tools and library graphs

[Documentation](../../../../../docs/index.md) · [Compiler inspection](../lookup.md) · [Glossary](../../../../../docs/glossary.md)

Run `node tests/search.mjs --compiler "$PWD/dx.wasm"` and `node tests/select.mjs --compiler "$PWD/dx.wasm"` with a rebuilt command.
Use an absolute compiler path because the fixtures run outside the checkout.

When adding an import to a bundled tool, include its sources in [distribute.sh](../../../../../tools/distribute.sh).
Run `tests/commands.sh --compiler FILE.wasm launcher` to exercise the installed command without Node and a cold build with an explicit compiler.
A warm cache can hide a missing source file.

The standalone selector compiles [span.dx](../../../../../compiler/span.dx) once and passes each source and label through a fixed 64 KiB page.
Build the whole module so its re-exported memory and transfer functions are available.
Validate UTF-16 after the last page of each field because a surrogate pair can cross a page boundary.
The adapter returns written forms in closing order for syntax inspection.
For source queries it retains opaque WasmGC references to a compiled `selector/Request` and a [prepared input](../../../../../std/selector-input.dx).
The command and reader share the [same cache accounting, view conversion and position queries](../../../dx/references/commands/selectors.md#prepared-inputs).
Use `query-info` for the optional file scope, literal groups, listing flag and patch flag.
Pass the groups and remaining UTF-16 cache capacity to `document` with the current source and label.
It returns the document handle, optional generated view, retained unit count and skip flag.
A count of -1 selects the single-query reader without retaining the document.
The host supplies native substring search through `reader.contains` on ordinary text.
The dX reader checks a new JSON, CSV or Markdown view after conversion.
On a byte-identical cache hit, pass the groups and current text to `may-match` with the document handle and request.
Detailed hits carry the rendered replacement for each edit.
Check a file-scoped patch against both the selector library and the installed command after changing request handling.
The reader renders complete `--spans` records in batches.
For plain output and patch previews, call `preview-rows` only after validating the whole request and completing any requested check.
The count advances by complete rows.
A batch can end with one long match whose text the host inserts at the returned position from the original source.
Both the insertion position and the half-open source range count UTF-16 units.
Pass a callback to `run` to get one complete match per call, even when a match spans several lines.
For `--forms` and written ranges it packs at most 8,192 pairs of little-endian UTF-16 offsets into the shared page.
Consume the pairs before returning from the callback.
Slice original source at those offsets so nested matches share overlapping input.
The host flushes buffered rows before reading the next input.
Detailed matches carry optional head and name ranges in source order.
The patch adapter reports matches after validation and copies edited text only for writes, checks or `--source`.
A source-only request returns the edit count without sending each original range.
Copy at most 32,768 UTF-16 units per page and finish reading each result before reusing the page.
The selector checks include an edit that grows beyond one page and a host-independent caller with `:effects []`.
Run `tests/commands.sh --compiler lib/dx.wasm select tree-tools search-cache` to check reader offsets, reconstruct edits from previews and verify cache invalidation.
For checkout startup changes, compare cold and warm commands in separate checkout caches and include a same-size edit with restored timestamps.
Exercise each checksum worker with a command that writes the correct output and then fails to ensure the launcher checks its exit status.
Compare the captured list passed to the compiler with a separate serial checksum of the same files in dependency order.
When timing repeated queries, alternate requests between two resident processes on the same files and compare the replies byte for byte.
Keep the source and label lengths in UTF-16 code units and test a source larger than one memory page.
Use [range.dx](../../../../../compiler/range.dx) for the separate stdin inspection command.

## Checking local library graphs

Run `node tests/deps.mjs --compiler dx.wasm` to compare local reports and diagnostics with the default launcher.
Use `deps` or `deps-json` on the standalone command with the library directory in `--entry` relative to the workspace preopen.
The default Linux amd64 launcher runs [dependency-report.dx](../../../../../compiler/dependency-report.dx) for library graphs.
Keep manifest and lockfile reads in [library-input.dx](../../../../../compiler/library-input.dx) so the command and the compiler agree on missing files and workspace boundaries.
When invoking the full compiler, the launcher passes `-- --manifest-root DIR` after `target`, `deps` or `deps-json` to recognize duplicate WIT paths even when a relative path steps above the workspace and back into it.
Use this root only when comparing paths and keep all loader paths relative to the preopen.
Keep [manifest parsing](../../../../../compiler/manifest.dx) independent of file access.
The [library graph](../../../../../compiler/library.dx) takes a loader and checks workspace boundaries before requesting a manifest.
Verify both a shared dependency reached through two branches and an edge back to an active ancestor.

The Linux amd64 launcher uses [target-entry.dx](../../../../../compiler/target-entry.dx) for ordinary command builds and runs with the default compiler.
Reuse `manifest/target` and read the live manifest even when the helper and the command build are both cached.
Check the installed route and backdated manifest edits in [the release loop](../../../../../tests/release-loop.sh) and checkout reuse in [the local compiler checks](../../../../../tests/local-compiler.mjs).

Keep the Wasmtime feature flags and initial heap for manifest operations that use the full compiler aligned with ordinary project checks.
A different heap forces Wasmtime to compile another copy of the same command.
Measure the first `deps`, `fetch` or `--target` request after a small `dx check` with an empty engine cache.
The [launcher fixtures](../../../../../tests/local-compiler.mjs) check the selected heap and exercise checkout reuse after a backdated source edit.

For program queries the launcher selects `--library` when `dx.lib` exists beside the entry.
The graph supplies a resolver to `source/load-library`.
Resolve each import and inline namespace in `module/bind` before consulting the loaded namespace cache.
Keep the written alias and use the provider’s declared name for namespace identity.
Exercise a private import from a later file after its provider has loaded the same namespace.
The integration fixture in `tests/deps.mjs` checks shared opaque types, position queries and separate workspace and script grants.

## Checking pinned libraries

Run `./dx test tests/sha256.test.dx compiler/manifest.test.dx compiler/lock.test.dx` for pure checks.
Use `node tests/git-libraries.mjs --compiler dx.wasm` and `node tests/git-graph.mjs --compiler dx.wasm` to exercise the standalone fetch adapter, offline builds and transitive grants.
For `fetch-tree` pass a JSON line containing `commit` and `files` followed by the raw output of `git ls-tree -rz`.
An empty file list selects the root manifest and dX sources in tree order.
A list of data paths selects those blobs in request order.
Run `./dx test compiler/git-tree.test.dx` to check path handling, both object formats and malformed records.
For `fetch-blobs` grant only the empty private snapshot root for the first batch and reuse it for imported data.
The compiler creates missing parent directories after validating each batch.
Pass the JSON array from `fetch-tree`, a newline and the raw response from `git cat-file --batch`.
The reader validates the whole batch before creating any files.
Discard the private snapshot after a write failure because earlier files in the batch can already exist.
Run `./dx test compiler/git-blob.test.dx` to check malformed batches independently of Git.
The adapter supplies an origin to `fetch-plan`, a JSON array of staged relative paths to `fetch-inventory` and candidate lockfile text to `check-lock` or `publish-lock` on stdin.
Both lock queries resolve the complete graph first.
Only `publish-lock` creates a staging file beside the selected library’s lock and renames it after close.
Compare the returned file order and digest against a version 2 fixture before changing the inventory algorithm.
The compiler sorts new inventories but must reject disordered lists in existing locks.
An empty origin selects the local root.
For a Git provider the compiler walks its exposed namespaces and their local imports to find [JSON settings](../../../../../docs/spec/data-imports.md) and [CSV columns](../../../../../docs/spec/csv-imports.md).
The `dataFiles` field of the fetch plan lists their paths relative to the library.
Keep per-entry inline names separate when sharing parsed files and stop at external library aliases.
Verify that a shared transitive provider contributes each data file once and that changing only that file invalidates its snapshot.
The [lock resolver](../../../../../compiler/lock.dx) checks every edge against the root grants and hashes each inventory before interpreting its manifest.
Read pinned namespace contents from the verified snapshot.
Test with a loader that counts reads and refuses access to files outside the inventory.

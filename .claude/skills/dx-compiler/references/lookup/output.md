# Running sessions and comparing build outputs

[Documentation](../../../../../docs/index.md) · [Compiler inspection](../lookup.md) · [Glossary](../../../../../docs/glossary.md)

For independent cases with the same directory grants, `--entry a.dx session -- --batch a.dx b.dx` accepts `entry b.dx` as a fresh session.
An internal batch can send `inspect-source ` followed by a JSON string for the virtual entry and one or more tab-separated inspections.
Put a tab before each `module`, `check`, `effects NAME` or `type LINE COLUMN` query.
Validate all queries before evaluating the first and keep the original reply bytes in order, separated by tabs on one line.
Revalidate every imported file when processing a later request, even for the same entry text.
Keep module emission out of public `check-source` and ordinary single-entry sessions.
Check a missing entry, an overlay followed by a disk build and a changed import before trusting a reused reply.
Every switch discards the current graph, documents and reply cache, even for the same path.
Keep entry switching out of public `check --stdio` requests.
Run `tests/commands.sh command-runner build-session effect-model` with a rebuilt command and include a denied entry followed by a valid request on the original file.

Preserve the directory grant for each path and use `symbol/for-pass` to isolate inferred results and cursor state.
Compare against fresh sessions with `node tests/check-session.mjs --compiler FILE.wasm --reuse` and run the `libraries` group for workspace and lockfile edits.

For a direct invocation from the checkout, run it with Wasmtime and grant the source directory with `--dir .`.
Use `--std --entry tools/find-files.dx build` to produce an executable command or `--std --entry compiler/lookup.dx emit main` to export the ordinary dX function.
Redirect stdout to a new Wasm file and check the exit status before using it.
A single `build` accepts no names or `--from`.
It checks that `main` is public, takes no arguments and returns unit.
The resulting `_start` lets Wasmtime pass arguments through WASI and keeps binary stdout free of a printed unit result.
Use `node tests/bootstrap.mjs lib/dx.wasm` to exercise the command and the in-memory compiler together.

For several raw binaries under the same directory grants, use `--entry first.dx module -- --batch second.dx third.dx` or replace `module` with `build` for commands.
Read the [signed frames](tests.md) in order and check each for a diagnostic before writing the outputs.
These two batch modes have no compile-time evaluator because scalar requests and frames would share stdout.
Use single builds for sources that require `compile`.

The `build-inputs` query returns JSON with Base64 `wasm` and an `inputs` array of path and SHA-256 pairs.
Use `emit-inputs` with an ordered list of function names or `module-inputs` without names for the same report on a tool module.
For manual component assembly use `component-inputs` without names and pass the decoded `wasm` to `wasm-tools component embed`.
For `compile` in a component target, the native build host uses `component-inputs -- --stream ROOT REPO` with `DX_SCALAR_HOST=binary`.
Keep the input report and host declarations from that same compilation.
Test a warm build with a changed WIT file and then a changed dX file containing a compile-time trap.
Check that both failures preserve the old artifact.
The `component-inputs` query adapts marked signatures for the canonical ABI while `module-inputs` preserves dX callback identity on ordinary exports.
Hash the snapshots read during compilation, including files verified by library resolution.
Reading the files again after compilation can associate new source with stale code.
Keep the report outside the binary and compare its decoded bytes with the raw `build` query.
Run `tests/commands.sh --compiler FILE.wasm launcher libraries git-libraries` to check reuse, mid-build edits, workspace grants and lockfile changes.
Measure repeated launches with `bench/warm-run.sh --compiler FILE.wasm --runs-only 11`.

Run `tests/commands.sh --compiler FILE.wasm search-cache` for tool modules.
Block compiler execution after warming a tool and edit the file it inspects.
A fresh answer verifies that only the tool was cached.
Edit the tool itself or an import and require a rebuild.
Warm two permutations of the same exports and verify both independently with compilation disabled.

The `mapped-build` and `mapped-module` queries return three [frames](../../../../../tools/standalone.mjs) containing the raw Wasm, a JSON array of distinct paths and the ordered [marker stream](../../../../../compiler/line-map.dx).
Each frame starts with its decimal byte count and a newline.
With `--trace ROOT REPO SNAPSHOT` or `--stream ROOT REPO SNAPSHOT` the compiler also writes a `dx-trace-v1` header and input proof to stderr for a loose WASI command.
For a loose command with custom imports, `--stream ROOT REPO SNAPSHOT` reports `dx-mapped-v1` so an explicit compiler can publish the build without a direct-run cache entry.
Run `tests/commands.sh remapped-references` to check this path and the retained import order.
When an explicit compiler returns no trace header for a build, the launcher can use a complete `DXWASM1` response verified by the build host if no cache proof was requested.
For a module use `mapped-module` with the same stream arguments and leave out command trace proofs.
Use `--entry FILE --library mapped-build -- --stream ROOT REPO` for local and workspace libraries and substitute `--trace` for runs.
For a workspace, pass the entry relative to the physical workspace root and use the same root for the mapper.
Omit the compiler snapshot because library resolution must check the manifest and optional lockfile each time.
For commands that also read the monotonic clock, the compiler uses `dx-clock-trace-v1` in the header and digest.
Use `dx-process-trace-v1` for child processes and `dx-clock-process-trace-v1` for commands with both imports.
A trace with any of these imports still reports its tag on stderr for the grant check when no proof is available.
For other retained custom host imports, `--stream` emits the frames without a proof and `--trace` defers to the general runner.
The launcher verifies the digest of the entire response before saving the frames and proof as `.frames` and `.inputs`.
It uses rename-only moves from the private work directory when available.
Across mounts or with older versions of `mv`, it stages both files beside the cache entry before renaming them in order.
To test reuse, count mapped compilations in the [installed launcher checks](../../../../../tests/release-loop.sh) and truncate only the marker tail to force a miss.
The marker count and every field use unsigned LEB128.
Each marker has a body ordinal, a byte offset from the first instruction and a source number.
Source zero restores the first marker of this body.
A positive source number starts at one in the path array and precedes the line and UTF-16 column.
Ordinals, offsets and coordinates start at zero.
When offsets coincide use the last marker and retain the first as the default.
Use the [source map reader](../../../../../tools/source-map.dx) from the same checkout as the compiler.

Run `tests/run-wasm.sh --exports` for the shared command fixtures and add `--list` to see their names.
Pass a name directly to `tests/run-wasm.sh` for a focused run.
Use `tests/run-wasm.sh export-errors` after changing `lookup/explicit-exports` or `export-declarations` alone for the module rules.
Plain checks reserve implicit functions and test names while command builds reserve the generated entry point.
Pass resolved global, table and tag targets into the emitter so validation and lowering use the same declaration.
Use `bindings` to link providers and consumers across separate modules.
The command builder appends `main` as the final target and reserves the final label for `_start`.
The emitter queues each target once and passes its local slot to the binary writer for each label.
The wrapper calls the slot for `main` even when an earlier explicit export already selected that function.
Check alias identity and host calls in addition to inspecting export names.

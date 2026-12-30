# Standalone queries, tests and source entry points

[Specification](../../spec.md) · [Bootstrap and distribution](index.md#bootstrap-and-distribution) · [Glossary](../glossary.md)

The [launcher](../../dx) loads the [test functions](../../tools/test-command.sh) only for `dx test` and the [evaluation functions](../../tools/eval-command.sh) only for `dx eval`.
Other commands skip parsing both files on startup.
For a [focused test](tests.md#native-focused-tests), the test script returns after defining the single-file handlers.
Listings, Markdown pages and discovery load the remaining functions.
The launcher dispatches tests before it parses build targets and run grants.

The `build` query selects a public, nongeneric `(fn main [] unit/T ...)` and exports a nullary `_start` wrapper that drops the unit result.
The wrapper is separate from the initializer that sets up shared literal data.
The `emit` query preserves the requested function names and signatures.
The rebuilt command [emits a seed](../../tests/seed.mjs) with `./dx build --module compiler/adapter.dx`.

The [host interface](../../compiler/adapter.dx) and the CLI share [source preparation](../../compiler/pipeline.dx) and [function emission](../../compiler/build.dx).
The [JavaScript binding](../../tools/in-memory.mjs) accepts source snapshots and returns Wasm bytes or a diagnostic.
Omitting the names uses the same module exports as `./dx build --module`.
Passing a nonempty list selects those functions in order and retains their dependencies.
The compiler and each fixed snapshot expose `compile` for modules and `buildCommand` for WASI commands.
The latter uses the same entry validation, reachable functions and `_start` wrapper as a file build.
The same interfaces expose `check`, `typeAt` and `definitionAt` without emitting code.
Checks validate all declarations, explicit exports and test bodies through the same pipeline as the standalone checker.

Position queries use one-based Unicode scalar coordinates and report definitions relative to the source workspace.
The [editor comparisons](../../tests/editor.mjs) replay edits against the resident checker and independent in-memory snapshots.
Each snapshot caches up to 64 immutable replies by operation, entry, standard library setting and position.
On a miss it reuses one prepared graph and symbol index for the active entry and standard library setting.
A new checking pass starts with its own inferred results and optional cursor.
Builds prepare their own graphs.
An edit requires a fresh snapshot.
The [host checks](../../tests/in-memory.mjs) cover independent snapshots, library access and recovery from rejected inputs.

The clean bootstrap compares command bytes and executes the result with an argument supplied by the runtime.
The same module supplies source tables, loader callbacks, export names, UTF-16 conversion and result access.
Its fixed 64 KiB memory transfers UTF-16 code units and signed 32-bit offsets in little-endian order.
After all pages arrive, the adapter validates the complete string and seals the packed buffer against further writes.
The binding reads UTF-16LE replies in chunks of at most 8,192 code units and copies compiled bytes into independent `Uint8Array` values.
A [fresh Node process](../../tests/self-host-check.mjs) loads the saved module and sources from a temporary directory with an empty `PATH`.
That module reads the same compiler and library sources through a callback and emits a second generation using the declared module interface.
The second generation repeats that build with the same declared functions and memory.
All three modules must be byte-identical and have no host imports.
The final module builds `compiler/lookup.dx` from memory and must reproduce the standalone command that emitted the first module.
The final generation must observe edits and deletions at the same path, report errors at the expected locations and compile a valid program again.
The host checks compare declared and selected exports on a separate module whose bytes span multiple pages.
The [tool checks](../../tests/compiler-tools.mjs) verify diagnostics against the same fixtures through the command and its rebuilt adapter.

The rebuilt compiler also compiles the pure `sexp/json-view` function used by [the JSON adapter](../../tools/json-sexp.dx).
The test supplies a small result reader and the actual standard library.
It checks that no host imports survive and compares output and status with the production command on the scanner corpus, duplicate fields, malformed JSON and excessive nesting.
The rebuilt compiler also emits the command’s `main` with the WASI imports for reading, writing and exiting.
The parent process runs it in Wasmtime and compares output, error messages and exit status with the production command.
The inputs include a four-byte UTF-8 scalar spanning two 4096-byte reads.
The standalone compiler also builds the JSON command with `_start` and [find-files](../../tools/find-files.dx) with real directory access.
The directory check exercises suffix filtering, nested paths and hidden files.
The rebuilt command compiles [the test catalog](../../tools/test-report.dx) from its actual source graph.
The test compares CSV output, filtered names, a group description and a failed lookup with the production command.
The rebuilt [measure](../../tests/fixtures/cli/measure.dx) and [greet](../../tests/fixtures/cli/greet.dx) commands exercise derived enum choices, including defaults, completion and invalid input.
The rebuilt [scale](../../tests/fixtures/cli/scale.dx), [in-range](../../tests/fixtures/cli/in-range.dx) and [json-total](../../tests/fixtures/cli/json-total.dx) commands must match the production CLI on output, diagnostics and exit status.
The [time command](../../tests/fixtures/cli/time.dx) measures a deterministic 2.5 ms interval with no real clock or child process.
A successful child fails the time limit only when the elapsed duration exceeds it.
A nonzero child status or signal takes precedence over a timeout.
The process host checks the encoded program and Unicode argument before returning an exit status, signal or error.
The [extension](../../examples/extension.dx) rejects invalid lengths, malformed UTF-8 and an oversized result without losing the input.
An encoded result can fill the entire page.
The release check compiles every example command with the same rebuilt compiler and validates its WasmGC output.
The rebuilt [location command](../../tools/locate.dx) reads source maps through a derived record decoder.
Its comparisons include Unicode filenames, invalid JSON, an invalid array member, a missing field and an integer outside the signed 32-bit range.

The [test declaration reader](../../compiler/test-case.dx) turns entry-file tests into private function definitions with their original body forms.
Standalone `check` validates these bodies without emitting code or running them.
The type and definition queries inspect test expressions and seed references without exposing generated function names.
The [test compiler](../../compiler/suite.dx) exports the same declarations for execution.
Each exported `dx.test:NAME` returns a boolean and optionally accepts one signed 32-bit seed.
The `dx.tests` custom section stores four little-endian 32-bit words per test in export order.
The first two delimit the body by UTF-16 offsets with an exclusive end.
The last two give the one-based line and Unicode scalar column where the body starts.
The `test-list` query returns the export name followed by these same four numbers.
The runner slices the source to show the expression on failure.
Imported tests stay out of the suite.
The [test runner checks](../../tests/self-host-suite.mjs) compare the recursively discovered `*.test.dx` files with the listing and match the listed names to execution results.
An empty test module exports nothing and carries one empty range section.
Invalid declarations and a deeply nested callback with insufficient type information must fail within the timeout without emitting partial Wasm.

The runner pads each example with blank lines and sends it over stdin with `--test-block`.
The document path supplies the diagnostic label and import directory.
A reader scan ignores examples without top-level tests, including incomplete fragments.
An unfinished test still reaches the parser.
For a final primitive numeric or text equality, the generated module records both operands on failure without evaluating either twice.
Text comparisons expose length and UTF-16 code unit readers so the runner can quote the differing excerpts.
Only test modules with observed text comparisons need these readers.
The compiler recognizes a final `equal/same` comparison by its resolved definition, including aliased imports.
They preserve argument evaluation order and call the selected equality implementation once.
On failure they report integers, booleans and text directly and render other values through `text/of` when its bounds hold.
A missing renderer leaves the test expression and source location intact.
The standalone compiler checks explicit local annotations in `let` and `let/*` and passes the expected type into generic initializers.

The [source range adapter](../../tools/span.dx) reports written forms in closing order to the selector and bracket repair tool.
It uses UTF-16 offsets so the host can slice the original source without translating byte offsets.
The standalone reader passes ranges directly to structural editing tools.
[Form output](../../.claude/skills/dx/references/commands/select.md) lets one query feed another or supply a batch of tagged records to `sexp/try-read-many`.
The same compiler builds the [repository search scanner](../../tools/search.dx) and compares its hits with `./dx search` on the scanner source.
The [test fixture](../../tests/fixtures/search-host.dx) supplies the host callbacks for both modules.
Only the hit callback survives when the host requests scanning and path transfer.
A second module exercises directory traversal with a simulated directory tree.
It imports the listing and visit callbacks and omits the scanner’s memory and hit callback.

Run `node tests/signatures.mjs --associated --quick` for associated type constraints, projections and callback inference.
Omit `--quick` to compare the same emissions and diagnostics with the self-built compiler.
Run `node tests/signatures.mjs --items` for broader coverage of methods, expressions and data layouts.
Run `node tests/signatures.mjs --exports` for export visibility, shared helpers, destructuring, host functions, linear memory, WASI and reader interop.
Run `node tests/signatures.mjs --emit` for [emission comparisons](../../tests/signatures.mjs).
Each emission request runs in a fresh dX command built from the checkout and in one shared [rebuilt compiler](../../tests/rebuild.mjs).
Compare the emitted bytes or diagnostic before using the rebuilt output for execution checks.

The entry takes a relative path, a source loader, an array of function names and a flag controlling standard library imports.
It returns `(result/T byte-array/T text/T)`.
A successful result contains a WasmGC module exporting the named functions in request order.
Provide at least one public function and use each name once.
A missing, private or duplicate name fails the entire request.
The loader receives paths and returns source text or a diagnostic.
It determines which inputs are available to the compiler.

The original bootstrap baseline was `3a70758`.
The [reference snapshot](../../.claude/skills/dx-compiler/references/migration/wasm.md#reproducing-the-reference-checks) at `5b85825` on `bootstrap/moonbit` preserves the compiler, standard library and checks together.
Keep that branch available for independent bootstrap fixes.
Develop on `main` and check that a fresh checkout can build with a compatible seed.
When changing the compiler’s own syntax, verify a working bootstrap path before adopting it throughout the compiler.

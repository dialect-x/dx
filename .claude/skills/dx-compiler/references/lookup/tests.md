# Compiling tests

[Documentation](../../../../../docs/index.md) · [Compiler inspection](../lookup.md) · [Glossary](../../../../../docs/glossary.md)

Compare complete file results across standalone sweeps because clearing one diagnostic can expose another in the same file.
To investigate blocked tests independently, split a temporary copy into single-test files with the required declarations.
Remove unrelated failing helpers from those copies because the compiler checks unused declarations too.
Rerun the original file to verify the fix.

Run `./dx test --compiler FILE.wasm tests/enum-values.test.dx tests/random.test.dx` from the repository root with a freshly rebuilt compiler.
Compare against the same command without `--compiler FILE.wasm`.
For a full migration sweep, omit the file names and count passed tests separately from files that fail to compile.
The self-hosting check compares default discovery with the files on disk.
Keep future source suites in that comparison automatically by naming them `*.test.dx`.
A file error prevents all its tests from running.

Use the standalone query `--std --entry tests/random.test.dx tests` to inspect the Wasm directly.
Use `test-list` in place of `tests` for a JSON report with `tests` rows of export name, start, end, line and column.
For an unsaved suite the default launcher can request `test-list -- --display ROOT STANDARD LABEL FILTER` to print matching labels and positions directly.
Use `<stdin>` for anonymous input or the original file spelling for `--stdin-file FILE.dx`.
Only `--entry`, `--test-block` and the usual library and directory grants determine which files the compiler reads.
Check the entire input before filtering and keep this display path independent of saved test artifacts.
Compare `./dx test --filter TEXT --list -` with an explicit `--compiler FILE.wasm` selection for matching stdout, diagnostics and exit status.
The `dx.tests` section carries the four numbers as little-endian 32-bit words in export order.
The runner requests `tests -- --table` or `tests -- --table --batch FILE ...` for a single listing format across suite sizes.
The `dx.test-list` section contains the same JSON rows as the listing.
The command appends `dx.tests` or `dx.test-list` followed by `dx.inputs` in a single copy of the module.
Keep input reporting after successful lowering so failures preserve the existing diagnostic order and saved build.
When testing paired sections, use distinct names and payloads as well as aliased buffers to catch swapped or missing parts.
In a nonempty suite the first test name exports a table in declaration order.
Use each case's original ordinal after filtering and instantiate the module separately for every seed.
Keep path and digest checks synchronous within each batch of at most 32 cache entries.
Limit asynchronous `WebAssembly.compile` calls for matching cached modules to `--jobs` and keep singleton and low-memory batches synchronous.
A rejected compilation must rebuild just that suite and preserve report order even when its neighbors complete first.
When changing cached test metadata, give incompatible readers separate cache versions and exercise both launchers against the same compiler and source path.
Keep the ordinary `tests` query's named function exports for standalone users.
Use `suite/position` for one-based scalar coordinates in both queries.
Keep the validated source available until reporting finishes and slice the UTF-16 range only on failure.
Check that editing a file after a cached suite starts cannot change the reported expression.
On a miss compare the discovery snapshot with the compiler's entry digest before validating ranges.
An edit before the compiler opens the file can change its length or replace a single digit.
When changing this layout, rebuild from the seed and check the new command against `tests/self-host-suite.mjs` before using it with the runner.
Its `inputs` field and the test module's `dx.inputs` custom section contain pairs of source paths and SHA-256 digests.
Library resolution records each manifest, every verified file and the lockfile with a null digest if absent.
Record workspace paths starting with `std/` as `./std/...` so the host can distinguish them from its own standard library.
Use `node tests/deps.mjs --compiler FILE.wasm` and `tests/commands.sh --compiler FILE.wasm git-libraries git-graph` for library cache checks.
Hash the text used for compilation before view expansion so an edit during compilation cannot label old code with a new digest.
Run `tests/commands.sh --compiler FILE.wasm dx-test doc-test local-compiler` for cache reuse, edits and replay.
The local compiler check also verifies the runner's exact arguments after editing a shared dependency.

Run `node tests/launcher.mjs --compiler FILE.wasm` for a warm run without Wasmtime and changes to compiler selection, standard sources and workspace grants.
Both queries report half-open UTF-16 ranges and accept `--test-block`.
Keep the listing path independent of Wasm emission and compare names and positions against the production runner.
Keep test declaration parsing in `test-case.dx` so position queries can check test bodies without importing the emitter.
Run `./dx test compiler/position.test.dx` to verify seed references and helper calls.
Follow `suite/build` for test exports, `binary/with-custom` for source ranges and `standaloneSuite` in `tools/test-compiler.mjs` for runner integration.

Use `--entry a.test.dx tests -- --batch b.test.dx c.test.dx` to compile sibling suites within one set of directory grants.
Use `test-list` instead of `tests` to batch listings.
Use `--entry first.dx module-inputs -- --batch second.dx third.dx` to compile tool modules under the same grants.
Use [`module` or `build`](output.md) with those arguments for raw binaries.
Only `tests` and `test-list` accept `--test-block`.
For a batch with `--test-block`, send one JSON array of padded source strings on stdin, including the first entry.
Different blocks in the same file repeat its path in the arguments.
The compiler validates the array and entry count before writing any frames.
Each response starts with a signed decimal byte count and LF.
A positive count introduces the original Wasm bytes or a UTF-8 listing or module report with its final LF.
A negative count introduces a UTF-8 diagnostic of the indicated absolute length.
A failed entry leaves later entries runnable.

For one Markdown page, use `--entry guide.md --test-block test-list -- --display-blocks LABEL FILTER` with the same JSON array.
The compiler shares parsed imports across fences and prints matching names with positions directly.
It reports errors on stderr and still lists later blocks.
Exit 3 signals a file error or an empty selection after processing the page.

For execution, the installed launcher stages padded blocks with `test-files --extract` and prepares them in parallel against one compiler snapshot.
Keep the cache keys distinct by fence position and verify each padded source independently.
For multiple fences, `test-record --page` shares import digests within one request.
Preopens 3 through 6 grant the module cache, standard library, source directory and private staging directory respectively.
Verify the Wasm header and ordered input proof before publishing `suite.wasm` after its source.
Only staged modules skip the compiler workers.
Linked files, inputs over 16 MiB and imports under `compiler/` bypass this cache reader.
The native test host checks the entire page for unsupported imports before executing any cases.
A filtered block with no test table contributes zero results.
The dX reporter merges tests and compiler diagnostics in source order and counts each broken page once.

For a tool that chooses its next module from the previous result, use `--entry first.dx module-inputs -- --stream`.
Send one `entry FILE` per line, including the first module.
Each requested path must be a valid relative `.dx` file in the same directory as the initial entry.
The compiler reads a file when selected, checks its imports again and returns the ordinary JSON report on one line.
A failure returns a JSON diagnostic and leaves the next request available.
Close stdin to finish.
The [session loader](../../../../../tools/standalone-session.mjs) starts this compiler only on a cache miss.
Share parsed documents and their lazy UTF-8 digests through `source/Cache` only after rereading each file and matching its path and complete text.
Keep namespace resolution and checking local to each entry.
To exercise changes between suites deterministically, replace an import when the WASI host receives the last byte of a frame.
Run `tests/commands.sh dx-test doc-test` to compare the bytes with separate compilations and check serial and parallel output.
Keep the large compiler suites independent when tuning group sizes and measure elapsed time alongside CPU time.
An entry with no tests emits a valid module with no function exports.
For Markdown, pass the padded block to `--std --entry guide/example.md --test-block tests` on stdin.
With binary evaluation and `--table --proof`, supply the padded block as `input` on preopen 5 so stdin remains available for evaluation replies.
The installed launcher checks the padded block digest before verifying a saved module against the compiler, filter and all imports.
For the entry, use the page path and the padded block digest in the ordered input report.
Always rerun the module with the requested seed and case count.
Keep `source/load` callable with the same three Wasm arguments when adding another source input.
A defaulted dX parameter still changes the exported Wasm signature.
Use `checkSource` in `tests/signatures.mjs` to exercise the host calling convention.
Trace the final test comparison from `emit/observe` through `compare-test` to `binary/snapshot`.
For `equal/same`, recognize the resolved standard function and preserve the call when checking for a renderer.
Use `arguments` to evaluate operands in source order and save them in parameter order.
Exercise reversed named arguments and a renderer that would trap if called before comparison or on success.
For text, the globals start as nullable references and the runner reads code units only when the failure tag is nonzero.
Tag 1 requests the ordinary comparison and tag 2 carries a validation report in the actual text operand.
Keep `emit/failure-tag` aligned with `comparison` in `tools/test-runtime.mjs`.
Use a matching compiler and test runtime when comparing failure reports with an older checkout.
Pass the shorter length to `dx.failure:prefix` and keep excerpt boundaries on whole scalars.
Check both long equal prefixes and a pair of supplementary scalars that share their first UTF-16 unit.
Run `tests/commands.sh --compiler FILE.wasm dx-test` to exercise full JSON paths, aliased calls and lookalike comparisons with the standalone compiler.
Compare deliberately failing tests as well as passing ones to check operand values, source ranges and replay instructions.
Assert expected output independently so a shared failure in both runners cannot pass as agreement.
Exercise this boundary alongside duplicate names, private helpers, Unicode columns and seeded replay with `node tests/bootstrap.mjs lib/dx.wasm`.

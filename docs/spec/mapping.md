# Source maps and mapped traps

[Specification](../../spec.md) · [Reader and developer tools](index.md#reader-and-developer-tools) · [Glossary](../glossary.md)

The [dX source mapper](../../tools/source-map.dx) resolves instruction markers, fallback positions and unmapped gaps between functions.
Mapped builds keep Wasm bytes and instruction markers in separate [binary frames](../../.claude/skills/dx-compiler/references/lookup/output.md).
The compiler records each source path once and writes the ordered marker count and fields with unsigned LEB128.
The dX reader decodes the markers and assigns source indices on first use after resolving equal offsets.
Mapped runs defer position lookup until a trap.
The mapper sorts requested byte offsets, resolves them in one pass over the same validated markers and renders frames in their original order.
Only frames with a source location need a path.

The [binary writer](../../compiler/binary.dx) attaches test locations and source digests to a completed module by copying its packed bytes.
[Custom section tests](../../compiler/binary.test.dx) check repeated names, non-ASCII labels, empty data and independence from the input buffers.

[Source maps](../../.claude/skills/dx/references/commands/wasm.md#source-maps) locate user function and lambda bodies, calls to named dX functions, closures and typed function references, table dispatch, explicit traps, integer division and remainder and trapping float-to-integer conversions.
Use `./dx build --module FILE --source-map -o library.wasm` to keep function names and write `library.wasm.map` for a plain module.
Run `tests/commands.sh source-map` to [compare stripped modules](../../tests/commands/source-map.sh) and exercise a trap in a dependency with an imported host function.
The [dX checks](../../tests/fixtures/source-map/check.dx) compare decoded positions with offsets from `wasm-tools print --print-offsets`.
The first byte after a mapped function must start a gap even when it is the last segment of the map.
A mapped module keeps its ordinary exports and bypasses the command trace cache.
A new module or map follows the caller's umask.
When rebuilding, the launcher preserves the read, write and execute permissions of each existing file independently.
It sets both modes before replacing either file.
With `./dx build FILE --source-map`, [nested divisions](../../tests/fixtures/source-map/division.dx) have distinct locations even when the two Wasm opcodes are consecutive.
Run `tests/commands.sh arithmetic-map` to compare [Wasmtime backtraces](../../tests/commands/arithmetic-map.sh) with the actual instruction listing.
The [locator comparison](../../tests/fixtures/source-map/location.dx) expands the raw deltas independently and checks every byte against `./dx locate`.
The self-hosted compiler also maps bounds checks for array, byte-array, table and linear memory accesses, including bulk operations and passive segment reads.
Each location spans the opcode and any prefix, indices, alignment, offset and SIMD lane immediates.
Nested accesses on the same line have independent locations.
Text code unit reads and checked reference casts point to the written operation.
A failed `ref/cast` and a failed `ref/require-non-null` have separate locations even when one consumes the other's result directly.

[`./dx run --source-map FILE`](../../.claude/skills/dx/references/commands/wasm.md#source-maps) appends source locations to recognized Wasmtime traps.
A caller frame identifies which call reached the failing function, even for two invocations of the same captured closure.
A failed `table/call` or `table/call-values` dispatch points to the call itself.
A successful tail dispatch replaces the caller’s frame.
The [CLI trace reader](../../tools/trace.dx) forwards stderr byte for byte as the guest runs and inspects only its final 128 KiB for a trap naming the command.
It runs without directory grants and passes the reported offsets to the mapper in frame order.
With wasm-tools the portable installation can build mapped modules and commands and run mapped WASI commands without Node on Linux amd64 or Apple Silicon macOS.
The [calibration example](../../releases/v0.10.0.md) locates a division by zero in a workspace dependency and the call that passed the divisor.
Use the bundled compiler or select a matching command through `--compiler` or `DX_COMPILER`.
Both compiler selections support extensionless scripts with a shebang and count the interpreter line in reported positions.
Use a path such as `./-demo.dx` or `./--` for a name that starts with a dash.
The map and trace retain the file name without the leading `./`.
The launcher reuses the mapped command only while the selected compiler and reported inputs match.
A source checkout verifies the cached mapper and guest in parallel before rendering output for the requested directory and filename.
If the mapper fails verification, the launcher rebuilds it with the checkout seed.
A workspace build resolves library sources from the physical workspace root and writes paths relative to the output directory.
A run reports those paths relative to the caller's working directory.
For a library, the compiler resolves the manifest, optional lockfile and imports on every invocation.
Adding a manifest takes precedence over an existing loose command in the cache.
Both launchers pass the original compiler response to the [dX mapper](../../tools/mapped.dx) for builds and trap reports.
The mapper reads the original compiler frames followed by the decimal offsets reported by the trace reader or the embedded runner.
It resolves source paths relative to the physical working directory without reopening the sources.
A successful run skips this step entirely.

On macOS and Linux ARM64 a mapped command with a clock grant and no directory grant uses the same trace reader as an ordinary WASI command.
The launcher supplies the [clock adapter](../../tools/monotonic-clock.wat) to the guest alone.
On Apple Silicon and Linux ARM64 with a directory grant, the [embedded runner](launcher.md) reports the trap offsets directly.
Mapping preserves the original exit status when the guest traps.

On Linux mapped builds and runs of loose WASI commands share all three compiler frames in the `dx-trace-v1` cache.
Each build regenerates the module URL, sidecar file name and relative source paths for the physical output directory.
A loose command that also reads the monotonic clock uses the separate `dx-clock-trace-v1` cache.
Mapped scripts that launch children use `dx-process-trace-v1` or `dx-clock-process-trace-v1` when they also read the clock.
Every run checks any required `--allow-clock` grant before launching the command, including hits from a previous mapped build.
The process runner checks the current executable grants on every child call.
A mapped command retaining TCP imports adds `tcp` immediately before `trace` in its cache tag.
The launcher supplies the current listen and connect ports even on a cache hit.
A mapped library run identifies the retained imports without a loose-file proof, including when the compiler is selected explicitly.
A build with other retained custom host imports can publish its module and map but cannot create a direct-run record.
For library and module builds with an explicit compiler, the Linux amd64 build host or [portable relay](../../tools/scalar-stream.sh) verifies the `DXWASM1` frame before the mapper reads it.
These builds need no trace cache entry.
For loose commands built with an explicit compiler, the `dx-mapped-v1` response identifies these frames to the native launcher.
Run `tests/commands.sh remapped-references` to [verify source positions and execute the retained callbacks](../../tests/commands/remapped-references.sh).
The launcher checks the command, paths and markers together against the compiler and source inputs.
It verifies content digests even when timestamps are unchanged.
A failed check triggers a fresh compilation and another check of the retained host imports.
Ordinary runs keep separate records.
The installation includes both readers and the checkout builds them on demand.
Both the CLI and embedded runner preserve the guest’s exit status.
[Run tests](../../tests/commands/run-map.sh) exercise script input, errors, deliberate exits and source edits.

[Instruction position lookup](../../bench/emission.md#repeated-call-positions) searches from the last match for the same name within a function.
Type checking skips this data.
A later mapped build in the same session reparses any user modules that lack it.

The build tool uses [std/source-map](../../.claude/skills/dx/references/standard-library/encoding.md#wasm-source-map-segments) to encode byte offsets and original source positions in dX.
The encoder validates each segment before changing its state.
Check the outcome with `result/is-ok` or `result/is-err` and match the error for details.
The [encoder](../../bench/workloads.md#source-map-encoding) appends Base64 digits and commas to packed UTF-16 chunks of up to 4,096 units each.
Taking a snapshot copies the written units into a fresh string without resetting the builder.
Both successful updates and rejected ones preserve all earlier snapshots.

[`./dx locate OFFSET... < FILE.wasm.map`](../../.claude/skills/dx/references/commands/wasm.md#looking-up-a-backtrace) resolves decimal and hexadecimal offsets with a single dX index.
[`std/source-map`](../../std/source-map.dx) decodes the mappings string, preserves gaps and finds the last applicable segment by binary search.
The decoder reads [Base64 digits](codecs.md) as integers and checks for errors before committing each segment.
The first malformed field determines the error and its zero-based UTF-16 offset.
The [fixed heap test](../../bench/workloads.md#source-map-decoding) covers multi-digit deltas, explicit gaps and a final negative column delta.

Use `source-map/maybe-segment` to find the last marker at or before a byte, including the start of an unmapped gap.
It returns `None` before the first marker and on an empty map.
When several markers start at the same byte, the final one wins.
Use `source-map/maybe-lookup` for the source position alone.
It returns `None` for all unmapped bytes and [reuses positions](../../bench/workloads.md#source-map-lookups) stored in the index.
Use [`dx locate --segments`](../../tools/locate.dx) or `source-map/segments` to inspect the original segment order, including explicit gaps and entries superseded at the same byte offset.
Use `dx locate --source URL LINE` to list the segment starts that map back to an exact source URL and one-based line.
With `--json`, all three queries emit JSON Lines with numeric byte offsets.
Unmapped rows preserve the offset and set `source`, `line` and `column` to `null`.
The [locator checks](../../tests/commands/locate.sh) compare the last row per byte with point queries on a mapped build.
A malformed segment or unknown source index fails the listing before any output.
The [call position benchmark](../../bench/emission.md#repeated-call-positions) checks the last mapping at each offset against the generated program.

The standalone compiler supports `dx build FILE --source-map` and `dx run --source-map FILE`.
[Instruction markers](../../compiler/line-map.dx) survive closure capture insertion and resolve after function index encoding.
The portable launcher builds the mapper with the selected compiler in a checkout and uses the bundled command in a release.
Ordinary builds omit markers and mapped builds append a sidecar URL without changing the instruction bytes.

Mapped standalone builds add function names to the same Wasm name section as an explicit module name.
The [source map tests](../../tests/fixtures/source-map/check.dx) follow both specializations of a capturing lambda and distinguish named adapters from source bodies.
Ordinary builds omit generated names.

# Recovering source and mapping backtraces

[Documentation](../../../../../docs/index.md) · [Commands and scripts](../commands.md) · [Glossary](../../../../../docs/glossary.md)

Run `./dx recover module.wasm > module.dx` for a whole module or `./dx recover module.wasm first second` to select exports by name.
Use `./dx recover --exports-json '["a\u0000b","other"]' module.wasm` when a name contains a null byte.
Supply a nonempty array of strings and omit positional names.
Use `./dx recover module.wat first second` for WebAssembly text.
Use `./dx recover -` to read binary stdin or `./dx recover --wat -` to read text stdin.
The `--wat` flag also selects text for a file without the `.wat` extension.
Only WAT input requires `wasm-tools` on the search path.
Assembly drops source comments and reports text errors with the original file name and location.
The command passes successful output through `std/formatter` so nested bindings follow the same two-space indentation as `dx fmt`.
The lower-level `std/wasm` functions return compact source for callers that only need to compile or inspect it.
Use `./dx build --module module.dx -o rebuilt.wasm` to compile the recovered declarations.
A failed selection leaves stdout empty, so check the exit status before using redirected output.
See the [Wasm reader](../wasm-reader.md) for supported signatures and instructions.

## Measuring Wasm sections

Run `./dx size module.wasm` to list the top-level sections of a core module or component without running it.
Omit the filename or use `-` to read binary stdin.
The input limit is 256 MiB.
The tab-separated table has a header and one row per section in file order.
Use `--json` for JSON Lines without the heading.

```sh
./dx build support/app/hello.dx -o hello.wasm
./dx size hello.wasm
./dx size --json < hello.wasm
```

The `id` and `section` columns identify the section in the corresponding binary format.
Both `header` and `payload` are zero-based byte offsets.
The section occupies `payload - header + bytes` bytes on disk.
Add eight bytes for the file header when computing the total.
The `name` column is a JSON string for custom sections and `null` otherwise.
The payload length includes the encoded custom name, which `wasm-tools objdump` skips.
The [reader](../wasm-reader/metadata.md) checks framing and custom names before printing any rows.
Use `wasm-tools validate` for full module validation.

Use `./dx size --functions module.wasm` to measure each locally defined function of a core module.
For example, to list the largest bodies first, run the following command.

```sh
./dx size --functions module.wasm | tail -n +2 | sort -k4,4nr
```

The columns are the function `index`, its `type` index, the body `offset`, its length in `bytes` and the debug `name`.
Imported functions count toward the index and have no body row.
The body starts at the local declarations and ends after the final instruction.
Its length excludes the size prefix.
A stripped module may have no [function names](../wasm-reader/names.md), in which case the last column is `null`.
Use `--json --functions` for the same fields in JSON Lines.

## Source maps

Use `./dx run --source-map FILE [ARG ...]` to append source locations to a Wasmtime trap.
For example, a division by zero in an imported function can produce these lines after the runtime diagnostic.

```text
dX source locations
  0: math.dx:3:5
  1: main.dx:4:16
```

Frame numbers follow the runtime backtrace.
A frame without source is omitted.
Paths are relative to the working directory with URL escapes.
Lines and UTF-16 columns start at one.
In this example, line 4 reads `  (cli/println (math/divide 0)))`.
Column 16 identifies the call to `math/divide`.

A direct call to a named dX function points to the opening parenthesis of the call, including when the callee has explicit type arguments.
Calls through local closures and typed function references follow the same rule.
In `(+ (f a) (apply f b))`, a trap in the second invocation points to the opening parenthesis of `(apply f b)`.
The location covers the opcode and every byte of its function or type index.

A known closure can compile to a direct call and retain its location.
Inlining removes the call, and a tail call replaces the caller’s frame.
Neither adds a synthetic frame to the backtrace.

For `table/call` and `table/call-values`, an out-of-bounds index, empty slot or signature mismatch points to the dispatch expression.
This also works in tail position because the failure occurs before control transfers.
If the selected function traps, a surviving caller frame points to the dispatch.
The mapping covers both the type and table indexes.

The self-hosted compiler maps bounds failures in ordinary arrays, packed byte arrays and tables to the operation that failed.
This includes reads, writes, fills, copies and loads from passive segments.
In `(array/get xs (byte-array/get indices i))`, an invalid `i` points to `byte-array/get`.
If the byte read succeeds but its value is outside `xs`, the location points to `array/get`.

Linear memory loads, stores, fills, copies and initialization follow the same rule, including atomic and SIMD accesses.
In `(memory/store-i32 dst i (memory/load-i32 src j))`, the location distinguishes an invalid source address from an invalid destination.
The self-hosted compiler also maps `text/code-unit-at` and `ref/cast`.
If a nullable cast succeeds on `null` and the enclosing `ref/require-non-null` traps, the location points to the outer operation.

An `export/values` entry can contain a second compiled copy of a function body.
Both copies refer to the same dX source.
Generated argument adapters carry no source location.

The launcher builds the source index on failure.
Locations follow the runtime’s reported byte offsets.
For example, Wasmtime can report the enclosing `if` when a branch traps immediately.
In that case the trace may show the function body even though the sidecar maps the trap instruction precisely.
It keeps the program’s exit status and leaves no map file.
Put `--source-map` before the source file.
After the file, it is an ordinary script argument.
Mapped builds and runs of loose WASI commands share a cache of verified commands and source positions.
You can change the output directory or file name without recompiling.
On Linux amd64 with wasm-tools, the default compiler can run mapped WASI commands from loose files and local or workspace libraries without Node.
With a current compiler selected through `--compiler` or `DX_COMPILER`, mapped builds and runs of loose `.dx` commands share the same verified compilation without Node.
Use `./dx run --source-map ./script` for an extensionless script with a shebang.
The interpreter line counts as line one.
The embedded runner also supports this path for a directory grant.
Use `./dx run --source-map --allow-clock script.dx` to trace a script that reads the monotonic clock.
The launcher checks the grant even when reusing a mapped build.
Other custom host calls still require the general runner and their usual grants.

The embedded runner supplies offsets through a private descriptor.
The Wasmtime CLI path forwards stderr through a pipe and recognizes a trap diagnostic for the current module in the last 128 KiB.
A missing, unusually long or unrecognized backtrace can leave a trap without annotations.
Use [manual lookup](#looking-up-a-backtrace) for a separate portable build with a matching sidecar.

Use `./dx build FILE --source-map -o app.wasm` to write a version 3 source map beside the portable binary as `app.wasm.map`.
The build command also accepts `--source-map` before the file, as in `./dx build --source-map FILE`.
Use `./dx build --module FILE --source-map -o api.wasm` to profile a library through its own exports.
The compiler keeps private function names for the profiler and requires no command entry point.
The binary embeds the sidecar’s relative URL.
On Linux amd64 and Apple Silicon macOS with wasm-tools, the installed compiler can build a mapped command or module from a loose file or a local or workspace library without Node.
Use `./dx build --workspace . --source-map app/main.dx -o out/app.wasm` to include sibling libraries.
Library builds reread the manifest, optional lockfile and imported sources each time.
The portable launcher supports compile-time expressions in mapped builds and runs.
A compile error or failed Wasm validation leaves both previous outputs intact.
Each emitted named function and source-authored lambda defined in FILE or a user module has a range from its first Wasm instruction through the end of the body.
That range points to the opening token of its dX body in the defining file.
A closure points to its own body, including when it captures a local or is emitted in several specializations of the same generic function.
Embedded library functions, generated helpers and the WASI wrapper remain unmapped.
The map gives individual locations to explicit `(trap)` instructions, integer division and remainder and trapping float-to-integer conversions.
Both integer widths and both signedness choices are covered.
Each opcode points to the opening parenthesis of its expression.
The next instruction resumes the body location unless it has its own mapping.

In `(i32// x (i32// y z))`, a zero `z` traps at the inner division.
If `y` is zero and `z` is one, the inner division succeeds and the outer one traps.
[Runtime tests](../../../../../tests/commands/arithmetic-map.sh) check both offsets against the sidecar and compare ordinary builds with the mapped binary after removing debug metadata.

In `(i32// 42 (i32/truncate-f64 x))`, NaN and out-of-range values point to the conversion.
A value of 0.5 converts to zero, so the division traps and its location is reported.
[Saturating conversions](../numerics.md) cannot trap and keep the enclosing body location.

Original columns count UTF-16 code units.
Source paths are relative to the sidecar directory, so keep the source reachable from that location when moving a build.

### Looking up a backtrace

Use `./dx locate OFFSET... < FILE.wasm.map` with absolute Wasm byte offsets in decimal or hexadecimal.
Pass the `0x` prefix for hexadecimal values.
The [locator](../../../../../tools/locate.dx) reads one version 3 dX sidecar from stdin and writes one result per offset in argument order.
The following example looks up byte 16 twice, followed by byte 20 where the mapping ends.

```sh
echo '{"version":3,"sources":["math.dx"],"mappings":"gBACA,I"}' | ./dx locate 16 0x10 20
```

```text
math.dx:2:1
math.dx:2:1
unmapped
```

Paths retain the spelling in the sidecar, including URL escapes.
Lines and UTF-16 columns in this command start at one.
The [library API](../standard-library/encoding.md#wasm-source-map-segments) uses zero-based coordinates.
Use the sidecar from the same build as the backtrace.
The tool does not open the source files or check which binary produced the offsets.

Use `./dx locate --segments < FILE.wasm.map` to list the complete map in encoded order.
Each row starts with a decimal byte offset and a tab, followed by a source position or `unmapped`.
A gap starts at the byte on its row.
When several rows have the same offset, a point lookup uses the last one.
An empty mapping produces no rows.
Use `./dx locate --source math.dx 2 < FILE.wasm.map` to list segment starts for line 2 of `math.dx`.
Copy the URL exactly as printed by `--segments`, including percent escapes.
Supply one decimal line from 1 through 2147483648.
Only the final mapping at each byte counts and a missing file or line produces no rows.
Choose one of point queries, `--segments` or `--source URL LINE` per request.

```sh
echo '{"version":3,"sources":["math.dx"],"mappings":"gBACA,I"}' | ./dx locate --segments
```

```text
16	math.dx:2:1
20	unmapped
```

Add `--json` to any form for one JSON object per row.
The numeric `offset` is the requested byte in a point query or the segment start in a listing.
Mapped rows keep the original `source` spelling and use one-based `line` and UTF-16 `column` values.
An unmapped row has `null` for all three location fields.
Use this form when a path may contain tabs or newlines.

```sh
echo '{"version":3,"sources":["math.dx"],"mappings":"gBACA,I"}' | ./dx locate --json 18 20
```

```jsonl
{"offset":18,"source":"math.dx","line":2,"column":1}
{"offset":20,"source":null,"line":null,"column":null}
```

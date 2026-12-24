# Inspecting host imports, memory and pipeline stages

[Documentation](../../../../../docs/index.md) · [Compiler inspection](../lookup.md) · [Glossary](../../../../../docs/glossary.md)

To inspect the scanner with a typed callback and no host imports, run the following command.

```sh
./dx run --read-dir . compiler/lookup.dx --std --entry tools/search.dx emit pattern scan-with | wasm-tools print -
```

Run `tests/run-wasm.sh scalar-memory` for all scalar access widths against host memory and `bash tests/wasm/group.sh scalar-command --compiler FILE.wasm` for the command exports.
Keep the opcode space, value type, natural alignment exponent and operand count together in `memory-op/maybe-find`.
Atomic opcodes overlap scalar memory opcodes, so use the instruction kind when checking options and results.
Run `node tests/command-exports.mjs --compiler FILE.wasm atomic-memory` for worker waits, packed updates and host comparisons at both address widths.
Use `memory/address-type` to resolve address aliases in the declaring namespace.
Route memory operands through `memory/lookup` so type queries render full limits only at the selected use.
Exercise a width change in `tests/editor.mjs` with a matching immutable offset global so the client remains unchanged.
Keep full unsigned page limits and offsets as i64 words until `binary/unsigned64` encodes them.
The standalone emitter assigns local memory indices by first use.
When comparing raw memory sections, arrange first use in declaration order or compare by exported identity.
Use `node tests/signatures.mjs --numeric` to check numeric conversions and the encoded alignment on a second memory since valid alignment hints can produce identical runtime results.
Before using a new primitive in compiler source, build a seed that can emit it and verify the seed with a fresh rebuild.

Trace `memory/segment` for active and passive declarations and `emit/data-segment` for offset dependencies.
Reserve the first indices for active initializers in declaration order.
Assign passive indices through `memory/data-slot` as memory and array instructions become reachable.
Match named segments by declaration token and share equal bytes only between anonymous literals.
Start the text pool after all emitted active and passive segments.
When testing multibyte indices, retain the preceding segments with active initializers or reachable uses.
When testing a pooled literal, use a dynamic index and inspect the data section so constant folding cannot bypass the test.
Check recovery and recompilation separately in `wasm-interface`.
Recovered source includes unused declarations, while rebuilding can omit them and renumber retained segments.
Run `tests/run-wasm.sh --compiler FILE.wasm lifetime-command bulk-command` for bulk operations, multibyte indices and early returns.
The shared fixture also runs under `tests/run-wasm.sh wasm-sections`.
Test the memory-only path without a synthetic start function as well.

Use `integer-data` to compare the bytes of both segment kinds with independently encoded integer runs.
Keep quoted 64-bit values out of floating-point conversions.
The exact decimal boundaries are covered in `tests/decimal.test.dx` and `compiler/program.test.dx`.

Use `data-runs` to compare single rounding, explicit NaN payloads and mixed lane groups with independently assembled Wasm.
Keep NaN fractions as integer bits until writing the data section.
For fixtures shared by library and command builds, use `fn/private` with explicit exports to avoid duplicate labels from automatic library exports.

Run the `array-data` group in the same command to check packed and numeric arrays against the same segments.
Use `memory/data-slot` for both array instructions and bulk memory instructions.
When a strict operand exits, propagate that exit through enclosing operations before selecting a storage type.
The nested `byte-array/length` case in [the packed array fixture](../../../../../tests/wasm/array-data/packed.dx) checks this path.

The [search fixture](../../../../../tests/fixtures/search-host.dx) wraps `scan-with` for the host interoperability checks.
Its scanner module imports `search.hit` and exports the scratch memory.
For `scan`, pass a final zero for individual hits or append the UTF-8 path and colon to the input and pass that prefix length in bytes.
The latter mode needs one additional 64 KiB page after the prefix.
A positive line number identifies the original byte range of a single hit, including an oversized row.
Line zero carries complete formatted rows separated by LF.
Both ranges exclude the final newline and expire when the host returns.
Use the return value of the scan for the match count since one callback can carry many rows.
The second fixture build exports `walk` and `add-entry` to check that only the traversal imports remain.
Run `node tests/bootstrap.mjs lib/dx.wasm` to exercise both modules with the rebuilt compiler.
Use `node tests/signatures.mjs --exports` to run a WASI byte echo through Wasmtime and test multiple memories.

## Checking pipeline stages

In `compiler/body.dx`, `pipe-input` nests earlier stages and `pipe-call` inserts the previous result after the call head.
Route `get` through `infer` for ordinary record lookup.
In `std/reader.dx`, `field-context` counts the implicit receiver only for a direct `with` stage after the pipeline input.
Check the written occurrences of shorthand fields as well as the runtime result when changing that rule.
Send other symbol heads through `invoke` with `:stage true` so namespace aliases and shadowing resolve before intrinsic selection.
Only admit operations whose first operand evaluates the incoming value.
Use `pipeline-intrinsic` for collection reads, record copies, propagation and `apply`.
For an `apply` stage the incoming value is the callee and only written arguments consume parameter slots.
Check `dx calls --bindings` against the flow reader with a computed prefix and an annotated local because `as` leaves the inner callee span in the report.
Use `value-call` for binary arithmetic, SIMD and ordinary functions.
Memory instructions name a memory before their runtime arguments, so skip their lookup in a pipeline.
Keep `try/result` and `try/option` in their enclosing scope so failures return from the correct callback and later arguments stay unevaluated.
Fall back to `ordinary-call` for other names so special forms cannot consume the input in a binding or type position.
Keep a specialized head intact and pass the reconstructed call to `infer` for ordinary generic argument checking.
Retain the written stage token and arguments so symbol lookup, rename and diagnostic locations refer to the original text.
Preserve the complete pipeline span for the final expression so a binding can find cursors in its initializer.
Report the final result only on the written `|>` token inside that span.
Synthetic prefixes start after the shared operator and must never overwrite its answer.
Use `tests/pipeline.test.dx` for runtime order and the compiler’s diagnostic, position and pipeline suites for invalid stages, navigation and effects.
For repeated unary names, `repeated-pipe` builds ordinary call prefixes for the iterative generic and local application checkers.
For mixed fixed signatures, `fixed-stages` resolves from the outside in and `fixed-pipe` checks each argument in evaluation order.
Check both spellings of the stage and keep intrinsics, extra arguments and unresolved callbacks on the general path.
Exercise module emission as well as checking when increasing depth.
Alternate declarations with callback parameters and include pairs of repeated calls because the emitter must suspend counted loops as well as individual calls.
Run the [pipeline benchmark](../../../../../bench/generics.md#pipeline-depth) after changing this dispatch.
Exercise long flat forms on both the CLI and the in-memory adapter when lowering them into recursive checker calls.

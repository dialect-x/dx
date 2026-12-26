# Source maps and runtime diagnostics

[Documentation](../../../../../docs/index.md) · [Compiler tooling](../tooling.md) · [Glossary](../../../../../docs/glossary.md)

For [source maps](../../../dx/references/commands/wasm.md#source-maps), verify positions against runtime trap offsets.
Run `./dx test tools/mapped.test.dx tools/source-map.test.dx tests/source-map.test.dx` for fallback markers, coincident boundaries and unmapped gaps.
Compare direct trap lookup with the encoded map at each segment boundary and the bytes on either side.
Keep duplicate requests in frame order even when offsets are sorted for lookup.
For Linux amd64 mapped builds, run `node tests/launcher.mjs --compiler FILE.wasm --builds` to compare both artifacts byte for byte with Node absent from the direct launcher's PATH.
The test compares both default and explicit compiler selection with the portable launcher.
For standalone changes, run `tests/commands.sh --compiler FILE.wasm source-map` and `node tests/arithmetic-map.mjs --compiler FILE.wasm`.
Run `tests/commands.sh --compiler FILE.wasm --native run-map` to check both hosts with the rebuilt compiler.
Also run `bash tests/commands/run-map.sh --native` with `DX_COMPILER` unset to exercise the direct mapped runner on Linux amd64.
Compare the complete diagnostic after normalizing only the private command path.
Compare the opcode at the reported offset with `wasm-tools print --print-offsets` before adjusting a mapping.
A runtime can blame the enclosing branch for an immediate trap.
Test the exact byte in the sidecar and use an unconditional trap for the runtime comparison.

Folded WAT lists an operator before its children, while Wasm encodes ordinary arithmetic after its operands.
Test two adjacent instances of the same opcode with different source locations.
For instructions with immediates, force an index of at least 128.
Use distinct field layouts to force wide heap type indices because the compiler can intern identical layouts.
In `emit/indexed-access`, mark the operation after emitting its operands and restore the enclosing location before emitting a unit result.
Keep `memory/access` and `memory/bulk` limited to one Wasm instruction so the emitter can restore the location before producing unit.
Include a nonzero memory index, a multibyte offset and a lane immediate when checking memory instruction boundaries.
Inspect the bytes at the runtime offset because printed WAT can substitute a symbolic name.
Check every encoded byte and the next instruction with `dx locate`.
Run `tests/commands.sh --native arithmetic-map source-map run-map launcher` and keep unmapped builds byte-identical.
When changing function order, check a module containing a zero-result or multi-result export, an argument adapter and a lambda.
Count each emitted body once, leave generated adapters unmapped and verify the lambda still resolves to its own source.
The Wasm name section uses absolute function indices including imports, while source maps use defined body ordinals.
Branch hints use absolute function indices and count local declarations in their byte offsets.
Resolve them after expanding call indices, alongside source markers whose offsets start at the first instruction.
Run `tests/run-wasm.sh --compiler dx.wasm branch-hints` for nested conditionals and `tests/commands.sh --compiler dx.wasm source-map` for mapped output.
When names are present, `wasm-tools print` can use symbolic call targets and export references.
Follow the printed reference to its definition before comparing instruction offsets.

For [segment encoding and lookup](../../../dx/references/standard-library/encoding.md#wasm-source-map-segments), compare a two-file sidecar before and after the edit at the same output path.
Verify the final unmapped segment directly as one field.
Node 26.15 can return the preceding source for the last segment of `AAAA,C` even when it reports the correct byte offset.
Give the independent Node reader a line terminator and pass the original mappings to dX.

For runtime annotations, run `tests/commands.sh --native run-map launcher`.
Compare a real trap with an ordinary run on each host and separately check a valid, intentional nonzero exit.
Keep caller arguments, stdin and guest stderr intact, including output that resembles a backtrace.

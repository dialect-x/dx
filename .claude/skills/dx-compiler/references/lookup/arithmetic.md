# Scalar operations, continuations and SIMD

[Documentation](../../../../../docs/index.md) · [Compiler inspection](../lookup.md) · [Glossary](../../../../../docs/glossary.md)

Resolve the namespace with `symbol/scalar` before translating named operators to symbols in `body/scalar-operator`.
Test the same call through the default numeric prefix, an aliased standard import and a user namespace that owns that prefix.
Keep only namespaces without source files such as `std/eq` in `source/intrinsic`.
When adding a standard file to a previously intrinsic namespace, keep scalar aliases in `symbol/scalar` and update `source/intrinsic`.
Verify a type, an operator and a library function through the same alias.
Run test discovery with both loaders to catch missing files in either path.
An ordinary import can hide an intrinsic even when it supplies no matching member.
Check diagnostics against the written token.
For collection and text aliases, run `./dx test tests/standalone/import.test.dx` alongside the namespace shadowing tests in `compiler/body.test.dx` and `compiler/program.test.dx`.
Check a local namespace both with and without its own `T`.
Use the written name for ordinary lookup after resolving an operation because the canonical prefix can refer to another import in the caller.

Use `node tests/signatures.mjs --numeric` to check that named and symbolic forms produce identical binaries.
Group related operators into a single module with several exports to share compiler setup.
When testing exact float payloads, convert the result to integer bits inside Wasm before it crosses the host boundary.

## Native wide arithmetic

Use `signature/packed` to resolve the standard pair and `pack-results` when the caller needs a pair value.
Native results and destructuring can consume the low and high words directly in that order.
Check an ordinary pair value alongside direct and swapped returns, then rebuild the recovered module twice to catch repeated boxing.
Run `node tests/signatures.mjs --simd --quick` to exercise the arithmetic against BigInt and `std/wide` in Wasmtime.
Use `node tests/signatures.mjs --compiler FILE.wasm --simd --adapter ADAPTER.wasm` to compare both builds.

When adding proposal instructions, also exercise `node tests/launcher.mjs --compiler FILE.wasm`.
A successful Wasmtime invocation can miss a rejection by the JavaScript host during import inspection or resident builds.
Keep validation before output publication and check that a command combining proposal instructions and host imports still requires its grants.

## Continuations

Run `node tests/signatures.mjs --continuations --quick` for one-shot execution, null traps, binding order and native result packing.
In `body.dx`, follow `fresh-continuation` for a generic reference inside a direct bind or resume and `new-continuation` for an expected callback signature.
In `layout.dx`, the continuation depends on its corresponding `FnRef` node, including when a recursive record closes the cycle.
In `emit.dx`, save the callee before evaluating arguments and reload it last for the Wasm instruction.

When testing a nonempty `cont/bind`, return the bound continuation from one function and resume it in another.
Immediate resumption can consume a stray argument left on the operand stack and mask a bind that kept the original signature.
Check that `cont.bind` names a destination type with fewer parameters and run `tests/commands.sh proposals`.

Trace `body/resolve-tag` for the payload and reply signatures of local and imported tags.
A tag with replies cannot be thrown or caught as an exception.
A suspension handler binds the payload followed by the captured continuation.
In `body.dx`, `handler-scope` checks payload patterns and reserves all names before checking the body.
Keep one original token per payload for the emitter and wrap the resolved body with `project-handler` after sibling inference.
Run the `exceptions` and `continuation-recovery` groups with the standalone compiler to check rethrow identity and resumption.
Use Wasmtime for the record payload test because the experimental V8 stack switching optimizer can abort on a field read followed by resumption.
In `emit.dx`, `resume-arms` creates blocks in reverse clause order so the first ordinary handler targets the innermost block.
Switch clauses appear in the Wasm handler table without introducing a block.

Wasmtime 48 uses the canonical type index to look up a switched stack.
If a reachable function switches stacks, `lower-module` repeats lowering with the concrete outgoing signatures registered first.
Test this by executing a peer that resumes the outgoing stack.
A validator alone cannot detect a failed runtime lookup.

Validate recursive layouts independently with `wasm-tools validate --features stack-switching`.
Wasmtime can reject execution when a continuation uses GC allocation even if the binary passes validation.
Keep an executable fixture with scalar arguments alongside any validation-only fixture.

## SIMD operations

Start with `compiler/simd.dx` for the opcode, dynamic operands and immediate kind.
The operand count excludes lane indices and shuffle masks.
In a replacement, the scalar operand follows the lane index in source.
Keep only evaluated operands in the typed expression so early exits preserve their order.
Use `binary/unsigned` for the opcode after the SIMD prefix and append immediate bytes after it.

Use `reader/lanes` with an exclusive bound of 256 for literal bytes and 32 for shuffle selectors.
Pass the resolved operation and its argument form to `reader/try-wide` after checking arity.
Use the form in `reader/LiteralError` for vector diagnostics so the location survives decoding and default validation.
Run `./dx test compiler/program.test.dx` for rejection cases.
Use `checkVectors` in `node tests/signatures.mjs --numeric` to compare executed results with expected values.
Keep vectors inside Wasm and return scalar lanes to JavaScript.
Inspect both 64-bit halves for operations that change lane width and use integer bitmasks for comparisons.
Use `checkVectorMemory` for Wasm32 vector loads and stores and `checkMemory64` for 64-bit addressing.
For integer syntax use `reader/maybe-i32-literal` on the original form or `decimal/is-integer` on its spelling before a width-specific conversion.
The numeric helper `reader/maybe-i32` only sees the rounded binary64 value.
Test with a fractional token that rounds to an integer and a nonzero token that underflows to zero.
Run `./dx test tests/standalone/memory.test.dx` for runtime behavior and `node tests/signatures.mjs --memory --quick` for static offsets and traps.
A lane load takes the same dynamic operands as a lane store and produces a new vector.
Use the explicit store flag for the result type and emit the lane index after the memory immediates.

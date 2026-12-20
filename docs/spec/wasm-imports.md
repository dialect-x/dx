# Imports, memory and dependency groups

[Specification](../../spec.md) · [Code generation](index.md#code-generation) · [Glossary](../glossary.md)

Commands retain reachable `import/fn` and `import/values` declarations.
Plain modules retain all declared imports in order.
References to one declaration share a slot and separate declarations keep distinct slots even when the host name and Wasm signature match.
The optional final `:wasm/exact` marker selects the exact function import descriptor from the Wasm custom descriptors proposal.
On an immutable non-null `FnRef` global the same marker requires the exact heap type in the global definition or import.
A local initializer must reference a matching local function, exact function import or exact global.
A read still has the ordinary dX function reference type.
The launcher leaves experimental runtime features disabled.
Host functions returning `unit/T` have no Wasm result and their dX callers receive zero.
The adapter converts any nonzero host boolean result to one.
For multiple results the standalone compiler packs the normalized slots into a dX pair for ordinary calls.
Native re-exports and references share an adapter that leaves the results on the Wasm stack.
Local function indices follow the import section, including targets of `call`, `return_call` and `ref.func`.

The [memory lowering stage](../../compiler/memory.dx) supports imported and reachable local Wasm32 memories with minimum and optional maximum page counts.
It retains explicit memory exports in the declaring namespace.
An exported local memory in the command entry survives even when no live function accesses it.
Alongside `memory/size` and `memory/grow`, the standalone compiler handles full-width i32, i64, f32 and f64 loads and stores.
Packed integer loads sign-extend or zero-extend to i32 or i64 and packed stores retain the low bits.
The static offset is an unsigned 32-bit integer and the alignment is a power of two in bytes up to the access width.
An effective address beyond the end of memory traps even if wrapping the sum to 32 bits would produce a valid address.
Re-exporting a qualified memory preserves the provider’s memory and aliases observe growth.
Data declarations group adjacent bare bytes and encode each typed run in little-endian order.
[Text in these declarations](../../compiler/pipeline.test.dx) contributes its UTF-8 bytes.
An empty string adds no bytes.
The compiler keeps a single run directly and joins multiple runs once in source order.
The [text literal pool](runtime.md) uses UTF-16 code units separately.
Active segments keep their target memory and offset dependencies live.
Named active segments have length zero after instantiation.
A passive segment retains its bytes until the instance runs `data/drop`.
Bulk operations evaluate their operands in order and validate both ranges before changing memory.
An offset can reference immutable i32 globals and combine values with wrapping addition, subtraction and multiplication.
Literal offsets span the unsigned Wasm32 address space.
The WASI comparison runs a compiled `std/cli` byte echo in Wasmtime.

The backend compiles the [namespace collector](../../compiler/module.dx) and the [source loader](../../compiler/source.dx).
The loader accepts a callback for reading files and has no direct filesystem access.
The comparison suite supplies the compiler’s own sources through a bootstrap closure and compares the loaded graph with the bootstrap.
It also checks import cycles, standard library resolution, inline namespaces and failure diagnostics.
The generated symbol index separates same-name declarations of different kinds and reports duplicate names with source locations.
The generated checker verifies its own compiler graphs and compares signatures with per-file queries.

The dX backend compiles the full [reader](../../std/reader.dx) entry `read`, including JSON strings and correctly rounded decimal conversion.
The [comparison suite](../../tests/signatures.mjs) runs both readers on the reader’s own source and on valid and malformed inputs.
It compares nested groups, written occurrence order, shared form identities, UTF-16 spans, numeric bits and error messages.

The [layout planner](../../compiler/layout.dx) groups mutually recursive records, enums and arrays by strongly connected component.
It orders each component by the UTF-16 length of the type name and then by code unit.
The [signature checker’s](../../compiler/signature.dx) `type-params` helper receives syntax trees from a separately compiled parser and preserves the identity of their children.
Expanding generic cycles still produce a diagnostic.

# Exact reference types

[Specification](../../spec.md) · [Wasm types and recovery](index.md#wasm-types-and-recovery) · [Glossary](../glossary.md)

[Wasm function imports](../../.claude/skills/dx/references/wasm-interop/imports.md) and indirect table calls accept an explicitly structural record or declared array as a direct parameter or result.
The Wasm layout determines linking and dX still checks its declared type at each call.

The [reader](../../.claude/skills/dx/references/wasm-reader.md) retains exact types on fresh allocations supplied to direct, indirect and reference calls.
The [callback tests](../../tests/callback-recovery.mjs) check delayed arguments, trap order and the loss of exactness through ordinary locals.

The [Wasm reader](../../.claude/skills/dx/references/wasm-reader.md) preserves exact native callbacks in fields and array elements, including mixed recursion groups.
The [recovery tests](../../tests/callback-recovery.mjs) exercise typed nulls and check callback identity across modules.

The [Wasm reader](../../.claude/skills/dx/references/wasm-reader.md) preserves exact record and array references in fields and array elements, including nullable recursive slots.
Mutable storage keeps its declared type while read-only fields can narrow it.

[Tables and element segments](../../.claude/skills/dx/references/wasm-interop/reference-tables.md#exact-table-elements) can hold exact record and array references.
The [reader](../../.claude/skills/dx/references/wasm-reader.md) restores exact annotations on fresh allocations that reach these writes.

Immutable [record and array globals](../../.claude/skills/dx/references/wasm-interop/globals.md) can hold exact references, including nullable ones.
Reads and copies retain the declared type and preserve object identity across module boundaries.

The checker preserves [exact types on fresh allocations](../../.claude/skills/dx/references/wasm-interop/references.md) without a runtime cast.
The [Wasm reader](../../std/wasm.dx) reconstructs the annotation from matching function and control results or a direct assignment to an exact local.

[Exact record and array references](../../.claude/skills/dx/references/wasm-interop/references.md) preserve a successful runtime check across module boundaries.
The [reader](../../std/wasm.dx) keeps exact signatures and local types when recovering source.

[Function imports](../../.claude/skills/dx/references/wasm-interop/imports.md) can end with `:wasm/exact` to require an exact dynamic type at link time.
The [reader](../../std/wasm.dx) preserves this requirement through calls, global initializers and re-exports.
[Linking tests](../../tests/callback-recovery.mjs) distinguish a function from a subtype with identical parameters and results.

An immutable non-null [function global](../../.claude/skills/dx/references/wasm-interop/globals.md) can require an exact function type at link time.
The [reader](../../std/wasm.dx) preserves this requirement when recovering imports and exports.
The [link tests](../../tests/callback-recovery.mjs) reject a proper subtype and a global with the same function but no exact type guarantee.

The [compiler](../../compiler/body.dx) and [Wasm reader](../../std/wasm.dx) support exact dynamic tests and casts on concrete records, arrays and native function references.
[Recovery tests](../../tests/callback-recovery.mjs) distinguish a proper subtype from its parent and exercise both branch directions with null.

[Exact callback types](../../.claude/skills/dx/references/wasm-interop/references.md#exact-function-references) preserve a successful cast across parameters, locals and results.
The [Wasm reader](../../std/wasm.dx) keeps these types in signatures and [linked tests](../../tests/callback-recovery.mjs) distinguish a parent function from a proper subtype.

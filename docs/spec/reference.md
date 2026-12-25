# Private records, arrays and identity

[Specification](../../spec.md) · [Wasm types and recovery](index.md#wasm-types-and-recovery) · [Glossary](../glossary.md)

The [Wasm reader](../../std/wasm.dx) recovers growable vectors of private records in modules with scalar interfaces.
[Recovery tests](../../tests/gc-recovery.mjs) decode a directory page and check its cookie, incomplete record and malformed name length.

The [Wasm reader](../../std/wasm.dx) recovers arrays of private records such as the ranges returned by `wasm/code-bodies`.
[Recovery tests](../../tests/gc-recovery.mjs) check both code offsets and the error positions for short and oversized bodies.

The [Wasm reader](../../std/wasm.dx) recovers private storage for growable sequences of byte arrays.
[Recovery tests](../../tests/gc-recovery.mjs) check the gzip output limit and verify that aliases observe a replacement while the old array stays independent.

The [Wasm reader](../../std/wasm.dx) recovers private records whose writable fields hold mutable byte arrays.
[Tests](../../tests/gc-recovery.mjs) check that replacing a buffer preserves aliases to the old bytes.

The [Wasm reader](../../std/wasm.dx) recovers writable references to records from earlier recursion groups in closed modules.
[Tests](../../tests/gc-recovery.mjs) replace decoder state through an alias and reject references exposed by other exports.

The [Wasm reader](../../std/wasm.dx) recovers writable scalar fields in private records of closed modules.
[Alias checks](../../tests/gc-recovery.mjs) cover inherited fields and a UTF-16 decoder that holds a partial surrogate between reads.

The [Wasm reader](../../std/wasm.dx) recognizes the case count in private enums represented by a single immutable tag.
[Recovery tests](../../tests/gc-recovery.mjs) check nominal identities and reject any interface that could expose a count as a function.

The [Wasm reader](../../std/wasm.dx) preserves private record identities with several compact markers in the same recursion group.
[Recovery tests](../../tests/gc-recovery.mjs) distinguish changes to the first and last markers and round-trip a LEB128 reader.

The [Wasm reader](../../std/wasm.dx) recovers [structural records](record-types.md) with immutable fields pointing to standalone numeric arrays.
[Tests](../../tests/gc-recovery.mjs) exchange the original arrays across modules and reject incompatible element types, mutability and boolean or unit markers.
A separate writable counter keeps a bitset on the private recovery path.

The [Wasm reader](../../std/wasm.dx) recovers structural records with immutable links to themselves or other records in their group.
[Tests](../../tests/gc-recovery.mjs) exchange mutually recursive records across imports, follow nullable links and invoke callbacks through a cast.
List groups with identical item storage preserve their distinct markers and shared tails.

The [Wasm reader](../../std/wasm.dx) checks cast branches using canonical indices for both the target and its declared source.
[Cross-module tests](../../tests/gc-recovery.mjs) pass records and arrays between original and rebuilt functions with duplicate parent declarations.

The [Wasm reader](../../std/wasm.dx) recovers private records containing strings in modules with scalar function boundaries.
[Recovery tests](../../tests/gc-recovery.mjs) cover equal layouts, distinct siblings and reference exports outside the selected functions.

The [Wasm reader](../../std/wasm.dx) preserves unused compact identity markers at the end of structural record groups.
[Cross-module tests](../../tests/gc-recovery.mjs) distinguish identical record layouts and reject active callback slots.

The [record checker](../../compiler/record.dx) and [Wasm reader](../../std/wasm.dx) preserve abstract GC references, packed array references and nested operation tables in [structural records](record-types.md).
The [link tests](../../tests/gc-recovery.mjs) call recovered callbacks, update shared bytes and reject a different field heap, callback signature, packed width or array mutability.

The [Wasm reader](../../std/wasm.dx) preserves declared arrays of immutable numbers or abstract GC references across direct imports and indirect calls.
[Recovery tests](../../tests/gc-recovery.mjs) check packed fields, parent groups and mismatched siblings across a call boundary.

The [reader](../../std/wasm.dx) recovers direct record slots on imported functions and indirect calls when every member and parent group meets the [structural storage rules](../../.claude/skills/dx/references/types/subtyping.md).
[Link tests](../../tests/gc-recovery.mjs) check the recovered provider and client independently and [table tests](../../tests/wasm/cli-indirect-recovery/records.sh) distinguish equal-looking siblings.

The [Wasm reader](../../.claude/skills/dx/references/wasm-reader/groups.md#functions-with-records-and-arrays) recovers cycles between records, arrays and native callbacks.
The [linking tests](../../tests/wasm/callback-group-recovery/member.sh) check calls across modules and reject a different sibling order or nullability.

The [Wasm reader](../../std/wasm.dx) recovers tests, casts and conditional branches from an erased reference or parent to a structural record or declared array.
[Execution tests](../../tests/gc-recovery.mjs) exchange packed records between original and recovered modules and check that incompatible layouts still trap.

Wasm recovery uses the operand’s declared ancestry to reconstruct casts to a known record or array parent.
On a failed cast branch the value has the instruction’s source type and excludes null if the target accepts it.
[Recovery checks](../../tests/wasm/cli-null-recovery/upcast.wast) verify both branch directions, reference identity across modules and single evaluation of the operand.

The [Wasm reader](../../std/wasm.dx) recovers `br_on_non_null` with external, GC, function, exception and continuation references.
A known null still requires every preceding branch operand to match the destination.
The [execution checks](../../tests/wasm/cli-callback-recovery/non-null.wast) compare host object identity, reference widening and exception propagation.

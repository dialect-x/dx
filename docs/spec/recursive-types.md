# Recursive types and interleaved groups

[Specification](../../spec.md) · [Wasm types and recovery](index.md#wasm-types-and-recovery) · [Glossary](../glossary.md)

A [continuation](../../.claude/skills/dx/references/wasm-reader/recursive-callbacks.md) can share a recursion group with a callback that never mentions it.
The reader counts each unreferenced continuation against the signature expansion limit and checks each shared layout once.
The [execution tests](../../tests/wasm/continuation-bind-recovery/switch.wat) recover a four-member group twice and exercise both transfers.

The [record checker](../../compiler/record.dx) accepts `:wasm/structural` on concrete records and declared arrays that meet the [immutable storage rules](record-types.md).
[Cast tests](../../tests/reference-cast.test.dx) exercise direct layout checks, nulls, subtyping and distinct source names.

The [Wasm reader](../../.claude/skills/dx/references/wasm-reader/groups.md#functions-with-records-and-arrays) preserves functions grouped with records and arrays in any order.
Selecting one function keeps every sibling that determines its type, including packed fields and parent links.
The [linking tests](../../tests/wasm/callback-group-recovery/mixed.sh) pass the recovered function to an independent client and reject a provider that changes a single field width.

A [Wasm recursion group](../../.claude/skills/dx/references/wasm-reader/groups.md#functions-with-records-and-arrays) can refer to any sibling function, record or array through signatures, fields and elements.
Parents still precede their children.
The reader compares references by group position, nullability and exactness and charges nested callback shapes against the signature limit.
The [callback tests](../../tests/wasm/callback-group-recovery/earlier.sh) link independently compiled providers and consumers and reject groups that refer to a different sibling with the same layout.

A [mixed Wasm recursion group](../../.claude/skills/dx/references/wasm-reader/groups.md#functions-with-records-and-arrays) can refer to records and arrays in earlier groups through signatures, fields, elements and parent links.
A [local tag](../../tests/wasm/cli-callback-recovery/tags.sh) can use a stable signature even when a sibling requires a package identity.
Imports and exports of the tag still check the whole group.

A group of [structural records and arrays](../../.claude/skills/dx/references/types/subtyping.md) can preserve the positions of otherwise identical members for dynamic Wasm casts.
Every member and parent group must meet the same structural storage rules.
The reader checks record fields that refer to their own group by member position, allowing self references and links in either direction.
The [link tests](../../tests/gc-recovery.mjs) exchange objects across independently compiled modules and check the effects of changing a sibling or parent.

Declared [immutable arrays of numbers and abstract GC references](../../.claude/skills/dx/references/types/arrays.md) can opt into `:wasm/structural` checks alongside records.
[Recovery tests](../../tests/gc-recovery.mjs) exchange arrays across modules and check storage width, parent identity and recursion group position.

[Mixed recursion groups](../../.claude/skills/dx/references/wasm-reader/recursive-callbacks.md#records-with-recursive-callbacks) can pair a record with an open or derived native callback whose signature uses earlier types.
[Independent clients](../../tests/wasm/callback-group-recovery/record.sh) check that equivalent parent groups share a declaration and a different companion field prevents linking.
The [command checks](../../tests/wasm/cli-recovery-session/groups.sh) keep the open group during whole-module recovery and omit it when selecting an unrelated function.

The [Wasm reader](../../.claude/skills/dx/references/wasm-reader/recursive-callbacks.md) recovers a mutually recursive pair of a function and a continuation.
It preserves their order and open flags and distinguishes a grouped function from a standalone callback with the same slots.
The [link tests](../../tests/wasm/continuation-link-recovery/tables.sh) check table calls, aliases and traps with independent clients.

A [recursive group](../../.claude/skills/dx/references/wasm-reader/recursive-callbacks.md) can include several functions and continuations, including callbacks that never mention a continuation.
The reader keeps unused siblings in binary order because removing one changes the group's type.
[Link tests](../../tests/wasm/continuation-link-recovery/run.sh) exchange the grouped continuation between original and rebuilt modules.

[Recursive function and continuation groups](../../.claude/skills/dx/references/wasm-reader/recursive-callbacks.md) can include several continuations and parent links to earlier siblings.
The [reader](../../std/wasm.dx) checks each continuation's callback ancestry before allowing a parent to accept a child result.
[Tests](../../tests/wasm/continuation-link-recovery/limits.sh) link the recovered declarations and exercise the signature limits with shared callbacks.

The Wasm reader recovers function imports and indirect calls that take a callback from the same [function group](../../.claude/skills/dx/references/wasm-reader/groups.md).
The [boundary checks](../../tests/wasm/callback-entry-recovery/sibling.sh) link a recovered client to an independent provider and reject private record types nested inside callbacks.
Cached groups count toward both signature limits, so resolving inner types first cannot bypass either check.

Recovery retains [groups of function types](../../.claude/skills/dx/references/wasm-reader/groups.md) in binary order.
Members can refer to one another in either order when the references form no cycle.
Selecting a single export preserves every sibling type while omitting unused bodies.
The [callback tests](../../tests/wasm/callback-group-recovery/group.sh) link independent providers and consumers, reject swapped slots with identical signatures and check that equivalent groups share declarations.

Use `:wasm/type` on [function imports](../../.claude/skills/dx/references/wasm-interop/imports.md) to preserve a named callback's group across modules.
The annotation works with `import/fn` and `import/values` and retains host effect checks.
The [linking tests](../../tests/wasm/cli-callback-recovery/imports.sh) call a grouped import alongside an ordinary import of the same signature and reject swapped providers.

Bind a concrete function to a [named native callback](../../.claude/skills/dx/references/types/native.md) with `(fn empty [] (Nullable extern/T) :wasm/type Read (ref/null extern/T))`.
The checker requires matching parameters and results.
Use `ref/func` for a single native result and `ref/values` for zero or multiple results.
A named export follows the declared result convention while ordinary dX calls continue to return unit or a pair.
The [native result checks](../../tests/wasm/cli-callback-recovery/results.sh) distinguish zero results from a single unit, count side effects and preserve a 64-bit integer beyond JavaScript's safe integer range.
The [recovery tests](../../tests/wasm/cli-callback-recovery/order.sh) exercise both group orders and select the function and its record constructor independently.

A record and its callback can now appear in either order in a two-member WasmGC group.
A leading callback can also take its own record as a parameter.
The [mixed group test](../../tests/gc-recovery.mjs) checks that opposite layouts remain distinct in one module.
The [CLI checks](../../tests/wasm/cli-callback-recovery/order.sh) link the original and recovered exports against matching clients and reject clients expecting the opposite order.

Use [named native callbacks](../../.claude/skills/dx/references/types/native.md) to keep a record field's function signature in an explicit WasmGC recursion group.
Recovery preserves an independent callback after its record and distinguishes it from an ordinary signature with the same parameters and results.
The [linking tests](../../tests/wasm/cli-callback-recovery/order.sh) invoke both signatures through an independent client and repeat the grouped call after selecting one export.

Use [`(wasm/rec [First Second])`](../../.claude/skills/dx/references/types/recursion.md#explicit-wasmgc-recursion-groups) to keep independent records, declared arrays, callbacks or continuations together in binary order.
Selecting a single export preserves its complete group, including members that have no incoming field references.
Ordinary dX declarations continue to use automatic grouping.

A closed module can use [private record casts](../../.claude/skills/dx/references/wasm-reader/groups.md#private-record-casts) when an immutable field references an earlier record or a standalone packed or numeric array.
Private recovery allows earlier siblings in the same group and excludes self and forward references.
Private records can also have writable i32, i64, f32 and f64 fields, including fields inherited from an open parent.
A writable reference can hold a record from an earlier recursion group, such as the current phase of a Base64 decoder.
It can also hold a standalone final array of mutable bytes, as in the pending bytes of a UTF-8 decoder.
A gzip decoder can replace the array that holds those byte arrays while accumulating members.
This outer array must be standalone and final with mutable non-null references to an earlier standalone final array of mutable bytes.
Numeric arrays retain their element type and mutability, including the mutable i32 words of a bitset.
A standalone final array can also have mutable, non-null slots of an earlier final record with no parent.
A writable field can hold this array, as in the growable vector of directory entries in `directory/decode-page`.
Private records can carry multiple trailing compact markers when the compiler splits a long identity into chunks.
For a tag-only enum, the case-count function precedes these markers and follows a single open record with one immutable i32 tag.
Every marker and case count contributes to the group's identity and must remain unused as a callback.
The reader checks every import and export even for single-export recovery.
Functions may exchange numeric values and nullable or non-null references to standalone mutable byte arrays and 16-bit text arrays.
The module may also export linear memory.
Fresh nominal records preserve the module's observable casts and traps without promising external linkage for those private types.

[Records with recursive callbacks](../../.claude/skills/dx/references/wasm-reader/recursive-callbacks.md#records-with-recursive-callbacks) can be recovered from a WasmGC recursion group with a single record or parent chain followed by its callback.
The callback must refer to the last record in at least one parameter or result and may also refer to its ancestors.
Other slots can carry numbers, vectors, supported abstract references, earlier records or arrays, standalone functions or continuations and the record itself.
Resolve earlier aggregates before constructing the group and propagate visibility through the callback’s parameters and results.
The callback field and each record reference can be nullable independently.
Zero and multiple results use native result lists subject to the usual package identity checks.
The reader supports mutable and nullable callback fields, typed callback locals, ordinary and tail calls through fields and equivalent groups at different type indices.
A direct visitor parameter can be nullable and can use the callback type from an equivalent group.
Exposing the visitor also exposes its record even when no other parameter mentions it.

# Globals and constant expressions

[Specification](../../spec.md) · [Wasm types and recovery](index.md#wasm-types-and-recovery) · [Glossary](../glossary.md)

The [emitter](../../compiler/emit.dx) follows chains of earlier globals on an explicit work list.
The [pipeline tests](../../compiler/pipeline.test.dx) check the indices of shared dependencies.
The [Wasm reader](../../std/wasm.dx) validates a selected callback global through its entire initializer chain in tail position and the [execution tests](../../tests/wasm/callback-subtype-recovery/global.dx) check function identity.

The [Wasm reader](../../.claude/skills/dx/references/wasm-reader/continuations.md) accepts a child-typed null for a global, table or element declared at a nullable parent continuation type.
Read-only fields may narrow along the same parent chain.
A [link test](../../tests/wasm/continuation-link-recovery/run.sh) checks that a mutable global retains its declared parent type when a separate client writes and resumes a child.

[Active segment offsets](../../.claude/skills/dx/references/wasm-reader/tables.md#active-segment-offsets) can use immutable local or imported globals and constant addition, subtraction and multiplication.
Wasm recovery preserves instance-specific placement, segment order and bounds traps for tables, Wasm32 memory and Memory64.

[Function globals](../../.claude/skills/dx/references/wasm-reader/elements.md) retain their declared signature or erased `funcref` type, nullability and mutability during Wasm recovery.
Export aliases share a cell.
Active and passive [function table segments](../../.claude/skills/dx/references/wasm-interop/function-tables.md) can read immutable local or imported function globals with `(global/get seed)`.
An unannotated passive segment containing such a read defaults to `funcref`.

The self-hosted compiler supports [boolean globals](../../.claude/skills/dx/references/wasm-interop/globals.md) including aliases, constant copies and shared host cells.
The [host checks](../../tests/wasm/boolean-globals/run.sh) exercise nonzero values supplied at startup or after instantiation and compare command bytes with and without an unused boolean cell.

A global initializer can use a [computed constant](compile.md#global-initializers) in place of a number, boolean or [text literal](compile.md#text-values).
Each module instance starts with the value computed during the build.

## Private globals

Use `global` to keep a cell inside its declaring namespace.
The namespace can expose operations on the cell while retaining control over writes.
It can also give the cell a private type.

```dx
(namespace sequence
  (type/alias Count i32/T)
  (global (mut count) Count 40)

  ; Returns the next number in this instance.
  (export/fn advance [] i32/T
    (do
      (global/set count (+ (global/get count) 1))
      (global/get count))))

(test "a private counter advances through its public function"
  (and (= (sequence/advance) 41) (= (sequence/advance) 42)))
```

Other namespaces cannot use `sequence/count` in a read, write, initializer or export.
The declaring namespace can still explicitly export a global to a Wasm host with `(export "count" (global count))`.
A private global follows the same initialization, mutability and reachability rules as a public global.
The [label component](../../tests/fixtures/component/label/label.dx) uses one to track ownership of its transfer buffer.

## Reference initializers

[Reference conversions](../../.claude/skills/dx/references/wasm-reader/casts.md) around new records and arrays now survive recovery of globals, table defaults and segment entries.
The reader distinguishes conversions inside a field from those wrapping the completed object.
Tests check repeated host reads, cross-instance identity and invalid conversion directions.

The self-hosted compiler and reader support [record and array allocation in tables](../../.claude/skills/dx/references/wasm-interop/reference-tables.md#allocating-table-entries).
Each instance shares its default object across the initial slots.
Active and passive segments allocate each constructor separately.
The checker enforces global visibility inside nested constructors and rejects recursive reads of tables and segments.

[Array global initializers](../../.claude/skills/dx/references/wasm-interop/globals.md) support literals, repetition and default values.
The reader preserves packed and immutable storage, empty arrays and shared references.
Recovery follows callbacks in aggregate initializers and retains each reachable function and global once, including cycles.

A [record global initializer](../../.claude/skills/dx/references/wasm-interop/globals.md) can allocate a fresh object with constant fields.
The self-hosted compiler places named fields in declaration order without local variables.
Recovery preserves aliases, nested records and per-instance allocation for `struct.new` and `struct.new_default`.

The self-hosted compiler and reader support [concrete record and array globals](../../.claude/skills/dx/references/wasm-reader/tables.md).
Immutable imports can supply global initializers and table defaults.
An immutable record or array global can declare `(:wasm/exact T)` or `(Nullable (:wasm/exact T))` as its value type.
The checker preserves that type on a read and rejects an ordinary reference as an exact initializer.
Storage inside the referenced object can remain mutable.
Widening a concrete reference to `structref` or `arrayref` preserves nullability and requires no runtime cast.

The self-hosted compiler and reader support [concrete record and array tables](../../.claude/skills/dx/references/wasm-interop/reference-tables.md#concrete-record-and-array-tables).
A copied entry aliases the original object and retains its field or element mutability.
The checker rejects transfers between distinct dX record types even when their fields match.

The self-hosted compiler and reader support [typed continuation tables](../../.claude/skills/dx/references/wasm-interop/continuations.md#typed-continuation-tables).
A read retains the resumption signature and copied entries share the same one-shot state.
Transfers into erased continuation tables preserve the value and hide its signature.

The self-hosted compiler and reader support [erased continuation references](../../.claude/skills/dx/references/types/nullable.md#erased-continuation-references) in signatures, tables and globals.
A typed continuation widens to `contref/T` without being consumed.
The erased value cannot be resumed or cast back to its original signature.

The self-hosted compiler and reader preserve [null-only continuations](../../.claude/skills/dx/references/types/nullable.md#null-only-continuation-references) as `(Nullable nocont/T)`.
Stack-switching tests check that typed widening preserves null and that binding or resuming null traps.

The self-hosted compiler and reader preserve [null-only exception references](../../.claude/skills/dx/references/types/nullable.md#null-only-exception-references) as `(Nullable noexn/T)`.
Exception casts stay within the exception heap and throwing a null reference traps.

The self-hosted compiler and reader preserve [null-only function references](../../.claude/skills/dx/references/types/nullable.md#null-only-function-references) as `(Nullable nofunc/T)`.
Choosing between a native function and its null-only counterpart preserves the callback signature.
The same nullable inference applies to internal values and host handles in their respective hierarchies.

The self-hosted compiler and reader support [null-only external references](../../.claude/skills/dx/references/types/nullable.md#null-only-external-references).
Wasm `nullexternref` round trips through `(Nullable noextern/T)` and accepts only null at the host boundary.

The self-hosted compiler and reader support [null-only internal references](../../.claude/skills/dx/references/types/nullable.md#null-only-internal-references).
Wasm `nullref` round trips through `(Nullable none/T)` and the uninhabited non-null form uses `none/T`.
Coverage checking treats an unguarded null arm as exhaustive on the nullable form.

## Ascriptions and immutable imports

Complete [type ascriptions](../../.claude/skills/dx/references/wasm-interop/globals.md) preserve exact floating-point bits, boolean literal copies and active segment offsets.
An initializer can use a private type alias without exposing it in a public global’s signature.
[Global initializers](../../.claude/skills/dx/references/wasm-interop/globals.md) can read immutable globals through direct imports.
The checker rejects cycles through those reads and suggests a local alias for an [unresolved qualified name](../../.claude/skills/dx/references/commands/check.md) when exactly one import matches.

## Boolean initializers

Record and array initializers can [read immutable boolean globals](../../.claude/skills/dx/references/wasm-interop/globals.md) when the compiler can trace them to a literal.

## Recovering typed callback globals

Selecting an exported typed callback global retains the functions and globals needed by its initializer.
The reader also retains earlier records used only in the callback signature.
An immutable global initialized with a typed null or named function can seed a mutable cell with an equivalent function signature.
[Reference global exports](../../tests/gc-recovery.mjs) preserve the declared heap type, nullability and mutability across module boundaries, including when re-exporting an imported cell.

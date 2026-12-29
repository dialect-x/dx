# Struct and array instructions

[Documentation](../../../../../docs/index.md) · [Reading and recovering Wasm](../wasm-reader.md) · [Glossary](../../../../../docs/glossary.md)

The body reader decodes the 20 GC subopcodes from `struct.new` through `array.init_elem` and the descriptor operations at subopcodes 32 through 38.
It reads unsigned LEB128 indices into i32 values, preserving high bits.
Descriptor casts at 35 and 36 carry a heap type, with target nullability encoded by the subopcode.
Type and segment lookup belong to later validation.

| Immediate fields | Instruction cases |
|---|---|
| Type | `StructNew`, `StructNewDefault`, `ArrayNew`, `ArrayNewDefault`, `ArrayGet`, `ArrayGetS`, `ArrayGetU`, `ArraySet`, `ArrayFill`, `StructNewDesc`, `StructNewDefaultDesc`, `RefGetDesc` |
| Heap type | `RefCastDescEq` |
| Flags, label depth, source heap type, target heap type | `BrOnCastDescEq`, `BrOnCastDescEqFail` |
| Type, field | `StructGet`, `StructGetS`, `StructGetU`, `StructSet` |
| Type, count | `ArrayNewFixed` |
| Type, data segment | `ArrayNewData`, `ArrayInitData` |
| Type, element segment | `ArrayNewElem`, `ArrayInitElem` |
| Destination type, source type | `ArrayCopy` |
| None | `ArrayLen` |

For an array with an open layout or declared parent, recovery emits a [declared array](../types/arrays.md).
It preserves the parent chain and emits explicit widening when a function returns a child through its parent type.
Recovery supports length, indexed reads, writes, fills and copies on these arrays.
It emits `array/type/new-default`, `array/type/repeat` and `array/type/literal` with the declared type to preserve the Wasm heap identity.
For passive segments, recovery emits `array/type/from-data` or `array/type/from-elements` with the declared destination type.
The ordinary `array/init-data` and `array/init-elements` operations infer the layout from their destination.
Run `tests/run-wasm.sh cli-array-recovery` for [declared array round trips](../../../../../tests/wasm/cli-array-recovery/run.sh) with independent consumers, unaligned byte offsets, dropped segments and bounds traps.
Packed declarations use the matching byte or u16 storage type.
Recovery checks the storage width independently of the shared `i32/T` operand type and preserves signed and unsigned reads.
Standalone final arrays use structural aliases unless that would merge the array with a distinct recursive member.

Module recovery emits dX records for `struct.new`, `struct.new_default`, `struct.get` and `struct.set`.
Fields may be mutable or immutable.
They accept i32, i64, f32, f64, v128 and the reference types below.
Default construction requires every reference field to be nullable.
Concrete record references work in function bodies, locals, fields, array elements and direct local function signatures.
A record can extend an earlier open record, including a parent in the same recursion group.
The reader follows up to 63 parent links and emits `:wasm/open :wasm/parent Base` for an open intermediate record.
The layouts can contain scalar numbers, packed integers, vectors and references to GC data, functions, continuations, host values or exceptions.
Recovery preserves external handles and caught exceptions across parent views, including fields in recursive groups.
Inherited continuations can use an earlier typed continuation, an erased `contref` or a null-only `nullcontref`.
The [continuation tests](../../../../../tests/continuation-recovery.mjs) store through a parent and check that a second resume traps through either view.
An inherited array may have packed or immutable elements and may refer back to the child in the same recursion group.
Mutable reference fields preserve the exact heap type and nullability.
A read-only reference may become non-null or narrow to a subtype, including a concrete array in an `arrayref` field.
Recovery checks the field prefix including packed width and mutability and emits `:wasm/parent Base` with the recovered parent name.
Selecting a leaf retains its entire chain even when no ancestor appears in a signature.
A field access through the base uses `(as Base child)` so different field labels still resolve by position.
A record may be non-final in a singleton group or a supported recursive group.
Recovery emits `:wasm/open` after the field list of each non-final record.
Unsupported aggregate operations report the mnemonic and instruction position.

A record or array in a singleton recursion group can keep its unqualified ASCII type name, including for a self-reference.
After reserving module and segment identifiers, recovery considers eligible records and arrays in type-index order.
Missing, conflicting or malformed names fall back to `R` followed by the zero-padded index.
Members of multi-type groups keep generated names so sorting preserves their Wasm order.
Equivalent types use the name of the layout chosen during recovery.
A type name affects declarations, constructors, nulls and annotations without changing equality.
A cast or test uses the canonical array alias even when the instruction names another equivalent type.

This module names its mutable i32 array `Values`.
The exported function returns a typed null.

```dx
(import std/text)
(import std/wasm)

(test "a typed null uses the recovered array name"
  (let data (byte-array/literal
    0 97 115 109 1 0 0 0
    1 9 2 94 127 1 96 0 1 99 0
    3 2 1 1
    7 9 1 5 101 109 112 116 121 0 0
    10 6 1 4 0 208 0 11
    0 16 4 110 97 109 101 4 9 1 0 6 86 97 108 117 101 115)
    (match (wasm/declaration data "empty")
      ((Ok source)
        (and (text/contains source "(export/type Values (array/T i32/T))")
          (text/contains source "(ref/null Values)")))
      (_ false))))
```

`wasm/HeapType` and `wasm/RefType` implement `equal/Eq` and `hash/Hash`.
Equality compares heap variants and any index payloads, plus nullability for references.
The reader resolves equivalent aggregate indices to a canonical index before comparing recovered slots.
Comparing two raw indices directly does not resolve types.

```dx
(import std/set)
(import std/wasm)

(test "reference keys distinguish nullability, heap kind and index"
  (let refs ((set/create wasm/RefType))
    (and
      (set/insert refs (new wasm/RefType true (variant wasm/HeapType TypeIndex 1)))
      (! (set/insert refs (new wasm/RefType true (variant wasm/HeapType TypeIndex 1))))
      (set/insert refs (new wasm/RefType false (variant wasm/HeapType TypeIndex 1)))
      (set/insert refs (new wasm/RefType true (variant wasm/HeapType Exact 1)))
      (set/insert refs (new wasm/RefType true (variant wasm/HeapType TypeIndex 2))))))
```

Field names come from the canonical record layout.
Recovery compares layouts before applying debug names, so equivalent Wasm types share one declaration and one set of labels even when the producer named their fields differently.
A label can recur in other records.
Within a record, the first eligible field keeps a duplicate label.
Unnamed or conflicting fields use `fieldN` with the original zero-based index.
Recovery reserves that spelling, `mut` and the literals `true`, `false` and `null`.
A malformed field map restores positional names throughout the module and leaves local names intact.
Run `tests/run-wasm.sh gc-recovery wasm-sections` to check cross-type reads and writes and malformed metadata.

Recover i8 and i16 fields as [packed fields](../types/fields.md#packed-fields).
Include width and mutability in the layout key.
A plain `struct.get` requires an unpacked field.
For packed fields, `struct.get_u` becomes `get` and `struct.get_s` adds the matching sign extension.
Reads and writes use i32 operands regardless of width.
Check the [packed record cases](../../../../../tests/gc-recovery.mjs) for cross-module identity and truncation.

A record can have one or more fields of its own type.
For example, `(struct Node [(value i32/T) (mut next (Nullable Node))])` can represent a null-terminated chain or a cycle.
A non-null self link precludes default construction.
Both implicit and explicit singleton groups work.
In layout comparisons, identify a self link relative to its group.
A reference to an earlier record with otherwise identical fields has a different Wasm type.
Keep those declarations distinct.
See [recursive record tests](../../../../../tests/gc-recovery.mjs) for links passed between original and recovered instances.

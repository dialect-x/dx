# Declared arrays and recursion

[Specification](../../spec.md) · [Wasm types and recovery](index.md#wasm-types-and-recovery) · [Glossary](../glossary.md)

A declaration such as `(array/type Values (array/T i32/T))` creates a final array without a parent.
Recovery emits positional declarations when expanding structural aliases would reorder a recursion group or merge distinct members.
This preserves final arrays before records, permuted array layouts and standalone arrays that share their slots with a recursive member.

Recovery preserves self-references in open arrays and the order of records and declared arrays in a shared recursion group.
For example, `(array/type Node (array/T (Nullable Node)) :wasm/open)` can hold a reference to itself.
The [cross-module tests](../../tests/wasm/cli-array-recovery/cyclic.sh) verify cycles, required slots and a parent whose element refers to its child.
Final singleton arrays without parents retain their structural recursive types.

Declared arrays support packed 8-bit and 16-bit integer storage.
For example, `(array/type Bytes byte-array/T :wasm/open)` uses byte storage and accepts `i32/T` operands.
Use `byte-array/get-signed` for sign extension or `byte-array/get` for zero extension.
The [packed read tests](../../tests/declared-array.test.dx) cover literal truncation and copies between declared and structural arrays.

Construct declared arrays from passive segments with `array/type/from-data` and `array/type/from-elements`.
The destination supplies the layout for `array/init-data` and `array/init-elements`.
Run `tests/run-wasm.sh cli-array-recovery` to check identity, evaluation order, transfer rules and bounds traps across module boundaries.

Allocate a declared array with `(array/type/new-default Child n)`, `(array/type/repeat Child value n)` or `(array/type/literal Child first second)`.
The constructors preserve the declared layout and check the element type before emission.
Recovery retains operand order and evaluates repeated values once.

Use [declared arrays](../../.claude/skills/dx/references/types/arrays.md) to exchange non-final WasmGC arrays and their children across modules.
Recovery preserves declared array hierarchies, including read-only element narrowing and invariant mutable storage.
The [module tests](../../tests/wasm/cli-array-recovery/subtype.sh) link original and rebuilt exports against the same independent provider and check identity, mutation and rejection of unrelated arrays.

[Recursive arrays](../../.claude/skills/dx/references/standard-library/arrays.md) have a WasmGC heap type that refers directly to itself.
The `recursive-array` namespace provides mutable slots and `immutable-recursive-array` provides immutable slots.
In each namespace `T` permits null elements and `Required` requires every element to refer to an array of the same type.
An empty `literal/required` creates a leaf while `repeat/required` builds a parent from one child.
Only nullable slots support default allocation.
Both namespaces provide `from-elements` and `from-elements/required` to allocate from a passive segment.
Use `array/init-elements` to overwrite a range in a mutable array.
All four heap types differ from ordinary arrays containing those references.
The [reader](../../.claude/skills/dx/references/wasm-reader/recursive-data.md) preserves this distinction when recovering an entire module or selected exports.
Ordinary type aliases still reject cycles.

The self-hosted compiler represents immutable WasmGC arrays with `(immutable-array/T Element)`.
Slot mutability is part of the type and does not affect objects referenced by those slots.
[Constructors and accessors](../../.claude/skills/dx/references/standard-library/arrays.md) support fixed literals, repeated values, default initialization, passive segments and copying into a mutable destination.
The [recovery tests](../../tests/wasm/cli-array-recovery/immutable.wast) exchange arrays between original and rebuilt modules, including recursive groups that contain both layouts for the same element type.

[Recursive arrays](../../tests/recursive-array.test.dx) support immutable slots and required self references.
[Independent consumers](../../tests/reference-array-recovery.mjs) link to original and rebuilt producers for each of the four layouts and reject every mismatched pairing.
Evaluation previews stop at a recursive type before trying to expand the same element indefinitely.

[Recursive arrays](../../tests/gc-recovery.mjs) now preserve null slots, self-references and distinct children across module boundaries.
The checker rejects unrelated array references and the reader keeps equivalent recursive declarations separate from ordinary outer arrays.

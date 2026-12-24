# Custom descriptors and matching links

[Specification](../../spec.md) · [Wasm types and recovery](index.md#wasm-types-and-recovery) · [Glossary](../glossary.md)

The [Wasm reader](../../.claude/skills/dx/references/wasm-reader.md) accepts `:custom-descriptors true` or `dx recover --custom-descriptors` for wider `br_on_cast` and `br_on_cast_fail` targets.
The option keeps operand and label checks in both directions.

The [Wasm reader](../../.claude/skills/dx/references/wasm-reader/aggregates.md) recovers both descriptor branch directions.
It evaluates each operand once and preserves the narrowed reference, branch arguments and null descriptor trap.

A [descriptor test](../../.claude/skills/dx/references/types/recursion.md#custom-descriptors) compares metadata with `ref/test` and returns a boolean.
A mismatch returns false and a null descriptor traps even if the result is discarded.

The [Wasm reader](../../.claude/skills/dx/references/wasm-reader/aggregates.md) recovers descriptor casts with their exactness, nullability and operand order.
It retains the identity check and possible traps when the result is discarded.

A [descriptor cast](../../.claude/skills/dx/references/types/recursion.md#custom-descriptors) returns the source reference only when its metadata matches the supplied object or a nullable result allows a null source.
A null descriptor always traps.

[Wasm recovery](../../.claude/skills/dx/references/wasm-reader/descriptors.md) preserves exact results and descriptor identity for both Wasm record constructors with descriptors.
The reader supplies initial field values for `struct.new_default_desc`.

The [record constructor](../../.claude/skills/dx/references/types/recursion.md#custom-descriptors) takes an exact descriptor after its fields.
[Instantiation tests](../../tests/commands/descriptors.sh) check that unused globals and table defaults preserve null descriptor traps.

[Wasm recovery](../../.claude/skills/dx/references/wasm-reader/descriptors.md) preserves the record selected by `ref.get_desc` and the exactness of its result.
A discarded read still traps on null.

The [descriptor read](../../.claude/skills/dx/references/types/recursion.md#custom-descriptors) returns the original descriptor object and traps on a null operand.
[Callback storage checks](../../compiler/reference.dx) follow descriptor chains before permitting imports, exports and casts.

[Wasm recovery](../../.claude/skills/dx/references/wasm-reader/descriptors.md) checks open and inherited descriptors before merging equivalent recursion groups.
The [link tests](../../tests/callback-recovery.mjs) pass child records through their open parents and reject mismatched links.

The [compiler](../../compiler/record.dx) checks parent links and matching finality for custom descriptor pairs.
An [independent client](../../tests/commands/descriptors.sh) uses an exact child descriptor from dX to allocate a record and passes it to a function expecting the parent.

The [reader](../../.claude/skills/dx/references/wasm-reader/descriptors.md) recovers custom descriptor pairs and chains in final records with immutable numeric storage.
The [callback checks](../../tests/callback-recovery.mjs) link an independent client against both the original and recovered exports.

The [compiler](../../compiler/record.dx) accepts `:wasm/descriptor D` on a concrete final record when `D` follows it in the same `wasm/rec` group.
The [link tests](../../tests/commands/descriptors.sh) build a separate Wasm client and reject a matching field layout without the descriptor links.

The [Wasm reader](../../std/wasm.dx) preserves both `describes` and `descriptor` type indices in `wasm/type-section`.
[Binary tests](../../tests/standalone/wasm.test.dx) check prefix order and absolute error offsets.
[Interface and source recovery](../../.claude/skills/dx/references/wasm-reader.md) still reject these clauses because the recovered declarations would lose their runtime requirements.

For [custom descriptors](../../.claude/skills/dx/references/types/recursion.md#custom-descriptors), declare the forward link once with `:wasm/descriptor`.
The compiler derives the reverse link and requires the pair to be either both open or both final.
A descriptor can have its own descriptor later in the group.
A parent and child must agree on each role and their corresponding members must have the same immediate parent relationship.
Parent pairs can appear in the same recursion group as their children or in an earlier group.
Construct a described record with `(new Row 42 :wasm/descriptor (new Info 7))`.
The descriptor follows every field in source order and must be exact for the declared pair.
A fresh allocation supplies its exact type directly.
An exact annotation can identify the record in a named constructor that omits the type name.
A descriptor operand can be nullable and traps on null, even if the constructed record is discarded.
An unused global, table default or passive segment keeps an initializer that could trap on a null descriptor.
Use an explicit constructor to copy a described record because `with` cannot supply its descriptor.
Use `:wasm/structural` throughout the group when linking against a client without dX package markers.

The expression `(ref/descriptor Base value)` reads the descriptor of a record or its subtype.
The result is non-null and has the descriptor type declared by `Base`.
An exact `Base` operand or a reference with heap type `none/T` gives the exact descriptor type.
An exact child read through `Base` gives the ordinary parent descriptor type.
Null traps even when the result is discarded.

The test `(ref/test Base value :wasm/descriptor info)` and the corresponding cast evaluate the source before the descriptor.
The test returns false on a mismatch and true for a null source only when the target is nullable.
The cast `(ref/cast Base value :wasm/descriptor info)` returns the original reference on success.
It compares object identity and accepts a descriptor of the named record or one of its subtypes.
An exact result requires the exact descriptor of the selected type.
A null source yields null for a nullable target and traps otherwise.
A null descriptor traps during both operations, even if the source is null.
The usual [runtime identity restrictions](../../.claude/skills/dx/references/types/casts.md) still apply.

Recovery checks the reciprocal links of every descriptor group, including groups omitted by export selection.
A selected member retains the complete ordered group, descriptor links and parent groups.
The two sides of an inherited link must point to the original parent pair even if another pair has an equivalent layout.
An ordinary child cannot drop an inherited descriptor role.
Record construction, field and descriptor reads and typed nulls can round-trip.
A recovered `struct.new_desc` supplies its descriptor after every field and `struct.new_default_desc` also supplies the default fields.
Whole-module recovery retains passive segments with descriptor allocations and rejects such allocations in declarative segments.
Recovery checks the type index of `ref.get_desc` even in unreachable code.
Direct imports, indirect calls and native result lists can include either side of a descriptor link.
The reader checks that the entire recursion group and its parents have the required immutable numeric layouts.
An unrelated sibling or a containing array still needs a separate identity.

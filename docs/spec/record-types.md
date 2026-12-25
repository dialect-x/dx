# Structural records and packed data

[Specification](../../spec.md) · [Wasm types and recovery](index.md#wasm-types-and-recovery) · [Glossary](../glossary.md)

A record can declare up to 10,000 fields, including inherited fields.
The checker reports the first excess field at its declaration.

Use `(struct Row [(value i32/T)] :wasm/open)` for a non-final WasmGC record root.
Ordinary records remain final.
A record can declare `:wasm/parent Base` after its complete field list.
Use `:wasm/open :wasm/parent Base` on an intermediate record.

Use `:wasm/structural` after any parent options and before `:derive` to match an external Wasm layout without a package marker.
A concrete `struct`, `struct/private`, `array/type` or `array/type/private` can opt in.
An array takes the marker last and does not accept `:derive`.
In an explicit `wasm/rec` group every named member must opt in and its position contributes to the runtime identity.
At least two structural records without descriptors can share a trailing [compact identity marker](../../.claude/skills/dx/references/types/recursion.md#compact-identity-markers) such as `(FnRef f64/T i64/T [])`.
This anonymous slot preserves the group layout without introducing a callable type.
Emitting it keeps full package markers for other nominal types in the module.
All fields and elements must be immutable.
They can hold `i32/T`, `i64/T`, `f32/T`, `f64/T` or `v128/T`.
Record fields and array elements can also hold abstract GC references.
The abstract heaps `any/T`, `eq/T`, `i31/T`, `structref`, `arrayref` and `none/T` support both nullabilities.
A non-null `none/T` slot rules out any instance of a record and permits only an empty array.
The declared heap and nullability contribute to runtime identity even when the stored value has a narrower type.
A record field can also hold another structural record or a standalone final array.
The allowed unpacked arrays are `array/T` and `immutable-array/T` with elements of type `i32/T`, `i64/T`, `f32/T`, `f64/T` or `v128/T`.
Packed arrays can hold bytes of either mutability or immutable 16-bit units.
A mutable array allows writes to its elements while the field itself stays immutable.
A mutable 16-bit array shares its representation with text and remains excluded.
An anonymous `FnRef` field can take and return the numeric or abstract GC types above, including multiple results.
The Wasm layout cannot establish an effect bound.
Packed fields and array elements retain their storage widths.
A structural child requires a structural parent.
Distinct declarations retain their own dX types even when their layouts match.
An explicit structural type can occupy a direct argument or result of `import/fn`, `import/values` and calls through an erased function table.
The [linking tests](../../tests/commands/descriptors.sh) exchange a described record and an immutable packed array in a single call.
An enclosing array still requires stable element identity.

The checker and reader support chains of up to 63 parent links.
The [record rules](../../.claude/skills/dx/references/types/records.md) require non-generic parent and child declarations with a compatible field prefix.
Inherited fields support numbers, vectors and references to GC data, functions, continuations, host values or exceptions.
A typed continuation stored through a parent and resumed through its child remains single-use across both views.

A read-only function field can narrow from an erased reference to a typed callback.
A mutable callback can take the child as an argument even when a parent stores it.
A parent view preserves the identity of a host object or caught exception stored through the child.
External and exception references each have a distinct null-only subtype.
A read-only reference can narrow to a subtype or become non-null.
A read-only array field can still hold writable elements.
A mutable field must preserve its exact type, nullability and callback effect bound.
A read-only callback can strengthen the parent's guarantee by permitting fewer imports.
Bulk table and array operations can copy a child reference into a slot of any declared ancestor.
Recovery preserves object identity across active and passive element segments.

A global initializer can widen an earlier immutable child global to a declared ancestor.
Selecting the alias keeps the source global and its allocation, even through intermediate aliases.
Mutable global imports still require an exact type match.
A nullable source requires a nullable destination even when the transfer count is zero.
A field can refer back to the child in the same recursion group even though the parent links must remain acyclic.
Use `(as Base child)` to access the same object through any declared ancestor.
The compiler retains all ancestors for a leaf-only export and recovery preserves the parent even when inherited fields have different labels.

[Recovery](../../.claude/skills/dx/references/wasm-reader.md) preserves record finality in singleton groups and strongly connected groups with other records, arrays or a recursive callback.
Within a group the parent precedes its child and parent links count toward connectivity.
Singleton array aliases retain eligible debug names across signatures, typed nulls, casts and tests.
Multi-member groups keep positional names to preserve type order.
The [interoperability checks](../../tests/gc-recovery.mjs) exchange records with the original module and distinguish otherwise identical final and open layouts.
A callback can accept or return a record or array from an earlier recursive group, including a record that holds its own visitor.
A local function can also take or return the visitor itself, directly or through a callback factory.
Equivalent groups share one record declaration while each inline visitor counts toward the enclosing callback limits.
Recovery rejects a separate callback with the visitor’s exact signature because dX would merge two distinct Wasm types.
The reader shares the group with direct parameters and preserves dependencies visible only through callback signatures.

When checked patterns view the same erased reference as text and a mutable 16-bit buffer, coverage compares the literal’s UTF-16 units against slot patterns.
A failed guard can change the contents seen by a later arm.

Packed patterns read unsigned bytes and 16-bit slots from mutable and immutable arrays.
The checker uses the slot width for coverage and missing cases.
Immutable packed slots retain their values across failed guards.

[Checked patterns](../../.claude/skills/dx/references/types/nullable.md#general-internal-references) now narrow `any/T` and `(Nullable any/T)` to equality references, heap classes and concrete types.
Matching all equality classes still leaves a fallback for other host values.
Reachability accounts for the common Wasm layout of text and mutable 16-bit buffers.

The self-hosted compiler and reader implement [explicit host reference conversions](../../.claude/skills/dx/references/wasm-interop/references.md#converting-host-references).
The source type determines result nullability.
Functions, global initializers, table defaults and element segments can cross the boundary.

The self-hosted compiler and reader support [general internal references](../../.claude/skills/dx/references/types/nullable.md#general-internal-references).
`any/of-ref` widens equality references without changing identity or nullability.
A value of type `any/T` requires narrowing before comparison.
The [CLI tests](../../tests/wasm/cli-null-recovery/any.wast) exchange both host objects and WasmGC values across independently compiled modules.

The compiler and reader support [immutable packed arrays](../../.claude/skills/dx/references/standard-library/packed.md#immutable-packed-arrays) at both widths.
Copies can read immutable storage and require a writable destination with matching slot width.
The reader checks those conditions even for empty copies.

The self-hosted compiler and Wasm reader support [mutable 16-bit arrays](../../.claude/skills/dx/references/standard-library/packed.md#packed-16-bit-arrays).
The checker distinguishes `u16-array/T` from `text/T` while both use the same WasmGC heap type.
The [recovery tests](../../tests/wasm/cli-array-recovery/run.sh) exchange arrays between original and rebuilt modules in both directions.

The self-hosted compiler now builds and recovers immutable arrays with unpacked elements.
Mutable and immutable arrays can coexist in one recursive group and the reader rejects instructions that would write to immutable slots.

# Custom descriptor records

[Documentation](../../../../../docs/index.md) · [Reading and recovering Wasm](../wasm-reader.md) · [Glossary](../../../../../docs/glossary.md)

A [custom descriptor](../types/recursion.md#custom-descriptors) contributes to the identity of every member of its group.
Recovery emits the forward `:wasm/descriptor` link, marks every record `:wasm/structural` and preserves the order in `wasm/rec`.
The compiler derives the reciprocal `describes` link.
Equivalent groups reuse the same names even when their type indices differ.
Changing a link or removing both clauses produces a distinct group.

Open records and their descriptors can be extended together.
Both children must name the corresponding immediate parents, either earlier in the same group or in an earlier group.
Their fields must retain the inherited prefix including packed widths.
A child cannot add or drop either descriptor role, even when it belongs to a group with no descriptor clauses.
The reader checks the original pair of parent indices before merging duplicate groups.

A descriptor may have its own descriptor later in the group.
Only records without a forward link permit ordinary `struct.new` and `struct.new_default`.
The reader can recover accessors, imported storage and nullable or exact references to described records.
A direct parameter or result can name either side of a descriptor link in a function import, indirect table call or native result list.
These records already have a complete [structural layout](../types/subtyping.md).
The reader preserves the exact and nullable qualifiers of each position.
A sibling without a descriptor link keeps its own position and can qualify independently as a direct record slot.
An enclosing array still needs its own identity.
See the [linking tests](../../../../../tests/callback-recovery.mjs) for selected and complete clients, re-exported imports and three native results.

For `struct.new_desc`, recovery appends the descriptor to the field list, as in `(new Row 42 :wasm/descriptor info)`.
The descriptor follows all fields in the evaluation order.
For `struct.new_default_desc`, recovery supplies the numeric defaults before the descriptor.
Both constructors require an exact descriptor of the declared type and trap on null even when the result is discarded.
Their result is an exact reference to the new record.
Recovery preserves this fact through immediate descriptor reads and nested allocations.
An ordinary local still drops exactness.

The reader emits `(ref/descriptor Base value)` for `ref.get_desc` with the type index of `Base`.
It checks the target index and its descriptor link throughout the selected function, including unreachable code.
A nullable input traps on null even when the result is discarded.
The result is non-null and has the descriptor type of the named record.
An exact input of that same canonical type yields an exact descriptor.
Reading an exact child through its parent yields the parent's ordinary descriptor.
A bottom null fits the exact input type and recovery emits an exact typed null to preserve the result type.

For `ref.cast_desc_eq`, the reader emits `(ref/cast Base value :wasm/descriptor info)`.
An ordinary target accepts the descriptor of a child.
An exact target such as `(ref/cast :wasm/exact (Nullable Base) value :wasm/descriptor info)` requires an exact descriptor of `Base`.
The cast evaluates the value before the descriptor and traps on a null descriptor even for a null value.
A non-null value must carry that same descriptor object.
The reader keeps the cast even when the value already has the requested type or the caller drops the result.
A cast feeding the function's final `end` or an explicit `return` must fit the declared result even when its operands are unreachable.

For `br_on_cast_desc_eq` and `br_on_cast_desc_eq_fail`, the reader evaluates the value and descriptor once in stack order.
It tests descriptor identity with `(ref/test Base value :wasm/descriptor info)` and recovers the matching reference with the corresponding `ref/cast`.
Even a known null value still requires the descriptor check.
The two branches transfer on success and failure respectively and preserve branch hints.
The source and target may be unrelated internal reference types.
The failed path retains the declared source heap and excludes null when the target accepts null.
Earlier label arguments retain their values at the label's declared types on both paths.
In each entered scope, recovery checks the target label even for a skipped branch.
A branch feeding an `end` or `return` must leave compatible results for the scope or function respectively.

The compiler implements a descriptor test with two blocks that discard the reference and return zero on failure or one on success.
For this sequence with simple operands, recovery emits a single `ref/test` and keeps any immediate boolean conversion or negation in the same expression.
This avoids adding another pair of blocks and a descriptor cast on each round trip.
Branches with hints, alternative label transfers or different result constants keep the general control flow.

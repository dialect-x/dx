# Mutually recursive records and arrays

[Documentation](../../../../../docs/index.md) · [Reading and recovering Wasm](../wasm-reader.md) · [Glossary](../../../../../docs/glossary.md)

A multi-member recursion group can contain mutually recursive records and declared arrays in either order.
Keep the finality and parent of every member in the group’s layout key.
Changing only the second member from final to open also changes the Wasm type of the first member.
Check whether every member can reach every other member through fields, array elements or parent links.
For example, a field in the parent can point to the child while the child’s parent declaration supplies the return edge.
Include isolated members in the count.
When the group contains independent components, recovery emits [`wasm/rec`](../types/recursion.md#explicit-wasmgc-recursion-groups) and lists all records and declared arrays in binary order.
The [linking tests](../../../../../tests/wasm/cli-array-recovery/reader.wast) rebuild each export separately and pass both results to a consumer expecting the original group.
The [callback tests](../../../../../tests/gc-recovery.mjs) exercise both orders in one module so matching fields cannot hide distinct group identities.
Resolve references to earlier groups first.
Compare the entire ordered group using relative positions for internal references, then reuse equivalent groups by member position.
Exposing one member in a signature exposes the whole group.

The [heap emitter](../../../../../compiler/layout.dx) sorts a recursive component by expanded type name length and then by spelling.
A parent in the same component moves ahead of its child if needed.
Generated names for records and declared arrays have equal width.
Their fixed-width decimal indices preserve member order even for references to later members.
Structural arrays must follow these declarations because their expanded names are longer.
Each structural array refers to an earlier member of the group, possibly another array, with either nullability.

Check the order without expanding nested names.
Track the width added by each structural array and nullable wrapper.
At equal width compare the outer array spelling first, then the nullable wrapper and finally the element positions whose order has already been checked.
When aliases would reorder or merge members, emit positional `array/type` declarations for all arrays in that group.
A final array without a parent needs no layout options.
This keeps an array before a record it references and distinguishes identical array slots at different positions.
When a singleton array would collide with a structural member of an earlier group, give the singleton its own declaration.
The [group tests](../../../../../tests/gc-recovery.mjs) pass arrays between original and rebuilt modules and check that unrelated values still fail at the boundary.

Check both whole-module and selected-export recovery.
A selected function must keep every sibling in its own recursion group even when its signature uses only abstract references.
Link it to a consumer assembled with the original group so a missing sibling cannot go unnoticed.
A selected export may lower a private subtype call to a direct call.
Whole-module recovery must check every local function type, including unused definitions.
When changing group recovery, test indices 9 and 10, equivalent groups at different offsets and groups that differ only in a later field.
Exchange each type between independently assembled and rebuilt modules.
Internal round trips can hide a permutation.
See [mixed group tests](../../../../../tests/gc-recovery.mjs) for nested arrays, a single selected export, a body-only cycle and cross-module mutations.

Use `array/T` for mutable arrays and `immutable-array/T` for immutable arrays with unpacked elements.
Final roots of either kind use a generated alias for typed references.
Recovery handles `array.new`, `array.new_default`, `array.new_fixed`, `array.get`, `array.set`, `array.fill` and `array.copy` inside functions.
A fixed literal consumes the available operands before allocating output for them.
Keep the count bounded by the actual input stack when handling malformed binaries.
Use `array/length` directly on a concrete array or an abstract array reference.
An immutable array can supply the source of a copy.
Reject set, fill, copy destinations and segment initializations that write to immutable slots.

A singleton `(type $node (sub (array (mut (ref null $node)))))` recovers as `(array/type node (array/T (Nullable node)) :wasm/open)`.
The [declared array checks](../../../../../tests/wasm/cli-array-recovery/cyclic.sh) link independent modules to check cyclic values, required references and the ordering of mixed groups.
A singleton `(type $tree (array (mut (ref null $tree))))` recovers as an alias of [`recursive-array/T`](../standard-library/arrays.md).
The reader preserves its self-reference across imports, exports and repeated equivalent type declarations.
An outer array with the same element type retains its own heap identity.
Immutable slots use the `immutable-recursive-array` namespace.
A non-null slot selects `Required` in either namespace and rejects `array.new_default`.
For `array.new_elem`, the destination heap selects `from-elements` or `from-elements/required` in the mutable or immutable namespace.
An ordinary outer array can read the same segment and keeps its ordinary array constructor.
For `array.init_elem`, the reader checks the mutable destination and emits `array/init-elements`.
Both operations preserve the segment’s declared reference type, including non-null entries supplied by imported globals.

Arrays and record fields accept `any/T`, `none/T`, `eq/T`, `i31/T`, `structref`, `arrayref`, `exception`, function references and earlier supported arrays and records, with either nullability.
An [exact record or array](../wasm-interop/references.md) in a field or element keeps its qualifier on every read.
For example, `(array/T (Nullable (:wasm/exact Row)))` accepts null or an exact `Row`.
A child can narrow a read-only field to an exact type.
A writable field must preserve the inherited type, including exactness and nullability.
Inside a supported recursion group the qualifier still identifies the member at its original position.
A self-referential exact array element uses a named `array/type` declaration.
A field or element can hold a standalone open or derived callback.
An [exact native callback](../wasm-interop/references.md#exact-function-references) keeps its qualifier when read, written or copied between arrays.
For example, a nullable field of type `(Nullable (:wasm/exact Step))` accepts a typed null for the exact target or the function bottom type.
A null typed as an ordinary `Step` or an exact child cannot supply that field.
Constructing or updating a slot declared with the parent signature widens a child callback to the parent.
Reading the slot keeps its declared signature even when the last write used a child.
An immutable field can narrow its signature in a derived layout, while a writable field must keep the same type.

A callback stored in a field or element can refer to a record or array from an earlier aggregate group.
For example, selecting a function that takes `(struct Holder [(read (FnRef Point i32/T))])` also retains the declaration of `Point`.
The same dependency is visible through `(array/T (FnRef Point i32/T))`.

Resolve dependencies with an explicit work list.
Inspect each signature index once per traversal and follow its parameter and result references before emitting the parent.
A named record ends inline expansion, so a long chain of records connected by callbacks can exceed 16 records.
The [callback tests](../../../../../tests/wasm/callback-limit-recovery/record-field.dx) check that each inline signature still has a depth limit of 16 and an expansion limit of 4,096 units.
Compare parent layouts using the canonical names of their children.
Equivalent child indices share one declaration.
Keep the containing storage invariant even when individual entries can widen.

Classify operands by instruction and position.
A null receiver traps, including either receiver of `array.copy`.
A nullable element can be stored or read as null.
See the [reference array fixtures](../../../../../tests/reference-array-recovery.mjs) for cross-module identity, a link mismatch confined to element nullability, exception rethrows and nested arrays spanning multiple LEB128 bytes.

Collect all selected functions before writing aggregate declarations.
A layout first seen in a body may appear later in a signature.
Propagate visibility from signatures to their field and element types, then write children before parents.
Keep body-only records and aliases private.
Test both single-export and whole-module recovery.
See the [record fixtures](../../../../../tests/gc-recovery.mjs) for object identity across modules, null receivers and deep dependencies.

Local functions can take records and arrays of records as parameters and return one such value.
A function import, indirect table call or native result list can use a [structural layout](../wasm-interop/callbacks.md) for a direct record or declared array slot.
Every member of its recursion group and each parent group must meet the [structural storage rules](../types/subtyping.md).
The reader marks the complete layout `:wasm/structural` and preserves field packing, parent links and member positions.
Equivalent groups can share declarations, but equal-looking siblings remain distinct.
A record field or array element can hold an [abstract GC reference](../types/subtyping.md) with either nullability.
For example, the reader recovers `(field anyref)` as an immutable field of type `(Nullable any/T)`.
An immutable record field can reference its own record, any sibling record or a record in an earlier eligible group.
Check all members together and preserve the target position, exactness and nullability of each link.
For example, an open stack record can have a nullable link to itself and subtypes can extend it with extra fields.
An immutable record field can also reference a standalone final array.
For array fields, accept scalar numeric and vector elements of either mutability, packed bytes of either mutability and immutable packed 16-bit units.
Check the [whole group](../wasm-interop/callbacks.md) before interpreting an i32 array so a boolean or unit marker cannot disappear.
Recovery preserves the field's nullability and exactness and the array's mutability.
An operation table can hold anonymous native callbacks with numeric or abstract GC arguments and results.
When a cast requires the table, the reader marks its nested records and their parents structural before emitting any declarations.
Writable fields, unsupported field types and callback siblings other than unused [compact markers](../types/recursion.md#compact-identity-markers) prevent conversion for the whole group.
[Descriptor groups](descriptors.md) still require numeric fields.
A declared array retains its element type, packed width and read-only operations.
For example, an open immutable byte array becomes `(array/type Bytes immutable-byte-array/T :wasm/open :wasm/structural)`.
An open `(array eqref)` uses `(immutable-array/T (Nullable eq/T))` as its storage.
A standalone final array can still use an ordinary array alias.
Using a record or declared array directly does not give it a package identity inside a separate array or callback.
A dynamic downcast to a record or declared array can use a checked immutable layout.
A closed module can also recover certain [private record casts](groups.md#private-record-casts).
Reject unsupported signatures and dynamic targets, including arrays nested around records and arrays of callbacks whose signatures mention records.
Ordinary arrays, packed bytes and supported callback arrays can still cross these boundaries.
Reuse the canonical layout index for `ref.test`, `ref.cast` and the stack value after a cast.
Test both directions by linking original and rebuilt providers and consumers.
Vary the type order across the boundary and isolate mismatches in each result of a two-result import.

A mutable i8 array recovers as `byte-array/T` and a mutable i16 array as `u16-array/T`.
Immutable i8 and i16 arrays use `immutable-byte-array/T` and `immutable-u16-array/T` respectively.
Include width and mutability in the layout key even though all packed slots use i32 operands.
Recover `array.get_s` as `get-signed` and `array.get_u` as `get` in the corresponding namespace.
Reject plain reads on packed slots, packed reads on unpacked slots and copies across widths.
Check truncation and both extensions on the same allocation.

Arrays of `funcref`, `non-null-funcref` and [typed callbacks](callbacks.md) support `array.new_elem`.
Only mutable arrays support `array.init_elem`.
Preserve segment nullability explicitly when emitting `passive-elements`.
An empty segment or a nullable segment that happens to contain only functions loses that information if the element type is inferred.
Test shared segment drops, a widening copy and a rejected zero-length narrowing copy.
Arrays with non-nullable elements cannot use `array.new_default`.

For typed passive segments, check each named function and typed null against the declared signature.
Transfers can widen entries to nullable slots or erase a callback signature.
They cannot change the parameter or result types of a typed slot.
Check these constraints even for an empty transfer.
The [execution fixtures](../../../../../tests/gc-recovery.mjs) call a recovered entry through `call_ref` and check the trap on a null entry.

For `array.new_data` and `array.init_data`, the source offset counts bytes and the length counts elements.
Include both instructions in the data-count check alongside `memory.init` and `data.drop`.
Test a nonzero segment index and unaligned offsets.
See [numeric array fixtures](../../../../../tests/gc-recovery.mjs) for a 16-byte load at the last valid offset, a one-byte shortage and reads after dropping the segment.

Run `tests/run-wasm.sh gc-recovery` for identity, evaluation order, null traps and reads across writes.
Compare selected exports and whole-module recovery when testing duplicate type indices.
A selected export can choose a different canonical index for the same layout.
Use `./dx recover FILE` without an export filter to see whole-module diagnostics.

When decoding prefixed instructions, advance past the entire subopcode before reading operands.
Test a collision with a primary opcode, such as `0xfb 0x0a` (`array.new_elem`) followed by `0x0a` (`throw_ref`) after both indices.
Run `tests/run-wasm.sh wasm-bodies` for independent assembler fixtures and truncation checks.

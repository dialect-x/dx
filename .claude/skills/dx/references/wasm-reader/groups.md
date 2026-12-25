# Function groups, records and private casts

[Documentation](../../../../../docs/index.md) · [Reading and recovering Wasm](../wasm-reader.md) · [Glossary](../../../../../docs/glossary.md)

The reader preserves an ordered group of function types with one `fn/type` declaration per slot and a single `wasm/rec` for groups with multiple members.
Selecting one function retains all the type declarations in its group.
An unsupported sibling makes recovery fail even when the selected function has a simple signature.
A member can take or return a function from an earlier group or from any position in its own group.
References within a group preserve the target slot and nullability.

An open function uses `:wasm/open`.
A derived function names an earlier open parent with `:wasm/parent`, including a parent in the same group.
A parent in another group stays distinct from a sibling with the same signature.
A child can accept a wider input or return a narrower result along a declared record, array or callback parent chain.
The reader checks nullability in the same direction as each type.
An earlier export can introduce an equivalent parent at a different index without changing which child signatures are valid.
Calling a null child reference through a parent signature still traps.

Here the parent takes a later sibling and the child accepts any non-null function.

```dx
(fn/type/private Use (FnRef Reader i32/T) :wasm/open)
(fn/type/private Ignore (FnRef non-null-funcref i32/T) :wasm/parent Use)
(fn/type/private Reader (FnRef i32/T))
(wasm/rec [Use Ignore Reader])

(fn/private read [] i32/T :wasm/type Reader 7)
(fn/private ignore [(f non-null-funcref)] i32/T :wasm/type Ignore 42)

(test "a grouped child accepts a call through its parent"
  (let use (as Use (ref/func ignore))
    (= (apply use (ref/func read)) 42)))
```

A callback can take or return itself directly or through other callbacks in the group.
A reference back to an active signature closes that path without expanding the signature again.
A [recursive singleton](../../../../../tests/wasm-recovery.test.dx) has its own declaration even when a separate function has the same visible parameter and result slots.
Parent indices must still decrease at every step.
The callback depth and size limits include both signature expansion and parent checks.
Each use of a cached group counts its full expansion size and adds its nesting depth to the surrounding signature.
For imports, indirect calls and dynamic casts to named callbacks, the reader checks every sibling and inherited signature for types that require a package identity.

Equivalent groups share declarations by position.
Two slots within one group stay distinct even if their parameters and results match.
The [callback tests](../../../../../tests/wasm/callback-entry-recovery/sibling.sh) link exports recovered together and separately, reject swapped providers and invoke the chosen type through both a function reference and a table.

## Functions with records and arrays

A function can share a recursion group with records and arrays in any order.
The reader preserves the complete group when parameters, results, fields and array elements use numbers, vectors or supported abstract references.
Fields and array elements can also use packed storage.
A function parent must precede its child in the same group.
A record or array can also extend a type from an earlier group.

Function parameters and results, record fields and array elements can refer to any function, record or array in the same group.
For example, a record can hold a callback that takes the record and returns an array of those records.
A reference to any of these siblings can be exact.
Compare each reference by relative position, nullability and exactness so equivalent groups at different offsets reuse their declarations.
While checking inherited fields, compare sibling links by position.
Looking up the group’s canonical identity at that point would restart its own validation.
An immutable field can narrow its callback type to a declared child while a mutable field must keep its exact type.

A parameter, result, field or element can also refer to a record or array from an earlier group.
The reader resolves these groups before comparing positions in the current one.
A reference beyond the group or to a function from another group prevents recovery through this path.
The separate rules for [records with recursive callbacks](recursive-callbacks.md#records-with-recursive-callbacks) describe when a visitor can use an inline signature.
A function import can still require an unavailable nominal type if a sibling signature mentions a record or declared array.

The reader normally names each member and lists the names in binary order in a single `wasm/rec`.
Even an unused packed field affects whether another module can import a selected function.
The [linking tests](../../../../../tests/wasm/callback-group-recovery/mixed.sh) change the field width, swap a record and an array or switch a callback to a same-shaped sibling and check that each incompatible import fails.

If a cast or a direct external signature requires structural identity, the reader can preserve one trailing [compact identity marker](../types/recursion.md#compact-identity-markers).
An example is a module that uses `option/T` internally and exports only scalar functions.
The reader checks all retained uses before emitting the marker.
A reference to that callback through an equivalent group also prevents the conversion.
When a structural layout is unnecessary, an eligible trailing signature reached through its records keeps its named declaration immediately after those records.
The order inside `wasm/rec` stays the same in both cases.

A shared nominal marker references a graph of earlier singleton function types.
The reader checks the marker shape and the earlier references before emitting the helper declarations.
The recovered `fn/type` signatures name the helpers instead of inlining the same argument at every use.
The order of the helpers can change on rebuild while retaining the type identity at the exported boundary.
Ordinary callback signatures keep their own depth and size limits.

## Private record casts

An internal cast can require a record identity even when the record cannot use `:wasm/structural`.
For example, the result of `path/extension` contains a string stored in an array of writable 16-bit units.
The reader can recover that cast with private nominal records when the module exchanges only numbers, canonical text, byte arrays and optional exported linear memory.

Check all imports and exports before choosing this fallback, even for a single requested export.
Allow only ordinary function imports.
For imported and exported functions, accept numeric slots and nullable or non-null references to final mutable 8-bit or 16-bit arrays in their own groups without supertypes or descriptors.
When testing this boundary, keep a private cast that requires a nominal record and vary a separate parameter.
A record with an immutable byte-array field can qualify for structural recovery and bypass the private path.
Reject tables, element segments, tags, descriptors and continuations.
Private globals can hold only immutable bindings to allocated packed arrays, including pooled strings.

Each record group must end with one or more unused compact marker functions.
The compiler splits a long nominal identity into 32-byte chunks, as in the result type of `leb128/read-u32`.
The reader compares every chunk in order when deciding which records share an identity.
A tag-only enum such as `utf16/Order` places its case count immediately before those markers.
Its sole record must be an open root with one immutable i32 field.
A parameterless function encodes the positive case count as base-four digits in its numeric results.
A retained use of the count or any marker as a callback blocks this path, including uses through an equivalent group.
Regular functions have singleton types.

Private records can have writable i32, i64, f32 and f64 fields.
A child keeps the type and mutability of each inherited writable field so a write through one alias remains visible through another.
An ordinary writable reference can hold a record from an earlier recursion group, as in the replaceable phase of a Base64 decoder.
A writable reference can also hold a standalone final array of mutable bytes, as in a UTF-8 decoder that replaces its pending bytes.
A vector that accumulates gzip members can replace its storage of byte arrays.
This outer array must also be a standalone final type and its mutable elements must be non-null references to an earlier standalone final array of mutable bytes.
Each of these writable fields can itself be nullable.
Packed fields, vectors of numeric lanes and references to records in the same group must be immutable.
References to arrays outside the byte and record cases must also be immutable.
An immutable field can also hold an ordinary reference to an earlier record or a standalone final array.
For private recovery the target can be an earlier sibling in the same group.
For example, a link with a writable counter can point back to the preceding list root.
Self and forward references require a [structural group](recursive-data.md) for these casts.

Numeric arrays use packed bytes, packed 16-bit units or one of the four scalar numeric types.
Preserve the array's own mutability because the original module controls every access.
For example, a bitset can update its i32 words through an immutable field.
The bitset's separate writable counter still requires private recovery.
A record containing only the words can use a [structural field](recursive-data.md) even across imports.

Arrays of references also qualify in two cases.
Besides the byte arrays above, a standalone final array can hold non-null mutable slots of an earlier final record with no parent.
For example, `wasm/code-bodies` fills such an array with the offset and length of each body.
The record group still needs compact markers and must pass the same field checks.
A writable field can hold this array, including through a nullable reference.
For example, `directory/decode-page` grows a vector of directory entries by replacing its backing array.
Aliases to the vector see the new array while aliases to the old array keep their original slots.

The reader puts the canonical records in a `recovered-layout` namespace and gives their private aliases the names used by the function bodies.
Equivalent groups share declarations, equal-looking siblings stay distinct and parent links retain their direction.
This preserves the cast results and traps observable inside the closed module.
The rebuilt type section can differ and the fresh identities have no linking guarantee outside that module.

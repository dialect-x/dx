# Trait and projection checks

[Specification](../../spec.md) · [Traits and generics](index.md#traits-and-generics) · [Glossary](../glossary.md)

The [trait checker](../../compiler/trait.dx) checks explicit and inferred function arguments and generic function references against declared bounds.
Each bound retains the type parameter and trait declaration identities.
The checker follows `:extends` in the declaring namespace and accepts evidence from the caller’s bounds or matching implementations.

Within one checking pass, repeated calls with the same trait and concrete receiver can reuse a successful implementation check.
The [symbol index](../../compiler/symbol.dx) compares the trait declaration and the complete receiver type after looking up a possible match by hash.
Only named and builtin types with at most one level of concrete arguments qualify.
Type variables, projections, native callback identities and callback permissions require fresh checks.
Calls with associated type constraints always check them against their own arguments.
The checker bypasses reuse during projection resolution, reference recording and cursor queries.
Each new pass starts with an empty cache.

[Receiver lookup](../../compiler/symbol.dx) also keeps a bounded list of possible implementations for each recently used trait and outer type.
The slot depends on source offsets or a builtin name, so the checker confirms declaration identities or builtin names before using it.
These lists preserve declaration order and can survive another pass over the same symbol table.
A fresh symbol table starts with empty lists even when it shares unchanged declarations with a previous revision.

The checker can reuse a successfully resolved receiver pattern within one pass.
It resolves the pattern again during projection resolution, reference recording and cursor queries.
Each call still matches its own type arguments, including repeated parameters and fixed parts of the pattern.

A generic bound such as `(C (Cursor (Item A)))` can constrain a direct or inherited associated type.
The checker attaches the equality to the trait that declares the item.
A known receiver supplies evidence for earlier type variables and holes in written arguments.
If an independent value appears first, the subsequent receiver must satisfy the resulting equality.
If the receiver appears first, its item constrains the later value, including when labels reverse the parameter order.
The checker also uses the expected result to guide callback inputs and compares the final specialization with the receiver’s definition.
A generic caller can forward evidence from a constraint on its own receiver.
The checker diagnoses duplicate associated declarations, missing or repeated definitions and unknown or conflicting constraints.

A [projection](../../tests/projections.test.dx) such as `(type/of Read Item T)` keeps the declaring trait and receiver binder until the item is known.
A fixed equality supplies the item immediately, including when a generic function forwards its receiver to another function.
A concrete projection checks the implementation’s bounds before resolving the member in its defining namespace.
The receiver determines the item, while an item alone cannot identify the receiver.
The checker visits later bounds first so that a chain of equalities can supply earlier parameters.
An earlier callback can wait for a later receiver without changing the order of evaluation.

A `method` call can use a declared or inherited trait member with a `Self` receiver and associated types in subsequent parameters or the result.
A `method/static` call selects a declared or inherited static method using a written type, a bounded type parameter or `_` inferred from the expected result.
The type selects the implementation without occupying an argument slot.
The checker distinguishes the two call forms even when a static method takes no arguments.
For [inherited methods](../../tests/default-method.test.dx), the most specific declaration determines which implementation supplies the method.
Unrelated declarations of the same name are ambiguous.
The checker validates a method’s default function against an abstract receiver even if the implementation overrides it.
An omitted receiver or [static method](../../tests/static-methods.test.dx) specializes the declaring trait’s helper at the entire concrete receiver type.
[Generic methods](../../tests/generic-methods.test.dx) infer their own type arguments after the receiver and check their bounds independently.
A [default method](../../tests/transfer.test.dx) can use a parent’s associated type in a method parameter’s bound.
The [UTF-8 stream](../../std/utf8.dx) supplies the result of `iter/Cursor.next`.
The [map implementation of Lookup](../../std/lookup.dx) uses separate key and value types.
The [program checker](../../compiler/program.test.dx) checks trait declarations even when no implementation or call uses them.
It resolves method signatures against an abstract `Self` and checks receivers, duplicate names and inheritance cycles.
A direct associated type shadows inherited names.
Two distinct inherited declarations with the same name conflict only at an unqualified use.
A diamond that reaches one declaration twice is unambiguous.

The checker rejects unknown traits, unknown or repeated method labels and missing target functions.
The standalone compiler checks target signatures at the implementation using the receiver, associated types and method parameters.
A signature mismatch points to the written target name.
When an implementation or default function adds a trait bound, the diagnostic names the method’s declared type parameter and the extra trait.
Renaming a parameter in the implementation leaves the declaration’s name in the message.
An implementation that adds an associated type constraint points to the method label and names the extra constraint.
The standalone checker verifies each parent on the full receiver even for an unused implementation.
Parent implementations can appear later.
Only bounds on receiver parameters can establish a parent requirement.
A closed type alias selects only its underlying specialization.
The emitter selects a unique explicit implementation and checks its specialized signature before calling it.
A structured receiver such as `(array/T (array/T A))` binds variables in first occurrence order as declared by `:params`.
Fixed components and repeated variables must agree with the entire receiver after substitution.
The implementation function takes receiver variables before method variables and cannot strengthen the method’s bounds.
The standalone compiler [checks overlap](../../compiler/overlap.dx) once per implemented trait in the local graph.
It compares explicit receivers after alias expansion and keeps type parameters distinct by declaration.
A shared receiver must satisfy every position with one finite substitution.
A scalar result parameter cannot stand for an empty or multiple-result vector.
The [overlap tests](../../compiler/overlap.test.dx) exercise both declaration orders and distinguish nominal types across namespaces.

The [derivation checker](../../compiler/derive.dx) resolves standard `Eq`, `Hash`, `Ord`, `text/Display`, `enum/Values`, `default/T`, `json/Encode` and `json/Decode` in the declaring namespace on demand.
Deriving `hash/Hash` or `order/Ord` requires `equal/Eq` on the same receiver even when no caller uses the implementation.
Equality may be handwritten or derived in either order.
A single specialization cannot satisfy a requirement for every instantiation.
Each derived implementation tracks distinct pairs of type parameter and required trait.
Requirements propagate through fields and payloads until recursive declarations stop adding pairs.
The checker records which declarations use each generic declaration and revisits those callers when a new pair appears.
Each pass visits pending declarations in discovery order and leaves newly discovered declarations for the next pass.
That order determines which error appears first.

A successful declaration check establishes evidence for a closed receiver after checking for overlapping implementations.
A later bound or method on the same receiver can reuse that evidence in the same pass.
Method lookup still checks for an explicit implementation first.
Generic declarations with unresolved parameters, active projections and editor queries that collect source positions require fresh checks.
The [diagnostic tests](../../tests/commands/derived-traits.sh) cover recursive payloads, reordered aliases, repeated fields, independent missing bounds and bounded output for deeply nested applications.
A container can require a different trait than the one being derived, as when equality on a set requires hashing for its elements.
Run `tests/commands.sh --compiler "$(node tools/local-compiler.mjs)" derived-traits` to check executable cases and rejection diagnostics.
Phantom parameters need no bound.
Mutable fields preclude derived hashing and ordering.
Derived `enum/Values` requires a payload-free enum and returns a fresh array in declaration order.

Derived `default/T` follows only required fields when computing bounds.
After the bounds stabilize, the checker rejects cycles of eager default construction.
The emitter uses the same initializers as ordinary record construction for omitted fields and calls the static trait method for each remaining field.

The emitter generates equality, hashing and ordering for records and enums, including recursive payloads.
[Derived ordering](../../tests/enum-hash.test.dx) compares cases in declaration order and fields from left to right.
It returns the first non-equal comparison result and skips the remaining fields.
The defaults for `order/min` and `order/max` preserve the left object on ties.
It compares tags before reading payloads and stops at the first unequal field.
Hashing starts at the variant tag or zero for a record and combines field hashes in declaration order with a multiplier of 31.
For a derived JSON record decoder the checker builds ordinary calls to `json/decode-field` in declaration order.
The first failed field stops construction and keeps its path in the diagnostic.
An empty record still requires a JSON object.

A recursive record can contain an array of itself because element bounds participate in the same derivation pass.
[Derived display](../../tests/derived-display.test.dx) reads each field just before formatting its value in declaration order.
Enum cases without payloads render as their name and other cases render as a parenthesized name followed by their payloads.
The work queue keeps display, encoding and decoding distinct for each concrete receiver.
The [method generator](../../compiler/derive-form.dx) encodes records in field order and uses the declaring namespace to access opaque fields.
Enums with no payloads decode from strings.
Mixed enums check the tag and arity before decoding payloads at their original array indices.
A case without payloads encodes as a string and a case with payloads encodes as an array starting with its name.

[Trait views](../../compiler/view.dx) lower to records of closures before ordinary type checking.
The pack function binds the receiver once and all its methods capture that same value.
Generated implementations cover the declared trait and each distinct ancestor.
The declaring trait determines which names denote associated types.
Fresh parameters prevent closed method types from being captured by a view parameter of the same name.
The [view tests](../../tests/trait-views.test.dx) exercise fixed and generic bounds, callbacks, private views and diamond inheritance.

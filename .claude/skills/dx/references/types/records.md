# Records and derived operations

[Documentation](../../../../../docs/index.md) · [Types, patterns and polymorphism](../types.md) · [Glossary](../../../../../docs/glossary.md)

Declare a record with `struct` and construct it with `new`.
See [record subtypes](subtyping.md) for inherited fields and [field access](fields.md) for reading, updating and matching records.

In a named `new`, a missing required field points to the opening brace.
Fields with defaults and optional fields can be omitted.
Supplying a field twice in `new` or `with` points to the second label, including the colon in shorthand such as `:item`.
These diagnostics and unknown-field errors use the import names visible in the file containing the expression.

An unknown label can include a [spelling suggestion](../commands/check.md) from the receiver’s visible fields.
For a record with mutable `count` and immutable `court`, `(get box coust)` is ambiguous.
Writing `(set box coust 1)` suggests `count` because only that field is mutable.
Named `new`, `with` and record patterns exclude fields already present in the same braces, including labels written after the typo.
Opaque records outside their defining namespace reveal no field names.

For a field type mismatch, the diagnostic names the field and shows the expected and actual types.
It points to the label in a named construction or the argument in a positional construction.
For `(note (option/T i32/T) :optional)`, `(new Row {note 3})` takes the payload and wraps it.
A copy such as `(with row {note (variant option/T Some 3)})` replaces the stored option directly.
A type error inside the value expression can have a more precise location, such as a mismatched branch of an `if`.

Each field name must be unique within its record.
If a field is declared twice, the compiler points to the second name, including when that declaration starts with `mut`.

Construct by field name with `(new Point {y 4 x 3})` or by position with `(new Point 3 4)`.
Named construction requires every field without `:default` or `:optional` exactly once, including mutable fields.
Values run from left to right in written order.
Each receives its declared field type as context, and generic constructors can infer type arguments across fields.
Write `(new {y 4 x 3})` when the expected type identifies the record, for example as a function result or argument.
An explicit exact annotation can also identify the record, as in `(as (:wasm/exact Point) (new {x 3 y 4}))`.
A concrete sibling can supply the record type in an unannotated `if`, `match` or `select`.
For example, `(if flag (new {x 1}) existing)` takes its record type from `existing`.
Generic call arguments and record fields may likewise supply the type for an earlier constructor.
Expressions still evaluate in written order.
For a parameter declared as `(Box A)`, `(new {value 42})` infers `A` as `i32/T` from the field.
A generic type alias may supply the record owner.
Nested record arguments work the same way.
For example, `(Box (Row A))` supplies both record types for `(new {value (new {item 42})})`.
Type arguments absent from fields need another source, such as a concrete argument in the parameter annotation or a later call argument.
An argument to a function taking `(Box A)` can use `(if flag (new {value 1}) (new {value 2}))`.
The parameter supplies the record owner and both branches constrain `A`.
This also works with `match`, `select` and a branch ending in `let` or `do`.
For parameters `(token (Token A Tag))` and `(tag Tag)`, a conditional constructing the token may infer `A` from its fields and `Tag` from the separate argument in either order.
The same applies to record constructor fields.
An unconstrained phantom still produces an inference error.
A standalone constructor needs its type name.
An empty record accepts `(new Empty {})`.
The same ownership rules apply to both forms.

In a command, `(get (new Point {y 4 x 3}) x)` can return 3 without allocating a point.
All field values are still type-checked.
Initializers with effects run in written order, and a trap or early return stops later work.
A packed field read still keeps only the low 8 or 16 bits and returns an unsigned value.

A named pattern directly on a fresh record can bind its fields without allocating the record.
This applies to positional and named `new` expressions and to the copy produced by `with`.
The constructor still evaluates each initializer in written order, even for omitted fields and `_`.
A pattern such as `{item {:amount} :flags}` can also skip the inner allocation when the initializer constructs `item` directly with `new`.
When `item` refers to a shared record, the pattern reads `amount` after all initializers have run.
Packed bindings retain the low 8 or 16 bits just like `get`.

```dx
(struct Sample [(value i32/T) (flags i32/T :packed 8)])

(test "a fresh record binding preserves packed storage"
  (let {flags bits :value} (new Sample 40 258)
    (= (+ value bits) 42)))
```

`(with base {label replacement ...})` returns a fresh record of the base’s type.
Use `(with base {})` for a shallow copy.
The base runs once.
Inherited fields retain their values from before the first replacement, including references to nested objects.
Replacements run left to right and each receives its field’s expected type.
Either immutable or mutable fields can be replaced.
Only the owner can copy an opaque record.

In an unannotated `if`, `match` or `select`, a sibling can supply a record type parameter that its fields leave undetermined.
Given `(struct (Tagged V Tag) [(value V)])` and an `existing` value of type `(Tagged i32/T bool/T)`, the expression `(if flag (new Tagged 1) existing)` infers that same type.
Both the field type and the phantom tag must agree across branches.

The self-hosted compiler supports [derived record defaults](../standard-library/defaults.md#derived-record-defaults) with `:derive [default/T]`.
Ordinary `new` calls still require every field without `:default` or `:optional`.

Records can derive [JSON encoding](../standard-library/json.md#typed-json-encoding) and [decoding](../standard-library/decoding.md) independently or together with `:derive [json/Encode json/Decode]`.
Use [`:json/optional`](../standard-library/decoding.md#optional-json-properties) after any constructor modifier to omit an absent option on the wire and accept a missing key.
Missing implementations point at the field type and report the bounds required by its containers.
For [enums](../standard-library/decoding.md#json-for-enums), a bare constructor becomes its exact name as a JSON string.
A constructor with fields becomes an array containing its name followed by the encoded fields.
Only payload types need the derived trait.

Records and enums can [derive display](../standard-library/unicode.md#derived-display) independently of equality or alongside it with `:derive [text/Display equal/Eq]`.

A record can derive equality.
In a file containing `(import std/equal :as e)`, write `(struct Row [(mut ready bool/T) (label text/T)] :derive [e/Eq])`.
Use `(e/same a b)` at the call site.
The compiler requires an `equal/Eq` implementation for every field and identifies the record and field when evidence is missing.
A handwritten implementation for the same record conflicts with the derived one.

A missing implementation for a derived field points to its written type, including in an imported module.
For an applied type, the location is the head of the annotation.
A nested failure names the missing trait and type, then lists the requirements leading back to that field.
An enum diagnostic identifies the constructor and the one-based payload index, such as `Pair[2]`.
If a trait name in `:derive` is unsupported, the compiler points to that name within the list.

The self-hosted checker shows the field that introduced each inferred bound.
For example, an index containing a map can require hashing even when the outer call only asks for a default.

```text
'd/value' requires Key to implement h/Hash
  required by d/T for (m/T Key i32/T)
  required by d/T for (store/Index Key i32/T) (field entries)
  required by d/T for (store/Catalog i32/T Key) (field index)
```

Read from the last line upward to follow `Catalog.index` through `Index.entries` to the map.
The names use the caller’s imports, so `h/Hash` is the trait from `std/hash` imported as `h` here.
An omission marker limits long explanations while keeping the missing trait and the outer record visible.

The self-hosted compiler infers each trait required by each generic parameter independently.
For example, deriving `equal/Eq` on a record containing `(set/T A)` requires `hash/Hash` on `A` because set membership uses hashing.
A second derived trait can impose different bounds on the same parameter.
See [derived record defaults](../standard-library/defaults.md#derived-record-defaults) for an example with two parameters.

For generic records, the compiler infers bounds from the selected equality implementations of the fields.
In `(struct (Tagged Value Tag) [(value Value)] :derive [e/Eq])`, only `Value` needs `e/Eq`.
An alias preserves these requirements.
A field whose equality implementation requires ordering passes that ordering bound on to the corresponding parameter.
Requirements propagate across recursive and forward record declarations.
A concrete field with missing evidence is an error even in an unused generic record.

The generated method compares left and right field values in declaration order.
It stops at the first unequal pair, uses custom equality when a field defines it and returns true for empty records.
Mutable fields are read at comparison time.
Private and opaque records can derive equality inside their defining module.
Recursive comparisons follow the fields and may diverge on cyclic values.

To derive ordering for an immutable record, import `std/order` and `std/equal` and write, for example, `(struct Version [(major i32/T) (minor i32/T)] :derive [equal/Eq order/Ord])`.
Each field supplies its own `order/Ord` implementation.
Comparison visits fields from left to right, stops on `Less` or `Greater` and returns `Equal` for an empty record.
Field types determine bounds on generic parameters.
A handwritten `equal/Eq` implementation also satisfies the parent requirement.
The standard `pair/T` derives this ordering.

Use `:derive [equal/Eq hash/Hash]` on a record with immutable fields.
Each trait must be imported by the declaring module and either order is valid.
To provide handwritten equality, derive `hash/Hash` alone and supply the `equal/Eq` implementation separately.
Equal values must have equal hashes.
A map key’s hash and equality must stay stable while the key is stored, including when its fields reference other objects.

The derived hash starts at zero and combines each field’s hash as `acc * 31 + fieldHash` with wrapping i32 arithmetic.
Empty records hash to zero.
A generic record inherits the hashing bounds required by its field types.
A mutable field prevents derivation.

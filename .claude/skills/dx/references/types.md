# Types, patterns and polymorphism

In a type alias target or function signature, supply the declared number of arguments to each alias.
The compiler checks generic signatures before specialization.
A bare type parameter can shadow an alias of the same name.
An error points to the use-site name, including its local import prefix, and reports the expected and supplied counts.
Write a zero-parameter alias as a bare name.
An alias resolves names in its defining namespace and preserves the identity and visibility of the underlying type.
Following a chain of aliases does not grant access to a private declaration or expose an opaque record's constructor.
For a cycle such as `Start → A → B → A`, the diagnostic points to the last `A` and lists only `A -> B -> A`.

## Module-backed types

Use `i32/T`, `i64/T`, `f32/T`, `f64/T`, `v128/T`, `i31/T`, `eq/T`, `bool/T`, `unit/T`, `text/T` and `byte-array/T` directly in annotations.
An array takes one element type, as in `(array/T text/T)`.
In a file with `(import std/i64 :as n)`, `n/T` names the type and `n/*` multiplies two values of that type.
The same alias applies to built-in operations and ordinary library functions.
For example, `(import std/byte-array :as bytes)` gives you `bytes/T`, `bytes/get` and `bytes/maybe-get`.
With `(import std/array :as a)` and `(import std/text :as s)`, write `(a/T s/T)` for an array of strings.
Generated WAT uses WebAssembly’s native type names.

## Explicit WasmGC recursion groups

Use `wasm/rec` when an external module expects several records, declared arrays, native function types or continuations in one recursion group even though their types do not form a cycle.
Wasm includes the entire ordered group in each member's type identity.

```dx
(struct Detail [(value i64/T)])
(struct Header [(count i32/T)])
(wasm/rec [Header Detail])

; Creates the first member of the external group.
(fn make [] Header (new Header 42))
```

The list determines binary order independently of declaration order and first use.
Reaching `Header` keeps `Detail` in the emitted group even if the selected function never constructs one.
An entirely unused group can still be omitted.

List at least two distinct local declarations of concrete records, arrays, native function types or continuations.
Each declaration can belong to only one explicit group.
Place parents before children and include every member of a recursive cycle.
Keep ordinary declarations ungrouped when automatic grouping already matches the intended layout.

### Compact identity markers

An external recursion group can end with a function type that serves only to distinguish otherwise identical layouts.
For example, the [Wasm reader](wasm-reader.md#functions-with-records-and-arrays) can recover a private enum in a scalar module as these records.

```dx
(struct State [(tag i32/T)] :wasm/open :wasm/structural)
(struct Missing [(tag i32/T)] :wasm/parent State :wasm/structural)
(struct Found [(tag i32/T) (n i32/T)] :wasm/parent State :wasm/structural)
(wasm/rec [State Missing Found (FnRef f64/T i64/T [])])
```

The last slot is anonymous.
It contributes to every record’s runtime identity without declaring a callback or changing the identity of a standalone `FnRef`.
Only groups of at least two structural records without descriptors can have this slot.
The signature takes 2 to 17 parameters of type `i32/T`, `i64/T`, `f32/T` or `f64/T`.
It starts with `f64/T`, ends with a parameter other than `i32/T` and has zero native results written as `[]`.
Parameter counts divisible by four are reserved to keep full package markers distinct.
Emitting the group preserves full markers for nominal declarations in the same module.

### Custom descriptors

Use `:wasm/descriptor Info` after a record’s fields to name the record that carries its runtime metadata.
Place `Info` later in the same explicit `wasm/rec` group.
The compiler writes both the Wasm `descriptor` clause on the first type and the matching `describes` clause on the second.

```dx
(struct Row [(value i32/T)] :wasm/descriptor Info :wasm/structural)
(struct Info [(tag i32/T)] :wasm/structural)
(wasm/rec [Row Info])

; Constructs a row with fresh metadata.
(fn make [(value i32/T) (tag i32/T)] Row
  (new Row value :wasm/descriptor (new Info tag)))

; Reads the metadata of a locally constructed or imported row.
(fn row-tag [(row Row)] i32/T (get (ref/descriptor Row row) tag))
```

Both types must be concrete records.
They must be either both final or both open.
One descriptor can describe only one record, but it can have its own descriptor later in the group.
The order rules out a cycle.
Use `:wasm/structural` after the descriptor name when the external layout has no dX package markers.
The usual [structural layout rules](#records) still apply to every member.

The descriptor links contribute to the identity of the entire recursion group.
The [linking checks](../../../../tests/commands/proposals.sh) use an external constructor and reject the same fields without the links.
Use an engine that supports Wasm custom descriptors for execution.

End each `new` for a described record with `:wasm/descriptor` and a descriptor value.
The fields run in source order before the descriptor, including named fields such as `(new Row {value 42} :wasm/descriptor (new Info 7))`.
The result refers to that same descriptor object.
A fresh allocation supplies its exact type directly.
For a parameter or stored value, use `(:wasm/exact Info)` or `(Nullable (:wasm/exact Info))`.
A null descriptor traps even if the program ignores the result.
In a global initializer the trap occurs during instantiation.
Use an explicit constructor to make a copy because `with` does not supply a descriptor.

To extend a described record, extend its descriptor at the same time.
The immediate parents must themselves form a descriptor pair.
Place `:wasm/descriptor` after any `:wasm/open` and `:wasm/parent` options and before `:wasm/structural`.

```dx
(struct Base [(n i32/T)] :wasm/open :wasm/descriptor Meta :wasm/structural)
(struct Meta [(id i32/T)] :wasm/open :wasm/structural)
(wasm/rec [Base Meta])
(struct Child [(n i32/T) (extra i32/T)] :wasm/parent Base :wasm/descriptor Tag :wasm/structural)
(struct Tag [(id i32/T)] :wasm/parent Meta :wasm/structural)
(wasm/rec [Child Tag])

; Supplies an exact descriptor to a client that allocates a child.
(fn child-tag [(id i32/T)] (:wasm/exact Tag)
  (as (:wasm/exact Tag) (new Tag id)))
```

The Wasm instruction `struct.new_desc` requires an [exact descriptor](wasm-interop.md#exact-record-and-array-references) even when `Tag` is final.
Use `as` on the fresh allocation to retain that type at the function boundary.

The pairs can also share a single group such as `(wasm/rec [Base Child Meta Tag])`.
Each parent must come before its child and each record must come before its descriptor.
A child cannot introduce or drop either role.

Use `(ref/descriptor Base value)` to read the descriptor of a `Base` or one of its children.
The result is the original descriptor object, viewed as the descriptor type declared by `Base`.
The operand can be nullable.
Reading a null reference traps even if you discard the result.

```dx
; Reads the metadata of a child through the parent declaration.
(fn metadata-of [(value Child)] Meta
  (ref/descriptor Base value))

; Preserves the exact child descriptor.
(fn child-info [(value (Nullable (:wasm/exact Child)))] (:wasm/exact Tag)
  (ref/descriptor Child value))
```

Only an exact reference to the selected record or the bottom heap type `none/T` yields an exact descriptor.
Reading an exact child through `Base` yields an ordinary `Meta`.
Use the ordinary record type as the first argument even if the operand is nullable or exact.
The [callback effect restrictions](language.md#host-access-bounds) also apply to fields reached through a descriptor chain.

To compare a record with a particular descriptor, end `ref/test` or `ref/cast` with `:wasm/descriptor` and the descriptor expression.
Both operations evaluate the source first and then the descriptor.
On a mismatch, the test returns false and the cast traps.
A successful cast returns the original reference.
Two descriptors with identical fields are distinct if they come from different allocations.

```dx
; Checks for the same metadata object through the parent type.
(fn matches [(value (Nullable any/T)) (info Meta)] bool/T
  (ref/test Base value :wasm/descriptor info))

; Accepts a child through its parent when the supplied metadata is the same object.
(fn check-parent [(value any/T) (info Meta)] Base
  (ref/cast Base value :wasm/descriptor info))

; Preserves null and requires the exact child descriptor for a non-null value.
(fn check-child [(value (Nullable any/T)) (info (:wasm/exact Tag))] (Nullable (:wasm/exact Child))
  (ref/cast :wasm/exact (Nullable Child) value :wasm/descriptor info))
```

An ordinary target accepts the descriptor of the named record or a subtype.
An [exact target](wasm-interop.md#exact-record-and-array-references) requires its own exact descriptor.
A null source matches only a nullable target.
In that case the test returns true and the cast returns null.
A null descriptor always traps, even when the source is null or the result is discarded.

### Named native callbacks

Use `fn/type` or `fn/type/private` when a native callback needs a specific position in a recursion group.
The declaration takes a name and a concrete `FnRef` signature.
A group can consist entirely of functions.
For example, two members of `(wasm/rec [First Second])` have distinct Wasm types even if both declare `(FnRef i32/T)`.

```dx
(fn/type Read (FnRef (Nullable extern/T)))
(struct Source [(read Read)])
(wasm/rec [Source Read])

; Provides a reader that always returns null.
(fn empty [] (Nullable extern/T) :wasm/type Read
  (ref/null extern/T))

; Creates a source with the local reader.
(fn make [] Source
  (new Source (ref/func empty)))

; Calls the reader stored in a source.
(fn read [(source Source)] (Nullable extern/T)
  (apply (get source read)))
```

The checker distinguishes `Read` from an ordinary `(FnRef (Nullable extern/T))` and from another named declaration with the same signature.
Use `type/alias` when the names should be interchangeable.
Use `:wasm/type Read` on a concrete function whose parameters and result convention match the declared signature.
[A local or imported tag](wasm-interop.md#named-tag-signatures) can also use `:wasm/type` to keep a function type’s position in a recursion group.
Place the annotation after the result and any `:effects` list and before `:priority`.
The exported function and `(ref/func empty)` both use the named type's position in the group.
An unannotated function with the same signature retains its own Wasm type.

Function types are final by default.
A named callback can take or return itself or another callback in the same cycle.
Use each callback's declaration name in its signature.
An alias can forward that name, but a cycle of ordinary aliases has no declaration to identify the Wasm type.
The compiler groups cyclic signatures automatically.
Write `wasm/rec` when the order must match another module.

```dx
(fn/type/private Repeat (FnRef i32/T Repeat i32/T))

(fn/private repeat [(n i32/T) (next Repeat)] i32/T :wasm/type Repeat
  (if (= n 0) 42 (apply next (- n 1) next)))

(test "a native callback can pass itself to the next call"
  (= (repeat 3 (ref/func repeat)) 42))
```

Append `:wasm/open` once after the signature of `fn/type` or `fn/type/private` when a Wasm client expects a non-final function type.
The option changes the Wasm type even when the parameter and result types stay the same.

```dx
(fn/type/private Step (FnRef i32/T i32/T) :wasm/open)

(fn/private increment [(x i32/T)] i32/T :wasm/type Step
  (+ x 1))

(test "an open callback retains its declared type"
  (let step (ref/func increment)
    (= (apply step 41) 42)))
```

Declare a subtype with `:wasm/parent Parent` or an extensible subtype with `:wasm/open :wasm/parent Parent`.
A child must accept every argument the parent accepts and return values that fit the parent’s results.
Parameter and result counts stay fixed, including for empty and multiple native results.
Use `as` to widen a child reference explicitly.
If both types appear in a `wasm/rec` group, put the parent first.

```dx
(fn/type/private Transform (FnRef (Nullable eq/T) (Nullable any/T)) :wasm/open)
(fn/type/private Clear (FnRef (Nullable any/T) (Nullable eq/T)) :wasm/parent Transform)

(fn/private clear [(input (Nullable any/T))] (Nullable eq/T) :wasm/type Clear
  (ref/null eq/T))

(test "a child callback accepts a call through its parent"
  (let transform (as Transform (ref/func clear))
    (ref/is-null (apply transform (ref/null eq/T)))))
```

Use `ref/values` when the named type ends with a result list.
An empty list drops the dX unit value and a list of two or more results unpacks a right-nested `pair/T`.
Use `ref/func` for a single result, including `unit/T` when the client expects an i32.
An export of a named function follows its declared result convention automatically.
Ordinary dX calls still return unit or a pair.

```dx
(import std/pair)
(fn/type Split (FnRef i32/T [i32/T i64/T]))
(struct Box [(split Split)])
(wasm/rec [Split Box])

; Returns a number and its successor at different widths.
(fn split [(n i32/T)] (pair/T i32/T i64/T) :wasm/type Split
  (pair/make n (i64/from-i32 (+ n 1))))

; Stores the native entry in its declared slot.
(fn make [] Box
  (new Box (ref/values split)))
```

### Named continuations

Use `cont/type` to declare a continuation with a specific Wasm type identity.
Write `cont/type/private` for a declaration local to its namespace.
The callback can be a concrete `FnRef` signature or a named function type.
A continuation is final by default.
Append `:wasm/open` when a Wasm client expects a non-final continuation.
The callback and its continuation have independent open flags.

```dx
; Accepts one input for an increment.
(cont/type Job (FnRef i32/T i32/T) :wasm/open)
; Produces an answer without further input.
(cont/type Ready (FnRef i32/T))

(fn/private increment [(n i32/T)] i32/T (+ n 1))

; Creates a job and supplies its input.
(fn prepare [] Ready
  (let job (as Job (cont/new (ref/func increment)))
    (cont/bind job 41)))

; Resumes the prepared job once.
(fn answer [] i32/T (cont/resume (prepare)))
```

The `as` annotation selects `Job` for `cont/new` and the return type selects `Ready` for `cont/bind`.
A [typed suspension binder](wasm-interop.md#typing-a-captured-continuation) can also select a named continuation.
Each declaration has its own dX identity even when two Wasm signatures have the same shape.
Use `type/alias` to give the same type another name.

Use `:wasm/parent` to let a client resume a child through an open parent type.
The child must use the same callback as its parent or a declared subtype of that callback.
An unrelated named callback with compatible parameters and results does not satisfy this requirement.

```dx
(fn/type/private Operation (FnRef i32/T i32/T) :wasm/open)
(fn/type/private Increment (FnRef i32/T i32/T) :wasm/parent Operation)
(cont/type/private Task Operation :wasm/open)
(cont/type/private Next Increment :wasm/parent Task)

(fn/private increment [(n i32/T)] i32/T :wasm/type Increment (+ n 1))
(fn/private prepare [] Next (cont/new (ref/func increment)))

; Resumes a more specific continuation through its parent.
(fn answer [] i32/T
  (let task (as Task (prepare))
    (cont/resume task 41)))
```

Widen an existing continuation explicitly with `as`.
Widening keeps the same one-shot continuation and cannot remove nullability.
Use `:wasm/open :wasm/parent Task` in that order when the child can itself have children.
Inside a `wasm/rec` group, put every parent before its children.

A named callback lets you control the order of both declarations in a recursion group.
For example, a step can take an optional next continuation.

```dx
(fn/type/private Step (FnRef (Nullable Job) i32/T))
(cont/type/private Job Step)
(wasm/rec [Step Job])

(fn/private step [(next (Nullable Job))] i32/T :wasm/type Step
  (match next (null 40) ((non-null job) (+ 2 (cont/resume job (ref/null Job))))))

(fn/private make [] Job (cont/new (ref/func step)))

; Runs two linked steps.
(fn answer [] i32/T (cont/resume (make) (ref/nullable (make))))
```

Construction requires the declared callback type or one of its declared subtypes.
Here `:wasm/type Step` makes the function reference occupy the required position in the group.
Without an expected type, an empty bind retains `Job` and a nonempty bind infers a structural `cont/T`.

## Declared WasmGC arrays

Use `array/type` to give a WasmGC array a distinct dX type.
Without options, `(array/type Values (array/T i32/T))` declares a final array without a parent.
Use `array/type/private` for a declaration local to its namespace.
Use ordinary array types and aliases when you want structural compatibility.
Two declarations with matching layouts can still share the same Wasm heap type across modules.

Use `(array/type Bytes immutable-byte-array/T :wasm/open :wasm/structural)` to test an external array's layout with `(ref/test Bytes value)`.
Place `:wasm/structural` after any `:wasm/open` and `:wasm/parent Base` options.
The array must store immutable packed bytes, packed u16 values or elements of type `i32/T`, `i64/T`, `f32/T`, `f64/T` or `v128/T`.
An array of `bool/T` cannot opt in because an arbitrary Wasm i32 is not necessarily a valid boolean.
A structural child needs a structural parent.
The declaration keeps its dX name for ordinary assignments.
The [cast tests](../../../../tests/reference-cast.test.dx) check parent casts, storage width and signed reads.

```dx
(array/type Values (immutable-array/T (Nullable any/T)) :wasm/open)
(array/type Comparable (immutable-array/T (Nullable eq/T)) :wasm/parent Values)

; Widens an array without copying its elements.
(fn widen [(items Comparable)] Values (as Values items))
```

A declared array can refer to itself, as in `(array/type Node (array/T (Nullable Node)) :wasm/open)`.
A nullable slot can start empty and later point back to the array itself.
A required slot must receive an explicit value for every element, even though an empty literal needs no values.

An open intermediate array uses `:wasm/open :wasm/parent Values`.
A child can narrow an immutable element type.
A mutable child must preserve its parent's element type and every child must preserve mutability.
The compiler resolves the parent in the declaring namespace and rejects cycles, mixed record and array chains and chains longer than 63 links.

Use `array/length` for any declared array and `array/get` for unpacked elements.
Mutable unpacked arrays also support `array/set`, `array/fill` and `array/copy`.
Pass the declared type first to `array/type/new-default`, `array/type/repeat` or `array/type/literal`.
Default allocation requires a numeric, vector, boolean, unit or nullable element even for length zero.
Repeated initialization evaluates the value once before the length.
A literal evaluates its elements from left to right.
Structural constructors still allocate ordinary arrays.

Use `(array/type/from-data Numbers bytes offset count)` to read numeric or packed elements from a passive data segment.
The offset is in bytes and the count is in array elements.
Use `(array/type/from-elements Items refs offset count)` for compatible references with both arguments in elements.
Both constructors can initialize immutable arrays.
Only mutable destinations accept `array/init-data` and `array/init-elements`, including zero-length writes.

For packed storage, declare `(array/type Bytes byte-array/T :wasm/open)` or use `u16-array/T`, `immutable-byte-array/T` or `immutable-u16-array/T`.
Children must preserve the width and mutability.
Constructors accept `i32/T` values and store the low 8 or 16 bits.
Use `byte-array/get` or `u16-array/get` for unsigned reads and `get-signed` in the same namespace for sign extension.
Use the matching width's `set`, `fill`, `copy` and `init-data` operations on mutable destinations.
Copies can mix declared and structural arrays of the same width.

```dx
(array/type Numbers (array/T i32/T) :wasm/open)
(array/type Samples (array/T i32/T) :wasm/parent Numbers)

(test "declared constructors preserve the child through a parent view"
  (let/* [
    (zeros (array/type/new-default Samples 3))
    (copies (array/type/repeat Samples 7 2))
    (values (array/type/literal Samples 11 13))
    (parent (as Numbers values))]
    (do
      (array/set parent 1 17)
      (and (= (array/get zeros 2) 0)
        (= (array/get copies 1) 7)
        (= (array/get values 1) 17)))))
```

## Callback requirements

In a required parameter, `(-> i32/T :effects [])` promises a callback can run without host access.
In `(-> i32/T :effects [read])` the callback can use `read` or run without host access.
The same permission list works on a typed native callback such as `(FnRef i32/T :effects [read])`.
Wrap either callback in one `option/T` for a required option value, an `:optional` payload or a full option with `:default (variant _ None)`.
The bound belongs on the callback inside the option.
An explicit `(as non-null-funcref (ref/func read))` erases its signature.
A nullable annotation likewise requires the caller to establish presence before invocation.
As the result of a named function, `(-> i32/T :effects [read])` bounds invocation of the returned closure.
A native result uses `(FnRef i32/T :effects [read])` or a slot list such as `(FnRef [i32/T i32/T] :effects [fetch])`.
Either result may appear inside one standard option, as in `(option/T (FnRef i32/T :effects [read]))`.
An outer `:effects []` after the result means constructing it requires no host access.
In `(-> (-> i32/T :effects []) i32/T)` the promise applies to the argument supplied to the helper.
A helper that accepts `[read write]` callbacks can be used where the caller supplies only `[read]` callbacks.
A helper that requires `[read]` cannot accept the reverse assignment.
A helper that accepts any callback can fill this slot.
A helper requiring a checked callback cannot fill the unrestricted slot `(-> (-> i32/T) i32/T)`.
See the [language guide](language.md) for direct calls and forwarding.

Use an explicit `->` or `FnRef` bound on an immutable or mutable field.
The field declaration determines the guarantee even when the surrounding record is generic.
A type parameter alone does not establish a checked field.
Supply the callback in `new` and check every replacement in `with` against the same permission list.
For an optional callback field, put the bound inside one `option/T` and choose the [field presence convention](language.md#host-access-bounds).
Only named construction of an `:optional` field accepts the bare payload.
Every positional initializer, copy replacement and `set` takes the stored option.
A mutable field keeps its declared bound across assignments through aliases.
Keep these records out of Wasm imports, exports, globals, tables, tags and concrete casts.

## Records

In a named `new`, a missing required field points to the opening brace.
Fields with defaults and optional fields can be omitted.
Supplying a field twice in `new` or `with` points to the second label, including the colon in shorthand such as `:item`.
These diagnostics and unknown-field errors use the import names visible in the file containing the expression.

An unknown label can include a [spelling suggestion](commands.md) from the receiver’s visible fields.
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

The self-hosted compiler supports [derived record defaults](standard-library.md#derived-record-defaults) with `:derive [default/T]`.
Ordinary `new` calls still require every field without `:default` or `:optional`.

Records can derive [JSON encoding](standard-library.md#typed-json-encoding) and [decoding](standard-library.md#typed-json-decoding) independently or together with `:derive [json/Encode json/Decode]`.
Missing implementations point at the field type and report the bounds required by its containers.
For [enums](standard-library.md#json-for-enums), a bare constructor becomes its exact name as a JSON string.
A constructor with fields becomes an array containing its name followed by the encoded fields.
Only payload types need the derived trait.

Records and enums can [derive display](standard-library.md#derived-display) independently of equality or alongside it with `:derive [text/Display equal/Eq]`.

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
See [derived record defaults](standard-library.md#derived-record-defaults) for an example with two parameters.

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

Declare an immutable nominal record with `(struct Point [(x i32/T) (y i32/T)])`.
Use `(new Point 2 5)` to initialize fields in declaration order and `(get p y)` to read by field name.
Field annotations and function signatures can reference records declared later in the same module.
Record identity is checked by declared name in dX.
Functions use non-null WasmGC references for record parameters and results.

Records emit final WasmGC types by default.
Use `(struct Row [(value i32/T)] :wasm/open)` to match a non-final record root in an external module.
Place `:wasm/open` after the field list and before an optional `:derive [traits]`.
The annotation changes Wasm type identity even when all fields match.
It leaves dX field visibility, construction and nominal type checking unchanged.

For an external Wasm record with no dX package marker, use `(struct Sample [(n i32/T)] :wasm/structural)` to test its layout explicitly.
Put `:wasm/structural` after any `:wasm/open` and `:wasm/parent Base` options and before `:derive`.
The record must have visible fields and no type parameters.
In an explicit `wasm/rec` group each named member must be a record or a [declared array](#declared-wasmgc-arrays) with `:wasm/structural`.
A group of records can also carry a [compact identity marker](#compact-identity-markers).
The entire group and the position of the record within it determine the runtime type.
Every field must be immutable.
Numeric fields accept `i32/T`, `i64/T`, `f32/T`, `f64/T` or `v128/T` and retain any packed width.
A record field can also hold `immutable-byte-array/T` or `immutable-u16-array/T`, including nullable and exact references.
The reference and the packed elements must both be read-only.
This excludes `text/T` because its Wasm storage is a mutable array of 16-bit units.
A structural child needs a structural parent.

The [cast tests](../../../../tests/reference-cast.test.dx) cover equivalent field layouts with different dX names.
A direct `ref/test`, `ref/cast` or `:is` can use this layout even when the declaration comes from another module.
A matching object can come from any source with the same Wasm layout.
A [Wasm function import](wasm-interop.md#host-function-imports) can use the structural type directly as a parameter or result, including one of several native results.
Use named dX types to distinguish ordinary assignments.
Array elements and callback signatures still require stable identities for checked casts.
A structural record or declared array does not supply one for a surrounding type.

To declare a final child, place `:wasm/parent Base` after its complete field list.
Use `:wasm/open :wasm/parent Base` if another record will extend this one.
Every parent must be open and a chain can have at most 63 links.
The root has depth zero.
The inherited fields must come first in the same order, with matching mutability and packed widths.
Labels can differ because Wasm addresses fields by position.
All records in a chain must be non-generic.
Their fields can hold numbers, packed integers, vectors and required or nullable references to GC data, functions, continuations, host values or exceptions.
External references and exception references belong to separate heaps.
A read-only `(Nullable extern/T)` field can narrow to a required `extern/T` or to a null-only `(Nullable noextern/T)`.
The same rule applies to `exception` and `noexn/T` within the exception heap.
A field may refer back to the child even though parent links must be acyclic.

A child can make a read-only reference required or narrow its heap type.
For example, a record reference can narrow to a declared descendant and an `arrayref` can narrow to `(array/T i32/T)`.
A concrete array keeps its element type, packing and element mutability.
A read-only `funcref` can narrow to a typed `FnRef` or to a null-only `(Nullable nofunc/T)`.
A typed callback must keep its parameter and result types when it becomes required.
With stack switching enabled, a read-only `(Nullable contref/T)` field can narrow to a typed continuation such as `(cont/T i32/T i32/T)`.
Resuming through either view consumes the same continuation.
Store a fresh continuation in a writable slot before resuming again.
Mutable fields must keep the exact type and nullability because a writer using the parent view can still replace the value.

A read-only `FnRef` field may add an effect bound or narrow the set of permitted imports.
For example, a child may refine `:effects [read]` to `:effects []`.
A mutable field must preserve the same bound in both views.
Import identity determines the set, so aliases and the order of names do not matter.
Omitting a bound leaves the callback unrestricted and differs from `:effects []`.

```dx
(struct Handler [(mut callback (FnRef i32/T :effects []))] :wasm/open)
(struct Button [(mut action (FnRef i32/T :effects []))] :wasm/parent Handler)
(fn first [] i32/T 1)
(fn second [] i32/T 2)

(test "an inherited callback can be replaced through the parent"
  (let button (new Button (ref/func first))
    (do
      (set (as Handler button) callback (ref/func second))
      (= (apply (get button action)) 2))))
```

Bulk operations can copy references from a child into slots of any declared ancestor.
This applies to `array/copy`, `array/from-elements`, `array/init-elements`, `table/copy` and `table/init`.
A nullable source requires a nullable destination even if the range is empty.
The destination keeps its declared element type and both containers refer to the same objects.

```dx
(struct Point [(mut x i32/T)] :wasm/open)
(struct Pixel [(mut x i32/T) (color i32/T)] :wasm/parent Point)

(test "a copied point still refers to the pixel"
  (let/* [
    (pixel (new Pixel 1 7))
    (pixels (immutable-array/repeat pixel 1))
    (points (array/new-default (Nullable Point) 1))]
    (do
      (array/copy points 0 pixels 0 1)
      (set (ref/require-non-null (array/get points 0)) x 42)
      (= (get pixel x) 42))))
```

A read-only field can still point to an array with writable elements.

```dx
(struct Shelf [(items (Nullable (array/T i32/T)))] :wasm/open)
(struct Full [(items (array/T i32/T))] :wasm/parent Shelf)

(test "a read-only field can carry writable elements"
  (let/* [
    (items (array/literal i32/T 1))
    (full (new Full items))
    (shelf (as Shelf full))]
    (do
      (array/set (get full items) 0 42)
      (= (array/get (ref/require-non-null (get shelf items)) 0) 42))))
```

Use `(as Base child)` to view the same object through its parent or any earlier ancestor.
A nullable child requires a nullable parent view.
The reverse conversion and conversions between unrelated records are rejected.

```dx
(struct Counter [(mut value i32/T)] :wasm/open)
(struct Tagged [(mut count i32/T) (tag i32/T)] :wasm/open :wasm/parent Counter)
(struct Sample [(mut count i32/T) (tag i32/T) (time i32/T)] :wasm/parent Tagged)

(test "an ancestor view shares the leaf's mutable prefix"
  (let/* [
    (item (new Sample 41 7 100))
    (counter (as Counter item))]
    (do
      (set counter value (+ (get counter value) 1))
      (and (= (get item count) 42) (= (get (as Tagged item) tag) 7)))))
```

Here the parent can describe a missing value, while the child always carries a detailed one.

```dx
(struct Item [(id i32/T)] :wasm/open)
(struct Detail [(id i32/T) (score i32/T)] :wasm/parent Item)
(struct Entry [(value (Nullable Item))] :wasm/open)
(struct Rated [(value Detail)] :wasm/parent Entry)

(test "a required detail fits a nullable read-only item field"
  (let/* [
    (rated (new Rated (new Detail 7 42)))
    (entry (as Entry rated))]
    (and
      (= (get (get rated value) score) 42)
      (= (get (ref/require-non-null (get entry value)) id) 7))))
```

`(let p (new Point 2 5) (get p y))` evaluates the initializer once, infers its type, then evaluates the body with the new binding in scope.
A shadowed name refers to its outer binding inside the initializer.

Use a brace binder to select fields from a record.
In `(let {y high x low} point (- high low))`, each field name comes before its local name.
Unlisted fields are skipped.
A mutable field supplies its current value, and a reference-valued field retains the original object’s identity.
The initializer runs once, including for `{}`.
Every selected field must exist and be accessible, including fields discarded with `_`.
Each field can appear once per record pattern, and each local name can appear once across the binder.

Record and pair patterns can nest, as in `{coordinates [x y]}`.
Use the same binder in a `let/*` entry, a typed parameter such as `({x left} Point)`, or a contextually typed lambda such as `(lambda [{x left}] left)`.
The reader expands brace binders to forms headed by `map`.

Use `(let [key value] entry body)` when `entry` is a `(pair/T K V)` from `std/pair`.
The first name has type `K` and the second has type `V`.
A lambda in the body can capture either.
The initializer runs once, even for `[_ _]`.
Names must be distinct except for `_`, which discards the corresponding field.

Use a typed pair pattern in a named function to unpack an argument at entry.
For example, `(fn (first A B) [([item _] (pair/T A B))] A item)` infers both type arguments when called with a pair.
Each pattern takes one Wasm parameter.
Patterns support nesting and closure capture, and binder names must be distinct across the whole parameter list.

A lambda can bind a pair parameter directly.
In `(iter/map (iter/zip left right) (lambda [[a b]] (+ a b)))`, the iterator supplies the pair type.
For a standalone lambda, write `(lambda [([a b] (pair/T i32/T i32/T))] (+ a b))`.
Each bracketed pair binds two fields from a single `pair/T` argument.
Nest patterns for nested pairs, use `_` to discard a field and use each other name only once across the parameter list.
Inner lambdas can capture the fields.
As in a `let` binder, the reader reserves the head `list` for the bracketed pattern.

Fields are immutable by default.
Declare a mutable field as `(mut name type)`.
A write `(set obj name value)` checks the receiver and field type, updates the existing object and returns unit.
All aliases see the update.
A write to an immutable field points to the field label and names the record.
An unknown label in `get`, `set`, named construction, record updates or field patterns reports the label’s file, line and column together with the record type.
This includes field binders in function parameters and nested enum patterns.

```lisp
(struct Counter [(mut value i32/T)])
(fn advance [(c Counter) (limit i32/T)] unit/T
  (while (< (get c value) limit)
    (set c value (+ (get c value) 1))))
```

`(do first ... last)` evaluates forms once in order and returns the final value.
Both `(do)` and `()` produce the single unit value.
`(while condition body)` checks the bool condition before each iteration and requires a unit body.
The loop returns unit.
Within its body, `(break)` exits and `(continue)` transfers control to the condition.
These forms can occupy a value-producing conditional or match arm.
A nested loop’s body takes precedence, while its condition can still branch to the enclosing loop.
A lambda starts a fresh scope.
The Wasm calling convention represents unit with i32 zero.

The source types i32 and bool are distinct.
Both use an i32 at the Wasm function boundary.

A private record uses the same field syntax as a public record.
For example, the helper below accepts a private record.

```lisp
(struct/private State [(value i32/T)])
(fn/private read [(state State)] i32/T (get state value))
(fn answer [] i32/T (read (new State 42)))
```

The name belongs to its source file, including in closures and explicit generic applications.
Other files can declare their own `State`.
Public function parameters and results, record fields, enum payloads and trait methods cannot expose the private type, even inside a type argument.
A generic type parameter named `State` shadows the record in annotations.
The operand of `new` names a nominal record constructor.
See the [visibility checks](../../../../compiler/diagnostic.test.dx).

Public, private and opaque records can declare type parameters.
A private generic record has a distinct identity in each declaring module.
An opaque generic record exposes its name and type parameters to clients, and its defining module controls construction, reads and writes for every specialization.
For example, `(struct (Box T) [(mut value T)])` declares a mutable field whose type is fixed by the constructor application, as in `(new (Box i32/T) 42)`.
A generic function taking `(Box T)` can infer `T` from its argument.
Each specialization has a concrete WasmGC field layout.
Recursive applications must pass the growth check shared with enums.

Use `(struct/opaque Counter [(mut value i32/T)])` for a public type with a module-private representation.
The defining module can expose a factory, readers and updates.
If the module path is `devices/counter`, clients use `counter/Counter` in function signatures, collections and fields.
Construction and field access check the module where the calling function or closure was defined.
This also applies to specialized generic bodies.
Opaque fields may contain a `struct/private` or `enum/private`.

### Field shorthand

Use `:field` inside the field braces of `new` or `with` when the value has the same name as the field.
For example, `(new Job {:item retries 2})` expands to `(new Job {item item retries 2})`.
A contextual constructor can use `(new {:item})`.
In a copy, `(with job {:item})` replaces just the item.
See the [option declarations](../../../../std/argument.dx) and [executable cases](../../../../tests/fields.test.dx).

The value follows ordinary name lookup, including shadowing and closure capture.
Shorthand can mix with explicit fields in any order.
Each supplied field counts once for duplicate checking.
A missing field and an unbound name both point to the original keyword.
Supply an explicit value as `item expression`, without a leading colon.

In a record pattern, `:field` binds a local with the field's name.
For example, `(let {:x y height} point (+ x height))` binds `x` and `height`.
This also works in `let/*`, typed parameters, contextual lambdas and match arms.
A shorthand binds the current field value.
It imposes no condition on that value, so `((Some {:id visible true}) id)` tests only `visible`.
Duplicate fields and duplicate bindings are checked just as for explicit names.

Record pattern shorthand is interpreted during pattern checking.
The reader leaves ordinary maps intact.
In a pair, write `[x y]` to bind by position.
To unpack records nested in a pair, use `[{:x} {:y}]`.
See [field tests](../../../../tests/fields.test.dx) and the [report printer](../../../../tools/test-report.dx).

### Packed fields

Use `:packed 8` or `:packed 16` on an `i32/T` field to store its low byte or low 16 bits.
Construction, defaults, `set` and replacements in `with` truncate to that width.
A read or destructuring binding produces a zero-extended `i32/T`.
Use `i32/sign-extend-8` or `i32/sign-extend-16` to interpret those bits as signed.

```dx
(struct Header [(mut flags i32/T :packed 8 :default 0) (offset i32/T :packed 16)])

(fn signed-offset [(header Header)] i32/T
  (i32/sign-extend-16 (get header offset)))
```

Put the width before `:default`.
When a width or field type is invalid, the compiler points to `:packed` in the defining file.
Repeating the marker points to the second occurrence.
These checks also run for unused generic records.
An alias for `i32/T` works.
A generic record may have packed fields whose types are known at declaration time.
An unconstrained type parameter cannot be packed.
See [field tests](../../../../tests/fields.test.dx).

A pattern on a packed field checks only the values that can be stored.
The bounds are 0 through 255 for `:packed 8` and 0 through 65535 for `:packed 16`.
These bounds apply to literals, ranges and alternatives, including nested record patterns.
The compiler rejects a pattern outside the field’s range.
An extracted binding still has type `i32/T`.

```dx
(struct Status [(code i32/T :packed 8)])

(fn classify [(status Status)] i32/T
  (match status
    ({code 0} 0)
    ({code (:as (:range 1 254) n)} (+ n 255))
    ({code 255} -1)))

(test "three arms cover every stored code"
  (and (= (classify (new Status 256)) 0)
    (= (classify (new Status 254)) 509)
    (= (classify (new Status -1)) -1)))
```

If a guard mutates a field and falls through, later arms see the updated value within the same storage range.
A separate `match` on a local or a `get` expression checks the full `i32/T` range.

### Field defaults

```dx
(struct (Job A) [(mut retries i32/T :default 3) (item A) (active bool/T :default true)])

(fn schedule [] (Job text/T)
  (new {item "index"}))
```

The constructor fills in three retries and an active job.
Write `(new Job {item "index" retries 0})` to override the retry count.
Use `(new Config {})` when every field has a default.
The positional form still takes all fields in declaration order.
Supplied expressions run once in written order.

A default may appear before a required field.
Scalar defaults require concrete types.
For an array field such as `(items (array/T A) :default (array/literal _))`, each named construction that omits the field creates a fresh array.
A `with` update retains the existing array unless you replace it.
The compiler checks [defaults](language.md#parameter-defaults) at declaration time, even for unused records in imported modules.
Each instance has its own mutable fields.
See the [executable cases](../../../../tests/fields.test.dx) and [positional option builder](../../../../std/argument.dx).

Use `(variant _ Case)` for a case without a payload.
The field type determines the enum, even through an alias or a later declaration.
A generic default needs its type arguments from supplied fields, the expected result or explicit arguments.

```dx
(struct Config [(mode Mode :default (variant _ Quick))])
(enum Mode (Full) (Quick))

(test "omitting mode selects Quick"
  (match (get (new Config {}) mode)
    ((Quick) true)
    ((Full) false)))
```

Constructor access for the default is checked in the record’s namespace.
Other namespaces can omit the field without gaining permission to construct an opaque case.
A `with` update keeps the current value unless it supplies a replacement.
See the [enum default tests](../../../../tests/enum-defaults.test.dx).

### Optional fields

Use `:optional` on a field of type `(option/T A)` when omission matters.
An alias for that type works too.
The compiler checks the declaration even if the record is never constructed.

```dx
(import std/option)

(struct (Entry A) [(key text/T) (mut value (option/T A) :optional)])

(fn missing [] (Entry i32/T) (new {key "jobs"}))

(fn present [(value i32/T)] (Entry i32/T)
  (new Entry {key "jobs" :value}))
```

Named construction checks each supplied expression against the payload type.
It wraps the result in `Some` once, so an explicit `None` for a nested option becomes `Some None`.
Omission supplies the outer `None`.
A generic parameter that occurs only in an omitted field needs another source of type information, such as the result annotation on `missing`.

Positional constructors, copies and setters use the stored option.
Write `(with entry {value (variant option/T None)})` to clear a value in a copy.
An unmentioned field in a copy keeps its current value.
See [optional field tests](../../../../tests/optional-fields.test.dx).

## Enums and matching

An unannotated `match` can infer an enum result from its arms.
With `std/option` imported as `o` and `std/result` as `r`, this expression has type `(r/T i32/T bool/T)` when `item` has type `(o/T i32/T)`.

```dx
(match item
  ((Some n) :when (< 0 n) (variant r/T Ok n))
  ((Some _) (variant r/T Err true))
  ((None) (variant r/T Err false)))
```

For zero or a negative value, the guard falls through and the second arm returns `Err true`.
The result context extends into nested `if` and `match` arms and the last expression of a `let` or `do`.
If every arm returns `(variant o/T None)`, supply the element type through an annotation.

Generic functions returning enums participate in the same inference.
Given `(fn (absent T) [] (o/T T) (variant o/T None))`, the expression `(if flag (absent) (variant o/T Some 42))` has type `(o/T i32/T)`.
Two calls returning the same result enum can supply complementary type arguments through their operands, even when a function declares its result through a type alias that reorders the arguments.
Calls in `select` still evaluate both candidates.
If neither arm supplies the missing argument, the compiler reports it at the call site.

A later argument of a generic function can also supply missing type arguments for an earlier constructor or factory call.
Given `choose` with parameters `(o/T T)` and `(o/T T)`, both `(choose (absent) (variant o/T Some 42))` and `(choose (variant o/T None) (variant o/T Some 42))` infer `T` as `i32/T`.
The checker uses the parameter types at each position, so a plain `T` parameter can also supply the element type of an earlier `(o/T T)`.
At runtime the arguments evaluate left to right.

The same call can supply types for bare lambda parameters.
For example, with `invoke` taking `(-> T U)` and `T`, `(invoke (lambda [x] (+ x 1)) 41)` returns 42.
A pair argument can supply the types for a destructured lambda parameter.
In `(compose g f x)` where the body computes `(g (f x))`, the type of `x` can determine the input of a lambda passed as `f`, and its result can determine the input of a lambda passed as `g`.
If a bare parameter’s type remains unknown, annotate it, for example `(lambda [(x i32/T)] (+ x 1))`.

In `(let (step (-> _ i32/T)) (lambda [x] (+ x 1)) (step (step 40)))`, the innermost call supplies the missing input type.
Both calls use the same signature and the expression evaluates to 42.
An argument that always exits, such as `(trap)`, supplies no input type.

A named generic function can use this context too.
If `h/id` is an imported identity function, `(let n (invoke h/id 42) n)` specializes it to `(-> i32/T i32/T)`.
A captured or local binding named `id` remains the value of an unqualified `id`.
If no operand determines the specialization, the diagnostic names the unresolved type parameter at the callback’s use site.
Trait requirements are checked at that site as well.

A constructor can likewise infer a callback from another field.
For a generic `Mapper` record with fields `(callback (-> A B))` and `(seed A)`, write `(new Mapper (lambda [x] (+ x 1)) 41)` or `(new Mapper h/id 42)`.
An enum case with the same payload types uses the same rule.
All fields evaluate in source order, and creating a record or variant containing a callback leaves its body to run when called.

Later fields can also determine missing arguments of a generic factory or nested constructor.
With fields `(previous (o/T T))` and `(item T)`, both `(new Seed (absent) 42)` and `(new Seed (variant o/T None) 42)` infer `(Seed i32/T)`.
The same rule applies to enum payloads.
The factory’s trait bounds and the nested constructor’s field types are checked against the inferred type.

An enum without payloads can [derive `enum/Values`](standard-library.md#enumerating-cases) to list every case in declaration order.

With `std/order` and `std/equal` imported, an enum can use `:derive [equal/Eq order/Ord]`.
Constructor declaration order determines the ordering between different constructors.
Within the same constructor, comparison visits payloads in source order and stops on the first `Less` or `Greater`.
Matching nullary constructors compare `Equal`.
Generic enums infer bounds from payloads, including recursive ones.
For example, `option/T` orders `None` before every `Some`, and `result/T` orders `Ok` before every `Err`.

Import `std/hash` and `std/equal` to use `:derive [equal/Eq hash/Hash]` on an enum.
The initial hash is the constructor’s zero-based index in declaration order.
Each payload contributes its own hash using the same wrapping multiply-by-31 and addition as record fields.
Different constructors can still collide, and maps use equality to distinguish their keys.
A parameter used only as a phantom acquires no hash bound.
Every stored payload must support hashing.

An enum can derive `equal/Eq` inside its defining module.
For example, after `(import std/equal :as e)`, write `(enum (Reply A) (Waiting) (Received A A) :derive [e/Eq])`.
Different constructors compare unequal.
Matching constructors compare each payload through its own equality implementation, in declaration order, stopping at the first difference.
A matching constructor with zero payloads compares equal.
Recursive, private and opaque enums follow the same rules.
The compiler infers bounds across all constructors, including in unused generic declarations.
A missing implementation for the second payload of `Received` is reported as `Received[2]`.

Match a record directly with `(match flags ({active true value v} v) ({active false} fallback))`.
The subject runs once.
Coverage, guards and alternative patterns follow the same rules as for record payloads.
Outside the module defining an opaque record a wildcard arm can match the whole value; projecting its fields requires the owner.

An enum constructor pattern can bind fields of a record payload.
For example, `((Some {count n}) :when (> n 0) n)` binds the current count and runs the body when it is positive.
An unguarded `((Some {}) body)` covers every `Some` containing that record.
A field can bind a name, use `_`, or test a pattern for its declared type.
For example, `{kind (:or (I32) (I64))}` matches either integer kind.
Pair and record fields can themselves be destructured.
Visibility and duplicate-name checks match those for `let`.
A guard and its body observe the same bound values, including object identity if the guard replaces a mutable reference field.
A failed guard leaves subsequent arms free to inspect the updated record.

To test a boolean field, write arms such as `((Some {active true}) 1)` and `((Some {active false}) 0)`.
Unlisted fields can take either value.
Coverage compares fields in declaration order, so reordering two tests in braces yields the same pattern.
An uncovered combination is printed as a record pattern, including the relevant field names.
For an enum field, `{kind (Data false _)}` matches the constructor and its first payload while leaving the second payload unrestricted.
Keep the parentheses even for a constructor without payloads, since `{kind Empty}` binds a variable named `Empty` and `{kind (Empty)}` tests the constructor.
A failed guard may change mutable fields reachable through the matched record.
When checking subsequent arms the compiler allows for those changes, even if the guard happened to leave the field alone.

Use `(:or (North) (South))` to share an enum match arm.
The self-hosted compiler accepts adjacent groups such as `(:or (:or 1 2) (:or 3 4))`.
This matches the same values in the same order as `(:or 1 2 3 4)`.
Each group needs at least two choices and all choices share the arm's bindings and guard.
An enum payload can also contain its own alternatives.
For example, `((Numeric (:or (I32) (I64))) true)` recognizes two numeric kinds.
In `(Pair (:or (Left x) (Right x)) (:or (Left y) (Right y)))`, each field selects its binding independently.
Alternatives may use the same outer constructor.
Alternatives can inspect payloads recursively.
In `(:or (Left (Number x)) (Right true (Number x)))`, the arm receives `x` only when the nested value is a `Number` and the other listed tests pass.
Every alternative must bind the same names with the same types.
Bindings can come from different field positions.
An unguarded arm covers the union of the listed patterns.
The first matching alternative supplies the bindings.
For example, if both flags are true in `(:or (Entry true x _ _) (Entry _ _ true x))`, the guard and body receive the second field.
A false guard continues to the next arm without retrying later alternatives.
A fully covered alternative is rejected even in a guarded arm.
The scrutinee is evaluated once.

```lisp
(enum IntList (Nil) (Cons i32/T IntList))
(fn sum [(xs IntList)] i32/T
  (match xs
    ((Nil) 0)
    ((Cons head tail) (+ head (sum tail)))))
```

An enum declares one or more named constructors with positional payload types.
A type may reference itself or a later declaration.
`(variant IntList Cons 2 (variant IntList Nil))` constructs a one-element list.
Constructor names are scoped to their enum.
Different declared enums remain distinct even if their constructors have identical shapes.

Write `((Some n) :when (> n 0) n)` for a guarded enum arm.
The guard sees pattern bindings, runs once after a successful pattern test and falls through on false.
Supply unguarded arms for exhaustive coverage.
A guarded wildcard can precede another arm.
Use `(option/filter value keep)` to keep a present value that satisfies a predicate.

A match evaluates the input once.
Test constructors and their payloads in source order.
The first matching arm runs.
Cover every possible combination explicitly or use a final wildcard arm for the remainder.
For example, `(match option ((Some x) x) (_ 0))` returns zero for `None`.
A wildcard may be the only arm.
An early unguarded wildcard or a redundant wildcard raises `UnreachablePattern`.
Bind payloads to fresh names within the arm or discard individual fields with `_`.
All arms that produce values must agree on the type.
Each variant lowers to a WasmGC struct subtype with an immutable tag and typed payload fields.

Use `(pattern :when condition body)` for boolean, i32 and i64 arms.
A false guard continues to the next arm.
A repeated literal remains reachable until an unguarded arm covers it.
An integer match needs an unguarded wildcard unless its ranges cover the domain.
Use `((i64/literal "9007199254740993") body)` for an exact i64 pattern and an ordinary number for i32.
A bare `0` has type `i32/T` even in an `i64/T` field.
Write `(i64/literal "0")` there, including inside `:or` alternatives.
With `(import std/i64 :as w)`, use `(w/literal "0")` for an exact pattern or `(:range (w/literal "-7") (w/literal "7"))` for an inclusive interval.

For a text subject use quoted literal arms and a final unguarded wildcard, as in `(match cmd ("run" :when ready 1) ("run" 2) (_ 0))`.
Literals match equal UTF-16 contents across allocations.
Use `text/=` for a standalone comparison.
Group alternatives as `((:or "run" "exec") body)`.
An exact i64 group uses `((:or (i64/literal "-1") (i64/literal "9007199254740993")) body)`.
Both forms check alternatives left to right and evaluate a matching arm’s guard once.

When the text subject is a literal or a known local alias of one, command builds can omit nonmatching arms and their host imports.
The compiler still checks every pattern, guard and body.
Matching guards run in order until one succeeds.
A false guard falls through even if the pattern is known to match.

For an i32 subject use literal arms and a final wildcard, as in `(match n (-1 a) (0 b) (_ c))`.
Group two or more distinct literals with `((:or -1 0 1) body)`.
A matching group evaluates its guard once.
A false guard continues to the next arm.
Equivalent numeric spellings cover the same value.
The [Wasm reader](../../../../std/wasm.dx) uses this form to decode abstract heap types.

Use `(:range 48 57)` for the inclusive signed i32 interval from 48 through 57.
A range can appear as an arm, inside a top-level `:or`, or as an integer constructor field.
For i64, write both bounds as exact literals, as in `(:range (i64/literal "-9223372036854775808") (i64/literal "-1"))`.
Partially overlapping ranges select the first matching arm whose guard succeeds.
An unguarded set of ranges covering the entire signed domain is exhaustive.
Otherwise finish with an unguarded wildcard.

For a boolean subject use `(match flag (true a) (false b))`, in either arm order.
A final wildcard covers the remaining value.
A wildcard-only match still evaluates the subject.
The compiler reports the missing boolean literal for an incomplete match.

Match nullable constructor fields with `null` or [`(non-null pattern)`](#nullable-values-and-reference-patterns).
In `((Entry (non-null box)) body)` the body and any guard can use `box` at its underlying non-null type.
Use `(non-null _)` to discard the reference.
Several nullable fields form independent pattern positions.

A quoted string in an enum payload pattern matches by UTF-16 contents, as in `((Some "run") body)`.
A guarded literal can fall through to another arm matching the same string.
Cover the remaining strings with a binder or wildcard.
A wildcard on the enclosing constructor or match also covers them.

Match an i32 payload with an ordinary numeric literal, as in `((Some 0) empty-case)`.
Match an i64 payload with the explicit decimal-string form, as in `((Some (i64/literal "9007199254740993")) large-case)`.
A later binder can handle every other integer.
Repeated equivalent literals are reachable only while earlier guards can fall through.

`(:as pattern name)` binds the whole matched value alongside the names in `pattern`.
Use it in an enum payload, a record field, or around an entire enum, record, reference or scalar arm.
In an integer match, `((:as (:range 48 57) ch) (- ch 48))` binds the digit character code.
A guarded scalar arm can use that same binding in both its guard and body.
For example, `(:as (non-null item) original)` binds `item` at its non-null type and `original` at the subject’s declared type.
`(:as _ value)` can capture an opaque enum without inspecting its cases.
Outside the declaring namespace, a guarded wildcard still needs an unguarded fallback.
The checker reports the missing pattern as `_` without naming any private cases.
For example, `{item (:as (Some x) opt)}` binds both `x` and its enclosing option.
The new name has the declared type of the field and follows the ordinary duplicate-name and guard rules.

A boolean subject accepts `(:or true false)` and `(:or false true)`.
Either group is exhaustive without a guard.
With a guard, a false result continues to the next arm.
A repeated literal in the group is unreachable.

An enum payload pattern may use `true` or `false` in a boolean field.
Cover both values, use a binder or discard the field with `_`.
The checker tracks combinations of boolean values across fields, including inside nested constructors.

A constructor pattern can appear in any enum-typed payload.
In `(match v ((Some (Ok x)) x) ((Some (Err _)) 0) ((None) 0))`, the two `Some` arms cover distinct inner constructors.
A name binds one field and must be unique across the entire pattern.
Use `_` to ignore a field of any type.
An arm that adds no values to those already covered is rejected.

A misspelled case in `variant`, `variant/fn` or a pattern can receive a [spelling suggestion](commands.md).
For example, when a function returns `(option/T i32/T)`, writing `(variant _ Smoe 42)` suggests `Some`.
A nested pattern uses the enum of the current payload.
The checker considers only visible cases of the resolved enum and omits ties.
Parameter and record field defaults consider only cases without payloads.

Declare a file-local enum with `(enum/private State (Idle) (Busy i32/T))` or a generic one with `(enum/private (Tree T) (Empty) (Node T (Tree T)))`.
Inside the file, use the ordinary `variant` and `match` forms.
Each private enum has its own identity and constructor labels.
Public interfaces may use a type parameter with the same name.
In an applied type such as `(Tree T)`, the head always resolves to the nominal type constructor.

Declare a public enum with module-private cases using `(enum/opaque (T Item) (Empty) (Held Item))`.
Clients can name the type, pass it through functions and bind it as a whole inside another pattern.
Construction and constructor patterns require the declaring module, including nested patterns, alternatives and generic specializations.
A type alias preserves that ownership.
The hidden payload can contain file-private types.

### Array patterns

Use `(:array)` for an empty array and `(:array first second)` for exactly two elements.
Brackets such as `[first second]` still match a pair.
The subject must have type `(array/T A)`.
Its expression runs once.
Each arm checks the length before reading any elements.
A final `:rest` ignores zero or more elements without allocating a slice.
Write it once at the end.
For example, `(:array first :rest)` matches every nonempty array and `(:array :rest)` matches every array, including an empty one.

In the self-hosted compiler, write `(:array first :rest tail)` to bind the remaining elements as an array of the same type.
The suffix can be empty.
The guard and body share one shallow copy, so writing a slot in `tail` leaves the original slot unchanged.
Referenced elements still have the same identity.
Use `(:array :rest all)` to copy the entire subject or `:rest _` to ignore the suffix without copying it.
For a range with computed bounds, use [`array/slice`](standard-library.md#arrays).

The checker combines length and element coverage.
These two arms cover every length, so a trailing wildcard would be unreachable.
The [hello command](../../../../app/hello.dx) uses the same pattern.

```dx
(fn/private (first-or A) [(items (array/T A)) (fallback A)] A
  (match items
    ((:array) fallback)
    ((:array first :rest) first)))

(test "the prefix can have an empty remainder"
  (and (= (first-or (array/literal _) 42) 42)
    (= (first-or (array/literal _ 42) 0) 42)
    (= (first-or (array/literal _ 42 7) 0) 42)))
```

An exact arm can precede a more general prefix.
Put a wildcard last when lengths or element values remain uncovered.

```dx
(fn/private score [(args (array/T text/T))] i32/T
  (match args
    ((:array) 0)
    ((:array (:or "list" "show")) 1)
    ((:array "list" :rest) 3)
    ((:array "open" path) :when (> (text/code-unit-length path) 0) 2)
    (_ -1)))

(test "a command pattern checks arity and content"
  (and (= (score (array/literal _)) 0)
    (= (score (array/literal _ "show")) 1)
    (= (score (array/literal _ "list")) 1)
    (= (score (array/literal _ "list" "extra")) 3)
    (= (score (array/literal _ "open" "file.dx")) 2)
    (= (score (array/literal _ "open" "")) -1)
    (= (score (array/literal _ "show" "extra")) -1)))
```

Elements can use the same nested patterns as enum payloads.
For example, `(Some (:array x))` extracts the only item in a present array.
Use `(:as (:array x) xs)` to keep the array itself.
A guard can mutate an array.
A successful guard keeps the bindings it saw, while a failed guard lets later arms inspect the updated elements.
See [copy](../../../../app/copy.dx) and [cat](../../../../app/cat.dx) for command argument handling.

### Byte patterns

Match a `byte-array/T` or `immutable-byte-array/T` buffer with `(:bytes)` for empty, `(:bytes a b)` for exactly two bytes or `(:bytes a b :rest)` for at least two.
A trailing `:rest` ignores the remainder without copying it.
For mutable buffers the self-hosted compiler also accepts `(:bytes tag :rest payload)`, where `tag` is an `i32/T` and `payload` is a fresh `byte-array/T`.
The length check precedes the reads, so a short buffer safely falls through.
Use [array patterns](#array-patterns) for an `(array/T i32/T)`.

Each bound byte is an unsigned value represented as `i32/T`.
Literal patterns and both endpoints of a `:range` must be integers from 0 through 255.
The checker uses that range when checking coverage.
For example, these arms cover every possible buffer.

```dx
(fn/private leading-byte [(data byte-array/T)] i32/T
  (match data
    ((:bytes) -1)
    ((:bytes (:range 0 127) :rest) 0)
    ((:bytes (:as (:range 128 255) high) :rest) high)))

(test "byte patterns read the high bit without sign extension"
  (and (= (leading-byte (byte-array/literal)) -1)
    (= (leading-byte (byte-array/literal 127 255)) 0)
    (= (leading-byte (byte-array/literal 128)) 128)
    (= (leading-byte (byte-array/literal 255 0)) 255)))
```

The [Wasm reader](wasm-reader.md) uses a fixed eight-byte prefix to recognize a valid header.
The [WebSocket reader](../../../../std/websocket.dx) uses `(:bytes _ _ (:range 128 255) :rest)` to reject an invalid high bit as soon as the third byte arrives.

### Raw 16-bit patterns

Use `(:u16 ...)` with `u16-array/T` or `immutable-u16-array/T`.
Each slot binds an unsigned `i32/T` from 0 through 65535.
Literal and range patterns use the same bounds.
A raw pattern cannot match a `text/T` subject directly.

Both packed widths support exact lengths, bare `:rest` and `:rest _`.
Only a mutable subject supports a named suffix, which receives an independent copy before the guard runs.

```dx
(fn/private high-bit [] bool/T
  (match (immutable-u16-array/literal 65535 32768 1)
    ((:u16 65535 next :rest) (= next 32768))
    (_ false)))
```

### Parameterized enums

Declare type parameters on the enum name.
Apply the name to concrete types anywhere a type annotation or constructor owner is accepted.

```lisp
(enum (Option T) (None) (Some T))
(enum (List T) (End) (Link T (List T)))
(fn someInt [(n i32/T)] (Option i32/T) (variant (Option i32/T) Some n))
```

Each application has a distinct source type.
Matching a value of type `(Option i32/T)` binds an i32 in the `Some` arm.
Arity and payload annotations are checked even for unused declarations.
The compiler emits one concrete enum definition per referenced specialization.
Recursive declarations can reuse or permute their parameters.
A recursive cycle that wraps a circulating parameter in another type is rejected because it would require unbounded specialization.

When a result or parameter fixes a generic constructor’s type arguments, write the owner directly, as in `(variant option/T None)` or `(new pair/T first second)`.
In a local initializer, `(variant option/T Some 42)` and `(new pair/T 42 true)` infer their type arguments from the operands.
Supply explicit type arguments when a parameter remains unknown, as in `(variant (option/T i32/T) None)`.

For a mix of fixed and inferred types, use [partial type arguments](#partial-type-arguments) on the record or enum name.
With `std/pair` imported as `p` and `std/result` as `r`, these expressions each infer `i32/T` for the first slot.

```dx
(new (p/T _ bool/T) 42 true)
(variant (r/T _ text/T) Ok 42)
```

The expected type can supply a missing slot even when the selected variant or an omitted optional field provides no value for it.
Branches with the same nominal type share evidence.
Written slots must agree across branches, including slots that have no effect on the stored fields.
See [constructor tests](../../../../tests/partial-constructors.test.dx).

### Inferring the enum name

Use `(variant _ Case payload ...)` when the expected type identifies the enum.
A declared return type, a typed parameter or a sibling branch can supply it.
In this example the first branch supplies the payload type and the second supplies the enum name.

```dx
(import std/option :as o)

(test "the first branch supplies the item type"
  (let v (if true (variant _ Some 42) (variant o/T None))
    (= (o/value-or v 0) 42)))
```

When the body returns the local directly, the standalone checker can use the enclosing return type.
For example, a function returning `(o/T i32/T)` can use `(let v (variant _ None) v)`.

If the body uses the local in another expression, keep the enum name in the initializer as in `(let v (variant o/T Some 42) (o/value-or v 0))`.
A case name alone cannot select an enum.
In `(variant (r/T _ text/T) Ok 42)`, the hole requests only the missing type argument.
A whole-owner hole can also receive the result context from `try/result`.
Opaque enums still restrict construction to their defining module.

Source diagnostics point to the case name for unknown cases and arity errors, including nested patterns.
When a constructor argument has the wrong type, the error points to the offending argument.
An unresolved enum name points to the written `_`.

### Constructor functions

Write `(variant/fn Owner Case)` to get a function that accepts the payloads in order and returns the enum.
A case with no payload gives a zero-argument function.
Use `variant` for a value and `variant/fn` for a callback.

For a case with [checked callback payloads](language.md#host-access-bounds), apply the constructor immediately, bind it to a local name or pass it to a matching helper parameter.
The helper must enforce at least the restrictions of each checked slot.
A plain arrow type loses those requirements.
A local alias keeps the declared requirements at every specialization, including calls through `apply`.

```dx
(import std/array)
(import std/option :as o)

(test "map wraps every value in Some"
  (let items (array/map (array/literal _ 41 42) (variant/fn o/T Some))
    (match (array/get items 1) ((Some 42) true) (_ false))))
```

Here `array/map` supplies the callback input type.
To fix one signature at the binding, supply the complete owner as in `(variant/fn (o/T i32/T) Some)`.
A callback with a known enum result can use `(variant/fn _ Some)`.
Generic aliases and partially specified owners work too.
See [std/csv](../../../../std/csv.dx) for `result/map-error` with a typed error constructor.
The compiler shares the generated function body across uses of the same case and concrete enum type.

An unannotated local binding of `(variant/fn Owner Case)` can specialize at each use when `Owner` names a generic enum or generic alias.
A direct call, `apply`, or a receiving callback signature can supply the types.
The expected result can even supply a parameter missing from the payload, as for `None`.
With no evidence, the diagnostic points to the owner at the binding.

```dx
(import std/option :as o)

(test "one case reference wraps a number and a flag"
  (let/* [
    (wrap (variant/fn o/T Some))
    (number (wrap 42))
    (flag (apply wrap true))]
    (and (= (o/value-or number 0) 42)
      (o/value-or flag false))))
```

To keep the error type fixed while varying the success type, write an underscore for the success type.

```dx
(import std/result :as r)

(test "one success constructor keeps text errors"
  (let ok (variant/fn (r/T _ text/T) Ok)
    (and (= (r/value-or (ok 42) 0) 42)
      (r/value-or (apply ok true) false))))
```

Each underscore introduces an independent type parameter, even inside a nested type.
If a call leaves one unresolved, the diagnostic points to that underscore.
Written types come from the enclosing scope.
For example, inside a function generic over `E`, the binding for `(variant/fn (r/T _ E) Ok)` has type `(-> T0 (r/T T0 E))`.

Direct calls need no closure.
When passed as a value, each binding has its own function object per concrete signature.
An alias of the binding shares that object.
Writing a second `variant/fn` expression creates a separate value, even for the same case and signature.

Calling a constructor immediately with `apply` uses the same type inference and emits the same construction as `variant`.
No closure is allocated for the constructor.
Supply one positional argument per payload.
The arguments run once in written order.
An expected enum or a sibling branch can supply the owner for `_`.

```dx
(import std/option :as o)

(test "a payload and an empty case share the inferred option type"
  (let item (if true
    (apply (variant/fn _ Some) 42)
    (apply (variant/fn o/T None)))
    (= (o/value-or item 0) 42)))
```

### Constructor aliases

A generic alias that resolves to a generic record or enum can supply fixed types and leave others for inference.
When the operands or surrounding expression determine all the alias parameters, use the bare name.
Both constructors below infer `i32/T`.

```dx
(import std/result :as r)
(import std/pair :as p)

(type/alias (Reply A) (r/T A text/T))
(type/alias (Entry A) (p/T text/T A))

(fn answer [] (Reply i32/T)
  (let entry (new Entry "count" 42)
    (variant Reply Ok (get entry second))))
```

To provide some types explicitly, write one slot per alias parameter in declaration order.
For an alias `Swapped A B` of `(p/T B A)`, write `(new (Swapped _ bool/T) true 42)`.
A bare name requests inference only in constructor position.
A parameter or result annotation still needs a fully applied type such as `(Reply i32/T)`.
An empty application like `(Reply)` is an arity error.

The alias may reorder, nest or repeat its parameters.
For example, `(type/alias (Both A) (p/T A A))` requires both fields to have the same type.
The first field can supply a type for the second or vice versa.
An unresolved type points to the written underscore or, for a bare constructor, the name as spelled in the caller.
An alias preserves the original record or enum’s visibility.
See [alias constructor tests](../../../../tests/alias-constructors.test.dx).

### Match dispatch

A match evaluates its subject once.
The [Wasm emitter](../../../../compiler/emit.dx) can turn an unguarded set of i32 literals followed by a wildcard into a single `br_table`.
It subtracts the smallest label and routes gaps and outlying values to the wildcard.
Labels can appear in any order and several alternatives can share a body.
For example, `(match n ((:or 2 -2 1) 10) (0 20) (_ 30))` returns 30 for the gap at −1.

A sequence of literals starting at zero can branch directly to surrounding blocks when every arm, including the wildcard, leaves with `()` or the same i32 constant.
The table uses the existing block labels, so it can exceed the usual 256-entry limit without nesting a new block for each arm.
The [block tests](../../../../tests/standalone/block.test.dx) check selector effects and outer and inner exits.

A flat enum match can dispatch on the tag when at least three named arms bind or ignore their payloads.
Only the selected arm reads its fields.
Guards, nested payload tests and sparse labels keep ordered checks.

The emitter can skip impossible lengths for a run of at least twelve unguarded text literals, including alternatives within a single `:or`.
It compares the UTF-16 length directly when the literals have one length and can use a `br_table` on the low three length bits otherwise.
Matching lengths still require exact comparisons in source order.
A guard or binding ends the run.
See the [executable pattern tests](../../../../tests/standalone/pattern.test.dx).

## Nullable values and reference patterns

Use `(non-null pattern)` to match the contents of a typed nullable reference.
Supply exactly one child pattern, using `_` if you only need the presence test.
When the subject is an enum, `non-null` can instead name one of its constructors.
dX checks for null before reading fields, testing a tag or accessing an element.
The inner pattern follows the rules of the underlying type, including field visibility.
If a nullable record match misses a field combination, the diagnostic includes the enclosing `non-null` pattern.
An unguarded pair of `null` and `(non-null name)` arms uses one Wasm null test in either order.
The same applies when the binder is `_`.

```dx
(struct Reading [(valid bool/T) (value i32/T)])

(fn score [(reading (Nullable Reading))] i32/T
  (match reading
    (null 0)
    ((non-null {valid true value n}) n)
    ((non-null {valid false}) -1)))

(test "a missing reading differs from an invalid reading"
  (and (= (score (ref/null Reading)) 0)
    (= (score (ref/nullable (new Reading false 42))) -1)
    (= (score (ref/nullable (new Reading true 42))) 42)))
```

Omitting the last arm leaves `(non-null {valid false})` uncovered.
Omitting the first leaves `null` uncovered.
Use `(non-null (:as {valid true} row))` to keep the whole non-null record.
For erased references such as `(Nullable eq/T)`, `(non-null x)` establishes presence alone.
Use a [reference pattern](#reference-patterns-and-checked-casts) to test a specific heap type.

Guards also work on nullable-reference patterns.
In `((non-null x) :when (> (get x n) 0) x)`, both the guard and the body see the non-null type of `x`.
A false guard continues with the original reference.
Cover null and non-null with unguarded arms or a final wildcard.

Use `(Nullable (FnRef i32/T i32/T))` for a callback that may be absent.
With `Step` as an alias for `(FnRef i32/T i32/T)`, `(ref/null Step)` constructs the absent value and `(ref/nullable (ref/func inc))` constructs a present one.
In `(match callback (null -1) ((non-null step) (step 41)))`, the binding `step` retains the full signature.
Default-initialized arrays of optional callbacks contain nulls.
Use `ref/is-null` to test presence.
Wasm excludes function references from `ref.eq`, so dX rejects `ref/same` on either form.

### Null-only internal references

Use `(Nullable none/T)` for Wasm `nullref` in the self-hosted compiler.
Its only value is null, so a single unguarded `null` arm is exhaustive.
The non-null type `none/T` represents Wasm `(ref none)` and has no values.
Requiring a non-null value from a null-only reference traps.

```dx
(global empty (Nullable none/T) (ref/null none/T))
(fn absent [(x (Nullable none/T))] bool/T
  (match x (null true)))
```

A null-only reference can widen to a nullable internal reference, including a nullable record or array.
Function references, external handles and exception references have separate heap hierarchies.
A null of a wider static type needs a checked cast to narrow it.
For example, `(ref/cast (Nullable none/T) x)` traps on a non-null `any/T` value.
See the [null-only tests](../../../../tests/standalone/none.test.dx) for aliases and array copies.

### Null-only external references

Use `(Nullable noextern/T)` for Wasm `nullexternref`.
Its only value is `(ref/null noextern/T)` and a single unguarded null arm is exhaustive.
The non-null type `noextern/T` has no values.
A null-only external reference widens to `(Nullable extern/T)`.
Use `(ref/test (Nullable noextern/T) handle)` to check a nullable host handle before narrowing it with `ref/cast`.
Cross into the internal heap explicitly with `any/of-extern`, which returns `(Nullable any/T)` for a nullable input.
See the [external reference tests](../../../../tests/standalone/noextern.test.dx) for aliases, globals and array copies.

### Null-only function references

Use `(Nullable nofunc/T)` for Wasm `nullfuncref`.
Construct its only value with `(ref/null nofunc/T)`.
The non-null type `nofunc/T` has no values.
A null-only function reference can widen to `funcref` or any nullable native `FnRef` signature.
A dX closure of type `(-> i32/T i32/T)` belongs to the internal heap and uses a different null.

Joining a null-only value with a non-null value from the same hierarchy infers the nullable type of the latter.
For example, `(if enabled (ref/func identity) (ref/null nofunc/T))` preserves the signature of a concrete callback.
Use `ref/require-non-null` before calling the result.
See the [callback tests](../../../../tests/standalone/nofunc.test.dx) for choices, casts and array copies.

### Null-only exception references

Use `(Nullable noexn/T)` for Wasm `nullexnref`.
Its only value is `(ref/null noexn/T)` and the non-null type `noexn/T` has no values.
A null-only exception reference widens to `(Nullable exception)`.
Use `(ref/test (Nullable noexn/T) x)` to test for null within the exception heap.
A caught exception fails that test and a cast to the same target traps.
See the [exception tests](../../../../tests/standalone/noexn.test.dx) for array copies and rethrowing a caught value.

### Null-only continuation references

With stack switching enabled, use `(Nullable nocont/T)` for Wasm `nullcontref`.
Its only value is `(ref/null nocont/T)` and the non-null type `nocont/T` has no values.
The nullable form widens to any nullable `cont/T` signature.
A choice between a concrete continuation and this null preserves the continuation’s signature.
Use `ref/is-null` or a null pattern to inspect the value.
Wasm forbids `ref/test` and `ref/cast` on continuation types.
See the [continuation tests](../../../../tests/continuation-recovery.mjs) for linked globals and traps.

### Erased continuation references

Use `contref/T` for a non-null Wasm `(ref cont)` and `(Nullable contref/T)` for `contref`.
A typed continuation can widen to either form.
A nullable continuation or a null-only value requires the nullable form.
Erasing the signature preserves the reference without consuming the continuation.

```dx
(fn erase [(k (cont/T i32/T))] contref/T k)
```

Keep the typed value if you need to resume or bind it later.
A null check on the erased value cannot recover its signature.
The compiler rejects casts back to a typed continuation.

### General internal references

The self-hosted compiler uses `any/T` for Wasm `(ref any)` and `(Nullable any/T)` for `anyref`.
Use these types when a Wasm interface accepts internal references outside the equality hierarchy.
The name refers to a Wasm heap type.
It does not erase arbitrary dX values such as `i64/T` or native function references.

`any/of-ref` widens an equality reference and preserves its identity and nullability.
For example, `(any/of-ref (ref/null i31/T))` has type `(Nullable any/T)`.
An alias such as `(import std/any :as internal)` also exposes `internal/T` and `internal/of-ref`.
Use [explicit conversions](wasm-interop.md#converting-host-references) for external handles.

To compare a value with `ref/same`, first check `(ref/test eq/T value)` and narrow with `(ref/cast eq/T value)`.
A host object can be present and still fail this test.
A cast traps if the test would fail.
Use `(Nullable eq/T)` as the target to accept null as well.
See the [reference tests](../../../../tests/standalone/any.test.dx) for casts and widening copies.

Use `(:is eq/T x)` to bind an equality reference in a match on `any/T` or `(Nullable any/T)`.
A concrete pattern can narrow the value directly.
For example, this function reads a single integer from an array, extracts a packed integer or distinguishes other equality references from host objects.

```dx
(fn read [(value (Nullable any/T))] i32/T
  (match value
    (null 0)
    ((:is (array/T i32/T) (:array n)) n)
    ((i31 n) (i32/from-i31 n))
    ((:is eq/T _) -1)
    (_ -2)))
```

The match evaluates its input once.
A failed guard continues with the same reference and later projections see any mutations.
The `struct`, `array` and `i31` arms together cover `eq/T`.
They leave other non-null `any/T` values uncovered, so keep a fallback even when null has its own arm.
See [checked pattern tests](../../../../tests/standalone/any.test.dx) and the [host object cases](../../../../tests/cli-diagnostics-patterns.mjs).

### Reference patterns and checked casts

The cast checker recognizes types with a stable Wasm identity.
When extending it, first compare independent producer and consumer modules with the same and different source types.
Include an unused type argument or an empty array to exercise identity independently of stored values.
The compiler records package names during type resolution and emits the markers with each Wasm recursion group.
[Cast eligibility](../../../../compiler/reference.dx) · [Heap type emission](../../../../compiler/layout.dx) · [Enum linking tests](../../../../verify/nominal-enums.mjs)

Use `(eq/of-ref obj)` to give a record, enum, array, text, `byte-array/T`, closure or i31 the common type `eq/T`.
A nullable reference widens to `(Nullable eq/T)`.
Widen both sides to compare different source types with `ref/same`, or widen each element in `(array/literal eq/T (eq/of-ref box) (eq/of-ref items))`.
An imported function can accept and return `eq/T`.
dX closure objects support widening.
Native Wasm function references have a separate heap hierarchy.

Use `(:is Type pattern)` to inspect a value after a successful runtime type test.
The subject can have type `eq/T` or `any/T` with either nullability.
Use a non-null target with the same runtime identity requirements as `ref/cast`.
The abstract targets `structref`, `arrayref` and `i31/T` also work with `:is`.
A null or a different type skips the inner pattern.
A failed field test leaves the rest of that type available to subsequent arms.

```dx
(namespace events
  (struct Count [(valid bool/T) (value i32/T)]))

(fn count [(event eq/T)] i32/T
  (match event
    ((:is events/Count {valid true value n}) n)
    ((:is events/Count {valid false}) 0)
    (_ -1)))

(test "a checked record pattern leaves room for other event types"
  (and (= (count (eq/of-ref (new events/Count true 42))) 42)
    (= (count (eq/of-ref (new events/Count false 42))) 0)
    (= (count (eq/of-ref "unknown")) -1)))
```

Use `(:is events/Count (:as {valid true} row))` to bind the record itself.
A guard can mutate a field through this binding.
Later arms see the updated fields if the guard fails.
Field access still respects the defining namespace’s visibility rules.
Even after covering every `events/Count`, the match must handle other structs and the remaining heap kinds.

[More examples](../../../../tests/checked-patterns.test.dx) combine checked types with enum constructors, array lengths, packed bytes, text literals and alternatives.

Use `(struct s)` for a WasmGC struct.
Records, enum values and closure objects can bind as `structref`.
The binding supports identity comparison and widening to `eq/T`.
An unguarded arm for each of `(struct _)`, `(array _)` and `(i31 _)` covers a non-null `eq/T`.
Include `null` for `(Nullable eq/T)`.
A guard only selects an arm when its predicate succeeds, so its kind remains available to subsequent arms.

Match an unknown WasmGC array with `((array a) (array/length a))` on an `eq/T` or `(Nullable eq/T)` subject, including inside enum fields.
The name has type `arrayref`.
Its length counts Wasm elements, so `"A🙂"` has length three and a two-byte `byte-array/T` buffer has length two.
Use `(array _)` to check the heap kind alone.

Use `(ref/test non-null-funcref value)` to check whether a function reference is present without checking its signature.
`(ref/cast non-null-funcref value)` returns the same reference or traps on null.
The target `funcref` also accepts null.
Neither target accepts a reference from another heap hierarchy.

A function reference can be tested with `(ref/test (FnRef bool/T bool/T) value)` or narrowed with `ref/cast`.
The input can be erased or typed, including nullable function references.
The target accepts scalar parameter and result types (i32, i64, f32, f64, v128, bool and unit), abstract references (`any/T`, `none/T`, `eq/T`, `i31/T`, `arrayref`, `structref`, `exception`), erased function references and nested `FnRef` types.
The checker examines every nested parameter and result.
For records, enums and arrays, the same eligibility rule applies as for a direct cast to that concrete type.
This includes package records with a stable nominal identity, generic package enums whose arguments retain their identity and arrays of supported scalars, packed types, abstract references, functions or package types.
A top-level record without a package identity cannot be used as evidence of a callback signature.
A callback can accept or return `text/T` or `byte-array/T`, including nullable forms.
A closure inside the signature must have stable runtime identity for every parameter and its result, including nested callbacks.
A nullable target preserves null.
For a non-null target, `(apply (ref/cast (FnRef i32/T i32/T) f) 42)` calls the original function or traps at the cast.
The function and equality-reference hierarchies are checked separately.

A higher-order callback can be narrowed in the same way.
This example invokes a relay only when it accepts and returns a step with the expected signature.

```dx
(type/alias Step (FnRef i32/T i32/T))
(type/alias Relay (FnRef Step Step))

(fn run-relay [(f funcref) (step Step)] i32/T
  (match f
    ((:is Relay relay) (apply (relay step) 41))
    (_ -1)))
```

A relay accepting a nullable step has a different signature, as does a relay accepting a boolean function.
A nullable outer target such as `(Nullable Relay)` allows the relay itself to be absent.

Use `((:is (FnRef bool/T bool/T) f) (apply f true))` to test and bind a callback in one arm on a `funcref` or `non-null-funcref` subject.
A guarded arm can fall through.
An unguarded arm covers that signature, including aliases.
Use `(non-null _)` for all other present functions, plus a null arm for a nullable subject, or use a fallback.
The same pattern works in an enum field, including alternatives that agree on the binding’s type.
In a record pattern, `{callback (non-null _)}` tests presence while `{callback non-null}` binds the field to a local named `non-null`.
Use parentheses for heap classes too, as in `{value (array _)}`.

A factory can return a closure that captures state.
The `:is` pattern checks the native function signature before calling it.
The captured values stay inside the returned closure.

```dx
(type/alias Step (-> i32/T i32/T))
(type/alias Factory (FnRef i32/T Step))

(fn/private make-step [(delta i32/T)] Step
  (lambda [n] (+ n delta)))

(fn/private run [(f funcref)] i32/T
  (match f
    ((:is Factory make) (apply (make 2) 40))
    (_ -1)))

(test "an erased factory returns a captured closure"
  (= (run (ref/func make-step)) 42))
```

The same rule covers a native function taking a closure and an array of closures.
An `(array/T (-> bool/T i32/T))` cannot pass as an `(array/T (-> i32/T i32/T))`, even when empty.
Element nullability also matters.
See the [array tests](../../../../tests/reference-arrays.test.dx).

Use `(:is Step step)` on an `eq/T` value to recover a closure with a known signature.
The binding refers to the original closure, including its captured environment.
A closure belongs to the struct hierarchy, so put the specific arm before a general `(struct _)` arm.

```dx
(type/alias Step (-> i32/T i32/T))

(fn offset [(delta i32/T)] Step
  (lambda [n] (+ n delta)))

(fn run [(value eq/T)] i32/T
  (match value
    ((:is Step step) (step 40))
    (_ -1)))

(test "recover a captured function"
  (let value (eq/of-ref (offset 2))
    (and (= (run value) 42)
      (! (ref/test (-> bool/T i32/T) value))
      (= (apply (ref/cast Step value) 40) 42))))
```

`(ref/cast (Nullable Step) value)` preserves null.
A non-null cast traps on null or a different signature.
An entry-local record in a parameter or result lacks stable runtime identity and makes the cast invalid.
Use `FnRef` for native function references in the separate `funcref` hierarchy.
See [closure cast tests](../../../../tests/closure-casts.test.dx).

Text and bytes have distinct packed array types.
Both patterns below narrow the original reference.
A later `(array _)` arm still covers other arrays.
Placing that arm first would make both packed patterns unreachable.

```dx
(fn size [(v eq/T)] i32/T
  (match v
    ((:is text/T s) (text/code-unit-length s))
    ((:is byte-array/T b) (byte-array/length b))
    ((array a) (array/length a))
    (_ -1)))
```

A cast tests the Wasm type.
A catch-all `(:is text/T _)` also covers `u16-array/T` because both use mutable 16-bit storage.
A literal such as `(:is text/T "ok")` covers exactly the same contents as `(:is u16-array/T (:u16 111 107))`.
Coverage compares UTF-16 code units, including both halves of a surrogate pair.
A failed guard can mutate those slots through a raw array view.
The host must still supply well-formed UTF-16 for text.
See [packed references across modules](wasm-interop.md#packed-references-across-modules).

To read the first flag only when the array has one, use `((:is (array/T bool/T) (:array first :rest)) first)`.
The pattern works on equality references at the top level and inside an enum constructor.
A remaining `(array a)` arm covers other Wasm arrays, including packed bytes and text.

An empty array still has its declared type.
This example checks both the callback signature and element nullability before writing through the original reference.

```dx
(type/alias Step (FnRef i32/T i32/T))
(type/alias Slots (array/T (Nullable Step)))

(fn install [(v eq/T) (step Step)] bool/T
  (match v
    ((:is Slots xs) :when (> (array/length xs) 0)
      (do (array/set xs 0 (ref/nullable step)) true))
    (_ false)))
```

To extract a small integer from an `eq/T` reference, write `(match value ((i31 n) (i32/from-i31 n)) (_ fallback))`.
The same pattern works inside constructors, as in `((Item (i31 n)) (i32/from-i31 n))`.
A guard can use the narrowed binding.
A failed guard leaves i31 values available to later arms.
On a `(Nullable eq/T)` subject, `null` matches absence and `(non-null x)` binds the remaining present values as `eq/T`.

Use `(Nullable T)` when T has a WasmGC heap representation, including `eq/T`.
Construct null with `(ref/null T)`, widen via `ref/nullable`, test with `ref/is-null` and narrow via `ref/require-non-null` (which traps on null).
Use `(match value (null fallback) ((non-null x) body))` for checked access.
The binding exists only in its arm and can be captured by a closure.
Numeric types and unconstrained type parameters cannot be wrapped.

Use `i31/from-i32` to keep the low 31 bits of an i32 in a WasmGC reference.
Read it with `i32/from-i31` (signed) or `i32/from-i31-unsigned`.
Two i31 references compare equal with `ref/same` when their payload bits match.

Use `(ref/same a b)` for object identity when both operands have the same GC-backed type.
Either operand can supply missing type arguments for the other.
For example, `(ref/same (variant result/T Ok 42) (variant result/T Err false))` infers `(result/T i32/T bool/T)` for both operands.
Evaluation still proceeds from left to right.
Compare text contents with `text/=` or `equal/text` from `std/equal`.
dX closures are heap objects.
Raw `funcref` values cannot be operands of Wasm `ref.eq`.

Use `(ref/cast Target value)` to narrow an equality reference.
Supported targets include `eq/T`, `i31/T`, `text/T`, `byte-array/T`, `arrayref`, `structref`, closures with stable signatures and nongeneric records and enums declared in a package.
A package record or enum application is also a target when each type argument has a stable identity.
Supported arguments include scalar types, text, bytes, i31, abstract Wasm references and named package records and enums with stable arguments.
Nullable and array layers preserve their order.
Native callback, closure and continuation arguments include the kind of callable and its ordered signature, including nested results.
An unused type argument still distinguishes applications.
Array elements can be i32, i64, f32, f64, v128, bool, unit, text, bytes, these package types, abstract references, erased function references, native callbacks or closures with supported signatures.
Continuation elements are excluded.
Array layers can nest.
Each layer and each reference element retains its nullability.
A `(Nullable Target)` annotation also accepts null.
A successful cast preserves the value and a failed cast traps.
Use `(ref/test Target value)` for a boolean with the same target and nullability rules.

Use `(ref/test :wasm/exact Target value)` to require the exact dynamic heap type.
For example, if `Child` extends `Base`, a `Child` passes `(ref/test Base value)` and fails `(ref/test :wasm/exact Base value)`.
The check distinguishes types even when the parent and child have identical fields.
`(ref/cast :wasm/exact Target value)` traps on a mismatch and returns the same reference on success.
The modifier accepts concrete record, array and native `FnRef` targets that already support ordinary casts.
The result type is [`(:wasm/exact Target)`](wasm-interop.md#exact-record-and-array-references) for a record or array and [the corresponding exact type](wasm-interop.md#exact-function-references) for a native function.
A nullable target such as `(Nullable Row)` also accepts null and gives `(Nullable (:wasm/exact Row))`.
Use `(as Row value)` to expose the ordinary record type again.
The [custom descriptors proposal](wasm-interop.md#host-function-imports) is required to execute these checks.

Package record and enum identity follows the declared name and package path across independent compilations.
In a top-level arm of a match on `eq/T` or `(Nullable eq/T)`, use `((:is geometry/Point p) (get p x))` to bind the narrowed record.
Use `_` in place of the binder to test just the type.
An unguarded arm covers that record, including aliases for it.
A subsequent `(struct s)` can still match other struct references.
The same rules apply inside enum constructors.
For example, `((:or (Left (:is geometry/Point p)) (Right (:is geometry/Point p))) (get p x))` reads the point from either constructor.
The two alternatives must give `p` the same dX type.
A narrowed enum can be matched on its visible cases.
A narrowed opaque enum can be passed to its package’s public functions.

## Generic functions

Declare type parameters on the function name.
Use distinct unqualified names such as `A` or `Item` for type parameters in functions, methods, records, enums and aliases.
Qualified names such as `i32/T`, built-in types such as `funcref` and the reserved names `Self`, `_`, `->`, `FnRef` and `Nullable` cannot be type parameters.
A call infers them from its expected result and argument types, including type arguments inside an enum.
Repeated occurrences of a parameter must agree.

```lisp
(fn (unwrap T) [(x (Option T)) (fallback T)] T
  (match x ((None) fallback) ((Some value) value)))
(fn (none T) [] (Option T) (variant (Option T) None))
(fn answer [] i32/T (unwrap (none) 42))
```

An unexported generic `fn/private` can use `_` for its entire result or within a result such as `(array/T _)`.
The compiler infers one signature from the body before checking individual calls.
In this example the result is `(-> A)` for every `A`.

```dx
(fn/private (constant A) [(value A)] _ (lambda [] value))

(test "a generic helper returns a typed closure"
  (and (= (apply (constant 42)) 42)
    (apply (constant true))))
```

The body may rely on declared bounds.
For example, with `std/equal` imported, `(fn/private (same (A equal/Eq)) [(x A) (y A)] _ (equal/same x y))` infers `bool/T`.
Without the bound the declaration fails even if all callers supply integers.
See [inferred private results](language.md#inferred-private-results) for recursion and type queries.

Write `((name Type ...) arg ...)` to specify type arguments.
A result-only parameter needs explicit arguments when the surrounding expression gives no expected type.
Each generic body is checked with abstract type parameters, including unused functions.
Concrete calls share a private Wasm function for each distinct combination of source types.
Recursive generic calls may keep or permute their arguments.
A cycle that repeatedly wraps a circulating type argument is rejected.

`and` and `or` accept boolean operands and evaluate left to right until the result is known.
`(and)` is true and `(or)` is false.
All operands are type-checked.
A non-returning first operand exits the whole expression.
For a later operand, the earlier booleans decide whether it is reached.
For example, `(and ready (trap))` returns false when `ready` is false and traps otherwise.

### Partial type arguments

In a direct generic call or a record or enum constructor, put `_` in each type slot to infer.
Give exactly one slot per declared type parameter.
This helps when only part of the result is determined by the input.

```dx
(import std/result :as r)

(fn (ok A E) [(x A)] (r/T A E) (variant r/T Ok x))

(fn answer [] i32/T
  (let result ((ok _ text/T) 42)
    (r/value-or result 0)))
```

The argument fixes `A` to `i32/T` and the explicit slot fixes `E` to `text/T`.
An expected result, sibling expression or the error type propagated by `try/result` can also constrain a hole.
Written types stay fixed.
Trait bounds apply to both written and inferred types.
A slot with no constraint produces a diagnostic at its `_`.

Each nested `_` stands for its own type.
In `(pair/T _ (array/T _))`, the first component and the array element can differ.
A written component must agree with the inferred type.
The compiler follows aliases and checks names in the caller’s scope.

```dx
(import std/result :as r)

(fn (keep T) [(value T)] T value)

(fn answer [] i32/T
  (let/* [
    (step ((keep (-> i32/T _)) (lambda [n] (+ n 1))))
    (value ((keep (r/T _ text/T)) (variant r/T Ok (step 41))))]
    (r/value-or value 0)))
```

The function input fixes `n` to i32.
The lambda body supplies the result type.
In the second binding, the written error type lets the bare `Ok` constructor infer its full result.
When the parameter is itself the type variable, the written components also guide constructors across `if` or `match` branches.
For example, `((keep (r/T _ text/T)) (if b (variant r/T Ok 1) (variant r/T Ok 2)))` supplies a common error type even though both branches succeed.
An alias can reorder the type arguments.
When the operand needs more context, give the constructor its own partial annotation, for example `(variant (r/T _ text/T) Ok 42)`.

When a written component conflicts with the value, the diagnostic points to that component.
For example, `((keep (pair/T _ bool/T)) (pair/make 42 "oops"))` points to `bool/T` and reports the actual type `text/T`.
If the component was written as an imported alias `d/Flag`, the message includes that spelling and the resolved type.
A type fixed inside an alias definition is reported at the alias use.

A hole in an unused alias parameter has no evidence, even when the other parameters are known.
The diagnostic points at that underscore.
Named function parameters require complete annotations.
See [inferred private results](language.md#inferred-private-results) for the result position.
See the [call tests](../../../../tests/partial-calls.test.dx) and [constructor tests](../../../../tests/partial-constructors.test.dx).

### Passing a local callback

A generic function can infer a callback’s input from a sibling argument and its result from the callback body.
The callback can be the last expression of a sequence or a local binding.
Labels choose parameter slots and expressions run once in written order.
When a local function accepts the same callback twice, a typed parameter can supply the signature of an earlier untyped argument.
Passing an alias in one position preserves the identity of the closure for that signature.

```dx
(fn/private (through A B) [(action (-> A B)) (value A)] B (action value))

(fn answer [] i32/T
  (let/* [
    (choose (lambda [ok] (if ok 42 0)))
    (value (through :action (let alias choose alias) :value true))]
    value))
```

### Partial local annotations

Use `_` in a local type to leave a component to the initializer.
The fixed components can supply a lambda input, a record owner or an enum argument missing from a variant payload.

```dx
(import std/result :as r)

(fn answer [] i32/T
  (let/* [
    ((step (-> i32/T _)) (lambda [n] (+ n 1)))
    ((value (r/T _ text/T)) (variant r/T Ok (step 41)))]
    (r/value-or value 0)))
```

A partial annotation on an alias can also use information from a later call.
Here the call supplies the input type of `step` and the annotation requires an integer result.
The alias and the original binding share one closure with that signature.

```dx
(fn answer [] i32/T
  (let/* [
    (keep (lambda [x] x))
    ((step (-> _ i32/T)) keep)]
    (step 42)))
```

A known part of a generic call’s result can guide its arguments.
Here the first component supplies the empty array’s element type.
The second argument determines the missing type of `n`.
This works in a named binding, a pattern or an [ascription](#partial-type-ascriptions).

```dx
(import std/pair)

(test "a pattern annotation guides an empty array"
  (let/* [
    (([items n] (pair/T (array/T i32/T) _))
      (pair/make (array/literal _) 42))]
    (= (+ (array/length items) n) 42)))
```

The annotation describes the whole value.
For example, `({first items second n} (pair/T (array/T i32/T) _))` binds the same fields by name.
Explicit call arguments retain their written types, and the compiler checks the final result against every fixed part of the annotation.

A generic parameter can carry a partial type to another call.
In the next example, the first argument to the outer `pair/make` has the expected type `(pair/T (array/T i32/T) _)`.
That guides the inner call while `42` and `true` fill separate holes.

```dx
(import std/pair)

(test "nested calls share the expected array type"
  (let ([[xs n] ok] (pair/T (pair/T (array/T i32/T) _) _))
    (pair/make (pair/make (array/literal _) 42) true)
    (and ok (= (+ (array/length xs) n) 42))))
```

When a result repeats a parameter, as in `(pair/T A A)`, both positions can supply information about `A`.
A partial explicit type argument can supply further components.
All fixed components must agree.
See the [binding tests](../../../../tests/partial-locals.test.dx) for reordered aliases and named arguments.

A compound parameter can guide a generic call even when some of its components are unknown.
In `empty`, the result type fixes `A` to `(array/T i32/T)`.
That gives `pair/make` enough information to type the empty array.
The second argument supplies `bool/T` for `B`.

```dx
(import std/pair)

(fn (first A B) [(row (pair/T A B))] A
  (get row first))

(fn empty [] (array/T i32/T)
  (first (pair/make (array/literal _) true)))

(test "the result guides the first component"
  (= (array/length (empty)) 0))
```

The same inference applies to a generic call that initializes a compound record field.
A type alias keeps the meaning of names in its declaration, even if the caller uses a type parameter with the same name.

A later argument can complete an earlier generic call.
Here the empty array in the row needs an element type.
The fallback fixes `A` to `(array/T i32/T)`, while `true` supplies `B`.
The function returns the empty array from the row.

```dx
(import std/pair)

(fn (choose A B) [(row (pair/T A B)) (fallback A)] A
  (get row first))

(test "a later argument determines the array element type"
  (let xs (choose (pair/make (array/literal _) true) (array/literal _ 42))
    (= (array/length xs) 0)))
```

The hint reaches the last expression of `do`, the body of `let` or `let/*` and the result arms of `if` and `match`.
In the example above, replacing the empty array with `(if true (array/literal _) (array/literal _))` still infers `i32/T` for both element types.
The same hint reaches both value operands of `(select (array/literal _) (array/literal _) true)`.
Evaluation stays eager and proceeds from left to right, with the condition last.
Initializers, earlier statements, conditions and guards keep their own type contexts.

A branch that produces an array can also determine the type of an empty array in another branch, in either order.
A branch that exits cannot supply that type.

```dx
(fn count [(flag bool/T)] i32/T
  (let xs (match flag
    (true (array/literal _))
    (false (array/literal _ 42)))
    (array/length xs)))

(test "a sibling arm supplies the array element type"
  (and (= (count true) 0) (= (count false) 1)))
```

Two calls passed to a function or stored in different fields of a record can each supply a component the other needs.
Here `left` gives the second component its element type and `right` gives the first component its element type.

```dx
(import std/pair)
(struct (Rows A B) [(left (pair/T A B)) (right (pair/T A B))])

(test "record fields share component types"
  (let rows (new Rows
    (pair/make (array/literal _) (array/literal _ true))
    (pair/make (array/literal _ 42) (array/literal _)))
    (let {left [xs flags] right [ns ys]} rows
      (and (= (array/length xs) 0) (array/get flags 0)
        (= (array/get ns 0) 42) (= (array/length ys) 0)))))
```

Named fields and arguments run once in written order.
An early return skips later expressions even when their types guided inference.
See the [evaluation order tests](../../../../tests/partial-locals.test.dx).

Each initializer runs once in the scope of the preceding bindings.
The new name becomes visible after its type is complete.
Ordinary uses in the body cannot fill a hole.
For example, `(let (xs (array/T _)) (array/literal _) (array/length xs))` needs an explicit element type on either the binding or the literal.
An initializer that always exits supplies no type evidence.
Use a complete annotation in that case.

A lambda used once in a final call can also use the call arguments to fill missing input types, even across independent bindings.
This works with either call spelling.
Each argument is checked once.
The compiler checks the completed signature against both the binding and the lambda annotations.

```dx
(import std/result :as r)

(test "a call supplies the input and the binding supplies the error type"
  (let value
    (let (wrap (-> _ (r/T _ bool/T)))
      (lambda [x] (variant _ Ok x))
      (apply wrap 42))
    (= (r/value-or value 0) 42)))
```

The call determines that `x` has type `i32/T`.
The `Ok` payload then supplies the missing result component.
Use `dx type` on each underscore to inspect its inferred type.
If a call argument mentions the function itself, or the body uses it more than once, supply the inputs explicitly.

Each hole is independent, including in reordered aliases.
An unused alias parameter cannot be inferred.
The same rule applies to [partial private results](language.md#inferred-private-results).
See the [local binding tests](../../../../tests/partial-locals.test.dx).

### Partial type ascriptions

Use `(as Type expression)` to guide inference without naming a local.
Each `_` can represent a different type.
As with a [partial local annotation](#partial-local-annotations), an immediately applied lambda can take missing input types from the arguments.
For example, `(apply (as (-> _ i32/T) (lambda [x] (+ x 1))) 41)` infers `i32/T` for `x`.

```dx
(import std/result :as r)

(fn answer [] i32/T
  (r/value-or
    (as (r/T _ text/T)
      (variant r/T Ok (apply (as (-> i32/T _) (lambda [n] (+ n 1))) 41)))
    0))
```

The inner annotation supplies the parameter type for `n`.
The outer one supplies the error type missing from `Ok`.
Neither ascription changes the runtime value.
The compiler checks the operand once and erases the annotation before emitting Wasm.

A direct empty array literal and an expression that always exits cannot determine a missing element type.
Choose a complete annotation in those cases.
Global and segment constant expressions also need complete types.
A partial [array type](standard-library.md#arrays) guides the elements too.
For example, `(as (array/T (r/T _ text/T)) (array/literal _ (variant r/T Ok 42)))` supplies the absent error type.
See the [executable tests](../../../../tests/partial-ascriptions.test.dx).

## Function values

Call a local function value with ordinary call syntax, as in `(step acc item)`.
A parameter, let binding, or captured variable shadows a top-level function of the same written name.
Calling a non-function binding is a type error.
Use `apply` when the callee is an expression, as in `(apply (make-step seed) item)`.
Both forms support tail calls.

A monomorphic function name is a typed function value.
Pass it as a callback, as in `(list/filter-map items convert)`, or invoke it with `(apply convert item)`.
A local binding of the same name takes precedence, including inside nested lambdas.
Imported functions use their file-local qualifier.
A defining module can return its private function as a callback.
When a named function escapes as a value, the compiler shares one closure adapter per target.
If `apply` can resolve the name statically, it emits a direct call.

An unannotated `let` or `let/*` binding of a bare generic function name keeps its type parameters.
Each call, `apply` or callback use chooses its own types.
The alias retains the declaration it referred to when bound, even across shadowing and nested lambdas.
An alias of an alias works the same way.

If a declaration requires a [bounded callback](language.md#host-access-bounds), use the alias for direct calls or `apply`.
Every alias retains the requirement, including inside a lambda.
Such helpers cannot be passed on as unrestricted function values.

```dx
(import std/iter)
(import std/vector)

(fn flatten [(rows (vector/T (vector/T i32/T)))] (iter/T i32/T)
  (let walk iter/of-vector
    (iter/flat-map (walk rows) walk)))

(test "a generic alias walks rows and elements"
  (let rows ((vector/create (vector/T i32/T)))
    (do (vector/push rows (vector/of-iter (iter/range 1 4)))
      (= (iter/fold (flatten rows) 0 (lambda [acc n] (+ acc n))) 6))))
```

Here `walk` takes a vector of vectors at the first call and a vector of integers as the callback.
Trait requirements are checked at each use.
An unused alias needs no specialization.
Returning it or storing it as a value needs enough context to determine a concrete function signature.
A binding with a type annotation fixes one signature.
Computed initializers keep one signature.
A lambda that returns a parameter directly or forwards its parameters to a generic function can qualify for independent specialization as described below.
`ref/func` continues to name a declaration directly.

Use `./dx type FILE LINE COLUMN` on the binding or initializer to see the generic signature and on a call to see its specialization.

In command builds a local alias of a known function or constructor can be called directly.
This also works across chains of immutable bindings and for calls inside a capturing lambda.
The compiler keeps a function value when it escapes.
A selection between different functions at runtime still calls the selected value.

A binding such as `(let f (do (log 1) increment) (f (f 40)))` calls `log` once, before either call to `increment`.
A computed callee such as `(apply (do (log 1) increment) (next))` calls `log` before `next`.
Command builds can omit the closure in both examples.
If both arms of an `if` select the same function, effects in the condition and selected arm still run in order.

```dx
(fn increment [(x i32/T)] i32/T (+ x 1))

(test "local aliases support both call spellings"
  (let/* [
    (step increment)
    (again step)]
    (= (apply again (step 40)) 42)))
```

A generic name in `apply` takes its type arguments from the operands and expected result.
The same trait bounds apply as in ordinary calls.
A later argument can supply an earlier callback’s input type.

```dx
(fn (identity A) [(x A)] A x)
(fn (invoke A B) [(f (-> A B)) (x A)] B (f x))

(test "apply infers both generic functions"
  (= (apply invoke identity 42) 42))
```

Like other calls through function values, `apply` requires all arguments in order.
Supply the declared option value for an optional parameter.
Use an ordinary named call to omit arguments, use labels or pass just an optional payload.

A [native reference](wasm-interop.md#typed-callbacks) can use a later argument to specialize an earlier generic callback.
In the example below, `42` determines `A`.
The identity function then determines `B`.
Constructor fields can supply the same context.
If a type argument remains unknown in `(ref/func identity)` or `(ref/values identity)`, the diagnostic points to `identity`.
If the enclosing operation rejects the resulting reference type, the diagnostic points to the entire reference expression.
Arguments still execute in written order.

```dx
(fn (identity T) [(x T)] T x)
(fn (invoke A B) [(f (FnRef A B)) (item A)] B (f item))
(fn answer [] i32/T
  (let n (invoke (ref/func identity) 42) n))
```

A named generic function takes its type arguments from the expected callback signature.
For example, with `(fn (identity T) [(x T)] T x)`, `(list/map numbers identity)` resolves `T` from the element type of `numbers`.
To store a callback without surrounding type information, give its signature explicitly with `(as (-> i64/T i64/T) identity)`.
Every type argument must be determined and satisfy its trait bounds.
Each concrete specialization shares one closure adapter.

`(-> A B R)` is a function type with parameters A and B and result R.
A zero-argument function returning R has type `(-> R)`.
Use `apply` to invoke a lambda.
When a declaration or call supplies its function type, omit annotations as in the example below.
In an untyped initializer, write the parameter types, as in `(lambda [(n i32/T)] (+ n offset))`.
The body and explicit returns determine the result.
Supply the result type for a trap-only body, as in `(lambda [] i64/T (trap))`.

```lisp
(fn adder [(offset i32/T)] (-> i32/T i32/T)
  (lambda [n] (+ n offset)))
(fn answer [] i32/T (apply (adder 2) 40))
```

Lambda parameter annotations can leave holes too.
The callback signature, an immediate argument or a sibling lambda with a known input can supply the type.
In `(_ (option/T _))` the first underscore discards the parameter and the second infers the payload type.
A parameter like `(x _)` infers the whole input, just like bare `x`.
An untyped local lambda needs enough information at its definition.
Later calls do not determine its inputs.

```dx
(import std/result)

(test "the parameter supplies the error type and the argument supplies the success type"
  (= (apply (lambda [(x (result/T _ bool/T))] (result/value-or x 0))
    (variant _ Ok 42)) 42))
```

A lambda result can leave individual types open.
The written parts guide the body, and each `_` gets its own type from the callback signature, early returns or final expression.
Here `result/T` identifies the constructors.
The early return supplies `bool/T` and the final expression supplies `i32/T`.
A type query on either underscore shows its inferred type.

```dx
(import std/result)

(test "a lambda can infer its two result components separately"
  (let read (lambda [(x i32/T)] (result/T _ _)
    (if (= x 0) (return (variant _ Err false)) (variant _ Ok x)))
    (and (= (result/value-or (read 0) 7) 7)
      (= (result/value-or (read 42) 0) 42))))
```

When `apply` calls a lambda directly, each argument supplies the type of its bare parameter.
This works for `_` and destructuring patterns too.
An explicit parameter annotation can instead supply context to its argument, for example an empty array.
The enclosing result type can guide the lambda body.
Arguments see the caller’s bindings and run once from left to right before the body.

```dx
(test "an immediate lambda captures the offset and infers the input"
  (let offset 1
    (= (apply (lambda [x] (+ x offset)) 41) 42)))
```

In command builds, a directly applied lambda uses the caller’s local slots and needs no closure allocation.
It still has its own lexical scope and return type.
A `return`, `raise`, `try/option` or `try/result` in its body exits only the lambda.
A nested function that escapes keeps the bindings it captures.

```dx
(test "return leaves the lambda before the caller adds one"
  (= (+ 1 (apply (lambda [x] (return x)) 41)) 42))
```

A lambda bound by `let` or `let/*` can infer its inputs from one direct call such as `(add 41)` or `(apply add 41)`.
The call can appear inside a larger expression or a nested lambda.
A plain immutable alias can stand in for the original name.
Bare parameters, destructuring patterns and holes in parameter types all work.

```dx
(test "a single captured call supplies a parameter type"
  (let step (lambda [n] (+ n 1))
    (let run (lambda [] (step 41))
      (= (run) 42))))
```

When the call is the final expression and each name in the alias chain appears only in the next alias or the call, the compiler can optimize it like a direct application.
Other mentions, including field shorthand, can prevent that optimization.

A **projection** is a lambda that returns one of its parameters directly.
An unannotated local projection can specialize independently at each use.
The checker counts direct calls, `apply` and arguments passed to a declared callback parameter.
Both concrete and generic functions can receive a projection, as can function parameters with a known signature.
Plain aliases in the same binding chain share the projection.
Other value uses such as storing or comparing the function keep one signature.

```dx
(test "a local identity works at two types"
  (let keep (lambda [x] x)
    (and (keep true) (= (apply keep 42) 42))))

(test "the result type follows the selected parameter"
  (let second (lambda [a b] b)
    (and (second 0 true) (= (second false 42) 42))))
```

For `second`, a type query at the binding reports `(-> T0 T1 T1)`.
The first call specializes it to `(-> i32/T bool/T bool/T)`.
All arguments still run once in source order, including the discarded first argument.
The compiler shares code for calls with the same input types.

For example, `invoke` declares its first parameter as a function.
The type of `item` determines the input and result of `keep` independently at each call.
A parameter declared as just `A` does not supply this callback context.

```dx
(fn (invoke A) [(f (-> A A)) (item A)] A (f item))

(test "one identity callback works with flags and numbers"
  (let keep (lambda [x] x)
    (and (invoke keep true)
      (= (invoke :item 42 :f keep) 42))))
```

A local lambda can **invoke a callback parameter** with `(f x)` or `(apply f x)`.
For `(lambda [f x] (apply f x))`, the checker infers `(-> (-> T0 T1) T0 T1)`.
The callback input and result are independent.
Even a single call can supply the input type of an inline callback from a later argument.

```dx
(test "each call chooses its own callback signature"
  (let/* [
    (relay (lambda [f x] (apply f x)))
    (positive (relay (lambda [n] (> n 0)) 7))]
    (= (relay (lambda [flag] (if flag 42 0)) positive) 42)))

(test "a local callback slot follows reordered arguments"
  (let/* [
    (keep (lambda [x] x))
    (relay (lambda [f x] (f x)))
    (call (lambda [x f] (relay f x)))]
    (and (call true keep) (= (call 42 keep) 42))))
```

For **callback composition**, the result of each inner call supplies the corresponding input of its parent.
For example, `pipe` below has type `(-> T0 (-> T0 T1) (-> T1 T2) T2)`.
The intermediate `T1` is a boolean in the first call and an integer in the second.

```dx
(test "compose callbacks with different intermediate types"
  (let/* [
    (positive (lambda [(n i32/T)] (> n 0)))
    (score (lambda [(b bool/T)] (if b 42 0)))
    (pipe (lambda [x f g] (g (apply f x))))]
    (and (= (pipe 1 positive score) 42)
      (pipe true score positive))))
```

Leave the inputs unannotated for this rule.
Use every parameter in the body.
Each parameter either supplies a value or is called as a function.
Passing a callback to itself falls outside this rule.
The caller evaluates its arguments once in written order.
The body then evaluates sibling calls from left to right.

A local helper can **return a composed closure**.
For `compose` below, the inferred type is `(-> (-> T1 T2) (-> T0 T1) (-> T0 T2))`.
The returned lambda takes `T0` and returns `T2`.
Each call to `compose` captures the supplied functions.
Calling the returned closure runs `f` first and passes its result to `g`.

```dx
(test "compose now and supply the value later"
  (let/* [
    (positive (lambda [(n i32/T)] (> n 0)))
    (score (lambda [(b bool/T)] (if b 42 0)))
    (compose (lambda [g f] (lambda [x] (g (f x)))))
    (number (compose score positive))
    (flag (compose positive score))]
    (and (= (number 1) 42) (flag true))))
```

Several nested lambdas can delay arguments one at a time, as in `(lambda [f] (lambda [x] (lambda [y] (f x y))))`.
For this inference rule, use distinct parameter names across the layers.
A result annotation can supply a type that appears only in the returned closure.
For example, `(lambda [x] (lambda [f] (f x)))` needs evidence for the result of `f` when the outer helper is called.

**Repeated callback calls** share one signature within each use of the helper.
In `(f (f x))`, the result of the inner call must fit the input of the outer call.
This gives `twice` the type `(-> (-> T0 T0) T0 T0)`.

```dx
(test "repeat a callback at two different types"
  (let twice (lambda [f x] (f (f x)))
    (and (= (twice (lambda [n] (+ n 1)) 40) 42)
      (twice (lambda [flag] (! flag)) true))))
```

A callback can also appear in separate branches of an expression.
In `(join (f x) (f y))`, the two calls to `f` run separately.
The types of `x` and `y` must agree, and the result type of `f` can differ from its input type.
For callbacks with several arguments, corresponding positions must agree across calls.

A receiver alias keeps the signature it had when bound.
In this example, `check` still expects a boolean callback after the local name `flag` starts referring to `number`.

```dx
(fn flag [(f (-> bool/T bool/T))] bool/T (f true))
(fn number [(f (-> i32/T i32/T))] i32/T (f 42))
(fn receive [(f (-> bool/T bool/T))] (-> bool/T bool/T) f)

(test "a receiver alias keeps its original callback signature"
  (let/* [
    (keep (lambda [x] x))
    (check flag)
    (flag number)]
    (and (check keep)
      (= (apply flag keep) 42)
      (ref/same (receive keep) (receive keep)))))
```

When a receiver returns the callback, repeated uses of one projection at the same signature return the same function object.
Aliases share that object.
Separately bound lambdas have distinct identities even when the compiler shares their code.

A **field getter** can specialize under the same use rules when the receiver annotation names a record or a record alias with type holes.
The lambda takes one parameter and its body reads one field of that parameter.
Each call fills the holes independently.
Written type arguments stay fixed, and another record with the same field name cannot stand in for the declared receiver.

```dx
(struct (Cell A) [(mut value A)])

(fn (invoke A B) [(f (-> A B)) (x A)] B (f x))

(test "one getter reads flags and the current number"
  (let/* [
    (read (lambda [(item (Cell _))] (get item value)))
    (n (new (Cell i32/T) 41))
    (b (new (Cell bool/T) true))
    (before (read n))]
    (do (set n value 42)
      (and (= before 41)
        (apply read b)
        (= (invoke read n) 42)))))
```

A type query at `read` in the binding reports `(-> (Cell T0) T0)`.
The last call passes a getter of type `(-> (Cell i32/T) i32/T)`.
A getter has the same access to opaque fields as an ordinary `get` at the binding site.

A **field setter** takes the same partially annotated receiver and one unannotated value parameter, in either order.
Its body writes the value directly to a mutable field.
The field determines the value type.
The call returns `unit/T`.
The caller evaluates both arguments once from left to right, even when the value comes first.

```dx
(struct (Cell A) [(mut value A)])

(test "one setter updates two cell types"
  (let/* [
    (put (lambda [x (item (Cell _))] (set item value x)))
    (n (new (Cell i32/T) 0))
    (b (new (Cell bool/T) false))]
    (do (put 42 n)
      (apply put true b)
      (and (= (get n value) 42) (get b value)))))
```

Here `put` has type `(-> T0 (Cell T0) unit/T)`.
Passing it as a callback preserves that parameter order.

A local lambda can also wrap **array operations**.
In a single `array/get`, `array/set`, `array/fill` or `array/copy` expression, the operation supplies the array shape.
To constrain it further, use a nested pattern such as `(array/T (array/T _))` or a partial array alias.
For `array/length`, write `(array/T _)` to request specialization because length also accepts an abstract array reference.
Use each input once, except for the in-place copy below.
Leave a value parameter unannotated so it takes the element type at each call.

In the standalone compiler, a later destination array can supply the missing type of an earlier value in a local setter or fill.
For example, `(put (lambda [x] (+ x 1)) functions 0)` infers `x` as `i32/T` when `functions` has type `(array/T (-> i32/T i32/T))` and `put` wraps `array/set`.
A result annotation can likewise supply a callback type for a local `array/repeat` or `array/literal _` helper.
The [standalone examples](../../../../tests/standalone/callback.test.dx) exercise these cases and argument evaluation order.

Indices and counts can be `i32/T` literals or parameters.
You can annotate those parameters explicitly.
Fixed indices and counts stay in the function body and do not appear in the callback signature.
Bounds checks still apply.

```dx
(test "one set of array helpers handles numbers and flags"
  (let/* [
    (size (lambda [(xs (array/T _))] (array/length xs)))
    (at (lambda [i (xs (array/T _))] (array/get xs i)))
    (put (lambda [x (xs (array/T _)) i] (array/set xs i x)))
    (n (array/literal _ 0 1))
    (b (array/literal _ false))]
    (do (put 42 n 1)
      (apply put true b 0)
      (and (= (size n) 2)
        (= (size b) 1)
        (= (at 1 n) 42)
        (apply at 0 b)))))
```

The lambda’s argument order also determines its callback type.
Here `put` has type `(-> T0 (array/T T0) i32/T unit/T)`.
The caller evaluates the value before the array and index.
Out-of-bounds accesses still trap, including reads whose result is discarded.

A local **array constructor** can use `array/literal` with a partial element type.
Write every unannotated input as an item at least once.
Items may repeat or appear in a different order.
Each call evaluates its arguments once in call order and creates a fresh array.
All items in that call must fit the same element type.
The example gives `wrap` the signature `(-> T0 (array/T T0))`.

```dx
(test "a local array constructor specializes through a forwarder"
  (let/* [
    (wrap (lambda [x] (array/literal _ x)))
    (one (lambda [value] (wrap value)))
    (numbers (one 42))
    (flags (one true))]
    (and (= (array/get numbers 0) 42) (array/get flags 0))))
```

A repeated call through a forwarding lambda supplies uses of the original binding even if it appears only once in the forwarder.
This also works through a chain of forwarders.
Passing the constructor to a typed callback parameter supplies its input and result types.

Use `array/repeat` to allocate a fresh array with the same seed in every slot.
The compiler infers the seed type separately for each call.
A reference seed is evaluated once, so updates to the referenced object are visible through all slots.
A zero count still evaluates the seed.

```dx
(test "local repeat and head share helpers across element types"
  (let/* [
    (copies (lambda [n x] (array/repeat x n)))
    (head (lambda [xs] (array/get xs 0)))
    (numbers (copies 2 42))
    (flags (copies 3 true))]
    (and (= (head numbers) 42) (head flags))))
```

For `array/copy`, you can omit both array annotations or constrain the source and destination separately.
Each call checks whether a source element can be stored in the destination.
This permits copying records to an array of nullable structure references.
If the transfer is invalid, the diagnostic points to the source and compares the two element types, even for an empty range.
For nested arrays the elements are themselves arrays, so their mutable element types must match exactly.
The source array keeps its original type.
An empty source literal can take its element type from the destination.

```dx
(test "copy numbers and flags with one helper"
  (let/* [
    (copy (lambda [(dst (array/T _)) i src j count]
      (array/copy dst i src j count)))
    (xs (array/literal _ 1 2 3))
    (flags (array/literal _ false))]
    (do (copy xs 1 xs 0 2)
      (apply copy flags 0 (array/literal _ true) 0 1)
      (and (= (array/get xs 2) 2) (array/get flags 0)))))
```

For an in-place move, the same parameter may appear twice, as in `(lambda [(xs (array/T _)) i j n] (array/copy xs i xs j n))`.
Overlapping ranges use the original source values.
A zero-length copy may start at the end of either array.
An offset beyond the end still traps.

A local **enum constructor lambda** can specialize under the same use rules as a projection.
Name the generic enum or a generic alias for it.
Pass each unannotated input at least once as a payload, in any order.
The arguments and expected result together must determine every open type parameter.
For example, `Some` determines the entire option type from its input.
For `Ok`, a result annotation at the call can supply the error type.
Fixing the error type in `(lambda [x] (variant (result/T _ text/T) Ok x))` lets the success type vary at each call.

```dx
(import std/option :as o)

(test "one constructor wraps numbers and flags"
  (let/* [
    (wrap (lambda [x] (variant o/T Some x)))
    (number (wrap 42))
    (flag (apply wrap true))]
    (and (= (o/value-or number 0) 42)
      (o/value-or flag false))))
```

Both calls below use the same constructor.
Removing either annotation leaves the error type unknown at that call.
The compiler points to `r/T` in the lambda.

```dx
(import std/result :as r)

(test "each call supplies its own error type"
  (let/* [
    (ok (lambda [x] (variant r/T Ok x)))
    ((number (r/T i32/T text/T)) (ok 42))
    ((flag (r/T bool/T i32/T)) (apply ok true))]
    (and (= (r/value-or number 0) 42)
      (r/value-or flag false))))
```

A zero-argument constructor can take all its type information from the expected result.
For example, a local `(lambda [] (variant o/T None))` can return `(o/T i32/T)` at one call and `(o/T bool/T)` at another.
For a record with defaults for every field, `(lambda [] (new Buffer {}))` evaluates the defaults afresh at every call.

Type queries at the case name follow the declaration’s payload order.
Queries at the lambda follow its parameter order.
Captured values and computed payloads keep the usual single signature.

A local **record constructor lambda** follows the same rules for a generic struct.
The expected record type can supply parameters missing from the fields.
Named construction can omit fields with defaults and optional fields.
Positional construction takes every field in declaration order.
A field can be mutable.
Each call allocates a fresh record, even when two calls use the same callback object and arguments.

```dx
(struct (Cell A) [(mut value A)])

(test "a local constructor creates independent cells"
  (let/* [
    (wrap (lambda [value] (new Cell {:value})))
    (first (wrap 41))
    (second (apply wrap 41))
    (flag (wrap true))]
    (do (set first value 42)
      (and (= (get first value) 42)
        (= (get second value) 41)
        (get flag value)))))
```

Use `_` for each type that should vary independently.
Here the value type changes between calls while the label stays `text/T`.
A fully specified type gives the lambda a single signature.

```dx
(struct (Tagged A Label) [(value A) (label Label)])

(test "vary the value type while keeping text labels"
  (let/* [
    (attach (lambda [name x] (new (Tagged _ text/T) x name)))
    (count (attach "count" 42))
    (ready (attach "ready" true))]
    (and (= (get count value) 42) (get ready value))))
```

A record or enum constructor can use one input in several positions.
The caller evaluates the argument once.
All positions must accept the same type.
For example, `dup` below has type `(-> A (Duo A A))`.
Passing an array stores two references to the same array.

```dx
(struct (Duo A B) [(left A) (right B)])

(test "duplicate an input at two types"
  (let/* [
    (dup (lambda [x] (new Duo x x)))
    (flags (dup true))
    (numbers (apply dup (array/literal _ 42)))]
    (and (get flags left)
      (get flags right)
      (ref/same (get numbers left) (get numbers right)))))
```

Arguments evaluate once in caller order.
For example, `(lambda [a b] (new Pair {right b left a}))` still evaluates the argument for `a` first.
Go to definition on a field label or shorthand to find the declaration.
An explicit value name leads to its lambda parameter.

Default expressions run at each call.
Two calls omitting an array field get independent arrays.
For a named optional field, the lambda takes the payload and the constructor wraps it in `Some` once.
A positional argument supplies the stored option.
An omitted optional field supplies `None` and gives no type information.

```dx
(import std/option :as o)

(struct (Entry A) [(visits i32/T :default 0) (value A) (previous (o/T A) :optional)])

(test "one constructor omits a counter and a previous value"
  (let/* [
    (fresh (lambda [value] (new Entry {:value})))
    (number (fresh 42))
    (flag (apply fresh true))]
    (and (= (get number visits) 0)
      (= (get number value) 42)
      (get flag value)
      (match (get flag previous) ((None) true) (_ false)))))
```

Constructor inputs can determine type arguments through arrays, nested nominal types, function signatures and aliases.
Here the element type of each array determines `A` for that call.

```dx
(type/alias (Items X) (array/T X))
(struct (Batch A) [(items (Items A))])

(test "a constructor infers its type from a nested element"
  (let/* [
    (batch (lambda [items] (new Batch {:items})))
    (numbers (batch (array/literal _ 42)))
    (flags (apply batch (array/literal _ true)))]
    (and (= (array/get (get numbers items) 0) 42)
      (array/get (get flags items) 0))))
```

All occurrences of a parameter within one call must agree.
An empty `(array/literal _)` needs its own element type or context from that call.
A previous call cannot supply it.
An alias such as `(type/alias (Fixed X) (array/T i32/T))` discards `X`, so a field of type `(Fixed A)` alone cannot determine `A`.
An associated type alone also cannot determine its receiver.

A generic alias can name the record or enum in the lambda body.
The compiler checks each call against the alias’s type parameters.
For example, fixing the error type makes `Ok` sufficient to infer the rest of a result.

```dx
(import std/result :as r)

(type/alias (Reply Value) (r/T Value text/T))

(test "a constructor alias fixes the error type"
  (let ok (lambda [value] (variant Reply Ok value))
    (and (= (r/value-or (ok 42) 0) 42)
      (r/value-or (apply ok true) false))))
```

An alias may reorder or repeat arguments.
The resulting value still has the underlying nominal type, and an alias cannot expose an opaque constructor.
Every alias parameter must be inferable from the inputs and the expected result.
For example, `(type/alias (Unused Value Tag) (Reply Value))` leaves `Tag` undetermined even when the full result is known.

A **forwarding lambda** can also specialize at repeated calls.
Pass every input at least once to a generic function, in any order.
The caller’s expressions run once each from left to right before the function receives the reordered values.
A named target can take [argument labels](language.md#argument-labels) inside the lambda.
The checker resolves the target at the binding and checks its trait bounds independently at each use.

```dx
(import std/option :as o)

(test "a forwarding lambda keeps the relationship between inputs and result"
  (let unwrap (lambda [fallback item]
    (o/value-or :fallback fallback :value item))
    (and
      (= (unwrap 42 (variant o/T None)) 42)
      (apply unwrap false (variant o/T Some true)))))
```

Here `:fallback` and `:value` name parameters of `o/value-or`.
The body is equivalent to `(o/value-or item fallback)`.
Call `unwrap` positionally, either directly or through `apply`.
An `apply` inside the lambda also takes positional arguments.

A later binding named `unwrap` or a new binding that shadows the target leaves earlier aliases intact.
A type query on the lambda shows its inputs in local order.
A query on the target shows the declaration’s order.
For example, the first input of `unwrap` is the fallback value and the first input of `o/value-or` is an option.
Leaving a parameter unused keeps the lambda at one signature.

A single input can fill several positions.
Each occurrence uses the same value, even when the argument allocates a fresh object.
Each destination’s type and trait bounds must hold at the call.
Here the first call passes the same array to both parameters and the second call specializes at `bool/T`.

```dx
(fn (choose A) [(a A) (b A)] A a)

(test "a local forwarder repeats its input"
  (let/* [
    (twice (lambda [x] (choose :b x :a x)))
    (items (array/literal _ 42))]
    (and (ref/same (twice items) items)
      (apply twice true))))
```

A named function can receive a forwarding lambda at several types when its parameter declares a function type.
The receiver sees the lambda’s own parameters.
In this example `invoke` takes a one-input callback even though `choose` takes two arguments.

```dx
(fn (choose A B) [(a A) (b B)] B b)
(fn (invoke A B) [(f (-> A B)) (x A)] B (f x))

(test "one forwarding callback handles flags and numbers"
  (let twice (lambda [x] (choose x x))
    (and (invoke twice true)
      (= (apply invoke twice 42) 42))))
```

Aliases of a binding share one callback object per signature, including inside nested lambdas.
Separately bound lambdas retain distinct identities.
Each invocation evaluates omitted defaults afresh.
Direct calls alone need no callback object.

A direct call inside a forwarding lambda can omit [default or optional arguments](language.md#parameter-defaults), including a parameter before a later label.
Defaults belong to the target.
Here `first-of` takes two inputs and always uses the default flag.
Each call to `select-by` must pass all three inputs.
An `apply` inside the lambda must pass every argument to its target.

```dx
(fn (pick A) [(x A) (y A) (first bool/T :default true)] A
  (if first x y))

(test "a forwarding lambda leaves the flag at its default"
  (let first-of (lambda [a b] (pick a b))
    (and (= (first-of 42 0) 42)
      (apply first-of true false))))

(test "a forwarding lambda supplies the flag at two result types"
  (let select-by (lambda [flag a b]
    (pick :first flag :x a :y b))
    (and (= (pick 42 0) 42)
      (= (select-by false 0 42) 42)
      (select-by true true false))))
```

For an `:optional` parameter, the call **inside** the lambda determines its input type.
A direct call wraps the payload in `Some`.
Using `apply` there passes an option unchanged.
Calling the resulting lambda with `apply` preserves that choice.

```dx
(import std/option :as o)

(fn (box A) [(item (o/T A) :optional)] (o/T A) item)

(test "forwarding a payload or a complete option"
  (let/* [
    (pack (lambda [x] (box x)))
    (pass (lambda [x] (apply box x)))]
    (and (o/value-or (apply pack true) false)
      (match (pack (variant (o/T i32/T) None))
        ((Some (None)) true)
        (_ false))
      (match (pass (variant (o/T bool/T) None))
        ((None) true)
        (_ false))
      (= (o/value-or (apply pass (variant o/T Some 42)) 0) 42))))
```

Here `pack` has type `(-> A (o/T A))` and `pass` has type `(-> (o/T A) (o/T A))`.
Both require one input.

Projections and forwarding lambdas require plain unannotated parameters and repeated uses.
A projection returns a bare parameter.
A forwarder calls a generic declaration or generic alias.
Call it positionally or pass it to a declared function parameter.
Computing an argument, capturing a runtime value, adding an explicit annotation or storing the forwarder in a collection keeps one signature.
Use a named generic function for more general polymorphism.

For ordinary local lambdas, direct calls, `apply` and uses as a callback argument to named functions share one signature.
Literals, typed locals, built-in operations and calls with declared results can supply the types.
The first known type for each parameter fixes that input for all calls.
A later conflict points to the incompatible argument.

```dx
(test "two local calls share an inferred input"
  (let add (lambda [x] (+ x 1))
    (= (+ (add 19) (apply add 21)) 42)))
```

A direct call or `apply` can infer its input from the result of `if`, `select` or `match`, or the last expression in a `do`, `let` or `let/*` argument.
An arm ending in `return` or `trap` supplies no value.
The remaining arm can still determine the input.
If every arm exits, supply an annotation or another call with a known input.
An early return inside an arithmetic operand or an argument to an ordinary function also prevents that expression from producing its result.
Both candidates of `select` run before its condition, so an exit in either candidate prevents the entire `select` from supplying an input.

When two computed branches disagree, the checker can use the first branch’s type to continue checking the argument.
In `(if true (do () 1) false)` the incompatible operand is `false`.
An error inside the condition or the earlier arm takes precedence.

```dx
(test "a conditional argument supplies the local input"
  (let keep (lambda [n] n)
    (= (keep (if false 41 42)) 42)))
```

The checker looks through ordinary arithmetic, conditions, all three operands of `select`, sequences, local bindings and match arms.
It skips calls hidden by a new binding of the same name.
A nested call such as `(add (add 40))` can use the inner argument.
Calls inside a nested lambda count toward the same total.
An inner parameter hides any outer binding with that name.
A fully annotated parameter such as `(value i32/T)` can supply an argument type.
Repeated calls use the ordinary closure rules for captured values and argument evaluation order.

```dx
(test "a captured function takes its input type from two nested calls"
  (let step (lambda [n] (+ n 1))
    (let run (lambda [] (+ (step 19) (apply step 21)))
      (= (run) 42))))
```

Plain immutable aliases of the same lambda share that signature.
A new binding hides only the name it replaces.
In this example the earlier `step` is still available as `next` and `advance`.
The boolean argument belongs to the new `step`.

```dx
(test "aliases retain the original lambda after shadowing"
  (let/* [
    (step (lambda [x] (+ x 1)))
    (next step)
    (advance next)
    (step (lambda [(flag bool/T)] (if flag 19 0)))]
    (= (+ (next (step true)) (apply advance 21)) 42)))
```

A local lambda passed once to a named function, directly or through plain aliases, can infer its inputs from the callback parameter.
Positional and labeled arguments work.
For a generic function, the checker uses literal arguments and already typed locals to resolve the parameter types.
The lambda body can supply an independent result type.
The call still evaluates its arguments in written order.

The receiving call can appear in a nested lambda or a larger expression.
The checker can use the declared signature of a named function or a previously bound generic function alias.
For a final call, it can also use the expected result of the enclosing expression.
A local binding that shadows the receiving function hides the declaration’s callback signature.
For a computation whose type the checker cannot see at the call site, bind it before the lambda or give the later binding a complete type.
The annotation can refer to the enclosing function’s type parameters.
The initializer runs once in written order.

```dx
(fn invoke [(action (-> i32/T i32/T)) (n i32/T)] i32/T (action n))

(test "a named function supplies a local callback signature"
  (= (let add (lambda [x] (+ x 1))
    (invoke add 41)) 42))

(test "one nested receiver supplies a captured input"
  (let step (lambda [n] (+ n 1))
    (let run (lambda [] (invoke step 41))
      (= (run) 42))))
```

A local function can also supply the callback type.
If the function is already in scope, the checker uses its known signature.
If it is bound later, a complete annotation on its callback parameter or on the binding supplies the type.
Both direct calls and `apply` work, including `apply` with an inline lambda.
A local function hides any top-level function of the same name, even when the local parameter has no annotation.

```dx
(test "a local function supplies the callback type"
  (let step (lambda [n] (+ n 1))
    (let run (lambda [(f (-> i32/T i32/T))] (f 41))
      (= (run step) 42))))
```

When several named calls receive the same lambda, they must agree on its input types.
A generic function can supply a concrete input from another argument or an explicit type argument.
Each call resolves its own type parameters.
The callback keeps one signature across all uses, including calls through aliases.
A conflicting call reports the incompatible argument.
A known callback result also guides the lambda body, even if its inputs are already annotated.
When no call supplies a concrete result, the body can determine it independently.

```dx
(fn (run-step A B) [(action (-> A B)) (value A)] B (action value))

(test "two named calls share a callback through an alias"
  (let/* [
    (add (lambda [x] (+ x 1)))
    (next add)]
    (= (+ (run-step add 19) (run-step :value 21 :action next)) 42)))
```

Here `unwrap` supplies the enum owner for `Some`.
The checker can use that result even if direct calls appear before the callback argument.
When two functions require different results, the later call reports the conflicting signature.

```dx
(import std/option)

(fn unwrap [(wrap (-> i32/T (option/T i32/T))) (n i32/T)] i32/T
  (option/value-or (wrap n) 0))

(test "repeated callbacks supply the result enum"
  (let wrap (lambda [x] (variant _ Some x))
    (= (+ (unwrap wrap 19) (unwrap wrap 23)) 42)))
```

A receiver can also supply part of a generic result.
Here `run` fixes the error type to `text/T`, and the payload of `Ok` determines the success type.
If the calls leave both slots open, `Ok` alone cannot determine the error type.

```dx
(import std/result :as r)

(fn (run A) [(wrap (-> i32/T (r/T A text/T))) (n i32/T)] (r/T A text/T)
  (wrap n))

(test "a repeated callback completes a generic result"
  (let wrap (lambda [x] (variant _ Ok x))
    (= (+ (r/value-or (run wrap 19) 0) (r/value-or (run wrap 23) 0)) 42)))
```

When different receivers constrain the same enum or record, the checker combines known type arguments by their positions in that type.
The receivers can use unrelated parameter names.
A concrete result takes precedence over partial information.
Each call still checks the resulting signature.
See [callback result tests](../../../../tests/callback-results.test.dx) for complementary slots and record fields.

A supplied `:optional` argument contributes its payload type.
In this example `step` receives a function and dX wraps it in `Some` at the call.
Omitting `fallback` leaves its default in place.
If an optional input is absent, you can supply the missing type explicitly.
Write `_` for type arguments the checker can still infer.

```dx
(import std/option :as o)

(fn (score A) [(value A) (fallback i32/T :default 0)
  (step (o/T (-> A i32/T)) :optional)] i32/T
  (match step ((Some f) (f value)) (_ fallback)))

(test "a supplied optional callback takes its input from a labeled argument"
  (= (let points (lambda [flag] (if flag 42 0))
    (score :step points :value true)) 42))
```

The expected result of the call can fill in a missing input type.
Here the result annotation on `answer` fixes `A` to `i32/T`, which gives `n` its type.
A written type argument or a supplied value takes precedence.
Inside `try/result`, the surrounding error type can guide the callback independently of the success type.

```dx
(fn (produce A) [(step (-> A A)) (start (-> A))] A
  (step (start)))

(fn make-count [] i32/T 41)

(test "the expected result guides a local callback"
  (let (answer i32/T) (let step (lambda [n] (+ n 1))
    (produce step make-count))
    (= answer 42)))
```

A sibling argument can also come from a literal or plain alias bound later in the same `let/*`.
Each initializer sees the bindings in scope at its definition.
Here `add` captures 40 and the final call passes 2 through `step`.

```dx
(fn (apply-one A B) [(f (-> A B)) (value A)] B (f value))

(test "later bindings supply the input to a local callback"
  (= (let/* [
    (offset 40)
    (add (lambda [x] (+ offset x)))
    (step add)
    (offset 2)]
    (apply-one step offset)) 42))
```

Integer arithmetic, comparisons and scalar conversions can supply the input type of a local lambda.
The checker uses the operation’s result type.
For example, `(< 1 2)` supplies `bool/T` and `(i64/from-i32 42)` supplies `i64/T`.
A function that shadows a built-in operator in a namespace supplies its own result type.
The checker still validates each operand at its source location.

```dx
(test "an arithmetic argument determines a local input"
  (let keep (lambda [n] n)
    (= (keep (+ 40 2)) 42)))
```

A later binding such as `count` can also carry an explicit annotation.
Here the addition already supplies `i32/T`.
The annotation ensures that a change to a different type produces a diagnostic at the initializer.

```dx
(fn (transform A B) [(value A) (step (-> A B))] B (step value))

(test "a later annotation supplies a callback input"
  (= (let/* [
    (double (lambda [n] (* n 2)))
    ((count i32/T) (+ 20 1))]
    (transform count double)) 42))
```

An array literal can appear directly in the call or in a later binding.
Its element annotation supplies the input of the local callback even for an empty array.
With `array/literal _`, a scalar literal in the first position also works.
An empty `array/literal _` provides no input type.

Here `i32/T` fixes the input of `positive`.
The comparison supplies the result type `bool/T`.

```dx
(import std/array)

(test "a sibling array determines the element type of a local callback"
  (let flags (let positive (lambda [x] (> x 0))
    (array/map (array/literal i32/T 0 42) positive))
    (and (! (array/get flags 0)) (array/get flags 1))))
```

The checker also reads an explicit element type in `array/new-default`, `array/from-data` and `array/from-elements`, or a scalar literal seed in `array/repeat`.
Array elements still run once in source order before `array/map` invokes the callback.

A call to a non-generic function with a declared result can also supply the input.
The checker uses the signature visible at that call, including imports and previously typed local closures.
The function runs once in written order.
If a later binding hides a function, its old signature cannot supply a type.

```dx
(import std/array)

(fn samples [] (array/T i32/T) (array/literal _ 0 42))

(test "a declared result supplies a local callback input"
  (let flags (let positive (lambda [n] (> n 0))
    (array/map (samples) positive))
    (and (! (array/get flags 0)) (array/get flags 1))))
```

A generic call can supply a local callback’s input when its arguments or explicit type arguments determine its declared result.
This also works through nested calls and earlier bindings in a `let/*` chain.
The checker uses the signature without running the call or inspecting the function body.
If a type still depends on the callback itself, annotate the callback parameter.

```dx
(fn (identity A) [(value A)] A value)
(fn (transform A B) [(value A) (step (-> A B))] B (step value))

(test "the generic argument supplies the callback input"
  (= (let double (lambda [n] (* n 2))
    (transform (identity 21) double)) 42))
```

An enum case can supply the input of a local callback.
In `option/map`, the first parameter identifies the enum, so `(variant _ Some 21)` gives `n` the type `i32/T`.
For `None`, write the element type when no other argument supplies it.
With `result/map`, an `Ok` payload can determine the callback input while the surrounding result supplies the error type.

```dx
(import std/option)
(import std/result)

(fn increment [] (result/T i32/T text/T)
  (let next (lambda [n] (+ n 1))
    (result/map (variant _ Ok 41) next)))

(test "constructor payloads supply callback inputs"
  (let/* [
    (present (let double (lambda [n] (* n 2))
      (option/map (variant _ Some 21) double)))
    (empty (let double (lambda [n] (* n 2))
      (option/map (variant (option/T i32/T) None) double)))]
    (and
      (= (option/value-or present 0) 42)
      (= (option/value-or empty 0) 0)
      (= (result/value-or (increment) 0) 42))))
```

A record argument can supply the callback input through positional or named fields.
A named constructor can omit the record name when the receiving parameter identifies the record.
A supplied `:optional` field contributes its payload type.
Fields run once in written order, even when you skip defaults or change the order of the labels.

```dx
(struct (Box A) [(enabled bool/T :default true) (item A)])

(fn (through A B) [(box (Box A)) (step (-> A B))] B
  (step (get box item)))

(test "the item field supplies the callback input"
  (= (let step (lambda [n] (+ n 1))
    (through (new {item 41}) step)) 42))
```

An `if`, `if/likely`, `if/unlikely` or `select` argument can supply the callback input from its value arms.
A returning or trapping arm supplies no value type.
A direct argument can carry the enum name from the receiving parameter into both arms.
Evaluation follows the usual rules.
An `if` runs the condition and only the selected arm.
A `select` evaluates both candidates before the condition.

```dx
(import std/option)

(fn next [(enabled bool/T)] (option/T i32/T)
  (let step (lambda [n] (+ n 1))
    (option/map (if enabled (variant _ Some 41) (variant _ None)) step)))

(test "the present arm supplies the callback input"
  (and (= (option/value-or (next true) 0) 42)
    (= (option/value-or (next false) 0) 0)))
```

A `match` argument supplies the callback input from the types of its result arms.
Guards must be boolean and do not supply the input.
Each pattern binds names only in that arm’s guard and body.
Here the payload named `value` supplies `i32/T` to `step`.
The lambda still captures the outer boolean `value`.
An arm that returns early skips the callback.

```dx
(import std/option)

(fn (through A B) [(input A) (step (-> A B))] B (step input))

(fn score [(input (option/T i32/T)) (value bool/T)] i32/T
  (let step (lambda [n] (if value (+ n 1) n))
    (through (match input
      ((Some value) :when (> value 0) value)
      (_ (return 0))) step)))

(test "pattern names stay inside their arms"
  (and
    (= (score (variant _ Some 41) true) 42)
    (= (score (variant _ Some 41) false) 41)
    (= (score (variant _ None) true) 0)))
```

A `do`, `let` or `let/*` argument supplies the callback input from its final expression.
Each initializer sees the preceding bindings.
A new binding can hide the callback name in its body, while calling the callback in the initializer still counts as a use.
A direct return or trap in a prefix prevents the unreachable tail from supplying an input type.

```dx
(fn (through A B) [(value A) (step (-> A B))] B (step value))

(test "a callback keeps its capture while an argument shadows the name"
  (let n 40
    (= (let add (lambda [x] (+ n x))
      (through (let/* [
        (n 2)
        (saved n)
        (n false)]
        (do n saved)) add)) 42)))
```

The initializer sees the outer scope, so the `add` inside the lambda below refers to the integer.
The `add` at the call site refers to the lambda.
Use `dx type` on either the binder or the call name to see its inferred signature.
If the arguments provide no independent type information, supply the input types on the lambda or annotate the binding.

```dx
(test "a local function captures the outer binding with the same name"
  (let add 1
    (= (let add (lambda [x] (+ add x))
      (add 41)) 42)))
```

Commands can inline a local lambda even when more bindings follow it before the final call.
The lambda captures the values visible at its definition.
The arguments use the bindings visible at the call.
Here `add` captures 40 and receives 2.

```dx
(test "an inlined lambda keeps its original capture"
  (= (let/* [
    (base 40)
    (add (lambda [x] (+ base x)))
    (base 2)]
    (add base)) 42))
```

Use `dx type` on an alias, its source or a `_` in its signature.
Plain and annotated aliases can appear in the same chain.
Each annotation contributes its fixed types.
The compiler checks every original signature against the inferred function type, so a later annotation cannot override an earlier one.

Here `step` supplies the result type and `run` supplies the input type.
All three names have type `(-> i32/T i32/T)`.

```dx
(test "two aliases supply complementary parts of a signature"
  (= (let/* [
    (add (lambda [x] (+ x 1)))
    ((step (-> _ i32/T)) add)
    ((run (-> i32/T _)) step)]
    (apply run 41)) 42))
```

Repeated calls to a known local lambda at the same types share one Wasm function in a command.
Local aliases in the same function can pass captures as extra arguments.
These arguments are invisible to dX callers.
A captured reference still points to the same object, so later updates remain visible.
If the lambda is also passed or returned as a value, the closure keeps its own captures and forwards them to the shared function.
Runtime choices between different closures still use dynamic dispatch.

```dx
(test "an alias keeps the original offset"
  (let/* [
    (offset 1)
    (add (lambda [(x i32/T)] (+ x offset)))
    (again add)
    (offset 40)]
    (= (again (apply add offset)) 42)))
```

An argument such as `(trap)` or `(return 42)` never produces a value.
Annotate its parameter.
Later arguments and the body still have to type-check even when execution cannot reach them.

A direct callback argument can use a partially known signature.
For example, `(list/map numbers (lambda [n] (> n 0)))` infers the input from the list and the output from the comparison.
An input whose type is still unknown needs an annotation.

When a surrounding signature fixes a callback type, the compiler checks the parameter count and explicit annotations before checking the body.
For example, if the expected callback is `(-> i32/T i32/T)`, the error in `(lambda [(x bool/T)] 42)` points to `bool/T`.
If only the branches of an `if` establish the callback type, conflicting signatures are reported at the disagreeing branch.

If the input type remains ambiguous, the diagnostic points to the parameter and suggests an annotation.
Annotate a destructuring pattern as a whole.
The example type is illustrative.
Choose the actual input type, including for a discarded parameter.
If every path traps or raises and there is no expected result, write the result type between the parameter list and the body.

```dx
(import std/pair)

(struct Point [(x i32/T) (y i32/T)])

(test "annotations type discarded and destructured inputs"
  (let/* [
    (constant (lambda [(_ i32/T)] 42))
    (sum (lambda [([a b] (pair/T i32/T i32/T))] (+ a b)))
    (total (lambda [({:x :y} Point)] (+ x y)))]
    (and (= (constant 0) (sum (pair/make 20 22)))
      (= (total (new Point 19 23)) 42))))
```

A lambda captures referenced lexical bindings at creation.
An escaped closure keeps its captured values alive; captured record references observe field updates.
`apply` evaluates the callee once, then its arguments from left to right.
For a materialized closure, a WasmGC struct holds the typed function reference and captures, and a typed Wasm call executes it.

### Tail calls

`(trap)` takes no arguments and immediately traps when reached.
It has the internal bottom type and compiles to Wasm `unreachable`.
A non-returning `if` or `while` condition transfers control before either arm or the loop body runs.

`(return value)` evaluates its operand once and exits the innermost function or lambda.
Its operand type must equal that function’s declared result.
A return can be the entire body, or one arm of an expression such as `(if done (return answer) fallback)`.
For `if` and `match`, the arms that reach the end determine the expression’s type, regardless of order.
When every arm transfers control, the expression has the internal bottom type.
Later expressions are still type-checked.
A call in the returned operand’s tail position can transfer directly to its callee.

A direct call, closure application or method call can have a non-returning argument.
For `apply`, the closure expression runs first.
For `method`, the receiver determines the implementation.
Earlier arguments run once before an argument transfers control.
Later arguments are still type-checked and can supply generic type information.
If every occurrence of a type variable is in an exiting argument, provide it explicitly, for example `((identity i64/T) (return true))` inside a bool-returning function.

A direct call or closure application in tail position transfers control using `return_call` or `return_call_ref`.
Tail position includes both results of an `if`, each match arm, the body of a `let` and the last expression of a `do` when the enclosing expression is itself in tail position.
Conditions, initializers and call arguments complete before the enclosing operation continues.

## Traits

```lisp
(trait Eq (equal [Self Self] bool/T))
(fn int-equal [(a i32/T) (b i32/T)] bool/T (= a b))
(impl Eq i32/T (equal int-equal))
(fn (same (T Eq)) [(a T) (b T)] bool/T (method Eq equal a b))
```

### Generic trait methods

Put method type parameters after the method name, as in a generic function.
Each call infers them independently.
Here `Self` is the collection and `A` is the accumulator.
The first call uses an integer accumulator, the second a boolean.

```dx
(import std/array)

(trait Fold
  ((fold A) [Self A (-> A i32/T A)] A))

(fn (fold-ints B) [(items (array/T i32/T)) (seed B) (step (-> B i32/T B))] B
  (array/fold items seed step))

(impl Fold (array/T i32/T) (fold fold-ints))

(fn (sum (T Fold)) [(items T)] i32/T
  (method Fold fold items 0 (lambda [acc n] (+ acc n))))

(test "one collection supports multiple accumulator types"
  (let items (array/literal _ 20 22)
    (and (= (sum items) 42)
      (method Fold fold items true (lambda [ok n] (and ok (> n 0)))))))
```

The type parameters belong to that method alone.
A method can declare several parameters and bounds such as `((compare-with (A order/Ord)) [Self A] i32/T)`.
The implementation must work for every type allowed by the declaration.
It may rename parameters and require weaker bounds.
The compiler checks the signature even when no call uses the method.

Implementation functions take type parameters in this order.

- For a concrete receiver, supply the method parameters in declaration order.
- For a whole type constructor, put the receiver’s type arguments first, followed by the method parameters.
  A receiver parameter and a method parameter with the same spelling are independent.
- For a default implementation, put the receiver type first, followed by the method parameters.
  A private default function can infer its result with `_` if its body determines the type.
  The result must match the method signature even when every implementation overrides the default.

The same rules apply to static methods.
Calls specialize to direct Wasm calls.
Packed trait objects and views require fixed method signatures and reject generic methods.

### Associated types

Use an associated type when the receiver determines a type once for all its methods.
In this example the collection determines `Item`.
Each call chooses its own accumulator `A`.
The standard library functions already take the element and accumulator types in that order, so both implementations can refer to them directly.

```dx
(import std/array)
(import std/list)

(trait Fold
  (type Item)
  ((fold A) [Self A (-> A Item A)] A))

(impl Fold array/T :params [E]
  (type Item E)
  (fold array/fold))

(impl Fold list/T :params [E]
  (type Item E)
  (fold list/fold))

(fn (count (T Fold)) [(xs T)] i32/T
  (method Fold fold xs 0 (lambda [n _] (+ n 1))))

(test "one fold contract for arrays and lists"
  (let/* [
    (xs (array/literal _ 20 22))
    (ys (list/prepend true (list/empty)))]
    (and (= (count xs) 2)
      (= (count ys) 1)
      (= (method Fold fold xs 0 (lambda [n x] (+ n x))) 42)
      (method Fold fold ys false (lambda [ok b] (or ok b))))))
```

For a whole constructor, `:params [E]` names its type arguments in order and scopes the names to the associated definitions.
Use distinct unqualified names and introduce them in order of first occurrence in the receiver pattern.
A receiver parameter cannot shadow `Self`, `_` or a built-in type.
Omit `:params` for an empty list.
For a concrete receiver, write the type directly.
For example, a trait declaring `(type Item)` and `(first [Self] Item)` can have `(impl First (array/T i32/T) (type Item i32/T) (first first-int))`.

The trait may declare several associated types.
Each implementation must define each one exactly once.
Method signatures can use them before their declaration.
Inherited methods use the definitions of their declaring trait.
A public trait on a public receiver cannot expose a private type.
This includes private types nested in an associated type such as `(array/T Hidden)`.
A private trait or a receiver containing a private type can keep its associated types private.
A private alias for a public receiver leaves the implementation public.

In a generic body, two receivers with independent type parameters can have different item types even if both implement `Fold`.
A child trait may use an inherited `Item` in its own method signatures, including inside callback types.
Define the item once in the parent's implementation.
Two paths to the same declaration agree.
If unrelated parents each define `Item`, using that name in a child signature is ambiguous.
See [fallible traversal](standard-library.md#shared-folds) for an example.
Use a [view with fixed associated types](#packing-a-view-with-fixed-associated-types) to pack receivers that share the same item types.
Inline `trait/object` declarations still reject associated types.

### Naming an associated type

Use `(type/of Trait Member Receiver)` in a function or trait method signature, or in a type annotation inside a function or test.
The receiver can be a concrete type or a parameter with the required bound.
The compiler checks the bound even if the function is never called.

```dx
(trait First
  (type Item)
  (first [Self] Item))

(fn (first E) [(xs (array/T E))] E
  (array/get xs 0))

(impl First array/T :params [E]
  (type Item E)
  (first first))

(fn (head (T First)) [(xs T)] (type/of First Item T)
  (method First first xs))

(fn/private (defer (T First)) [(xs T)] _
  (lambda [] (head xs)))

(test "the receiver determines the result"
  (let (n (type/of First Item (array/T i32/T))) (head (array/literal _ 42))
    (and (= n 42) (apply (defer (array/literal _ true))))))
```

The result inferred for `defer` is `(-> (type/of First Item T))`.
The receiver determines the item type.
An item alone cannot identify the receiver, since several types may have the same item.
A later argument can supply the receiver type for an earlier callback or value.
For example, when the receiver fixes the item to `structref`, a fresh `(array/literal _ (new Box 42))` can take the expected element type and an inline callback can return a `Box` as `structref`.
An explicit `Box` element annotation or a stored mutable `(array/T Box)` keeps its narrower type.
Allowing a caller to write any `structref` into that array would break its element guarantee.
Arguments still run in source order.

An inherited member refers to its declaring trait.
Use `./dx type FILE LINE COLUMN` on `type/of` or the member name to inspect the resolved type.
A symbolic result keeps the receiver parameter and uses the declaring trait’s local import alias.

### Projecting an item in a method signature

A method can name the item of a different argument.
Here the `Inspect` receiver is an integer and the source is an array.
The source determines the return type of `peek` and the callback input of `visit`.

```dx
(trait Source (type Item) (read [Self] Item))
(fn (head A) [(xs (array/T A))] A (array/get xs 0))
(impl Source array/T :params [A] (type Item A) (read head))

(trait Inspect
  ((peek (S Source)) [Self S] (type/of Source Item S))
  ((visit (S Source) B) [Self (-> (type/of Source Item S) B) S] B))

(fn (peek-source (X Source)) [(n i32/T) (xs X)] (type/of Source Item X)
  (method Source read xs))
(fn (visit-source (X Source) A) [(n i32/T) (f (-> (type/of Source Item X) A)) (xs X)] A
  (f (method Source read xs)))
(impl Inspect i32/T (peek peek-source) (visit visit-source))

(test "the source determines a projected method type"
  (let xs (array/literal _ true)
    (and (method Inspect peek 0 xs)
      (= (method Inspect visit 0 (lambda [b] (if b 42 0)) xs) 42))))
```

The compiler checks the projection even for an unused trait without implementations.
A method can also project from `Self` through a parent trait.
A static method names its dispatch type separately and evaluates value arguments in source order.

### Fixing an associated type

A bound such as `(T (Fold (Item i32/T)))` lets the body use each item as an integer.
The compiler checks the equality at every call, even when the body ignores its argument.

```dx
(import std/array)
(import std/list)

(trait Fold
  (type Item)
  ((fold A) [Self A (-> A Item A)] A))

(impl Fold array/T :params [E] (type Item E) (fold array/fold))
(impl Fold list/T :params [E] (type Item E) (fold list/fold))

(fn (sum (T (Fold (Item i32/T)))) [(xs T)] i32/T
  (method Fold fold xs 0 (lambda [n x] (+ n x))))

(test "sum over two containers"
  (and (= (sum (array/literal _ 20 22)) 42)
    (= (sum (list/prepend 42 (list/empty))) 42)))
```

A caller with only `(T Fold)` lacks the evidence to call `sum`.
Repeat the equality on the caller's bound to forward the argument.
Within that scope, `(type/of Fold Item T)` resolves to `i32/T`.
Each member can appear once per parameter, including through inherited bounds.

Generic methods use the same syntax.
An implementation can accept a wider range of inputs.
It cannot demand an equality the method did not promise.

### Sharing an item type

In the following example, the source and destination may be different types.
The bound on `U` guarantees that the destination accepts the value read from `T`.

```dx
(trait Source (type Item) (read [Self] Item))
(trait Sink (type Item) (write [Self Item] unit/T))

(fn read-int [(x i32/T)] i32/T x)
(impl Source i32/T (type Item i32/T) (read read-int))

(fn (store E) [(xs (array/T E)) (x E)] unit/T
  (array/set xs 0 x))
(impl Sink array/T :params [E] (type Item E) (write store))

(fn (transfer (T Source) (U (Sink (Item (type/of Source Item T)))))
  [(x T) (y U)] unit/T
  (method Sink write y (method Source read x)))

(test "transfer an integer into an array"
  (let xs (array/literal _ 0)
    (do (transfer 42 xs)
      (= (array/get xs 0) 42))))
```

A bare `(U Sink)` leaves its item independent of the source.
An array of booleans fails the equality when the source is an integer.
References can chain through earlier parameters.
Self references and forward references are rejected.
See [the transfer tests](../../../../tests/transfer.test.dx) for forwarding and generic method examples.

### Using the receiver’s item in a method bound

A method can require a source whose item matches the destination's own item.
In `(Source (Item Item))`, the first `Item` names a member of `Source`.
The second means the `Item` of the enclosing `Sink`.
The destination determines this type before the compiler checks the source.

```dx
(trait Source (type Item) (read [Self] Item))
(trait Sink
  (type Item)
  ((copy (S (Source (Item Item)))) [Self S] unit/T))

(fn read-int [(x i32/T)] i32/T x)
(impl Source i32/T (type Item i32/T) (read read-int))

(fn (store E (From (Source (Item E)))) [(xs (array/T E)) (source From)] unit/T
  (array/set xs 0 (method Source read source)))
(impl Sink array/T :params [A] (type Item A) (copy store))

(test "copy an integer into the destination"
  (let xs (array/literal _ 0)
    (do (method Sink copy xs 42)
      (= (array/get xs 0) 42))))
```

Use `(Item Self)` when the source must provide the whole destination type.
A method can also refer to an unambiguous inherited item.
If two parents declare `Item` independently, use an explicit projection such as `(type/of Source Item Self)` to select its owner.
A child’s own `Item` takes precedence over inherited names.
Two paths to the same ancestor still name one item.
An implementation may rename parameters or require less evidence.
It cannot fix the source item to an integer if the method promises to accept any item matching the destination.

### Inferring an item parameter

Use an earlier parameter as the item type when other arguments or the result need to name it.
Here the receiver determines `E` before the lambda is checked.

```dx
(trait Source (type Item) (read [Self] Item))

(fn (first A) [(xs (array/T A))] A (array/get xs 0))
(impl Source array/T :params [A] (type Item A) (read first))

(fn (transform E (T (Source (Item E))) R) [(x T) (f (-> E R))] R
  (apply f (method Source read x)))

(test "receiver supplies the lambda input"
  (let answer (transform (array/literal _ 40) (lambda [x] (+ x 2)))
    (= answer 42)))
```

The receiver can also come from an explicit type argument or the expected result.
Inference runs from the receiver to its item.
Knowing `E` alone cannot select a receiver.
An explicit `E` or a second argument of type `E` must agree with the implementation.
The equality can contain a concrete type, earlier parameters and projections on earlier parameters.

### Inferring parameters inside an item

A receiver can supply a whole type pattern.
Here the item has to be an array, and its element type determines `E`.
The caller can forward the same constraint under different parameter names.

```dx
(trait Source (type Item) (read [Self] Item))

(fn (first A) [(xs (array/T A))] A (array/get xs 0))
(impl Source array/T :params [A] (type Item A) (read first))

(fn (read-first E (T (Source (Item (array/T E))))) [(x T)] E
  (array/get (method Source read x) 0))

(fn (forward A (B (Source (Item (array/T A))))) [(x B)] A
  (read-first x))

(test "infer an element from an associated array"
  (let answer (forward (array/literal _ (array/literal _ 42)))
    (= answer 42)))
```

A scalar item fails this constraint.
Function types work too.
For example, `(Item (-> A B))` can infer both parameters, while `(Item (-> A A))` requires the same input and output.
An alias can only infer arguments used by its target.
A nested projection such as `(Item (array/T (type/of Source Item X)))` checks the element against a known receiver `X`.
It cannot infer `X` from the element.
See the [transfer tests](../../../../tests/transfer.test.dx).

### Passing a method as a callback

With the self-hosted compiler, use `(method/ref Trait label Type)` to select an implementation without capturing a value.
For an instance method the callback takes the receiver first.
Write `_` for the implementation type when the first callback input is known.
For a static method it takes only the declared arguments, which can be empty.
Write `_` when the expected callback result or the result of an immediate application determines `Self`, including inside a wrapper like `(option/T Self)`.
Otherwise supply that type explicitly.

```lisp
(import std/array)
(import std/order)

(test "one comparator sorts and searches"
  (let/* [
    (compare (method/ref order/Ord compare _))
    (items (array/sorted-with (array/literal _ 5 2 8 5) compare))
    ([start end] (array/equal-range-with items 5 compare))]
    (and (= start 1) (= end 3))))
```

Here `array/sorted-with` supplies the element type, so `compare` has type `(-> i32/T i32/T order/T)`.
The first argument in `(apply (method/ref order/Ord min _) 17 42)` also determines the receiver.
An unused reference or a receiver that exits with `trap` supplies no such evidence.
Write `(method/ref order/Ord compare i32/T)` to fix the type explicitly.
The implementation type can also be a bounded type parameter.
The compiler resolves inherited methods, defaults and associated types as it does for direct calls.
A generic method can specialize from an expected callback signature, from a later use of a local binding or from immediate `apply` arguments.
Each binding and its aliases share one specialization.
See the [method reference tests](../../../../tests/fixtures/method-reference.dx) for static factories and cursors.

For example, `option/value-or-else` needs a fallback of type `(-> i32/T)` when the option contains integers.
That result selects the integer implementation of `default/T` even though the factory has no inputs.

```lisp
(import std/default)
(import std/option)

(test "an option supplies the expected result of a default factory"
  (let missing (variant (option/T i32/T) None)
    (= (option/value-or-else missing (method/ref default/T value _)) 0)))
```

A static factory never takes its implementation type from the first argument.
Even if only one implementation is visible, a reference without a result hint needs a written type such as `(method/ref default/T value i32/T)`.

### Binding an instance method

With the self-hosted compiler, use `(method/bind Trait label receiver)` to pass an instance method as a callback.
The expression evaluates the receiver once, even if the callback is never called.
The callback takes the remaining arguments in declaration order.

```lisp
(import std/array)
(import std/equal)

(fn matches [(target i32/T) (items (array/T i32/T))] (array/T bool/T)
  (array/map items (method/bind equal/Eq equal target)))
```

Here the callback has type `(-> i32/T bool/T)`.
Binding a method with only a receiver produces a zero-argument callback.
For example, `(method/bind iter/Cursor next cursor)` advances the same cursor on successive calls.
The method label links to its original declaration and `dx type` shows the callback signature at the binding site.

The receiver fixes the associated types.
When you apply a bound method immediately, the compiler infers the method’s type arguments from the supplied arguments and expected result.
It evaluates the receiver first and the arguments from left to right.
It emits the same direct call as `method` without allocating a callback.

```lisp
(trait Choose ((choose A) [Self A A] A))
(fn (pick A) [(first bool/T) (a A) (b A)] A (if first a b))
(impl Choose bool/T (choose pick))

(fn answer [] i32/T
  (apply (method/bind Choose choose false) 0 42))
```

Here `choose` has callback type `(-> i32/T i32/T i32/T)` and `answer` returns 42.
For a stored callback, a later call or an expected callback type can supply the missing type information.
For example, `(let pick-one (method/bind Choose choose false) (pick-one 0 42))` chooses the same integer specialization.
The receiver still runs once at the original binding.
The local and its aliases share a single signature, so calling `pick-one` with two booleans later in that scope is an error.
If the uses leave a type parameter open, supply an annotation such as `(pick-one (-> i32/T i32/T i32/T))` in the binding.
See the [bound method tests](../../../../tests/fixtures/bound-method.dx).

Use `method/static` for static methods.

### Static trait methods

Use a static method to construct a value when the caller knows the destination type.
Put `:static` after the result type.
In `(method/static Trait label Type arg ...)`, the type selects the implementation at compile time.
The remaining arguments match the declared parameters.
A method with an empty parameter list needs only the type after its label.

```dx
(trait Make
  (make [i32/T] Self :static)
  (zero [] Self :static :default zero)
  (read [Self] i32/T))

(fn (zero (A Make)) [] A
  (method/static Make make A 0))

(struct Counter [(count i32/T)])
(fn counter [(n i32/T)] Counter (new Counter n))
(fn count [(c Counter)] i32/T (get c count))
(impl Make Counter (make counter) (read count))

(test "construct before calling a receiver method"
  (and
    (= (method Make read (method/static Make make Counter 42)) 42)
    (= (method Make read (method/static Make zero Counter)) 0)))
```

A bounded type parameter can select an implementation, as in `zero`.
Static methods share implementation checks, inherited methods, generic specialization and defaults with receiver methods.
A static method can mention `Self` inside a result such as `(result/T Self Error)`.
The explicit type adds no runtime operand.
In either form below the expected result selects the implementation for `i32/T`.
All occurrences of `Self` must agree and a static method’s first argument supplies no receiver information.

```lisp
(import std/json)
(import std/result)

(fn parse-number [(input text/T)] (result/T i32/T json/ReadError)
  (json/read-with input (method/ref json/Decode decode _)))

(fn decode-number [(value json/T)] (result/T i32/T json/DecodeError)
  (method/static json/Decode decode _ value))
```

Use `method` for receiver calls and `method/static` for static calls.
A packed object or view requires receiver methods throughout its parent traits.

### Trait objects

Declare an object with one or more methods in its owning module.
The trait names the bound on concrete implementations.
The name after `:type` declares the opaque packed type.
Use `T` for a module’s principal type.
The name after `:pack` and each method label declare public functions in that module.

A client can pack different receiver types into one array.
The integer contributes twice its value and the counter reflects changes made after packing.

```dx
(namespace scoring
  ; Computes a score for a packed receiver.
  (trait/object Score :type T :pack pack (score [Self] i32/T)))

(struct/private Counter [(mut n i32/T)])
(fn/private current [(c Counter)] i32/T (get c n))
(impl scoring/Score Counter (score current))
(fn/private twice [(n i32/T)] i32/T (* 2 n))
(impl scoring/Score i32/T (score twice))

(test "packed scores retain the original receiver"
  (let/* [
    (counter (new Counter 0))
    (items (array/literal scoring/T (scoring/pack 11) (scoring/pack counter)))]
    (do (set counter n 20)
      (= (+ (scoring/score (array/get items 0)) (scoring/score (array/get items 1))) 42))))
```

For a counter with read and update operations, declare both signatures together.

```lisp
(trait/object Count :type T :pack pack
  (current [Self] i32/T)
  (add [Self i32/T] unit/T))
```

Packing checks every method, evaluates the receiver once and binds each method to that value.
An update through `add` is visible through `current` and through the original receiver.
Implementations may list methods in any order.
Each required label needs an implementation or a default.

Place `:extends` after the pack function name to implement parent traits on the packed type.
The parents can come from other modules and can themselves extend other traits.
A child can add methods or inherit its entire interface.

```lisp
(import api/reading :as r)
(trait/object Count :type T :pack pack :extends r/Read
  (add [Self i32/T] unit/T))
```

If `r/Read` declares `current`, then `(method r/Read current obj)` reads the receiver updated by `(add obj 2)`.
A function bounded by `r/Read` accepts `obj` directly.
When the parent module also declares a packed type, `(r/pack obj)` produces a value of that type sharing the underlying receiver.
The child module generates ordinary functions for the methods it declares locally.

Each inherited signature resolves in its declaring module.
A diamond supplies one implementation per ancestor.
If a more specific trait redeclares a label, naming the parent or the more specific trait selects its respective implementation.
Unrelated parents with the same label require the caller to name the intended parent.
The same restrictions on `Self` apply to inherited signatures and methods with default implementations.

Use `trait/object&private` to make the trait, packed type, pack function and method functions file-local.
`trait/private&object` has the same meaning.
The formatter writes the modifiers in alphabetical order.

The packed type itself implements the trait, so generic callers can use ordinary `method` syntax.
The method can take additional fixed-type arguments after `Self` and return a fixed type, including a record.
Using `Self` in an additional argument or inside a larger result type such as `(array/T Self)` is a compile-time error.
Packing also resolves ordinary defaults and conditional implementations, including bounds on generic record arguments.
The compiler lowers each bound method to a typed closure that captures the shared receiver.
The Wasm call uses a signature-checked reference call.

### Packing an existing trait

Use `trait/view` when the trait already exists.
For example, `std/display` declares its principal type and pack function in two forms.

```lisp
(import std/text)
(trait/view T :of text/Display :pack of)
```

A view creates an opaque nominal type and a generic pack function.
Call methods through the original trait or pass the packed value to a function with that trait bound.
Methods declared by the trait and its ancestors share the captured receiver and use the concrete implementation’s overrides and defaults.
Two views of the same trait have distinct types.
Use `trait/private&view` to keep the type and pack function file-local.

### Returning a packed receiver

With the self-hosted compiler, a method of a packed view or trait object can return `Self` directly.
The method runs on the concrete receiver and the compiler packs the returned value in the same view.
This lets a caller chain operations without knowing the concrete type.

```lisp
(trait/object Step :type Cursor :pack cursor
  (step [Self] Self)
  (position [Self] i32/T))

(fn increment [(n i32/T)] i32/T (+ n 1))
(fn identity [(n i32/T)] i32/T n)
(impl Step i32/T (step increment) (position identity))

(fn answer [] i32/T
  (position (step (step (cursor 40)))))
```

Here `step` has type `(-> Cursor Cursor)` and `answer` returns 42.
An inherited method returns the full child view with its associated types intact.
The packer creates a fresh wrapper even when the implementation returns its receiver unchanged.

Use `(option/T Self)` when there may be no next state or `(result/T Self E)` when the caller needs a typed failure.
The method runs once and the packer wraps only the value inside `Some` or `Ok`.
`None` stays absent and `Err` preserves the original error payload.

```lisp
(import std/option)

(trait/object Walk :type Cursor :pack cursor
  (maybe-next [Self] (option/T Self))
  (position [Self] i32/T))

(fn next [(n i32/T)] (option/T i32/T)
  (if (< n 42) (variant _ Some (+ n 1)) (variant _ None)))
(fn read [(n i32/T)] i32/T n)
(impl Walk i32/T (maybe-next next) (position read))

(test "the last step yields a cursor and the next step stops"
  (match (maybe-next (cursor 41))
    ((Some last)
      (and (= (position last) 42)
        (match (maybe-next last) ((None) true) (_ false))))
    ((None) false)))
```

The outer type must resolve directly to the standard option or result in the namespace declaring the method.
Import aliases work even when the view uses that alias for a different module.
The error type can be a fixed associated type.
See the [executable examples](../../../../tests/fixtures/packed-view.dx) for a generic child view that preserves error identity.

### Iterating from a packed cursor

With the self-hosted compiler, a packed step can return `(option/T (pair/T Item Self))`.
The first field holds the yielded item and the second holds the successor in the same packed view.
The compiler leaves the item untouched, including its identity when it is a reference.
Both type constructors must resolve to their standard declarations in the trait's namespace.

```lisp
(import std/iter)
(import std/option)
(import std/pair)

(trait/object Countdown :type Cursor :pack cursor
  (maybe-step [Self] (option/T (pair/T i32/T Self))))

(fn step [(n i32/T)] (option/T (pair/T i32/T i32/T))
  (if (<= n 0) (variant _ None)
    (variant _ Some (pair/make n (- n 1)))))
(impl Countdown i32/T (maybe-step step))

(test "a countdown yields three, two and one"
  (let items (iter/unfold (cursor 3) maybe-step)
    (= (iter/fold items 0 (lambda [digits n] (+ (* digits 10) n))) 321)))
```

For a `trait/view`, pass `(method/ref Source maybe-step _)` as the step function.
The initial cursor determines the receiver type.
The [persistent cursor tests](../../../../tests/fixtures/persistent-cursor.dx) combine forward and backward implementations of one trait with an associated item type.

For fallible transitions, declare `(try-step [Self] (result/T (option/T (pair/T Item Self)) Error))`.
Pass `(method/ref Source try-step _)` to `iter/try-unfold` when the trait is named `Source`.
Both `Item` and `Error` can be fixed associated types.
Only the successor can contain `Self`.
A step that fails or reaches the end creates no new packed cursor.

### Packing a view with fixed associated types

A view can hold values from different implementations of a trait when they agree on the types used by its methods.
Put the equalities inside the `:of` bound.
Here both an integer and an array of integers can provide an `i32/T`.

```dx
(trait Source (type Item) (read [Self] Item))
(trait/view IntSource :of (Source (Item i32/T)) :pack pack)

(fn identity [(x i32/T)] i32/T x)
(impl Source i32/T (type Item i32/T) (read identity))

(fn (head A) [(xs (array/T A))] A (array/get xs 0))
(impl Source array/T :params [A] (type Item A) (read head))

(fn (value (T (Source (Item i32/T)))) [(x T)] i32/T
  (method Source read x))

(test "two different receivers in one array of sources"
  (let sources (array/literal _ (pack 40) (pack (array/literal _ 2)))
    (= (+ (value (array/get sources 0)) (value (array/get sources 1))) 42)))
```

The pack function rejects an array of booleans.
The packed type itself implements `Source` with `Item` fixed to `i32/T`, so the generic `value` function accepts it.
Methods operate on the captured receiver, including changes made after packing.

Bind every associated type exactly once, including inherited items.
Two paths to one declaration share a binding.
Separate declarations with the same name cannot share one view.
Methods may use the fixed types inside other types, including callbacks.
Generic and static methods remain unsupported.
Only the first parameter and the [supported result positions](#returning-a-packed-receiver) may use `Self`.
An additional parameter, error payload or mutable array cannot contain `Self`.
See [view tests](../../../../tests/trait-views.test.dx).

### Generic trait views

Use a type parameter in the view header when several item types need the same interface.
Give each parameter a distinct unqualified name and use it in the associated type bindings.
The names `Self`, `_` and built-in types are reserved.
At the pack declaration, `dx type` shows the concrete receiver as `Self` and keeps the written parameter names.
At a call, it shows the receiver and item types inferred there.

The pack function infers the parameter from the receiver's associated type.
Each application of the view is a distinct type.

```dx
(trait Source (type Item) (read [Self] Item))
(trait/view (SourceOf E) :of (Source (Item E)) :pack pack)

(fn (head A) [(xs (array/T A))] A (array/get xs 0))
(impl Source array/T :params [A] (type Item A) (read head))

(fn (wrap E (T (Source (Item E)))) [(x T)] (SourceOf E)
  (pack x))

(test "each source keeps its own item type"
  (let/* [
    (n (wrap (array/literal _ 42)))
    (flag (pack (array/literal _ true)))]
    (and (method Source read flag) (= (method Source read n) 42))))
```

Here `n` has type `(SourceOf i32/T)` and `flag` has type `(SourceOf bool/T)`.
Putting them in one homogeneous array is a type error.
The view can declare multiple parameters and use them in different item bindings.
Each method still has a fixed signature for a given application of the view.
See [view tests](../../../../tests/trait-views.test.dx) for private views, inheritance and callbacks.

### Trait declarations and implementations

Declare a file-local trait with `(trait/private Read (read [Self] i32/T))`.
Within that file, use `Read` in private function bounds, method calls, implementations and the parent list of another private trait.
Its method signatures may use file-local types.
Each module owns its own declaration, so two modules can independently implement their private `Read` for i32.
Imported modules cannot name it.
Public function bounds, public trait parent lists and the prerequisites of an implementation for a public trait on a public type constructor must all be publicly visible.

Declare a prerequisite with `(trait Ordered :extends Equal (compare [Self Self] i32/T))`.
The parent can appear later in the module or come from an import.
Every receiver implementing Ordered must also implement Equal.
A generic function bounded by Ordered can call a function bounded by Equal or call an Equal method directly.
A whole-constructor implementation must guarantee the parent for every type argument its own bounds admit.
A bound on a method’s own type parameter applies only at calls to that method.
The compiler checks parents after collecting implementations, so an implementation of Equal can follow one of Ordered even if no code uses either trait.
If Equal is missing, the diagnostic points to Ordered in the `impl` declaration.
If the Equal implementation requires a stronger bound, the diagnostic names the unsatisfied bound and its type parameter first, then the parent requirement.

List multiple prerequisites after `:extends`, as in `(trait Key :extends Hashable Equal)`.
A receiver must implement every parent.
If two paths reach the same method declaration, `method` calls its implementation once.
If one parent redeclares a method inherited from another, the more specific declaration wins regardless of parent order.
If unrelated parents declare the same label, name the intended trait in the call, for example `(method Hashable code key)`.

In `(impl s/Score Counter (score current))`, the compiler checks `current` against the signature of `score` with `Self` bound to `Counter`.
The compiler checks the target even if no method call uses it.
A signature mismatch points at `current`.
A closed alias such as `(type/alias Row (array/T i32/T))` names one receiver.
An implementation for `Row` applies to integer arrays and leaves other element types available for separate implementations.
Parameter numbering starts at one for the receiver.
A whole-constructor implementation is checked with the constructor’s parameter names.
The same diagnostic points at a written `:default` function, including imported names.
The detail is `UnknownTarget`, `TypeParameterCount(expected, actual)`, `UnsatisfiedBound(trait_name)` for a default requiring a stronger bound, `ParameterCount(expected, actual)`, `ParameterType(index, expected, actual)` or `ReturnType(expected, actual)`.

A method declaration may end with `:default` and the name of a generic function.
For example, `(score [Self i32/T] i32/T :default default-score)` lets an implementation omit `score`.
The function takes a leading type parameter for the receiver.
Its parameter and result types must match the method for every receiver, and the declaring trait must imply any bounds on that parameter.
The compiler checks the default even if every implementation overrides it.
The target name resolves in the module declaring the trait, so it can name a private helper.

A default may call required methods on its receiver.
Calling an inherited method uses the override from the receiver’s implementation of the declaring trait, or specializes the default for that receiver when the implementation omits the method.
For example, `order/min` and `order/max` call default methods of `order/Ord`.
Each default calls `compare` once and returns the left operand on a tie.

An `impl` supplies each required method declared by that trait and may override its defaults.
An inherited method uses the parent’s implementation.
For example, if Equal declares `equal`, then `(method Ordered equal a b)` checks that `a` implements Ordered and invokes the Equal implementation.
If Ordered declares its own method with that label, naming Ordered selects its declaration and naming Equal selects the parent’s.
A derived trait may add zero methods.

An ordinary method takes a `Self` receiver first.
A static method selects `Self` by type.
A concrete implementation of a method with no type parameters uses a monomorphic function of the required signature.
A whole-constructor implementation maps its methods to generic functions.
There is one implementation per trait and concrete source type.
A type parameter can declare multiple bounds as `(T TraitA TraitB)`.
Bounds are checked when calling other generic functions too.
Concrete methods lower to direct Wasm calls.
The primitive `=` compares two i32 values.

To cover all applications of a generic type, give `impl` the bare constructor.
The target function’s leading type parameters correspond positionally to the constructor arguments.
Bounds on those parameters apply to the whole implementation.
Bounds on method parameters apply at the call.
See [pair.dx](../../../../std/pair.dx) for structural equality and [trait.dx](../../../../compiler/trait.dx) for resolution.
A concrete application of an already covered constructor cannot supply an overlapping implementation.
An overlap diagnostic shows both receiver types and points to both declarations.
When an explicit implementation in the entry namespace overlaps one in an import, the diagnostic points first to the entry declaration and uses its import aliases.
For a conflict with a derived implementation, the second location identifies the trait in the `:derive` list.

The same rule applies to built-in arrays.
For example, `(impl Display array/T (display display-array))` uses a generic method that takes `(array/T Item)`.
Nested arrays resolve their element bounds recursively.

Declare a trait under its local name in its defining module.
For example, `std/equal` declares `Eq` and uses `(method Eq equal x y)` internally.
Clients use `equal/Eq` in bounds, implementations and method calls.
Method labels stay local to the trait.

### Fixed receiver arguments

An implementation can fix some arguments of a generic type.
List the remaining parameters after `:params`.
Each parameter must appear directly or inside an [array](#array-patterns-in-trait-implementations), [struct or enum](#struct-and-enum-patterns-in-trait-implementations), or [function type](#function-patterns-in-trait-implementations).
Its first occurrence binds it in `:params` order.
Later occurrences require the same type.
Fixed arguments must be complete types.
The target function takes just the remaining parameters followed by any method parameters.
Their names can differ from the ones in the implementation.

```dx
(struct (Entry K V) [(key K) (value V)])
(trait Read (type Item) (read [Self] Item))

(fn (load A) [(row (Entry text/T A))] A (get row value))

(impl Read (Entry text/T V) :params [V]
  (type Item V)
  (read load))

(test "only the value type varies"
  (and (method Read read (new Entry "ready" true))
    (= (method Read read (new Entry "count" 42)) 42)))
```

Here `(Entry i32/T bool/T)` has no `Read` implementation.
A second rule for `(Entry i32/T V)` would be disjoint.
A rule for `(Entry K bool/T)` would overlap at `(Entry text/T bool/T)` and is rejected in either declaration order.
Bounds restrict when a rule can be used.
They never break ties between overlapping rules.

Ordinary and static methods use the same receiver matching.
Associated types, inherited methods and derived field bounds use the same remaining arguments.
See [executable examples](../../../../tests/fixed-impl.test.dx) and [text-keyed JSON maps](standard-library.md#json-objects-as-maps).

### Repeated receiver arguments

The pattern `(pair/T A A)` binds one type parameter.
Both elements must have the same type, so a method can safely return either one.

```dx
(import std/pair)

(trait Pick (type Item) (pick [Self bool/T] Item))

(fn (choose T) [(p (pair/T T T)) (left bool/T)] T
  (if left (get p first) (get p second)))

(impl Pick (pair/T A A) :params [A]
  (type Item A)
  (pick choose))

(test "the two elements have the same type"
  (= (method Pick pick (pair/make 20 22) false) 22))
```

A generic caller with `(pair/T X X)` can use this implementation.
Two independent parameters in `(pair/T X Y)` give no such guarantee.
The repeated pattern leaves room for a separate implementation on `(pair/T text/T i32/T)`.
It overlaps with `(pair/T text/T V)` because both match `(pair/T text/T text/T)`.

Parameter names belong to their own implementation.
Overlap checks combine the equality constraints on positions from both declarations.
See [receiver tests](../../../../tests/repeated-impl.test.dx) and [shared folds](standard-library.md#shared-folds).

### Array patterns in trait implementations

A receiver can bind a parameter under one or more `array/T` constructors.
The following implementation matches an array of rows.
It binds `A` to the cell type.
Rows can have different lengths.

```dx
(trait Rows
  (type Cell)
  (row [Self i32/T] (array/T Cell)))

(fn (get-row A) [(matrix (array/T (array/T A))) (index i32/T)] (array/T A)
  (array/get matrix index))

(impl Rows (array/T (array/T A)) :params [A]
  (type Cell A)
  (row get-row))

(test "the associated type is the cell inside a row"
  (let matrix (array/literal _ (array/literal _ 20 22) (array/literal _ 42))
    (= (array/get (method Rows row matrix 1) 0) 42)))
```

A flat `(array/T i32/T)` cannot use this implementation.
In a generic function, `(array/T X)` alone also gives no guarantee that `X` is an array.
A three-dimensional array matches with an array as the cell type.

The compiler checks for a finite type that could satisfy both receiver patterns, even when no method is called.
For example, `(pair/T A A)` and `(pair/T X (array/T X))` can coexist.
Matching both would require `X` to equal an array of itself.
`(pair/T A A)` and `(pair/T X (array/T i32/T))` overlap when both elements are integer arrays.

See [array receiver tests](../../../../tests/nested-impl.test.dx) for callback inference, static methods and inheritance.

### Struct and enum patterns in trait implementations

A receiver pattern can bind parameters inside generic structs and enums.
For example, a trait can project both parts of a pair stored in an array.
The names in `:params` follow the first occurrence of each parameter, reading the expanded receiver from left to right.

```dx
(import std/pair :as p)
(import std/text)

(trait Entries
  (type Key)
  (type Value)
  (key [Self i32/T] Key)
  (value [Self i32/T] Value))

(fn (key-at K V) [(entries (array/T (p/T K V))) (i i32/T)] K
  (get (array/get entries i) first))

(fn (value-at K V) [(entries (array/T (p/T K V))) (i i32/T)] V
  (get (array/get entries i) second))

(impl Entries (array/T (p/T K V)) :params [K V]
  (type Key K)
  (type Value V)
  (key key-at)
  (value value-at))

(test "the key and value have independent types"
  (let rows (array/literal _ (p/make "answer" 42))
    (and (text/= (method Entries key rows 0) "answer")
      (= (method Entries value rows 0) 42))))
```

Import aliases keep the identity of the original constructor.
A different struct with the same fields is a distinct type.
An implementation for `(array/T (option/T A))` can coexist with the pair implementation.
A second one for `(array/T (p/T A A))` overlaps with it whenever the key and value types agree.

Type aliases expand before matching.
For example, `(type/alias (Duo A) (p/T A A))` makes `(array/T (Duo A))` require equal element types in every pair.
An alias cannot hide an unused receiver parameter.
See the [executable examples](../../../../tests/nominal-impl.test.dx).

### Function patterns in trait implementations

An implementation can bind parameters in an ordinary function type nested under an array, struct or enum.
For example, an array of handlers can supply both the input and the output of a trait method.

```dx
(trait Invoke
  (type Input)
  (type Output)
  (run [Self Input] Output))

(fn (first A B) [(handlers (array/T (-> A B))) (x A)] B
  (apply (array/get handlers 0) x))

(impl Invoke (array/T (-> I O)) :params [I O]
  (type Input I)
  (type Output O)
  (run first))

(test "the callback determines both method types"
  (let predicates (array/literal (-> i32/T bool/T) (lambda [n] (> n 0)))
    (method Invoke run predicates 42)))
```

Read the inputs from left to right, then the result.
`(-> R)` has no inputs and can coexist with `(-> A R)`.
The pattern `(-> A A)` requires identical input and result types.
It overlaps with `(-> I O)` when both are the same type, so the compiler rejects those two implementations of the same trait on callback arrays.

Native function references follow the same binding order.
Each native result occupies its own slot.
For example, a handler can return the original input alongside a flag.

```dx
(import std/pair)

(type/alias (Checked A B) (FnRef A [A B]))
(trait Check
  (type Input)
  (type Flag)
  (check [Self Input] Flag))

(fn (flag A B) [(fs (array/T (Checked A B))) (x A)] B
  (let [_ answer] (apply (array/get fs 0) x) answer))

(impl Check (array/T (Checked I F)) :params [I F]
  (type Input I)
  (type Flag F)
  (check flag))

(fn positive [(n i32/T)] (pair/T i32/T bool/T)
  (pair/make n (> n 0)))

(test "the second native result determines the flag type"
  (let fs (array/literal (Checked i32/T bool/T) (ref/values positive))
    (method Check check fs 42)))
```

The signatures `(FnRef A [A B])` and `(FnRef A A B)` have different arities.
The first takes one input and returns two values.
The second takes two inputs and returns one value.
Write `[]` for no results and a bare type for one.
Ordinary callbacks and native references match independently.

Continuation patterns use the same input and result rules.
A receiver containing `(cont/T A [A B])` can project `B` after resuming with an `A`.
It can coexist with a receiver containing `(FnRef A [A B])` in the same trait.
See the [executable continuation tests](../../../../tests/continuation-recovery.mjs).

### Implementing a trait directly on a function

A function can itself be the receiver.
The implementation below works for any unary closure, including one that captures a local variable.

```dx
(trait Invoke
  (type Input)
  (type Output)
  (run [Self Input] Output))

(fn (call A B) [(f (-> A B)) (x A)] B
  (apply f x))

(impl Invoke (-> I O) :params [I O]
  (type Input I)
  (type Output O)
  (run call))

(test "the closure supplies the argument and result types"
  (let/* [
    (limit 41)
    (above (lambda [(n i32/T)] bool/T (> n limit)))]
    (method Invoke run above 42)))
```

The same trait can have implementations for `(-> R)`, `(FnRef I O)` and `(cont/T I O)`.
A declaration for `(-> I I)` would overlap with the unary implementation above.
The compiler rejects the overlap in either declaration order.
Native and continuation methods can project individual results from a signature such as `(FnRef A [A B])`.
See the [ordinary](../../../../tests/callback-impl.test.dx) and [native](../../../../tests/native-impl.test.dx) callback tests.

A [named callback](#named-native-callbacks) or continuation can have its own implementation.
For example, given `(fn/type Step (FnRef i32/T i32/T))`, an implementation for `Step` can coexist with one for `(FnRef I O)`.
Only values of the declared type or an alias of it select the `Step` implementation.
If `(cont/type Job Step)` names a continuation, use `Job` as its receiver.
A continuation inferred from `(cont/new f)` without a `Job` result type has a separate identity.

### Nullable reference patterns

In `(array/T (Nullable (array/T A)))`, a row can be null and `A` is the element type inside a present row.
An implementation for this pattern can coexist with one for `(array/T (array/T A))`.
The receiver's static type selects the implementation even when the array is empty.

```dx
(type/alias (Row A) (Nullable (array/T A)))
(trait Rows (type Item))
(impl Rows (array/T (Row A)) :params [A] (type Item A))

(fn first [(rows (array/T (Row i32/T)))] (type/of Rows Item (array/T (Row i32/T)))
  (let row (array/get rows 0)
    (if (ref/is-null row) 0 (array/get (ref/require-non-null row) 0))))

(test "a missing row still determines its element type"
  (= (first (array/new-default (Row i32/T) 1)) 0))
```

A nullable reference can also be the receiver itself.
Dispatch uses its declared type even when the value is null.
A separate implementation for `(array/T A)` can handle non-null arrays without a null check.

```dx
(trait Head
  (type Item)
  (head [Self Item] Item))

(fn (first-or A) [(xs (Nullable (array/T A))) (fallback A)] A
  (if (ref/is-null xs)
    fallback
    (array/get (ref/require-non-null xs) 0)))

(impl Head (Nullable (array/T A)) :params [A]
  (type Item A)
  (head first-or))

(test "the fallback has the element type of the null receiver"
  (method Head head (ref/null (array/T bool/T)) true))
```

The compiler checks the argument of `Nullable` when it reads the implementation.
It must be a non-null reference type after alias expansion.
A bare parameter `A` could be a scalar, so `(Nullable A)` is invalid.
See [dispatch on nullable arrays, structs and enums](../../../../tests/nullable-impl.test.dx).

### Option propagation

In a function or lambda returning `(option/T B)`, `(try/option value)` evaluates an `(option/T A)` once.
It yields the payload of `Some` or returns `None` immediately from that function or lambda.
The two payload types can differ.
The expected type at the use site can supply a missing operand payload type.
An inferred lambda can supply the return type in a later expression.

```dx
(import std/option :as o)

(fn positive [(input (o/T i32/T))] (o/T bool/T)
  (variant o/T Some (> (try/option input) 0)))

(test "absence skips the comparison"
  (match (positive (variant o/T None)) ((None) true) (_ false)))

(test "the output payload can differ from the input"
  (match (positive (variant o/T Some 1)) ((Some true) true) (_ false)))
```

### Returning an error for a missing option

In a function or lambda returning `(result/T B E)`, write `(try/option input :error fallback)`.
A `Some` yields its payload and skips the fallback.
On `None`, the nearest callable evaluates the fallback once and immediately returns `Err` with that payload.
The fallback must have type `E`.
It can also supply the error type of a later `Ok` in an inferred body.

```dx
(import std/option :as o)
(import std/result :as r)
(import std/text)

(fn required [(name text/T) (input (o/T i32/T))] (r/T i32/T text/T)
  (let n (try/option input :error (text/format "missing " name))
    (variant r/T Ok (+ n 1))))

(test "attach the name only for a missing value"
  (and (= (r/value-or (required "count" (variant o/T Some 41)) 0) 42)
    (match (required "count" (variant o/T None))
      ((Err message) (text/= message "missing count"))
      (_ false))))
```

Use `result/of-option` for an eager conversion that keeps the result in the current expression.
Use `match` when the absent case needs its own handling.
For two sequential reads, see [iter/zip-with](../../../../std/iter.dx).
A missing first value prevents the second read.

### Result propagation and inference

In an unannotated lambda, a final `if` or `match` can combine a bare `Ok` with a direct `raise` in either order.
The success payload supplies the first argument of `result/T` and the raised value supplies the second.
This works through the final expressions of `do`, `let` and `let/*`.
A condition or binding initializer has its own type context.

A complete result type in another branch can supply the expected type of a raised value, even when the raise comes first.
If every branch raises, supply a result annotation or a callback signature.
If the raised value itself needs context, give it a concrete type or supply the error type in another branch.

Directly raised constructors in sibling result branches share their own type arguments.
For example, `(raise (variant o/T None))` and `(raise (variant o/T Some 9))` establish `(o/T i32/T)` in either order.
One branch can omit the owner with `_` when another identifies it.
The error type can itself be a result with independent success and error types.
Only the selected payload executes.

Inside a named block, the checker must resolve any `leave` before closing the block.
If the lambda result is still unknown there, give a raised payload that needs context an explicit type, or annotate the lambda result.

```dx
(import std/result :as r)
(import std/text)

(test "infer the lambda result from Ok and raise"
  (let check (lambda [(n i32/T)]
    (if (< n 0) (raise "negative") (variant r/T Ok n)))
    (match (check -1)
      ((Err message) (text/= message "negative"))
      (_ false))))
```

An inferred lambda may also use `try/result` or `try/option` before the final expression determines the return type.
The operand must supply enough information to determine the success payload at that point.
A `try/result` operand can also supply the error type of the lambda’s final `Ok`.
With `:map-error`, the mapper’s output supplies that type.
Its success type may change.
All propagated errors must agree within each lambda.

```dx
(import std/result :as r)
(import std/text)

(test "propagate text errors while changing the success type"
  (let positive (lambda [(v (r/T i32/T text/T))]
    (let n (try/result v) (variant r/T Ok (> n 0))))
    (match (positive (variant r/T Err "stop"))
      ((Err s) (text/= s "stop"))
      (_ false))))
```

An early `return` and the final expression of a lambda can determine each other’s array element type.
This works for a captured value as well as a parameter.
If every exit returns an empty array, supply the element type on a literal or in the signature.

```dx
(fn (collector A) [(item A)] (-> bool/T (array/T A))
  (let collect (lambda [(keep bool/T)]
    (if keep (array/literal _ item) (return (array/literal _))))
    collect))

(test "a captured item supplies the element type of the early return"
  (let f (collector 42)
    (and (= (array/length (f false)) 0) (= (array/get (f true) 0) 42))))
```

### Choosing a callback

An annotated lambda can supply input types to another arm of an `if`, `match` or `select`.
Either arm can come first.
Here the second lambda supplies `i32/T` for `x` in the first lambda.
Both capture `offset` from the enclosing function.

```dx
(fn adjust [(add bool/T) (offset i32/T)] i32/T
  (let step (if add
    (lambda [x] (+ x offset))
    (lambda [(x i32/T)] (- x offset)))
    (step 41)))

(test "a later arm supplies the parameter type"
  (and (= (adjust true 1) 42) (= (adjust false 2) 39)))
```

Sibling callbacks can also supply each other’s array element type.
One arm can provide the input type while the other uses that input to build an array.

```dx
(fn size [(skip bool/T)] i32/T
  (let collect (if skip
    (lambda [(n i32/T)] (array/literal _))
    (lambda [n] (array/literal _ n)))
    (array/length (collect 42))))

(test "the two arms determine one callback signature"
  (and (= (size true) 0) (= (size false) 1)))
```

A named function or a local closure can also supply a sibling’s signature.
The checker uses the binding visible at the reference, including a captured local that shadows a global.
A known result can provide the input type for a returned lambda.
A generic function reference can specialize against a known sibling.
Two unspecialized identity functions alone leave the type ambiguous.

```dx
(fn increment [(x i32/T)] i32/T (+ x 1))

(fn change [(increase bool/T)] i32/T
  (let step (if increase increment (lambda [x] (- x 1)))
    (step 41)))

(test "a named function supplies the other arm’s input"
  (and (= (change true) 42) (= (change false) 40)))
```

Annotations combine by position across branches and across elements of an inferred array.
For example, `[(x i32/T) y]` and `[n (enabled bool/T)]` establish the inputs `i32/T` and `bool/T` for both lambdas.
Explicit annotations must agree.
If no sibling or enclosing signature determines a parameter type, annotate it.

A generic parameter such as `(-> T U)` can supply a lambda’s input before its result is known.
Here `41` determines `T` in both arms, and their comparisons determine `U`.
The same inference works when the value argument comes first.

```dx
(fn (invoke T U) [(step (-> T U)) (value T)] U
  (step value))

(fn check-limit [(above bool/T) (limit i32/T)] bool/T
  (let answer (invoke
    (if above (lambda [n] (> n limit)) (lambda [n] (< n limit)))
    41)
    answer))

(test "both callbacks infer an integer input and boolean result"
  (and (check-limit true 40) (check-limit false 42)))
```

The same rule applies to `match`, `select` and the final expression in `let`, `let/*` and `do`.
Each lambda keeps its own captures.
The arms must agree on one function type.
When a callback returns `(r/T A E)`, an `Ok` in one arm can determine `A` and an `Err` in another can determine `E`.
A sibling argument or constructor field can also supply a missing type.

When match arms construct different variants of the same generic enum, a seed of type `A` can determine the input of a callback of type `(-> A B)`.
Its result can in turn determine the input of `(-> B C)`, even when that arm comes first.
If the callbacks depend on each other without a known input, annotate a parameter to break the cycle.

The standalone checker can also infer the input of `(next (lambda [x] x))` from `(variant Step Seed 42)` in the other arm of an `if`.
Here `next` takes a function of type `(-> A B)` and returns `(Step A B)`.
The seed fixes `A` to `i32/T` and the lambda body supplies the same type for `B`.
This also works with `(choose flag a b)` when a generic function takes both alternatives as the same type `T`.
Either argument can supply the seed.

Naming the result with `(let g (next (lambda [x] x)) g)` preserves the same inference.
For both `let` and `let/*`, the result type also guides the initializer of a directly returned name with a partial annotation.
In `(let (g (Step _ _)) (next (lambda [x] x)) g)`, the seed still determines the input of `x`.
An explicit argument such as `bool/T` in `(Step bool/T _)` stays fixed and conflicts with an integer seed.
A later `{:g}` pattern binds a new `g`, while `{g other}` binds only `other`.
A generic function bound by name can still be called at another type before the body returns it.

To give the same partial type without introducing a binding, write `(as (Step _ _) (next (lambda [x] x)))`.
An enclosing type can fill holes in nested ascriptions.
For example, `(as (array/T bool/T) (as (array/T _) (array/literal _)))` gives the empty array a boolean element type.
Every written constraint still has to match the value.

An enclosing generic signature can leave some or all inputs unknown.
In this example, `increment` determines the open input of `twice`.
The lambda takes the same input and both choices must return that type.

```dx
(fn (twice A) [(step (-> A A))] (-> A A)
  (lambda [x] (step (step x))))

(fn increment [(x i32/T)] i32/T (+ x 1))

(test "a choice supplies the input of a generic callback"
  (let shift (twice (if false increment (lambda [x] (- x 1))))
    (= (shift 44) 42)))
```

For a parameter of type `(-> A bool/T B)`, a sibling annotation such as `[(x i32/T) flag]` supplies the first input while the enclosing signature supplies the second.
A later callback can also supply the type of an earlier callback in a composition.
The checker uses the actual bindings in each branch.
In this example, `base` supplies the integer input for `n`.
The selected function’s result supplies the integer input for `x`.
The argument expressions still run once in written order.

```dx
(fn (compose A B C) [(g (-> B C)) (f (-> A B))] (-> A C)
  (lambda [x] (g (f x))))

(fn inc [(n i32/T)] i32/T (+ n 1))

(test "a local function in a later match supplies an earlier input"
  (let step (compose
    (lambda [x] (* 2 x))
    (let base inc
      (match true
        (true base)
        (false (lambda [n] n)))))
    (= (step 20) 42)))
```

If two `match` arms return incompatible types, the diagnostic identifies the later arm by its one-based position and points to its body, including after a `:when` guard.
The comparison follows source order even when the earlier arm needed type information from the later one.

### Partially known callback results

With `ref/values`, a known result slot can determine the other slots even when the callback takes no arguments.
In this example the first slot fixes `A` to `i32/T`.
Both fields have type `(option/T A)`, so the second slot fixes `B` to `(option/T i32/T)`.

```dx
(import std/option)
(import std/pair)

(fn/private (empty-two A) [] (pair/T (option/T A) (option/T A))
  (let absent (variant (option/T A) None)
    (pair/make absent absent)))

(fn/private (second B) [(f (FnRef [(option/T i32/T) B]))] B
  (let [_ value] (apply f) value))

(test "one known result determines the other"
  (let value (second (ref/values empty-two))
    (match value
      ((None) true)
      ((Some _) false))))
```

A middle or trailing slot can supply the same information.
To give the second slot explicitly, use `(as (FnRef [_ (option/T i64/T)]) (ref/values empty-two))`.
All known slots must agree.
With neither inputs nor known results, this callback still needs an annotation.

An argument can determine the element type of empty arrays returned by a callback, even when that argument comes later.
Here the fallback fixes `A` to `(array/T i32/T)`.
Both exits of the lambda use that type.
The same inference works if the signature spells out `(-> bool/T (array/T A))` and another argument supplies the element `A`.

```dx
(fn (read-or A) [(read (-> bool/T A)) (enabled bool/T) (fallback A)] A
  (if enabled (read true) fallback))

(test "an argument supplies the element type for both callback exits"
  (let xs (read-or
    (lambda [flag]
      (if flag (return (array/literal _)) (array/literal _)))
    true
    (array/literal _ 42))
    (= (array/length xs) 0)))
```

The checker can also use a second callback or another field of a generic constructor.
At runtime arguments and fields still evaluate once in source order.
When no operand determines the element type, annotate a literal or the callback result.

A generic call can supply the owner and some type arguments of an unannotated callback’s return value.
In this example `r/and-then` supplies `text/T` from the input.
The comparison supplies `bool/T`, so `changed` has type `(r/T bool/T text/T)`.

```dx
(import std/result :as r)

(test "change the success type in a callback"
  (let/* [
    (input (variant (r/T i32/T text/T) Ok 42))
    (changed (r/and-then input
      (lambda [n] (variant _ Ok (> n 0)))))]
    (match changed ((Ok true) true) (_ false))))
```

The same rule lets `r/or-else` retain the success type while a callback changes the error type.
A later argument can supply a shared type parameter.
Argument expressions still run in source order.
Callback and result aliases can supply a constructor owner.
For a record, use `(new {value expression})` when the callback result identifies the record.
See [callback result tests](../../../../tests/callback-results.test.dx).

Two callbacks in one generic call can contribute different arguments of the same result type.
In this example the first callback supplies `A` and the second supplies `E`.
Both receive their input type from the later argument `42`.
Each callback keeps its own bindings and captures.

```dx
(import std/result :as r)

(fn (choose I A E) [(yes (-> I (r/T A E))) (no (-> I (r/T A E))) (x I) (ok bool/T)] (r/T A E)
  (if ok (yes x) (no x)))

(test "callbacks supply complementary result types"
  (let answer (choose
    (lambda [n] (variant r/T Ok n))
    (lambda [n] (variant r/T Err "stop"))
    42 true)
    (match answer ((Ok 42) true) (_ false))))
```

Either callback may come first.
A callback that only raises can use its sibling’s success type when their signatures share that type parameter.
If both callbacks only construct `Ok`, the compiler still needs an error type from another argument or the calling context.

The same inference works for callback fields of a generic record and callback payloads of a single enum variant.
Named fields may appear in either order.
Each lambda gets its parameter types from its own field declaration, including through aliases.
A later field can determine a shared input type.

```dx
(import std/result :as r)

(struct (Cases A E) [(ok (-> i32/T (r/T A E))) (bad (-> text/T (r/T A E)))])

(test "infer both result arguments from named callback fields"
  (let cases (new Cases {
    bad (lambda [message] (variant _ Err message))
    ok (lambda [n] (variant _ Ok (+ n 1)))})
    (match (apply (get cases ok) 41)
      ((Ok 42) true)
      (_ false))))
```

Here `cases` has type `(Cases i32/T text/T)`.
Constructing the record captures each lambda’s environment.
Calling a field with `apply` runs that body.

Array elements share a single callback signature.
In `(-> i32/T (r/T _ _))` the first hole is the success type and the second is the error type.
They can differ.
Here the two callbacks determine `i32/T` and `text/T` respectively.

```dx
(import std/result :as r)

(test "an array of callbacks shares result type arguments"
  (let actions (array/literal (-> i32/T (r/T _ _))
    (lambda [n] (variant r/T Ok (+ n 1)))
    (lambda [n] (variant r/T Err "stop")))
    (match (apply (array/get actions 0) 41)
      ((Ok 42) true)
      (_ false))))
```

With an inferred element type `_`, one lambda can specify its parameter as `[(n i32/T)]` and the other can use `[n]`.
Either order works.
An explicitly named constructor in one lambda can identify the enum for `(variant _ ...)` in another.
A named function with a concrete signature can also complete an earlier callback’s result.

### Propagation diagnostics

See [the executable propagation examples](../../../../tests/propagation.test.dx).

The one-argument form of `try/result` forwards errors unchanged.
Its operand and the enclosing function or lambda must have the same error type.
The checker points at the operand and names both error types using the current file’s imports.
Compiling parsed forms directly keeps `TypeMismatch(expected, actual)`.
A `raise` payload must also match the enclosing error type.

### Translating errors during propagation

Use `(try/result value :map-error mapper)` to translate an error and immediately return it from the nearest function or lambda.
If `value` has type `(result/T A E)` and the enclosing callable returns `(result/T B F)`, the mapper has type `(-> E F)`.
The expression evaluates `value` once.
On success it yields the payload of type `A` and skips the mapper expression entirely.
On failure it evaluates the mapper and calls it once, even if `E` and `F` coincide.
Use `result/map-error` when the transformed result itself is needed.

The expected type of the `try/result` expression can supply `A` while the mapper’s parameter supplies `E`.
For example, if the expression must produce `(option/T i32/T)`, its operand can be `(variant result/T Ok (variant option/T None))` with a mapper that accepts `bool/T`.
The operand then has type `(result/T (option/T i32/T) bool/T)`.
For a generic mapper such as an identity function, the enclosing error type can determine both its output and its input.

When migrating a nested call, check whether constructing the mapper has side effects.
Ordinary function arguments run eagerly.
Bind the mapper first if construction must also run on success.

```dx
(import std/result :as r)
(import std/text)

(fn read-count [(input (r/T i32/T bool/T))] (r/T i32/T text/T)
  (let n (try/result input :map-error (lambda [retry] (if retry "retry" "stop")))
    (variant r/T Ok n)))

(test "translate a flag before propagating the error"
  (match (read-count (variant r/T Err false))
    ((Err message) (text/= message "stop"))
    (_ false)))
```

A typed mapper can supply the missing error type of an `Ok` constructor.
An untyped lambda can infer its input from the operand.
If neither supplies the source error type, annotate the operand or the lambda parameter.

### Inferring propagation operands

When a generic function call is the operand of one-argument `try/result`, its error type can be inferred from the enclosing function’s result.
Its success type can differ from the enclosing success type.
For example, in `text/of-iter`, `(try/result (iter/try-fold items 0 step))` passes an i32 accumulator to the callback even though the enclosing function returns `(result/T text/T i32/T)`.
A known type at the use site, such as `(as i32/T (try/result (fail false)))`, can also supply the missing success type.
A direct `(try/result (variant result/T Ok 41))` can infer its success type from the payload and its error type from the enclosing function.
A bare `Err` still needs a success context or an explicit result type.

For `(try/result (if condition yes no))`, an `Ok` arm can provide the success type for a bare `Err` in another arm.
Either branch order works, including nested `if/likely` and `if/unlikely` forms.
If all arms construct bare errors, supply a success type at the use site.
The final expression of a `do`, `let` or `let/*` inside `try/result` also receives the propagated error type.
When the sequence is itself a branch, its tail can borrow the success type from a sibling or supply that type to a sibling.
Earlier statements and binding initializers use their own type context.
An unreachable tail after an unconditional exit cannot supply the success type to another arm.

Nested mixtures of `if` and `match` inside `try/result` share this context.
For example, an inner `match` with an error in every arm can use the success type from a later outer `Ok`.
An arm can use a pattern-bound value in either payload.
Guards must return `bool/T`, and guarded patterns still need coverage for the case where the guard fails.
A generic call such as `(fail reason)` can likewise obtain its missing success type from a sibling arm.
The call’s arguments retain their own types and are checked in the scope where they occur.

Source checks report an unknown parameter or result type at the type token, including nested annotations in unused generic functions.
A qualified type is printed with the importing file’s own spelling.

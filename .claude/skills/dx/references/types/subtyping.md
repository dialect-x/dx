# Record and array subtypes

[Documentation](../../../../../docs/index.md) · [Types, patterns and polymorphism](../types.md) · [Glossary](../../../../../docs/glossary.md)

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
In an explicit `wasm/rec` group each named member must be a record or a [declared array](arrays.md) with `:wasm/structural`.
A group of records can also carry a [compact identity marker](recursion.md#compact-identity-markers).
The entire group and the position of the record within it determine the runtime type.
Every field must be immutable.
Numeric fields accept `i32/T`, `i64/T`, `f32/T`, `f64/T` or `v128/T` and retain any packed width.
A record field or array element can hold an [abstract GC reference](../../../../../docs/spec/record-types.md), as in `(struct Box [(value (Nullable any/T))] :wasm/structural)`.
Reading `value` yields `(Nullable any/T)` even if the box contains a byte array.
Use `:is` to bind a concrete array type before indexing it.
A structural child needs a structural parent.

A record field can also hold another structural record or a standalone array of the numeric or vector types above.
For example, `(struct Buffer [(words (array/T i32/T))] :wasm/structural)` lets callers update individual words while the field keeps its original array.
Use `(immutable-array/T i32/T)` for read-only words.
A field can also hold `byte-array/T`, `immutable-byte-array/T` or `immutable-u16-array/T`.
Mutable 16-bit arrays are excluded because they share storage with `text/T`.
An anonymous `FnRef` field can use the numeric and abstract GC types above in its arguments and results.
For example, `(struct Ops [(run (Nullable (FnRef eq/T [i32/T i32/T])))] :wasm/structural)` holds an optional callback returning two numbers.
A Wasm cast cannot establish an effect bound, so omit `:effects` on these callbacks.
Reference fields retain nullability and exactness.
For [mutually recursive records](recursion.md#explicit-wasmgc-recursion-groups), each reference names a particular position in the group.

The [cast tests](../../../../../tests/reference-cast.test.dx) cover equivalent field layouts with different dX names.
A direct `ref/test`, `ref/cast` or `:is` can use this layout even when the declaration comes from another module.
A matching object can come from any source with the same Wasm layout.
A [Wasm function import](../wasm-interop/imports.md) can use the structural type directly as a parameter or result, including one of several native results.
Use named dX types to distinguish ordinary assignments.
Array elements and callback signatures still require stable identities for checked casts.
A structural declaration cannot supply that identity to an enclosing array or callback.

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

In an ordinary record, a read-only `FnRef` field may add an effect bound or narrow the set of permitted imports.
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

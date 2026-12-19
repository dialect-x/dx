# Creating and using arrays

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Glossary](../../../../../docs/glossary.md)

`(array/T T)` is a mutable fixed-length WasmGC array.
Element types are invariant, including i32 and bool.
The array primitives are available directly:

| Expression | Result |
|---|---|
| `(array/literal T item ...)` | Fresh array containing the supplied elements in order. |
| `(array/literal _ item ...)` | Use the expected array element type, even for zero items. Without an expected type, use as many items as necessary to infer the element type. Check the rest against it. |
| `(array/from-data Element segment byte-offset element-count)` | Load i32, i64, f32, f64 or v128 elements in little-endian order. Source offsets count bytes. One vector consumes 16 bytes. |
| `(array/init-data segment destination destination-index byte-offset element-count)` | Copy data into a numeric or vector array. The destination index counts elements. |
| `(array/from-elements segment offset count)` | Fresh array of the segment’s element type. Typed callback segments preserve signature and nullability. |
| `(array/from-elements Element segment offset count)` | Allocate with an explicit element type. For example, use `funcref` to allow nulls in an array initialized from non-null functions. |
| `(array/init-elements segment array destination-index source-index count)` | Copy references into an array whose element type accepts the segment entries. Non-null callbacks can fill nullable slots of the same signature. |
| `(array/new-default Element length)` | Fresh zero-initialized array for numeric, bool, unit, funcref or nullable GC elements. |
| `(array/repeat value length)` | Fresh array initialized with one evaluated value. Reference elements initially alias the same object. |
| `(array/length items)`, `(array/get items index)` | i32 length or the element at the zero-based index. |
| `(array/set items index value)` | Writes one element and returns unit. |
| `(array/fill items start value count)` | Fills a range with a value assignable to the element type and returns unit. |
| `(array/copy dest dest-start source source-start count)` | Copies a range when the source element type is assignable to the destination element type. Supports overlap in either direction and returns unit. |

Use `_` for the element type of `array/new-default`, `array/from-data` or `array/from-elements` when the surrounding expression determines it.
For example, `(fn zeros [(n i32/T)] (array/T i64/T) (array/new-default _ n))` allocates zeroed i64 slots.
The length runs once.
A zero length still requires a defaultable element type.

The two forms of `array/from-elements` choose the destination type differently.
Writing `(array/from-elements hooks 0 1)` keeps the segment’s element type.
Writing `(array/from-elements _ hooks 0 1)` asks for the surrounding array’s element type, which can widen a non-null function to a nullable slot.
Every entry must fit that type, even when copying zero entries.
See the [allocation tests](../../../../../tests/standalone/allocation.test.dx).

Recursive arrays hold references to arrays of their own type.
Choose the slot rules independently of whether the array reference itself is nullable.
All four types are built in.

| Type | Slots | Element type |
| --- | --- | --- |
| `recursive-array/T` | Mutable | `(Nullable recursive-array/T)` |
| `recursive-array/Required` | Mutable | `recursive-array/Required` |
| `immutable-recursive-array/T` | Immutable | `(Nullable immutable-recursive-array/T)` |
| `immutable-recursive-array/Required` | Immutable | `immutable-recursive-array/Required` |

Use `recursive-array/T` for a mutable array that can start with empty slots.
Allocate null slots with `(recursive-array/new-default length)`, repeat one nullable reference with `(recursive-array/repeat value length)` or supply each slot with `(recursive-array/literal value ...)`.
Use `ref/nullable` to store a non-null reference and `(ref/null recursive-array/T)` to clear a slot.
Read and update it with the ordinary `array/length`, `array/get`, `array/set`, `array/fill` and `array/copy` operations.

```dx
(test "a recursive array can point to itself"
  (let root (recursive-array/new-default 1)
    (do
      (array/set root 0 (ref/nullable root))
      (ref/same root (ref/require-non-null (array/get root 0))))))
```

For required slots use `literal/required` or `repeat/required` in the corresponding namespace.
A zero-element literal provides a leaf without needing any prior array.
Default allocation requires nullable slots even for a length of zero.
Use `array/get` and `array/length` for all four types.
Immutable arrays reject writes, fills, copies into their slots and named suffix captures.

```dx
(test "an immutable branch can share two references to a leaf"
  (let/* [
    (leaf (immutable-recursive-array/literal/required))
    (branch (immutable-recursive-array/repeat/required leaf 2))]
    (and (= (array/length leaf) 0)
      (ref/same (array/get branch 0) (array/get branch 1)))))
```

Use `from-elements` or `from-elements/required` in the corresponding namespace to allocate from a passive element segment.
Both take the segment name, source offset and element count.
The constructor fixes the destination heap type, so it takes no element annotation.
The segment’s declared type must fit the slots even when copying zero elements.
Use `array/init-elements` to replace existing mutable slots.

```dx
(passive-elements blanks (Nullable recursive-array/T) [(ref/null recursive-array/T)])

(test "a passive segment can clear a self-reference"
  (let root (recursive-array/from-elements blanks 0 1)
    (do
      (array/set root 0 (ref/nullable root))
      (array/init-elements blanks root 0 0 1)
      (ref/is-null (array/get root 0)))))
```

Dropping a segment with `elements/drop` leaves existing arrays intact and makes the segment behave as an empty source.
An out-of-bounds range traps.

An outer `(array/T (Nullable recursive-array/T))` has the same slot type and a different heap type.
You can copy elements between the two arrays but cannot pass one in place of the other.

The self-hosted compiler also supports `(immutable-array/T T)`.
Its slots cannot be reassigned, though a stored reference can still point to a mutable object.
Use `immutable-array/literal`, `immutable-array/repeat`, `immutable-array/new-default`, `immutable-array/from-data` and `immutable-array/from-elements` with the same arguments as their mutable counterparts.
An immutable literal accepts up to 10,000 elements because larger mutable literals rely on writes after allocation.
An import such as `(import std/immutable-array :as fixed)` gives access to the same constructors, `fixed/T`, `fixed/length` and `fixed/get`.

Use `fixed/maybe-get` when the index might be negative or outside the array.
It returns `None` in both cases.
`fixed/fold` passes the accumulator first and visits elements in ascending index order.
`fixed/try-fold` stops at the first error.
Both also work through the [shared fold traits](folds.md).

`iter/of-immutable-array` traverses the original slots lazily.
`array/of-immutable-array` makes a mutable copy with independent slots and shares referenced objects.

```dx
(import std/immutable-array :as fixed)
(import std/array)
(import std/option)

(fn digits [(items (fixed/T i32/T))] i32/T
  (fixed/fold items 0 (lambda [acc n] (+ (* acc 10) n))))

(test "changing a mutable copy preserves the original digits"
  (let/* [
    (items (fixed/literal i32/T 4 2))
    (copy (array/of-immutable-array items))]
    (do
      (array/set copy 0 9)
      (and
        (= (digits items) 42)
        (= (option/value-or (fixed/maybe-get items 0) 0) 4)
        (= (array/get copy 0) 9)))))
```

Read either layout with `array/get` and `array/length`.
Use `array/copy` to copy a range from either layout into a mutable destination.
Exact array patterns and prefixes with an ignored `:rest` work on both layouts.
A named suffix currently requires a mutable array.
See [immutable array tests](../../../../../tests/standalone/immutable-array.test.dx) for identity, casts and copying.

Command builds can skip allocating a discarded `array/literal` or `byte-array/literal`.
They can also use a literal’s length directly or select an element at a known in-bounds index.
For example, `(array/get (array/literal i32/T (read) (change)) 0)` saves the value of `read` before calling `change`.
A trap in `change` still prevents the expression from returning.
Packed byte reads keep their signed or unsigned interpretation.
Dynamic and out-of-bounds reads retain Wasm bounds checks.

An expected `(array/T E)` supplies `E` to the initializer of `array/repeat`.
For example, a field of type `(array/T (option/T i32/T))` accepts `(array/repeat (variant _ None) 8)`.
Without context, name the enum explicitly as `(variant (option/T i32/T) None)`.
The initializer runs once before the length, even for an empty array.

A range copy can widen each reference.
For example, copy `byte-array/T` entries into `arrayref` slots or `i31/T` entries into nullable `eq/T` slots.
A nullable source requires a nullable destination.
Mutable arrays keep their original types, including when an entry is itself an array.
The [reference copy tests](../../../../../tests/reference-arrays.test.dx) check object identity after replacing a source entry.

```dx
(test "copying an i31 into nullable equality slots"
  (let/* [
    (src (array/literal i31/T (i31/from-i32 42)))
    (dst (array/new-default (Nullable eq/T) 2))]
    (do
      (array/copy dst 1 src 0 1)
      (and (ref/is-null (array/get dst 0))
        (= (i32/from-i31 (ref/cast i31/T (array/get dst 1))) 42)))))
```

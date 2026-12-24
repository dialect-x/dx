# Exception, aggregate and external reference tables

[Documentation](../../../../../docs/index.md) · [Wasm interfaces](../wasm-interop.md) · [Glossary](../../../../../docs/glossary.md)

A Wasm32 table can save a caught [exception](exceptions.md) for another function or module to rethrow.
The original tag and payload travel with the reference.
An empty nullable slot holds null, which traps if rethrown.

```dx
(tag problem [i32/T])
(table saved (Nullable exception) 1)

(fn save [(code i32/T)] unit/T
  (try (throw problem code)
    (catch/all [caught]
      (table/set saved 0 (ref/nullable caught)))))

(test "a saved exception retains its tag and code"
  (do
    (save 42)
    (try (rethrow (table/get saved 0))
      (catch problem [code] (= code 42)))))
```

Use `(ref/null exception)` to clear a nullable entry.
A local non-null `exception` table needs an initializer such as an immutable imported exception global.
Copies can widen a non-null entry to a nullable slot.
Table imports require the same nullability.
Exception references cannot be copied into `eq/T` tables or used as callbacks.

## Concrete record and array tables

Use a concrete type when every entry has the same record type or array element layout.
A nullable table starts with empty slots.
Wrap a present record with `ref/nullable` on insertion and check for null or require a present value on lookup.

```dx
(struct Cell [(mut value i32/T)])
(table cells (Nullable Cell) 2)

(fn run [] i32/T
  (do
    (table/set cells 0 (ref/nullable (new Cell 7)))
    (table/copy cells cells 1 0 1)
    (set (ref/require-non-null (table/get cells 1)) value 42)
    (get (ref/require-non-null (table/get cells 0)) value)))
```

The function returns 42 because both slots refer to the same mutable record.
Two dX record declarations remain distinct even when their fields match.
A table of `(Nullable (array/T i32/T))` accepts mutable i32 arrays and rejects immutable ones.
Use `table/copy` to widen entries into a compatible abstract table while preserving nullability.

## Equality reference tables

Use `eq/T` to keep packed integers, records and arrays in one Wasm32 table.
Wrap each value with `eq/of-ref`.
A nullable table also accepts null.
Copying entries preserves object identity even if the original slots later change.

```dx
(struct Box [(number i32/T)])
(table live eq/T 3 :init (eq/of-ref (i31/from-i32 0)))
(table saved (Nullable eq/T) 3)

(test "a table copy keeps the same record and array"
  (let/* [
    (box (new Box 1))
    (items (array/literal i32/T 2))]
    (do
      (table/set live 0 (eq/of-ref box))
      (table/set live 1 (eq/of-ref items))
      (table/copy saved live 0 0 3)
      (table/set live 0 (eq/of-ref (i31/from-i32 -1)))
      (array/set items 0 42)
      (and
        (ref/same (ref/require-non-null (table/get saved 0)) (eq/of-ref box))
        (ref/same (ref/require-non-null (table/get saved 1)) (eq/of-ref items))
        (= (array/get (ref/cast (array/T i32/T) (table/get saved 1)) 0) 42)
        (ref/same (ref/require-non-null (table/get saved 2)) (eq/of-ref (i31/from-i32 0)))))))
```

Use `structref` or `arrayref` for a table restricted to that heap.
A non-null local table needs an initializer.
For example, an immutable imported `structref` global named `seed` can initialize `(table records structref 1 :init (global/get seed))`.
A segment or table can copy narrower references into an equality table if nullability permits.
Importing a mutable table requires an exact element type, including nullability.
Only function tables support indirect calls.

### Exact table elements

An exact record or array element keeps its declared heap on every read.
A nullable local table starts with nulls unless it supplies an initializer.
Use the [exact allocation](references.md) form for a fresh value.

```dx
(struct Row [(n i32/T)] :wasm/open)
(type/alias Strict (:wasm/exact Row))
(import/table incoming "host" "rows" Strict 1)
(table saved (Nullable Strict) 2)
(passive-elements initial Strict [(as Strict (new Row 42))])

(fn load [] Strict
  (do
    (table/copy saved incoming 0 0 1)
    (table/init saved initial 1 0 1)
    (ref/require-non-null (table/get saved 1))))
```

A write, fill, growth or transfer can widen an exact value to an ordinary parent or add nullability.
An ordinary reference and an exact child cannot supply an exact parent slot.
An imported table is writable, so its provider must match the element type including exactness and nullability.

### Allocating table entries

Use a record or array constructor in `:init` to share one object across the initial slots of a table.
Each instance allocates a fresh default.
Write a constructor in each segment entry that needs its own object.

```dx
(struct Cell [(mut value i32/T)])
(table cells Cell 4 :init (new Cell 7))
(elements cells 2 [(new Cell 7) (new Cell 7)])

(fn run [] i32/T
  (do
    (set (table/get cells 1) value 42)
    (set (table/get cells 2) value 21)
    (- (get (table/get cells 0) value) (get (table/get cells 3) value))))
```

The result is 35 because slots 0 and 1 share a cell while slots 2 and 3 hold separate cells.
A default can read immutable imported globals.
Active and passive segments can also read immutable local globals.
The same restrictions apply to nested fields, array lengths and repeated values.
Each array literal in an initializer can contain at most 10,000 elements.

## Packed integer tables

A Wasm32 table can store signed 31-bit integers as references.
A nullable table starts with null entries by default.
Packed zero is a present value.
Use `ref/nullable` to place a packed integer in a nullable slot.

```dx
(table cells (Nullable i31/T) 2 3)
(elements cells 1 [(ref/nullable (i31/from-i32 0))])

(test "a packed table keeps null distinct from zero"
  (and (ref/is-null (table/get cells 0))
    (= (i32/from-i31 (ref/require-non-null (table/get cells 1))) 0)
    (= (table/grow cells (ref/nullable (i31/from-i32 -7)) 1) 2)
    (= (i32/from-i31 (ref/require-non-null (table/get cells 2))) -7)))
```

A non-null local table needs an initializer, as in `(table fixed i31/T 2 :init (i31/from-i32 -1))`.
Table initializers may read immutable imported globals.
Element segments may also read immutable local globals.
Give passive segments a type, as in `(passive-elements zeros i31/T [(i31/from-i32 0)])`.
Copies and segment initialization can widen from `i31/T` to `(Nullable i31/T)`.
A nullable source cannot populate a non-null destination.
Indirect calls require a function table.

## External reference tables

Use a Wasm32 table to share indexed [opaque handles](references.md#opaque-host-references) with a host.
A local `(table slots (Nullable extern/T) 2 4)` starts with two null entries and grows to at most four.
Import a table to share its existing contents.

```dx
(import/table slots "host" "slots" (Nullable extern/T) 2 4)
(export "view" (table slots))
(fn read [(i i32/T)] (Nullable extern/T)
  (table/get slots i))
(fn clear [(i i32/T)] unit/T
  (table/set slots i (ref/null extern/T)))
```

JavaScript can supply `new WebAssembly.Table({element: 'externref', initial: 2, maximum: 4}, null)`.
The exported view shares the same table.
Reads and writes outside its current size trap.
Use `table/size`, `table/grow`, `table/fill` and `table/copy` as for function tables.
A failed grow returns −1.
Neither indirect calls nor function entries are valid on an external table.

The compiler requires an initial handle for a local non-null table.
A global used as a table default must be immutable and imported.
An element segment runs later and can also read an immutable local global.
For example, given `(import/global seed "host" "seed" extern/T)`, declare `(table fixed extern/T 2 :init (global/get seed))`.
Use `(ref/nullable (global/get seed))` to initialize a nullable slot from that handle.

Active segments take their entry type from the table.
Give passive segments an explicit type, as in `(passive-elements reset (Nullable extern/T) [(ref/null extern/T)])`.
Use `(table/init slots reset 0 0 1)` to reset the first slot.
Bulk transfers can copy non-null handles into nullable slots.
Copying nullable entries into a non-null destination fails type checking.
See the [host table tests](../../../../../tests/wasm/extern-refs/check.dx).

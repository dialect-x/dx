# Function tables and element segments

[Documentation](../../../../../docs/index.md) · [Wasm interfaces](../wasm-interop.md) · [Glossary](../../../../../docs/glossary.md)

Declare a local Wasm32 function table with `(table callbacks funcref 2 8)` and read its size with `(table/size callbacks)`.
The minimum and optional maximum count entries.
With the default `i32/T` index type each bound must be an integer from 0 through 4294967295.
The maximum must be at least the minimum.
A host can impose a lower allocation limit.
Each entry initially contains a null function reference unless the declaration ends with `:init (ref/func name)`.
A named initializer fills the initial entries before active element segments run.
Use `:init (global/get seed)` for a host-supplied default from an immutable imported `funcref` global.
Each instance can supply null or a Wasm function.
Assemble it with `wasm-tools parse`.
Multiple tables can be declared in one module.
Use `(export "handlers" (table callbacks))` to expose a table under a host-facing name.
The host can grow the exported table up to its declared maximum, and dX observes its new size.
To share a table across Wasm instances, use `(import/table callbacks "env" "handlers" funcref 2 8)`.
The import accepts a matching function table with at least two current entries and a maximum of at most eight.
Omitting the maximum accepts unbounded tables as well.
An imported table can be exported under another label.
The compiler applies active segments to imported tables before user startup.
An importer can overwrite slots initialized by a dependency.
Changes to a shared table are visible to every instance that imports it.

Put the index type before the element type to select 64-bit addressing.
For example, `(import/table slots "host" "slots" i64/T funcref 1 4)` requires a 64-bit table.
The table index type determines the slot and size types, including the result of `table/grow`.
Use an `i64/literal` bit pattern for a limit above 9007199254740991.
For instance, `(i64/literal "-1")` denotes the maximum unsigned 64-bit bound.

```dx
(fn/private step [(value i32/T)] i32/T (+ value 1))
(table slots i64/T funcref 2)
(elements slots (i64/literal "1") [step])

(test "a wide slot can dispatch a callback with narrow arguments"
  (= (table/call slots (i64/literal "1") [i32/T] i32/T 41) 42))
```

The two offsets in `table/copy` use their respective table index types.
The count is `i64/T` when both tables have 64-bit indices and `i32/T` otherwise.
For `table/init` only the destination offset uses the table index type.
Both the source offset and count are `i32/T`.

Declare tables, host table bindings and named passive element segments under local names.
After `(import app/callbacks :as cb)`, use `(table/size cb/slots)`, `(export "handlers" (table cb/slots))` or `(elements/drop cb/initial)`.
In `(table/copy dst/slots src/slots 0 0 1)` both names refer to tables.
In `(table/init dst/slots src/initial 0 0 1)` the second name refers to a passive element segment.

Populate a table before the start function with `(elements callbacks 1 [first second])`.
Use a constant offset matching the table index type, such as an immutable global or `(+ (global/get base) 4)` for a 32-bit table.
For example, `(elements cb/slots (global/get base) [handler])` uses the caller’s global and callback with the imported table.
When two imports share a host table, a later segment can overwrite entries installed through either import.
List named functions in slot order.
Write `(elements callbacks 1 [first])` for a named entry and `:init (ref/func first)` for a table initializer.
The compiler keeps the initial entries of a table exported only to the host.
A typed table or typed passive segment supplies the signature for generic entries.
Imports and private functions visible in the declaring module can be used.
An empty list at the table’s end is valid.
To install entries later, declare `(passive-elements handlers [first second])` and use `(table/init callbacks handlers dst src count)`.
Use [`passive-elements/private`](../../../../../docs/spec/external.md#private-element-segments) when only the declaring namespace should be able to read or drop the segment.
The compiler can reuse the segment to fill tables and arrays.
For example, `(array/from-elements funcref handlers 0 2)` copies two entries into a fresh array that also accepts nulls.
Omitting the element type preserves the segment’s declared or inferred element type.
A list of named functions defaults to `non-null-funcref` while a null entry or global read defaults to `funcref`.
Use `(array/init-elements handlers buffer dst src count)` to update an existing array.
Both source and destination ranges are checked before the first write.
`(elements/drop handlers)` discards its entries for that instance and leaves installed entries in the table.

A function entry can read an immutable local or imported global.
For example, `(elements callbacks 0 [(global/get seed)])` installs the current instance’s seed in slot zero.
The table type determines which references are allowed.
An unannotated passive segment containing a global read defaults to `funcref`.
Write `(passive-elements saved non-null-funcref [(global/get seed)])` to require a non-null reference, or give the segment a specific `FnRef` type.

Read a table entry with `(table/get callbacks slot)`.
It returns a `funcref` that you can pass, return, capture or store.
Use `(ref/is-null ref)` to test whether the entry is empty.
Write an entry with `(table/set callbacks slot ref)`.
To clear it, pass `(ref/null-func)` as the value.
The slot runs before the value, and a successful write returns unit.
Out-of-bounds reads and writes trap.

Use `(ref/func name)` to reference a named function.
Public functions, private functions in the current module and host imports can all supply a reference.
For example, `(table/set callbacks 0 (ref/func handle))` installs the current instance’s `handle` function.
The compiler emits a declarative element segment for the reference, so the program can obtain a callback even without a table.
A generic target requires an expected `FnRef` signature.

Use `(table/fill callbacks start value count)` to set a range to one function reference.
Pass `(ref/null-func)` to clear the range.
Bounds are checked before the first write.
To append entries use `(table/grow callbacks value count)`.
The result is the previous size or −1 if growth failed.
A zero count returns the current size.

Use `(ref/values f)` to take the native entry of a function returning `unit/T` (zero Wasm results) or an ABI-compatible `pair/T` (two or more Wasm results in field order).
It yields a non-null function reference and can appear in an element list or a `funcref` global or table initializer.
A native reference can also initialize a matching typed global or table, such as `(FnRef i32/T [])` or `(FnRef i32/T [i32/T i64/T])`.
Use `table/call-values` with the corresponding pair result for a typed multi-result entry.
For example, a table of `(FnRef i32/T [i32/T bool/T])` takes `[i32/T]` and returns `(pair/T i32/T bool/T)` at the call site.
Use `table/call` with `unit/T` for an entry with zero native results.
For example, `(elements slots 0 [(ref/values notify)])` lets `(table/call slots 0 [] unit/T)` invoke a local procedure.
An `export/values` export of the same function shares its identity.
A function referenced only from a table also receives a native entry.

```dx
(import std/pair)
(fn/private parts [(n i32/T)] (pair/T i32/T i32/T) (pair/make n 7))
(table slots funcref 1)
(elements slots 0 [(ref/values parts)])
(export/values "parts" parts)
```

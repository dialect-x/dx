# Module types, recursion groups and descriptors

[Documentation](../../../../../docs/index.md) · [Types, patterns and polymorphism](../types.md) · [Glossary](../../../../../docs/glossary.md)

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
For example, the [Wasm reader](../wasm-reader/groups.md#functions-with-records-and-arrays) can recover a private enum in a scalar module as these records.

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
The usual [structural layout rules](subtyping.md) still apply to every member.

The descriptor links contribute to the identity of the entire recursion group.
The [linking checks](../../../../../tests/commands/descriptors.sh) use an external constructor and reject the same fields without the links.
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

The Wasm instruction `struct.new_desc` requires an [exact descriptor](../wasm-interop/references.md) even when `Tag` is final.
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
The [callback effect restrictions](../language/host-access.md) also apply to fields reached through a descriptor chain.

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
An [exact target](../wasm-interop/references.md) requires its own exact descriptor.
A null source matches only a nullable target.
In that case the test returns true and the cast returns null.
A null descriptor always traps, even when the source is null or the result is discarded.

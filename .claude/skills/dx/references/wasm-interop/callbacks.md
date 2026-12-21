# Typed callbacks

[Documentation](../../../../../docs/index.md) · [Wasm interfaces](../wasm-interop.md) · [Glossary](../../../../../docs/glossary.md)

Use the expected signature to specialize a generic function.
For example, all four references below share one native entry.

```dx
(type/alias Step (FnRef i32/T i32/T))
(fn (identity A) [(x A)] A x)
(global seed Step (ref/func identity))
(table slots Step 2 :init (ref/func identity))
(elements slots 1 [identity])
(fn factory [] Step (ref/func identity))
```

When `ref/func` or `ref/values` is the immediate callee of `apply`, the operands and expected result can specialize a generic declaration.
A later argument can determine an earlier callback’s input type.
The compiler emits the same native reference call as with an explicit `FnRef` signature.
A local binding of the same name shadows ordinary calls, while both reference forms name the declaration.

```dx
(fn (identity A) [(x A)] A x)

(test "native apply infers the input and result"
  (= (apply (ref/func identity) 42) 42))
```

For `ref/values`, match the expected native results against the function’s dX return type.
An empty list implies `unit/T`.
Two or more slots imply a right-nested pair.
With the self-hosted compiler, `(let [a [_ c]] (apply f n) (+ a c))` binds the first and third native results directly and drops the second.
The call still runs once even when every result is ignored.
Use `[a rest]` when you want to retain the last two values as a pair.
A type argument can come entirely from [one known result slot](../types/callback-choice.md#partially-known-callback-results), even inside a choice of callbacks.
Every occurrence of a repeated parameter must agree.

```dx
(import std/pair)
(fn/private (duplicate A) [(x A)] (pair/T A A)
  (pair/make x x))
(type/alias Copy (FnRef i32/T [i32/T i32/T]))
(global seed Copy (ref/values duplicate))
(table slots Copy 2 :init (ref/values duplicate))
(elements slots 1 [(ref/values duplicate)])

(test "the table and immediate call both specialize duplicate"
  (let/* [
    ([a b] (apply (table/get slots 1) 21))
    ([x y] (apply (ref/values duplicate) true))]
    (and (= (+ a b) 42) x y)))
```

For a generic reference stored without an expected signature, supply one with `(as Step (ref/func identity))`.
A bare `funcref` does not determine the type arguments.
Every type parameter must be inferred and satisfy its trait bounds.
In a nullable expression use `(ref/nullable (ref/func identity))` with an expected `(Nullable Step)`.

Use `(FnRef i32/T i64/T)` for a non-null native reference to a function taking an i32 and returning an i64.
The last type is the result, so `(FnRef i32/T)` takes no arguments.
Obtain a reference with `(ref/func name)`.
With a parameter named `f`, write `(f x)` or `(apply f x)`.
dX checks the full source signature, evaluates the callee once before the arguments and emits `return_call_ref` in tail position.

A text global accepts a literal, an immutable import or an earlier immutable global of the same type.
Import a mutable text global to share the cell, or re-export an immutable global to preserve its identity.
Literal contents are available to the user start function.
The compiler uses non-null text references and preserves the declared mutability across module boundaries.

An `import/fn` can take or return arrays with the same element types as [checked array casts](../types/casts.md).
Use `(immutable-array/T i32/T)` for Wasm `(array i32)` and `(array/T i32/T)` for `(array (mut i32))`.
The two heap types are distinct even when every stored value is identical.
These include abstract references, erased functions and native callbacks with stable signatures.
Array layers and reference elements can each be nullable.
For example, `(array/T (Nullable (FnRef i32/T i32/T)))` accepts null slots but requires a present array.
Numeric and v128 arrays use their ordinary Wasm array types.
A boolean array uses `(rec (type (array (mut i32))) (type (func)))`.
A unit array uses the same layout with a sibling `(type (func (param i32)))`.
A typed consumer can exchange the original array and mutate it across the import boundary when its slots are mutable.

An explicitly [structural record or declared array](../types/subtyping.md) can occupy a direct parameter or result of `import/fn`, `import/values` or an indirect table call.
Its checked immutable layout supplies the runtime identity.
This includes the parent, packing, descriptor links and position in the recursion group.
If the group has a trailing [compact identity marker](../types/recursion.md#compact-identity-markers), the provider must match that signature too.
An immutable field can reference another structural record, a supported numeric array or an anonymous callback with numeric or abstract GC slots and no effect bound.
The slot retains nullability and exactness, and an array retains its element type, packing and mutability.
A field of type `(array/T i32/T)` requires a standalone array and rejects the marked boolean and unit groups above.
Wrapping the type in a separate array still requires a stable element identity.

```dx
(struct Sample [(n i32/T)] :wasm/structural)

; Receives a sample from a provider with the same Wasm layout.
(import/fn next-sample "sensor" "next" [] Sample)

; Sends the supplied record back without copying its field.
(import/fn store-sample "sensor" "store" [Sample] unit/T)

; Forwards the next sample to storage.
(fn update [] unit/T (store-sample (next-sample)))
```

A Wasm function import can also take or return a nongeneric package record or enum, or a mutable array of those values.
Nested arrays preserve both their element identity and their nullability.
A generic package record or enum with stable type arguments can also cross this boundary.
This includes nullable package records, arrays and nested applications of named package types.
A callback returning `(option/T bool/T)` links only when its provider supplies the corresponding Wasm signature, including the boolean specialization.
For example, after `(import geometry :as g)`, declare `(import/fn origin "host" "origin" [] g/Point)` to receive a single WasmGC reference.
Independently compiled modules agree when the declared package, type name and Wasm layout agree.
Use `(Nullable g/Point)` for an optional reference.

A package application containing a callback, closure or continuation with stable parameter and result types preserves that signature in its identity.
For example, a box of `(FnRef bool/T i32/T)` is distinct from a box of `(FnRef i32/T bool/T)`.
Standalone native callbacks and closures distinguish boolean and unit parameters and results across Wasm modules.
A direct function export can be passed to a matching callback parameter even if its defining module never uses `ref/func` on it.
For Wasm producers, such a native signature occupies a recursion group with marker function types.
Each marker parameter records one source position, including the result.
The encoding uses i64 for boolean, f32 for unit and i32 for an ordinary position.
Each group of up to 128 positions takes one marker function type.
Handwritten Wasm implementations return 0 or 1 for a boolean and 0 for the ordinary dX unit result.
An entry-local nominal type inside a generic argument also lacks a cross-module identity.

An array of closures can cross a module boundary when the closure signature has stable runtime identity.
An import of `(array/T (-> i32/T i32/T))` rejects a provider returning `(array/T (-> bool/T i32/T))`.
This also applies to individual arrays in a multi-value return.
A [checked native callback](../types/casts.md) can take or return a closure directly, including a closure with captured values.
For a direct `import/fn` declaration, use `eq/T` for an erased closure and check its signature with `:is` before calling it.
Bare closure types are excluded from direct host imports.

A recursive signature can belong to the same Wasm recursion group as a record.
For example, `(struct Node [(visit (FnRef Node Node))])` makes the record and its callback depend on each other.
A direct `Node` to `Node` export and a matching import both need that group’s explicit function type, even if neither module takes a `ref/func` of the function.
A standalone Wasm function type with the same parameter and result has a different identity.
See [checked callback casts](../types/casts.md).

A native signature can include records, arrays, enums, closures and other native references.
For example, `(struct Box [(n i32/T) (read (FnRef Box (array/T i32/T)))])` stores a callback taking the box itself and returning an array.
Call it with `(apply (get box read) box)`.
The callback’s target must accept the declared nominal type, even when another record has identical fields.
A dX function returning unit supplies its ordinary i32 unit value.
Wrap a host import returning zero or multiple Wasm results in a dX function to obtain that function’s dX calling convention.

A host function can exchange typed callbacks.
For example, after `(type/alias F (FnRef i32/T i32/T))`, declare `(import/fn choose "provider" "choose" [F i32/T] F)`.
Call the returned function with `(apply (choose (ref/func twice) 0) 20)`.
The imported function itself can be used as a value of type `(FnRef F i32/T F)`.
When two modules declare matching recursive records, their callbacks can cross the import boundary even if unrelated declarations or the order of the records differ.

A two-result Wasm function can accept a typed callback and return two callbacks with different signatures.
For example, with `Step` defined as `(FnRef i32/T i32/T)` and `Wide` as `(FnRef i32/T i64/T)`, use `(import/values choose "p" "choose" [Step] (pair/T Step Wide))`.
Destructure the pair to call each function with its declared type.
The same parameter and result annotations work with `table/call-values` on a `funcref` table.
A re-export preserves the imported function’s identity.

A mutable global can hold an optional typed callback.
With `F` defined as `(FnRef i32/T i32/T)` and `Slot` as `(Nullable F)`, `(global (mut selected) Slot (ref/null F))` starts empty.
Use `(ref/func inc)` to start with a callback.
A consumer can import the same cell or declare `(import/fn exchange "p" "exchange" [Slot] Slot)` to pass a replacement and receive the previous callback.
Matching a returned or stored value recovers its signature.

Declare a callback global with `(global seed (FnRef i32/T i32/T) (ref/func inc))`.
A mutable callback cell uses `(global (mut selected) (FnRef i32/T i32/T) (global/get seed))`.
Reads preserve the callback signature for `apply`, and writes check both parameter and result types.
An immutable imported callback global can initialize a typed table.
Re-exporting an imported global shares the original cell across instances.

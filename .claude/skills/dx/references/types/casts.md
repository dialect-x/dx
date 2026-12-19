# Reference patterns and checked casts

[Documentation](../../../../../docs/index.md) · [Types, patterns and polymorphism](../types.md) · [Glossary](../../../../../docs/glossary.md)

The cast checker recognizes types with a stable Wasm identity.
When extending it, first compare independent producer and consumer modules with the same and different source types.
Include an unused type argument or an empty array to exercise identity independently of stored values.
The compiler records package names during type resolution and emits the markers with each Wasm recursion group.
[Cast eligibility](../../../../../compiler/reference.dx) · [Heap type emission](../../../../../compiler/layout.dx) · [Enum linking tests](../../../../../verify/nominal-enums.mjs)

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

[More examples](../../../../../tests/checked-patterns.test.dx) combine checked types with enum constructors, array lengths, packed bytes, text literals and alternatives.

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
See the [array tests](../../../../../tests/reference-arrays.test.dx).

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
See [closure cast tests](../../../../../tests/closure-casts.test.dx).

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
See [packed references across modules](../wasm-interop/references.md#packed-references-across-modules).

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
The result type is [`(:wasm/exact Target)`](../wasm-interop/references.md) for a record or array and [the corresponding exact type](../wasm-interop/references.md#exact-function-references) for a native function.
A nullable target such as `(Nullable Row)` also accepts null and gives `(Nullable (:wasm/exact Row))`.
Use `(as Row value)` to expose the ordinary record type again.
The [custom descriptors proposal](../wasm-interop/imports.md) is required to execute these checks.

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

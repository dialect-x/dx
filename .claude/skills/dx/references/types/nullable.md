# Nullable and erased references

[Documentation](../../../../../docs/index.md) · [Types, patterns and polymorphism](../types.md) · [Glossary](../../../../../docs/glossary.md)

Use `(ref/null text/T)` to construct a null reference of type `(Nullable text/T)`.
Write `(ref/null _)` when a parameter, field, result or sibling branch supplies the nullable type.
For example, `(if ready (ref/nullable name) (ref/null _))` can infer the reference type from `name`.
Use an explicit type when both branches are null and the result has no annotation.
See [parameter defaults](../language/arguments.md#parameter-defaults) for omission at direct calls.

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
Use a [reference pattern](casts.md) to test a specific heap type.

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

## Null-only internal references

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
See the [null-only tests](../../../../../tests/standalone/none.test.dx) for aliases and array copies.

## Null-only external references

Use `(Nullable noextern/T)` for Wasm `nullexternref`.
Its only value is `(ref/null noextern/T)` and a single unguarded null arm is exhaustive.
The non-null type `noextern/T` has no values.
A null-only external reference widens to `(Nullable extern/T)`.
Use `(ref/test (Nullable noextern/T) handle)` to check a nullable host handle before narrowing it with `ref/cast`.
Cross into the internal heap explicitly with `any/of-extern`, which returns `(Nullable any/T)` for a nullable input.
See the [external reference tests](../../../../../tests/standalone/noextern.test.dx) for aliases, globals and array copies.

## Null-only function references

Use `(Nullable nofunc/T)` for Wasm `nullfuncref`.
Construct its only value with `(ref/null nofunc/T)`.
The non-null type `nofunc/T` has no values.
A null-only function reference can widen to `funcref` or any nullable native `FnRef` signature.
A dX closure of type `(-> i32/T i32/T)` belongs to the internal heap and uses a different null.

Joining a null-only value with a non-null value from the same hierarchy infers the nullable type of the latter.
For example, `(if enabled (ref/func identity) (ref/null nofunc/T))` preserves the signature of a concrete callback.
Use `ref/require-non-null` before calling the result.
See the [callback tests](../../../../../tests/standalone/nofunc.test.dx) for choices, casts and array copies.

## Null-only exception references

Use `(Nullable noexn/T)` for Wasm `nullexnref`.
Its only value is `(ref/null noexn/T)` and the non-null type `noexn/T` has no values.
A null-only exception reference widens to `(Nullable exception)`.
Use `(ref/test (Nullable noexn/T) x)` to test for null within the exception heap.
A caught exception fails that test and a cast to the same target traps.
See the [exception tests](../../../../../tests/standalone/noexn.test.dx) for array copies and rethrowing a caught value.

## Null-only continuation references

With stack switching enabled, use `(Nullable nocont/T)` for Wasm `nullcontref`.
Its only value is `(ref/null nocont/T)` and the non-null type `nocont/T` has no values.
The nullable form widens to any nullable `cont/T` signature.
A choice between a concrete continuation and this null preserves the continuation’s signature.
Use `ref/is-null` or a null pattern to inspect the value.
Wasm forbids `ref/test` and `ref/cast` on continuation types.
See the [continuation tests](../../../../../tests/wasm/continuation-link-recovery/run.sh) for linked globals and traps.

## Erased continuation references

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

## General internal references

The self-hosted compiler uses `any/T` for Wasm `(ref any)` and `(Nullable any/T)` for `anyref`.
Use these types when a Wasm interface accepts internal references outside the equality hierarchy.
The name refers to a Wasm heap type.
It does not erase arbitrary dX values such as `i64/T` or native function references.

`any/of-ref` widens an equality reference and preserves its identity and nullability.
For example, `(any/of-ref (ref/null i31/T))` has type `(Nullable any/T)`.
An alias such as `(import std/any :as internal)` also exposes `internal/T` and `internal/of-ref`.
Use [explicit conversions](../wasm-interop/references.md#converting-host-references) for external handles.

To compare a value with `ref/same`, first check `(ref/test eq/T value)` and narrow with `(ref/cast eq/T value)`.
A host object can be present and still fail this test.
A cast traps if the test would fail.
Use `(Nullable eq/T)` as the target to accept null as well.
See the [reference tests](../../../../../tests/standalone/any.test.dx) for casts and widening copies.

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
See [checked pattern tests](../../../../../tests/standalone/any.test.dx) and the [host reference cases](../../../../../tests/wasm/cli-diagnostics/classify.wast).

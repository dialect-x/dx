# Partial local annotations and type ascriptions

[Documentation](../../../../../docs/index.md) · [Types, patterns and polymorphism](../types.md) · [Glossary](../../../../../docs/glossary.md)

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

A partial function type also works when the initializer names a generic function.
Even a single `_` as the local type fixes one signature for every use of the name.
The array supplies the missing item type, even when the predicate comes first.

```dx
(import std/array)
(import std/option)

(test "a later array supplies the item type of a generic predicate"
  (let (present (-> (option/T _) bool/T)) option/is-some
    (array/any :test present :items (array/literal _ (variant _ Some 42)))))
```

Leave off the annotation for a [generic alias](../../../../../tests/generic-apply.test.dx) that can specialize independently at each use.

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
See the [binding tests](../../../../../tests/partial-locals.test.dx) for reordered aliases and named arguments.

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
See the [evaluation order tests](../../../../../tests/partial-locals.test.dx).

Each initializer runs once in the scope of the preceding bindings.
The new name becomes visible after its type is complete.
When the body returns the local, the expected result can fill missing types in the initializer.
This works for the final name in a `do` sequence as long as no later binding shadows it.

```dx
(fn/private empty [] (array/T i32/T)
  (let (rows (array/T _)) (array/literal _)
    (do (array/length rows) rows)))

(test "a returned local uses the sequence result type"
  (= (array/length (empty)) 0))
```

Here the function result supplies `i32/T`.
The call to `array/length` alone cannot fill the hole.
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
The same rule applies to [partial private results](../language/pipelines.md).
See the [local binding tests](../../../../../tests/partial-locals.test.dx).

## Partial type ascriptions

Use `(as Type expression)` to guide inference without naming a local.
Each `_` can represent a different type.
As with a [partial local annotation](partial.md), an immediately applied lambda can take missing input types from the arguments.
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
A partial [array type](../standard-library/arrays.md) guides the elements too.
For example, `(as (array/T (r/T _ text/T)) (array/literal _ (variant r/T Ok 42)))` supplies the absent error type.
See the [executable tests](../../../../../tests/partial-ascriptions.test.dx).

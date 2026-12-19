# Generic functions and partial type arguments

[Documentation](../../../../../docs/index.md) · [Types, patterns and polymorphism](../types.md) · [Glossary](../../../../../docs/glossary.md)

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
See [inferred private results](../language/pipelines.md) for recursion and type queries.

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

## Partial type arguments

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
See [inferred private results](../language/pipelines.md) for the result position.
See the [call tests](../../../../../tests/partial-calls.test.dx) and [constructor tests](../../../../../tests/partial-constructors.test.dx).

## Passing a local callback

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

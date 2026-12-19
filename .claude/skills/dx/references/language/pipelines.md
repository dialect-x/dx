# Inferred results and pipelines

[Documentation](../../../../../docs/index.md) · [Language and host effects](../language.md) · [Glossary](../../../../../docs/glossary.md)

Write `_` for a private helper’s entire result type or for individual parts of that type.
Keep the parameters typed.
The compiler uses the body, including explicit returns, to determine the result.
A caller can appear earlier in the file.
Call arguments and expected results at use sites cannot supply missing information.

```dx
(fn/private twice [(x i32/T)] _ (increment (increment x)))
(fn/private increment [(x i32/T)] _ (+ x 1))

(test "forward calls use inferred results"
  (= (twice 40) 42))
```

The written part of a result annotation gives the body context.
Here `option/T` identifies the owner of both variants.
The payload of `Some` supplies the missing item type for both the early return and the final expression.

```dx
(import std/option)

(fn/private (keep-if A) [(keep bool/T) (item A)] (option/T _)
  (if keep (variant _ Some item) (return (variant _ None))))

(test "the item type comes from the helper body"
  (and (= (option/value-or (keep-if true 42) 0) 42)
    (option/value-or (keep-if false false) true)))
```

For an array result, an explicit return and the final expression can supply each other’s element type.
This works with both `_` and `(array/T _)` as the private result.
If every exit produces an empty array with an unknown element type, write the type on the result or one literal.

```dx
(fn/private (collect-if A) [(keep bool/T) (item A)] (array/T _)
  (if keep (return (array/literal _ item)) (array/literal _)))

(test "an early return determines the empty array type"
  (and (= (array/get (collect-if true 42) 0) 42)
    (= (array/length (collect-if false true)) 0)))
```

Each hole is independent.
In `(result/T _ _)`, a single `Ok` payload leaves the error type unknown.
Supply it explicitly, for example `(result/T _ text/T)`, or return an error in another branch.
Use `./dx type FILE LINE COLUMN` on a hole to see its individual type.

A [generic private helper](../types/generic.md) can use its type parameters and their trait bounds to infer the result.
Write a result type on public functions and explicitly exported helpers.
Give enough helpers in a recursive group explicit results to break each cycle.
A body such as `(trap)` provides no result evidence.

## First-argument pipelines

Use `|>` to read a chain of function calls in execution order.
A bare function name takes the previous result as its sole written argument.
A parenthesized stage inserts that result before its other arguments.
For example, `(|> items iter/distinct (iter/take 3) array/of-iter)` means `(array/of-iter (iter/take (iter/distinct items) 3))`.

```dx
(import std/array)
(import std/iter)

(test "keep the first three distinct values"
  (let values (array/literal i32/T 2 2 5 3 5 7)
    (match (|> values
      iter/of-array
      iter/distinct
      (iter/take 3)
      array/of-iter)
      ((:array 2 5 3) true)
      (_ false))))
```

The input runs once before the remaining arguments of the first call.
Each stage finishes before the next stage evaluates its arguments.
A return from the input skips the remaining calls.
Stages support named functions, local callbacks, named arguments and default parameters.
An inline `lambda` stage takes exactly one parameter.
The incoming value supplies its type unless the parameter has an annotation.
The body can capture surrounding bindings and a later stage can constrain the result.

```dx
(test "transform a value with a captured factor"
  (let factor 2
    (= (|> 20
      (+ 1)
      (lambda [x] (* x factor)))
      42)))
```

Use `apply` to call a function produced by the preceding expression.
The incoming function evaluates once before the arguments.
A bare `apply` calls a function with no arguments.
Use `dx type` on the `apply` keyword to inspect the checked function signature.

```dx
(fn/private adder [(n i32/T)] (-> i32/T i32/T)
  (lambda [x] (+ n x)))

(test "call the result of a pipeline stage"
  (and
    (= (|> 40 adder (apply 2)) 42)
    (= (|> (lambda [] 42) apply) 42)))
```

To supply type arguments, put the specialized function in the call’s first position.
For example, `(|> value ((id i32/T)))` calls `((id i32/T) value)`.
Use `_` to infer a type argument from the incoming value.

```dx
(import std/pair :as p)

(test "pair a number with an explicitly typed flag"
  (let pair (|> 42 ((p/make _ bool/T) :second true))
    (and (= (get pair first) 42) (get pair second))))
```

The ordinary i32 operators `+`, `-`, `*` and comparisons work as stages too.
Qualified binary arithmetic also works for i32, i64, f32 and f64 values.
[SIMD stages](../numerics/simd.md) include splats, arithmetic, lane extraction and shuffles.
Array stages support `length` and `get` on mutable and immutable arrays, including packed arrays with `get-signed`.
Text stages support `text/slice`, `text/code-unit-at` and `text/code-unit-length`.
Use ordinary expression syntax for special forms and constructors such as `let` and `array/literal`.

```dx
(import std/array)
(import std/text)

(test "measure part of the second word"
  (= (|> (array/literal text/T "first" "second")
    (array/get 1)
    (text/slice 1 4)
    text/code-unit-length
    (i32/* 2)) 6))
```

Use `(get field)` to read a field and `(with {field value})` to update a copy of the incoming record.
Shorthand such as `{:count}` uses the local variable with the same name.
The receiver runs once before the replacement expressions.

```dx
(struct Counter [(count i32/T)])

(test "read a field from an updated copy"
  (let/* [
    (original (new Counter 1))
    (count 42)
    (updated (|> original (with {:count}) (get count)))]
    (and (= updated 42) (= (get original count) 1))))
```

Use `try/result` or `try/option` to pass a successful payload to the next stage.
A failure returns from the nearest function or lambda before any later arguments run.
Use `(try/result :map-error f)` to translate an error or `(try/option :error reason)` to turn a missing value into an error.
Only the failing stage evaluates its error expression.

```dx
(import std/array)
(import std/result)

(fn/private first-score [(scores (array/T i32/T))] (result/T i32/T text/T)
  (variant _ Ok (|> scores
    (array/maybe-get 0)
    (try/option :error "no scores")
    (+ 1))))

(test "propagate a missing score before adding the bonus"
  (and
    (match (first-score (array/literal i32/T 41)) ((Ok 42) true) (_ false))
    (match (first-score (array/literal i32/T)) ((Err "no scores") true) (_ false))))
```

A pipeline needs an input and at least one stage.
The general limit is 128 stages.
A pipeline of unary calls with known signatures can use up to 1,024 stages.
Named functions with one required parameter and known local callbacks can alternate and change the value type at each step.
Repeating a single unconstrained generic function of type `A -> A` also qualifies.
Both `f` and `(f)` count as unary stages.
Split longer pipelines with `let/*`.

# Propagating options and results

[Documentation](../../../../../docs/index.md) · [Types, patterns and polymorphism](../types.md) · [Glossary](../../../../../docs/glossary.md)

In a function or lambda returning `(option/T B)`, `(try/option value)` evaluates an `(option/T A)` once.
It yields the payload of `Some` or returns `None` immediately from that function or lambda.
The two payload types can differ.
The expected type at the use site can supply a missing operand payload type.
An inferred lambda can supply the return type in a later expression.

```dx
(import std/option :as o)

(fn positive [(input (o/T i32/T))] (o/T bool/T)
  (variant o/T Some (> (try/option input) 0)))

(test "absence skips the comparison"
  (match (positive (variant o/T None)) ((None) true) (_ false)))

(test "the output payload can differ from the input"
  (match (positive (variant o/T Some 1)) ((Some true) true) (_ false)))
```

## Returning an error for a missing option

In a function or lambda returning `(result/T B E)`, write `(try/option input :error fallback)`.
A `Some` yields its payload and skips the fallback.
On `None`, the nearest callable evaluates the fallback once and immediately returns `Err` with that payload.
The fallback must have type `E`.
It can also supply the error type of a later `Ok` in an inferred body.

```dx
(import std/option :as o)
(import std/result :as r)
(import std/text)

(fn required [(name text/T) (input (o/T i32/T))] (r/T i32/T text/T)
  (let n (try/option input :error (text/format "missing " name))
    (variant r/T Ok (+ n 1))))

(test "attach the name only for a missing value"
  (and (= (r/value-or (required "count" (variant o/T Some 41)) 0) 42)
    (match (required "count" (variant o/T None))
      ((Err message) (text/= message "missing count"))
      (_ false))))
```

Use `result/of-option` for an eager conversion that keeps the result in the current expression.
Use `match` when the absent case needs its own handling.
For two sequential reads, see [iter/zip-with](../../../../../std/iter.dx).
A missing first value prevents the second read.

## Result propagation and inference

In an unannotated lambda, a final `if` or `match` can combine a bare `Ok` with a direct `raise` in either order.
The success payload supplies the first argument of `result/T` and the raised value supplies the second.
This works through the final expressions of `do`, `let` and `let/*`.
A condition or binding initializer has its own type context.

A complete result type in another branch can supply the expected type of a raised value, even when the raise comes first.
If every branch raises, supply a result annotation or a callback signature.
If the raised value itself needs context, give it a concrete type or supply the error type in another branch.

Directly raised constructors in sibling result branches share their own type arguments.
For example, `(raise (variant o/T None))` and `(raise (variant o/T Some 9))` establish `(o/T i32/T)` in either order.
One branch can omit the owner with `_` when another identifies it.
The error type can itself be a result with independent success and error types.
Only the selected payload executes.

Inside a named block, the checker must resolve any `leave` before closing the block.
If the lambda result is still unknown there, give a raised payload that needs context an explicit type, or annotate the lambda result.

```dx
(import std/result :as r)
(import std/text)

(test "infer the lambda result from Ok and raise"
  (let check (lambda [(n i32/T)]
    (if (< n 0) (raise "negative") (variant r/T Ok n)))
    (match (check -1)
      ((Err message) (text/= message "negative"))
      (_ false))))
```

An inferred lambda may also use `try/result` or `try/option` before the final expression determines the return type.
The operand must supply enough information to determine the success payload at that point.
A `try/result` operand can also supply the error type of the lambda’s final `Ok`.
With `:map-error`, the mapper’s output supplies that type.
Its success type may change.
All propagated errors must agree within each lambda.

```dx
(import std/result :as r)
(import std/text)

(test "propagate text errors while changing the success type"
  (let positive (lambda [(v (r/T i32/T text/T))]
    (let n (try/result v) (variant r/T Ok (> n 0))))
    (match (positive (variant r/T Err "stop"))
      ((Err s) (text/= s "stop"))
      (_ false))))
```

An early `return` and the final expression of a lambda can determine each other’s array element type.
This works for a captured value as well as a parameter.
If every exit returns an empty array, supply the element type on a literal or in the signature.

```dx
(fn (collector A) [(item A)] (-> bool/T (array/T A))
  (let collect (lambda [(keep bool/T)]
    (if keep (array/literal _ item) (return (array/literal _))))
    collect))

(test "a captured item supplies the element type of the early return"
  (let f (collector 42)
    (and (= (array/length (f false)) 0) (= (array/get (f true) 0) 42))))
```

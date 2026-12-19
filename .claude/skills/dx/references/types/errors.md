# Propagation diagnostics and translating errors

[Documentation](../../../../../docs/index.md) · [Types, patterns and polymorphism](../types.md) · [Glossary](../../../../../docs/glossary.md)

See [the executable propagation examples](../../../../../tests/propagation.test.dx).

The one-argument form of `try/result` forwards errors unchanged.
Its operand and the enclosing function or lambda must have the same error type.
The checker points at the operand and names both error types using the current file’s imports.
Compiling parsed forms directly keeps `TypeMismatch(expected, actual)`.
A `raise` payload must also match the enclosing error type.

## Translating errors during propagation

Use `(try/result value :map-error mapper)` to translate an error and immediately return it from the nearest function or lambda.
If `value` has type `(result/T A E)` and the enclosing callable returns `(result/T B F)`, the mapper has type `(-> E F)`.
The expression evaluates `value` once.
On success it yields the payload of type `A` and skips the mapper expression entirely.
On failure it evaluates the mapper and calls it once, even if `E` and `F` coincide.
Use `result/map-error` when the transformed result itself is needed.

The expected type of the `try/result` expression can supply `A` while the mapper’s parameter supplies `E`.
For example, if the expression must produce `(option/T i32/T)`, its operand can be `(variant result/T Ok (variant option/T None))` with a mapper that accepts `bool/T`.
The operand then has type `(result/T (option/T i32/T) bool/T)`.
For a generic mapper such as an identity function, the enclosing error type can determine both its output and its input.

When migrating a nested call, check whether constructing the mapper has side effects.
Ordinary function arguments run eagerly.
Bind the mapper first if construction must also run on success.

```dx
(import std/result :as r)
(import std/text)

(fn read-count [(input (r/T i32/T bool/T))] (r/T i32/T text/T)
  (let n (try/result input :map-error (lambda [retry] (if retry "retry" "stop")))
    (variant r/T Ok n)))

(test "translate a flag before propagating the error"
  (match (read-count (variant r/T Err false))
    ((Err message) (text/= message "stop"))
    (_ false)))
```

A typed mapper can supply the missing error type of an `Ok` constructor.
An untyped lambda can infer its input from the operand.
If neither supplies the source error type, annotate the operand or the lambda parameter.

## Inferring propagation operands

When a generic function call is the operand of one-argument `try/result`, its error type can be inferred from the enclosing function’s result.
Its success type can differ from the enclosing success type.
For example, in `text/of-iter`, `(try/result (iter/try-fold items 0 step))` passes an i32 accumulator to the callback even though the enclosing function returns `(result/T text/T i32/T)`.
A known type at the use site, such as `(as i32/T (try/result (fail false)))`, can also supply the missing success type.
A direct `(try/result (variant result/T Ok 41))` can infer its success type from the payload and its error type from the enclosing function.
A bare `Err` still needs a success context or an explicit result type.

For `(try/result (if condition yes no))`, an `Ok` arm can provide the success type for a bare `Err` in another arm.
Either branch order works, including nested `if/likely` and `if/unlikely` forms.
If all arms construct bare errors, supply a success type at the use site.
The final expression of a `do`, `let` or `let/*` inside `try/result` also receives the propagated error type.
When the sequence is itself a branch, its tail can borrow the success type from a sibling or supply that type to a sibling.
Earlier statements and binding initializers use their own type context.
An unreachable tail after an unconditional exit cannot supply the success type to another arm.

Nested mixtures of `if` and `match` inside `try/result` share this context.
For example, an inner `match` with an error in every arm can use the success type from a later outer `Ok`.
An arm can use a pattern-bound value in either payload.
Guards must return `bool/T`, and guarded patterns still need coverage for the case where the guard fails.
A generic call such as `(fail reason)` can likewise obtain its missing success type from a sibling arm.
The call’s arguments retain their own types and are checked in the scope where they occur.

Source checks report an unknown parameter or result type at the type token, including nested annotations in unused generic functions.
A qualified type is printed with the importing file’s own spelling.

# Function values and lambda annotations

[Documentation](../../../../../docs/index.md) · [Types, patterns and polymorphism](../types.md) · [Glossary](../../../../../docs/glossary.md)

For inferred parameters, see [local lambdas](lambdas.md), [receiving calls](receivers.md) and [input expressions](inputs.md).
[Composition](composition.md) covers returned closures, field accessors and array operations.

Call a local function value with ordinary call syntax, as in `(step acc item)`.
A parameter, let binding, or captured variable shadows a top-level function of the same written name.
Calling a non-function binding is a type error.
Use `apply` when the callee is an expression, as in `(apply (make-step seed) item)`.
Both forms support tail calls.

A monomorphic function name is a typed function value.
Pass it as a callback, as in `(list/filter-map items convert)`, or invoke it with `(apply convert item)`.
A local binding of the same name takes precedence, including inside nested lambdas.
Imported functions use their file-local qualifier.
A defining module can return its private function as a callback.
When a named function escapes as a value, the compiler shares one closure adapter per target.
If `apply` can resolve the name statically, it emits a direct call.

An unannotated `let` or `let/*` binding of a bare generic function name keeps its type parameters.
Each call, `apply` or callback use chooses its own types.
The alias retains the declaration it referred to when bound, even across shadowing and nested lambdas.
An alias of an alias works the same way.

If a declaration requires a [bounded callback](../language/callback-bounds.md), use the alias for direct calls or `apply`.
Every alias retains the requirement, including inside a lambda.
Such helpers cannot be passed on as unrestricted function values.

```dx
(import std/iter)
(import std/vector)

(fn flatten [(rows (vector/T (vector/T i32/T)))] (iter/T i32/T)
  (let walk iter/of-vector
    (iter/flat-map (walk rows) walk)))

(test "a generic alias walks rows and elements"
  (let rows ((vector/create (vector/T i32/T)))
    (do (vector/push rows (vector/of-iter (iter/range 1 4)))
      (= (iter/fold (flatten rows) 0 (lambda [acc n] (+ acc n))) 6))))
```

Here `walk` takes a vector of vectors at the first call and a vector of integers as the callback.
Trait requirements are checked at each use.
An unused alias needs no specialization.
Returning it or storing it as a value needs enough context to determine a concrete function signature.
A binding with a type annotation fixes one signature.
Computed initializers keep one signature.
A lambda that returns a parameter directly or forwards its parameters to a generic function can qualify for independent specialization as described below.
`ref/func` continues to name a declaration directly.

Use `./dx type FILE LINE COLUMN` on the binding or initializer to see the generic signature and on a call to see its specialization.

In command builds a local alias of a known function or constructor can be called directly.
This also works across chains of immutable bindings and for calls inside a capturing lambda.
The compiler keeps a function value when it escapes.
A selection between different functions at runtime still calls the selected value.

A binding such as `(let f (do (log 1) increment) (f (f 40)))` calls `log` once, before either call to `increment`.
A computed callee such as `(apply (do (log 1) increment) (next))` calls `log` before `next`.
Command builds can omit the closure in both examples.
If both arms of an `if` select the same function, effects in the condition and selected arm still run in order.

```dx
(fn increment [(x i32/T)] i32/T (+ x 1))

(test "local aliases support both call spellings"
  (let/* [
    (step increment)
    (again step)]
    (= (apply again (step 40)) 42)))
```

A generic name in `apply` takes its type arguments from the operands and expected result.
The same trait bounds apply as in ordinary calls.
A later argument can supply an earlier callback’s input type.

```dx
(fn (identity A) [(x A)] A x)
(fn (invoke A B) [(f (-> A B)) (x A)] B (f x))

(test "apply infers both generic functions"
  (= (apply invoke identity 42) 42))
```

Like other calls through function values, `apply` requires all arguments in order.
Supply the declared option value for an optional parameter.
Use an ordinary named call to omit arguments, use labels or pass just an optional payload.

A [native reference](../wasm-interop/callbacks.md) can use a later argument to specialize an earlier generic callback.
In the example below, `42` determines `A`.
The identity function then determines `B`.
Constructor fields can supply the same context.
If a type argument remains unknown in `(ref/func identity)` or `(ref/values identity)`, the diagnostic points to `identity`.
If the enclosing operation rejects the resulting reference type, the diagnostic points to the entire reference expression.
Arguments still execute in written order.

```dx
(fn (identity T) [(x T)] T x)
(fn (invoke A B) [(f (FnRef A B)) (item A)] B (f item))
(fn answer [] i32/T
  (let n (invoke (ref/func identity) 42) n))
```

A named generic function takes its type arguments from the expected callback signature.
For example, with `(fn (identity T) [(x T)] T x)`, `(list/map numbers identity)` resolves `T` from the element type of `numbers`.
To store a callback without surrounding type information, give its signature explicitly with `(as (-> i64/T i64/T) identity)`.
Every type argument must be determined and satisfy its trait bounds.
Each concrete specialization shares one closure adapter.

`(-> A B R)` is a function type with parameters A and B and result R.
A zero-argument function returning R has type `(-> R)`.
Use `apply` to invoke a lambda.
When a declaration or call supplies its function type, omit annotations as in the example below.
In an untyped initializer, write the parameter types, as in `(lambda [(n i32/T)] (+ n offset))`.
The body and explicit returns determine the result.
Supply the result type for a trap-only body, as in `(lambda [] i64/T (trap))`.

```lisp
(fn adder [(offset i32/T)] (-> i32/T i32/T)
  (lambda [n] (+ n offset)))
(fn answer [] i32/T (apply (adder 2) 40))
```

Lambda parameter annotations can leave holes too.
The callback signature, an immediate argument or a sibling lambda with a known input can supply the type.
In `(_ (option/T _))` the first underscore discards the parameter and the second infers the payload type.
A parameter like `(x _)` infers the whole input, just like bare `x`.
An untyped local lambda needs enough information at its definition.
Later calls do not determine its inputs.

```dx
(import std/result)

(test "the parameter supplies the error type and the argument supplies the success type"
  (= (apply (lambda [(x (result/T _ bool/T))] (result/value-or x 0))
    (variant _ Ok 42)) 42))
```

A lambda result can leave individual types open.
The written parts guide the body, and each `_` gets its own type from the callback signature, early returns or final expression.
Here `result/T` identifies the constructors.
The early return supplies `bool/T` and the final expression supplies `i32/T`.
A type query on either underscore shows its inferred type.

```dx
(import std/result)

(test "a lambda can infer its two result components separately"
  (let read (lambda [(x i32/T)] (result/T _ _)
    (if (= x 0) (return (variant _ Err false)) (variant _ Ok x)))
    (and (= (result/value-or (read 0) 7) 7)
      (= (result/value-or (read 42) 0) 42))))
```

# Inferring callback types from receivers

[Documentation](../../../../../docs/index.md) · [Types, patterns and polymorphism](../types.md) · [Glossary](../../../../../docs/glossary.md)

A local lambda passed once to a named function, directly or through plain aliases, can infer its inputs from the callback parameter.
Positional and labeled arguments work.
For a generic function, the checker uses literal arguments and already typed locals to resolve the parameter types.
The lambda body can supply an independent result type.
The call still evaluates its arguments in written order.

The receiving call can appear in a nested lambda or a larger expression.
The checker can use the declared signature of a named function or a previously bound generic function alias.
For a final call, it can also use the expected result of the enclosing expression.
A local binding that shadows the receiving function hides the declaration’s callback signature.
For a computation whose type the checker cannot see at the call site, bind it before the lambda or give the later binding a complete type.
The annotation can refer to the enclosing function’s type parameters.
The initializer runs once in written order.

```dx
(fn invoke [(action (-> i32/T i32/T)) (n i32/T)] i32/T (action n))

(test "a named function supplies a local callback signature"
  (= (let add (lambda [x] (+ x 1))
    (invoke add 41)) 42))

(test "one nested receiver supplies a captured input"
  (let step (lambda [n] (+ n 1))
    (let run (lambda [] (invoke step 41))
      (= (run) 42))))
```

A local function can also supply the callback type.
If the function is already in scope, the checker uses its known signature.
If it is bound later, a complete annotation on its callback parameter or on the binding supplies the type.
Both direct calls and `apply` work, including `apply` with an inline lambda.
A local function hides any top-level function of the same name, even when the local parameter has no annotation.

```dx
(test "a local function supplies the callback type"
  (let step (lambda [n] (+ n 1))
    (let run (lambda [(f (-> i32/T i32/T))] (f 41))
      (= (run step) 42))))
```

When several named calls receive the same lambda, they must agree on its input types.
A generic function can supply a concrete input from another argument or an explicit type argument.
Each call resolves its own type parameters.
The callback keeps one signature across all uses, including calls through aliases.
A conflicting call reports the incompatible argument.
A known callback result also guides the lambda body, even if its inputs are already annotated.
When no call supplies a concrete result, the body can determine it independently.

```dx
(fn (run-step A B) [(action (-> A B)) (value A)] B (action value))

(test "two named calls share a callback through an alias"
  (let/* [
    (add (lambda [x] (+ x 1)))
    (next add)]
    (= (+ (run-step add 19) (run-step :value 21 :action next)) 42)))
```

Here `unwrap` supplies the enum owner for `Some`.
The checker can use that result even if direct calls appear before the callback argument.
When two functions require different results, the later call reports the conflicting signature.

```dx
(import std/option)

(fn unwrap [(wrap (-> i32/T (option/T i32/T))) (n i32/T)] i32/T
  (option/value-or (wrap n) 0))

(test "repeated callbacks supply the result enum"
  (let wrap (lambda [x] (variant _ Some x))
    (= (+ (unwrap wrap 19) (unwrap wrap 23)) 42)))
```

A receiver can also supply part of a generic result.
Here `run` fixes the error type to `text/T`, and the payload of `Ok` determines the success type.
If the calls leave both slots open, `Ok` alone cannot determine the error type.

```dx
(import std/result :as r)

(fn (run A) [(wrap (-> i32/T (r/T A text/T))) (n i32/T)] (r/T A text/T)
  (wrap n))

(test "a repeated callback completes a generic result"
  (let wrap (lambda [x] (variant _ Ok x))
    (= (+ (r/value-or (run wrap 19) 0) (r/value-or (run wrap 23) 0)) 42)))
```

When different receivers constrain the same enum or record, the checker combines known type arguments by their positions in that type.
The receivers can use unrelated parameter names.
A concrete result takes precedence over partial information.
Each call still checks the resulting signature.
See [callback result tests](../../../../../tests/callback-results.test.dx) for complementary slots and record fields.

A supplied `:optional` argument contributes its payload type.
In this example `step` receives a function and dX wraps it in `Some` at the call.
Omitting `fallback` leaves its default in place.
If an optional input is absent, you can supply the missing type explicitly.
Write `_` for type arguments the checker can still infer.

```dx
(import std/option :as o)

(fn (score A) [(value A) (fallback i32/T :default 0)
  (step (o/T (-> A i32/T)) :optional)] i32/T
  (match step ((Some f) (f value)) (_ fallback)))

(test "a supplied optional callback takes its input from a labeled argument"
  (= (let points (lambda [flag] (if flag 42 0))
    (score :step points :value true)) 42))
```

The expected result of the call can fill in a missing input type.
Here the result annotation on `answer` fixes `A` to `i32/T`, which gives `n` its type.
A written type argument or a supplied value takes precedence.
Inside `try/result`, the surrounding error type can guide the callback independently of the success type.

```dx
(fn (produce A) [(step (-> A A)) (start (-> A))] A
  (step (start)))

(fn make-count [] i32/T 41)

(test "the expected result guides a local callback"
  (let (answer i32/T) (let step (lambda [n] (+ n 1))
    (produce step make-count))
    (= answer 42)))
```

A sibling argument can also come from a literal or plain alias bound later in the same `let/*`.
Each initializer sees the bindings in scope at its definition.
Here `add` captures 40 and the final call passes 2 through `step`.

```dx
(fn (apply-one A B) [(f (-> A B)) (value A)] B (f value))

(test "later bindings supply the input to a local callback"
  (= (let/* [
    (offset 40)
    (add (lambda [x] (+ offset x)))
    (step add)
    (offset 2)]
    (apply-one step offset)) 42))
```

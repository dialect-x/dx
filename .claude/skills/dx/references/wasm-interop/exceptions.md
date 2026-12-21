# Exception tags and handlers

[Documentation](../../../../../docs/index.md) · [Wasm interfaces](../wasm-interop.md) · [Glossary](../../../../../docs/glossary.md)

Use a typed callback in an exception payload with `(tag retry [(FnRef i32/T i32/T)])`.
After `(throw retry (ref/func step))`, a matching arm such as `(catch retry [resume] (resume 41))` can invoke the callback directly.
The effect checker follows the reference through `catch` and `catch/ref` when the protected expression is a direct throw and the operands are simple values such as literals, local variables and function references.
The checker also follows immutable fields and enum payloads constructed from these values, including optional fields.
A payload can bind its callback locally, as in `(throw retry (let f (ref/func step) f))`.
In a `do`, `let` or `let/*`, a discarded step or unused initializer that might throw first can leave the callback unresolved.
An operand can read a callback through nested fields, as in `(throw retry (get (get request job) work))`.
The receiver must also be safe to evaluate before the throw.
The checker can follow arithmetic and comparisons such as `(if (= n 0) (throw retry a) (throw retry b))`.
It checks every operand for calls that might throw the same tag with a different callback.
A Wasm trap such as integer division by zero bypasses the handler.
For an immutable array, `(throw retry (array/get jobs 1))` can retain the callback at index 1.
An unknown index combines all possible callbacks in a known immutable array.
The checker also examines the index and every array initializer for earlier throws.
When an `if` or `match` chooses between throws, the checker combines possible callbacks at each position for each local tag separately.
A local tag stays distinct even when another module declares the same name.
Two imported tags can share one runtime tag, so the checker trusts an imported callback only when all possible imported throws use the handler’s declaration.
A matching arm can pass a callback bound by its pattern.
A branch that completes with a simple value can also supply the result of the `try`.
A call in a predicate, match input, guard, completing branch or operand can throw first and supply different callbacks to the handler.
This includes calls in fields and payloads the handler ignores.
The checker leaves the target unresolved in that case.

When a `try` expression returns a callback, a record, an enum or an immutable callback array, the checker combines possible targets from the protected expression and its handlers.
A `throw` or `rethrow` contributes no normal result.
Both modules must share the same tag instance to catch throws across an import.
A callback stored in an enum payload can also be called from a pattern guard and its selected body.
Exception payloads also accept v128 vectors and nullable or non-null untyped function references.

Use `(tag problem [i32/T i64/T])`, `(throw problem code detail)` and `(export "problem" (tag problem))` for native Wasm exceptions.
Use `(import/tag problem "provider" "event" [i32/T i64/T])` for a tag supplied by the Wasm host.
Re-exporting or throwing the imported tag preserves its identity.
A new tag with the same payload types will not catch that exception.
The compiler rejects `bool/T`, `unit/T` and dX closure types as exception payloads.
Tags use module aliases in other files.
Catch a native tag with `(try body (catch problem [code detail] handler))`.
Bindings follow the tag signature and exist only in the handler.
For tagged recovery with rethrow, use `(catch/ref problem [code detail caught] handler)`.
The exception binding follows all payload bindings.
List additional catch arms in priority order.
Use a final `(catch/all handler)` as the fallback for unmatched exceptions.
Use `(catch/all [caught] handler)` when the handler needs the original reference of type `exception`.
Calling `(rethrow caught)` preserves its identity.
If the operand returns from the function, execution exits before the rethrow and the surrounding handlers do not run.
The self-hosted compiler accepts [null-only exception references](../types/nullable.md#null-only-exception-references) as operands of `rethrow`.
Evaluating `(rethrow (ref/null noexn/T))` traps before a handler can catch an exception.
Wasm traps still propagate.
The first matching tag wins, even if different imports share a tag.
A throw from a handler propagates outward past its siblings.
Use `raise` for a function returning the standard result type.

## Named tag signatures

A tag can use the signature of a [declared function type](../types/native.md).
Write `:wasm/type` followed by its name in place of the payload and reply annotations.
The function parameters become the payload and its results become the replies.
An exception tag requires an empty result list.

```dx
(fn/type Read (FnRef i32/T []))
(fn/type Write (FnRef i32/T []))
(wasm/rec [Read Write])
(tag changed :wasm/type Write)

(test "a named exception tag passes the value to its handler"
  (= (try (throw changed 42) (catch changed [n] n)) 42))
```

A client with the same group can use `(import/tag changed "provider" "event" :wasm/type Write)`.
The provider must export the tag with `(export "event" (tag changed))`.
Using `Read` instead selects the wrong group position even though the payloads match.
Two local tags declared with `Write` still have distinct identities.

A [suspension](suspension.md) can return multiple native replies from a named signature.
For example, `(fn/type Request (FnRef i32/T [i32/T i64/T]))` and `(tag ask :wasm/type Request)` declare a request with one payload and two replies.

## Handler patterns

In the self-hosted compiler, use a record or pair pattern for a payload in `catch`, `catch/ref` or `:on`.
Each pattern occupies one position in the tag signature.
A binding count error points to the bracketed list and includes the final exception in `catch/ref` or the suspended continuation in `:on`.
For a tag with two payload values, `catch` takes two bindings while `catch/ref` and `:on` take three.
Omit the entire list in `catch/all` to discard the exception.
The pattern must match every value of that type.
Use `:as` to keep the original value alongside the fields read on entry.

```dx
(struct Request [(code i32/T)])
(tag retry [Request])

(fn recover [(request Request)] i32/T
  (try (throw retry request)
    (catch/ref retry [{:code} caught]
      (if (< code 0) (rethrow caught) code))))
```

The last binding in `catch/ref` receives the original exception and must be a name or `_`.
All names in a handler must be distinct, including nested fields and the trailing reference.
The names are local to that handler.

The checker also follows callbacks in immutable fields of a record passed to a direct `throw`.
The record can be a local variable or a constructor whose fields contain simple values or other such records.
A call in any initializer can throw first, including an initializer for a field the handler ignores.
A mutable callback field can change before the handler reads it.

```dx
; Pairs a callback with the decision to run it.
(struct Step [(apply-step (-> i32/T i32/T)) (enabled bool/T)])

; Carries a step to the nearest retry handler.
(tag retry [Step])

(fn/private advance [(offset i32/T)] i32/T :effects []
  (try
    (throw retry (new Step (lambda [(n i32/T)] i32/T (+ n offset)) true))
    (catch/ref retry [{:apply-step :enabled} _]
      (if enabled (apply-step 41) 0))))

(test "a caught record preserves a closure and its captured offset"
  (= (advance 1) 42))
```

## Rethrowing exceptions

```dx
(tag retry [i32/T])
(tag stop [])

(test "rethrow skips sibling handlers"
  (=
    (try
      (try (throw retry 42)
        (catch stop [] 0)
        (catch/ref retry [_ caught] (rethrow caught))
        (catch/all 1))
      (catch retry [n] n))
    42))
```

`rethrow` accepts both `exception` and `(Nullable exception)`.
A null operand traps.
A non-null operand raises the captured exception with its original identity.

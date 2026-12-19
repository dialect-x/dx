# Inferring callback rows through optional results

[Documentation](../../../../../docs/index.md) · [Language and host effects](../language.md) · [Glossary](../../../../../docs/glossary.md)

The checker can infer which input a [returned callback](returned-callbacks.md) depends on even when the result wraps it in a standard option.
For example, `(variant _ Some (lambda [] (f)))` can return a callback that uses the row of `f`.
The row appears inside `option/T` on the callback arrow or native `FnRef`.
Matching the option does not call its payload.
Invoking the extracted function requires its host permissions.
A `None` branch can still perform setup before returning.

A factory can also return `(result/T (-> i32/T) (-> i32/T))` with a different invocation row for each case.
For example, `(do (setup) (if flag (variant _ Ok (lambda [] (read))) (variant _ Err (lambda [] (tick)))))` requires only `setup` when the caller discards the result.
Calling only the `Ok` callback adds `read` and calling only the `Err` callback adds `tick`.
A lambda that forwards its arguments to a callback parameter carries that parameter’s row.
This inference requires two unbounded callback types and identifiable targets on every final path.
A function can construct the result directly or forward it from another factory.
Either case can carry a closure or a native `FnRef`.
A closure can name a function or callback parameter directly or wrap it in a forwarding lambda.
Use `ref/func` for a named native target or `ref/values` for one returning several values.
A guarded early return can supply one case while the continuation supplies the other.
For example, `(do (if flag (do (setup) (return (variant _ Err tick))) ()) (variant _ Ok read))` requires permission for `setup` even when the caller discards the result.
Only the returning branch executes `setup`.

An immutable binding keeps the two invocation rows when it holds a pair of known callbacks.
A call in a match guard or body before the return also contributes to the factory’s own effects.
For example, `(do (match task ((Ok f) (f)) (_ 0)) task)` calls the success callback before returning the same result.
If a matched callback escapes into unchecked storage, the checker keeps the conservative construction check.

You can wrap the result in consecutive standard options.
Each `Some` keeps the two invocation effects separate.
Forward the inner result with `try/option` to remove exactly one layer.
An outer `None` returns immediately and skips later setup.
With `Some None`, the first unwrap succeeds and the inner `None` remains a value.

```dx
(import std/option :as o)
(import std/result :as r)

(fn/private choose [(n i32/T) (run (-> i32/T)) (recover (-> i32/T))]
  (o/T (o/T (r/T (-> i32/T) (-> i32/T))))
  (if (= n 0) (return (variant _ None))
    (variant _ Some (variant _ Some
      (if (= n 1) (variant _ Ok run) (variant _ Err (lambda [] (recover))))))))

(fn/private forward [(n i32/T) (run (-> i32/T)) (recover (-> i32/T))]
  (o/T (r/T (-> i32/T) (-> i32/T)))
  (try/option (choose n run recover)))

(fn/private resolve [(n i32/T)] i32/T :effects []
  (match (forward n (lambda [] 42) (lambda [] 7))
    ((Some (Ok task)) (task))
    ((Some (Err fallback)) (fallback))
    (_ 0)))

(test "an optional result keeps the two inferred callbacks independent"
  (and (= (resolve 0) 0) (= (resolve 1) 42) (= (resolve 2) 7)))
```

Use `apply` to invoke a native reference.
Here the success case returns a native function and the failure case forwards a closure parameter.

```dx
(import std/result)

(fn/private double [(x i32/T)] i32/T (+ x x))

(fn/private choose [(ready bool/T) (fallback (-> i32/T))]
  (result/T (FnRef i32/T i32/T) (-> i32/T))
  (if ready (variant _ Ok (ref/func double)) (variant _ Err fallback)))

(fn/private run [(ready bool/T)] i32/T :effects []
  (match (choose ready (lambda [] 7))
    ((Ok f) (apply f 21))
    ((Err f) (f))))

(test "native and closure callbacks can share a result"
  (and (= (run true) 42) (= (run false) 7)))
```

When both cases carry callbacks, a failure from `try/result` or a fallback from `try/option` contributes to the `Err` invocation row.
An intermediate success contributes to the final `Ok` row only if the factory returns it.
For example, `(do (try/result (variant (result/T i32/T (-> i32/T)) Err (lambda [] (tick)))) (variant _ Ok read))` passes the call to `tick` to the caller that invokes the error callback.
If a mapper calls that callback before returning it, the factory itself also needs permission for `tick`.
The checker can defer a forwarding lambda in a `try/result` error when the operand has a [data-only success type](shared-rows.md#values-in-callback-rows) or two unbounded callback types with identifiable targets.
A nested `try/result` or `try/option` in the operand can propagate its own error callback.
If it fails, it skips the remaining operand setup and bypasses the outer `:map-error` function.
The error row includes each callback that can reach the caller, including the outer mapper’s replacement.
A failure inside a nested lambda returns from that lambda.
Explicit returns inside the operand and unresolved targets can retain a conservative construction check.

For example, suppose `choice` succeeds with `read` or fails with `tick`.
In `(let f (try/result choice) (do (f) (variant _ Ok f)))`, success calls `read` immediately and returns it for another call.
Both the factory and the returned success callback therefore require `read`.
Writing `(variant _ Ok (try/result choice))` leaves that call to the caller.
Writing `(variant _ Err (try/result choice))` sends both callbacks to the error case, so invoking its payload requires both permissions.

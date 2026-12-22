# Returning a helper in a result case

[Language and host effects](../language.md) · [Returning a helper](returned-helpers.md) · [Result cases](result-cases.md)

Use `result/T` when success and failure return helpers with different permissions.
Here a cache hit can use the first callback and a cache miss can use the second.
The caller supplies both callbacks when it invokes the selected helper.

```dx
(import std/cli)
(import std/result)

(type/alias/private Hit (-> (-> i32/T) (-> i32/T) i32/T :effects [(row 0)]))
(type/alias/private Miss (-> (-> i32/T) (-> i32/T) i32/T :effects [(row 1)]))

(type/alias/private Lookup (result/T Hit Miss))

(fn/private lookup [(present bool/T)] Lookup :effects []
  (if present
    (variant _ Ok (lambda [cached fetch] (cached)))
    (variant _ Err (lambda [cached fetch] (fetch)))))

(fn/private open [(present bool/T)] Lookup :effects []
  (let hit (try/result (lookup present))
    (variant _ Ok hit)))

(fn/private read [] i32/T :effects [] 42)

(fn/private unused [] i32/T :effects [] (trap))

(fn/private fetch [] i32/T (do (cli/println "cache miss") 0))

(fn/private cached [] i32/T :effects []
  (match (lookup true)
    ((Ok hit) (hit read fetch))
    ((Err miss) (miss read fetch))))

(test "a known hit needs no permission to fetch"
  (= (cached) 42))

(test "a hit reads the cached value"
  (match (open true)
    ((Ok hit) (= (hit read unused) 42))
    (_ false)))

(test "a miss propagates the fetch helper"
  (match (open false)
    ((Err miss) (= (miss unused read) 42))
    (_ false)))
```

Both producers use the same result type, `Lookup`.
The `try/result` in `open` forwards the error helper without invoking it.
Each branch of the match has the permission of its own arrow.
Swapping the two callback calls in `lookup` would fail the check at the producer.

In `cached`, the literal `true` means only the `Ok` helper can run.
It calls `read`, so `:effects []` holds even though `fetch` prints a message.
Change `true` to `false` or a flag supplied by the caller and the checker reports a path to the output operation.
Setup in the producer and its arguments counts before the match.

## Mapping an error to a helper

Use `:map-error` when the error should offer a recovery action.
Here an error carries a subtotal and the caller supplies a function to look up a missing amount.
The lookup runs only if the caller invokes the recovery helper.

```dx
(import std/result)

(type/alias/private Recover (-> (-> i32/T) i32/T :effects [(row 0)]))

(fn/private total [(input (result/T i32/T i32/T))] (result/T i32/T Recover) :effects []
  (let amount (try/result input :map-error (lambda [subtotal]
    (lambda [missing] (+ subtotal (missing)))))
    (variant _ Ok amount)))

(test "the error helper adds the missing amount on demand"
  (match (total (variant _ Err 30))
    ((Err recover) (= (recover (lambda [] 12)) 42))
    (_ false)))
```

The producer must cover calls made by the mapper itself.
A known `Ok` skips the mapper and rules out the recovery arm here.
With `try/option`, use `:error` to supply a helper when an option is absent.

## Choosing the scopes

Count callback positions from zero inside each arrow.
The two helpers can have different numbers of inputs.
A named row such as `E` can mean a different input on each side.
Use [an explicit capture](returned-helpers.md#captured-callbacks) such as `(call seed)` to name a parameter of the producer.
Write an arrow that captures a parameter directly on the producer because the alias has no access to that parameter.
A capture on one arrow grants no permission to the other.

The other case can carry data or another bounded callback.
You can write the result directly as `(result/T Hit Miss)` or name the entire result with an alias.
An option can wrap the result or a helper in one of its cases.
For example, in `(result/T Hit (option/T (Nullable Miss)))` match `(Err (Some (non-null miss)))` before calling `miss`.

A [stored callback](callback-bounds.md) in a record or enum still needs fixed permissions.
A helper requiring a checked callback from its caller still belongs in a checked parameter.

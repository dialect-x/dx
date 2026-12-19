# Returning callbacks from factories and mappers

[Documentation](../../../../../docs/index.md) · [Language and host effects](../language.md) · [Glossary](../../../../../docs/glossary.md)

A named function can return a callback directly.
Passing it through a generic identity function preserves the original dependency.
Here `keep` needs no host access and `run` needs permission to call `f`.

```dx
(fn (keep A) [(x A)] A :effects [] x)
(fn run [(f (-> i32/T))] i32/T :effects [(call f)]
  (apply (keep f)))

(fn answer [] i32/T :effects []
  (run (lambda [] 42)))
```

A generic function can also call a named factory and return its callback.

```dx
(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn safe [] (-> i32/T) local)
(fn host [] (-> i32/T) read)
(fn/private (produce A) [(make (-> A))] A :effects [(call make)] (make))

(fn offline [] i32/T :effects []
  (let _ (produce host) (apply (produce safe))))
(fn online [(flag bool/T)] i32/T :effects [read]
  (apply (produce (if flag safe host))))

(fn/private wrap [(f (-> i32/T))] (-> i32/T)
  (produce (lambda [] f)))
(fn both [] i32/T :effects [read]
  (+ (apply (wrap local)) (apply (wrap read))))
```

Creating the callback in `offline` never invokes `read`.
The checker accounts for any calls made inside the factory even if the caller discards its result.
Invoking the result in `online` requires permission for both possible targets.
An unknown factory in either branch leaves the indirect call unresolved.

The zero-argument lambda in `wrap` returns the callback captured at each call site.
Only the second invocation in `both` reads from the host.
The checker also follows direct application such as `(apply (apply (lambda [] read)))`.
An early return can bypass the final expression, so the checker leaves that factory’s result unresolved unless a checked contract supplies the bound.

An inline mapper passed to a generic helper can invoke its callback argument or return it unchanged.
For example, `(result/map-error value (lambda [f] (do (f) saved)))` invokes the original error callback during conversion and returns the captured callback in `Err`.
The checker can use the argument supplied by the helper when every read of the mapper is a direct call.
You can save the mapper in a local binding and pass it through immutable aliases to `result/map-error` or `try/result` with `:map-error`.
Each call supplies its own input.
For example, passing the same identity mapper a local function and then a host import preserves two distinct returned targets.
If the mapper escapes, the checker cannot assume that later calls will receive the same argument.

A lambda can also return an enum containing callbacks.
For example, `(result/or-else value (lambda [f] (do (f) (variant _ Err saved))))` invokes `f` during recovery and returns `saved` in the new error.
The caller needs permission for `saved` when it invokes the error callback.
The same analysis works with `result/and-then` and with a user-defined generic helper.
Matching a case selects the callbacks at the corresponding payload positions.
The checker can lose precision for early returns and paths that revisit a recursive type.

A parameterized helper can choose which factory to call.
The checker follows a zero-argument factory through the helper’s parameters and aliases.

```dx
(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn safe [] (-> i32/T) local)
(fn host [] (-> i32/T) read)
(fn/private (use A) [(k (-> (-> A) (-> A) A :effects [(row 0) (row 1)])) (x (-> A)) (y (-> A))] A
  :effects [(call x) (call y)]
  (k x y))
(fn offline [] i32/T :effects []
  (apply (use (lambda [x y] (x)) safe host)))
(fn online [] i32/T :effects [read]
  (apply (use (lambda [x y] (y)) safe host)))
```

Both factories can run without host access.
Only `online` invokes the returned host function.
If a factory itself calls `read`, its invocation needs permission even when the caller discards the result.

A lambda passed to a generic helper can return a record with callbacks in immutable fields.
The checker follows nested records and enum payloads constructed inside the lambda.
For example, matching the field of a returned box containing `(variant Action Some (new Hook f))` preserves the target of `f` in the hook.
A mutable field anywhere along the selected path can make the call unresolved.
For example, if `visit` applies its second argument to its first, `(visit read (lambda [f] (new Pair f local)))` stores `read` in the first field and `local` in the second.
Named initializers preserve the same targets when written in a different order.
A mutable field can change through an alias, so the checker keeps an unbounded call through it unresolved.
The immutable sibling keeps its own target.

Returning `(get box task)` copies the current callback.
Returning `(lambda [] (apply (get box task)))` captures the box and reads its field when the closure runs.
If the caller replaces `task`, the copy still calls the old function and the closure calls the replacement.
Neither form invokes the callback during construction.
A checked field bound applies to every replacement.
Without one, the checker leaves invocation through a mutable field unresolved.

A field receiver can also perform host calls.
In `(lambda [] (apply (get (do (mark) box) run)))`, each invocation calls `mark` before the selected callback.
Discarding the closure calls neither.
Returning `(get (do (mark) box) run)` instead calls `mark` once during construction, even if the caller discards the callback.

A lambda can also return its record or enum argument unchanged or wrap it in a new value.
For example, `(visit (new Pair read local) (lambda [p] (new Box p)))` preserves both callbacks in the boxed pair.
Selecting a field inside the lambda works too.
With the same input, `(lambda [p] (get p right))` returns `local`.
The checker resolves the path separately for every call, including repeated uses of a saved lambda.

A final `match` inside the lambda can pick a callback from the supplied enum case.
For example, `(lambda [a] (match a ((Some p) (get p left)) ((Skip) local)))` returns the left callback for `Some` and the local function for `Skip`.
The checker also follows a local alias of the argument and record destructuring in the payload.
If several cases can reach the helper, the caller needs permission for every possible returned callback it invokes.
Guards, payload patterns that can fail and unknown inputs still require conservative checking.

A named factory can return a record with an immutable callback field.
The checker follows a final `new` through enclosing `let` bindings and calls to other named factories.
It resolves callback arguments separately at each call site.
For example, `iter/scan` allocates an accumulator and returns the iterator produced by `iter/map`.

```dx
(import std/iter)
(import/fn read "env" "read" [] i32/T)

(fn double [(x i32/T)] i32/T (+ x x))
(fn sample [(x i32/T)] i32/T (+ x (read)))

(fn sum [(f (-> i32/T i32/T))] i32/T :effects [(call f)]
  (let items (iter/map (iter/range 0 10) f)
    (iter/fold items 0 (lambda [total item] (+ total item)))))

(fn local [] i32/T :effects [] (sum double))
(fn host [] i32/T :effects [read] (sum sample))
```

Here `local` returns 90 without calling the host.
The transform in `host` calls `read` once per element.
A final `new` can store a lambda in an immutable field without running it.
The checker charges setup expressions to the factory and the lambda body to the caller that invokes the field.
For example, this function can return a stream without calling the host.

```dx
(import std/iter)
(import/fn read "env" "read" [i32/T] i32/T)

(fn build [] (iter/T i32/T) :effects []
  (iter/map (iter/range 0 2) read))
```

The first `(iter/next (build))` calls `read` with `0`.
An inline transform such as `(lambda [x] (read x))` works the same way when the factory uses it only inside the stored lambda.
You can save the transform in a local binding or pass it through an immutable alias.

# Separate permissions for result cases

[Documentation](../../../../../docs/index.md) · [Language and host effects](../language.md) · [Glossary](../../../../../docs/glossary.md)

Use `(call task Ok)` or `(call task Err)` to permit just one callback in a function body or a returned callback.
The caller pays for the selected callback when the returned closure runs.
A case permission follows every `Some` layer of a function parameter or helper input.
In this example construction has no host effects and only a present `Ok` can invoke its callback.

```dx
(import std/option)
(import std/result)

(fn/private later [(task (option/T (result/T (-> i32/T) (-> i32/T))) :optional)]
  (-> i32/T :effects [(call task Ok)]) :effects []
  (lambda []
    (match task
      ((Some (Ok run)) (run))
      (_ 0))))

(test "only a present success callback runs after construction"
  (and
    (= (apply (later)) 0)
    (= (apply (later :task (variant _ Ok (lambda [] 42)))) 42)
    (= (apply (later :task (variant _ Err (lambda [] (trap))))) 0)))
```

Use different row names on the two callbacks to refer to the same cases by name.
A required parameter can use the same contract.

```dx
(import std/result)

(type/alias Task (result/T (-> i32/T) (-> i32/T)))

(fn delay [(task Task)] (-> i32/T :effects [(call task Err)]) :effects []
  (lambda []
    (match task
      ((Ok _) 0)
      ((Err recover) (recover)))))

(test "only the delayed error callback runs"
  (and
    (= (apply (delay (variant _ Ok (lambda [] (trap))))) 0)
    (= (apply (delay (variant _ Err (lambda [] 7)))) 7)))
```

Give the callbacks different row names to refer to their effects elsewhere in the signature.
The following function can call `run` and must leave `recover` uncalled.

```dx
(import std/result)

(fn success [(task (result/T (-> i32/T :effects [(row E)]) (-> i32/T :effects [(row F)])))]
  i32/T :effects [(row E)]
  (match task
    ((Ok run) (run))
    ((Err recover) 0)))

(test "only the success callback runs"
  (and
    (= (success (variant _ Ok (lambda [] 7))) 7)
    (= (success (variant _ Err (lambda [] (trap)))) 0)))
```

Calling `recover` here requires `(row F)` or `(call task Err)`.
Grant both with `:effects [(row E) (row F)]` or use `:effects [(call task)]` for the whole parameter.
A pure caller may pass a host function in a discarded case.
Computing the argument must still respect the caller’s bound.

A [returned callback](forwarding.md#forwarding-a-captured-callback) can also depend on either case or both.
Each permission may appear once, so `(call task)` overlaps either case.

For the example above, `dx type` shows the following inferred signature.

```text
(-> (result/T (-> i32/T :effects [(row 0 Ok)]) (-> i32/T :effects [(row 0 Err)])) i32/T :effects [(row 0 Ok)])
```

The number selects the parameter and the tag selects its callback.
The outer row lists only `Ok` because the body discards the error callback.
Omitting all three `:effects` clauses gives the same inferred signature.
Use the same row name on both callbacks to tie their permissions together.
An explicit `(call task)` permits both callbacks while leaving their inferred input rows independent.
A function that invokes both callbacks on different paths shows `[(row 0 Ok) (row 0 Err)]` in its outer bound.
On a named function, use the row names bound by its parameters.

## Checking a helper against one result case

A helper parameter can promise to invoke only the callback in a particular case.
For a factory that returns either of two helpers, see [returning a helper in a result case](result-helpers.md).
The names inside its arrow belong to that arrow.

```dx
(import std/result)

(type/alias Task (result/T (-> i32/T) (-> i32/T)))
(type/alias OnSuccess
  (-> (result/T (-> i32/T :effects [(row E)]) (-> i32/T :effects [(row F)]))
    i32/T :effects [(row E)]))

(fn/private run [(handler OnSuccess) (task Task)] i32/T :effects [(call task)]
  (handler task))

(test "a helper skips the error callback"
  (= (run (lambda [t]
    (match t
      ((Ok f) (f))
      ((Err _) 5)))
    (variant _ Err (lambda [] (trap)))) 5))
```

The positional spelling of `OnSuccess` is `(-> Task i32/T :effects [(row 0 Ok)])`.
Use `(row 0 Err)` for the error callback or `(row 0)` for both.
Case tags require a standard result with two callbacks.
The checker verifies the handler even if the caller always supplies a known case.
A handler that invokes the error callback fails the check even when that callback is pure.

If the input wraps the result in standard options, the case still belongs to the same input position.
A missing payload contributes no callback effects.

```dx
(import std/option)
(import std/result)

(type/alias Task (option/T (result/T (-> i32/T) (-> i32/T))))
(type/alias OnSuccess (-> Task i32/T :effects [(row 0 Ok)]))

(fn/private run [(handler OnSuccess) (task Task)] i32/T :effects [(call task Ok)]
  (handler task))

(fn/private execute [(task Task)] i32/T :effects [(call task Ok)]
  (run (lambda [t]
    (match t
      ((Some (Ok f)) (f))
      (_ 0)))
    task))

(test "a helper calls only a present success callback"
  (and
    (= (execute (variant _ Some (variant _ Ok (lambda [] 42)))) 42)
    (= (execute (variant _ Some (variant _ Err (lambda [] (trap))))) 0)
    (= (execute (variant _ None)) 0)))
```

A helper can also take one fixed callback bound and one named row.
Here the fallback must be pure and the handler may invoke either callback.

```dx
(import std/result)

(type/alias Handler
  (-> (result/T (-> i32/T :effects [(row E)]) (-> i32/T :effects []))
    i32/T :effects [(row E)]))

(fn/private run [(handle Handler) (task (result/T (-> i32/T :effects [(row X)]) (-> i32/T :effects [])))] i32/T
  :effects [(row X)]
  (handle task))

(test "a mixed helper can invoke its pure fallback"
  (= (run (lambda [task]
    (match task
      ((Ok f) (f))
      ((Err fallback) (fallback))))
    (variant _ Err (lambda [] 7))) 7))
```

The positional spelling of `Handler` is `(-> (result/T (-> i32/T) (-> i32/T :effects [])) i32/T :effects [(row 0 Ok)])`.
Only the open case can supply a row.
If the fallback permits a host import, the handler needs its own permission to invoke that fallback.

The same rules apply when standard options wrap the result.
The caller must satisfy the fixed bound even if the receiver always ignores that case.
A supplied `:optional` argument adds one outer `Some`.
In this example the success callback must be host-independent and the error callback can defer its own imports until invocation.

```dx
(import std/option)
(import std/result)

(type/alias Pure (-> i32/T :effects []))

(fn/private delay [(task (option/T (result/T Pure (-> i32/T :effects [(row E)]))) :optional)]
  (-> i32/T :effects [(row E)]) :effects []
  (match task
    ((Some (Ok f)) f)
    ((Some (Err g)) g)
    ((None) (lambda [] 0))))

(test "a missing result supplies a pure fallback"
  (and
    (= (apply (delay)) 0)
    (= (apply (delay :task (variant _ Ok (lambda [] 7)))) 7)
    (= (apply (delay :task (variant _ Err (lambda [] 42)))) 42)))
```

# Returning and capturing callbacks

[Documentation](../../../../../docs/index.md) · [Language and host effects](../language.md) · [Glossary](../../../../../docs/glossary.md)

A fixed callback contract can be shared by a producer and a consumer through a type alias.

```lisp
(import std/option :as o)
(import/fn read "env" "read" [] i32/T)

(type/alias (Hook A) (-> A :effects [read]))
(type/alias (MaybeHook A) (o/T (Hook A)))

(struct Hooks [(mut run (Hook i32/T)) (fallback (MaybeHook i32/T) :optional)])
(enum Event (Run (Hook i32/T)) (Idle))

(fn make [] (MaybeHook i32/T) :effects []
  (variant _ Some read))

(fn/private use [(hook (o/T (Hook i32/T)) :optional)] i32/T :effects [read]
  (match hook
    ((Some f) (f))
    ((None) 0)))

(fn run [] i32/T :effects [read]
  (apply use (make)))
```

Here `make` returns the host function without calling it.
The result contract permits `read` when the consumer invokes the callback.
The same checks apply whether the alias names the callback or the whole option.
Constructing a record, copying it with `with`, assigning a field with `set` or constructing an enum checks the stored callback even if nobody calls it.
A generic field declared as `A` does not promise any host permissions just because the supplied callback has a bound.
A private function can infer a type argument in a result such as `(Hook _)` while retaining the permission list.
Use a fixed list of host imports or `:effects []` for these aliases.

A named function can also promise what its returned closure may call.

```dx
(import/fn read "env" "read" [] i32/T)

(fn make [(cached bool/T)] (-> i32/T :effects [read]) :effects []
  (if cached
    (return (lambda [] 42))
    (lambda [] (read))))

(fn run [(cached bool/T)] i32/T :effects [read]
  (apply (make cached)))
```

Creating either closure needs no host access.
Invoking the result requires permission for `read` even when a particular call selects the cached branch.
The checker verifies every return at the declaration, including when no consumer calls the closure.
The inner list bounds invocation and the outer list bounds construction.
A return inside a lambda exits only that lambda.
When a function returns a callback from the middle of a `do` or a binding sequence, the effect checker follows the returned value.
Work before the exit still counts.
The compiler type-checks the remaining expressions even when no path can reach them.
Use an explicit result bound when construction and invocation need separate checks.
Recursive calls can conservatively include effects from nested lambdas.

A returned callback can inherit the host effects of a parameter.

```dx
(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn/private (wrap A) [(f (-> A))] (-> A :effects [(call f)]) :effects []
  (lambda [] (f)))

(fn offline [] i32/T :effects []
  (let _ (wrap read) (apply (wrap local))))
(fn online [] i32/T :effects [read]
  (apply (wrap read)))
```

The inner `(call f)` permits the returned closure to call `f`.
The outer `:effects []` keeps construction independent of the host.
Discarding `(wrap read)` never invokes `read`.
Each use of `wrap` gets its own row.
A type query on `wrap` shows the same row on its input and result.
When a function returns a callback parameter directly or through a local alias, `dx type` can infer this relationship without a result annotation.
It combines the rows of known alternatives and omits the result row when any exit is unresolved.
A final lambda that calls a captured callback with all its own parameters unchanged and in order inherits the callback’s row.
This works through local aliases and the final expression of `do`.
A choice between forwarding lambdas combines their possible invocation effects.
The condition and any setup still run during construction.
For example, `(select (do (tick) (lambda [] (f))) (lambda [] (g)) flag)` always calls `tick` because `select` evaluates both operands.
Invoking the result calls only the selected callback.
The same result row is inferred for `(do (if flag (return (lambda [] (f))) ()) (lambda [] (g)))` as for `(if flag f g)`.
A call between the guard and the final expression still contributes to construction effects.
A binding can also return early, as in `(let h (if flag (return f) g) (lambda [] (h)))`.
Only the continuing arm binds `h` and runs the remaining initializers of a `let/*`.
For `(let h (match n (0 (return f)) (1 g) (_ k)) (lambda [] (h)))`, the possible values of `h` are `g` and `k`.
The returned callback can invoke any of the three targets.
When a later arm must return if reached, the checker still includes earlier arms that can continue.
It excludes subsequent arms from both the possible returns and the values bound to `h`.
Evaluating the subject and testing guards still contribute to construction effects.
An unresolved early exit prevents the checker from inferring a complete result row.

A returned closure can defer a match on a captured enum, including a result or an optional callback.

```dx
(import std/result)
(import/fn read "env" "read" [] i32/T)

(fn/private save [(task (result/T (-> i32/T) i32/T))] (-> i32/T)
  (lambda []
    (match task
      ((Ok run) (run))
      ((Err code) code))))

(fn discard [] unit/T :effects []
  (do (save (variant _ Ok read)) ()))

(fn execute [] i32/T :effects [read]
  (apply (save (variant _ Ok read))))
```

Here `dx type` shows `:effects []` on `save` and `:effects [(row 0)]` on the returned closure.
The same rule applies to `(lambda [] (match task ((Some run) (run)) ((None) 0)))` with an optional callback.
For a user-defined enum, arms such as `((Left f _) (f))` and `((Right _ f) (f))` select different callback slots even when their types agree.
The checker tracks those slots at calls while `dx type` keeps the ordinary enum signature.
An unknown callback still prevents verification of a pure invocation.

The arms can use nested constructor patterns such as `((Mail (Run f)) (f))`.
The checker follows known tags in arm order and keeps all possible targets when a nested payload is unknown.
If a factory returns either `None` or `Some (Some x)`, the guard and body of a `(Some (None))` arm cannot run.
The checker can exclude that arm even if an earlier guard reads an unknown input.
Similarly, `(Both (On) (On))` cannot match `(Both x (Off))` regardless of the value of `x`.
Only immutable fields can establish such a mismatch from an initializer.
Computed guards and mutable receiver paths can prevent this separation of construction and invocation effects.
The subject may also be the returned lambda’s own parameter when a factory directly returns the lambda, the lambda reads no factory parameters and the match returns a supported built-in value.

```dx
(import/fn read "env" "read" [] i32/T)
(enum Task (Ready (-> i32/T)) (Stopped i32/T))

(fn/private make [] (-> Task i32/T)
  (lambda [(task Task)]
    (match task
      ((Ready f) (f))
      ((Stopped code) code))))

(fn run [] i32/T :effects [read]
  (let use (make)
    (do
      (use (variant _ Stopped 0))
      (use (variant _ Ready read)))))
```

Only the second call to `use` needs `read`.
Replacing it with another stopped task permits `:effects []`.
An import called while constructing the argument or before returning the lambda still needs permission even when the caller discards the closure.

For `(lambda [] (do (f) (g)))` with [supported built-in results](shared-rows.md#values-in-callback-rows), the returned closure requires both callback rows.
Discarding the closure calls neither callback.
Each invocation runs `f` and then `g` and returns the result of `g`.
The checker also follows nested calls over these values such as `(lambda [x] (f (g x)))`, arithmetic, `if` branches and matches on scalar values.
Introducing a local in `(lambda [x] (let y (g x) (f y)))` preserves the invocation row.
Saving a callback in a local only contributes its row when the closure invokes it.
Calling the callback in a local initializer contributes its row even if the result goes unread.
A sequence passing higher-order arguments must forward every parameter unchanged and in order to each call that returns one of these values.
Use an explicit result bound for more complex wrappers, including ones that reorder or replace callback arguments.
Otherwise the checker can conservatively count calls in those wrappers during construction too.

```text
(-> (-> A :effects [(row 0)]) (-> A :effects [(row 0)]) :effects [])
```

A factory can save a forwarding closure before returning it directly, inside an option or as a nullable reference.
For example, `(let h (lambda [] (f)) (variant _ Some h))` delays the call to `f` until the caller invokes the payload.
The same holds for `(let h (lambda [] (f)) (ref/nullable h))` and `(let h (ref/nullable (lambda [] (f))) h)`.
A `non-null` match or `ref/require-non-null` can recover the closure for invocation.
Immutable aliases preserve this behavior.
In `(let h (if flag (lambda [] (f)) (lambda [] (g))) h)`, the invocation row includes both callbacks.
Only the selected callback runs when called.
Setup in a saved `select` runs for both alternatives, while `if` runs setup only for the selected alternative.
In `(let h (do (tick) (lambda [] (f))) h)`, the factory calls `tick` once even if the caller discards the result.
Invoking the saved closure repeatedly calls `f` each time without repeating setup.
Calling an alias before returning also requires permission in the factory.
Passing the saved closure to another function or storing it in a record can make the checker require that permission conservatively.

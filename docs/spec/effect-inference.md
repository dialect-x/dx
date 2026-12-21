# Reusing proofs of host access

[Specification](../../spec.md) · [Typed effects](index.md#typed-effects) · [Glossary](../glossary.md)

The [effect checker](../../compiler/effect.dx) can reuse a completed proof when inserting or removing a helper shifts unchanged functions with explicit host bounds.
The [revision tests](../../compiler/revision.test.dx) exercise both directions and require a new proof when a bounded function changes.

[Checked writes](../../compiler/demand.dx) and [forwarded arguments](../../compiler/effect.dx) now defer the callback body through options around both a result and its payload.
The [tests](../../compiler/program.test.dx) also require the caller to account for work that runs during construction.

The [effect checker](../../compiler/effect.dx) groups visits and completed factory calls by the cases and fields of their arguments.
An active call still guards against recursion by declaration.
The [factory tests](../../compiler/program.test.dx) check that collisions keep named callbacks distinct.
The [recursive record tests](../../compiler/pipeline.test.dx) check shortest paths through field reordering.

A callback in a returned immutable record field or enum payload can retain a known boolean argument from its factory call.
When that argument decides an `if` inside the callback, only the selected branch contributes host calls.
The [invocation tests](../../compiler/pipeline.test.dx) keep guard setup and both operands of `select` visible even when the final value is known.

The [effect checker](../../compiler/effect.dx) skips a direct call once its checked declaration proves that it only reads a parameter or constructs a record or case from simple values.
[Pipeline tests](../../compiler/pipeline.test.dx) keep argument effects, stored callbacks and callback contracts visible.

The [effect checker](../../compiler/effect.dx) records [local helper uses](../../compiler/demand.dx) once per checked body when recursive calls require eager traversal.
Every visit [binds the captures](../../compiler/program.test.dx) to its own arguments so a changed callback still contributes its effects.

The [effect checker](../../compiler/effect.dx) skips symbolic callback projections for a record when every field has a built-in type that cannot carry callbacks.
[Pipeline tests](../../compiler/pipeline.test.dx) keep discarded callbacks out of recursive reports and retain both known imports and unresolved calls.

The [demand analysis](../../compiler/demand.dx) links each pending visit or definition to the rest of the traversal.
The [closure tests](../../compiler/body.test.dx) check that sibling expressions resume at the original frame depth and that earlier bindings still see every read.

## Recursive calls and known cases

When checking a written bound, the compiler can first consider all cases of an enum argument together.
This avoids checking every combination of tags in a recursive call.
It keeps arguments that describe callbacks, projections or delegated inputs precise.

If the broader check fails, the compiler discards its tentative visits.
It retries with the exact cases on the failing call path.
It also checks a growing number of distinct calls to other functions exactly so independent matches can pass together.
Each retry preserves at least one more declaration or makes every remaining case precise.
The [recursive bound tests](../../compiler/pipeline.test.dx) preserve the shortest path to a denied import across retries.

For example, the callback in `Call` can have effects.
The bound on `answer` holds because its argument takes only the `More` and `Value` branches.

```dx
(enum Step (More Step) (Value i32/T) (Call (-> i32/T)))

(fn/private visit [(step Step)] i32/T
  (match step
    ((More next) (visit next))
    ((Value n) n)
    ((Call f) (f))))

; Returns the known value without invoking a callback.
(fn answer [] i32/T :effects []
  (visit (variant _ More (variant _ Value 42))))

(test "a recursive bound can use the known cases" (= (answer) 42))
```

A factory that initializes a local cursor before returning an immutable bundle of lambdas can retain its callback targets on a recursive path.
The checker requires parameters that cannot introduce callbacks and verifies each invoked lambda.

The effect checker indexes recursive visits by maximum case depth and an order-independent key for the callback slots and case indices.
A matching key still requires exact comparison of the target, specialization and callback contents.
The [program checks](../../compiler/program.test.dx) exercise identical layouts with different targets in both argument orders.
The [pipeline checks](../../compiler/pipeline.test.dx) verify breadth-first path order.

The [effect checker](../../compiler/effect.dx) stops inferring a display row once an unresolved call has made it incomplete.
It still infers independent result rows and follows all reachable calls for permission checks and effect reports.
The [program tests](../../compiler/program.test.dx) count body resolutions for both operations.

## Records returned from operands

A `return` in a constructor argument bypasses that constructor and the rest of the function.
When a factory returns a record, the checker can follow a callback in an immutable field on both the early and normal paths.
Setup runs when the factory is called.
The callback body runs only when the field is invoked.

A factory can also store the callback inside another freshly constructed record.
The checker follows the nested constructors through immutable fields and the result of each reachable `match` arm.
A `let` can return its binding unchanged.
When `let/*` returns its last binding, the checker also follows consecutive copies of the immediately preceding binding.
Discarding the outer record still counts host calls in every evaluated initializer, match subject and guard.

```dx
(struct Cell [(n i32/T)])
(struct Counter [(read (-> i32/T))])

(fn/private counter [(empty bool/T)] Counter
  (let cell (new Cell (if empty (return (new Counter (lambda [] 0))) 42))
    (new Counter (lambda [] (get cell n)))))

; Reads the counter on either return path.
(fn value [(empty bool/T)] i32/T :effects []
  (apply (get (counter empty) read)))

(test "a return in a constructor argument can supply a callback"
  (and (= (value true) 0) (= (value false) 42)))
```

The [model checks](../../verify/producers.md#early-exits-factories-and-wrappers) execute both paths with and without a consumer.
A mutable field can change after construction, so it cannot supply the same guarantee.

## Copying callback fields

Reading an immutable callback field from a fresh record copies the function.
It does not invoke the function.
The checker follows the copy through a choice between fields or between whole records.

```dx
(struct Clock [(now (-> i32/T))])

(fn/private copy-clock [(fixed bool/T) (read (-> i32/T))] Clock :effects []
  (new Clock
    (get (if fixed
      (new Clock (lambda [] 42))
      (new Clock (lambda [] (read)))) now)))

(test "a copied clock calls the selected source"
  (and
    (= (apply (get (copy-clock true (lambda [] 17)) now)) 42)
    (= (apply (get (copy-clock false (lambda [] 17)) now)) 17)))
```

Calling `copy-clock` cannot itself call `read`.
Calling the returned `now` can.
Every initializer still runs when constructing its record.
An `if` evaluates just one branch while `select` evaluates both values.

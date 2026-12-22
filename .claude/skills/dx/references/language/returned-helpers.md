# Returning a helper

[Language and host effects](../language.md) · [Generic helper contracts](generic-helpers.md) · [Glossary](../../../../../docs/glossary.md)

Use a helper as the direct result when the caller will supply a fresh callback at each use.
For example, a sampler can choose whether to add two measurements together.
Building the sampler needs no host access.
Each call inherits the host effects of the measurement passed to that call.

```dx
(type/alias Sampler (-> (-> i32/T :effects [(row E)]) i32/T :effects [(row E)]))

(fn sampler [(twice bool/T)] Sampler :effects []
  (lambda [measure]
    (if twice (+ (measure) (measure)) (measure))))

(test "a sampler accepts a different measurement on each call"
  (let sample (sampler true)
    (= (+ (sample (lambda [] 3)) (sample (lambda [] 7))) 20)))
```

Writing `(-> (-> i32/T) i32/T :effects [(row 0)])` directly as the result gives the same contract.
The zero counts from the first input of the returned helper.
The type query marks that input with its own `(row 0)`.

## A nullable helper

Return `(Nullable Run)` when a lookup may find no helper.
Put the position on the helper’s arrow.
You can name the entire nullable result with an alias.
After a `non-null` match, each call binds the row to the callback supplied at that call.
The `null` branch has its own effects.
A call such as `(lookup false)` below selects only the null branch.
When the flag can take either value, both branches count.

```dx
(type/alias/private Run (-> (-> i32/T) i32/T :effects [(row 0)]))

(type/alias/private Lookup (Nullable Run))

(fn/private lookup [(enabled bool/T)] Lookup :effects []
  (if enabled (ref/nullable (lambda [task] (task))) (ref/null _)))

(fn/private total [(enabled bool/T)] i32/T :effects []
  (match (lookup enabled)
    (null 0)
    ((non-null run) (+ (run (lambda [] 19)) (run (lambda [] 23))))))

(test "a missing helper calls neither task"
  (and (= (total false) 0) (= (total true) 42)))
```

If the reference is known to be present, `ref/require-non-null` keeps the same contract and traps on null.
A [returned result case](result-helpers.md) can carry the same helper.
A stored field still needs fixed permissions.

## An optional helper

Use a standard option for a lookup that may fail.
Unwrap the result with a match or `try/option`.
If a known flag selects a final `Some` or `None`, a match counts only calls on the reachable path.
A known flag can also select an early `return` in a sequence.
If the producer applies `try/option` to a known `None`, the caller can take the missing case without charging a later helper invocation.
When the choice is between `None` and `Some (Some sample)`, the `Some (None)` arm stays unreachable even with an unknown flag.
When a standard option wraps a nullable helper, `(Some null)` reaches a different arm from `(None)`.
The producer and its arguments still run even if no helper is returned.
In this example `sampler` chooses how to take a measurement.
The selected helper uses the effects of `measure` when `collect` invokes it.

```dx
(import std/option)

(type/alias/private Sample (-> (-> i32/T) i32/T :effects [(row 0)]))

(type/alias/private Selection (option/T Sample))

(fn/private sampler [(mode text/T)] Selection :effects []
  (match mode
    ("once" (variant _ Some (lambda [measure] (measure))))
    ("twice" (variant _ Some (lambda [measure] (+ (measure) (measure)))))
    (_ (variant _ None))))

(fn/private collect [(mode text/T) (measure (-> i32/T))] (option/T i32/T) :effects [(call measure)]
  (let sample (try/option (sampler mode))
    (variant _ Some (sample measure))))

(test "an unknown sampling mode returns None without calling the measurement"
  (and
    (match (collect "twice" (lambda [] 21)) ((Some 42) true) (_ false))
    (match (collect "unknown" (lambda [] (trap))) ((None) true) (_ false))))
```

An alias can name the arrow or the entire option type.
For two layers, `(option/T Selection)` is equivalent to `(option/T (option/T Sample))`.
A final `Nullable` inside the options is also allowed.
For `(option/T (Nullable Sample))`, match `(None)`, `(Some null)` and `(Some (non-null sample))` separately.

## Captured callbacks

A local binder such as `E` also takes precedence over an enclosing row of the same name.
A returned arrow without local binders or numeric positions can still depend on the producer’s parameters.
To combine the two, name the producer’s parameter explicitly with `(call save)`.
Each invocation then includes the effects of both the saved callback and the new task.

```dx
(fn/private (observe A) [(save (-> A unit/T))]
  (-> (-> A) A :effects [(call save) (row 0)]) :effects []
  (lambda [task]
    (let value (task)
      (do (save value) value))))

(test "an observer saves the result of each task"
  (let/* [
    (latest (array/literal i32/T 0))
    (run (observe (lambda [(value i32/T)] (array/set latest 0 value))))]
    (and (= (run (lambda [] 3)) 3)
      (= (array/get latest 0) 3)
      (= (run (lambda [] 7)) 7)
      (= (array/get latest 0) 7))))
```

The [type query](../../../../../docs/spec/helper-positions.md#rows-on-returned-helpers) shows `(call 0) (row 0)` on the returned arrow.
The first zero counts from the parameters of `observe` and the second from the inputs of `run`.

## Unused fallback callbacks

A helper can also accept a fallback that its contract leaves outside the row.
With `choose` typed as `(-> (-> i32/T) (-> i32/T) i32/T :effects [(row 0)])`, the call `(choose local (lambda [] (read)))` needs only the effects of `local`.
Passing `(do (read) (lambda [] 0))` as the fallback still needs permission for `read` because setup runs before the call.
The same callback passed as the first argument contributes its effects even if the helper ignores it.
When a returned helper also depends on a captured callback, the checker can still defer a fallback that its lambda never reads.
If its producer chooses a lambda with `if`, `select` or `match`, every possible lambda must leave that same parameter unread.
Passing the fallback to a captured callback keeps the fallback’s effects in the check.

Even without an effect bound on the returned arrow, the checker can prove that an inline fallback stays unused.
For example, constructing `cached` and calling its result both leave the host untouched.

```dx
(import std/cli)

(fn/private cached [(value i32/T)] (-> (-> i32/T) i32/T) :effects []
  (lambda [fallback] value))

(fn/private lookup [] i32/T :effects []
  (let read-value (cached 42)
    (read-value (lambda [] (do (cli/println "miss") 0)))))

(test "a cached value leaves its fallback unused"
  (= (lookup) 42))
```

Moving the print before the lambda runs it while preparing the argument and requires permission to write.
A read of `fallback` inside a nested closure also prevents this proof.

A captured flag can also decide which callback a returned helper invokes.
With a known flag the checker follows the selected target.
With a flag supplied by the caller it keeps both targets unless it can prove the value.

```dx
(import std/cli)

(fn/private prefer [(first bool/T)] (-> (-> i32/T) (-> i32/T) i32/T) :effects []
  (lambda [x y] (if first (x) (y))))

(fn/private hit [] i32/T 42)
(fn/private miss [] i32/T (do (cli/println "miss") 0))

(fn/private fetch [] i32/T :effects []
  (let pick (prefer true)
    (pick hit (lambda [] (miss)))))

(test "a captured flag can rule out a host call"
  (= (fetch) 42))
```

Changing `true` to `false` makes `fetch` call `miss` and requires permission to write.
The checker can leave the inline callback unused because the captured parameter `first` is known to be true.
Any setup that runs before creating the callback still needs permission.

A producer can also choose the lambda before returning it.
For example, this version of `prefer` makes the same choice at construction time.

```dx
(fn/private prefer [(first bool/T)] (-> (-> i32/T) (-> i32/T) i32/T) :effects []
  (if first
    (lambda [x y] (x))
    (lambda [x y] (y))))

(test "choosing a lambda defers its callback until invocation"
  (let choose (prefer false)
    (= (choose (lambda [] 1) (lambda [] 42)) 42)))
```

Both versions have the same effect checks when the flag is a direct Boolean parameter.
An unknown flag keeps both callback targets.

With `select`, both operands and the flag run before the choice.
When both operands are lambdas, creating them leaves their bodies for the eventual call.

```dx
(import std/cli)

(fn/private choose [(first bool/T) (hit (-> i32/T)) (miss (-> i32/T))] (-> i32/T) :effects []
  (select (lambda [] (hit)) (lambda [] (miss)) first))

(fn/private fetch [] i32/T :effects []
  (apply (choose true (lambda [] 42) (lambda [] (do (cli/println "miss") 0)))))

(test "an eager choice calls only the selected closure"
  (= (fetch) 42))
```

Moving the print into the expression that constructs the second operand would require permission even with a true flag.
The checker can also follow the chosen callback through setup in `do`, `let` or `let/*`.
For example, replacing `first` in the `select` with `(do (cli/println "choosing") first)` requires permission for that print even when the caller discards the result.
When the caller passes a known flag to `choose`, invoking its result still uses only the chosen callback.

A generic identity such as `(fn (pass A) [(value A)] A value)` preserves this result.
If `(pass choose)` returns the helper unchanged, its unused fallback can still be an inline callback.
This also works when a local name refers to the factory or a wrapper returns the helper with an ordinary arrow type.
For example, `(fn pass [(h Pick)] Pick (let saved h (do (tick) saved)))` preserves the proof even if `Pick` omits the effect bound.
The checker follows immutable copies of `h` through `let` and `do`.
Calling `pass` still needs permission for `tick` and for any effects of evaluating its arguments.

A wrapper can choose a helper with `if`, `select` or `match`.
For example, `(fn (pick A) [(flag bool/T) (left A) (right A)] A (if flag left right))` lets you defer the fallback when both helpers ignore it.
Writing the body as `(do (if flag (return left) ()) right)` has the same requirement.
An early return in a condition, binding or match guard can also choose a helper.
If either helper might use the fallback, its effects count.
The checker also checks the condition, any guards and the setup of both arguments.

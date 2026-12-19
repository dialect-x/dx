# Following aliases and pattern matches

[Documentation](../../../../../docs/index.md) · [Language and host effects](../language.md) · [Glossary](../../../../../docs/glossary.md)

The checker follows immutable callback fields through local aliases and calls to named helpers.
When a recursive call swaps the callbacks, the checker follows the new field assignments too.
It uses the field’s declaration even when named initializers appear in a different order.

```dx
(import/fn read "env" "read" [] i32/T)

(struct Hooks [(first (-> i32/T)) (second (-> i32/T))])

(fn local [] i32/T 42)

(fn invoke [(hooks Hooks)] i32/T
  (apply (get hooks first)))

(fn run [] i32/T :effects []
  (let hooks (new Hooks {second read first local})
    (invoke hooks)))
```

Here `run` passes a record to `invoke`, which calls `local`.
Querying `run` returns `(effects)`.
Querying `invoke` on its own returns `(effects (callback "hooks" "first" (path "invoke")))`.
Selecting `second` instead would require `:effects [read]`.
Putting `(do (read) local)` in either initializer also requires `read` because construction evaluates both fields.
The checker also follows callbacks inside other records when every link is immutable.

```dx
(import/fn read "env" "read" [] i32/T)

(struct Hooks [(run (-> i32/T))])
(struct (Box A) [(value A)])

(fn (box A) [(item A)] (Box A) (new Box item))

(fn invoke [(outer (Box (Box Hooks)))] i32/T
  :effects [(call (get (get (get outer value) value) run))]
  (let inner (get outer value)
    (apply (get (get inner value) run))))

(fn run [(f (-> i32/T))] i32/T :effects [(call f)]
  (invoke (box (box (new Hooks f)))))

(fn sample [] i32/T :effects [read] (run read))
```

Querying `invoke` reports `(callback "outer" "value" "value" "run" (path "invoke"))`.
The local name `inner` does not appear in the report.
Here the two boxes have different concrete types, so the checker can follow both fields to `f`.
A mutable link can change through another reference, even if `run` never writes to it.
Calling through such a link or an unknown record leaves an unresolved call.
A finite path can select the same field more than once.
A recursive helper that keeps following the same link can leave a call unresolved.

A `match` can invoke a callback stored in a known enum case.
The checker follows the case and payload position through immutable records and named factories.
For nested constructors, it checks each payload by position and uses the first arm that is certain to match.
For `{task (Run f)}` it follows the immutable field named `task` regardless of the order of fields in the initializer or pattern.
A mutable field may have changed since construction, so its initial value cannot rule out a fallback.
For example, a known `(Mail (Run local))` can exclude a host fallback after a `(Mail (Run f))` pattern.
A literal `:when false` excludes the arm body from inferred host calls even if the input is unknown.
The arm still has to type-check.
For example, `(match flag (_ :when false (read)) (_ 3))` needs no permission for `read`.
A literal `:when true` still requires its pattern to match.
If the pattern accepts every input, the checker excludes all later arms from inferred host calls.
For example, `(match flag (true 1) (_ :when true 3) (_ (read)))` needs no permission for `read`.
A command drops the unused `read` import if this is its only reference.
A guard can run setup before returning a known boolean.
For example, `(match flag (_ :when (do (tick) false) (read)) (_ 3))` needs permission for `tick` alone.
The command still calls `tick` and omits `read` if it has no other use.
Negation with `!` or `bool/!` reverses a known guard result.
For example, `(match flag (_ :when (! (do (tick) false)) 3) (_ (read)))` also needs permission for `tick` alone.
A return in the setup can bypass the negation.
The effect checker counts calls in `and` and `or` through the first operand that prevents further evaluation.
For example, `(and flag (do (tick) false) (read))` needs permission for `tick` alone.
Every operand still has to satisfy its type and callback contracts.
The eager `select` checks host calls in both values.

A short-circuit expression can have a known result even when one operand is unknown.
For example, `(and flag (do (tick) false))` cannot select the arm body, but the guard calls `tick` when `flag` is true.
A trap or return in an evaluated operand still takes effect.
A guard with an unresolved result or an unknown nested case can keep the fallback reachable.
When the pattern itself cannot match, its guard never runs.
The checker keeps earlier uncertain arms and stops at the first arm that must run if reached.
If the input can only be `Left` or `Right`, separate unconditional arms for those cases exclude a later fallback.
A pattern that can reject the payload keeps the fallback possible for that case.
An alias or `:or` pattern in a later arm sees only cases that can reach it.
For example, after `((Left _) :when true local)`, only `Right` supplies `f` in `((:or (Left f) (Right f)) (f))`.
A computed guard can still reject a matching pattern.
Calls used to construct the message still count.

```dx
(import/fn read "env" "read" [] i32/T)

(struct Hook [(run (FnRef i32/T))])
(enum Convert (Skip) (Use Hook))
(struct Spec [(convert Convert)])

(fn local [] i32/T 42)

(fn invoke [(spec Spec)] i32/T
  (match (get spec convert)
    ((Skip) 0)
    ((Use {run f}) (apply f))))

(fn clean [] i32/T :effects []
  (invoke (new Spec (variant Convert Use (new Hook (ref/func local))))))

(fn host [] i32/T :effects [read]
  (invoke (new Spec (variant Convert Use (new Hook (ref/func read))))))
```

The same `invoke` helper calls `local` for `clean` and `read` for `host`.
Querying `invoke` without a caller leaves the callback unresolved.
The nested pattern binds `f` to the immutable `run` field before the guard and body are checked.
The checker also follows `:as` aliases and matches fields by declaration regardless of their written order.
Without a declared field bound, a mutable field or a missing callback source leaves the call unresolved.
A known `Skip` cannot supply a callback to `Use`.
The checker still visits all initializers, reachable guards and reachable arm bodies for other effects.

An `:or` pattern can bind the same callback name from different fields.
Here `First` selects `left` and `Second` selects `right`.
The guard calls only the selected callback.

```dx
(import std/option)
(import/fn read "env" "read" [] i32/T)
(type/alias Hook (option/T (-> i32/T)))
(struct Hooks [(left Hook :optional) (right Hook :optional)])
(enum Action (First Hooks) (Second Hooks))

(fn local [] i32/T 42)

(fn invoke [(x Action)] i32/T
  (match x
    ((:or (First {left (Some f)}) (Second {right (Some f)})) :when (= (f) 42) 1)
    (_ 0)))

(fn clean [] i32/T :effects []
  (invoke (variant Action First (new Hooks {left local right read}))))
(fn host [] i32/T :effects [read]
  (invoke (variant Action Second (new Hooks {left local right read}))))
(fn skip [] i32/T :effects []
  (invoke (variant Action Second (new Hooks {left read}))))
```

The checker matches names even if their positions differ between alternatives.
An `:as` binding preserves the nested pattern and makes the matched value available alongside its parts.
When the constructor tags establish which `:or` alternative matches first, only its bindings supply callback targets.
For example, `(:or (Mail (Run f) _) (Mail _ (Run f)))` uses the left callback when both tasks are runnable.
When several alternatives remain possible, the report includes the union of their callback targets.
A guaranteed match rules out later alternatives even when an earlier alternative is uncertain.
A guard that can reject the selected binding keeps the next arm reachable.
Any unknown callback among them keeps the call unresolved.

You can bind the whole record when the alternatives use the same field.
Here `h` refers to either payload and the checker follows `run` through the field read.
Only `First` and `Second` can supply a callback.
The `Skip` case needs no host access.

```dx
(import/fn read "env" "read" [] i32/T)
(struct Hook [(run (-> i32/T)) (unused (-> i32/T))])
(enum Action (First Hook) (Second Hook) (Skip))
(fn local [] i32/T 42)
(fn invoke [(x Action)] i32/T
  (match x
    ((:or (First h) (Second h)) (apply (get h run)))
    ((Skip) 0)))
(fn clean [(flag bool/T)] i32/T :effects []
  (invoke
    (if flag
      (variant Action First (new Hook local read))
      (variant Action Skip))))
(fn host [(flag bool/T)] i32/T :effects [read]
  (invoke
    (if flag
      (variant Action First (new Hook local read))
      (variant Action Second (new Hook read local)))))
```

If either possible payload has an unknown `run` callback, the checker cannot verify the call.
For example, if `First` carries an unknown record and `Second` supplies `read`, the report includes both an unresolved call and the import of `read`.
The same rule applies to a call in a guard.

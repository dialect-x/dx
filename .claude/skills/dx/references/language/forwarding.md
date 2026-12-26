# Forwarding a callback through cases, nulls and options

[Documentation](../../../../../docs/index.md) · [Language and host effects](../language.md) · [Glossary](../../../../../docs/glossary.md)

Passing a host callback to `result/map` needs no host permission when the input is definitely `Err`.
The same rule applies to `result/map-error` on `Ok` and `option/map` on `None`.

```dx
(import std/result)
(import/fn read "env" "read" [i32/T] i32/T)

(fn skipped [] (result/T i32/T i32/T) :effects []
  (result/map (variant _ Err 5) read))

(fn adjust [(task (result/T i32/T i32/T)) (f (-> i32/T i32/T))] (result/T i32/T i32/T)
  (result/map task f))

(fn wrapped [] (result/T i32/T i32/T) :effects []
  (adjust (variant _ Err 5) (lambda [x] (read x))))

(fn possible [(input (result/T i32/T i32/T))] (result/T i32/T i32/T) :effects [read]
  (result/map input read))
```

The helper’s general type still includes the callback row.
In `wrapped` the checker follows the inline callback through `adjust` to the match in `result/map`.
Changing `Err` to `Ok` requires permission for `read`.
A wrapper that stores or returns the callback can require a conservative check of its body.
At a call the checker can select one arm when the tag is known and no guard or payload pattern can reject the case.
It still checks explicit callback contracts and the effects of evaluating both arguments.
For example, replacing `read` in `skipped` with `(do (read 0) read)` requires permission for the immediate call.

## Forwarding a captured callback

A returned closure can pass a captured callback through a chain of named helpers.
The callback can occupy any parameter slot, even if the next helper takes it in a different position.
Each helper must have only required parameters and pass each data argument through exactly once.
Labels may change the written order.
The last helper must call the captured callback.

```dx
(fn/private (map-item A B) [(x A) (f (-> A B))] B (f x))

(fn/private delay-item [(f (-> i32/T i32/T))] (-> i32/T i32/T) :effects []
  (lambda [x] (map-item x f)))

(test "a callback after the data argument runs only when the closure is called"
  (let/* [
    (unused (delay-item (lambda [x] (trap))))
    (next (delay-item (lambda [x] (+ x 1))))]
    (= (+ (next 19) (next 21)) 42)))
```

A helper can reorder the inputs of a directly captured callback when all of its inputs and results are supported data.
The checker follows those positions at invocation, including when a callback uses one argument as an index.

```dx
(fn/private backwards [(x i32/T) (compare (-> i32/T i32/T i32/T)) (y i32/T)] i32/T
  (compare y x))

(fn/private descending [(compare (-> i32/T i32/T i32/T))] (-> i32/T i32/T i32/T) :effects []
  (lambda [x y] (backwards x compare y)))

(test "a returned comparator can swap its arguments through a helper"
  (let compare (descending (lambda [x y] (if (< x y) -1 (if (> x y) 1 0))))
    (and (= (compare 2 9) 1) (= (compare 9 2) -1) (= (compare 4 4) 0))))
```

The closure and its helpers can use `let` or `let/*` to copy the callback and its arguments before the call.

```dx
(import std/result)

(fn forward [(f (-> i32/T))] i32/T (let run f (run)))
(fn relay [(f (-> i32/T))] i32/T (forward f))

(fn delay [(x i32/T) (task (result/T (-> i32/T :effects [(row E)]) (-> i32/T :effects [(row F)])))]
  (-> i32/T :effects [(row F)]) :effects []
  (lambda []
    (let saved task
      (match saved
        ((Ok _) x)
        ((Err f) (relay f))))))

(test "a forwarded callback runs only for the selected case"
  (and (= (apply (delay 5 (variant _ Ok (lambda [] (trap))))) 5)
    (= (apply (delay 5 (variant _ Err (lambda [] 7)))) 7)))
```

Here `delay` constructs the closure without host access and the returned arrow depends only on `(row 1 Err)`.
Omit the inner `:effects [(row F)]` to infer the same dependency.
Copying the captured result into `saved` preserves its case.
When a closure matches a copy of its own argument, the checker uses the case passed at each invocation.
A written contract is an upper bound, so callers must allow the promised case even if the current implementation ignores it.
Setup before the lambda still counts toward construction.
A cycle, extra setup inside a helper or a dropped or repeated argument prevents this forwarding check.

## Composing captured callbacks

A helper can pass the result of one callback directly to another.
Use each required parameter once, either to make a call or to supply data.
The helper can be generic and live in a [separate library](../../../../../releases/v0.8.0.md).
The factory must be able to check that the callback inputs and results are [supported data](../../../../../docs/spec/row-polymorphism.md).

```dx
(fn/private (chain A B C) [(x A) (first (-> A B)) (second (-> B C))] C
  (second (first x)))

(fn/private prepare [(a (-> i32/T i32/T)) (b (-> i32/T i32/T))] (-> i32/T i32/T) :effects []
  (lambda [x] (chain x a b)))

(test "preparing two steps runs neither and calling them preserves their order"
  (let/* [
    (unused (prepare (lambda [x] (trap)) (lambda [x] (trap))))
    (calculate (prepare (lambda [x] (+ x 1)) (lambda [x] (* x 2))))]
    (= (calculate 20) 42)))
```

The returned function depends on both `(row 0)` and `(row 1)`.
The checker substitutes the two arguments independently at each call to `prepare`.
If you add setup such as a clock read to an argument of `prepare`, the caller needs that permission even when it discards the returned function.

The [factory itself can be generic](../../../../../releases/v0.12.0.md).
For a [generic static method](../../../../../docs/guide/method-effects.md), the checker follows the implementation selected for each concrete data type in both local and imported code.
At a call to `prepare` the checker uses the concrete input, intermediate and result types to check whether each step passes data.
Two calls can produce functions with the same signature while passing different types between steps.
Use `dx type` on each call to see the construction and invocation rows for that use.
An unconstrained type variable in the generic definition still leaves the data check unresolved.
Leave the rows inferred when the proof depends on a concrete call.

## Passing a nullable callback

A nullable closure or native function reference can supply a callback row.
Use `(call f)` for the parameter or name the row on the callback inside `Nullable`.
A match on `non-null` and an assertion with `ref/require-non-null` retain the dependency.
The assertion can still trap on null.

```dx
(fn/private run [(f (Nullable (FnRef i32/T :effects [(row E)])))] i32/T
  :effects [(row E)]
  (match f
    ((non-null task) (apply task))
    (null 0)))

(fn/private answer [] i32/T 42)

(test "a nullable callback runs only when present"
  (and (= (run (ref/null (FnRef i32/T))) 0)
    (= (run (ref/nullable (ref/func answer))) 42)))
```

A [factory](../../../../../docs/spec/factory-rows.md) can match a saved nullable closure or an optional closure and return the payload without invoking it.
A call in the guard requires permission at construction.
Returning `(ref/require-non-null saved)` checks for null immediately and leaves the closure’s host calls until invocation.

A returned closure can capture a nullable callback or an immutable field that holds one.
In the example below, creating the closure requires no host access.
The checker infers the same result as writing `(-> i32/T :effects [(call f)])` on the returned closure.
Any host call before the lambda still counts toward construction.

```dx
(fn/private later [(f (Nullable (-> i32/T)) :default (ref/null _))] (-> i32/T)
  (lambda [] (match f (null 0) ((non-null task) (task)))))

(test "each closure retains its own nullable callback"
  (and (= (apply (later)) 0)
    (= (apply (later (ref/nullable (lambda [] 7)))) 7)))
```

Building an immutable record in the lambda preserves the dependency when all initializers copy captured values.
The checker inspects every initializer, including fields the lambda never reads.

```dx
(struct/private Job [(task (Nullable (-> i32/T)))])

(fn/private schedule [(task (Nullable (-> i32/T)))] (-> i32/T)
  (lambda []
    (match (get (new Job task) task)
      (null 0)
      ((non-null run) (run)))))

(test "a callback copied into a job keeps its invocation effects"
  (and (= (apply (schedule (ref/null _))) 0)
    (= (apply (schedule (ref/nullable (lambda [] 8)))) 8)))
```

When a returned closure chooses a callback using a captured flag, both possible calls contribute to its invocation bound.
The flag and the callbacks can be immutable fields.
Any setup outside the lambda still belongs to the factory.

```dx
(type/alias/private Hook (Nullable (-> i32/T)))

(fn/private route [(left bool/T) (a Hook) (b Hook)] (-> i32/T)
  (lambda []
    (if left
      (match a ((non-null f) (f)) (null 0))
      (match b ((non-null f) (f)) (null 0)))))

(test "each route invokes only its selected hook"
  (let/* [
    (a (ref/nullable (lambda [] 7)))
    (b (ref/nullable (lambda [] 9)))]
    (and
      (= (apply (route true a b)) 7)
      (= (apply (route false a b)) 9)
      (= (apply (route true (ref/null _) b)) 0))))
```

A standard option can wrap the nullable callback.
`None` and `Some null` supply no invocation effects but can run different fallback code.
The checker accounts for the host calls in each reachable fallback.

## Passing a callback through an option

A helper can receive a closure through one or more layers of the standard `option/T`.
Write `(row 0)` for the first input or bind a name on the closure inside the option.
The following helper accepts both an absent callback and one that calls `read`.

```dx
(import std/option)
(import/fn read "env" "read" [] i32/T)

(type/alias Helper
  (-> (option/T (-> i32/T :effects [(row E)])) i32/T :effects [(row E)]))

(fn/private invoke [(f (option/T (-> i32/T)))] i32/T
  (match f
    ((Some g) (g))
    ((None) 3)))

(fn/private offline [(k Helper)] i32/T :effects []
  (k (variant _ None)))

(fn/private online [(k Helper)] i32/T :effects [read]
  (k (variant _ Some read)))

(fn run [] i32/T :effects [read]
  (+ (offline invoke) (online invoke)))
```

Here `offline` contributes no host imports and `online` calls `read` once.
A host call made by the helper itself still needs a fixed permission even if the callback is absent.
A shared row name can cover direct closures and option payloads in the same helper.
The checker uses the standard option declaration, so an unrelated enum with a `Some` case cannot supply this row.

With nested options a single row belongs to the parameter, regardless of the number of wrappers.
A known `None` at any level contributes no invocation effects.
Evaluating the argument and running the fallback still count toward the host bound.

```dx
(import std/option)

(fn/private run [(hook (option/T (option/T (-> i32/T :effects [(row E)]))))] i32/T
  :effects [(row E)]
  (match hook
    ((Some (Some f)) (f))
    ((Some (None)) 1)
    ((None) 0)))

(test "nested options can distinguish disabled and unset hooks"
  (and (= (run (variant _ None)) 0)
    (= (run (variant _ Some (variant _ None))) 1)
    (= (run (variant _ Some (variant _ Some (lambda [] 42)))) 42)))
```

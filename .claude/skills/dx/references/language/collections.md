# Captured collections and derived methods

[Documentation](../../../../../docs/index.md) · [Language and host effects](../language.md) · [Glossary](../../../../../docs/glossary.md)

A [callback factory](factories.md) can return a list with a deferred head using `(variant _ Link (lambda [] (k 3)) (list/empty))`.
The same rule applies to `(list/prepend (lambda [] (k 3)) (list/empty))` because the helper stores its first argument unchanged.
Discarding the list leaves `k` uncalled.
Matching the list and invoking its head requires the effects of `k`.
Calls that build the tail still run when constructing the list.
For a known finite list, invoking the callback returned by `(list/head (list/tail tasks))` requires only the second callback’s permissions.
You can repeat `list/tail` to reach later elements.
Calling a callback from an unknown tail can still produce an unresolved indirect call.

A step such as `(lambda [sum f] (+ sum (f)))` in `(list/fold tasks 0 step)` uses the effects of the callbacks it invokes.
An empty list never invokes the step.
A step that counts items without calling them needs no permission for the stored callbacks.
The same rules apply to `list/for-each`.

Reversing a known finite list preserves the permissions of each callback at its new position.
For example, if `tasks` contains a host import followed by a local function, invoking the head of `(list/reverse tasks)` only needs the local function’s permissions.
Invoking the next element still requires the import.
A fold that prepends each callback to its accumulator behaves the same way.
Calls that build the list still count even if you discard the result.

For known groups, `list/concat` preserves the same callback order and permissions as a chain of `list/append` calls.
Empty groups contribute no elements.
If a group of unknown length precedes the position you invoke, the checker may be unable to prove which callback runs.

The checker follows a transform such as `(list/map tasks (lambda [f] (f)))` through the fold that builds the result.
A predicate in `list/any`, `list/all` or `list/filter` can also invoke each callback it receives.
A permission must cover all calls that are possible across inputs, even when one execution stops early.

When `list/find` returns an optional callback, the predicate and the caller can invoke it independently.
Inspecting a position without calling the element and discarding the result needs no permission for that element.
Calling the selected function must cover all possible matches known to the checker.
The checker can follow a known finite tail but may reject an indirect call through an unknown tail.

```dx
(import std/iter)
(import/fn read "env" "read" [i32/T] i32/T)

(fn build [] (iter/T i32/T) :effects []
  (let/* [
    (source read)
    (step (lambda [(x i32/T)] (source x)))
    (alias step)]
    (iter/map (iter/range 0 2) alias)))
```

The closure keeps the original `source` even if a later binding shadows it.
Calling `(step 9)` during setup would require `read` in the bound on `build`.
A wrapper can copy the transform and reorder arguments when its final call forwards the transform to the factory.
The transform can also be captured inside a lambda passed to the factory.
For example, `iter/scan` saves a running total and applies the step when an item is available.

```dx
(import std/iter)
(import std/option)
(import/fn update "env" "update" [i32/T i32/T] i32/T)

(fn totals [] (iter/T i32/T) :effects []
  (iter/scan (iter/range 0 2) 5 (lambda [total item] (update total item))))

(fn first [] (option/T i32/T) :effects [update]
  (iter/next (totals)))
```

Here `first` calls `update` with `5` and `0`.
Computing the initial total with a host call would require permission on `totals`.
The checker still needs a conservative bound if the receiver can invoke the lambda during setup or the field is mutable.
An early return or a cycle of factory calls can leave a field unresolved.

When an `if` or a guarded `match` returns a record, the checker combines the possible callbacks for each immutable field separately.
For enums it keeps the possible callbacks separate by case.
A branch that produces `Skip` contributes no callback to the `Use` arm.
Here `clean` never invokes the import stored in `unused`, while `host` needs permission for both possible values of `run`.

```dx
(import/fn read "env" "read" [] i32/T)
(import/fn write "env" "write" [] i32/T)
(struct Hook [(run (-> i32/T)) (unused (-> i32/T))])
(enum Action (Use Hook) (Skip))
(fn local [] i32/T 42)
(fn invoke [(action Action)] i32/T
  (match action
    ((Use {run f}) (f))
    ((Skip) 0)))
(fn clean [(flag bool/T)] i32/T :effects []
  (invoke
    (if flag
      (variant Action Use (new Hook local read))
      (variant Action Skip))))
(fn host [(flag bool/T)] i32/T :effects [read write]
  (invoke
    (if flag
      (variant Action Use (new Hook read local))
      (variant Action Use (new Hook write local)))))
```

If another branch can produce `Use` with an unknown `Hook`, the checker cannot verify the call to `f`.
A mutable `run` field also leaves the call unresolved.

A helper can pass its callback through a chain of iterator factories.
This one sums the running totals of two consecutive ranges.

```dx
(import std/iter)
(import/fn read "env" "read" [] i32/T)

(fn joined [(step (-> i32/T i32/T i32/T))] i32/T :effects [(call step)]
  (let/* [
    (first (iter/range 1 3))
    (second (iter/range 3 5))
    (totals (iter/scan (iter/chain first second) 0 step))]
    (iter/fold totals 0 (lambda [sum item] (+ sum item)))))

(fn local [] i32/T :effects [] (joined (lambda [sum n] (+ sum n))))
(fn host [] i32/T :effects [read] (joined (lambda [sum n] (+ (+ sum n) (read)))))
```

The local sum is 20.
When `read` returns 1 on each of four calls, the running totals are 2, 5, 9 and 14 so the host-backed sum is 30.

For a concrete receiver, the checker follows the selected trait implementation, including an explicit default when there is no override.
It also tracks callbacks passed as method arguments.

```dx
(import std/text)

(trait Edit (edit [Self] text/T))
(impl Edit text/T (edit change))

(fn change [(s text/T)] text/T
  (text/replace s "a" "b"))

(fn run [(s text/T)] text/T :effects []
  (method Edit edit s))
```

Here the compiler checks `change` because the receiver is `text/T`.
If `change` reads a file, the error path starts with `run -> change`.
Concrete type arguments travel through generic calls, recursive helpers and named callbacks.
For example, a bounded caller can use `array/upper-bound` on integers because the checker can resolve the comparison for that call.
An annotation on a generic function itself must still hold for every allowed specialization.
A receiver whose implementation still depends on a type variable remains unresolved.

For a concrete record or enum, the checker follows derived equality, hashing and ordering through each field and case payload.
For example, comparing two points with integer coordinates needs no host access.

```dx
(import std/equal)

(struct Point [(x i32/T) (y i32/T)] :derive [equal/Eq])

(fn same-point [(a Point) (b Point)] bool/T :effects []
  (equal/same a b))
```

A custom field comparison that calls the host makes the derived comparison fail the check.
The compiler checks every field even when a mismatch in an earlier field could end a particular comparison.
A field can have host-independent equality and a hash function that calls the host.
The checker considers only the operations the program requests.

For a derived record default the checker follows the default methods of required fields without written defaults.
An optional field starts empty and a written literal or enum case bypasses the field type’s default method.
Derived display and JSON methods also inherit host access from the methods they call.
A derived enum value list only constructs cases, while an explicit implementation must pass the same checks as any other method.

The checker inspects branches before dead code elimination, even when they might never execute.
Without a declared callback result bound this includes nested lambda bodies.
It rejects unlisted host calls, access to imported resources, unresolved callback calls, indirect table calls, unresolved trait methods and continuation transfers.
A callback extracted from an enum payload or another data structure may still be unresolved.
Local mutation, traps and nontermination are allowed.
The bound covers the named function's body and its calls.
It neither restricts startup or other exports nor grants a capability at runtime.
Keep the host sandbox in place.

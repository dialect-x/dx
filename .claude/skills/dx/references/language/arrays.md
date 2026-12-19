# Callbacks in immutable arrays

[Documentation](../../../../../docs/index.md) · [Language and host effects](../language.md) · [Glossary](../../../../../docs/glossary.md)

When you read a callback from an immutable array literal, a literal index selects just that position.
A computed index includes all possible targets, even when you know the runtime value.
Calls made while building the array or evaluating the index always count.
Mutable array reads can leave an indirect call unresolved.

For an immutable array parameter, `dx effects` identifies the selected callback with its zero-based index.
For example, `second` below reports `(callback "xs" (index 1) (path "second"))`.
Its type shows `(row (immutable-array/get 0 1))`, where `0` identifies the first parameter and `1` selects the second element.
Write `(call (immutable-array/get xs 1))` in the helper’s bound to permit exactly that slot.
Use a literal index from `0` through `2147483646` and list each permitted slot once.
A computed index into an unknown array leaves the call unresolved even if the bound names several positions.
The permission covers invocation only and gives no guarantee about the array length.

```dx
(fn second [(xs (immutable-array/T (-> i32/T)))] i32/T
  :effects [(call (immutable-array/get xs 1))]
  (apply (immutable-array/get xs 1)))

(test "only the second callback runs"
  (= 42 (second (immutable-array/literal (-> i32/T) (lambda [] (trap)) (lambda [] 42)))))
```

An immutable field can precede the index, as in `(row (immutable-array/get (get 0 items) 1))`.
If a helper returns a closure that invokes this callback, the row appears on the returned arrow.
Host calls made while constructing the closure belong to the helper itself.

```dx
(struct Box [(items (immutable-array/T (-> i32/T)))])
(fn save [(box Box)] (-> i32/T :effects [(call (immutable-array/get (get box items) 1))])
  :effects []
  (lambda [] (apply (immutable-array/get (get box items) 1))))

(test "a returned callback reads the selected slot"
  (let items (immutable-array/literal (-> i32/T) (lambda [] (trap)) (lambda [] 42))
    (= 42 (apply (save (new Box items))))))
```

When a helper receives both the array and a literal index, the checker follows the index through unchanged parameter references.
Named arguments use their parameter positions even when written out of order.
An immutable copy such as `(let copy key (apply (immutable-array/get xs copy)))` preserves the same slot.
A new binding that shadows `key` uses its own initializer.
Two calls on the same array can therefore have different host effects.
Computing a new index such as `(+ key 0)` makes the checker consider every slot again.

```dx
(fn run [(xs (immutable-array/T (-> i32/T))) (key i32/T)] i32/T
  (apply (immutable-array/get xs key)))

(fn first [(xs (immutable-array/T (-> i32/T)))] i32/T
  :effects [(call (immutable-array/get xs 0))]
  (run :key 0 :xs xs))

(test "a forwarded literal selects only the first callback"
  (= 42 (first (immutable-array/literal (-> i32/T) (lambda [] 42) (lambda [] (trap))))))
```

A local lambda can also capture the array and take just the index.
When `if`, `select` or `match` chooses between these lambdas, the checker includes the selected slot from each possible array.
The condition and guards contribute their own effects.
If one alternative does not use an index parameter to select a callback, the checker can include every slot.
Calls made while setting up the closure still count even if the selected callback is pure.
If the lambda escapes through a returned record, the checker includes all possible slots.

```dx
(test "a local helper selects a callback from its captured array"
  (let/* [
    (items (immutable-array/literal (-> i32/T) (lambda [] (trap)) (lambda [] 42)))
    (pick (lambda [(key i32/T)] (apply (immutable-array/get items key))))]
    (= 42 (pick 1))))
```

A generic lookup can forward a literal index unchanged and return the selected callback inside `Some`.
An out-of-range lookup contributes no callback invocation through the missing slot.
The checker still accounts for calls written in match arms, including a fallback in the `None` arm.

```dx
(import std/immutable-array :as fixed)

(fn choose [(other (-> i32/T))] i32/T :effects []
  (let items (fixed/literal (-> i32/T) (lambda [] 42) other)
    (match (fixed/maybe-get items 0)
      ((Some f) (f))
      ((None) 0))))

(test "safe lookup leaves the unselected callback alone"
  (= (choose (lambda [] (trap))) 42))
```

`immutable-array/repeat` evaluates the initializer once, even for a length of zero.
Repeating a lambda stores the closure and leaves its body for a later call.
A literal length lets the checker rule out calls beyond the end of the array.
With a computed length it assumes the requested element may exist.

```dx
(import/fn read "env" "read" [] i32/T)

(fn first [] i32/T :effects []
  (let items (immutable-array/literal (-> i32/T) (lambda [] 42) (lambda [] (read)))
    (apply (immutable-array/get items 0))))
```

Here `first` can declare an empty bound because only the second callback calls `read`.
An out-of-range access traps before invoking a callback.
An empty host bound gives no guarantee against traps.

The same selection rules apply inside a returned lambda.
Here `choose` has an empty construction bound and the returned function inherits only the row of `first`.
Moving the array outside the lambda would move its initialization to construction time.

```dx
(fn choose [(first (-> i32/T)) (second (-> i32/T))] (-> i32/T) :effects []
  (lambda []
    (let items (immutable-array/literal (-> i32/T) first second)
      (apply (immutable-array/get items 0)))))

(test "the returned closure selects the first callback"
  (= (apply (choose (lambda [] 42) (lambda [] 0))) 42))
```

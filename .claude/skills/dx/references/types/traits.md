# Generic trait methods and associated types

[Documentation](../../../../../docs/index.md) · [Types, patterns and polymorphism](../types.md) · [Glossary](../../../../../docs/glossary.md)

```lisp
(trait Eq (equal [Self Self] bool/T))
(fn int-equal [(a i32/T) (b i32/T)] bool/T (= a b))
(impl Eq i32/T (equal int-equal))
(fn (same (T Eq)) [(a T) (b T)] bool/T (method Eq equal a b))
```

## Generic trait methods

Put method type parameters after the method name, as in a generic function.
Each call can infer them independently or [specify the method arguments](methods.md#explicit-method-type-arguments) after the name.
Here `Self` is the collection and `A` is the accumulator.
The first call uses an integer accumulator, the second a boolean.

```dx
(import std/array)

(trait Fold
  ((fold A) [Self A (-> A i32/T A)] A))

(fn (fold-ints B) [(items (array/T i32/T)) (seed B) (step (-> B i32/T B))] B
  (array/fold items seed step))

(impl Fold (array/T i32/T) (fold fold-ints))

(fn (sum (T Fold)) [(items T)] i32/T
  (method Fold fold items 0 (lambda [acc n] (+ acc n))))

(test "one collection supports multiple accumulator types"
  (let items (array/literal _ 20 22)
    (and (= (sum items) 42)
      (method Fold fold items true (lambda [ok n] (and ok (> n 0)))))))
```

The type parameters belong to that method alone.
A method can declare several parameters and bounds such as `((compare-with (A order/Ord)) [Self A] i32/T)`.
The implementation must work for every type allowed by the declaration.
It may rename parameters and require weaker bounds.
The compiler checks the signature even when no call uses the method.

Implementation functions take type parameters in this order.

- For a concrete receiver, supply the method parameters in declaration order.
- For a whole type constructor, put the receiver’s type arguments first, followed by the method parameters.
  A receiver parameter and a method parameter with the same spelling are independent.
- For a default implementation, put the receiver type first, followed by the method parameters.
  A private default function can infer its result with `_` if its body determines the type.
  The result must match the method signature even when every implementation overrides the default.

The same rules apply to static methods.
Calls specialize to direct Wasm calls.
Packed trait objects and views require fixed method signatures and reject generic methods.

## Associated types

Use an associated type when the receiver determines a type once for all its methods.
In this example the collection determines `Item`.
Each call chooses its own accumulator `A`.
The standard library functions already take the element and accumulator types in that order, so both implementations can refer to them directly.

```dx
(import std/array)
(import std/list)

(trait Fold
  (type Item)
  ((fold A) [Self A (-> A Item A)] A))

(impl Fold array/T :params [E]
  (type Item E)
  (fold array/fold))

(impl Fold list/T :params [E]
  (type Item E)
  (fold list/fold))

(fn (count (T Fold)) [(xs T)] i32/T
  (method Fold fold xs 0 (lambda [n _] (+ n 1))))

(test "one fold contract for arrays and lists"
  (let/* [
    (xs (array/literal _ 20 22))
    (ys (list/prepend true (list/empty)))]
    (and (= (count xs) 2)
      (= (count ys) 1)
      (= (method Fold fold xs 0 (lambda [n x] (+ n x))) 42)
      (method Fold fold ys false (lambda [ok b] (or ok b))))))
```

For a whole constructor, `:params [E]` names its type arguments in order and scopes the names to the associated definitions.
Use distinct unqualified names and introduce them in order of first occurrence in the receiver pattern.
A receiver parameter cannot shadow `Self`, `_` or a built-in type.
Omit `:params` for an empty list.
For a concrete receiver, write the type directly.
For example, a trait declaring `(type Item)` and `(first [Self] Item)` can have `(impl First (array/T i32/T) (type Item i32/T) (first first-int))`.

The trait may declare several associated types.
Each implementation must define each one exactly once.
Method signatures can use them before their declaration.
Inherited methods use the definitions of their declaring trait.
A public trait on a public receiver cannot expose a private type.
This includes private types nested in an associated type such as `(array/T Hidden)`.
A private trait or a receiver containing a private type can keep its associated types private.
A private alias for a public receiver leaves the implementation public.

In a generic body, two receivers with independent type parameters can have different item types even if both implement `Fold`.
A child trait may use an inherited `Item` in its own method signatures, including inside callback types.
Define the item once in the parent's implementation.
Two paths to the same declaration agree.
If unrelated parents each define `Item`, using that name in a child signature is ambiguous.
See [fallible traversal](../standard-library/folds.md) for an example.
Use a [view with fixed associated types](views.md#packing-a-view-with-fixed-associated-types) to pack receivers that share the same item types.
Inline `trait/object` declarations still reject associated types.

## Naming an associated type

Use `(type/of Trait Member Receiver)` in a function or trait method signature, or in a type annotation inside a function or test.
The receiver can be a concrete type or a parameter with the required bound.
The compiler checks the bound even if the function is never called.

```dx
(trait First
  (type Item)
  (first [Self] Item))

(fn (first E) [(xs (array/T E))] E
  (array/get xs 0))

(impl First array/T :params [E]
  (type Item E)
  (first first))

(fn (head (T First)) [(xs T)] (type/of First Item T)
  (method First first xs))

(fn/private (defer (T First)) [(xs T)] _
  (lambda [] (head xs)))

(test "the receiver determines the result"
  (let (n (type/of First Item (array/T i32/T))) (head (array/literal _ 42))
    (and (= n 42) (apply (defer (array/literal _ true))))))
```

The result inferred for `defer` is `(-> (type/of First Item T))`.
The receiver determines the item type.
An item alone cannot identify the receiver, since several types may have the same item.
A later argument can supply the receiver type for an earlier callback or value.
For example, when the receiver fixes the item to `structref`, a fresh `(array/literal _ (new Box 42))` can take the expected element type and an inline callback can return a `Box` as `structref`.
An explicit `Box` element annotation or a stored mutable `(array/T Box)` keeps its narrower type.
Allowing a caller to write any `structref` into that array would break its element guarantee.
Arguments still run in source order.

An inherited member refers to its declaring trait.
Use `./dx type FILE LINE COLUMN` on `type/of` or the member name to inspect the resolved type.
A symbolic result keeps the receiver parameter and uses the declaring trait’s local import alias.

## Projecting an item in a method signature

A method can name the item of a different argument.
Here the `Inspect` receiver is an integer and the source is an array.
The source determines the return type of `peek` and the callback input of `visit`.

```dx
(trait Source (type Item) (read [Self] Item))
(fn (head A) [(xs (array/T A))] A (array/get xs 0))
(impl Source array/T :params [A] (type Item A) (read head))

(trait Inspect
  ((peek (S Source)) [Self S] (type/of Source Item S))
  ((visit (S Source) B) [Self (-> (type/of Source Item S) B) S] B))

(fn (peek-source (X Source)) [(n i32/T) (xs X)] (type/of Source Item X)
  (method Source read xs))
(fn (visit-source (X Source) A) [(n i32/T) (f (-> (type/of Source Item X) A)) (xs X)] A
  (f (method Source read xs)))
(impl Inspect i32/T (peek peek-source) (visit visit-source))

(test "the source determines a projected method type"
  (let xs (array/literal _ true)
    (and (method Inspect peek 0 xs)
      (= (method Inspect visit 0 (lambda [b] (if b 42 0)) xs) 42))))
```

The compiler checks the projection even for an unused trait without implementations.
A method can also project from `Self` through a parent trait.
A static method names its dispatch type separately and evaluates value arguments in source order.

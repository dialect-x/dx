# Fixing and inferring associated types

[Documentation](../../../../../docs/index.md) · [Types, patterns and polymorphism](../types.md) · [Glossary](../../../../../docs/glossary.md)

A bound such as `(T (Fold (Item i32/T)))` lets the body use each item as an integer.
The compiler checks the equality at every call, even when the body ignores its argument.

```dx
(import std/array)
(import std/list)

(trait Fold
  (type Item)
  ((fold A) [Self A (-> A Item A)] A))

(impl Fold array/T :params [E] (type Item E) (fold array/fold))
(impl Fold list/T :params [E] (type Item E) (fold list/fold))

(fn (sum (T (Fold (Item i32/T)))) [(xs T)] i32/T
  (method Fold fold xs 0 (lambda [n x] (+ n x))))

(test "sum over two containers"
  (and (= (sum (array/literal _ 20 22)) 42)
    (= (sum (list/prepend 42 (list/empty))) 42)))
```

A caller with only `(T Fold)` lacks the evidence to call `sum`.
Repeat the equality on the caller's bound to forward the argument.
Within that scope, `(type/of Fold Item T)` resolves to `i32/T`.
Each member can appear once per parameter, including through inherited bounds.

Generic methods use the same syntax.
An implementation can accept a wider range of inputs.
It cannot demand an equality the method did not promise.

## Sharing an item type

In the following example, the source and destination may be different types.
The bound on `U` guarantees that the destination accepts the value read from `T`.

```dx
(trait Source (type Item) (read [Self] Item))
(trait Sink (type Item) (write [Self Item] unit/T))

(fn read-int [(x i32/T)] i32/T x)
(impl Source i32/T (type Item i32/T) (read read-int))

(fn (store E) [(xs (array/T E)) (x E)] unit/T
  (array/set xs 0 x))
(impl Sink array/T :params [E] (type Item E) (write store))

(fn (transfer (T Source) (U (Sink (Item (type/of Source Item T)))))
  [(x T) (y U)] unit/T
  (method Sink write y (method Source read x)))

(test "transfer an integer into an array"
  (let xs (array/literal _ 0)
    (do (transfer 42 xs)
      (= (array/get xs 0) 42))))
```

A bare `(U Sink)` leaves its item independent of the source.
An array of booleans fails the equality when the source is an integer.
References can chain through earlier parameters.
Self references and forward references are rejected.
See [the transfer tests](../../../../../tests/transfer.test.dx) for forwarding and generic method examples.

## Using the receiver’s item in a method bound

A method can require a source whose item matches the destination's own item.
In `(Source (Item Item))`, the first `Item` names a member of `Source`.
The second means the `Item` of the enclosing `Sink`.
The destination determines this type before the compiler checks the source.

```dx
(trait Source (type Item) (read [Self] Item))
(trait Sink
  (type Item)
  ((copy (S (Source (Item Item)))) [Self S] unit/T))

(fn read-int [(x i32/T)] i32/T x)
(impl Source i32/T (type Item i32/T) (read read-int))

(fn (store E (From (Source (Item E)))) [(xs (array/T E)) (source From)] unit/T
  (array/set xs 0 (method Source read source)))
(impl Sink array/T :params [A] (type Item A) (copy store))

(test "copy an integer into the destination"
  (let xs (array/literal _ 0)
    (do (method Sink copy xs 42)
      (= (array/get xs 0) 42))))
```

Use `(Item Self)` when the source must provide the whole destination type.
A method can also refer to an unambiguous inherited item.
If two parents declare `Item` independently, use an explicit projection such as `(type/of Source Item Self)` to select its owner.
A child’s own `Item` takes precedence over inherited names.
Two paths to the same ancestor still name one item.
An implementation may rename parameters or require less evidence.
It cannot fix the source item to an integer if the method promises to accept any item matching the destination.

## Inferring an item parameter

Use an earlier parameter as the item type when other arguments or the result need to name it.
Here the receiver determines `E` before the lambda is checked.

```dx
(trait Source (type Item) (read [Self] Item))

(fn (first A) [(xs (array/T A))] A (array/get xs 0))
(impl Source array/T :params [A] (type Item A) (read first))

(fn (transform E (T (Source (Item E))) R) [(x T) (f (-> E R))] R
  (apply f (method Source read x)))

(test "receiver supplies the lambda input"
  (let answer (transform (array/literal _ 40) (lambda [x] (+ x 2)))
    (= answer 42)))
```

The receiver can also come from an explicit type argument or the expected result.
Inference runs from the receiver to its item.
Knowing `E` alone cannot select a receiver.
An explicit `E` or a second argument of type `E` must agree with the implementation.
The equality can contain a concrete type, earlier parameters and projections on earlier parameters.

## Inferring parameters inside an item

A receiver can supply a whole type pattern.
Here the item has to be an array, and its element type determines `E`.
The caller can forward the same constraint under different parameter names.

```dx
(trait Source (type Item) (read [Self] Item))

(fn (first A) [(xs (array/T A))] A (array/get xs 0))
(impl Source array/T :params [A] (type Item A) (read first))

(fn (read-first E (T (Source (Item (array/T E))))) [(x T)] E
  (array/get (method Source read x) 0))

(fn (forward A (B (Source (Item (array/T A))))) [(x B)] A
  (read-first x))

(test "infer an element from an associated array"
  (let answer (forward (array/literal _ (array/literal _ 42)))
    (= answer 42)))
```

A scalar item fails this constraint.
Function types work too.
For example, `(Item (-> A B))` can infer both parameters, while `(Item (-> A A))` requires the same input and output.
An alias can only infer arguments used by its target.
A nested projection such as `(Item (array/T (type/of Source Item X)))` checks the element against a known receiver `X`.
It cannot infer `X` from the element.
See the [transfer tests](../../../../../tests/transfer.test.dx).

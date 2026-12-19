# Composed closures and projections

[Documentation](../../../../../docs/index.md) · [Types, patterns and polymorphism](../types.md) · [Glossary](../../../../../docs/glossary.md)

A local helper can **return a composed closure**.
For `compose` below, the inferred type is `(-> (-> T1 T2) (-> T0 T1) (-> T0 T2))`.
The returned lambda takes `T0` and returns `T2`.
Each call to `compose` captures the supplied functions.
Calling the returned closure runs `f` first and passes its result to `g`.

```dx
(test "compose now and supply the value later"
  (let/* [
    (positive (lambda [(n i32/T)] (> n 0)))
    (score (lambda [(b bool/T)] (if b 42 0)))
    (compose (lambda [g f] (lambda [x] (g (f x)))))
    (number (compose score positive))
    (flag (compose positive score))]
    (and (= (number 1) 42) (flag true))))
```

Several nested lambdas can delay arguments one at a time, as in `(lambda [f] (lambda [x] (lambda [y] (f x y))))`.
For this inference rule, use distinct parameter names across the layers.
A result annotation can supply a type that appears only in the returned closure.
For example, `(lambda [x] (lambda [f] (f x)))` needs evidence for the result of `f` when the outer helper is called.

**Repeated callback calls** share one signature within each use of the helper.
In `(f (f x))`, the result of the inner call must fit the input of the outer call.
This gives `twice` the type `(-> (-> T0 T0) T0 T0)`.

```dx
(test "repeat a callback at two different types"
  (let twice (lambda [f x] (f (f x)))
    (and (= (twice (lambda [n] (+ n 1)) 40) 42)
      (twice (lambda [flag] (! flag)) true))))
```

A callback can also appear in separate branches of an expression.
In `(join (f x) (f y))`, the two calls to `f` run separately.
The types of `x` and `y` must agree, and the result type of `f` can differ from its input type.
For callbacks with several arguments, corresponding positions must agree across calls.

A receiver alias keeps the signature it had when bound.
In this example, `check` still expects a boolean callback after the local name `flag` starts referring to `number`.

```dx
(fn flag [(f (-> bool/T bool/T))] bool/T (f true))
(fn number [(f (-> i32/T i32/T))] i32/T (f 42))
(fn receive [(f (-> bool/T bool/T))] (-> bool/T bool/T) f)

(test "a receiver alias keeps its original callback signature"
  (let/* [
    (keep (lambda [x] x))
    (check flag)
    (flag number)]
    (and (check keep)
      (= (apply flag keep) 42)
      (ref/same (receive keep) (receive keep)))))
```

When a receiver returns the callback, repeated uses of one projection at the same signature return the same function object.
Aliases share that object.
Separately bound lambdas have distinct identities even when the compiler shares their code.

A **field getter** can specialize under the same use rules when the receiver annotation names a record or a record alias with type holes.
The lambda takes one parameter and its body reads one field of that parameter.
Each call fills the holes independently.
Written type arguments stay fixed, and another record with the same field name cannot stand in for the declared receiver.

```dx
(struct (Cell A) [(mut value A)])

(fn (invoke A B) [(f (-> A B)) (x A)] B (f x))

(test "one getter reads flags and the current number"
  (let/* [
    (read (lambda [(item (Cell _))] (get item value)))
    (n (new (Cell i32/T) 41))
    (b (new (Cell bool/T) true))
    (before (read n))]
    (do (set n value 42)
      (and (= before 41)
        (apply read b)
        (= (invoke read n) 42)))))
```

A type query at `read` in the binding reports `(-> (Cell T0) T0)`.
The last call passes a getter of type `(-> (Cell i32/T) i32/T)`.
A getter has the same access to opaque fields as an ordinary `get` at the binding site.

A **field setter** takes the same partially annotated receiver and one unannotated value parameter, in either order.
Its body writes the value directly to a mutable field.
The field determines the value type.
The call returns `unit/T`.
The caller evaluates both arguments once from left to right, even when the value comes first.

```dx
(struct (Cell A) [(mut value A)])

(test "one setter updates two cell types"
  (let/* [
    (put (lambda [x (item (Cell _))] (set item value x)))
    (n (new (Cell i32/T) 0))
    (b (new (Cell bool/T) false))]
    (do (put 42 n)
      (apply put true b)
      (and (= (get n value) 42) (get b value)))))
```

Here `put` has type `(-> T0 (Cell T0) unit/T)`.
Passing it as a callback preserves that parameter order.

A local lambda can also wrap **array operations**.
In a single `array/get`, `array/set`, `array/fill` or `array/copy` expression, the operation supplies the array shape.
To constrain it further, use a nested pattern such as `(array/T (array/T _))` or a partial array alias.
For `array/length`, write `(array/T _)` to request specialization because length also accepts an abstract array reference.
Use each input once, except for the in-place copy below.
Leave a value parameter unannotated so it takes the element type at each call.

In the standalone compiler, a later destination array can supply the missing type of an earlier value in a local setter or fill.
For example, `(put (lambda [x] (+ x 1)) functions 0)` infers `x` as `i32/T` when `functions` has type `(array/T (-> i32/T i32/T))` and `put` wraps `array/set`.
A result annotation can likewise supply a callback type for a local `array/repeat` or `array/literal _` helper.
The [standalone examples](../../../../../tests/standalone/callback.test.dx) exercise these cases and argument evaluation order.

Indices and counts can be `i32/T` literals or parameters.
You can annotate those parameters explicitly.
Fixed indices and counts stay in the function body and do not appear in the callback signature.
Bounds checks still apply.

```dx
(test "one set of array helpers handles numbers and flags"
  (let/* [
    (size (lambda [(xs (array/T _))] (array/length xs)))
    (at (lambda [i (xs (array/T _))] (array/get xs i)))
    (put (lambda [x (xs (array/T _)) i] (array/set xs i x)))
    (n (array/literal _ 0 1))
    (b (array/literal _ false))]
    (do (put 42 n 1)
      (apply put true b 0)
      (and (= (size n) 2)
        (= (size b) 1)
        (= (at 1 n) 42)
        (apply at 0 b)))))
```

The lambda’s argument order also determines its callback type.
Here `put` has type `(-> T0 (array/T T0) i32/T unit/T)`.
The caller evaluates the value before the array and index.
Out-of-bounds accesses still trap, including reads whose result is discarded.

A local **array constructor** can use `array/literal` with a partial element type.
Write every unannotated input as an item at least once.
Items may repeat or appear in a different order.
Each call evaluates its arguments once in call order and creates a fresh array.
All items in that call must fit the same element type.
The example gives `wrap` the signature `(-> T0 (array/T T0))`.

```dx
(test "a local array constructor specializes through a forwarder"
  (let/* [
    (wrap (lambda [x] (array/literal _ x)))
    (one (lambda [value] (wrap value)))
    (numbers (one 42))
    (flags (one true))]
    (and (= (array/get numbers 0) 42) (array/get flags 0))))
```

A repeated call through a forwarding lambda supplies uses of the original binding even if it appears only once in the forwarder.
This also works through a chain of forwarders.
Passing the constructor to a typed callback parameter supplies its input and result types.

Use `array/repeat` to allocate a fresh array with the same seed in every slot.
The compiler infers the seed type separately for each call.
A reference seed is evaluated once, so updates to the referenced object are visible through all slots.
A zero count still evaluates the seed.

```dx
(test "local repeat and head share helpers across element types"
  (let/* [
    (copies (lambda [n x] (array/repeat x n)))
    (head (lambda [xs] (array/get xs 0)))
    (numbers (copies 2 42))
    (flags (copies 3 true))]
    (and (= (head numbers) 42) (head flags))))
```

For `array/copy`, you can omit both array annotations or constrain the source and destination separately.
Each call checks whether a source element can be stored in the destination.
This permits copying records to an array of nullable structure references.
If the transfer is invalid, the diagnostic points to the source and compares the two element types, even for an empty range.
For nested arrays the elements are themselves arrays, so their mutable element types must match exactly.
The source array keeps its original type.
An empty source literal can take its element type from the destination.

```dx
(test "copy numbers and flags with one helper"
  (let/* [
    (copy (lambda [(dst (array/T _)) i src j count]
      (array/copy dst i src j count)))
    (xs (array/literal _ 1 2 3))
    (flags (array/literal _ false))]
    (do (copy xs 1 xs 0 2)
      (apply copy flags 0 (array/literal _ true) 0 1)
      (and (= (array/get xs 2) 2) (array/get flags 0)))))
```

For an in-place move, the same parameter may appear twice, as in `(lambda [(xs (array/T _)) i j n] (array/copy xs i xs j n))`.
Overlapping ranges use the original source values.
A zero-length copy may start at the end of either array.
An offset beyond the end still traps.

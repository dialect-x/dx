# Trait objects and packed views

[Documentation](../../../../../docs/index.md) · [Types, patterns and polymorphism](../types.md) · [Glossary](../../../../../docs/glossary.md)

Declare an object with one or more methods in its owning module.
The trait names the bound on concrete implementations.
The name after `:type` declares the opaque packed type.
Use `T` for a module’s principal type.
The name after `:pack` and each method label declare public functions in that module.

A client can pack different receiver types into one array.
The integer contributes twice its value and the counter reflects changes made after packing.

```dx
(namespace scoring
  ; Computes a score for a packed receiver.
  (trait/object Score :type T :pack pack (score [Self] i32/T)))

(struct/private Counter [(mut n i32/T)])
(fn/private current [(c Counter)] i32/T (get c n))
(impl scoring/Score Counter (score current))
(fn/private twice [(n i32/T)] i32/T (* 2 n))
(impl scoring/Score i32/T (score twice))

(test "packed scores retain the original receiver"
  (let/* [
    (counter (new Counter 0))
    (items (array/literal scoring/T (scoring/pack 11) (scoring/pack counter)))]
    (do (set counter n 20)
      (= (+ (scoring/score (array/get items 0)) (scoring/score (array/get items 1))) 42))))
```

For a counter with read and update operations, declare both signatures together.

```lisp
(trait/object Count :type T :pack pack
  (current [Self] i32/T)
  (add [Self i32/T] unit/T))
```

Packing checks every method, evaluates the receiver once and binds each method to that value.
An update through `add` is visible through `current` and through the original receiver.
Implementations may list methods in any order.
Each required label needs an implementation or a default.

Place `:extends` after the pack function name to implement parent traits on the packed type.
The parents can come from other modules and can themselves extend other traits.
A child can add methods or inherit its entire interface.

```lisp
(import api/reading :as r)
(trait/object Count :type T :pack pack :extends r/Read
  (add [Self i32/T] unit/T))
```

If `r/Read` declares `current`, then `(method r/Read current obj)` reads the receiver updated by `(add obj 2)`.
A function bounded by `r/Read` accepts `obj` directly.
When the parent module also declares a packed type, `(r/pack obj)` produces a value of that type sharing the underlying receiver.
The child module generates ordinary functions for the methods it declares locally.

Each inherited signature resolves in its declaring module.
A diamond supplies one implementation per ancestor.
If a more specific trait redeclares a label, naming the parent or the more specific trait selects its respective implementation.
Unrelated parents with the same label require the caller to name the intended parent.
The same restrictions on `Self` apply to inherited signatures and methods with default implementations.

Use `trait/object&private` to make the trait, packed type, pack function and method functions file-local.
`trait/private&object` has the same meaning.
The formatter writes the modifiers in alphabetical order.

The packed type itself implements the trait, so generic callers can use ordinary `method` syntax.
The method can take additional fixed-type arguments after `Self` and return a fixed type, including a record.
Using `Self` in an additional argument or inside a larger result type such as `(array/T Self)` is a compile-time error.
Packing also resolves ordinary defaults and conditional implementations, including bounds on generic record arguments.
The compiler lowers each bound method to a typed closure that captures the shared receiver.
The Wasm call uses a signature-checked reference call.

## Packing an existing trait

Use `trait/view` when the trait already exists.
For example, `std/display` declares its principal type and pack function in two forms.

```lisp
(import std/text)
(trait/view T :of text/Display :pack of)
```

A view creates an opaque nominal type and a generic pack function.
Call methods through the original trait or pass the packed value to a function with that trait bound.
Methods declared by the trait and its ancestors share the captured receiver and use the concrete implementation’s overrides and defaults.
Two views of the same trait have distinct types.
Use `trait/private&view` to keep the type and pack function file-local.

## Returning a packed receiver

With the self-hosted compiler, a method of a packed view or trait object can return `Self` directly.
The method runs on the concrete receiver and the compiler packs the returned value in the same view.
This lets a caller chain operations without knowing the concrete type.

```lisp
(trait/object Step :type Cursor :pack cursor
  (step [Self] Self)
  (position [Self] i32/T))

(fn increment [(n i32/T)] i32/T (+ n 1))
(fn identity [(n i32/T)] i32/T n)
(impl Step i32/T (step increment) (position identity))

(fn answer [] i32/T
  (position (step (step (cursor 40)))))
```

Here `step` has type `(-> Cursor Cursor)` and `answer` returns 42.
An inherited method returns the full child view with its associated types intact.
The packer creates a fresh wrapper even when the implementation returns its receiver unchanged.

Use `(option/T Self)` when there may be no next state or `(result/T Self E)` when the caller needs a typed failure.
The method runs once and the packer wraps only the value inside `Some` or `Ok`.
`None` stays absent and `Err` preserves the original error payload.

```lisp
(import std/option)

(trait/object Walk :type Cursor :pack cursor
  (maybe-next [Self] (option/T Self))
  (position [Self] i32/T))

(fn next [(n i32/T)] (option/T i32/T)
  (if (< n 42) (variant _ Some (+ n 1)) (variant _ None)))
(fn read [(n i32/T)] i32/T n)
(impl Walk i32/T (maybe-next next) (position read))

(test "the last step yields a cursor and the next step stops"
  (match (maybe-next (cursor 41))
    ((Some last)
      (and (= (position last) 42)
        (match (maybe-next last) ((None) true) (_ false))))
    ((None) false)))
```

The outer type must resolve directly to the standard option or result in the namespace declaring the method.
Import aliases work even when the view uses that alias for a different module.
The error type can be a fixed associated type.
See the [executable examples](../../../../../tests/fixtures/packed-view.dx) for a generic child view that preserves error identity.

## Iterating from a packed cursor

With the self-hosted compiler, a packed step can return `(option/T (pair/T Item Self))`.
The first field holds the yielded item and the second holds the successor in the same packed view.
The compiler leaves the item untouched, including its identity when it is a reference.
Both type constructors must resolve to their standard declarations in the trait's namespace.

```lisp
(import std/iter)
(import std/option)
(import std/pair)

(trait/object Countdown :type Cursor :pack cursor
  (maybe-step [Self] (option/T (pair/T i32/T Self))))

(fn step [(n i32/T)] (option/T (pair/T i32/T i32/T))
  (if (<= n 0) (variant _ None)
    (variant _ Some (pair/make n (- n 1)))))
(impl Countdown i32/T (maybe-step step))

(test "a countdown yields three, two and one"
  (let items (iter/unfold (cursor 3) maybe-step)
    (= (iter/fold items 0 (lambda [digits n] (+ (* digits 10) n))) 321)))
```

For a `trait/view`, pass `(method/ref Source maybe-step _)` as the step function.
The initial cursor determines the receiver type.
The [persistent cursor tests](../../../../../tests/fixtures/persistent-cursor.dx) combine forward and backward implementations of one trait with an associated item type.

For fallible transitions, declare `(try-step [Self] (result/T (option/T (pair/T Item Self)) Error))`.
Pass `(method/ref Source try-step _)` to `iter/try-unfold` when the trait is named `Source`.
Both `Item` and `Error` can be fixed associated types.
Only the successor can contain `Self`.
A step that fails or reaches the end creates no new packed cursor.

## Packing a view with fixed associated types

A view can hold values from different implementations of a trait when they agree on the types used by its methods.
Put the equalities inside the `:of` bound.
Here both an integer and an array of integers can provide an `i32/T`.

```dx
(trait Source (type Item) (read [Self] Item))
(trait/view IntSource :of (Source (Item i32/T)) :pack pack)

(fn identity [(x i32/T)] i32/T x)
(impl Source i32/T (type Item i32/T) (read identity))

(fn (head A) [(xs (array/T A))] A (array/get xs 0))
(impl Source array/T :params [A] (type Item A) (read head))

(fn (value (T (Source (Item i32/T)))) [(x T)] i32/T
  (method Source read x))

(test "two different receivers in one array of sources"
  (let sources (array/literal _ (pack 40) (pack (array/literal _ 2)))
    (= (+ (value (array/get sources 0)) (value (array/get sources 1))) 42)))
```

The pack function rejects an array of booleans.
The packed type itself implements `Source` with `Item` fixed to `i32/T`, so the generic `value` function accepts it.
Methods operate on the captured receiver, including changes made after packing.

Bind every associated type exactly once, including inherited items.
Two paths to one declaration share a binding.
Separate declarations with the same name cannot share one view.
Methods may use the fixed types inside other types, including callbacks.
Generic and static methods remain unsupported.
Only the first parameter and the [supported result positions](#returning-a-packed-receiver) may use `Self`.
An additional parameter, error payload or mutable array cannot contain `Self`.
See [view tests](../../../../../tests/trait-views.test.dx).

## Generic trait views

Use a type parameter in the view header when several item types need the same interface.
Give each parameter a distinct unqualified name and use it in the associated type bindings.
The names `Self`, `_` and built-in types are reserved.
At the pack declaration, `dx type` shows the concrete receiver as `Self` and keeps the written parameter names.
At a call, it shows the receiver and item types inferred there.

The pack function infers the parameter from the receiver's associated type.
Each application of the view is a distinct type.

```dx
(trait Source (type Item) (read [Self] Item))
(trait/view (SourceOf E) :of (Source (Item E)) :pack pack)

(fn (head A) [(xs (array/T A))] A (array/get xs 0))
(impl Source array/T :params [A] (type Item A) (read head))

(fn (wrap E (T (Source (Item E)))) [(x T)] (SourceOf E)
  (pack x))

(test "each source keeps its own item type"
  (let/* [
    (n (wrap (array/literal _ 42)))
    (flag (pack (array/literal _ true)))]
    (and (method Source read flag) (= (method Source read n) 42))))
```

Here `n` has type `(SourceOf i32/T)` and `flag` has type `(SourceOf bool/T)`.
Putting them in one homogeneous array is a type error.
The view can declare multiple parameters and use them in different item bindings.
Each method still has a fixed signature for a given application of the view.
See [view tests](../../../../../tests/trait-views.test.dx) for private views, inheritance and callbacks.

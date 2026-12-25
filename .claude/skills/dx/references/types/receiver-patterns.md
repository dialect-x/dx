# Matching structured receivers

[Documentation](../../../../../docs/index.md) · [Types, patterns and polymorphism](../types.md) · [Glossary](../../../../../docs/glossary.md)

A receiver can bind a parameter under one or more `array/T` constructors.
The following implementation matches an array of rows.
It binds `A` to the cell type.
Rows can have different lengths.

```dx
(trait Rows
  (type Cell)
  (row [Self i32/T] (array/T Cell)))

(fn (get-row A) [(matrix (array/T (array/T A))) (index i32/T)] (array/T A)
  (array/get matrix index))

(impl Rows (array/T (array/T A)) :params [A]
  (type Cell A)
  (row get-row))

(test "the associated type is the cell inside a row"
  (let matrix (array/literal _ (array/literal _ 20 22) (array/literal _ 42))
    (= (array/get (method Rows row matrix 1) 0) 42)))
```

A flat `(array/T i32/T)` cannot use this implementation.
In a generic function, `(array/T X)` alone also gives no guarantee that `X` is an array.
A three-dimensional array matches with an array as the cell type.

The compiler checks for a finite type that could satisfy both receiver patterns, even when no method is called.
For example, `(pair/T A A)` and `(pair/T X (array/T X))` can coexist.
Matching both would require `X` to equal an array of itself.
`(pair/T A A)` and `(pair/T X (array/T i32/T))` overlap when both elements are integer arrays.

See [array receiver tests](../../../../../tests/nested-impl.test.dx) for callback inference, static methods and inheritance.

## Struct and enum patterns in trait implementations

A receiver pattern can bind parameters inside generic structs and enums.
For example, a trait can project both parts of a pair stored in an array.
The names in `:params` follow the first occurrence of each parameter, reading the expanded receiver from left to right.

```dx
(import std/pair :as p)
(import std/text)

(trait Entries
  (type Key)
  (type Value)
  (key [Self i32/T] Key)
  (value [Self i32/T] Value))

(fn (key-at K V) [(entries (array/T (p/T K V))) (i i32/T)] K
  (get (array/get entries i) first))

(fn (value-at K V) [(entries (array/T (p/T K V))) (i i32/T)] V
  (get (array/get entries i) second))

(impl Entries (array/T (p/T K V)) :params [K V]
  (type Key K)
  (type Value V)
  (key key-at)
  (value value-at))

(test "the key and value have independent types"
  (let rows (array/literal _ (p/make "answer" 42))
    (and (text/= (method Entries key rows 0) "answer")
      (= (method Entries value rows 0) 42))))
```

Import aliases keep the identity of the original constructor.
A different struct with the same fields is a distinct type.
An implementation for `(array/T (option/T A))` can coexist with the pair implementation.
A second one for `(array/T (p/T A A))` overlaps with it whenever the key and value types agree.

Type aliases expand before matching.
For example, `(type/alias (Duo A) (p/T A A))` makes `(array/T (Duo A))` require equal element types in every pair.
An alias cannot hide an unused receiver parameter.
See the [executable examples](../../../../../tests/nominal-impl.test.dx).

## Function patterns in trait implementations

An implementation can bind parameters in an ordinary function type nested under an array, struct or enum.
For example, an array of handlers can supply both the input and the output of a trait method.

```dx
(trait Invoke
  (type Input)
  (type Output)
  (run [Self Input] Output))

(fn (first A B) [(handlers (array/T (-> A B))) (x A)] B
  (apply (array/get handlers 0) x))

(impl Invoke (array/T (-> I O)) :params [I O]
  (type Input I)
  (type Output O)
  (run first))

(test "the callback determines both method types"
  (let predicates (array/literal (-> i32/T bool/T) (lambda [n] (> n 0)))
    (method Invoke run predicates 42)))
```

Read the inputs from left to right, then the result.
`(-> R)` has no inputs and can coexist with `(-> A R)`.
The pattern `(-> A A)` requires identical input and result types.
It overlaps with `(-> I O)` when both are the same type, so the compiler rejects those two implementations of the same trait on callback arrays.

Native function references follow the same binding order.
Each native result occupies its own slot.
For example, a handler can return the original input alongside a flag.

```dx
(import std/pair)

(type/alias (Checked A B) (FnRef A [A B]))
(trait Check
  (type Input)
  (type Flag)
  (check [Self Input] Flag))

(fn (flag A B) [(fs (array/T (Checked A B))) (x A)] B
  (let [_ answer] (apply (array/get fs 0) x) answer))

(impl Check (array/T (Checked I F)) :params [I F]
  (type Input I)
  (type Flag F)
  (check flag))

(fn positive [(n i32/T)] (pair/T i32/T bool/T)
  (pair/make n (> n 0)))

(test "the second native result determines the flag type"
  (let fs (array/literal (Checked i32/T bool/T) (ref/values positive))
    (method Check check fs 42)))
```

The signatures `(FnRef A [A B])` and `(FnRef A A B)` have different arities.
The first takes one input and returns two values.
The second takes two inputs and returns one value.
Write `[]` for no results and a bare type for one.
Ordinary callbacks and native references match independently.

Continuation patterns use the same input and result rules.
A receiver containing `(cont/T A [A B])` can project `B` after resuming with an `A`.
It can coexist with a receiver containing `(FnRef A [A B])` in the same trait.
See the [executable continuation tests](../../../../../tests/wasm/continuation-bind-recovery/direct.dx).

## Implementing a trait directly on a function

A function can itself be the receiver.
The implementation below works for any unary closure, including one that captures a local variable.

```dx
(trait Invoke
  (type Input)
  (type Output)
  (run [Self Input] Output))

(fn (call A B) [(f (-> A B)) (x A)] B
  (apply f x))

(impl Invoke (-> I O) :params [I O]
  (type Input I)
  (type Output O)
  (run call))

(test "the closure supplies the argument and result types"
  (let/* [
    (limit 41)
    (above (lambda [(n i32/T)] bool/T (> n limit)))]
    (method Invoke run above 42)))
```

The same trait can have implementations for `(-> R)`, `(FnRef I O)` and `(cont/T I O)`.
A declaration for `(-> I I)` would overlap with the unary implementation above.
The compiler rejects the overlap in either declaration order.
Native and continuation methods can project individual results from a signature such as `(FnRef A [A B])`.
See the [ordinary](../../../../../tests/callback-impl.test.dx) and [native](../../../../../tests/native-impl.test.dx) callback tests.

A [named callback](native.md) or continuation can have its own implementation.
For example, given `(fn/type Step (FnRef i32/T i32/T))`, an implementation for `Step` can coexist with one for `(FnRef I O)`.
Only values of the declared type or an alias of it select the `Step` implementation.
If `(cont/type Job Step)` names a continuation, use `Job` as its receiver.
A continuation inferred from `(cont/new f)` without a `Job` result type has a separate identity.

## Nullable reference patterns

In `(array/T (Nullable (array/T A)))`, a row can be null and `A` is the element type inside a present row.
An implementation for this pattern can coexist with one for `(array/T (array/T A))`.
The receiver's static type selects the implementation even when the array is empty.

```dx
(type/alias (Row A) (Nullable (array/T A)))
(trait Rows (type Item))
(impl Rows (array/T (Row A)) :params [A] (type Item A))

(fn first [(rows (array/T (Row i32/T)))] (type/of Rows Item (array/T (Row i32/T)))
  (let row (array/get rows 0)
    (if (ref/is-null row) 0 (array/get (ref/require-non-null row) 0))))

(test "a missing row still determines its element type"
  (= (first (array/new-default (Row i32/T) 1)) 0))
```

A nullable reference can also be the receiver itself.
Dispatch uses its declared type even when the value is null.
A separate implementation for `(array/T A)` can handle non-null arrays without a null check.

```dx
(trait Head
  (type Item)
  (head [Self Item] Item))

(fn (first-or A) [(xs (Nullable (array/T A))) (fallback A)] A
  (if (ref/is-null xs)
    fallback
    (array/get (ref/require-non-null xs) 0)))

(impl Head (Nullable (array/T A)) :params [A]
  (type Item A)
  (head first-or))

(test "the fallback has the element type of the null receiver"
  (method Head head (ref/null (array/T bool/T)) true))
```

The compiler checks the argument of `Nullable` when it reads the implementation.
It must be a non-null reference type after alias expansion.
A bare parameter `A` could be a scalar, so `(Nullable A)` is invalid.
See [dispatch on nullable arrays, structs and enums](../../../../../tests/nullable-impl.test.dx).

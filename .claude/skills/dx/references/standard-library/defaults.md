# Defaults, case enumeration and booleans

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Glossary](../../../../../docs/glossary.md)

Import `std/default` and call `(default/value)` where the expected type is known.
Write `((default/value i32/T))` to choose a type explicitly or use the bound `(Item default/T)` in generic code.
Pass `default/value` as a callback to construct a fallback only when needed.

```dx
(import std/default)
(import std/option)

(struct Retry [(attempts i32/T)])
(fn/private retry [] Retry (new Retry 3))
(impl default/T Retry (value retry))

(test "missing settings use the retry policy"
  (let missing (variant (option/T Retry) None)
    (= (get (option/value-or-else missing default/value) attempts) 3)))
```

Numbers start at positive zero, booleans at `false`, unit at `()` and text at `""`.
Options start at `None`.
Byte arrays, arrays, lists, vectors, queues, maps and sets start empty without constructing elements.
Map keys and set elements still require `hash/Hash`.
Pairs construct each component from its own default.
Allocate fresh storage for mutable values so changing one result leaves the next independent.

## Derived record defaults

The self-hosted compiler can construct a record with `:derive [default/T]`.
Use this when the field declarations already describe a useful starting value.

```lisp
(import std/default)
(import std/option)

(struct Settings [
  (attempts i32/T :default 3)
  (label (option/T text/T) :optional)
  (verbose bool/T)] :derive [default/T])

(fn settings [] Settings (default/value))
```

Each call constructs fields once in declaration order.
Here `attempts` starts at 3, `label` at `None` and `verbose` at `false`.
Only fields without `:default` or `:optional` require a `default/T` implementation.
This also applies to generic parameters and opaque records.

For `(struct (Index K V) [(entries (map/T K V))] :derive [default/T])`, an empty map needs `hash/Hash` on `K`.
Neither parameter needs `default/T`.
Adding a required `(current K)` field makes `K` require both hashing and a default.
These constraints follow the key through aliases and nested records even if the outer type lists its parameters in a different order.

A required field that would construct the same record again causes a compile error.
An absent option or empty collection can end the recursion.
Choose an enum’s initial case in a handwritten implementation.
See the [record default tests](../../../../../tests/fixtures/default.dx).

## Enumerating cases

Import `std/enum` and derive `enum/Values` on an enum whose cases carry no payload.
`((enum/values Color))` returns a fresh array in declaration order.
Each call also creates fresh case objects.
When the result type determines the enum, write `(enum/values)`.

```dx
(import std/enum)

(enum Color (Red) (Blue) (Green) :derive [enum/Values])

(fn (count (A enum/Values)) [] i32/T
  (array/length ((enum/values A))))

(test "the second declared color is Blue"
  (and (= ((count Color)) 3)
    (match (array/get ((enum/values Color)) 1)
      ((Blue) true)
      (_ false))))
```

Use `(enum/alternatives fallback)` to get a fresh array of the values unequal to the fallback, in declaration order.
This requires both `enum/Values` and `equal/Eq`.
A single-case enum gives an empty array.

```dx
(import std/enum)
(import std/equal)

(enum Size (Small) (Medium) (Large) :derive [enum/Values equal/Eq])

(test "select the other sizes"
  (let others (enum/alternatives (variant Size Medium))
    (and (= (array/length others) 2)
      (equal/same (array/get others 0) (variant Size Small))
      (equal/same (array/get others 1) (variant Size Large)))))
```

The trait has one static method, `values`.
A generic enum can derive it without a bound on unused type parameters.
Deriving it on an opaque enum lets callers obtain every case even when the constructors are hidden.
Use a handwritten list when only some cases should be public.
See the [executable tests](../../../../../tests/enum-values.test.dx) and [typed CLI choices](../commands/choices.md).

## Booleans

With `(import std/bool :as b)`, `b/=` and `b/!=` are functions over two `b/T` values.
`b/!` negates one value.
`(b/&& x y ...)` stops at the first false operand and `(b/|| x y ...)` stops at the first true operand.
Empty conjunction returns true and empty disjunction returns false.
The compiler checks the type of each operand, including skipped expressions.

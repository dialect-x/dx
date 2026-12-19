# Inferring constructor lambdas

[Documentation](../../../../../docs/index.md) · [Types, patterns and polymorphism](../types.md) · [Glossary](../../../../../docs/glossary.md)

A local **enum constructor lambda** can specialize under the [local lambda rules](lambdas.md) as a projection.
Name the generic enum or a generic alias for it.
Pass each unannotated input at least once as a payload, in any order.
The arguments and expected result together must determine every open type parameter.
For example, `Some` determines the entire option type from its input.
For `Ok`, a result annotation at the call can supply the error type.
Fixing the error type in `(lambda [x] (variant (result/T _ text/T) Ok x))` lets the success type vary at each call.

```dx
(import std/option :as o)

(test "one constructor wraps numbers and flags"
  (let/* [
    (wrap (lambda [x] (variant o/T Some x)))
    (number (wrap 42))
    (flag (apply wrap true))]
    (and (= (o/value-or number 0) 42)
      (o/value-or flag false))))
```

Both calls below use the same constructor.
Removing either annotation leaves the error type unknown at that call.
The compiler points to `r/T` in the lambda.

```dx
(import std/result :as r)

(test "each call supplies its own error type"
  (let/* [
    (ok (lambda [x] (variant r/T Ok x)))
    ((number (r/T i32/T text/T)) (ok 42))
    ((flag (r/T bool/T i32/T)) (apply ok true))]
    (and (= (r/value-or number 0) 42)
      (r/value-or flag false))))
```

A zero-argument constructor can take all its type information from the expected result.
For example, a local `(lambda [] (variant o/T None))` can return `(o/T i32/T)` at one call and `(o/T bool/T)` at another.
For a record with defaults for every field, `(lambda [] (new Buffer {}))` evaluates the defaults afresh at every call.

Type queries at the case name follow the declaration’s payload order.
Queries at the lambda follow its parameter order.
Captured values and computed payloads keep the usual single signature.

A local **record constructor lambda** follows the same rules for a generic struct.
The expected record type can supply parameters missing from the fields.
Named construction can omit fields with defaults and optional fields.
Positional construction takes every field in declaration order.
A field can be mutable.
Each call allocates a fresh record, even when two calls use the same callback object and arguments.

```dx
(struct (Cell A) [(mut value A)])

(test "a local constructor creates independent cells"
  (let/* [
    (wrap (lambda [value] (new Cell {:value})))
    (first (wrap 41))
    (second (apply wrap 41))
    (flag (wrap true))]
    (do (set first value 42)
      (and (= (get first value) 42)
        (= (get second value) 41)
        (get flag value)))))
```

Use `_` for each type that should vary independently.
Here the value type changes between calls while the label stays `text/T`.
A fully specified type gives the lambda a single signature.

```dx
(struct (Tagged A Label) [(value A) (label Label)])

(test "vary the value type while keeping text labels"
  (let/* [
    (attach (lambda [name x] (new (Tagged _ text/T) x name)))
    (count (attach "count" 42))
    (ready (attach "ready" true))]
    (and (= (get count value) 42) (get ready value))))
```

A record or enum constructor can use one input in several positions.
The caller evaluates the argument once.
All positions must accept the same type.
For example, `dup` below has type `(-> A (Duo A A))`.
Passing an array stores two references to the same array.

```dx
(struct (Duo A B) [(left A) (right B)])

(test "duplicate an input at two types"
  (let/* [
    (dup (lambda [x] (new Duo x x)))
    (flags (dup true))
    (numbers (apply dup (array/literal _ 42)))]
    (and (get flags left)
      (get flags right)
      (ref/same (get numbers left) (get numbers right)))))
```

Arguments evaluate once in caller order.
For example, `(lambda [a b] (new Pair {right b left a}))` still evaluates the argument for `a` first.
Go to definition on a field label or shorthand to find the declaration.
An explicit value name leads to its lambda parameter.

Default expressions run at each call.
Two calls omitting an array field get independent arrays.
For a named optional field, the lambda takes the payload and the constructor wraps it in `Some` once.
A positional argument supplies the stored option.
An omitted optional field supplies `None` and gives no type information.

```dx
(import std/option :as o)

(struct (Entry A) [(visits i32/T :default 0) (value A) (previous (o/T A) :optional)])

(test "one constructor omits a counter and a previous value"
  (let/* [
    (fresh (lambda [value] (new Entry {:value})))
    (number (fresh 42))
    (flag (apply fresh true))]
    (and (= (get number visits) 0)
      (= (get number value) 42)
      (get flag value)
      (match (get flag previous) ((None) true) (_ false)))))
```

Constructor inputs can determine type arguments through arrays, nested nominal types, function signatures and aliases.
Here the element type of each array determines `A` for that call.

```dx
(type/alias (Items X) (array/T X))
(struct (Batch A) [(items (Items A))])

(test "a constructor infers its type from a nested element"
  (let/* [
    (batch (lambda [items] (new Batch {:items})))
    (numbers (batch (array/literal _ 42)))
    (flags (apply batch (array/literal _ true)))]
    (and (= (array/get (get numbers items) 0) 42)
      (array/get (get flags items) 0))))
```

All occurrences of a parameter within one call must agree.
An empty `(array/literal _)` needs its own element type or context from that call.
A previous call cannot supply it.
An alias such as `(type/alias (Fixed X) (array/T i32/T))` discards `X`, so a field of type `(Fixed A)` alone cannot determine `A`.
An associated type alone also cannot determine its receiver.

A generic alias can name the record or enum in the lambda body.
The compiler checks each call against the alias’s type parameters.
For example, fixing the error type makes `Ok` sufficient to infer the rest of a result.

```dx
(import std/result :as r)

(type/alias (Reply Value) (r/T Value text/T))

(test "a constructor alias fixes the error type"
  (let ok (lambda [value] (variant Reply Ok value))
    (and (= (r/value-or (ok 42) 0) 42)
      (r/value-or (apply ok true) false))))
```

An alias may reorder or repeat arguments.
The resulting value still has the underlying nominal type, and an alias cannot expose an opaque constructor.
Every alias parameter must be inferable from the inputs and the expected result.
For example, `(type/alias (Unused Value Tag) (Reply Value))` leaves `Tag` undetermined even when the full result is known.

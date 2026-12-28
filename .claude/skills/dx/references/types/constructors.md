# Constructor functions and dispatch

[Documentation](../../../../../docs/index.md) · [Types, patterns and polymorphism](../types.md) · [Glossary](../../../../../docs/glossary.md)

Write `(variant/fn Owner Case)` to get a function that accepts the payloads in order and returns the enum.
A case with no payload gives a zero-argument function.
Use `variant` for a value and `variant/fn` for a callback.

For a case with [checked callback payloads](../language/stored-callbacks.md), apply the constructor immediately, bind it to a local name or pass it to a matching helper parameter.
The helper must enforce at least the restrictions of each checked slot.
A plain arrow type loses those requirements.
A local alias keeps the declared requirements at every specialization, including calls through `apply`.

```dx
(import std/array)
(import std/option :as o)

(test "map wraps every value in Some"
  (let items (array/map (array/literal _ 41 42) (variant/fn o/T Some))
    (match (array/get items 1) ((Some 42) true) (_ false))))
```

Here `array/map` supplies the callback input type.
To fix one signature at the binding, supply the complete owner as in `(variant/fn (o/T i32/T) Some)`.
A callback with a known enum result can use `(variant/fn _ Some)`.
Generic aliases and partially specified owners work too.
See [std/csv](../../../../../std/csv.dx) for `result/map-error` with a typed error constructor.
The compiler shares the generated function body across uses of the same case and concrete enum type.

An unannotated local binding of `(variant/fn Owner Case)` can specialize at each use when `Owner` names a generic enum or generic alias.
A direct call, `apply`, or a receiving callback signature can supply the types.
The expected result can even supply a parameter missing from the payload, as for `None`.
With no evidence, the diagnostic points to the owner at the binding.

```dx
(import std/option :as o)

(test "one case reference wraps a number and a flag"
  (let/* [
    (wrap (variant/fn o/T Some))
    (number (wrap 42))
    (flag (apply wrap true))]
    (and (= (o/value-or number 0) 42)
      (o/value-or flag false))))
```

To keep the error type fixed while varying the success type, write an underscore for the success type.

```dx
(import std/result :as r)

(test "one success constructor keeps text errors"
  (let ok (variant/fn (r/T _ text/T) Ok)
    (and (= (r/value-or (ok 42) 0) 42)
      (r/value-or (apply ok true) false))))
```

Each underscore introduces an independent type parameter, even inside a nested type.
If a call leaves one unresolved, the diagnostic points to that underscore.
Written types come from the enclosing scope.
For example, inside a function generic over `E`, the binding for `(variant/fn (r/T _ E) Ok)` has type `(-> T0 (r/T T0 E))`.

Direct calls need no closure.
When passed as a value, each binding has its own function object per concrete signature.
An alias of the binding shares that object.
Writing a second `variant/fn` expression creates a separate value, even for the same case and signature.

Calling a constructor immediately with `apply` uses the same type inference and emits the same construction as `variant`.
No closure is allocated for the constructor.
Supply one positional argument per payload.
The arguments run once in written order.
An expected enum or a sibling branch can supply the owner for `_`.

```dx
(import std/option :as o)

(test "a payload and an empty case share the inferred option type"
  (let item (if true
    (apply (variant/fn _ Some) 42)
    (apply (variant/fn o/T None)))
    (= (o/value-or item 0) 42)))
```

## Constructor aliases

A generic alias that resolves to a generic record or enum can supply fixed types and leave others for inference.
When the operands or surrounding expression determine all the alias parameters, use the bare name.
Both constructors below infer `i32/T`.

```dx
(import std/result :as r)
(import std/pair :as p)

(type/alias (Reply A) (r/T A text/T))
(type/alias (Entry A) (p/T text/T A))

(fn answer [] (Reply i32/T)
  (let entry (new Entry "count" 42)
    (variant Reply Ok (get entry second))))
```

To provide some types explicitly, write one slot per alias parameter in declaration order.
For an alias `Swapped A B` of `(p/T B A)`, write `(new (Swapped _ bool/T) true 42)`.
A bare name requests inference only in constructor position.
A parameter or result annotation still needs a fully applied type such as `(Reply i32/T)`.
An empty application like `(Reply)` is an arity error.

The alias may reorder, nest or repeat its parameters.
For example, `(type/alias (Both A) (p/T A A))` requires both fields to have the same type.
The first field can supply a type for the second or vice versa.
An unresolved type points to the written underscore or, for a bare constructor, the name as spelled in the caller.
An alias preserves the original record or enum’s visibility.
See [alias constructor tests](../../../../../tests/alias-constructors.test.dx).

## Match dispatch

A match evaluates its subject once.
The [Wasm emitter](../../../../../compiler/emit.dx) can turn an unguarded set of i32 literals followed by a wildcard into a single `br_table`.
It subtracts the smallest label and routes gaps and outlying values to the wildcard.
Labels can appear in any order and several alternatives can share a body.
For example, `(match n ((:or 2 -2 1) 10) (0 20) (_ 30))` returns 30 for the gap at −1.

A sequence of literals starting at zero can branch directly to surrounding blocks when every arm, including the wildcard, leaves with `()` or the same i32 constant.
The table uses the existing block labels, so it can exceed the usual 256-entry limit without nesting a new block for each arm.
The [block tests](../../../../../tests/standalone/block.test.dx) check selector effects and outer and inner exits.

A flat enum match can dispatch on the tag when at least three named arms bind or ignore their payloads.
Only the selected arm reads its fields.
Guards, nested payload tests and sparse labels keep ordered checks.

The emitter can skip impossible lengths for a run of at least twelve unguarded text literals, including alternatives within a single `:or`.
It compares one shared UTF-16 length directly and can use a `br_table` for several lengths.
The table uses exact lengths up to 31 or the low five bits if any literal is longer.
Matching lengths still require exact comparisons in source order.
A guard or binding ends the run.
See the [executable pattern tests](../../../../../tests/standalone/pattern.test.dx).

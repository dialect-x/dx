# Array patterns and parameterized enums

[Documentation](../../../../../docs/index.md) · [Types, patterns and polymorphism](../types.md) · [Glossary](../../../../../docs/glossary.md)

Use `(:array)` for an empty array and `(:array first second)` for exactly two elements.
Brackets such as `[first second]` still match a pair.
The subject must have type `(array/T A)`.
Its expression runs once.
Each arm checks the length before reading any elements.
A final `:rest` ignores zero or more elements without allocating a slice.
Write it once at the end.
For example, `(:array first :rest)` matches every nonempty array and `(:array :rest)` matches every array, including an empty one.

In the self-hosted compiler, write `(:array first :rest tail)` to bind the remaining elements as an array of the same type.
The suffix can be empty.
The guard and body share one shallow copy, so writing a slot in `tail` leaves the original slot unchanged.
Referenced elements still have the same identity.
Use `(:array :rest all)` to copy the entire subject or `:rest _` to ignore the suffix without copying it.
For a range with computed bounds, use [`array/slice`](../standard-library/arrays.md).

The checker combines length and element coverage.
These two arms cover every length, so a trailing wildcard would be unreachable.
The [hello command](../../../../../examples/hello.dx) uses the same pattern.

```dx
(fn (first-or A) [(items (array/T A)) (fallback A)] A
  (match items
    ((:array) fallback)
    ((:array first :rest) first)))

(test "the prefix can have an empty remainder"
  (and (= (first-or (array/literal _) 42) 42)
    (= (first-or (array/literal _ 42) 0) 42)
    (= (first-or (array/literal _ 42 7) 0) 42)))
```

An exact arm can precede a more general prefix.
Put a wildcard last when lengths or element values remain uncovered.

```dx
(fn score [(args (array/T text/T))] i32/T
  (match args
    ((:array) 0)
    ((:array (:or "list" "show")) 1)
    ((:array "list" :rest) 3)
    ((:array "open" path) :when (> (text/code-unit-length path) 0) 2)
    (_ -1)))

(test "a command pattern checks arity and content"
  (and (= (score (array/literal _)) 0)
    (= (score (array/literal _ "show")) 1)
    (= (score (array/literal _ "list")) 1)
    (= (score (array/literal _ "list" "extra")) 3)
    (= (score (array/literal _ "open" "file.dx")) 2)
    (= (score (array/literal _ "open" "")) -1)
    (= (score (array/literal _ "show" "extra")) -1)))
```

Elements can use the same nested patterns as enum payloads.
For example, `(Some (:array x))` extracts the only item in a present array.
Use `(:as (:array x) xs)` to keep the array itself.
A guard can mutate an array.
A successful guard keeps the bindings it saw, while a failed guard lets later arms inspect the updated elements.
See [copy](../../../../../tests/fixtures/cli/copy.dx) and [cat](../../../../../tests/fixtures/cli/cat.dx) for command argument handling.

## Byte patterns

Match a `byte-array/T` or `immutable-byte-array/T` buffer with `(:bytes)` for empty, `(:bytes a b)` for exactly two bytes or `(:bytes a b :rest)` for at least two.
A trailing `:rest` ignores the remainder without copying it.
For mutable buffers the self-hosted compiler also accepts `(:bytes tag :rest payload)`, where `tag` is an `i32/T` and `payload` is a fresh `byte-array/T`.
The length check precedes the reads, so a short buffer safely falls through.
Use [array patterns](patterns.md) for an `(array/T i32/T)`.

Each bound byte is an unsigned value represented as `i32/T`.
Literal patterns and both endpoints of a `:range` must be integers from 0 through 255.
The checker uses that range when checking coverage.
For example, these arms cover every possible buffer.

```dx
(fn leading-byte [(data byte-array/T)] i32/T
  (match data
    ((:bytes) -1)
    ((:bytes (:range 0 127) :rest) 0)
    ((:bytes (:as (:range 128 255) high) :rest) high)))

(test "byte patterns read the high bit without sign extension"
  (and (= (leading-byte (byte-array/literal)) -1)
    (= (leading-byte (byte-array/literal 127 255)) 0)
    (= (leading-byte (byte-array/literal 128)) 128)
    (= (leading-byte (byte-array/literal 255 0)) 255)))
```

The [Wasm reader](../wasm-reader.md) uses a fixed eight-byte prefix to recognize a valid header.
The [WebSocket reader](../../../../../std/websocket.dx) uses `(:bytes _ _ (:range 128 255) :rest)` to reject an invalid high bit as soon as the third byte arrives.

## Raw 16-bit patterns

Use `(:u16 ...)` with `u16-array/T` or `immutable-u16-array/T`.
Each slot binds an unsigned `i32/T` from 0 through 65535.
Literal and range patterns use the same bounds.
A raw pattern cannot match a `text/T` subject directly.

Both packed widths support exact lengths, bare `:rest` and `:rest _`.
Only a mutable subject supports a named suffix, which receives an independent copy before the guard runs.

```dx
(fn high-bit [] bool/T
  (match (immutable-u16-array/literal 65535 32768 1)
    ((:u16 65535 next :rest) (= next 32768))
    (_ false)))
```

## Parameterized enums

Declare type parameters on the enum name.
Apply the name to concrete types anywhere a type annotation or constructor owner is accepted.

```lisp
(enum (Option T) (None) (Some T))
(enum (List T) (End) (Link T (List T)))
(fn someInt [(n i32/T)] (Option i32/T) (variant (Option i32/T) Some n))
```

Each application has a distinct source type.
Matching a value of type `(Option i32/T)` binds an i32 in the `Some` arm.
Arity and payload annotations are checked even for unused declarations.
The compiler emits one concrete enum definition per referenced specialization.
Recursive declarations can reuse or permute their parameters.
A recursive cycle that wraps a circulating parameter in another type is rejected because it would require unbounded specialization.

When a result or parameter fixes a generic constructor’s type arguments, write the owner directly, as in `(variant option/T None)` or `(new pair/T first second)`.
In a local initializer, `(variant option/T Some 42)` and `(new pair/T 42 true)` infer their type arguments from the operands.
Supply explicit type arguments when a parameter remains unknown, as in `(variant (option/T i32/T) None)`.

For a mix of fixed and inferred types, use [partial type arguments](generic.md#partial-type-arguments) on the record or enum name.
With `std/pair` imported as `p` and `std/result` as `r`, these expressions each infer `i32/T` for the first slot.

```dx
(new (p/T _ bool/T) 42 true)
(variant (r/T _ text/T) Ok 42)
```

The expected type can supply a missing slot even when the selected variant or an omitted optional field provides no value for it.
Branches with the same nominal type share evidence.
Written slots must agree across branches, including slots that have no effect on the stored fields.
See [constructor tests](../../../../../tests/partial-constructors.test.dx).

## Inferring the enum name

Use `(variant _ Case payload ...)` when the expected type identifies the enum.
A declared return type, a typed parameter or a sibling branch can supply it.
In this example the first branch supplies the payload type and the second supplies the enum name.

```dx
(import std/option :as o)

(test "the first branch supplies the item type"
  (let v (if true (variant _ Some 42) (variant o/T None))
    (= (o/value-or v 0) 42)))
```

When the body returns the local directly, the standalone checker can use the enclosing return type.
For example, a function returning `(o/T i32/T)` can use `(let v (variant _ None) v)`.

If the body uses the local in another expression, keep the enum name in the initializer as in `(let v (variant o/T Some 42) (o/value-or v 0))`.
A case name alone cannot select an enum.
In `(variant (r/T _ text/T) Ok 42)`, the hole requests only the missing type argument.
A whole-owner hole can also receive the result context from `try/result`.
Opaque enums still restrict construction to their defining module.

Source diagnostics point to the case name for unknown cases and arity errors, including nested patterns.
When a constructor argument has the wrong type, the error points to the offending argument.
An unresolved enum name points to the written `_`.

# Access, mutation and field defaults

[Documentation](../../../../../docs/index.md) · [Types, patterns and polymorphism](../types.md) · [Glossary](../../../../../docs/glossary.md)

Use `(let [key value] entry body)` when `entry` is a `(pair/T K V)` from `std/pair`.
The first name has type `K` and the second has type `V`.
A lambda in the body can capture either.
The initializer runs once, even for `[_ _]`.
Names must be distinct except for `_`, which discards the corresponding field.

Use a typed pair pattern in a named function to unpack an argument at entry.
For example, `(fn (first A B) [([item _] (pair/T A B))] A item)` infers both type arguments when called with a pair.
Each pattern takes one Wasm parameter.
Patterns support nesting and closure capture, and binder names must be distinct across the whole parameter list.

A lambda can bind a pair parameter directly.
In `(iter/map (iter/zip left right) (lambda [[a b]] (+ a b)))`, the iterator supplies the pair type.
For a standalone lambda, write `(lambda [([a b] (pair/T i32/T i32/T))] (+ a b))`.
Each bracketed pair binds two fields from a single `pair/T` argument.
Nest patterns for nested pairs, use `_` to discard a field and use each other name only once across the parameter list.
Inner lambdas can capture the fields.
As in a `let` binder, the reader reserves the head `list` for the bracketed pattern.

Fields are immutable by default.
Declare a mutable field as `(mut name type)`.
A write `(set obj name value)` checks the receiver and field type, updates the existing object and returns unit.
All aliases see the update.
A write to an immutable field points to the field label and names the record.
An unknown label in `get`, `set`, named construction, record updates or field patterns reports the label’s file, line and column together with the record type.
This includes field binders in function parameters and nested enum patterns.

```lisp
(struct Counter [(mut value i32/T)])
(fn advance [(c Counter) (limit i32/T)] unit/T
  (while (< (get c value) limit)
    (set c value (+ (get c value) 1))))
```

`(do first ... last)` evaluates forms once in order and returns the final value.
Both `(do)` and `()` produce the single unit value.
`(while condition body)` checks the bool condition before each iteration and requires a unit body.
The loop returns unit.
Within its body, `(break)` exits and `(continue)` transfers control to the condition.
These forms can occupy a value-producing conditional or match arm.
A nested loop’s body takes precedence, while its condition can still branch to the enclosing loop.
A lambda starts a fresh scope.
The Wasm calling convention represents unit with i32 zero.

The source types i32 and bool are distinct.
Both use an i32 at the Wasm function boundary.

A private record uses the same field syntax as a public record.
For example, the helper below accepts a private record.

```lisp
(struct/private State [(value i32/T)])
(fn/private read [(state State)] i32/T (get state value))
(fn answer [] i32/T (read (new State 42)))
```

The name belongs to its source file, including in closures and explicit generic applications.
Other files can declare their own `State`.
Public function parameters and results, record fields, enum payloads and trait methods cannot expose the private type, even inside a type argument.
A generic type parameter named `State` shadows the record in annotations.
The operand of `new` names a nominal record constructor.
See the [visibility checks](../../../../../compiler/diagnostic.test.dx).

Public, private and opaque records can declare type parameters.
A private generic record has a distinct identity in each declaring module.
An opaque generic record exposes its name and type parameters to clients, and its defining module controls construction, reads and writes for every specialization.
For example, `(struct (Box T) [(mut value T)])` declares a mutable field whose type is fixed by the constructor application, as in `(new (Box i32/T) 42)`.
A generic function taking `(Box T)` can infer `T` from its argument.
Each specialization has a concrete WasmGC field layout.
Recursive applications must pass the growth check shared with enums.

Use `(struct/opaque Counter [(mut value i32/T)])` for a public type with a module-private representation.
The defining module can expose a factory, readers and updates.
If the module path is `devices/counter`, clients use `counter/Counter` in function signatures, collections and fields.
Construction and field access check the module where the calling function or closure was defined.
This also applies to specialized generic bodies.
Opaque fields may contain a `struct/private` or `enum/private`.

## Field shorthand

Use `:field` inside the field braces of `new` or `with` when the value has the same name as the field.
For example, `(new Job {:item retries 2})` expands to `(new Job {item item retries 2})`.
A contextual constructor can use `(new {:item})`.
In a copy, `(with job {:item})` replaces just the item.
See the [option declarations](../../../../../std/argument.dx) and [executable cases](../../../../../tests/fields.test.dx).

The value follows ordinary name lookup, including shadowing and closure capture.
Shorthand can mix with explicit fields in any order.
Each supplied field counts once for duplicate checking.
A missing field and an unbound name both point to the original keyword.
Supply an explicit value as `item expression`, without a leading colon.

In a record pattern, `:field` binds a local with the field's name.
For example, `(let {:x y height} point (+ x height))` binds `x` and `height`.
This also works in `let/*`, typed parameters, contextual lambdas and match arms.
A shorthand binds the current field value.
It imposes no condition on that value, so `((Some {:id visible true}) id)` tests only `visible`.
Duplicate fields and duplicate bindings are checked just as for explicit names.

Record pattern shorthand is interpreted during pattern checking.
The reader leaves ordinary maps intact.
In a pair, write `[x y]` to bind by position.
To unpack records nested in a pair, use `[{:x} {:y}]`.
See [field tests](../../../../../tests/fields.test.dx) and the [report printer](../../../../../tools/test-report.dx).

## Packed fields

Use `:packed 8` or `:packed 16` on an `i32/T` field to store its low byte or low 16 bits.
Construction, defaults, `set` and replacements in `with` truncate to that width.
A read or destructuring binding produces a zero-extended `i32/T`.
Use `i32/sign-extend-8` or `i32/sign-extend-16` to interpret those bits as signed.

```dx
(struct Header [(mut flags i32/T :packed 8 :default 0) (offset i32/T :packed 16)])

(fn signed-offset [(header Header)] i32/T
  (i32/sign-extend-16 (get header offset)))
```

Put the width before `:default`.
When a width or field type is invalid, the compiler points to `:packed` in the defining file.
Repeating the marker points to the second occurrence.
These checks also run for unused generic records.
An alias for `i32/T` works.
A generic record may have packed fields whose types are known at declaration time.
An unconstrained type parameter cannot be packed.
See [field tests](../../../../../tests/fields.test.dx).

A pattern on a packed field checks only the values that can be stored.
The bounds are 0 through 255 for `:packed 8` and 0 through 65535 for `:packed 16`.
These bounds apply to literals, ranges and alternatives, including nested record patterns.
The compiler rejects a pattern outside the field’s range.
An extracted binding still has type `i32/T`.

```dx
(struct Status [(code i32/T :packed 8)])

(fn classify [(status Status)] i32/T
  (match status
    ({code 0} 0)
    ({code (:as (:range 1 254) n)} (+ n 255))
    ({code 255} -1)))

(test "three arms cover every stored code"
  (and (= (classify (new Status 256)) 0)
    (= (classify (new Status 254)) 509)
    (= (classify (new Status -1)) -1)))
```

If a guard mutates a field and falls through, later arms see the updated value within the same storage range.
A separate `match` on a local or a `get` expression checks the full `i32/T` range.

## Field defaults

```dx
(struct (Job A) [(mut retries i32/T :default 3) (item A) (active bool/T :default true)])

(fn schedule [] (Job text/T)
  (new {item "index"}))
```

The constructor fills in three retries and an active job.
Write `(new Job {item "index" retries 0})` to override the retry count.
Use `(new Config {})` when every field has a default.
The positional form still takes all fields in declaration order.
Supplied expressions run once in written order.

A default may appear before a required field.
Scalar defaults require concrete types.
For an array field such as `(items (array/T A) :default (array/literal _))`, each named construction that omits the field creates a fresh array.
A `with` update retains the existing array unless you replace it.
For a recursive field such as `(next (Nullable Link) :default (ref/null _))`, omission ends the chain.
Use `(new Link {})` if all the other fields also have defaults.
The compiler checks [defaults](../language/arguments.md#parameter-defaults) at declaration time, even for unused records in imported modules.
Each instance has its own mutable fields.
See the [executable cases](../../../../../tests/fields.test.dx) and [positional option builder](../../../../../std/argument.dx).

Use `(variant _ Case)` for a case without a payload.
The field type determines the enum, even through an alias or a later declaration.
A generic default needs its type arguments from supplied fields, the expected result or explicit arguments.

```dx
(struct Config [(mode Mode :default (variant _ Quick))])
(enum Mode (Full) (Quick))

(test "omitting mode selects Quick"
  (match (get (new Config {}) mode)
    ((Quick) true)
    ((Full) false)))
```

Constructor access for the default is checked in the record’s namespace.
Other namespaces can omit the field without gaining permission to construct an opaque case.
A `with` update keeps the current value unless it supplies a replacement.
See the [enum default tests](../../../../../tests/enum-defaults.test.dx).

## Optional fields

Use `:optional` on a field of type `(option/T A)` when omission matters.
An alias for that type works too.
The compiler checks the declaration even if the record is never constructed.

```dx
(import std/option)

(struct (Entry A) [(key text/T) (mut value (option/T A) :optional)])

(fn missing [] (Entry i32/T) (new {key "jobs"}))

(fn present [(value i32/T)] (Entry i32/T)
  (new Entry {key "jobs" :value}))
```

Named construction checks each supplied expression against the payload type.
It wraps the result in `Some` once, so an explicit `None` for a nested option becomes `Some None`.
Omission supplies the outer `None`.
A generic parameter that occurs only in an omitted field needs another source of type information, such as the result annotation on `missing`.

Positional constructors, copies and setters use the stored option.
Write `(with entry {value (variant option/T None)})` to clear a value in a copy.
An unmentioned field in a copy keeps its current value.
See [optional field tests](../../../../../tests/optional-fields.test.dx).

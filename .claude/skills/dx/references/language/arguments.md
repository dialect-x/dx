# Labels, defaults and optional parameters

[Documentation](../../../../../docs/index.md) · [Language and host effects](../language.md) · [Glossary](../../../../../docs/glossary.md)

At a direct call to a dX function, write a keyword before a value to check the name of that parameter.
This is useful for adjacent values of the same type.

```dx
(fn clamp [(x i32/T) (low i32/T) (high i32/T)] i32/T
  (if (< x low) low (if (> x high) high x)))

(fn answer [] i32/T (clamp 50 :high 42 :low 0))
```

Start with positional arguments, then supply labels in any order.
Each expression runs once in written order until an early exit.
The compiler passes the results in declaration order.
A positional value following a label fills the immediately following parameter, which must exist and still be unfilled.
For clarity, keep using labels once you change order.

Supply every required argument exactly once.
Omitted parameters marked `:optional` or `:default` receive their declared omission behavior.
An unknown or repeated label points to the offending keyword.
A type mismatch points to the value and names the written label.
Positional values keep their one-based parameter position, including skipped parameters.
A labeled call missing a required argument names the missing parameter and points to the first label that skipped it, or to the callee if the argument list ended early.
Renaming a parameter requires updating callers that use its label.

Both inferred and explicitly specialized calls support labels across imports.
Discarded and destructured parameters, host imports, built-in instructions and calls through function values use positional arguments.
A discard has no `:_` label.
Labels have no runtime representation.

## Parameter defaults

Declare a trailing parameter as `(name type :default value)` on `fn` or `fn/private`.
All parameters following it must use `:default` or `:optional`.

```dx
(fn clamp [(x i32/T) (low i32/T :default 0) (high i32/T :default 100)] i32/T
  (if (< x low) low (if (> x high) high x)))

(fn answer [] i32/T (clamp 50 :high 42))
```

Here `(clamp 50 :high 42)` is equivalent to `(clamp 50 0 42)`.
Calling `(clamp 50)` uses both defaults.
Arguments supplied by the caller keep their source order and run exactly once.
Passing `:high 42 :low 1` sets both bounds.

The compiler checks every default at its declaration, including in unused and generic functions.
Scalar defaults require a concrete type or a concrete alias.
Use i32 numbers, booleans, text, `()` or an explicit `i64/literal`, `f32/literal`, `f64/literal` or `v128/literal` form.
Use a signed decimal or unsigned hexadecimal string for i64, a decimal string for f32, a decimal number for f64 and sixteen bytes for v128.

A parameter or field default resolves [import aliases](../../../../../tests/standalone/literal.test.dx) in the namespace that declares it.
For example, after `(import std/i64 :as w)`, a parameter can use `(n w/T :default (w/literal "7"))`.
A caller may bind `w` to a different namespace without changing that value.

```dx
(fn/private sample [(value f32/T :default (f32/literal "-0"))] i32/T
  (i32/reinterpret-f32 value))

(test "an omitted float preserves the sign of zero"
  (and (= (sample) -2147483648)
    (= (sample :value (f32/literal "0")) 0)))
```

See [numeric defaults](../../../../../tests/numeric-default.test.dx) for record fields and generic functions.
A function may have generic parameters elsewhere.
A default cannot refer to another parameter or execute an expression.

Use `(variant _ Case)` for an enum case without a payload.
The parameter type identifies the enum, including through aliases.
The compiler checks constructor access in the namespace that declares the function.
A caller can omit an opaque default even when it cannot construct the case itself.

```dx
(enum Mode (Quick) (Full))
(type/alias Choice Mode)

(fn limit [(mode Choice :default (variant _ Quick))] i32/T
  (match mode ((Quick) 10) ((Full) 100)))

(test "choose a limit"
  (and (= (limit) 10)
    (= (limit :mode (variant _ Full)) 100)))
```

A generic case default supplies no type arguments.
The compiler needs those from other arguments, the expected result or explicit type arguments.
See the [enum default tests](../../../../../tests/enum-defaults.test.dx).

Use `(array/literal _)` to allocate a fresh empty array on every omission.
The parameter type must be an array or an alias for one.
Its element type can be generic.
In this example, `(for-item 42)` gets the element type from the seed.

```dx
(fn (for-item A) [(seed A) (values (array/T A) :default (array/literal _))] (array/T A)
  values)
```

An empty default supplies no evidence for `A`.
If other arguments and the expected result leave it unknown, supply the type explicitly.
Passing an array preserves its identity.
See the [array default tests](../../../../../tests/array-defaults.test.dx).

Use `(ref/null _)` for a [nullable reference](../types/nullable.md) or an alias of one.
The declared type supplies the reference type.
Omission and an explicit null have the same meaning here.

```dx
(fn size [(items (Nullable (array/T i32/T)) :default (ref/null _))] i32/T
  (match items (null 0) ((non-null xs) (array/length xs))))

(test "a null default leaves the array absent"
  (and (= (size) 0)
    (= (size (ref/null _)) 0)
    (= (size :items (ref/nullable (array/literal _ 2 4))) 2)))
```

Like an empty array, a null default supplies no evidence for a generic type argument.
See the [nullable default tests](../../../../../tests/nullable-defaults.test.dx).

The compiler inserts defaults at direct calls.
Imports and explicit generic calls work the same way.
Function values, callbacks and Wasm exports retain the full parameter list.
For example, `(let f clamp (f 50 0 42))` supplies all three values.

## Optional parameters

For an optional function, see [how to declare the callback’s effects](fields.md#optional-callback-parameters).

Use `:optional` when the function must distinguish omission from an explicit value.
Import `std/option` and declare the parameter as `(name (option/T Item) :optional)`.
A concrete or generic type alias works here too, including an alias imported from another module.
Names inside an alias keep their original meaning even if the function has a type parameter of the same name.

```dx
(import std/option :as o)
(import std/text)

(type/alias (Maybe A) (o/T A))

(fn (choose A) [(first A) (replacement (Maybe A) :optional)] A
  (o/value-or replacement first))

(test "omitted" (text/= (choose "abc") "abc"))
(test "empty" (text/= (choose "abc" :replacement "") ""))
```

A direct call supplies the item positionally or by label.
The compiler checks it against the item type and wraps it in `Some` once.
Omission supplies `None`.
Keep all required parameters before the first optional or defaulted parameter.
A function value or Wasm export still takes the full option argument.
See [parameter tests](../../../../../tests/parameters.test.dx).

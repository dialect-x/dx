# Methods as callbacks and static methods

[Documentation](../../../../../docs/index.md) · [Types, patterns and polymorphism](../types.md) · [Glossary](../../../../../docs/glossary.md)

With the self-hosted compiler, use `(method/ref Trait label Type)` to select an implementation without capturing a value.
For an instance method the callback takes the receiver first.
Write `_` for the implementation type when the first callback input is known.
For a static method it takes only the declared arguments, which can be empty.
Write `_` when the expected callback result or the result of an immediate application determines `Self`, including inside a wrapper like `(option/T Self)`.
Otherwise supply that type explicitly.

```lisp
(import std/array)
(import std/order)

(test "one comparator sorts and searches"
  (let/* [
    (compare (method/ref order/Ord compare _))
    (items (array/sorted-with (array/literal _ 5 2 8 5) compare))
    ([start end] (array/equal-range-with items 5 compare))]
    (and (= start 1) (= end 3))))
```

Here `array/sorted-with` supplies the element type, so `compare` has type `(-> i32/T i32/T order/T)`.
The first argument in `(apply (method/ref order/Ord min _) 17 42)` also determines the receiver.
An unused reference or a receiver that exits with `trap` supplies no such evidence.
Write `(method/ref order/Ord compare i32/T)` to fix the type explicitly.
The implementation type can also be a bounded type parameter.
The compiler resolves inherited methods, defaults and associated types as it does for direct calls.
A generic method can specialize from an expected callback signature, from a later use of a local binding or from immediate `apply` arguments.
Each binding and its aliases share one specialization.
See the [method reference tests](../../../../../tests/fixtures/method-reference.dx) for static factories and cursors.

For example, `option/value-or-else` needs a fallback of type `(-> i32/T)` when the option contains integers.
That result selects the integer implementation of `default/T` even though the factory has no inputs.

```lisp
(import std/default)
(import std/option)

(test "an option supplies the expected result of a default factory"
  (let missing (variant (option/T i32/T) None)
    (= (option/value-or-else missing (method/ref default/T value _)) 0)))
```

A static factory never takes its implementation type from the first argument.
Even if only one implementation is visible, a reference without a result hint needs a written type such as `(method/ref default/T value i32/T)`.

## Explicit method type arguments

If an argument or a result leaves a method parameter unknown, put the type arguments after the name in parentheses.
The [order example](../../../../../docs/guide/method-effects.md) calls `(method/static Order (prepare i32/T text/T) A count)`.
The trait declares `(prepare Item Error)`, so the returned callback produces an integer on success and text on failure.
The type `A` selects the implementation separately.

Use the same grouping in `method`, `method/static`, `method/ref` and `method/bind`.
Supply one complete type per method parameter in declaration order.
The type names come from the caller and must satisfy the trait's bounds.
A receiver written as `_` can still be inferred.
Leave the name bare to infer the method arguments as well.

## Binding an instance method

With the self-hosted compiler, use `(method/bind Trait label receiver)` to pass an instance method as a callback.
The expression evaluates the receiver once, even if the callback is never called.
The callback takes the remaining arguments in declaration order.

```lisp
(import std/array)
(import std/equal)

(fn matches [(target i32/T) (items (array/T i32/T))] (array/T bool/T)
  (array/map items (method/bind equal/Eq equal target)))
```

Here the callback has type `(-> i32/T bool/T)`.
Binding a method with only a receiver produces a zero-argument callback.
For example, `(method/bind iter/Cursor next cursor)` advances the same cursor on successive calls.
The method label links to its original declaration and `dx type` shows the callback signature at the binding site.

The receiver fixes the associated types.
When you apply a bound method immediately, the compiler infers the method’s type arguments from the supplied arguments and expected result.
It evaluates the receiver first and the arguments from left to right.
It emits the same direct call as `method` without allocating a callback.

```lisp
(trait Choose ((choose A) [Self A A] A))
(fn (pick A) [(first bool/T) (a A) (b A)] A (if first a b))
(impl Choose bool/T (choose pick))

(fn answer [] i32/T
  (apply (method/bind Choose choose false) 0 42))
```

Here `choose` has callback type `(-> i32/T i32/T i32/T)` and `answer` returns 42.
For a stored callback, a later call or an expected callback type can supply the missing type information.
For example, `(let pick-one (method/bind Choose choose false) (pick-one 0 42))` chooses the same integer specialization.
The receiver still runs once at the original binding.
The local and its aliases share a single signature, so calling `pick-one` with two booleans later in that scope is an error.
If the uses leave a type parameter open, supply an annotation such as `(pick-one (-> i32/T i32/T i32/T))` in the binding.
See the [bound method tests](../../../../../tests/fixtures/bound-method.dx).

Use `method/static` for static methods.

## Static trait methods

Use a static method to construct a value when the caller knows the destination type.
Put `:static` after the result type.
In `(method/static Trait label Type arg ...)`, the type selects the implementation at compile time.
The remaining arguments match the declared parameters.
A method with an empty parameter list needs only the type after its label.

```dx
(trait Make
  (make [i32/T] Self :static)
  (zero [] Self :static :default zero)
  (read [Self] i32/T))

(fn (zero (A Make)) [] A
  (method/static Make make A 0))

(struct Counter [(count i32/T)])
(fn counter [(n i32/T)] Counter (new Counter n))
(fn count [(c Counter)] i32/T (get c count))
(impl Make Counter (make counter) (read count))

(test "construct before calling a receiver method"
  (and
    (= (method Make read (method/static Make make Counter 42)) 42)
    (= (method Make read (method/static Make zero Counter)) 0)))
```

A bounded type parameter can select an implementation, as in `zero`.
Static methods share implementation checks, inherited methods, generic specialization and defaults with receiver methods.
For a returned callback, the [effect checker](../../../../../docs/spec/row-polymorphism.md#static-method-effects) follows the concrete implementation when the method type arguments and inputs are known data.
Constructing the callback and invoking it can require different host permissions.
A static method can mention `Self` inside a result such as `(result/T Self Error)`.
The explicit type adds no runtime operand.
In either form below the expected result selects the implementation for `i32/T`.
All occurrences of `Self` must agree and a static method’s first argument supplies no receiver information.

```lisp
(import std/json)
(import std/result)

(fn parse-number [(input text/T)] (result/T i32/T json/ReadError)
  (json/read-with input (method/ref json/Decode decode _)))

(fn decode-number [(value json/T)] (result/T i32/T json/DecodeError)
  (method/static json/Decode decode _ value))
```

Use `method` for receiver calls and `method/static` for static calls.
A packed object or view requires receiver methods throughout its parent traits.

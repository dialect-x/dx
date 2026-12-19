# Choosing callbacks and inferring results

[Documentation](../../../../../docs/index.md) · [Types, patterns and polymorphism](../types.md) · [Glossary](../../../../../docs/glossary.md)

An annotated lambda can supply input types to another arm of an `if`, `match` or `select`.
Either arm can come first.
Here the second lambda supplies `i32/T` for `x` in the first lambda.
Both capture `offset` from the enclosing function.

```dx
(fn adjust [(add bool/T) (offset i32/T)] i32/T
  (let step (if add
    (lambda [x] (+ x offset))
    (lambda [(x i32/T)] (- x offset)))
    (step 41)))

(test "a later arm supplies the parameter type"
  (and (= (adjust true 1) 42) (= (adjust false 2) 39)))
```

Sibling callbacks can also supply each other’s array element type.
One arm can provide the input type while the other uses that input to build an array.

```dx
(fn size [(skip bool/T)] i32/T
  (let collect (if skip
    (lambda [(n i32/T)] (array/literal _))
    (lambda [n] (array/literal _ n)))
    (array/length (collect 42))))

(test "the two arms determine one callback signature"
  (and (= (size true) 0) (= (size false) 1)))
```

A named function or a local closure can also supply a sibling’s signature.
The checker uses the binding visible at the reference, including a captured local that shadows a global.
A known result can provide the input type for a returned lambda.
A generic function reference can specialize against a known sibling.
Two unspecialized identity functions alone leave the type ambiguous.

```dx
(fn increment [(x i32/T)] i32/T (+ x 1))

(fn change [(increase bool/T)] i32/T
  (let step (if increase increment (lambda [x] (- x 1)))
    (step 41)))

(test "a named function supplies the other arm’s input"
  (and (= (change true) 42) (= (change false) 40)))
```

Annotations combine by position across branches and across elements of an inferred array.
For example, `[(x i32/T) y]` and `[n (enabled bool/T)]` establish the inputs `i32/T` and `bool/T` for both lambdas.
Explicit annotations must agree.
If no sibling or enclosing signature determines a parameter type, annotate it.

A generic parameter such as `(-> T U)` can supply a lambda’s input before its result is known.
Here `41` determines `T` in both arms, and their comparisons determine `U`.
The same inference works when the value argument comes first.

```dx
(fn (invoke T U) [(step (-> T U)) (value T)] U
  (step value))

(fn check-limit [(above bool/T) (limit i32/T)] bool/T
  (let answer (invoke
    (if above (lambda [n] (> n limit)) (lambda [n] (< n limit)))
    41)
    answer))

(test "both callbacks infer an integer input and boolean result"
  (and (check-limit true 40) (check-limit false 42)))
```

The same rule applies to `match`, `select` and the final expression in `let`, `let/*` and `do`.
Each lambda keeps its own captures.
The arms must agree on one function type.
When a callback returns `(r/T A E)`, an `Ok` in one arm can determine `A` and an `Err` in another can determine `E`.
A sibling argument or constructor field can also supply a missing type.

When match arms construct different variants of the same generic enum, a seed of type `A` can determine the input of a callback of type `(-> A B)`.
Its result can in turn determine the input of `(-> B C)`, even when that arm comes first.
If the callbacks depend on each other without a known input, annotate a parameter to break the cycle.

The standalone checker can also infer the input of `(next (lambda [x] x))` from `(variant Step Seed 42)` in the other arm of an `if`.
Here `next` takes a function of type `(-> A B)` and returns `(Step A B)`.
The seed fixes `A` to `i32/T` and the lambda body supplies the same type for `B`.
This also works with `(choose flag a b)` when a generic function takes both alternatives as the same type `T`.
Either argument can supply the seed.

Naming the result with `(let g (next (lambda [x] x)) g)` preserves the same inference.
For both `let` and `let/*`, the result type also guides the initializer of a directly returned name with a partial annotation.
In `(let (g (Step _ _)) (next (lambda [x] x)) g)`, the seed still determines the input of `x`.
An explicit argument such as `bool/T` in `(Step bool/T _)` stays fixed and conflicts with an integer seed.
A later `{:g}` pattern binds a new `g`, while `{g other}` binds only `other`.
A generic function bound by name can still be called at another type before the body returns it.

To give the same partial type without introducing a binding, write `(as (Step _ _) (next (lambda [x] x)))`.
An enclosing type can fill holes in nested ascriptions.
For example, `(as (array/T bool/T) (as (array/T _) (array/literal _)))` gives the empty array a boolean element type.
Every written constraint still has to match the value.

An enclosing generic signature can leave some or all inputs unknown.
In this example, `increment` determines the open input of `twice`.
The lambda takes the same input and both choices must return that type.

```dx
(fn (twice A) [(step (-> A A))] (-> A A)
  (lambda [x] (step (step x))))

(fn increment [(x i32/T)] i32/T (+ x 1))

(test "a choice supplies the input of a generic callback"
  (let shift (twice (if false increment (lambda [x] (- x 1))))
    (= (shift 44) 42)))
```

For a parameter of type `(-> A bool/T B)`, a sibling annotation such as `[(x i32/T) flag]` supplies the first input while the enclosing signature supplies the second.
A later callback can also supply the type of an earlier callback in a composition.
The checker uses the actual bindings in each branch.
In this example, `base` supplies the integer input for `n`.
The selected function’s result supplies the integer input for `x`.
The argument expressions still run once in written order.

```dx
(fn (compose A B C) [(g (-> B C)) (f (-> A B))] (-> A C)
  (lambda [x] (g (f x))))

(fn inc [(n i32/T)] i32/T (+ n 1))

(test "a local function in a later match supplies an earlier input"
  (let step (compose
    (lambda [x] (* 2 x))
    (let base inc
      (match true
        (true base)
        (false (lambda [n] n)))))
    (= (step 20) 42)))
```

If two `match` arms return incompatible types, the diagnostic identifies the later arm by its one-based position and points to its body, including after a `:when` guard.
The comparison follows source order even when the earlier arm needed type information from the later one.

## Partially known callback results

With `ref/values`, a known result slot can determine the other slots even when the callback takes no arguments.
In this example the first slot fixes `A` to `i32/T`.
Both fields have type `(option/T A)`, so the second slot fixes `B` to `(option/T i32/T)`.

```dx
(import std/option)
(import std/pair)

(fn/private (empty-two A) [] (pair/T (option/T A) (option/T A))
  (let absent (variant (option/T A) None)
    (pair/make absent absent)))

(fn/private (second B) [(f (FnRef [(option/T i32/T) B]))] B
  (let [_ value] (apply f) value))

(test "one known result determines the other"
  (let value (second (ref/values empty-two))
    (match value
      ((None) true)
      ((Some _) false))))
```

A middle or trailing slot can supply the same information.
To give the second slot explicitly, use `(as (FnRef [_ (option/T i64/T)]) (ref/values empty-two))`.
All known slots must agree.
With neither inputs nor known results, this callback still needs an annotation.

An argument can determine the element type of empty arrays returned by a callback, even when that argument comes later.
Here the fallback fixes `A` to `(array/T i32/T)`.
Both exits of the lambda use that type.
The same inference works if the signature spells out `(-> bool/T (array/T A))` and another argument supplies the element `A`.

```dx
(fn (read-or A) [(read (-> bool/T A)) (enabled bool/T) (fallback A)] A
  (if enabled (read true) fallback))

(test "an argument supplies the element type for both callback exits"
  (let xs (read-or
    (lambda [flag]
      (if flag (return (array/literal _)) (array/literal _)))
    true
    (array/literal _ 42))
    (= (array/length xs) 0)))
```

The checker can also use a second callback or another field of a generic constructor.
At runtime arguments and fields still evaluate once in source order.
When no operand determines the element type, annotate a literal or the callback result.

A generic call can supply the owner and some type arguments of an unannotated callback’s return value.
In this example `r/and-then` supplies `text/T` from the input.
The comparison supplies `bool/T`, so `changed` has type `(r/T bool/T text/T)`.

```dx
(import std/result :as r)

(test "change the success type in a callback"
  (let/* [
    (input (variant (r/T i32/T text/T) Ok 42))
    (changed (r/and-then input
      (lambda [n] (variant _ Ok (> n 0)))))]
    (match changed ((Ok true) true) (_ false))))
```

The same rule lets `r/or-else` retain the success type while a callback changes the error type.
A later argument can supply a shared type parameter.
Argument expressions still run in source order.
Callback and result aliases can supply a constructor owner.
For a record, use `(new {value expression})` when the callback result identifies the record.
See [callback result tests](../../../../../tests/callback-results.test.dx).

Two callbacks in one generic call can contribute different arguments of the same result type.
In this example the first callback supplies `A` and the second supplies `E`.
Both receive their input type from the later argument `42`.
Each callback keeps its own bindings and captures.

```dx
(import std/result :as r)

(fn (choose I A E) [(yes (-> I (r/T A E))) (no (-> I (r/T A E))) (x I) (ok bool/T)] (r/T A E)
  (if ok (yes x) (no x)))

(test "callbacks supply complementary result types"
  (let answer (choose
    (lambda [n] (variant r/T Ok n))
    (lambda [n] (variant r/T Err "stop"))
    42 true)
    (match answer ((Ok 42) true) (_ false))))
```

Either callback may come first.
A callback that only raises can use its sibling’s success type when their signatures share that type parameter.
If both callbacks only construct `Ok`, the compiler still needs an error type from another argument or the calling context.

The same inference works for callback fields of a generic record and callback payloads of a single enum variant.
Named fields may appear in either order.
Each lambda gets its parameter types from its own field declaration, including through aliases.
A later field can determine a shared input type.

```dx
(import std/result :as r)

(struct (Cases A E) [(ok (-> i32/T (r/T A E))) (bad (-> text/T (r/T A E)))])

(test "infer both result arguments from named callback fields"
  (let cases (new Cases {
    bad (lambda [message] (variant _ Err message))
    ok (lambda [n] (variant _ Ok (+ n 1)))})
    (match (apply (get cases ok) 41)
      ((Ok 42) true)
      (_ false))))
```

Here `cases` has type `(Cases i32/T text/T)`.
Constructing the record captures each lambda’s environment.
Calling a field with `apply` runs that body.

Array elements share a single callback signature.
In `(-> i32/T (r/T _ _))` the first hole is the success type and the second is the error type.
They can differ.
Here the two callbacks determine `i32/T` and `text/T` respectively.

```dx
(import std/result :as r)

(test "an array of callbacks shares result type arguments"
  (let actions (array/literal (-> i32/T (r/T _ _))
    (lambda [n] (variant r/T Ok (+ n 1)))
    (lambda [n] (variant r/T Err "stop")))
    (match (apply (array/get actions 0) 41)
      ((Ok 42) true)
      (_ false))))
```

With an inferred element type `_`, one lambda can specify its parameter as `[(n i32/T)]` and the other can use `[n]`.
Either order works.
An explicitly named constructor in one lambda can identify the enum for `(variant _ ...)` in another.
A named function with a concrete signature can also complete an earlier callback’s result.

# Forwarding lambdas

[Documentation](../../../../../docs/index.md) · [Types, patterns and polymorphism](../types.md) · [Glossary](../../../../../docs/glossary.md)

A **forwarding lambda** can also specialize at repeated calls.
Pass every input at least once to a generic function, in any order.
The caller’s expressions run once each from left to right before the function receives the reordered values.
A named target can take [argument labels](../language/arguments.md) inside the lambda.
The checker resolves the target at the binding and checks its trait bounds independently at each use.

```dx
(import std/option :as o)

(test "a forwarding lambda keeps the relationship between inputs and result"
  (let unwrap (lambda [fallback item]
    (o/value-or :fallback fallback :value item))
    (and
      (= (unwrap 42 (variant o/T None)) 42)
      (apply unwrap false (variant o/T Some true)))))
```

Here `:fallback` and `:value` name parameters of `o/value-or`.
The body is equivalent to `(o/value-or item fallback)`.
Call `unwrap` positionally, either directly or through `apply`.
An `apply` inside the lambda also takes positional arguments.

A later binding named `unwrap` or a new binding that shadows the target leaves earlier aliases intact.
A type query on the lambda shows its inputs in local order.
A query on the target shows the declaration’s order.
For example, the first input of `unwrap` is the fallback value and the first input of `o/value-or` is an option.
Leaving a parameter unused keeps the lambda at one signature.

A single input can fill several positions.
Each occurrence uses the same value, even when the argument allocates a fresh object.
Each destination’s type and trait bounds must hold at the call.
Here the first call passes the same array to both parameters and the second call specializes at `bool/T`.

```dx
(fn (choose A) [(a A) (b A)] A a)

(test "a local forwarder repeats its input"
  (let/* [
    (twice (lambda [x] (choose :b x :a x)))
    (items (array/literal _ 42))]
    (and (ref/same (twice items) items)
      (apply twice true))))
```

A named function can receive a forwarding lambda at several types when its parameter declares a function type.
The receiver sees the lambda’s own parameters.
In this example `invoke` takes a one-input callback even though `choose` takes two arguments.

```dx
(fn (choose A B) [(a A) (b B)] B b)
(fn (invoke A B) [(f (-> A B)) (x A)] B (f x))

(test "one forwarding callback handles flags and numbers"
  (let twice (lambda [x] (choose x x))
    (and (invoke twice true)
      (= (apply invoke twice 42) 42))))
```

Aliases of a binding share one callback object per signature, including inside nested lambdas.
Separately bound lambdas retain distinct identities.
Each invocation evaluates omitted defaults afresh.
Direct calls alone need no callback object.

A direct call inside a forwarding lambda can omit [default or optional arguments](../language/arguments.md#parameter-defaults), including a parameter before a later label.
Defaults belong to the target.
Here `first-of` takes two inputs and always uses the default flag.
Each call to `select-by` must pass all three inputs.
An `apply` inside the lambda must pass every argument to its target.

```dx
(fn (pick A) [(x A) (y A) (first bool/T :default true)] A
  (if first x y))

(test "a forwarding lambda leaves the flag at its default"
  (let first-of (lambda [a b] (pick a b))
    (and (= (first-of 42 0) 42)
      (apply first-of true false))))

(test "a forwarding lambda supplies the flag at two result types"
  (let select-by (lambda [flag a b]
    (pick :first flag :x a :y b))
    (and (= (pick 42 0) 42)
      (= (select-by false 0 42) 42)
      (select-by true true false))))
```

For an `:optional` parameter, the call **inside** the lambda determines its input type.
A direct call wraps the payload in `Some`.
Using `apply` there passes an option unchanged.
Calling the resulting lambda with `apply` preserves that choice.

```dx
(import std/option :as o)

(fn (box A) [(item (o/T A) :optional)] (o/T A) item)

(test "forwarding a payload or a complete option"
  (let/* [
    (pack (lambda [x] (box x)))
    (pass (lambda [x] (apply box x)))]
    (and (o/value-or (apply pack true) false)
      (match (pack (variant (o/T i32/T) None))
        ((Some (None)) true)
        (_ false))
      (match (pass (variant (o/T bool/T) None))
        ((None) true)
        (_ false))
      (= (o/value-or (apply pass (variant o/T Some 42)) 0) 42))))
```

Here `pack` has type `(-> A (o/T A))` and `pass` has type `(-> (o/T A) (o/T A))`.
Both require one input.

Projections and forwarding lambdas require plain unannotated parameters and repeated uses.
A projection returns a bare parameter.
A forwarder calls a generic declaration or generic alias.
Call it positionally or pass it to a declared function parameter.
Computing an argument, capturing a runtime value, adding an explicit annotation or storing the forwarder in a collection keeps one signature.
Use a named generic function for more general polymorphism.

For ordinary local lambdas, direct calls, `apply` and uses as a callback argument to named functions share one signature.
Literals, typed locals, built-in operations and calls with declared results can supply the types.
The first known type for each parameter fixes that input for all calls.
A later conflict points to the incompatible argument.

```dx
(test "two local calls share an inferred input"
  (let add (lambda [x] (+ x 1))
    (= (+ (add 19) (apply add 21)) 42)))
```

A direct call or `apply` can infer its input from the result of `if`, `select` or `match`, or the last expression in a `do`, `let` or `let/*` argument.
An arm ending in `return` or `trap` supplies no value.
The remaining arm can still determine the input.
If every arm exits, supply an annotation or another call with a known input.
An early return inside an arithmetic operand or an argument to an ordinary function also prevents that expression from producing its result.
Both candidates of `select` run before its condition, so an exit in either candidate prevents the entire `select` from supplying an input.

When two computed branches disagree, the checker can use the first branch’s type to continue checking the argument.
In `(if true (do () 1) false)` the incompatible operand is `false`.
An error inside the condition or the earlier arm takes precedence.

```dx
(test "a conditional argument supplies the local input"
  (let keep (lambda [n] n)
    (= (keep (if false 41 42)) 42)))
```

The checker looks through ordinary arithmetic, conditions, all three operands of `select`, sequences, local bindings and match arms.
It skips calls hidden by a new binding of the same name.
A nested call such as `(add (add 40))` can use the inner argument.
Calls inside a nested lambda count toward the same total.
An inner parameter hides any outer binding with that name.
A fully annotated parameter such as `(value i32/T)` can supply an argument type.
Repeated calls use the ordinary closure rules for captured values and argument evaluation order.

```dx
(test "a captured function takes its input type from two nested calls"
  (let step (lambda [n] (+ n 1))
    (let run (lambda [] (+ (step 19) (apply step 21)))
      (= (run) 42))))
```

Plain immutable aliases of the same lambda share that signature.
A new binding hides only the name it replaces.
In this example the earlier `step` is still available as `next` and `advance`.
The boolean argument belongs to the new `step`.

```dx
(test "aliases retain the original lambda after shadowing"
  (let/* [
    (step (lambda [x] (+ x 1)))
    (next step)
    (advance next)
    (step (lambda [(flag bool/T)] (if flag 19 0)))]
    (= (+ (next (step true)) (apply advance 21)) 42)))
```

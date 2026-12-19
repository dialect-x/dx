# Applying and specializing lambdas

[Documentation](../../../../../docs/index.md) · [Types, patterns and polymorphism](../types.md) · [Glossary](../../../../../docs/glossary.md)

When `apply` calls a lambda directly, each argument supplies the type of its bare parameter.
This works for `_` and destructuring patterns too.
An explicit parameter annotation can instead supply context to its argument, for example an empty array.
The enclosing result type can guide the lambda body.
Arguments see the caller’s bindings and run once from left to right before the body.

```dx
(test "an immediate lambda captures the offset and infers the input"
  (let offset 1
    (= (apply (lambda [x] (+ x offset)) 41) 42)))
```

In command builds, a directly applied lambda uses the caller’s local slots and needs no closure allocation.
It still has its own lexical scope and return type.
A `return`, `raise`, `try/option` or `try/result` in its body exits only the lambda.
A nested function that escapes keeps the bindings it captures.

```dx
(test "return leaves the lambda before the caller adds one"
  (= (+ 1 (apply (lambda [x] (return x)) 41)) 42))
```

A lambda bound by `let` or `let/*` can infer its inputs from one direct call such as `(add 41)` or `(apply add 41)`.
The call can appear inside a larger expression or a nested lambda.
A plain immutable alias can stand in for the original name.
Bare parameters, destructuring patterns and holes in parameter types all work.

```dx
(test "a single captured call supplies a parameter type"
  (let step (lambda [n] (+ n 1))
    (let run (lambda [] (step 41))
      (= (run) 42))))
```

When the call is the final expression and each name in the alias chain appears only in the next alias or the call, the compiler can optimize it like a direct application.
Other mentions, including field shorthand, can prevent that optimization.

A **projection** is a lambda that returns one of its parameters directly.
An unannotated local projection can specialize independently at each use.
The checker counts direct calls, `apply` and arguments passed to a declared callback parameter.
Both concrete and generic functions can receive a projection, as can function parameters with a known signature.
Plain aliases in the same binding chain share the projection.
Other value uses such as storing or comparing the function keep one signature.

```dx
(test "a local identity works at two types"
  (let keep (lambda [x] x)
    (and (keep true) (= (apply keep 42) 42))))

(test "the result type follows the selected parameter"
  (let second (lambda [a b] b)
    (and (second 0 true) (= (second false 42) 42))))
```

For `second`, a type query at the binding reports `(-> T0 T1 T1)`.
The first call specializes it to `(-> i32/T bool/T bool/T)`.
All arguments still run once in source order, including the discarded first argument.
The compiler shares code for calls with the same input types.

For example, `invoke` declares its first parameter as a function.
The type of `item` determines the input and result of `keep` independently at each call.
A parameter declared as just `A` does not supply this callback context.

```dx
(fn (invoke A) [(f (-> A A)) (item A)] A (f item))

(test "one identity callback works with flags and numbers"
  (let keep (lambda [x] x)
    (and (invoke keep true)
      (= (invoke :item 42 :f keep) 42))))
```

A local lambda can **invoke a callback parameter** with `(f x)` or `(apply f x)`.
For `(lambda [f x] (apply f x))`, the checker infers `(-> (-> T0 T1) T0 T1)`.
The callback input and result are independent.
Even a single call can supply the input type of an inline callback from a later argument.

```dx
(test "each call chooses its own callback signature"
  (let/* [
    (relay (lambda [f x] (apply f x)))
    (positive (relay (lambda [n] (> n 0)) 7))]
    (= (relay (lambda [flag] (if flag 42 0)) positive) 42)))

(test "a local callback slot follows reordered arguments"
  (let/* [
    (keep (lambda [x] x))
    (relay (lambda [f x] (f x)))
    (call (lambda [x f] (relay f x)))]
    (and (call true keep) (= (call 42 keep) 42))))
```

For **callback composition**, the result of each inner call supplies the corresponding input of its parent.
For example, `pipe` below has type `(-> T0 (-> T0 T1) (-> T1 T2) T2)`.
The intermediate `T1` is a boolean in the first call and an integer in the second.

```dx
(test "compose callbacks with different intermediate types"
  (let/* [
    (positive (lambda [(n i32/T)] (> n 0)))
    (score (lambda [(b bool/T)] (if b 42 0)))
    (pipe (lambda [x f g] (g (apply f x))))]
    (and (= (pipe 1 positive score) 42)
      (pipe true score positive))))
```

Leave the inputs unannotated for this rule.
Use every parameter in the body.
Each parameter either supplies a value or is called as a function.
Passing a callback to itself falls outside this rule.
The caller evaluates its arguments once in written order.
The body then evaluates sibling calls from left to right.

# Inferring inputs from expressions and calls

[Documentation](../../../../../docs/index.md) · [Types, patterns and polymorphism](../types.md) · [Glossary](../../../../../docs/glossary.md)

Integer arithmetic, comparisons and scalar conversions can supply the input type of a local lambda.
The checker uses the operation’s result type.
For example, `(< 1 2)` supplies `bool/T` and `(i64/from-i32 42)` supplies `i64/T`.
A function that shadows a built-in operator in a namespace supplies its own result type.
The checker still validates each operand at its source location.

```dx
(test "an arithmetic argument determines a local input"
  (let keep (lambda [n] n)
    (= (keep (+ 40 2)) 42)))
```

A later binding such as `count` can also carry an explicit annotation.
Here the addition already supplies `i32/T`.
The annotation ensures that a change to a different type produces a diagnostic at the initializer.

```dx
(fn (transform A B) [(value A) (step (-> A B))] B (step value))

(test "a later annotation supplies a callback input"
  (= (let/* [
    (double (lambda [n] (* n 2)))
    ((count i32/T) (+ 20 1))]
    (transform count double)) 42))
```

An array literal can appear directly in the call or in a later binding.
Its element annotation supplies the input of the local callback even for an empty array.
With `array/literal _`, a scalar literal in the first position also works.
An empty `array/literal _` provides no input type.

Here `i32/T` fixes the input of `positive`.
The comparison supplies the result type `bool/T`.

```dx
(import std/array)

(test "a sibling array determines the element type of a local callback"
  (let flags (let positive (lambda [x] (> x 0))
    (array/map (array/literal i32/T 0 42) positive))
    (and (! (array/get flags 0)) (array/get flags 1))))
```

The checker also reads an explicit element type in `array/new-default`, `array/from-data` and `array/from-elements`, or a scalar literal seed in `array/repeat`.
Array elements still run once in source order before `array/map` invokes the callback.

A call to a non-generic function with a declared result can also supply the input.
The checker uses the signature visible at that call, including imports and previously typed local closures.
The function runs once in written order.
If a later binding hides a function, its old signature cannot supply a type.

```dx
(import std/array)

(fn samples [] (array/T i32/T) (array/literal _ 0 42))

(test "a declared result supplies a local callback input"
  (let flags (let positive (lambda [n] (> n 0))
    (array/map (samples) positive))
    (and (! (array/get flags 0)) (array/get flags 1))))
```

A generic call can supply a local callback’s input when its arguments or explicit type arguments determine its declared result.
This also works through nested calls and earlier bindings in a `let/*` chain.
The checker uses the signature without running the call or inspecting the function body.
If a type still depends on the callback itself, annotate the callback parameter.

```dx
(fn (identity A) [(value A)] A value)
(fn (transform A B) [(value A) (step (-> A B))] B (step value))

(test "the generic argument supplies the callback input"
  (= (let double (lambda [n] (* n 2))
    (transform (identity 21) double)) 42))
```

An enum case can supply the input of a local callback.
In `option/map`, the first parameter identifies the enum, so `(variant _ Some 21)` gives `n` the type `i32/T`.
For `None`, write the element type when no other argument supplies it.
With `result/map`, an `Ok` payload can determine the callback input while the surrounding result supplies the error type.

```dx
(import std/option)
(import std/result)

(fn increment [] (result/T i32/T text/T)
  (let next (lambda [n] (+ n 1))
    (result/map (variant _ Ok 41) next)))

(test "constructor payloads supply callback inputs"
  (let/* [
    (present (let double (lambda [n] (* n 2))
      (option/map (variant _ Some 21) double)))
    (empty (let double (lambda [n] (* n 2))
      (option/map (variant (option/T i32/T) None) double)))]
    (and
      (= (option/value-or present 0) 42)
      (= (option/value-or empty 0) 0)
      (= (result/value-or (increment) 0) 42))))
```

A record argument can supply the callback input through positional or named fields.
A named constructor can omit the record name when the receiving parameter identifies the record.
A supplied `:optional` field contributes its payload type.
Fields run once in written order, even when you skip defaults or change the order of the labels.

```dx
(struct (Box A) [(enabled bool/T :default true) (item A)])

(fn (through A B) [(box (Box A)) (step (-> A B))] B
  (step (get box item)))

(test "the item field supplies the callback input"
  (= (let step (lambda [n] (+ n 1))
    (through (new {item 41}) step)) 42))
```

An `if`, `if/likely`, `if/unlikely` or `select` argument can supply the callback input from its value arms.
A returning or trapping arm supplies no value type.
A direct argument can carry the enum name from the receiving parameter into both arms.
Evaluation follows the usual rules.
An `if` runs the condition and only the selected arm.
A `select` evaluates both candidates before the condition.

```dx
(import std/option)

(fn next [(enabled bool/T)] (option/T i32/T)
  (let step (lambda [n] (+ n 1))
    (option/map (if enabled (variant _ Some 41) (variant _ None)) step)))

(test "the present arm supplies the callback input"
  (and (= (option/value-or (next true) 0) 42)
    (= (option/value-or (next false) 0) 0)))
```

A `match` argument supplies the callback input from the types of its result arms.
Guards must be boolean and do not supply the input.
Each pattern binds names only in that arm’s guard and body.
Here the payload named `value` supplies `i32/T` to `step`.
The lambda still captures the outer boolean `value`.
An arm that returns early skips the callback.

```dx
(import std/option)

(fn (through A B) [(input A) (step (-> A B))] B (step input))

(fn score [(input (option/T i32/T)) (value bool/T)] i32/T
  (let step (lambda [n] (if value (+ n 1) n))
    (through (match input
      ((Some value) :when (> value 0) value)
      (_ (return 0))) step)))

(test "pattern names stay inside their arms"
  (and
    (= (score (variant _ Some 41) true) 42)
    (= (score (variant _ Some 41) false) 41)
    (= (score (variant _ None) true) 0)))
```

A `do`, `let` or `let/*` argument supplies the callback input from its final expression.
Each initializer sees the preceding bindings.
A new binding can hide the callback name in its body, while calling the callback in the initializer still counts as a use.
A direct return or trap in a prefix prevents the unreachable tail from supplying an input type.

```dx
(fn (through A B) [(value A) (step (-> A B))] B (step value))

(test "a callback keeps its capture while an argument shadows the name"
  (let n 40
    (= (let add (lambda [x] (+ n x))
      (through (let/* [
        (n 2)
        (saved n)
        (n false)]
        (do n saved)) add)) 42)))
```

The initializer sees the outer scope, so the `add` inside the lambda below refers to the integer.
The `add` at the call site refers to the lambda.
Use `dx type` on either the binder or the call name to see its inferred signature.
If the arguments provide no independent type information, supply the input types on the lambda or annotate the binding.

```dx
(test "a local function captures the outer binding with the same name"
  (let add 1
    (= (let add (lambda [x] (+ add x))
      (add 41)) 42)))
```

Commands can inline a local lambda even when more bindings follow it before the final call.
The lambda captures the values visible at its definition.
The arguments use the bindings visible at the call.
Here `add` captures 40 and receives 2.

```dx
(test "an inlined lambda keeps its original capture"
  (= (let/* [
    (base 40)
    (add (lambda [x] (+ base x)))
    (base 2)]
    (add base)) 42))
```

Use `dx type` on an alias, its source or a `_` in its signature.
Plain and annotated aliases can appear in the same chain.
Each annotation contributes its fixed types.
The compiler checks every original signature against the inferred function type, so a later annotation cannot override an earlier one.

Here `step` supplies the result type and `run` supplies the input type.
All three names have type `(-> i32/T i32/T)`.

```dx
(test "two aliases supply complementary parts of a signature"
  (= (let/* [
    (add (lambda [x] (+ x 1)))
    ((step (-> _ i32/T)) add)
    ((run (-> i32/T _)) step)]
    (apply run 41)) 42))
```

Repeated calls to a known local lambda at the same types share one Wasm function in a command.
Local aliases in the same function can pass captures as extra arguments.
These arguments are invisible to dX callers.
A captured reference still points to the same object, so later updates remain visible.
If the lambda is also passed or returned as a value, the closure keeps its own captures and forwards them to the shared function.
Runtime choices between different closures still use dynamic dispatch.

```dx
(test "an alias keeps the original offset"
  (let/* [
    (offset 1)
    (add (lambda [(x i32/T)] (+ x offset)))
    (again add)
    (offset 40)]
    (= (again (apply add offset)) 42)))
```

An argument such as `(trap)` or `(return 42)` never produces a value.
Annotate its parameter.
Later arguments and the body still have to type-check even when execution cannot reach them.

A direct callback argument can use a partially known signature.
For example, `(list/map numbers (lambda [n] (> n 0)))` infers the input from the list and the output from the comparison.
An input whose type is still unknown needs an annotation.

When a surrounding signature fixes a callback type, the compiler checks the parameter count and explicit annotations before checking the body.
For example, if the expected callback is `(-> i32/T i32/T)`, the error in `(lambda [(x bool/T)] 42)` points to `bool/T`.
If only the branches of an `if` establish the callback type, conflicting signatures are reported at the disagreeing branch.

If the input type remains ambiguous, the diagnostic points to the parameter and suggests an annotation.
Annotate a destructuring pattern as a whole.
The example type is illustrative.
Choose the actual input type, including for a discarded parameter.
If every path traps or raises and there is no expected result, write the result type between the parameter list and the body.

```dx
(import std/pair)

(struct Point [(x i32/T) (y i32/T)])

(test "annotations type discarded and destructured inputs"
  (let/* [
    (constant (lambda [(_ i32/T)] 42))
    (sum (lambda [([a b] (pair/T i32/T i32/T))] (+ a b)))
    (total (lambda [({:x :y} Point)] (+ x y)))]
    (and (= (constant 0) (sum (pair/make 20 22)))
      (= (total (new Point 19 23)) 42))))
```

A lambda captures referenced lexical bindings at creation.
An escaped closure keeps its captured values alive; captured record references observe field updates.
`apply` evaluates the callee once, then its arguments from left to right.
For a materialized closure, a WasmGC struct holds the typed function reference and captures, and a typed Wasm call executes it.

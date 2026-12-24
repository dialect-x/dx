# Callbacks and argument constraints

[Specification](../../spec.md) · [Type checking](index.md#type-checking) · [Glossary](../glossary.md)

The compiler infers a [common native function reference type](../../tests/wasm/function-refs/provider.dx) across `if`, `select`, `match` and `try`.
The [cross-module checks](../../tests/wasm/function-refs/check.dx) call the returned functions and verify their signatures, results and effects on the original module state.
A nullable reference and a non-null reference with the same signature keep the signature and allow null.
Distinct signatures widen to `non-null-funcref` when neither branch can return null and to `funcref` otherwise.
Run `tests/commands.sh reference-widening` to [cast and invoke an erased reference from another Wasm module](../../tests/commands/reference-widening.sh).
An arm that exits contributes no value to the result.

The standalone checker follows aliases when checking host imports.
An entry-local record lacks a cross-module identity even inside an array of callbacks.
Each result of `import/values` must independently satisfy the host interface rules.

The compiler can infer a [callback payload](../../tests/callback-results.test.dx) from a sibling enum case even when the constructor names the enum explicitly.
For example, a case carrying a seed of type `A` can supply the input to a callback of type `(-> A B)` in another arm.
An inferred output can supply the next callback’s input across several match arms in either order.

The standalone checker also follows the declared result of a named factory in either arm.
For a factory returning `(Step A B)`, a sibling seed can determine `A` before the callback supplies `B`.
This works even when the factory declares its parameters in the order `B A`.

The standalone checker can also share a partial type across arguments of a generic function.
For example, `(choose flag (next (lambda [x] x)) (variant Step Seed 42))` works when both alternatives have type `T` and `choose` returns `T`.
The seed refines the partial `Step` type even though the call cannot yet determine all of `T`.
Reversing the arguments preserves the inferred types and each call evaluates its arguments in written order.

When a `let` or `let/*` body directly returns a name, the standalone checker can use the result context for its initializer.
For example, `(let g (next (lambda [x] x)) g)` can infer the input from a sibling seed.
A partial annotation on the returned name lets the same evidence fill its holes.
In either branch order, the seed below supplies `i32/T` for the input of `x` and the lambda body determines the output.

```dx
(enum (Step A B) (Seed A) (Next (-> A B)))
(fn (next A B) [(f (-> A B))] (Step A B) (variant _ Next f))
(fn answer [(flag bool/T)] i32/T
  (let step (if flag (let (g (Step _ _)) (next (lambda [x] x)) g) (variant Step Seed 42))
    (match step
      ((Seed x) x)
      ((Next f) (f 42)))))

(test "a sibling seed fixes the callback input in both branches"
  (and (= (answer true) 42) (= (answer false) 42)))
```

The branch can also use `(as (Step _ _) (next (lambda [x] x)))` directly.
The standalone checker passes known arguments inward through nested ascriptions and checks each annotation against the completed value, starting with the innermost one.
For example, `(as (array/T bool/T) (as (array/T _) (array/literal _)))` builds an empty boolean array.
If the element remains unknown, the diagnostic points to the closest annotation hole.

Written arguments stay fixed, including those in aliases that reorder the parameters.
An unused alias parameter still needs an explicit argument.
Later bindings can shadow the name, including through destructuring.
The initializer still runs once in its original scope.
A generic function alias remains available at different types before its final use.

The standalone compiler can infer an earlier callback’s input from a later local function that shadows a top-level declaration.

When a local lambda simply returns a parameter, the selected argument determines the call’s result type.
An identity function passed to multiple receivers can keep a generic declaration while each use shows the concrete callback type.
An alias of a receiver keeps the binding visible at the alias declaration even when a later binding reuses the receiver’s name.
If the callback call succeeds but its result conflicts with the surrounding expression, the diagnostic points to the call that produced that result.
If two conditional arms then disagree, the standalone checker reports the conflict at the second arm.
An unresolved type argument in a record or enum constructor keeps the alias used at the call site.
The checker points to the explicit hole when present, including a hole in a parameter annotation that supplies the constructor’s type.

A receiver’s associated type can determine the input of a callback that appears earlier in the call.
For a constraint such as `(Item (-> E E))`, the input and output must agree before either supplies `E`.
When they conflict, the checker points to the call and shows the required shape and the receiver’s actual type.

For an empty array literal, the closest partial annotation supplies the element type.
If neither side determines it, the checker points to the hole in that annotation.
When an alias reorders arguments, a conflict points to the argument as written by the caller.
If the alias itself fixes the conflicting type, the diagnostic points to the alias name at the use site.

An inferred lambda can learn its error type from another `raise` or from a complete result.
If that type remains open, the checker points to the first unresolved raised constructor with a known owner.
When no raised constructor supplies an owner, the missing error type stays on the result.
Retries keep the lambda’s parameter bindings even when a nested variant still needs a type.

Calls through immutable local aliases of a named function can use the same direct Wasm call as the function itself.
This includes chained aliases and a generic function specialized by a local type annotation.
When the program also reads the function value, the emitter keeps the binding so reference comparisons and escaping callbacks retain their identity.
Run `tests/commands.sh --compiler FILE.wasm remapped-references` to compare the binaries and execute both versions.

[Local receivers](../../tests/standalone/callback.test.dx) can infer an earlier callback reference from a later typed parameter in a direct call or `apply`.
Aliases keep the same closure and [definition queries](../../compiler/position.test.dx) follow the receiver visible at each use.
If an earlier argument requires a number, the diagnostic identifies that argument with the resolved callback type.

[Named calls](../../tests/lambda-inputs.test.dx) check supplied arguments in written order and keep their destination slots for emission.
A generic call can infer an input through a [callback expression](../../.claude/skills/dx/references/types/generic.md#passing-a-local-callback) while the callback body determines the result.
[Diagnostic tests](../../compiler/body.test.dx) cover both label orders and the case where the same callback also appears in a scalar slot.

[Partially annotated callback aliases](../../.claude/skills/dx/references/types/partial.md) can obtain an input type from a later call.
The original binding and its aliases share the stored closure even when the first call used a direct projection.
Wrong arity points to the alias name and conflicting type arguments point to the incompatible annotation.

[Local callback queries](../../compiler/position.test.dx) retain the source binding even when a projection eliminates the runtime closure.
Each alias keeps its written definition and its initializer reports the inferred signature.
[Rename previews](../../compiler/rename.test.dx) follow the original local references and reject capture even when two calls share a specialization.

A call to a lambda with a fully annotated parameter now reports a type conflict on the supplied argument.
Direct calls and `apply` preserve the declared type as the expected type.
The clean bootstrap compares inferred and explicit lambda inputs in editor queries, module builds and command builds.

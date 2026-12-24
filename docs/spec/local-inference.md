# Local calls and lambda constraints

[Specification](../../spec.md) · [Type checking](index.md#type-checking) · [Glossary](../glossary.md)

The checker can use literals, typed locals, declared call results, nested generic calls, array elements, record fields and enum payloads.
It also combines the value arms of `if`, `if/likely`, `if/unlikely`, `select` and `match`.
The final expression of a `do`, `let` or `let/*` argument can supply the input.
Each initializer sees the preceding bindings.
Pattern bindings are local to the corresponding guard and body.
Guards and exiting arms supply no callback input type.
For example, `option/map` identifies the enum in both arms of `(if flag (variant _ Some 41) (variant _ None))`, and the payload supplies the callback input.
[Callback tests](../../tests/callback-results.test.dx) cover type inference and evaluation order.

[Nested initializers](../../bench/callbacks.md#callback-inputs-in-the-resident-checker) in plain and fully annotated bindings use an explicit checker stack for `let`, `let/*` and the final expression of `do`.
Callback inference shares the unconditional exit scan across nested initializers.
A lambda whose body only traps needs a result annotation or a contextual result type.
The [command tests](../../tests/wasm/depth/check-binding.dx) check identical binaries for inferred and annotated callbacks, count effects at 1,024 levels and verify that early return skips later effects.

[Parameter](../../.claude/skills/dx/references/language/arguments.md#parameter-defaults) and [named field defaults](../../.claude/skills/dx/references/types/fields.md#field-defaults) accept `(variant _ Case)` for cases without payloads.
Omission uses the declaring namespace’s constructor access.
Explicit values use the caller’s access.
Generic defaults require independent evidence for the type arguments.
In a default, `dx type` shows the declared enum type at `_` and the constructor signature at the case name.

[Repeated local calls](../../.claude/skills/dx/references/types/forwarding.md) can infer a shared lambda signature from direct calls and `apply`.
For example, `(let add (lambda [x] (+ x 1)) (+ (add 19) (add 21)))` evaluates to 42.
Calls through plain immutable aliases contribute to the same signature.
Rebinding a name hides only that name, including in a match arm.
The checker validates each argument against the shared signature and keeps ordinary closure evaluation.

[Repeated callback arguments](../../.claude/skills/dx/references/types/receivers.md) can infer lambda inputs from fixed and generic named functions.
Labeled arguments, explicit type arguments and immutable callback aliases work together.
A lambda can also be called directly while computing an argument for a function that receives it.
A concrete callback result guides the body even with annotated inputs or earlier direct calls.
When the result stays open the checker uses the body.

[Partial callback results](../../.claude/skills/dx/references/types/receivers.md) combine information from multiple uses of the same lambda.
A receiver can fix the error type of `result/T` while the callback determines the success type.
Receivers may also constrain complementary slots of a shared enum or record.
Each call retains its own generic bindings.

For local constructor callbacks, `dx type` shows the instantiated signature at each call.
A lambda used at several call sites keeps its generic signature at the binding even when two calls share one specialization.
A single call can determine a concrete lambda type.
A stored callback has a fixed signature.
A `variant/fn` reference retains its constructor signature at the case name.

[Local lambda inference](../../.claude/skills/dx/references/types/inputs.md) can use a direct call, `apply` or a callback parameter inside a larger expression or nested lambda.
A local function can supply a callback type through a known signature or a declared parameter, even when the function is bound later or written inline in `apply`.
Plain aliases and captures share a signature.
Local bindings hide outer declarations.
A single final use still qualifies for command inlining.

[Local callback checking](../../bench/callbacks.md#many-callbacks-in-one-binding-chain) indexes first uses when several lambdas in a binding chain need inference.
At 128 callbacks the median warm check fell from 159 to 13 ms in a paired run.
Earlier uses, shadowing and aliases still follow lexical scope.

[Named functions with fixed signatures](../../bench/callbacks.md#fixed-signatures-on-named-functions) also use the callback index.
Label order and omitted defaults follow ordinary call checking.
A paired run with 128 callbacks measured 55.5 ms before and 7.3 ms after this change.

[Generic callback checking](../../bench/callbacks.md#generic-callback-inputs) indexes a single call with literal arguments alongside the callback.
Each call infers its own type arguments.
A second use can contribute result information, so the checker retains the full scan for those callbacks.
At 128 independent callbacks the median warm check fell from 110.5 to 13.5 ms in a paired run.

[Computed arguments](../../.claude/skills/dx/references/types/inputs.md) can supply a local lambda’s input type through integer and floating-point arithmetic, comparisons and scalar conversions.
Namespace resolution follows ordinary calls.
Operand validation and evaluation stay in source order.

[Direct local calls](../../.claude/skills/dx/references/types/inputs.md) and `apply` share argument inference with generic callback receivers.
Conditional branches, match arms and sequence tails can supply input types.
The [nested argument benchmark](../../bench/callbacks.md#direct-local-calls-with-nested-arguments) exercises 1,024 initializers on the default stack.

[Callback argument diagnostics](../../.claude/skills/dx/references/types/inputs.md) preserve the location of a branch mismatch when one arm is a computed expression.
The checker follows early exits through strict operands and eager `select` candidates.
A conditional arm that does return a value can still supply the input type.

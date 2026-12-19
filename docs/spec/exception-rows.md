# Callbacks crossing exception handlers

[Specification](../../spec.md) · [Higher-order effects](index.md#higher-order-effects) · [Glossary](../glossary.md)

The [effect checker](../../compiler/effect.dx) tracks callback payloads when exception arguments and guards use arithmetic, comparisons or conversions.
It shares the [scalar instructions](../../compiler/scalar-op.dx) with the emitter and checks every operand for earlier throws.

The [effect checker](../../compiler/effect.dx) follows callbacks selected inside exception arguments.
The [execution models](../../verify/exceptions.md#throws-in-expressions-and-branches) check for throws while evaluating the condition or an unselected operand.

The [effect checker](../../compiler/effect.dx) follows callbacks from immutable array reads into handlers.
The [verification models](../../verify/exceptions.md#throws-in-tags-projections-and-initializers) exercise mutable replacements and earlier throws while evaluating the array or index.

A thrown callback can come from a nested record field.
The [effect model](../../verify/exceptions.md#throws-in-tags-projections-and-initializers) checks that a receiver cannot hide a competing throw even when the handler ignores its field.

The [effect checker](../../compiler/effect.dx) follows known closures and native function references through nullable wrappers, non-null patterns and assertions.
[Pipeline tests](../../compiler/pipeline.test.dx) cover delegated callbacks and unknown alternatives.
The [nullable callback model](../../verify/optional-callbacks.md#calls-through-nullable-references) checks setup, selection and invocation against executed Wasm.

The [effect checker](../../compiler/effect.dx) follows native callbacks from the operands of a direct throw to the corresponding handler parameters.
The [pipeline tests](../../compiler/pipeline.test.dx) exercise abstract and concrete callers, argument bounds and explicit returns.
The [callback model](../../verify/exceptions.md#callbacks-in-caught-payloads) checks that an earlier throw in another operand cannot supply an unchecked target.

The [effect checker](../../compiler/effect.dx) combines the possible callback results of a `try` expression and its handlers.
The [result tests](../../compiler/pipeline.test.dx) check both sides of a branch, returned references and the dependencies of a callback parameter.
The [execution model](../../verify/exceptions.md#aggregate-and-result-handlers) exercises saved and immediately invoked callbacks, including through rethrows.

The [effect checker](../../compiler/effect.dx) follows callbacks in immutable record fields through a direct `throw` and [handler patterns](../../.claude/skills/dx/references/wasm-interop/exceptions.md#handler-patterns).
It checks all field initializers before using the record because an earlier throw can supply different values.
The [record model](../../verify/exceptions.md#callbacks-in-caught-payloads) compares saved, fresh and forwarded records with actual host calls.

The [effect checker](../../compiler/effect.dx) follows callbacks inside caught enum payloads and optional fields.
A `try` can return a record, enum or immutable callback array through the protected expression or a handler.
The [execution models](../../verify/exceptions.md#aggregate-and-result-handlers) check every result path and throws that replace a payload during construction.

The [effect checker](../../compiler/effect.dx) combines callback targets when an `if` selects between throws to the same handler.
The [execution checks](../../verify/exceptions.md#throws-in-expressions-and-branches) cover multiple payload positions, completing branches and a predicate that throws before either branch runs.

The [effect checker](../../compiler/effect.dx) follows callbacks thrown by the arms of a `match`, including callbacks bound by a pattern.
[Generated checks](../../verify/exceptions.md#throws-in-matches-bindings-and-sequences) compare each arm with executed Wasm and cover a throw from the match input or a guard.

The [effect checker](../../compiler/effect.dx) follows callbacks through protected `let` bindings and `do` sequences.
[Generated checks](../../verify/exceptions.md#throws-in-matches-bindings-and-sequences) exercise a competing throw in an earlier step and a throw after an unconditional exit.

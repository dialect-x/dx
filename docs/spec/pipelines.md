# Pipelines and stage signatures

[Specification](../../spec.md) · [Type checking](index.md#type-checking) · [Glossary](../glossary.md)

Mixed unary pipelines with fixed signatures support up to 1,024 stages.
The checker resolves functions from the outside in and checks each argument in evaluation order.
The emitter saves pending direct calls, callback references, counted repetitions and lifted closures on an explicit stack.
The [depth benchmark](../../bench/generics.md#pipeline-depth) checks 21 boundary modules and compares 168 smaller programs with a baseline.

Pipelines repeating one eligible unary name reuse the [iterative call checkers](../../.claude/skills/dx-compiler/references/lookup/imports.md#checking-pipeline-stages).
The [depth benchmark](../../bench/generics.md#pipeline-depth) checks both compiler entry points and executes the generated modules.

An [`apply` stage](../../.claude/skills/dx/references/language/pipelines.md#first-argument-pipelines) invokes the incoming function with only the written arguments.
The bare stage supplies no arguments.
Checked calls expose the callee signature at `apply` and the result type at `|>`.
The flow reader recognizes computed callees and follows type annotations to the checked source ranges.
The `pipelineApply` effect model exercises 48 programs with zero or one argument.

The [pipeline effect models](../../verify/control-flow.md#pipelines-and-early-exits) compare reports, bounds and ordered host calls for 576 programs.
The checks cover discarded inputs, mapped errors and option fallbacks and execute a witness for each deliberately missed effect.

[Pipeline stages](../../.claude/skills/dx/references/language/pipelines.md#first-argument-pipelines) accept a unary inline lambda.
The checker applies the lambda directly to the incoming value, preserving argument inference and callback effects.
Type queries on the keyword of an immediately applied lambda show its checked signature.

Use `dx type --select` with an `(atom |>)` selector to inspect each written pipeline’s result.
Wide integer arithmetic accepts pipeline inputs and reports its low and high words as a pair using the visible namespace alias.
Memory instruction signatures include the checked runtime operands with their address widths.
The memory name, offset, alignment and any lane index are compile-time inputs.

[SIMD operations](../../.claude/skills/dx/references/numerics/simd.md) accept the incoming pipeline value as their first operand.
Type queries show the checked runtime inputs and result.
Literal lane indices and shuffle masks remain instruction immediates.

[First-argument pipelines](../../.claude/skills/dx/references/language/pipelines.md#first-argument-pipelines) accept bare function names and calls with trailing arguments.
An explicit stage such as `(|> value ((id i32/T)))` checks like `((id i32/T) value)`.
Type holes, labeled arguments and editor queries use the ordinary generic call rules.
Pipelines accept indexed array reads, array lengths, text slices, UTF-16 code unit reads and qualified binary arithmetic.
Use `(get field)` to project a record field and `(with {field value})` to update a copy.
Pipeline stages `try/result` and `try/option` propagate failures from the nearest function or lambda before later stage arguments run.
Their `:map-error` and `:error` arguments run only on the corresponding failure path.
The reader recognizes shorthand fields in an update stage while leaving map arguments in other stages unchanged.
Resolve namespace aliases before selecting an intrinsic so a local namespace can still define its own `array/length`.
The checker handles `(|> input f (g x))` as `(g (f input) x)` using ordinary call inference and effect checking.
The [runtime tests](../../tests/pipeline.test.dx) cover input evaluation, early return, callbacks, parameter defaults and nested generic inference.
General pipelines accept up to 128 stages.
Chains of fixed unary functions and repetitions of an unconstrained generic identity signature accept up to 1,024 stages.
Both bare and parenthesized unary names qualify.
Keep the compiler and standard library buildable with the pinned seed before using new syntax in their sources.

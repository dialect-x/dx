# Contextual inference and annotations

[Specification](../../spec.md) · [Type checking](index.md#type-checking) · [Glossary](../glossary.md)

[Reference identity](../../.claude/skills/dx/references/types/nullable.md) infers missing generic arguments from either operand of `ref/same` while preserving evaluation order.
Simple unguarded matches on presence emit one Wasm null test.
Nullable record coverage reports the full missing pattern, including `non-null`.

[Native reference inference](../../.claude/skills/dx/references/types/native.md) uses later operands and constructor fields to specialize generic callbacks.
Missing type arguments point to the referenced function name even when it appears inside `ref/func` or `ref/values`.

[Named blocks](../../.claude/skills/dx/references/language/expressions.md) infer their result from matching leaves and fallthrough, including complementary enum payloads.
Definition and type queries on a `leave` label report its enclosing block and result type.

For an inferred result, the first known error type from `raise` or `try/result` guides later exits.
A mapper contributes its output type and a complete return type takes precedence over inferred error types.
The [propagation tests](../../tests/propagation.mjs) check the diagnostic location through both compiler entry points.

When siblings supply incompatible partial results, the checker revisits the conflicting expression with the earlier type information.
For example, callbacks returning `Ok 1` and `Ok false` in the same array point to `false` even if neither callback specifies the error type.
The [checker tests](../../compiler/program.test.dx) also cover reordered fields, discarded arguments and the locations of lambda annotations.

Local lambda input and result holes retain the enclosing generic parameters in editor queries.
The [pipeline tests](../../compiler/pipeline.test.dx) compare inferred and annotated Wasm for destructured parameters and empty array exits.
A closure captures names at its definition while its arguments resolve at the call site.
The [checker tests](../../compiler/program.test.dx) locate unresolved phantom parameters and reject evidence from unreachable expressions.

For a forwarding lambda used at multiple types, [editor queries](../../compiler/position.test.dx) distinguish the generic target, the local signature and each concrete use.
Passing one local parameter twice can link the generic target’s input and result types in the local signature.
A labeled call that only permutes local reads emits the same Wasm as the equivalent positional call.
Other reordered arguments still evaluate in written order.

For a partially annotated lambda input, a direct empty array points to the unresolved element hole in the annotation.
This applies to mutable and immutable arrays even when an alias reorders or drops type arguments.
A conflict with a fixed part of the annotation points to that part.
For an optional constructor field, a type query on `{:value}` shows the payload type and a definition query still finds the field.

Local getters and setters check the record owner and fixed type arguments at the call.
An unrelated record leaves unfilled receiver slots visible as `_` in the expected type.
Setter value errors follow the supplied argument through aliases and reordered wrappers.
An immutable or opaque field still reports the access inside the wrapper.
An array copy checks the source element type even for a fixed count of zero in an unused generic function.

Each written `_` in a constructor starts as an independent type variable.
If a nested alias discards a hole, the diagnostic points to that occurrence and names the enclosing constructor parameter.
If a local wrapper forwards one parameter to two fields, type queries show the shared type at both holes.
An incompatible field with a known type takes precedence over a missing type argument elsewhere in the record.

In a generic record constructor, the label of an optional field shows the stored option type.
The named value supplies its payload while a positional argument supplies the option itself.
For a local wrapper around a positional record or enum constructor, a conflicting operand points to the argument at the failing call.
The message identifies the underlying field or case slot even if the wrapper reorders its parameters.

Type queries on `(variant _ Ok x)` show the inferred enum type at `_`.
In a constructor such as `(new (Box _) x)`, the same query shows the inferred argument of `Box`.

Record construction and `with` updates report a delayed function at the incompatible field once the field type is known.
An identity function without a concrete input is displayed as `(-> T0 T0)`.
A later field can still supply a missing callback signature.

A [local array helper](../../tests/standalone/callback.test.dx) can infer callback inputs and empty values from a later destination or the expected array result.
Array copies use independent source and destination element types even through a forwarding lambda.

## Returning a local through a sequence

For a [local binding](../../.claude/skills/dx/references/types/partial.md), a final name can carry contextual type information to its initializer.
Follow the last step of nested `do` expressions and check that the binding still names the same declaration after later entries in `let/*`.
A field label alone does not introduce a new binding.
A wildcard never supplies this information.

Keep an initializer's resolved type because an earlier step can exit before the final name.
When inference lacks information, look through enclosing result positions for an expected type or the nearest partial type.
Check the original annotation and preserve its hole locations.
An unsuccessful retry stops at the initializer so outer bindings cannot repeat the same work.
The original binding stays in the program and its initializer runs once in source order.

## Inferring an array allocation

[Array allocations](../../.claude/skills/dx/references/standard-library/arrays.md) can infer a written `_` from an expected element type in `new-default`, `from-data` and `from-elements`.
The checker reports the type at the hole and checks that it supports the requested operation.

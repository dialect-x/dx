# Sharing partial result types

[Specification](../../spec.md) · [Type checking](index.md#type-checking) · [Glossary](../glossary.md)

[Nested generic calls](../../.claude/skills/dx/references/types/partial.md) carry partial result types through individual type parameters.
Repeated occurrences of a parameter and explicit type arguments can fill complementary holes.
The compiler checks the original constraints independently.

[Compound arguments](../../.claude/skills/dx/references/types/partial.md) pass known components to generic calls in function arguments and record fields.
`dx type` reports the inferred type at each underscore in an array literal’s element annotation.

[Deferred generic calls](../../.claude/skills/dx/references/types/partial.md) can use type information from later arguments and record fields.
Two calls passed to the same function can supply complementary components.
The runtime keeps written evaluation order and early exits.

[Record field inference](../../.claude/skills/dx/references/types/partial.md) shares known type components between calls in separate fields, including named fields and reordered aliases.
An empty array at the end of `do` can receive a type from a later operand.
Earlier statements keep their own type context.

[Array inference in branches](../../.claude/skills/dx/references/types/partial.md) lets an empty array in a local binding’s body, an `if` branch or a `match` arm use a sibling array or a later argument.
The checker retains lexical scope and excludes values after unconditional exits.

[Private helpers](../../.claude/skills/dx/references/language/pipelines.md) infer array elements across explicit returns and the final expression for both `_` and `(array/T _)` results.
When no exit determines an element type, the standalone checker points to the unresolved result hole.
For a partial enum result it follows the written order of the holes through aliases and reports a conflicting fixed payload type before a missing type.

The standalone checker reuses completed private results by defining namespace and name within one checking pass.
It follows dependencies on an explicit worklist so long chains of inferred results do not exhaust the Wasm call stack.

A later argument can also type both empty operands of `select`.
Its operands and condition still run in source order.

[Lambda results](../../.claude/skills/dx/references/types/callback-choice.md) infer array elements across explicit returns and the final expression.
Sibling callbacks in a conditional or array can supply the element type.
Captures and return destinations remain local to each lambda.
For nested callbacks the standalone checker reports an unsolved input at the parameter or its written type hole.
If a written result lacks evidence, it reports the unresolved result hole while preserving errors inside unrelated initializers.
An argument that exits cannot fill a hole in an applied callback’s local type or ascription.

When an `if` or `match` arm needs a callback parameter type, another arm can supply it.
The callback still infers its own result from its returns and final expression.
An empty array or an unconditional exit can use the sibling’s result type.
If both callbacks are valid but their types disagree, the diagnostic compares their signatures in source order.
For `select`, a known first callback can constrain the second operand directly.

[Generic callback results](../../.claude/skills/dx/references/types/callback-choice.md#partially-known-callback-results) can obtain array element types from later arguments, other callbacks and constructor fields.
This works when the signature names the entire array with a type parameter or spells out the array constructor.

The standalone checker keeps the first known callback parameter type when sibling branches supply a missing result.
A contradictory lambda annotation reports the later type even if both results are still unknown.
It follows the final expression of nested `let`, `let/*` and `do` forms to locate that annotation.
An inferred array copy points at the element that conflicts with the first array.

When two callbacks construct `Ok`, the standalone checker uses their shared input type before reporting a missing error type at the first unresolved constructor.
An [explicit return](../../tests/callback-results.test.dx) can supply the enum name and success type while the other callback supplies the error type.
The inferred signature survives a local alias and a call through a generic function.
The standalone compiler also accepts a callback whose only action is `trap` when the other callback can infer a result after learning its input.

An open type argument does not hide a conflict in a known enum payload.
For example, when `result/and-then` fixes the error type to `text/T`, the checker points at the boolean in `(variant result/T Err false)` even if the success type remains open.
After the error value is corrected, the checker can ask for the missing success type.

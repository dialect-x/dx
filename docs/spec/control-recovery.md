# Recovering control flow and scalar values

[Specification](../../spec.md) · [Wasm types and recovery](index.md#wasm-types-and-recovery) · [Glossary](../glossary.md)

The [Wasm reader](../../.claude/skills/dx/references/wasm-reader.md) recovers legacy `try` with ordered `catch` and `catch_all` handlers as ordinary dX exception handling.
The [execution checks](../../tests/wasm/catch-recovery/legacy.sh) cover block arguments, tag payloads and exceptions that escape a handler.
Legacy `delegate` and `rethrow` remain unsupported.

Wasm recovery preserves a [continuation switch](../../tests/wasm/continuation-bind-recovery/handoff.sh) even when its reply is empty.
Folding a null test keeps the producer of the reference and any traps from computing it.
Dropping an operand above a live reference preserves its type and the order of evaluation.
[Round trips](../../tests/wasm/cli-null-recovery/any.wast) compare these results, traps and reference identities with the original module.

[Wasm recovery](../../std/wasm.dx) evaluates tail-call arguments and dynamic targets under the original handlers.
A labeled block passes them to a call outside the handlers.
The [recovery tests](../../tests/wasm/values-recovery/protected.wast) check escaping tags and payloads, ordinary returns and 100,000 recursive calls.

[Exception recovery](../../std/wasm.dx) checks every `try_table` clause and emits handlers through the first catch-all in their original order.
An export selection omits tag imports used only by the skipped handlers.
The [execution tests](../../tests/wasm/catch-recovery/ordered.wast) cover repeated tags and verify the tags and payloads of rethrown exceptions.

[Tag recovery](../../.claude/skills/dx/references/wasm-reader/functions.md) preserves the selected function type of an exception or suspension tag.
The [link tests](../../tests/wasm/cli-callback-recovery/tags.sh) exchange original and rebuilt providers and clients in both directions.
A [suspension test](../../tests/wasm/continuation-link-recovery/request.dx) resumes the handler’s reply with the same named tag signature.

Multi-value tail calls check every result slot against its destination.
The reader binds the call once and widens each reference independently.
The native emitter forwards those results directly when the bindings stay in order and the conversions require no instructions.
Reordered, repeated or computed fields keep the normal lowering path.
A known null callback or incompatible table entry cannot hide an invalid tail result signature.

Branch table recovery checks the original stack against each destination, including the default.
Equal arity is required but reference slots may have different supertypes.
The reader emits each destination’s conversions separately and preserves the order of operand and selector evaluation.
The `gc-recovery` checks compare both label orders, loop backedges, function exits and mixed results with the original modules.

## Scalar operations and multi-value results

The [Wasm reader](../../std/wasm.dx) binds the low and high words of wide integer operations once in stack order.
The [native emitter](../../compiler/emit.dx) forwards both slots when a consumer takes the pair directly and keeps the allocation for first-class pairs.

The [Wasm reader](../../std/wasm.dx) can initialize a local with its first unconditional null assignment after checking the source heap type.
The [reader tests](../../tests/standalone/wasm.test.dx) preserve a tee result and a later reset inside a block.

[Wasm recovery](../../.claude/skills/dx/references/wasm-reader.md) preserves floating-point bits when a literal initializes a mutable local at function scope.
[Float tests](../../tests/wasm/float-recovery/run.sh) check that a later conditional write changes the local without changing an earlier read.

[Wasm recovery](../../.claude/skills/dx/references/wasm-reader.md) avoids duplicating a nonzero test before `select` and initializes a fresh mutable local from its first literal at function scope.
Parameter writes and resets inside branches and loops still occur at the original instruction.

[Wasm recovery](../../.claude/skills/dx/references/wasm-reader/aggregates.md) preserves direct arguments and results on either side of a descriptor link.
The [link tests](../../tests/callback-recovery.mjs) exercise imported functions, indirect calls and native results across modules.
The reader recognizes the compiler’s two-block descriptor test and recovers one `ref/test` so repeated builds keep the same number of tests and casts.
It also removes an unhinted conversion of a comparison or reference predicate to zero or one when that conversion would repeat on every rebuild.
For a nested local assigned once before every read, recovery can bind the value directly when every read stays inside the assigning scope.
Earlier arguments to a cast branch have the label’s declared types on both paths.
The [reader tests](../../tests/standalone/wasm.test.dx) check the label and the following `return` or `end` even when the branch is skipped.

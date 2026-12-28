# Branches, block exits and tail calls

[Specification](../../spec.md) · [Code generation](index.md#code-generation) · [Glossary](../glossary.md)

The [emitter](../../compiler/emit.dx) lets a suspension branch directly to an enclosing block when every argument including the captured continuation reaches the matching native slot unchanged.
[Continuation tests](../../tests/wasm/continuation-bind-recovery/handoff.sh) check direct transfers, computed handlers and switch clauses without labels.

The [emitter](../../compiler/emit.dx) forwards exception payloads straight to matching block labels when every arm passes its binders in order.
The [handler tests](../../tests/wasm/exceptions/ordered/ordered-forward.dx) check aliased tags, ordered pairs, outer values and labels with different result counts.

[Unconditional loops](../../compiler/emit.dx) omit the test for a literal `true` while keeping the break and continue targets.
The [Wasm interface tests](../../tests/wasm/frequency-recovery/run.sh) check that the loop frequency survives recovery and that a second recovery produces the same bytes.

[Consecutive integer matches](../../.claude/skills/dx/references/types/constructors.md#match-dispatch) can branch straight to surrounding blocks with a shared constant.
The [emission checks](../../tests/signatures.mjs) exercise every index of a 257-entry table, negative selectors and values above the last index.

A [match arm](../../tests/standalone/block.test.dx) that returns, throws or branches to a loop already leaves the current Wasm block.
The emitter can omit the final branch to the shared result when the arm ends in such a transfer or a tail call.
An ordinary match in tail position can return a selected value directly and let its wildcard result fall through to the caller.
This removes the shared result block and lets the binary writer combine adjacent stores and loads of the same local.
If the wildcard [already exits](../../compiler/pipeline.test.dx), an enclosing arm or explicit return can omit its own transfer.
A [pending sum](../../tests/standalone/block.test.dx) still needs the value from a wildcard that finishes normally.
A match used in pending arithmetic or a native result conversion still needs its join.
When a conditional returns on only one path, the other path must still deliver the arm value.
An ordinary call to an imported procedure still supplies a dX unit value after the call.
Wasm validation resumes at the end of a nested block.
When all arms return and the block result differs from the function result, the [outer path](../../compiler/pipeline.test.dx) still needs `unreachable`.

The [match emitter](../../compiler/emit.dx) uses UTF-16 lengths to skip impossible literal alternatives before testing full text equality.
Guards and bindings keep their original order and terminate each group.

The [pattern emitter](../../compiler/emit.dx) uses a conditional branch per alternative when no values need binding.
[Pattern tests](../../tests/standalone/pattern.test.dx) check that nested choices keep an outer alias and evaluate the guard once.

The [emitter](../../compiler/emit.dx) can turn a direct tail call to the same function specialization into a branch to a typed loop.
It evaluates changed arguments in source order before replacing any parameters.
[Recursive tests](../../tests/tail-recursion.test.dx) cover named arguments, captured values, early returns, reference identity and handler scope.
[Emission tests](../../compiler/pipeline.test.dx) check the loop and call site positions and retain calls with explicit hints.

## Tail position in blocks

The [block exit tests](../../tests/wasm/block-tails/results.wast) exercise 100,000 calls through labeled blocks with scalar and mixed-width results.
The tests check the following paths after independent Wasm validation.

| dX expression in a final block | Expected Wasm behavior |
|---|---|
| `(leave :done (scalar n))` inside an operand | A direct `return_call` bypasses the abandoned operand. |
| A final direct call in an `export/values` body | A `return_call` forwards the i32 and i64 results. |
| `(leave :done (table/call-values slots 0 [i32/T] Reply n))` | A `return_call_indirect` forwards both results. |
| `(leave :done (apply (ref/values target) n))` | A `return_call_ref` forwards both results. |

Calls inside a protected expression retain the handler.
A call supplying a block with work left after it returns normally.
[Branch recovery tests](../../tests/wasm/cli-callback-recovery/wide-block.sh) exercise conditional branches and [table dispatch](../../tests/wasm/catch-recovery/catching.wast) with mixed-width values.

## Dense matches and guarded bindings

[Dense matches](../../.claude/skills/dx/references/types/constructors.md#match-dispatch) can use one Wasm branch table for reordered i32 literals, alternatives or flat enum tags.
Tables that introduce one block per arm have at most 256 entries and at least half the slots occupied.
A zero-based sequence of unguarded literals followed by a wildcard can branch to existing block labels when every arm leaves with the same i32 constant or with `()`.
The emitter places the shared value below the selector and uses one table without an intermediate block for each arm.
Guards, sparse integer labels and nested payload tests keep ordered matching.
A run of at least twelve unguarded text literals can skip impossible UTF-16 lengths before checking equality in source order.
The emitter checks a shared length directly.
For different lengths up to 31 it uses the exact UTF-16 length as a branch table index.
If any literal is longer, the low five bits select one of at most 32 groups.
Only occupied groups need blocks.
An empty slot or an out-of-range index continues after the run.
Guards and bindings end the run.
Ordered matches and branch tables skip wildcard field reads while retaining the enum tag and payload cast checks.
Direct bindings save their field before the guard runs without testing the saved value.
When every field binds a name or ignores its value, the tag selects the branch that reads the payload.
A flat alternative writes each field directly into the shared local for its binding name.
This preserves the mapping when choices bind the same names in different orders.
An alternative with nested tests copies its bindings only after those tests pass.

The [emitter](../../compiler/emit.dx) tests a projected literal, integer interval or case without payloads directly on the Wasm stack.
A flat arm can keep a non-null reference local because the selected branch initializes it before the guard or body can read it.
A nested test can likewise keep a non-null temporary for its own use.
A binding or alias that crosses a conditional still needs defaultable storage and a non-null check when read as a required reference.

## Matches on fresh cases

When the subject constructs an enum case directly, the compiler can skip arms with a different tag and select an unguarded arm whose fields are names or wildcards.
It evaluates the arguments once in source order and binds the fields as ordinary locals without allocating the case.
The same rule applies to a direct call of a locally bound `variant/fn` when that binding supplies the match subject.
A wildcard for the whole case evaluates the subject for its effects.
A guard that can still fail, an alias for the case, an alternative or a nested test on a possible arm keeps the general matching path.

The checker follows generic calls in every arm before [local demand and emission](elimination.md) select the reachable code.
Discarding the result also discards unread locals in the selected body while retaining effects, traps and early exits.
The [constructor checks](../../tests/wasm/known-branches/constructor.dx) cover operand order, an escaping closure, a returned alias and recursive calls with two native results.

## Checked array reads

A two-arm match on [`array/maybe-get`](../../std/array.dx) can use the unsigned bounds test directly.
The compiler checks the helper body for the same array and index in the test and read.
This also covers immutable arrays and unsigned byte and 16-bit reads.
A [replacement helper](../../tests/wasm/module-inputs/last.dx) that reads a different index keeps its original call.

Both arguments run once in written order before the length test.
Only a successful lookup with a binding reads the element.
The [lookup loop](../../bench/workloads.md#checked-array-reads) needs no option allocations.
Reordered arguments, unresolved guards, aliases and nested patterns keep the ordinary path.
Mapped builds and explicit instruction hints retain the original call and branch sites.

For [`vector/maybe-get`](../../std/vector.dx), the compiler reads the occupied length and backing array from the same receiver after evaluating the index.
An [append in the index expression](../../tests/vector.test.dx) can replace the array and increase the length.
A separate length field cannot guarantee that a read is in bounds.
The [runtime checks](../../tests/wasm/known-branches/lookup.dx) use a buffer with an inconsistent length to verify that a discarded read can still trap.

## Boolean matches

A match on `true` and `false` lowers to a single conditional in either arm order when both guards are absent or folded away.
The checker still validates both arms before the command compiler removes unreachable code.

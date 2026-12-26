# Binary encoding and branch hints

[Specification](../../spec.md) · [Code generation](index.md#code-generation) · [Glossary](../glossary.md)

The [binary writer](../../compiler/binary.dx) uses exports to declare function references and emits a separate declaration for each remaining private target.
The [writer tests](../../compiler/binary.test.dx) cover aliases, reordered imports and a command entry hidden by its wrapper.

The [writer](../../compiler/binary.dx) records the result slots of direct native calls and shares eligible closed scalar signatures.
The [pipeline tests](../../compiler/pipeline.test.dx) check that a later reference still selects the same tail target.

For commands with at least 128 defined bodies, one wrapped entry, no other explicit externals, no tables and no failure readers, the writer reserves the wrapper signature after resolving imports.
It places each complete run of 32 newly interned private function signatures in one Wasm recursion group.
The runtime can register a group at once.
Each header costs two bytes and leaves all member indices in order.
The final partial run uses standalone types.
Imports and callbacks already have their own indices when grouping starts, so none acquire new siblings.
Modules and commands with additional function exports keep their original signature layout.

The [emitter](../../compiler/emit.dx) skips conversion of a unit result that cannot reach the native caller.
The [pipeline tests](../../compiler/pipeline.test.dx) distinguish a tail call and a trap from a conditional with one normal return.

The [binary writer](../../compiler/binary.dx) starts a native function directly when there are no text literals to prepare and no dX unit result to drop.
[Start function tests](../../tests/wasm/start-recovery/run.sh) check repeated recovery, instantiation and calls to a shared body.

[Named host calls](../../compiler/emit.dx) supply a dX unit after a zero-result import only when the caller uses that value.
[Command tests](../../tests/commands/command-references.sh) keep a typed `ref/func` adapter and a native `ref/values` entry for the same import.

The [binary writer](../../compiler/binary.dx) omits the unit result of an effectful operation when the next instruction drops it.
[Emitter tests](../../compiler/pipeline.test.dx) retain both writes in a sequence, the final unit value and literal zero offsets in data segments.

The [binary writer](../../compiler/binary.dx) checks resolved imports and export slots before shortening private markers in a module or command.
[Binary tests](../../compiler/binary.test.dx) check scalar aliases, canonical and nominal packed arrays, hidden reference functions and public tables and tags.
The [link tests](../../tests/commands/command-markers.sh) cover scalar signatures with type dependencies through a sibling, a parent or a nested recursion group.

The writer copies marker chunks on registration and records the type count and any private marker numbers before resolving call-target hints.
It measures the type section before expanding the markers directly into the final module.
The [boundary tests](../../compiler/binary.test.dx) check changes in the encoded section length, later sections and a hint that registers another type.

The [binary writer](../../compiler/binary.dx) combines a local store and its immediate read into `local.tee` after comparing the complete encoded index.
A [source marker](../../compiler/binary.test.dx) or [branch hint](../../tests/wasm/branch-hints/placement.dx) between them keeps the read separate.

## Prediction hints

The self-hosted compiler checks and emits [predicted indirect call targets](../../.claude/skills/dx/references/wasm-interop/hints.md#predicted-call-targets).
It assigns weights after reachability and import ordering, so metadata alone never keeps a function alive.
Recovery preserves weights alongside frequencies on table calls and typed reference calls.

The self-hosted compiler accepts [conditional frequencies](../../.claude/skills/dx/references/wasm-interop/hints.md#conditional-frequency) independently of branch direction.
Both hints follow the final opcode through local insertion and disappear together when a literal condition folds.
Expression recovery, declaration recovery and value flow analysis recognize the annotated forms.

The self-hosted compiler emits and recovers [loop frequencies](../../.claude/skills/dx/references/wasm-interop/hints.md#loop-frequency) on `while`.
Nested loops retain separate hints and transfers still resolve to the intended label.
A hint on the block type following the opcode is ignored.

The self-hosted compiler emits and recovers [call frequency hints](../../.claude/skills/dx/references/wasm-interop/hints.md#call-frequency) for `call` and `return_call`.
The same annotation covers `call_ref`, `return_call_ref`, `call_indirect` and `return_call_indirect`.
It follows the invocation when recovery resolves a known callback to a direct call.
The compiler computes offsets after emitting locals, argument spills and final indices.
The checker preserves partial generic results through the annotation.

The self-hosted compiler supports [function priorities](../../.claude/skills/dx/references/wasm-interop/hints.md#function-priorities) on `fn` and `fn/private`.
Recovery preserves both priority words and recomputes function indices after selection.
Unreachable functions contribute no priority metadata.

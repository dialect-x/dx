# Reuse of local values and layouts

[Specification](../../spec.md) · [Code generation](index.md#code-generation) · [Glossary](../glossary.md)

The [compiler](../../compiler/emit.dx) reuses an immutable local when a match reads its subject directly from that slot.
[Instruction tests](../../compiler/pipeline.test.dx) check the load and [runtime tests](../../tests/standalone/pattern.test.dx) capture a narrowed reference across a failed guard.

The [compiler](../../compiler/emit.dx) emits a final unguarded wildcard or binding as the result of a match.
A false guard skips the rest of its arm.
[Instruction checks](../../compiler/pipeline.test.dx) and [runtime tests](../../tests/standalone/pattern.test.dx) cover jump tables, ordered arms, references and outer exits.

A command preserves eager `select` evaluation while [dropping the unused value](../../compiler/emit.dx) when the condition has a known result.
The [execution tests](../../tests/wasm/known-selection/select-choice.dx) cover traps, early returns, mutable globals and repeated closure calls.

The [checker](../../compiler/demand.dx) and [command optimizer](../../compiler/fold.dx) skip a loop body when the completed condition must be false.
The [command tests](../../tests/wasm/known-selection/select-loop.dx) preserve traps, returns and jumps to enclosing loops.
The [loop model](../../verify/pattern.dx) checks calls during the condition and the first iteration.

The [emitter](../../compiler/emit.dx) combines predicates as it projects record, array and enum fields.
It evaluates every selected field in order and preserves the payload cast even when no predicate remains.
The [ABI tests](../../tests/wasm/booleans/check.dx) pass host booleans through aliases, array elements and enum payloads.
The [Wasm host](../../tests/wasm/booleans/host.wat) supplies noncanonical bits and the [probe](../../tests/wasm/booleans/probe.wat) exposes the exact integer results to the dX driver.
Run `tests/run-wasm.sh booleans` to check normalization and short-circuit traps without Node.

The [layout pass](../../compiler/layout.dx) and [local binding analysis](../../compiler/demand.dx) keep collision links in their existing records.
Lookups still compare the full type or the identity of the binding token.

The [pattern emitter](../../compiler/emit.dx) tests the tag of a flat enum case once before loading its bindings.
A [compiler test](../../compiler/pipeline.test.dx) checks the payload casts for ignored fields, bound fields and alternatives.

The [layout pass](../../compiler/layout.dx) uses null for a missing node or a type that needs further lowering.
A [compiler test](../../compiler/pipeline.test.dx) checks that nullable Wasm types keep their representation and recursive layouts preserve nominal and generic identities.

The [scalar emitter](../../compiler/emit.dx) descends into the left operand while saving the right operand and the instruction to emit.
A [compiler test](../../compiler/pipeline.test.dx) checks calls, a division that can trap and a final zero comparison in evaluation order.

The [pattern emitter](../../compiler/emit.dx) checks each nonempty enum payload after matching its tag.
The [emission checks](../../tests/signatures.mjs) exercise the same mismatched external value with ordered arms and with a branch table.

The [emitter](../../compiler/emit.dx) links pending local operations directly and normalizes boolean and unit parameters only at export boundaries.
Integer equality against a right-hand zero literal uses a Wasm zero test while preserving traps and effects in the other operand.

The [emitter](../../compiler/emit.dx) can encode operations on literal bits as typed constants.
These include assembling a 64-bit value from two words, extracting either word and reinterpreting between integers and floats.
The [literal tests](../../tests/standalone/literal.test.dx) check signaling NaN payloads and verify that dynamic operands still run once in source order.

The [emitter](../../compiler/emit.dx) writes the UTF-16 code units of shared test literals into their final pool offsets.
The [binary writer](../../compiler/binary.dx) writes ordinary literals directly into one passive data segment.
At eight or more literal globals the initializer calls a private helper for each array.
The helper returns the next byte offset by advancing twice the number of 16-bit units in the array.
Above 512 literal globals, private functions each fill at most 512 arrays and pass the byte offset to the next group.
This bounds the call chain the runtime compiles in each function. The initializer still drops the segment once before user startup.
[Raw byte checks](../../compiler/binary.test.dx) and [command tests](../../tests/dx-test.mjs) cover empty text, non-ASCII values and surrogate pairs.

The [binary writer](../../compiler/binary.dx) shortens nominal type markers when the types stay private.
[Binary tests](../../compiler/binary.test.dx) check chunk identity and [command tests](../../tests/commands/command-markers.sh) exchange values with separately compiled modules.
The [linking probes](../../verify/abi.md) check raw and optimized Wasm.

The [emitter](../../compiler/emit.dx) reads local operands directly and emits arguments already in parameter order without allocating a permutation array.
The [call tests](../../compiler/pipeline.test.dx) check that both ordered and reordered calls stop at an unconditional exit.

The emitter indexes checked bodies by declaration offset.
The specialization checker, effect checker and emitter group generic calls by this offset and the resolved constructors of each type argument and its immediate children.
The effect checker also distinguishes callback depth and case shape.
Full comparisons preserve declaration identity and the first reusable slot in discovery order.
The [pipeline checks](../../compiler/pipeline.test.dx) exercise unrelated declarations at the same offset and deeper type arguments with the same outer constructors.

WasmGC layout lookup groups concrete types by the resolved constructor and the constructors of its immediate arguments.
Full type equality distinguishes collisions, including nested specializations with the same outer arguments.

The [emitter](../../compiler/emit.dx) uses one overflow check for all fragments of a `text/format` expression.
Formats of two through four text operands share the length checks and copies in one private helper per arity.
For five through sixteen text operands, the compiler keeps the first call with a text literal inline and shares subsequent calls of that arity with a text literal.
A single site therefore avoids the extra call.
Each join allocates fresh storage and copies the actual array contents even for literal operands.
The caller evaluates the operands from left to right and can tail-call the helper.
The helper tail-calls the [UTF-16 validator](../../compiler/text-op.dx) after the last copy so a surrogate pair can span fragments.
The validator counts down from the result length and consumes a matching pair in one iteration.
It checks for a preceding unit before reading the high surrogate.
A single text operand keeps its identity.
Mixed formats, fully dynamic formats with more than four operands and formats with more than sixteen operands stay inline.
When a format starts with two text values, the first copy starts at zero and the second starts at the length of the first.
The [emission tests](../../tests/signatures.mjs) exercise both the signed length limit and a sum that wraps back to zero.

The [emitter](../../compiler/emit.dx) stores an ordinary single-element array literal in a Wasm local when every live use directly reads or writes index zero in the same function.
The slot takes the declared element type so later writes can store null after a non-null initializer.
[Singleton tests](../../tests/array-literals.test.dx) and [trap checks](../../tests/wasm/literal-arrays/reads.wast) cover evaluation order, shared captures and bounds.
[Recovered continuation code](../../tests/wasm/continuation-bind-recovery/globals.sh) can update a local through a branch and still run where stack switching cannot use GC.

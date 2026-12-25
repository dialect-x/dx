# Continuations, tags and suspension

[Specification](../../spec.md) · [Wasm types and recovery](index.md#wasm-types-and-recovery) · [Glossary](../glossary.md)

[Wasm recovery](../../std/wasm.dx) preserves typed continuation references in tag parameters and replies.
The tag, continuation and underlying function must each be a final root in a singleton recursion group.
The [continuation tests](../../tests/wasm/continuation-link-recovery/run.sh) link original and rebuilt modules in both directions and check payload and reply nullability separately.

[Continuation binding](../../.claude/skills/dx/references/wasm-interop/continuations.md#continuation-argument-inference) can now name a compatible destination through an expected type.
The checker shares parameter and result variance rules with declared native callbacks.
The [execution checks](../../tests/commands/proposals.sh) pass a bound continuation across a function boundary before resuming it.

The [Wasm reader](../../.claude/skills/dx/references/wasm-reader.md) recovers `cont.bind` even when the target narrows a remaining parameter or widens a result.
It writes `as` only when the target differs from the inferred continuation type.
The [round trips](../../tests/wasm/continuation-bind-recovery/variance.wat) preserve a dropped bind that traps and a mixed three-result resume.

A [suspension handler](../../.claude/skills/dx/references/wasm-interop/suspension.md#typing-a-captured-continuation) can now annotate its final binding with a non-null continuation type.
The compiler checks the reply inputs and native results before using that type for the Wasm handler label.
A bare name or `_` still infers the original type.

The [Wasm reader](../../.claude/skills/dx/references/wasm-reader.md) writes a typed suspension binder when a label changes the captured continuation's signature.
The [recovery tests](../../tests/wasm/continuation-bind-recovery/replies.sh) distinguish fresh captures from ordinary payload values and exercise nullable destinations.

[Named continuations](../../.claude/skills/dx/references/types/native.md#named-continuations) can refer to an inline signature or a declared callback.
They preserve their own open or final status and can share a `wasm/rec` group with the callback.
[Execution tests](../../tests/signatures.mjs) cover recursive jobs, generic binding and several results from a continuation returned by a callback.

The [Wasm reader](../../std/wasm.dx) recovers standalone open continuation roots over earlier anonymous function signatures.
Equivalent open roots share a declaration, while final continuations with the same parameters and results keep their own identity.
The [recovery tests](../../tests/wasm/continuation-bind-recovery/open.wat) exercise construction, binding across both kinds of roots and transfer to a nullable handler label.

The reader now recovers `cont.new` when its operand is a dynamic null-only function reference.
It ascribes the nullable callback type from the continuation without duplicating the operand.
The [trap tests](../../tests/wasm/continuation-bind-recovery/operands.sh) check that a table bounds failure precedes construction and a callback-producing call runs exactly once.

A [named continuation](../../.claude/skills/dx/references/types/native.md#named-continuations) can extend an open continuation with `:wasm/parent`.
The checker requires the same callback or a declared callback subtype and checks the full parent chain even for unused declarations.
It also checks parent order in an explicit `wasm/rec` group before any member reaches layout.
The [execution tests](../../tests/signatures.mjs) cover parent retention, widening across modules and binding in mutually recursive hierarchies.

A [standalone continuation](../../.claude/skills/dx/references/wasm-reader/continuations.md) can refer to an earlier open, derived or self-recursive callback.
Recovery preserves the callback’s declared parent and the continuation’s own finality.
The [link tests](../../tests/wasm/continuation-link-recovery/run.sh) resume a child callback through a parent signature and reject widening between unrelated continuations.

The [reader](../../.claude/skills/dx/references/wasm-reader/continuations.md) retains declared parents of standalone continuations.
It checks the callback at every step, keeps ancestors visible through exported records and widens a child at its use site.
The [recovery tests](../../tests/wasm/continuation-link-recovery/limits.sh) link independently compiled providers and consumers and check the nesting limit for parent chains.

A local or imported [Wasm tag](../../.claude/skills/dx/references/wasm-interop/exceptions.md#named-tag-signatures) can take its payload and replies from a named function type with `:wasm/type`.
Two positions in a recursion group keep distinct identities even if their signatures have equal slots.
The [link tests](../../tests/signatures.mjs) exchange exceptions between dX and independent Wasm modules and check native suspension replies.

The [Wasm reader](../../.claude/skills/dx/references/wasm-reader.md) can widen a child continuation from an immutable global and keep a narrower element segment when it initializes a parent table.
[Recovery tests](../../tests/wasm/continuation-recovery/copy.wat) copy and resume two independent continuations through a table and an array.
[Declaration tests](../../tests/standalone/wasm.test.dx) reject narrowing, mutable source globals and incompatible nullability.

The [Wasm reader](../../.claude/skills/dx/references/wasm-reader.md) recovers continuation construction, leading-argument binding and resumption with ordered label and switch handlers for supported callbacks with zero, one or multiple native results.

A pair pattern directly on [`cont/suspend`](../../.claude/skills/dx/references/wasm-interop/suspension.md#replying-to-a-suspension) or `cont/switch` binds native replies to locals.
The compiler drops ignored replies and constructs only the pairs still needed as values.
The [execution fixtures](../../tests/run-wasm.sh) cover complete and partial destructuring and a returned pair.
The [command tests](../../tests/commands/proposals.sh) check that a switch with all replies ignored still executes once.

The standalone compiler supports `cont/T`, `cont/new`, `cont/bind` and direct `cont/resume`.
Use `cont/type` or `cont/type/private` for a [named continuation](../../.claude/skills/dx/references/types/native.md#named-continuations) with a declared layout.
The expected type can select that declaration for construction, binding or a suspension handler.
A continuation can name an open parent with `:wasm/parent` if its callback matches or extends the parent callback.
Use `as` to widen an existing continuation explicitly.
A fresh generic callback can learn from the supplied arguments and the expected remaining signature.
Bindings consume their input even when they bind no arguments.
A destination signature may narrow the remaining parameter types and widen the native result types without changing either count.
The [runtime requirements](../../.claude/skills/dx/references/commands/targets.md) depend on the host and the Wasm features used by the callback.

Suspension tags can carry a payload and return zero, one or several values.
The standalone compiler supports `cont/suspend`, ordered `:on` handlers, `cont/resume-throw`, `cont/resume-throw-ref` and `cont/switch`.
A captured continuation accepts the tag replies and retains the original computation's native result signature by default.
The final `:on` binding can specify a non-null continuation with narrower inputs or wider results using `(name Type)`.
The standalone compiler can keep multiple results on the Wasm stack when an unguarded positional pattern binds or discards every result.
This also works across labeled block exits and resume handlers.
Only empty payloads can serve as switch tags.

## Handlers, injected exceptions and switching

When handlers exit, resume directly or construct fresh pairs, the compiler keeps multiple results on the stack through the handler boundary.
Handlers can transfer multiple payloads and a captured continuation through a block as native Wasm results.
The compiler flattens fresh pairs according to the nested binding pattern.
Mutable global reads capture the reference before later writes.
Recovery preserves `suspend` with local and imported tags, ordered payloads and zero, one or multiple replies.
Exceptional resumption can inject a tagged payload or forward a caught exception reference.
Both forms preserve handlers for subsequent suspensions.
Recovery also supports `switch` with a typed outgoing continuation.
Both the replies to the switch and the final results of the enclosing computation can independently contain zero, one or multiple values in declaration order.
The [handler checker](../../tests/wasm/continuation-bind-recovery/handler.dx) reads block signatures from the binary and checks the saved continuation’s input and result types.
The [suspension fixtures](../../tests/wasm/continuation-bind-recovery/suspension.sh) observe the worker’s counter after early exits, normal resumption and reuse traps.
[Local continuation checks](../../tests/wasm/continuation-bind-recovery/locals.sh) cover nullable defaults and traps on null or repeated resumption in Wasmtime.

# Matching, binding and pattern errors

[Specification](../../spec.md) · [Type checking](index.md#type-checking) · [Glossary](../glossary.md)

For each new match arm the [coverage checker](../../compiler/coverage.dx) first rules out earlier arms that cannot match the same inputs.
Different constructor tags, disjoint integer ranges, unequal text literals and incompatible array lengths can establish this even inside a payload.
For two array prefixes only the shared elements can conflict.
An earlier alternative remains relevant if any choice can overlap.
The checker combines all remaining rows in their original order to test reachability.
It keeps the complete set of retained rows for later arms and missing-case diagnostics.

[Array patterns](../../.claude/skills/dx/references/types/patterns.md) match exact lengths or a prefix ending in `:rest`.
Use [`:bytes`](../../.claude/skills/dx/references/types/patterns.md#byte-patterns) and [`:u16`](../../.claude/skills/dx/references/types/patterns.md#raw-16-bit-patterns) for unsigned packed slots in mutable or immutable arrays.
Mutable arrays accept `(:array first :rest tail)`, `(:bytes tag :rest payload)` and `(:u16 word :rest remaining)` according to their storage type.
A named suffix captures a fresh shallow copy of the subject's remaining elements before the guard runs.
Bare `:rest` and `:rest _` ignore the same suffix without allocating.
For computed bounds, `array/slice`, `byte-array/slice` and `u16-array/slice` return an optional copy of a half-open range.
The [hello script](../../examples/hello.dx) handles empty and nonempty arrays exhaustively without copying the remaining arguments.
The checker tracks coverage by length and element, checks the length before any element read and accounts for mutations in guards.
The [copy command](../../tests/fixtures/cli/copy.dx) handles zero, one and excess arguments this way.

[Checked type patterns](../../.claude/skills/dx/references/types/casts.md) test runtime identity before inspecting the contents of an erased reference.
In `(:is events/Count {valid true value n})`, an invalid count remains available to later arms, as do references of other types.
[Executable tests](../../tests/checked-patterns.test.dx) cover aliases through mutable guards, identical record layouts and nested type tests.

[Nullable patterns](../../.claude/skills/dx/references/types/nullable.md) check the contents of present references separately from null.
For example, `(non-null {valid true value n})` binds a field only after the record passes both tests.
[Executable examples](../../tests/nullable-patterns.test.dx) cover nested arrays, enum payloads and mutable guards.

[Packed record patterns](../../.claude/skills/dx/references/types/fields.md#packed-fields) check exhaustiveness and reachability over the field’s unsigned 8-bit or 16-bit range, including after guard mutations.
Extracted values retain type `i32/T`.

[Byte patterns](../../.claude/skills/dx/references/types/patterns.md#byte-patterns) support exact lengths, prefixes, guards and nested alternatives on `byte-array/T`.
The checker restricts patterns to 0 through 255 and binds each byte as `i32/T`.
The [Wasm reader](../../std/wasm.dx) and [WebSocket reader](../../std/websocket.dx) check headers directly on packed buffers.

[Pattern diagnostics](../../.claude/skills/dx/references/language/destructuring.md) point to the opening delimiter of a mismatched pair or record pattern and show the actual type.
The [resident checker tests](../../tests/check-session.mjs) compare repeated patterns after edits with fresh checks.

[Duplicate pattern diagnostics](../../.claude/skills/dx/references/language/destructuring.md) distinguish a repeated field from a repeated variable and point to the second occurrence.
The [discard tests](../../tests/discards.test.dx) cover repeated `_` and shadowing across separate bindings.

[Malformed pattern diagnostics](../../.claude/skills/dx/references/language/destructuring.md) point to the incorrect pair or entry, including inside nested patterns in imported files.
A missing record binding shows both shorthand and explicit renaming.

[Sequential binding diagnostics](../../.claude/skills/dx/references/language/destructuring.md) identify malformed `let/*` entries in source order before expansion.
The compiler distinguishes a missing list, an incomplete entry and an invalid binder.
The standalone checker reports the local name on initializer mismatches even when a nested binding or sequence supplies the value.

[Whole-pattern annotations](../../.claude/skills/dx/references/types/partial.md) guide pair and record initializers in `let` and `let/*`.
Named locals, pattern annotations and `as` share inference for generic calls.
A known component of the result can supply the element type of an empty array.

## Destructuring and nonlocal control

The self-hosted compiler checks [conditional pattern bindings](../../.claude/skills/dx/references/language/control.md) as a two-arm match.
In `(if/let pattern value then else)`, the subject runs once and only the successful branch sees the new bindings.
An optional `:when guard` after the value runs in the pattern scope only after a match.
A false guard selects the fallback in the outer scope.
The [boolean tests](../../tests/wasm/booleans/generate.dx) compare emitted bytes with explicit matches and check evaluation order.

The self-hosted compiler lowers [pattern loops](../../.claude/skills/dx/references/language/expressions.md#pattern-loops) to a loop with a match and an implicit break.
Run `tests/run-wasm.sh loops` to compare the emitted bytes for [pattern loops and explicit matches](../../tests/wasm/loops/generate.dx).
The [loop driver](../../tests/wasm/loops/check.dx) checks every cursor read and visit through exhaustion, nested transfers and guard failure.

The self-hosted [type and definition queries](../../.claude/skills/dx/references/commands/types.md) cover native tags, tables, globals and linear memories at declarations, uses and export targets.
Signatures preserve payload and reply order, unsigned table limits and global mutability.
Memory signatures show the address width, exact page limits, explicit page size and sharing.
The [position tests](../../compiler/position.test.dx) distinguish both operands of a memory copy and separate memory names from data segment names.
The [editor tests](../../tests/editor.mjs) change imported signatures without changing the client and compare fresh and resident replies.

An [irrefutable alias](../../.claude/skills/dx/references/language/control.md) binds a whole value alongside the parts selected by its pattern.
The self-hosted compiler accepts `(:as pattern name)` in local bindings and parameter lists.
The [call tests](../../tests/wasm/calls/alias.dx) check identity, closure capture and single evaluation.

The self-hosted compiler accepts [handler patterns](../../.claude/skills/dx/references/wasm-interop/exceptions.md#handler-patterns) in `catch`, `catch/ref` and suspension handlers.
Each tag payload retains one Wasm slot and the handler projects fields before executing its body.
[Exception tests](../../tests/wasm/exceptions/rethrow/pattern.dx) check captured field values, sibling inference and the identity of a rethrown exception.

[Fresh pair bindings](../../.claude/skills/dx/references/language/destructuring.md) can skip allocation for nested constructors, including `pair/make`.
Pattern reads follow all initializers, so a later mutation is visible through an earlier reference.
The [command tests](../../tests/wasm/aggregates/run.sh) compare binaries and exercise effects, traps and identity.

[Named record patterns](../../.claude/skills/dx/references/types/fields.md) can bind fields directly from fresh constructors and copies.
The compiler preserves evaluation order, delayed reads of nested mutable fields, packed storage conversions and visibility.
[Type queries](../../tests/fixtures/local-definitions.dx) cover shorthand, labels and renamed bindings.

## Diagnostics for literals and nullable patterns

A mismatched [literal pattern](../../.claude/skills/dx/references/types/match.md) reports the expected field type and the type of the literal.
The subject type distinguishes a nullable presence test from an enum constructor named `non-null`.

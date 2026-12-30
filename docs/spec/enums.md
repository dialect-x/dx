# Enum derivation and layout

[Specification](../../spec.md) · [Traits and generics](index.md#traits-and-generics) · [Glossary](../glossary.md)

[Enum values](../../.claude/skills/dx/references/standard-library/defaults.md#enumerating-cases) use `:derive [enum/Values]` on payload-free enums.
`((enum/values Unit))` returns a fresh array in declaration order.
The [measure command](../../tests/fixtures/cli/measure.dx) uses these cases for parsing, help and completion while choosing its own spellings.

[Defaulted choices](../../.claude/skills/dx/references/commands/choices.md) use `(enum/alternatives fallback)` with `enum/Values` and `equal/Eq`.
[Greet](../../tests/fixtures/cli/greet.dx) supplies its fallback once and keeps the other cases in declaration order.
[Array filtering](../../.claude/skills/dx/references/standard-library/packed.md#array-traversal) evaluates the predicate once per slot and returns a fresh array.

[Derived equality for payload-free enums](../../bench/enums.md#derived-enum-operations) compares two case tags directly.
The compiler retains the ordinary function call and evaluates both operands even for a single case.
Enums with payloads still compare the fields of the selected case.

[Derived hashing and ordering](../../bench/enums.md#derived-enum-operations) also use case tags for payload-free enums.
The hash is the declaration index starting at zero.
Ordering compares those indices, or returns `Equal` for a single case after evaluating both operands.
Payload mixing, lexicographic comparisons and handwritten implementations keep their existing behavior.

[Payload-free enum layout](../../bench/enums.md#derived-enum-operations) uses one WasmGC struct per enum.
Each construction still allocates a fresh reference with an immutable tag.
Imported types retain their owner, name, type arguments and case count in the recursion group.
Rebuild both sides of a Wasm interface that passes these types when upgrading from the previous layout.
Enums with payloads retain their separate case subtypes.
Each case can carry up to 9,999 payload fields because the tag occupies the first of the 10,000 [WasmGC struct fields](record-types.md).

[Derived enumeration](../../bench/enums.md#derived-enumeration) uses an array literal for up to eight cases and a counted loop for larger enums.
Every call creates a fresh array with one fresh value per case in declaration order.
The loop avoids the fixed array length limit enforced by V8.

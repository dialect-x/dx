# Binary sections and debug names

[Specification](../../spec.md) · [Wasm types and recovery](index.md#wasm-types-and-recovery) · [Glossary](../glossary.md)

The [Wasm reader](../../std/wasm.dx) searches section lists directly and propagates integer decoding errors at the read site.
[Recovery tests](../../tests/gc-recovery.mjs) rebuild a function index reader twice and check the offset of a truncated index.

[dx size](../../.claude/skills/dx/references/commands/wasm.md#measuring-wasm-sections) prints the top-level directory in binary order, including repeated custom and component sections.
The [command](../../tools/size.dx) resolves every custom name before writing a table or JSON Lines.
The [section size checks](../../tests/commands/size.sh) compare offsets and sizes with `wasm-tools objdump` on a module whose start function traps.

`wasm/component-exports` reads the top-level component export names, kinds and indices in binary order.
It includes exports across repeated sections, checks entry framing and leaves nested components opaque.
The reader skips type ascriptions and does not validate their index references.
`wasm/component-imports` reads external names and kinds from the top-level component import sections.
The launcher uses it to reject imports in a provider used for composition and in the resulting guest.
The [provider checker](providers.md#checking-a-provider) requires the advertised interface name to be an actual exported instance before checking its WIT signatures.

With `--functions`, the command reports each defined core body in module order.
Both ordinary and exact function imports contribute to the index of the first definition.
The byte range includes local declarations and instructions and excludes the length prefix.
The [debug name index](../../.claude/skills/dx/references/wasm-reader/names.md) keeps names independent of exports.

`wasm/defined-tables` reads the table section in declaration order, excluding imported tables.
Each `DefinedTable` contains its reference type, limits and an optional list of initializer instructions including the final `End`.
An explicit initializer starts with bytes `0x40 0x00` before the table type.
The reader bounds each expression to the table section and reports malformed prefixes, descriptors, instructions and trailing data through `TableError`.
[Element segments](../../.claude/skills/dx/references/wasm-reader/elements.md) apply separately.

`wasm/defined-globals` reads the global section in declaration order, excluding imports.
Each `DefinedGlobal` contains its `ValueType`, a mutability flag and the initializer instructions through the final `End`.
Malformed descriptors, instructions and trailing data produce a `GlobalSectionError`.
The [reader](../../.claude/skills/dx/references/wasm-reader/locals.md) reports the written initializer before any start function executes.

[Binary recovery](../../tools/recover.dx) reads stdin without a directory grant.
The [installed launcher](../../tests/release-project.sh) uses the bundled reader by default.
A checkout, an explicit compiler or a missing bundle entry makes the [launcher](../../tools/stream.sh) verify a cached reader or build a private copy before consuming input.
For WAT it stages the output of one `wasm-tools parse` invocation and passes only a successful result to the reader.
The command and the [in-memory test reader](../../tools/wasm-to-dx.dx) use the same [source formatter and diagnostics](../../tools/recovery.dx).
The [launcher tests](../../tests/launcher.mjs) exercise cold and warm requests with Node blocked and invalidate a cached command after a same-size edit to an imported module.

The [Wasm library](../../.claude/skills/dx/references/wasm-reader/metadata.md#target-features) reads and writes ordered `target_features` metadata.
The [dX inspector](../../tools/wasm-features.dx) lists the declarations from stdin without running the module.

[Wasm recovery](../../tools/wasm-to-dx.dx) transfers module bytes, export names and recovered text through a single 64 KiB page.
The reader uses `export/values` for the unit-returning `copy-input` and `copy-text` functions so dX clients can [import them with empty result lists](../../.claude/skills/dx/references/wasm-interop/imports.md).
The [recovery benchmark](../../bench/emission.md#wasm-source-recovery) measures dX processing and the complete transfer separately.

Use `dx recover module.wat` for WebAssembly text or `dx recover module.wasm` for a binary.
A one-shot core module or command build can write Wasm or WAT to stdout with `-o -`.
For example, `dx build --module counter.dx -o - | dx recover - increment` recovers one export without an intermediate file.
Use `dx recover --wat -` to read text from stdin.
Only WAT input needs `wasm-tools parse`.
Both inputs use the same dX reader and export selection.
The [recovery tests](../../tests/commands/recover-format.sh) rebuild whole modules and selected exports and compare their results.

[Producer metadata](../../.claude/skills/dx/references/wasm-reader/metadata.md#producer-metadata) is optional.
`wasm/producers` reads ordered fields from all matching sections and `wasm/encode-producers` writes one complete custom section.
Both preserve duplicate names and empty versions.

`wasm/target-features` reads used and disallowed features in section order and `wasm/encode-target-features` emits a single section.
These declarations preserve unfamiliar names and carry no authority to change the enabled Wasm proposals.

[Wasm debug names](../../.claude/skills/dx/references/wasm-reader/sections.md) now cover types, struct fields, control labels, element segments and data segments.
The reader checks nested maps independently for each owner and reports malformed metadata at its byte offset.

[Segment recovery](../../.claude/skills/dx/references/wasm-reader/sections.md) preserves eligible data and passive element names across declarations, bulk operations, array construction and initialization and drops.
Positional fallback labels retain the original segment indices.

[Struct field recovery](../../.claude/skills/dx/references/wasm-reader/aggregates.md) shares field labels across equivalent Wasm types.
Debug names affect declarations and field accesses only after the reader determines structural identity.
For `ref.test`, `ref.cast`, `br_on_cast` and `br_on_cast_fail`, a concrete operand can prove ordinary membership by its parent chain.
An exact target still requires dynamic identity.
For a dynamic check using a structural layout, the reader marks the target group and earlier groups providing parents or nested record fields with `:wasm/structural`.
Every named member of those groups must be a record or declared array with [checked immutable storage](../../.claude/skills/dx/references/types/subtyping.md).
The reader preserves a trailing compact marker only when no retained code or declaration needs its callback type, including through an equivalent group.
A record field or array element containing an [abstract GC reference](record-types.md) retains its heap and nullability even in an unused sibling.
An immutable record field can reference the record itself or any sibling record in the same [structural group](recursive-types.md).
It can also reference a [supported numeric array or anonymous native callback](record-types.md).
The reader preserves the callback signature, array element type and mutability, nullability and exactness.
[Branch tests](../../tests/wasm/cli-null-recovery/downcast.wast) distinguish a final record from its open parent and a separate root with the same fields.

[Wasm record and array names](../../.claude/skills/dx/references/wasm-reader/aggregates.md) survive recovery for singleton groups.
GC slot equality and recursive array checks use typed references independently of their source names.
Booleans can now be map keys and participate in derived hashes.

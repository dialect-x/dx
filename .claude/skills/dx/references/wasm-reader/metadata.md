# Components, custom sections and feature metadata

[Documentation](../../../../../docs/index.md) · [Reading and recovering Wasm](../wasm-reader.md) · [Glossary](../../../../../docs/glossary.md)

Run `./dx recover FILE` to recover every supported export in binary order, or add export names to recover a subset.
For a `.wat` file or explicit `--wat` input, the launcher runs `wasm-tools parse` before passing the assembled bytes to the same reader.
WAT comments are lost during assembly and reader offsets refer to binary bytes.
The installed command uses the same bundled [dX reader](../../../../../tools/recover.dx) for both formats.
In a checkout or with an explicit compiler, the launcher verifies a cached reader or builds a private copy before reading the input.
The script reads bytes from stdin without a directory grant and receives the cast mode before the export names.
It shares [source recovery and diagnostics](../../../../../tools/recovery.dx) with the [in-memory reader](../../../../../tools/wasm-to-dx.dx).
Pass `-` for binary stdin or `--wat -` for WAT stdin.
Use `./dx recover --compiler dx.wasm FILE [EXPORT ...]` to build the reader.
An explicit compiler takes precedence over the absolute path in `DX_COMPILER`.
An unsupported export in the selection fails the command before it writes source.

By default, `br_on_cast` and `br_on_cast_fail` require a target reference type that is a subtype of the written source.
Pass `--custom-descriptors` before the input file to allow a target in the same heap hierarchy, including a sibling type or a nullable target for a non-null source.
The ordinary branch opcodes do not encode which rule the producer used.
The option preserves the checks on the actual operand, the label arguments and the fallthrough result.
From dX, pass `:custom-descriptors true` to `wasm/expression`, `wasm/declaration`, `wasm/declarations` or `wasm/all-declarations`.

To inspect a module from dX, import `std/wasm` and pass its bytes to the reader.
The [implementation](../../../../../std/wasm.dx) and [round-trip tests](../../../../../tests/wasm-sections.mjs) cover the supported instructions.

The reader uses [std/leb128](../standard-library/encoding.md#leb128) for u32 lengths and indices, u64 memory limits and offsets, signed constants and 33-bit block and heap types.
Preserve the absolute byte offset when translating codec errors into Wasm errors.

The reader matches the [byte prefix](../types/patterns.md#byte-patterns) `(:bytes 0 97 115 109 1 0 0 0 :rest)` and starts reading sections at offset 8.
Fewer than four bytes gives `UnexpectedEnd 0`.
With four or more bytes, a wrong magic gives `InvalidMagic 0` even if the version is incomplete.
After a valid magic, a short version gives `UnexpectedEnd 4` and an unknown complete version gives `UnsupportedVersion 4`.

## Inspecting components

Call `wasm/component-sections` on bytes beginning with `0 97 115 109 13 0 1 0`.
Like `wasm/sections` for core modules, it returns `(result/T (list/T wasm/Section) wasm/ReadError)` with absolute byte offsets.
The [component binary format](https://github.com/WebAssembly/component-model/blob/main/design/mvp/Binary.md) allows repeated section IDs and preserves their order.
The reader recognizes IDs 0 through 12, including gated sections, and checks only the outer framing.
It leaves embedded modules, nested components and other payloads opaque.

Section 1 holds one core module with its own header.
Use the section’s `payload-offset` as `start` in `(byte-array/slice bytes start (+ start length))`.
Match `(Some module)` and inspect the buffer with `(wasm/sections module)`.
Section 4 contains another component and can be inspected with `wasm/component-sections`.
Offsets in the new result are relative to the sliced buffer.
Selecting a module by its position alone does not establish its role, resolve its imports or check its interface.

## Writing custom sections

`(wasm/encode-name name)` returns UTF-8 bytes prefixed with their unsigned LEB128 byte count.
`(wasm/encode-custom-section name payload)` returns an entire custom section including ID zero, the section size, the encoded name and a copy of the payload.
Append the result directly to a core Wasm module.
Both functions return `(result/T byte-array/T wasm/WriteError)`.
`InvalidText` carries the UTF-16 offset of a malformed name.
`SectionTooLarge` reports a size that would overflow a signed i32 byte count.

Use `(wasm/custom-section-name bytes section)` to read the label of a single directory entry without copying its payload.
It reports malformed labels through `NameSectionError` and returns `(Ok (None))` for non-custom sections.
The [size command](../commands/wasm.md#measuring-wasm-sections) uses this lookup for both modules and components.

Use `(wasm/custom-sections bytes name)` to get `(result/T (array/T byte-array/T) wasm/NameSectionError)`.
Each match contributes a fresh byte buffer after the section name, including zero-length payloads.
Matches retain binary order and an absent name yields an empty array.
Labels must be valid UTF-8 within their own section, including labels after a match.
Payloads remain opaque.
For just the first source map, `wasm/source-map-url` stops decoding labels at the first match after checking module framing.

Run `tests/run-wasm.sh wasm-sections wasm-interface` for debug names, source maps and comparisons against `WebAssembly.Module.customSections`.

The [source-map encoder](../../../../../tools/source-map.dx) first encodes the escaped URL as a Wasm name and then wraps those bytes in a section called `sourceMappingURL`.
Test section size boundaries and Unicode names with `tests/run-wasm.sh wasm-interface`.
Run `tests/commands.sh source-map` for the build path.

## Producer metadata

Use `(wasm/producers bytes)` to read the fields of every `producers` section in a core module.
The result is `(result/T (array/T wasm/ProducerField) wasm/NameSectionError)`.
An absent section yields an empty array.
Each field has a `name` and an array of `values`.
Each `wasm/Producer` has a `name` and a `version`, which may be empty.

Field names are open text so unfamiliar fields survive decoding.
The reader keeps order and duplicates, including repeated fields across sections.
It discards section boundaries.
Malformed strings, lengths and trailing bytes fail the whole read with an absolute byte offset.

Use `wasm/encode-producers` to write one complete custom section with the supplied fields.
Append the returned bytes to a module without adding a second section header.
An empty field array encodes a zero field count.
`InvalidText` identifies a UTF-16 offset within the offending string.

```dx
(import std/wasm)

(test "encode the source language without a version"
  (let/* [
    (languages (array/literal _ (new wasm/Producer "dX" "")))
    (fields (array/literal _ (new wasm/ProducerField "language" languages)))]
    (match (wasm/encode-producers fields)
      ((Ok (:bytes 0 25 9 :rest)) true)
      (_ false))))
```

## Target features

Inspect the declarations in a core Wasm binary without instantiating the module.

```sh
./dx run tools/wasm-features.dx < module.wasm
```

The filter prints one S-expression such as `(target-features (used "simd128") (disallowed "threads"))`.
An empty result prints `(target-features)`.
This metadata describes the producer's declarations.
It neither validates instructions nor changes the runtime's enabled proposals.

Use `(wasm/target-features bytes)` for a `(result/T (array/T wasm/TargetFeature) wasm/TargetFeatureError)`.
A `+` entry becomes `(Used name)` and a `-` entry becomes `(Disallowed name)`.
The reader keeps unknown feature names, duplicate entries and their binary order across all `target_features` sections.
It returns an empty array when no features are declared.
A malformed name, count, length or trailing byte produces `(Metadata error)` with a `wasm/NameSectionError`.
An unsupported prefix produces `(UnsupportedPrefix offset byte)` with the absolute byte offset and the unsigned prefix value.
Use `(wasm/custom-sections bytes "target_features")` to retrieve the raw payloads of unfamiliar encodings.

`wasm/encode-target-features` writes a complete custom section using canonical unsigned lengths.
A single canonical payload round-trips byte for byte.
Reading several sections and writing their entries together yields one section.

```dx
(import std/wasm)
(import std/array)
(import std/byte-array)

(test "inspect a target feature declaration"
  (let/* [
    (features (array/literal wasm/TargetFeature (variant _ Used "simd128")))
    (section (match (wasm/encode-target-features features) ((Ok bytes) bytes) (_ (trap))))
    (header (byte-array/literal 0 97 115 109 1 0 0 0))]
    (match (byte-array/concat (array/literal _ header section))
      ((Some bytes) (match (wasm/target-features bytes) ((Ok (:array (Used "simd128"))) true) (_ false)))
      (_ false))))
```

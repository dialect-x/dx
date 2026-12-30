# JSON and typed encoders

[Specification](../../spec.md) · [Standard library](index.md#standard-library) · [Glossary](../glossary.md)

Run `tests/run-wasm.sh json` to check the [compiled provider](../../tests/wasm/json/provider.dx) against [independently constructed trees](../../tests/wasm/json/check.dx).
The [string checks](../../tests/wasm/json/string.dx) compare UTF-16 code units directly so an unpaired surrogate stays distinguishable from a replacement character.

The [compact JSON writer](../../std/json.dx) batches adjacent punctuation, string runs and escapes.
Each open container saves the next position in its parent so that siblings share one traversal frame.
The [writer benchmark](../../bench/workloads.md#json-writing) compares wide, nested and shared values.
The [heap check](../../tests/wasm/json/provider.dx) writes 65,536 nulls in 3 MiB with collection disabled.
[Encoding tests](../../tests/json-encode.test.dx) check long runs on both sides of an escape, duplicate members and exact error offsets in number tokens.

[JSON string operations](../../std/json.dx) scan ordinary UTF-16 runs together and size quoted strings before allocating the output.
The [reader](../../std/reader.dx) uses `json/try-skip-string-at` to validate strings during delimiter checks and test discovery without storing decoded text, even when the string contains escapes.
[Decoder tests](../../tests/json-decode.test.dx) check offsets across escapes and [encoder tests](../../tests/json-encode.test.dx) cover pairs next to unpaired surrogates.

The [JSON Lines examples](../../.claude/skills/dx/references/standard-library/decoding.md) report syntax errors in Unicode scalar columns.
[Chunk tests](../../tests/json-lines.test.dx) check split text, UTF-8, CRLF and early termination after errors.

The [JSON decoder](../../std/json.dx) shares one string scanner across standalone tokens, values and object keys.
It validates a plain prefix before copying it and decodes escapes into a packed UTF-16 buffer.
The [decoder tests](../../tests/json-decode.test.dx) cover a surrogate pair across buffer growth and the offset of an earlier unmatched surrogate.

A container starts accumulating a prefix only at the first comma.
The last element or member initializes the result array and the parser copies the prefix into place.
The [depth check](../../tests/wasm/json/provider.dx) parses and visits 65,536 singleton arrays on a fixed 5 MiB heap with collection disabled.
See the [reading benchmark](../../bench/workloads.md#json-reading) for larger documents.

[`json/try-elements`](../../.claude/skills/dx/references/standard-library/decoding.md#reading-one-array-element-at-a-time) uses the same parser with a frame that returns at each outer comma or closing bracket.
A comma requires another value and the pull after the last value validates the trailer.
The [iterator tests](../../tests/json-elements.test.dx) compare syntax offsets on truncated inputs and check which values reach the decoder.
The [fixed heap checks](../../tests/wasm/json/provider.dx) read the first number without collection and sum 65,537 numbers with deferred reference counting in the same 1 MiB limit.

[`json/try-array-chunks`](../../.claude/skills/dx/references/standard-library/decoding.md#reading-an-array-from-chunks) accepts a fallible stream of text chunks.
An element and delimiter in the current chunk use the same frame as `json/try-elements`.
For a split element, a scanner tracks nesting, quotes and escapes across chunks to find the outer delimiter.
The regular reader validates the joined fragments before decoding.
A 1 MiB fixed heap test reads 65,536 objects split inside strings.
The [CSV command](../guide/filters.md#stream-a-json-array-to-csv) uses the same field projection for array items and JSON Lines.

[`json/read-object`](../../.claude/skills/dx/references/standard-library/json.md) preserves duplicate members in source order and reports the half-open UTF-16 ranges of top-level keys and values.
`json/read-array` gives each top-level element its decoded value and original range, even for nested arrays and objects.
Use `:locate-nested-arrays true` on either reader to locate one extra level of array elements.
For object roots this includes the immediate elements of each array member.
The [nested settings mapper](data-imports.md#nested-arrays) uses these ranges to report invalid cells.
Use `(json/read-object source :locate-arrays true)` to locate the immediate items of array members without parsing the values twice.
The [settings mapper](data-imports.md) uses these ranges to diagnose incompatible elements.
Pass `:locate-fields true` to `json/read-object` for the immediate fields of object members such as the `port` in `{"server":{"port":80}}`.
Pass `:locate-field-arrays true` to retain those fields and the immediate elements of arrays in them.
The [settings mapper](data-imports.md#single-records) uses those ranges for field definitions and element diagnostics.
Pass `:locate-rows true` to either reader to retain the immediate fields of object elements, including their original key and value ranges.
Object roots also retain the containing array locations.
By default locations stop at the row fields.
Add `:locate-field-arrays true` to retain the immediate elements of array fields in rows.
On `json/read-array` this option also enables row locations.
On `json/read-object` it applies to rows when `:locate-rows true` is present.
Both functions locate tokens only after `json/read` validates the whole document.
A valid root of the wrong kind fails at its first token and syntax errors retain their original offsets.

[`json/equivalent`](../../.claude/skills/dx/references/standard-library/json.md#compare-json-values) compares decoded values after checking both inputs for duplicate keys and excessive depth.
It compares aligned members directly and indexes the remaining keys when their order differs.
Two-member objects need only a comparison with the other slot.
The [decimal comparison](../../std/decimal.dx) checks significant digits and subtracts exponent digits from right to left with a carry for the difference in decimal point positions.
This keeps [numbers with long exponents](../../tests/decimal.test.dx) exact without expanding them.
Run `./dx test --cases 1000 tests/json-equivalence.test.dx tests/decimal.test.dx` for generated field permutations and decimal point shifts.

[`json/merge-patch`](../../.claude/skills/dx/references/standard-library/json.md#apply-a-json-merge-patch) applies [RFC 7396](https://www.rfc-editor.org/rfc/rfc7396.html) after checking both inputs for duplicate keys and excessive depth.
Each patched object indexes changes by key when there are original members to match.
Survivors retain their order and additions follow the patch order.
Run `./dx test --cases 1000 tests/json-merge-patch.test.dx` for a comparison with sequential edits and a deep update with pending siblings.

The [JSON Pointer resolver](../../std/json-pointer.dx) looks up the plain string form of [RFC 6901](https://www.rfc-editor.org/rfc/rfc6901.html) on a decoded value.
[`json-pointer/of-tokens`](../../.claude/skills/dx/references/standard-library/json-pointer.md#build-a-pointer) constructs a pointer from decoded keys or a validation path.
It copies the displayed tokens and reports unpaired surrogates at UTF-16 offsets in the escaped spelling.
Construction preserves missing field names and leaves array index checks to lookup.
[`json-pointer/edit`](../../.claude/skills/dx/references/standard-library/json-pointer.md#edit-a-value) adds, replaces or removes a value after verifying the full path.
Only an addition can create the final member or append at the array length or `-`.
Removing the root leaves no document.
Other successful edits return a document and share unchanged branches with the input.
The [tests](../../tests/json-pointer.test.dx) check escapes, ambiguous fields, array bounds, sharing and deep traversal.

[`std/json-patch`](../../.claude/skills/dx/references/standard-library/json-pointer.md#apply-a-json-patch) decodes the six [JSON Patch operations](https://www.rfc-editor.org/rfc/rfc6902.html#section-4) before applying the sequence.
The [patch tests](../../tests/json-patch.test.dx) cover movement after removal, root absence, duplicate fields, nesting limits and exact tests.
The [filter](../guide/filters.md#edit-a-document-or-a-stream-of-records) edits one document or reuses the plan for an array or JSON Lines.
The [token writer proof](../../verify/pointer-law.md) checks how the emitted copy and escape paths preserve separators.

The [JSON Lines filter](https://github.com/dialect-x/app/blob/main/app/json-field.dx) parses its pointer and compacts an optional [default value](../guide/filters.md#stream-json-lines-and-csv) once before reading stdin.
A missing key, absent array element or traversal through a scalar uses the default when supplied.
Explicit nulls pass through unchanged.
Invalid index syntax and ambiguous pointer matches still fail at the offending line.

[`json/write-pretty`](../../.claude/skills/dx/references/standard-library/json.md#write-indented-json) uses the token spellings and errors of `json/write` without reparsing its output.
It preserves repeated members and indents the contents of nonempty containers by two spaces per level, up to 64 levels.
Both formatting paths copy spans of tokens into the writer’s packed output chunks.
The [lock generator](../../compiler/fetch-graph.dx) validates its serialized text with `json/try-format` because a lock must be readable again.

[`json/try-format`](../../.claude/skills/dx/references/standard-library/json.md#formatting-json-source) changes whitespace without rewriting tokens.
[format-json](https://github.com/dialect-x/app/blob/main/app/format-json.dx) previews by default, checks all inputs before replacing files and skips unchanged content.
Each replacement is independent and requires an explicit write flag.
Run `./dx test tests/json-format.test.dx` for the pure operation and the [application suite](https://github.com/dialect-x/app#check-a-change) for directory commands.

`json/decode-parsed` lifts a string parser into typed JSON decoding.
UUIDs, calendar dates, local date-times and timestamps support both JSON traits.
The [latest event command](https://github.com/dialect-x/app/blob/main/app/README.md#latest-event-per-uuid) groups JSON Lines by UUID and compares instants at nanosecond precision.

## Derivation and validation

[Typed JSON encoding](../../.claude/skills/dx/references/standard-library/json.md#typed-json-encoding) maps scalar values, containers and records to `json/T`.
Records can derive `json/Encode` with inferred field bounds.
A trailing [`:json/optional`](../../.claude/skills/dx/references/standard-library/decoding.md#optional-json-properties) on an option field maps absence of the key to the outer `None` in both directions.
For `Some`, the payload codec handles the value, including any intentional null.
[Presence tests](../../tests/json-optional.test.dx) cover field order, malformed payloads, generic aliases and nested options.
JSON-RPC uses explicit implementations to preserve omitted keys.
`json/write` accepts any encodable value directly and checks number tokens and JSON tree cycles.

[Enums](../../.claude/skills/dx/references/standard-library/decoding.md#json-for-enums) can derive `json/Encode` and `json/Decode` independently.
Bare constructors use their exact names as strings.
Constructors with payloads use arrays starting with the constructor name.
A decoder checks the field count before decoding the payload and reports errors at the original JSON indices.
[Round trips](../../tests/json-derive.test.dx) cover mixed, generic and recursive enums.

[Typed JSON decoders](../../.claude/skills/dx/references/standard-library/decoding.md) are ordinary dX functions.
Compose text, boolean, signed integer, nullable and array decoders with record constructors.
Structural errors preserve the field names and array indices leading to the problem.

`((json/read-as Type) source)` combines parsing and typed decoding.
Its `json/ReadError` distinguishes `Syntax` with a UTF-16 offset from `Decode` with a nested error.
[`json/read-located`](../../.claude/skills/dx/references/standard-library/json-locations.md) adds a source range to either error and follows a typed path only on failure.
The [JSON Lines totals command](../../tests/fixtures/cli/json-total.dx) reports the line and Unicode scalar column alongside the path to a rejected payment field.

`json/read-with` applies a supplied decoder to a complete document.
`json/try-lines` applies it to each line of a fallible text stream and stops at the first input, syntax or decoding error.
`Syntax` carries a one-based line and Unicode scalar column alongside the original zero-based UTF-16 offset within that line.
`Input` and `Decode` retain the line number and the original cause.
`json/LineError` implements `text/Display` when its upstream error does.
`json/format-line-error` takes a formatter for the upstream cause, such as [`cli/format-stdin-error`](../../std/cli.dx) for standard input.
Use `json/line-position` for the same coordinates when reading a single line.
The [JSON Lines to CSV filter](../../examples/json-csv.dx) uses `json/decode-fields` to select keys in order.
It requires all keys by default.
With `--missing TEXT` it uses the [missing field callback](../../.claude/skills/dx/references/standard-library/decoding.md) for each absent selection.
It writes null as an empty cell and reports non-scalar fields by line and path in both modes.

With [`--pointer`](../guide/filters.md#stream-json-lines-and-csv), the filter parses every column as a JSON Pointer before emitting the header.
It retains the spelling and order of the requested columns.
Pass `--no-header` to suppress the header in either key or pointer mode.
With this option an empty input produces no output.
Only [missing locations](../../.claude/skills/dx/references/standard-library/json-pointer.md#lookups) can use the fallback.
Lookup failures identify the input line, output column and failing token, all counted from one.
A failed row emits no partial record.

The self-hosted compiler supports [derived record defaults](../../.claude/skills/dx/references/standard-library/defaults.md#derived-record-defaults).
Written defaults and optional omissions take precedence over trait calls.
The checker rejects eager construction cycles, including cycles through generic parameters.
For a record containing `(map/T K V)`, deriving `default/T` requires `hash/Hash` for `K` and imposes no constraint on `V`.
If another field stores a required `K` directly, the key also needs `default/T`.
Run `./dx test tests/fixtures/default.dx` to exercise this extension.

[Record decoding](../../.claude/skills/dx/references/standard-library/decoding.md) supports `:derive [json/Decode]` and handwritten implementations.
The payments command decodes an entire batch before calculating its total.
Derived decoders require every unmarked key, accept explicit null for unmarked options and reject packed fields at compile time.
For configuration files, `json/decode-field-or-else` lets a handwritten decoder supply a lazy fallback for a missing key.
Present values still pass through the decoder and retain their full error paths.

[Custom JSON decoders](../../.claude/skills/dx/references/standard-library/decoders.md) can return `Validation` with a reason when an otherwise valid input violates a domain rule.
Combinators retain the field and index path.

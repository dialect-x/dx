# XML and CSV processing

[Specification](../../spec.md) · [Services and data](index.md#services-and-data) · [Glossary](../glossary.md)

The [XML library](../../std/xml.dx) selects elements on a direct path from the root by namespace URI and local name.
A [feed example](../../.claude/skills/dx/references/standard-library/markup.md#selecting-xml-elements) extracts entry titles across nested markup.
[XML tests](../../tests/xml.test.dx) cover deep paths, namespace changes, source spans and malformed input after the last match.

[XML tokenization](../../.claude/skills/dx/references/standard-library/markup.md#xml) preserves original source spans and resolves namespaces without host access.
[Element selection](../../.claude/skills/dx/references/standard-library/markup.md#selecting-xml-elements) matches paths from the root by namespace URI and local name without retaining the token array.

[XML tokens](../../std/xml.dx) preserve ordered mixed content, names, attributes and original UTF-16 spans.
The tokenizer uses an explicit element stack and persistent namespace scopes.
`xml/select` follows direct children in the same pass and returns each match's name, attributes, descendant text and full span.
A malformed suffix rejects the entire result.
[XML checks](../../tests/xml.test.dx) cover every truncated prefix of a mixed document, reserved bindings, reference decoding, duplicate expanded names and deep nesting.
DTDs and undeclared entities are rejected.

## CSV

The [CSV cursor](../../std/csv.dx) attaches a one-based record and field to syntax and input failures on a fallible stream.
The [column filter](../../app/csv-columns.dx) and [tape reader](../../pkg/technical-analysis/tape.dx) keep the original offset or cause alongside that position.

The [streaming benchmark](../../bench/README.md#streaming-selectors) checks the [CSV column selector](../../app/csv-columns.dx) and [JSON Lines field selector](../../app/json-field.dx) on 1,024 records each.
The [format checks](../../tests/commands/formats.sh) cover empty input, split UTF-8 sequences and partial output before an error in both script and compiled modes.

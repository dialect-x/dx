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
The [column filter](../../examples/csv-columns.dx) and [tape reader](../../support/vendor/technical-analysis/tape.dx) keep the original offset or cause alongside that position.

The [complete CSV reader](../../.claude/skills/dx/references/standard-library/markup.md#csv-source-ranges) returns decoded fields with half-open UTF-16 ranges for each field and record.
It uses the streaming parser for syntax and keeps blank records distinct from empty fields.
The column filter accepts repeated zero-based indices or repeated exact header names.
The [typed parser](../../.claude/skills/dx/references/commands/supplied-arguments.md#validate-combinations) rejects mixed or absent selections with exit status 2 before reading stdin.
Name selection consumes one header record and resolves it with `csv/try-columns` before emitting data.
A missing or ambiguous requested name fails even if no data follows the header.
A short data row supplies JSON `null` for each absent field.
See the [filter examples](../guide/filters.md#write-a-csv-row).
The [CSV to JSON Lines filter](../../examples/csv-json.dx) requires distinct nonempty names and an exact field count on every data record.
By default it reads a header, checks names after CSV unquoting and reports the second occurrence of a duplicate.
Explicit names are validated before reading stdin and make the first record data.
Invalid arguments exit with status 2 and malformed records exit with status 1.
It writes one object per data record in column order with every value encoded as a string.
Both filters use the same [input stream](../../examples/shared/csv-input.dx) and retain earlier output on failure.
Run `tests/commands.sh --native csv-json` to check the [examples and diagnostics](../../tests/commands/csv-json.sh) and delivery before EOF.

The [CSV tests](../../tests/csv.test.dx) compare field values and error offsets with the stream and recover the original field spellings.
Run `./dx test tests/csv.test.dx` to check scalar boundaries, lazy reads, terminal errors and writer round trips.
Run `tests/run-wasm.sh csv` to pass [malformed UTF-16](../../tests/wasm/csv/check.dx) across a Wasm module boundary and compare the encoded records with Python.
The [writer check](../../tests/wasm/csv/writer.dx) also exercises dense quoting on a 4 MiB heap and a row whose separators push it above 2147483647 UTF-16 units.
The writer rejects that length before allocating the output.
Run `./dx run tests/csv-output.dx | python3 tests/csv-reference.py` to check the [same corpus](../../tests/csv-fixture.dx) against Python’s CSV writer and strict reader without Node.

The [streaming benchmark](../../bench/launch.md#streaming-selectors) checks the [CSV column selector](../../examples/csv-columns.dx) and [JSON Lines field selector](https://github.com/dialect-x/app/blob/main/app/json-field.dx) on 1,024 records each.
The [format checks](../../tests/commands/formats.sh) cover empty input, split UTF-8 sequences and partial output before an error in both script and compiled modes.

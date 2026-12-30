# Filter files and streams

[Documentation](../index.md#walkthroughs) · [Quick start](../../README.md#quick-start) · [Glossary](../glossary.md)

To try the four CSV and JSON filters outside a checkout, [run an installed example](installation.md#run-an-installed-example) with dX v0.23.0 or later.
Replace `./dx run examples/json-csv.dx` with `dx run --example json-csv` and put any directory grant before `--example`.

Run commands beginning with `./dx` in the compiler checkout.
For commands such as `dx run app/latest.dx`, use an installed `dx` from the root of [dialect-x/app](https://github.com/dialect-x/app).
Paths under `app/` belong to that repository.

## Select a semantic version

To select the highest [semantic version](../../.claude/skills/dx/references/standard-library/identity.md#semantic-versions) from a stream, pass one version per line to [latest](https://github.com/dialect-x/app/blob/main/app/latest.dx).

```sh
printf '%s\n' '1.2.0-rc.2' '1.2.0+linux' '1.2.0+mac' | dx run app/latest.dx
```

This prints `1.2.0+linux`.
Build metadata does not affect precedence, so the first version wins a tie.
Empty input or a malformed line exits with status 1 without printing a winner.

## Join two inputs by line

Use [paste](../../tests/fixtures/cli/paste.dx) to print corresponding lines from two UTF-8 files under the same directory grant.
Supply `-` on either side to read that input from stdin.

```sh
(
  work=$(mktemp -d)
  trap 'rm -rf -- "$work"' EXIT
  printf 'red\nblue\n' > "$work/colors"
  printf 'one\ntwo\nthree\n' | ./dx run --read-dir "$work" tests/fixtures/cli/paste.dx - colors -s '|'
)
```

```text
one|red
two|blue
three|
```

The default separator is a tab.
Use `--separator ''` to concatenate the fields directly.
The command emits each row as soon as both fields are available and uses an empty field once either input ends.
It accepts CR, LF and CRLF and emits one LF per row, including a final unterminated input line.
A read failure stops output before the affected row and preserves earlier rows.
Invalid UTF-8 diagnostics identify the input and its zero-based byte offset.

## Copy, encode and checksum bytes

The [copy script](../../tests/fixtures/cli/copy.dx) uses `cli/fold-stdin` to write each binary input chunk to stdout.
Try `printf 'Hello 🙂\n' | ./dx run tests/fixtures/cli/copy.dx`.
Pass a destination to stream binary input to a file, for example `./dx run --write-dir ./output tests/fixtures/cli/copy.dx saved.bin < input.bin`.
The [UTF-8 length script](../../tests/fixtures/cli/utf8-length.dx) decodes successive chunks, counts UTF-16 code units and reports the byte offset of invalid input.

The [Base64 command](https://github.com/dialect-x/app/blob/main/app/base64.dx) encodes binary stdin without line breaks.
Use `-d` to decode canonical padded Base64.
Decoding rejects whitespace, including a trailing newline.
By default, `-d` checks all input before writing bytes.
For bounded memory, use `-d --stream`.
This writes each complete group as it becomes available, so a later error can leave partial output.

```sh
printf 'hello' | dx run app/base64.dx
# aGVsbG8=
printf 'aGVsbG8=' | dx run app/base64.dx -d
# hello
```

The [checksum command](https://github.com/dialect-x/app/blob/main/app/checksum.dx) reads binary stdin in chunks and prints CRC-32 or Adler-32.
The [deflate command](https://github.com/dialect-x/app/blob/main/app/deflate.dx) writes deterministic gzip, zlib or raw DEFLATE streams.
The [inflate command](https://github.com/dialect-x/app/blob/main/app/inflate.dx) checks the entire gzip, zlib or raw DEFLATE input before writing output.
Both compression commands buffer their input and output.
The input and output limits default to 16 MiB and can be set independently up to 64 MiB.

Use [`std/zip`](../../.claude/skills/dx/references/standard-library/bytes.md#zip-archives) to read and write bounded archives of named files in memory.

```sh
printf '123456789' | dx run app/checksum.dx crc32
# cbf43926
printf 'hello' | dx run app/deflate.dx gzip | dx run app/inflate.dx gzip --limit 5
# hello
```

## Write a CSV row

The [CSV writer](../../tests/fixtures/cli/csv-row.dx) turns its arguments into one row.
The [column filter](../../examples/csv-columns.dx) reads CSV from stdin and prints one JSON array per row.
Indices start at zero.
Repeat a column to include it twice.
A missing field becomes `null` and an empty field stays `""`.

```sh
./dx run tests/fixtures/cli/csv-row.dx apple "red, green" | ./dx run examples/csv-columns.dx -c1 -c0 -c1 -c3
# ["red, green","apple","red, green",null]
```

To select by name, pass `-n` or `--name` for each field you want.
The first record supplies the header and is omitted from the output.
Each requested name must match exactly one header field, including case.
You can request the same field more than once.
Use names or indices in a single invocation.

```sh
printf 'id,item,price\n42,apple,3\n8,pear\n' | ./dx run examples/csv-columns.dx -n item --name=price
# ["apple","3"]
# ["pear",null]
```

## Convert CSV to JSON Lines

Use the [CSV to JSON Lines filter](../../examples/csv-json.dx) when a CSV file has a header and you want one object per data record.

```sh
printf 'id,name,notes\n0012,"Ada, Jr.",\n' | ./dx run examples/csv-json.dx
# {"id":"0012","name":"Ada, Jr.","notes":""}
```

Each cell becomes a JSON string.
Leading zeros, empty strings and the text `null` survive unchanged.
The filter keeps header order and escapes newlines inside quoted names or values.

By default the first record must supply distinct, nonempty names.
Each data record must have the same number of fields as the header.
A short or long record stops the filter at the first missing or extra field.
The diagnostic counts the header as record one and previously emitted objects remain on stdout.

For headerless data, list the column names as arguments.
The first record then becomes data and a stream with no records produces no output.
Use `--` before a name beginning with a dash.

```sh
printf '0012,"Ada, Jr."\n' | ./dx run examples/csv-json.dx id name
# {"id":"0012","name":"Ada, Jr."}
```

Pass `--no-header` to the [reverse filter](../../examples/json-csv.dx) to emit only data rows.
The following pipeline reverses the column order while keeping the leading zeros and quoting the comma.

```sh
printf '0012,"Ada, Jr."\n' |
  ./dx run examples/csv-json.dx id name |
  ./dx run examples/json-csv.dx --no-header name id
# "Ada, Jr.",0012
```

## Encode and validate JSON

For [typed JSON output](../../.claude/skills/dx/references/standard-library/json.md#typed-json-encoding), add `:derive [json/Encode]` to a record and call `(json/write value)`.
A custom encoder can rename or omit fields.
For [typed JSON input](../../.claude/skills/dx/references/standard-library/decoding.md), derive `json/Decode` and call `((json/read-as Type) source)`.
Syntax errors carry an offset.
Decoding errors preserve the field and array path.

After decoding, [typed validation](../../.claude/skills/dx/references/standard-library/validation.md) checks application rules.
The [configuration command](https://github.com/dialect-x/app/blob/main/app/check-config.dx) checks independent fields together and reports up to eight issues in server order.
Pass `--json` to get paths that a tool can follow without parsing diagnostic text.

```sh
printf '%s\n' '{"servers":[{"host":"","port":0}]}' | dx run app/check-config.dx --json
```

The command exits with status 1 and writes this report to standard error.

```json
{
  "issues": [
    {"path": ["servers", 0, "host"], "reason": "expected a nonempty host"},
    {"path": ["servers", 0, "port"], "reason": "expected a port from 1 through 65535"}
  ],
  "truncated": false
}
```

Run `dx run --read-dir ./configs app/check-directory.dx --json` to [check a directory](https://github.com/dialect-x/app/blob/main/app/README.md#validate-a-directory-of-server-configurations).
The checker reports each failing file and keeps going after a malformed record.
Preview [JSON formatting](https://github.com/dialect-x/app/blob/main/app/README.md#format-a-directory-of-json-files) with `dx run --read-dir ./configs app/format-json.dx`.
The formatter keeps duplicate keys, number spellings and string escapes intact.
Both directory commands support [JSON Lines diagnostics and progress](https://github.com/dialect-x/app/blob/main/app/README.md#directory-diagnostics-and-progress) on stderr with `--json --progress`.

The [JSON Lines totals command](../../tests/fixtures/cli/json-total.dx) checks each payment and adds up the paid amounts in cents.

```sh
printf '%s\n' '{"payments":[{"paid":true,"cents":125}]}' '{"payments":[{"paid":true,"cents":null}]}' | ./dx run tests/fixtures/cli/json-total.dx
```

The first line prints `125`.
The second reports `line 2, column 35: $["payments"][0]["cents"]: expected number, got null` on stderr and exits with status 1.

## Filter logs and convert time zones

The [log filter](https://github.com/dialect-x/app/blob/main/app/log-filter.dx) compares instants across UTC offsets.
It includes `--since`, excludes `--before` and keeps input order.
Use `--utc` to normalize the leading timestamp while preserving the message.

```sh
printf '%s\n' '2026-10-25T02:30:00+02:00 first' '2026-10-25T02:30:00+01:00 second' |
  dx run app/log-filter.dx --utc --since 2026-10-25T01:00:00Z
# 2026-10-25T01:30:00Z second
```

The [zone converter](../../tests/fixtures/cli/zone.dx) takes a single binary zone file on stdin.
These two instants are an hour apart even though both clocks read 02:30 in Zurich.
Use an installed TZif file or fetch the [pinned IANA data](../../.claude/skills/dx/references/standard-library/time.md#refreshing-time-zone-data) with dX, curl, tar and zic.

```sh
zones=$(tools/tzdata.sh)
./dx run tests/fixtures/cli/zone.dx 2026-10-25T00:30:00Z 2026-10-25T01:30:00Z < "$zones/Europe/Zurich"
# 2026-10-25T02:30:00+02:00
# 2026-10-25T02:30:00+01:00
```

Use `--resolve reject` for the reverse conversion from a local clock reading to UTC.
It reports an error if the local time was skipped or occurred twice.
Choose `earlier` or `later` to resolve those cases explicitly.
Use `compatible` to shift skipped readings forward by the size of the gap and pick the first occurrence of repeated readings.

```sh
./dx run tests/fixtures/cli/zone.dx --resolve later 2026-10-25T02:30:00 < "$zones/Europe/Zurich"
# 2026-10-25T01:30:00Z
./dx run tests/fixtures/cli/zone.dx --resolve compatible 2026-03-29T02:30:00 2026-10-25T02:30:00 < "$zones/Europe/Zurich"
# 2026-03-29T01:30:00Z
# 2026-10-25T00:30:00Z
```

## Stream JSON Lines and CSV

Select a field from a stream of JSON objects with the [JSON Lines filter](https://github.com/dialect-x/app/blob/main/app/json-field.dx).
Use `dx run app/json-field.dx --help` for usage or `-- -h` after the filename to select a key named `-h`.
Its handler uses [contextual variants](../../.claude/skills/dx/references/types/patterns.md#inferring-the-enum-name) to construct nested errors.

```sh
printf '%s\n' '{"id":42}' '{}' '{"id":null}' | dx run app/json-field.dx id
```

This prints `42` and `null` on separate lines.
Missing fields are skipped.
For duplicate keys the first match wins.

Pass `--pointer` to follow a [JSON Pointer](../../.claude/skills/dx/references/standard-library/json-pointer.md) through objects and arrays.

```sh
printf '%s\n' '{"servers":[{"port":443}]}' '{"servers":[]}' | dx run app/json-field.dx --pointer /servers/0/port
```

This prints `443`.
The command parses the pointer once before reading stdin.
An empty pointer selects the entire line's JSON value.
By default missing keys, out-of-range indices and paths through scalars produce no output for that line.
A duplicate match or invalid array index stops processing and reports the line and token numbers.

Pass `--default JSON` to emit one value for every input line, even when a key or path is missing.
A selected `null` remains `null`.
Quote JSON strings twice so the shell passes the double quotes to the command.

```sh
printf '%s\n' '{"id":42}' '{}' '{"id":null}' | dx run app/json-field.dx --default '"unknown"' id
# 42
# "unknown"
# null
```

To write a CSV table, give the [JSON Lines to CSV filter](../../examples/json-csv.dx) the keys in column order.

```sh
printf '%s\n' '{"id":42,"name":"Ada, Jr."}' '{"id":43,"name":null}' | ./dx run examples/json-csv.dx name id
```

```csv
name,id
"Ada, Jr.",42
,43
```

The filter writes each row as it arrives and preserves the original spelling of numbers.
Both `null` and an empty string produce an empty cell.
Use `--missing TEXT` to put a marker in each missing cell.
The CSV writer quotes that text like any other field.

```sh
printf '%s\n' '{"id":42}' '{"id":43,"name":null}' | ./dx run examples/json-csv.dx --missing 'not listed' name id
# name,id
# not listed,42
# ,43
```

By default a missing field stops the filter.
An array or object in a selected field always stops it.
The diagnostic on stderr includes the line number and field path.
Rows already written remain in the output.

Use `--pointer` to select nested fields or array elements.
Each column heading preserves the pointer you supplied, including escapes and repeated paths.

```sh
printf '%s\n' '{"order":{"id":7},"items":[{"name":"Ada, Jr."}]}' '{"order":{"id":8},"items":[]}' |
  ./dx run examples/json-csv.dx --pointer --missing NA /order/id /items/0/name
```

```csv
/order/id,/items/0/name
7,"Ada, Jr."
8,NA
```

The command parses all pointers before writing the header.
The empty pointer selects a scalar root.
A missing member, absent element or traversal through a scalar uses `--missing` if supplied.
An ambiguous key, invalid array index or selected container stops the conversion even when a fallback is available.

## Stream a JSON array to CSV

Use `--array` when a file or a service returns one array of records.
The array can span many lines.
Select columns by key or use `--pointer` for nested values.

```sh
./dx run examples/json-csv.dx --array --pointer --missing NA /id /customer/name <<'JSON'
[
  {"id":9007199254740993,"customer":{"name":"Iris, Jr."}},
  {"id":9007199254740994,"customer":{}}
]
JSON
```

```csv
/id,/customer/name
9007199254740993,"Iris, Jr."
9007199254740994,NA
```

The [reader](../../.claude/skills/dx/references/standard-library/decoding.md#reading-an-array-from-chunks) can emit a row as soon as it sees the next comma or the closing bracket.
Memory use depends on the largest record and input chunk.
A missing field or another decoding failure identifies the zero-based array index.
A syntax error gives the UTF-16 offset in the document.
If the input fails, earlier rows stay in the output and the command exits with status 1.
Check the exit status before using the file as a complete export.

## Combine files and stdin

With dX v0.23.0 or later, repeat `--input FILE` or `-i FILE` to process files in argument order.
The [CSV to JSON](../../examples/csv-json.dx), [column selection](../../examples/csv-columns.dx), [JSON to CSV](../../examples/json-csv.dx) and [JSON Patch](../../examples/json-patch.dx) commands read stdin when no inputs are listed.
Use `-i -` once to insert stdin between files.
Each file gets its own parser and the CSV header appears once.

The following Bash example reads an array from each source.
The directory grant applies only to files inside the temporary directory.

```bash
logs=$(mktemp -d)
printf '%s' '[{"id":1,"name":"east"}]' > "$logs/first.json"
printf '%s' '[{"id":3,"name":"west"}]' > "$logs/last.json"
printf '%s' '[{"id":2,"name":"desk,1"}]' |
  ./dx run --read-dir "$logs" examples/json-csv.dx --array \
    -i first.json -i - -i last.json id name
```

```csv
id,name
1,east
2,"desk,1"
3,west
```

For CSV sources, the first record of each file supplies the column names.
Use those names to join files with different column orders into one CSV table.

```bash
printf 'id,name\n0012,"Lee, Jo"' > "$logs/east.csv"
printf 'name,id\nAda,13' > "$logs/west.csv"
./dx run --read-dir "$logs" examples/csv-json.dx -i east.csv -i west.csv |
  ./dx run examples/json-csv.dx id name
```

```csv
id,name
0012,"Lee, Jo"
13,Ada
```

With `csv-json`, explicit names apply to every file and every row is data.
With `csv-columns`, use `--name` to look up each header independently or `--column` to include every record by index.

Each input can end without a newline.
Line numbers, array indices and byte offsets start over for each source.
A failed file is named on stderr and the command exits with status 1 after closing it.
Earlier output on stdout remains available and later inputs stay unopened.
Listing stdin twice is a usage error with status 2 before any output.

### Preview a few records

Add `--limit N` to stop after N data records across all inputs.
The command closes the active file and leaves later files unopened.
A pipe can stay open while the filter exits.
For example, the first row here is enough for a preview.

```sh
printf '%s\n' '{"id":1}' 'bad data' | ./dx run examples/json-csv.dx --limit 1 id
# id
# 1
```

A preview skips validation of later records and can finish before an array's closing bracket.
Use the command without a limit to validate the entire input.
A decoder may already have buffered more of the current chunk.

A CSV header used for names does not count.
Index selection and explicit names treat every row as data.
An array element, a JSON line or a complete document counts once, even if a patch removes the root.
A limit of zero opens no inputs and `json-csv` still prints its header unless you add `--no-header`.

### Save a report after success

Use `--output FILE` or `-o FILE` on any of the four filters to publish one file after all selected records succeed.
Grant a trusted directory with `--write-dir`.
The input and output paths are relative to that directory.
Omit the option or pass `-o -` to stream directly to stdout.

This example saves the three sources from [the array example](#combine-files-and-stdin) and then tries to replace the report with incomplete data.

```bash
printf '%s' '[{"id":2,"name":"desk,1"}]' |
  ./dx run --write-dir "$logs" examples/json-csv.dx --array \
    -i first.json -i - -i last.json -o report.csv id name
cat "$logs/report.csv"

printf '%s' '[{"id":4,"name":"south"},{"id":5}]' > "$logs/incomplete.json"
if ./dx run --write-dir "$logs" examples/json-csv.dx --array \
    -i first.json -i incomplete.json -o report.csv id name
then
  echo "Expected a missing name" >&2
  exit 1
fi
cat "$logs/report.csv"
```

Both reads show the same three rows.
The second command names `incomplete.json` and the missing field on stderr.
A [preview](#preview-a-few-records) publishes just the requested records, even if later data would fail.
Use a separate output name for previews you want to keep alongside a complete report.

The filter writes to a [new sibling](../../.claude/skills/dx/references/commands/streams.md#publish-a-stream-after-success) named `FILE.dx-stage` and closes it before renaming it over `FILE`.
An input may name the existing destination, which remains readable until the rename.
The filter rejects an input that points to the active stage and leaves an occupied stage untouched.
A final symlink at the destination is replaced, and the new file uses creation defaults for its permissions.
Use a private directory with no competing writers.
An interrupted process can leave a stage behind, so inspect it before retrying.

A filter can observe only the bytes it receives from stdin.
An upstream program that exits early may leave a valid prefix followed by an ordinary end of input.
When publication depends on that program's exit status, save its output separately and run the filter only after it succeeds.

## Edit a document or a stream of records

The [JSON Patch filter](../../examples/json-patch.dx) reads one document from stdin.
Supply a [patch](../../.claude/skills/dx/references/standard-library/json-pointer.md#apply-a-json-patch) as a JSON array of operations.
Use `test` before editing to ensure that the input still contains the value you expect.

```sh
printf '%s\n' '{"id":9007199254740993,"tags":["new"]}' |
  ./dx run examples/json-patch.dx '[
    {"op":"test","path":"/id","value":9007199254740993.0},
    {"op":"add","path":"/tags/-","value":"paid"}
  ]'
```

```json
{"id":9007199254740993,"tags":["new","paid"]}
```

To [update a directory](https://github.com/dialect-x/app/blob/main/app/README.md#patch-several-json-files), use the same operations with `app/patch-directory.dx`.
It checks all selected files before printing a preview or making changes with `--write`.

A failed operation reports its zero-based index on stderr and produces no result for that document.
Removing the root with `"path":""` produces no line.
Replacing it with `null` produces a line containing `null`.

Pass `--lines` to process JSON Lines or `--array` to edit each element of one array.
Each resulting document occupies one output line, so the next filter can start before the array ends.
Here the first item moves into its own column before the rest of the list is discarded.

```sh
printf '%s\n' '[{"order":9007199254740993,"items":["mug","tea"],"price":1.50},{"order":8,"items":["book"],"price":12}]' |
  ./dx run examples/json-patch.dx --array '[
    {"op":"move","from":"/items/0","path":"/first"},
    {"op":"remove","path":"/items"}
  ]' |
  ./dx run examples/json-csv.dx order first price
```

```csv
order,first,price
9007199254740993,mug,1.50
8,book,12
```

Use `set -o pipefail` in Bash to catch a failure in any stage.
The first error stops processing and leaves earlier rows in the output.
The default limit is 256 nested arrays or objects per document.
Use `--max-depth N` to adjust it.
Choose patches with care because repeated copies can increase the output size even at shallow depths.
For a complete example, [turn usage events into a session report](session-report.md#convert-an-event-stream) with exact counters and optional costs.

## Process numbers

The [rolling median](https://github.com/dialect-x/app/blob/main/app/median.dx) keeps a queue for arrival order and a [persistent ordered bag](../../.claude/skills/dx/references/standard-library/ordered.md) for rank queries.
It reads one signed integer per line and prints the lower median after each full window, counting duplicates.

```sh
printf '%s\n' 7 1 7 3 2 | dx run app/median.dx 3
# 7
# 3
# 3
```

For line-oriented input, the [number-lines script](../../tests/fixtures/cli/number-lines.dx) uses `cli/fold-stdin-lines`.
Try `printf 'first\r\nsecond' | ./dx run tests/fixtures/cli/number-lines.dx`.
It numbers both lines, including the unterminated final line.
To read a file, run `./dx run --read-dir . tests/fixtures/cli/number-lines.dx README.md`.

To read whitespace-separated decimal integers, try `printf '0012 -7' | ./dx run tests/fixtures/cli/read-integers.dx`.
The script prints each value on its own line and reports the first invalid or overflowing token with its one-based line and column.
A column counts Unicode scalar values.

With dX v0.23.0 or later, [the integer reader](../../tests/fixtures/cli/read-integers.dx) returns a typed error and uses `cli/or-exit` to print it and exit with status 1.
Run `printf '8 bad 9\n' | ./dx run tests/fixtures/cli/read-integers.dx` to see `8` on stdout and `line 1, column 3: invalid integer: bad` on stderr.
Use [the same pattern](../../.claude/skills/dx/references/commands/streams.md) after a file fold so the file closes before the command exits.

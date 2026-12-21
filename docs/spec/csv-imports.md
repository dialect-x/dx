# Import CSV columns

[Specification](../../spec.md#data-modules) · [JSON settings](data-imports.md) · [CSV reader](../../.claude/skills/dx/references/standard-library/markup.md#csv) · [Glossary](../glossary.md#content-mapper)

Save this table as `labels.csv` beside `main.dx`.

```csv
code,label
0012,Lemon
0021,"Apple, red"
```

In `main.dx`, import the table by its quoted path and call the getter for a column.

```dx
(import "labels.csv" :as fruit)
(import std/text)

(fn first [] bool/T
  (text/= (immutable-array/get (fruit/code) 0) "0012"))
```

Run `./dx check main.dx` or `./dx build --module main.dx -o main.wasm`.
The exported `first` function returns true.
Every cell is text, including `0012`.
A getter returns the same immutable array on each call.
The first data row has index zero.
A header with no data rows gives each column an empty array.

## Headers and rows

The first record supplies column names.
Each decoded header must be distinct and follow the [same naming rules as JSON keys](data-imports.md#values-and-names).
Double quotes delimit a field and doubled quotes inside it represent one quote.
Quoted fields can contain commas and line breaks.
A blank line has no fields and a quoted empty string has one.
The [CSV reader](../../std/csv.dx) reports malformed input in the original file.

Each data row must have the same number of fields as the header.
An extra field is diagnosed at its start.
A missing field is diagnosed at the end of the row.
The compiler checks the full table even if the program uses only one column.
A table can contain up to 10,000 data rows, the limit on a single Wasm fixed array literal.
The [mapper](../../compiler/content.dx) retains the header, the allowed rows and the first excess record to locate the limit error.
The reader still checks the remaining input for syntax errors.
A syntax error anywhere takes precedence over a missing header, then the row limit and finally the field counts.
Use [streaming CSV](../../.claude/skills/dx/references/standard-library/markup.md#csv) for larger files or data that changes at runtime.

## Checking a table directly

Run `./dx check labels.csv` to check the table before importing it.
Run `./dx type --with-definition labels.csv --select '(atom label)'` to find the header and its getter type, `(-> (immutable-array/T text/T))`.
A quoted header such as `"label"` matches the decoded name and keeps both quotes in the returned range.
Only the headers are searchable names.
Editor queries preserve the original file and reject structural patches.

To inspect cells without compiling a table, use the [read-only selector view](../../.claude/skills/dx/references/commands/search.md#inspecting-data-files).
For the example above, `./dx select --forms '(form row "0021")' labels.csv` prints `(row "0021" "Apple, red")`.
Positions in this view refer to the generated S-expression.

A direct `./dx build --module labels.csv -o labels.wasm` exports all columns as functions.
Import the file in dX to let the compiler discard unused columns.
The [path and library rules](data-imports.md#paths-and-edits) apply with the lowercase `.csv` extension.
An unquoted `(import labels.csv :as fruit)` reads a dX namespace from `labels.csv.dx`.
Commit the table with the source that imports it so `dx fetch` can pin its exact contents.

Run `./dx test tests/columns.test.dx` for a [working example](../../tests/columns.test.dx) with [multiline text](../../tests/fixtures/columns.csv).
The [compiler tests](../../compiler/content.test.dx) cover diagnostics, editor queries and edits to live and unused columns.

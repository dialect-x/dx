# CSV and XML

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Glossary](../../../../../docs/glossary.md)

## CSV

To embed fixed data at compile time, [import the table](../../../../../docs/spec/csv-imports.md) with a quoted path such as `(import "labels.csv" :as fruit)`.
To parse or write CSV at runtime, import `std/csv`.
A `csv/Row` is an alias for `(array/T text/T)`.
Use `(csv/write-row fields)` to produce text without a record terminator.
The writer quotes fields containing comma, double quote, CR or LF and doubles each embedded quote.
A zero-field row produces empty text.
A single empty field produces two quote characters.
The writer traps if the [encoded row](../../../../../docs/spec/xml.md) including commas and quotes exceeds 2147483647 UTF-16 units.
Append LF or CRLF to delimit each record, including a zero-field row.
See [csv-row.dx](../../../../../tests/fixtures/cli/csv-row.dx).

`(csv/rows chunks)` consumes an `(iter/T text/T)` and returns an `(iter/T (result/T csv/Row i64/T))`.
Each input chunk must be valid Unicode text.
For complete input with [source ranges](#csv-source-ranges), use `csv/read`.
Use `sexp/csv-view` to produce the [read-only view](../commands/search.md#inspecting-data-files) used by `dx select`.

Use `(csv/try-rows (cli/stdin-chunks))` to stream CSV from stdin.
Given a cursor of `(result/T text/T E)`, `csv/try-rows` yields `(result/T csv/Row (csv/ReadError E))`.
Match `(Syntax position at)` for a zero-based UTF-16 offset from the start of the stream or `(Input position cause)` for the original source failure.
A source error discards the unfinished row and stops the cursor.
A clean EOF completes a final unquoted field.

Both errors carry a `csv/Position` with a one-based `record` and `field`.
`text/format` prints a position as `record 2, field 3` for the third field in the second record.
A header counts as the first record and a blank record advances the record number.
A newline inside a quoted field changes neither number.
An error after a record separator points to field one of the next record.
The [CSV filter](../../../../../examples/csv-columns.dx) reports these one-based locations alongside the syntax offset or the original zero-based UTF-8 byte offset.
Select zero-based indices with `--column` or consume a header with `--name`.

Use `(csv/try-columns header names)` once before processing the remaining rows.
It returns zero-based indices in request order, including repetitions.
The first name that has no exact match produces `(Missing name)` and the first with multiple matches produces `(Ambiguous name)`.
Duplicates outside the requested columns do not affect the result.

The first pull starts reading.
The cursor retains unused text from the current chunk and accepts empty chunks.
CR, LF and CRLF separate records outside quoted fields, including CRLF split across chunks.
Quoted fields preserve these characters.
A blank record has zero fields.
A trailing comma adds an empty field.
Empty input has no records.
A final nonempty record needs no terminator.

A quote must open at the beginning of a field.
After a closing quote the reader accepts a doubled quote, comma, record terminator or end of input.
The first malformed record yields one `Err` with the zero-based UTF-16 offset across all chunks.
An unterminated quote reports the end offset.
Previously yielded rows remain available and later pulls return `None`.

### CSV source ranges

Use `(csv/read input)` for a complete document.
It returns `(result/T (array/T csv/LocatedRow) i32/T)` and treats every record alike, including a header if present.
A syntax error returns the zero-based UTF-16 offset of the first invalid code unit or the input length for an unterminated quote.

Use `(csv/visit-rows input send)` to receive one located record at a time without collecting the rows.
Pass `:limit count` to stop calling `send` after that many records while validating the rest.
A later syntax error leaves earlier calls to `send` in effect.

Use `(csv/read-prefix input count)` to keep at most the first `count` records with their ranges.
A nonpositive count keeps none.
This checks the entire document for syntax errors, including records after the prefix.
After reaching the limit, both readers validate the remaining input without constructing more rows or decoding field values.
Use `csv/rows` with `iter/take` to stop reading once you have enough records.

Each row has a `fields` array of `csv/LocatedField` values.
Rows and fields use zero-based UTF-16 offsets from the start of the input.
The half-open range `[start, end)` of a row includes its commas and excludes its record terminator.
A field's range excludes separators and preserves its original spelling, including enclosing quotes, doubled quotes and embedded newlines.
Its `value` contains the decoded text.
An unquoted empty field has an empty range and a quoted empty field spans both quotes.

```dx
(import std/csv)
(import std/text)

(test "a quoted CSV field keeps its original spelling"
  (let input "name,kind\r\n\"a\"\"b\",x\n"
    (match (csv/read input)
      ((Ok (:array _ {fields (:array name _)}))
        (and
          (text/= (get name value) "a\"b")
          (text/= (text/slice-code-units input (get name start) (get name end)) "\"a\"\"b\"")))
      (_ false))))

(test "a missing CSV field can be reported at the end of a short or blank row"
  (match (csv/read "name,note\r\nAda\r\n\r\n")
    ((Ok (:array _ {fields (:array _) end 14} {fields (:array) start 16 end 16})) true)
    (_ false)))
```

## XML

Use [std/xml](../../../../../std/xml.dx) to read one complete document from decoded text.
`xml/tokenize` returns `(result/T (array/T xml/Token) xml/Error)`.
It checks matching tags, a single root, namespace bindings and uniqueness of attributes by expanded name.
It uses [XML 1.0](https://www.w3.org/TR/xml/) character rules for all `1.x` declarations.
The encoding field is metadata because the caller already supplied text.
DTDs and undeclared entities fail without any file or network access.

```dx
(import std/xml)

(test "XML preserves mixed content and resolves the default namespace"
  (match (xml/tokenize "<p xmlns='urn:note'>a &amp; b<br/>c</p>")
    ((Ok (:array {kind (Start {local "p" uri "urn:note"} _ false)}
      {kind (Text "a & b")} {kind (Start {local "br" uri "urn:note"} _ true)}
      {kind (Text "c")} {kind (End {local "p"})})) true)
    (_ false)))
```

A `Start` carries a name, an ordered array of attributes and a flag for the empty tag syntax.
An empty tag has no separate `End`.
Names expose `written`, `prefix`, `local` and `uri`.
Compare `uri` and `local` to match a name regardless of the chosen prefix.
The [default namespace](https://www.w3.org/TR/xml-names/#defaulting) applies to elements and leaves unprefixed ordinary attributes without a namespace.
Namespace declarations remain in the attribute array.

`Text`, `Cdata`, `Comment`, `Instruction` and `Declaration` retain their places in the document.
The tokenizer skips an initial byte order mark.
Text and attribute values decode the five predefined entities and numeric character references.
Literal CRLF and CR become LF and literal whitespace in attributes becomes spaces.
Use `text/slice` with a token or attribute's `start` and exclusive `end` to recover its exact spelling.
These offsets and the error's `offset` count UTF-16 code units from zero in the original input.

### Selecting XML elements

Use `(xml/select source path)` to read matching elements in document order.
The first `xml/ExpandedName` in the path matches the root and each later step matches a direct child.
Give each step its namespace URI and local name.
Omitting `uri` in a named constructor such as `(new {local "testsuite"})` uses `""` for no namespace.
The prefix in the source can change between elements.
An empty path selects nothing.

For example, read the titles of feed entries while skipping the feed's own title.

```dx
(import std/text)
(import std/xml)

(test "entry titles keep mixed text and ignore the feed title"
  (let/* [
    (uri "http://www.w3.org/2005/Atom")
    (path (array/literal xml/ExpandedName
      (new {:uri local "feed"}) (new {:uri local "entry"}) (new {:uri local "title"})))
    (source (text/format "<feed xmlns='" uri "'><title>Project</title>"
      "<entry><title type='xhtml'><div xmlns='http://www.w3.org/1999/xhtml'>Ready <b>now</b></div></title></entry>"
      "<entry><title>Q&amp;A</title></entry></feed>"))]
    (match (xml/select source path)
      ((Ok (:array {text "Ready now"} {text "Q&A"})) true)
      (_ false))))
```

The result is `(result/T (array/T xml/Element) xml/Error)`.
Each element has a resolved `name`, ordered `attributes` and the original `start` and exclusive `end` offsets covering the entire element.
Its `text` joins decoded text and CDATA from the element and its descendants without adding separators.
Comments and processing instructions contribute no text.
The tokenizer checks the complete document in one pass, so an error after the last match still returns `Err`.

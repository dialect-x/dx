# Typed JSON decoding, maps and enums

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Glossary](../../../../../docs/glossary.md)

Use `((json/read-as Type) source)` to parse a complete document and decode it into a type implementing `json/Decode`.
When the expected type is known, write `(json/read-as source)`.
The result is `(result/T Type json/ReadError)`.

- `(Syntax offset)` gives the zero-based UTF-16 offset of a syntax error.
  The reader checks the entire document before running the decoder.
- `(Decode cause)` carries the original `json/DecodeError` including nested fields and indices.

Use `text/of` to display either error.
To highlight the rejected input, use [`json/read-located`](json-locations.md).

Use `uuid/T`, `date/T`, `datetime/T` and `timestamp/T` directly in derived records.
Each decoder requires a JSON string and applies the type’s usual parser after JSON escape processing.
A local date-time rejects offsets while a timestamp requires one.
A parser failure becomes `Validation` at the existing field or array path.
Offsets inside parser messages refer to the decoded string.

```dx
(import std/json)
(import std/text)
(import std/timestamp)
(import std/uuid)

(struct Event [(id uuid/T) (at timestamp/T)] :derive [json/Decode json/Encode])

(test "an event normalizes its UUID and UTC instant"
  (let source "{\"id\":\"01234567-89AB-4CDE-8012-3456789ABCDE\",\"at\":\"2024-03-01T00:30:00+01:00\"}"
    (match ((json/read-as Event) source)
      ((Ok event)
        (match (json/write event)
          ((Ok line) (text/= line "{\"id\":\"01234567-89ab-4cde-8012-3456789abcde\",\"at\":\"2024-02-29T23:30:00Z\"}"))
          (_ false)))
      (_ false))))
```

Use `(json/decode-parsed value try-parse)` to give another string-backed type the same behavior.
The parser returns a result whose error implements `text/Display`.
Its displayed message becomes part of the diagnostic, so avoid including sensitive inputs.
Pass `(as (json/Decoder Event) json/decode)` to `json/try-lines` to read typed records as in [latest-event](https://github.com/dialect-x/app/blob/main/app/latest-event.dx).

For a custom decoder use `(json/read-with source decoder)` on one document or `(json/try-lines chunks decoder)` on a stream such as `(cli/stdin-chunks)`.
The iterator accepts LF, CR and CRLF across chunks and reads a final unterminated line.
A blank line is a syntax error.
Iteration stops after yielding the first error.
Match `(Input line cause)` for an upstream failure or `(Decode line cause)` for a decoder error.
Both keep the original cause and count lines from one.
A syntax error yields `(Syntax position)` with a `json/LinePosition`.
Its `line` and Unicode scalar `column` start at one and its `offset` counts UTF-16 units from zero in the original line.
For example, the closing brace in `{"🙂🍋":}` is at column 7 and offset 8.
To display an offset from `json/read` or `json/read-with` on a single line, use `(json/line-position number source offset)`.

Use `(text/of error)` on a `(json/LineError E)` when `E` implements `text/Display`.
To describe an input source explicitly, pass a formatter to `json/format-line-error`.
For [standard input](../commands/streams.md), use `(json/format-line-error error cli/format-stdin-error)`.
The formatter runs only for `Input`, so syntax errors keep their scalar columns and decoder errors keep their JSON paths.

`(json/decode-fields keys decoder)` requires an object and applies the decoder to each requested field in order.
It preserves repeated selections, uses the first occurrence of each key and passes explicit nulls to the decoder.
Missing keys fail by default even with a nullable decoder.
Pass `:missing (lambda [key] ...)` to supply a decoded value for each absent selection.
Repeated absent keys call the function again in selection order.
Present fields still use the decoder, including explicit nulls.
See the [streaming CSV example](../../../../../examples/json-csv.dx).

```dx
(import std/array)
(import std/iter)
(import std/json)
(import std/result)

(test "a missing key stops the stream at its first bad record"
  (let/* [
    (chunks (iter/of-array (array/literal (result/T text/T i32/T)
      (variant _ Ok "{\"id\":42}\n{}\n{\"id\":43}"))))
    (decode (json/decode-fields (array/literal _ "id") json/decode-i32))]
    (match (array/of-iter (json/try-lines chunks decode))
      ((:array (Ok (:array 42)) (Err (Decode line (MissingField "id"))))
        (i64/= line (i64/literal "2")))
      (_ false))))
```

If you already have a `json/T` tree, call `((json/decode Type) value)` or let the expected result type select the decoder with `(json/decode value)`.
The [static trait method](../types/methods.md#static-trait-methods) behind this call is `(method/static json/Decode decode Type value)`.

```dx
(import std/json)
(import std/option)
(import std/text)

(struct (Page A) [(items (array/T A))] :derive [json/Decode json/Encode])
(struct Task [(name text/T) (owner (option/T text/T))] :derive [json/Decode json/Encode])

(test "decode a page of tasks"
  (match ((json/read-as (Page Task)) "{\"items\":[{\"name\":\"test\",\"owner\":null}]}")
    ((Ok page) (text/= (get (array/get (get page items) 0) name) "test"))
    (_ false)))
```

Built-in decoders cover text, booleans, signed i32 and i64 integers, finite f32 and f64 values, unit (JSON null) and raw `json/T` values.
Arrays, lists and vectors require a JSON array and decode items in order.
An option maps null to `None`.
A nested option or an option of unit cannot distinguish multiple representations of null.

A record deriving `json/Decode` requires an object even when it has no fields.
It reads the first occurrence of each key in declaration order, ignores extra keys and stops at the first error.
By default every key is required, including fields with constructor defaults or `:optional`.
Use [`:json/optional`](#optional-json-properties) on an option field to accept a missing key.
Use an explicit decoder to supply missing values, check invariants or choose a different enum representation.
Packed fields require an explicit decoder to avoid truncating unchecked input.
Deriving on an opaque type lets clients construct it from matching JSON.
Derive only when that is appropriate.

## Reading one array element at a time

Use `(json/try-elements source decoder)` to process a top-level array from text that is already in memory.
The iterator reads one complete element on demand and can release it before reading the next.
It keeps the source text until the iterator is exhausted or discarded.
For input arriving in chunks with one document per line, use `json/try-lines`.

```dx
(import std/iter)
(import std/json)

(test "sum quantities without collecting the orders"
  (let quantities (json/try-elements "[{\"qty\":2},{\"qty\":5}]"
    (lambda [order] (json/decode-field order "qty" json/decode-i32)))
    (match (iter/fold-results quantities 0 (lambda [sum qty] (+ sum qty)))
      ((Ok 7) true)
      (_ false))))
```

Each pull checks for a comma or closing bracket before passing a value to the decoder.
A missing delimiter prevents that value from being returned.
Use `((json/try-elements json/T) source json/decode)` for the original values with their number spellings and member order.

The first error ends iteration.
`Syntax` gives an absolute UTF-16 offset and `Decode` includes the zero-based element index for a rejected item.
A valid document of another kind gives `Decode` with `UnexpectedKind`.

Read through exhaustion to validate the trailer after the closing bracket.
A caller that stops early may already have used values from an invalid document.
Use `(json/read-with source (json/decode-array decoder))` when the whole document must pass syntax checks before any decoder runs.

```dx
(import std/iter)
(import std/json)

(test "a prefix can precede a syntax error"
  (let items (json/try-elements "[42,]" json/decode-i32)
    (and
      (match (iter/next items) ((Some (Ok 42)) true) (_ false))
      (match (iter/next items) ((Some (Err (Syntax 4))) true) (_ false))
      (match (iter/next items) ((None) true) (_ false)))))
```

## Reading an array from chunks

Use `(json/try-array-chunks chunks decoder)` for an array arriving from a file, pipe or network.
The input yields `(result/T text/T E)` chunks and can split strings, escapes, numbers and nested values.
The [CSV example](../../../../../examples/json-csv.dx) uses `cli/stdin-chunks` to handle split UTF-8 input.

```dx
(import std/array)
(import std/iter)
(import std/json)
(import std/result)
(import std/text)

(test "read a number split between chunks"
  (let chunks (iter/of-array (array/literal (result/T text/T unit/T)
    (variant _ Ok "[1,2") (variant _ Ok "3]")))
    (match (array/try-of-iter (json/try-array-chunks chunks json/decode-i32))
      ((Ok (:array 1 23)) true)
      (_ false))))
```

Pull through exhaustion to check the trailer and catch late input errors.
The reader keeps only the current input chunk and any fragments of the unfinished element.
Use `:limit N` to reject an element with more than `N` UTF-16 units from its first token up to its delimiter, including trailing whitespace.
The default is 2,147,483,647 units.

The first `json/ElementError` stops the iterator.
`ExpectedArray` and `Syntax` carry absolute UTF-16 offsets.
`Decode` and `TooLong` carry zero-based element indices.
`Input` preserves the upstream error.
Use `(json/format-element-error error cli/format-stdin-error)` for a diagnostic on standard input.

## Optional JSON properties

Put `:json/optional` last on an `(option/T Item)` field to use the outer option for key presence.
A missing key decodes to `None`.
A present key runs the `Item` decoder and wraps its result in `Some`.
An invalid value keeps its field path, including when a present null is invalid for `Item`.

```dx
(import std/json)
(import std/option)

(struct Patch [(id i32/T)
  (title (option/T (option/T text/T)) :optional :json/optional)
  (score (option/T i32/T))]
  :derive [json/Encode json/Decode])

(test "an explicit clear survives a patch round trip"
  (match ((json/read-as Patch) "{\"id\":7,\"title\":null,\"score\":null}")
    ((Ok (:as {title (Some (None))} patch))
      (match (json/write patch) ((Ok "{\"id\":7,\"title\":null,\"score\":null}") true) (_ false)))
    (_ false)))

(test "an omitted title stays absent and score remains required"
  (let patch (new Patch {id 7 score (variant _ None)})
    (match (json/write patch) ((Ok "{\"id\":7,\"score\":null}") true) (_ false))))
```

Here `None` leaves the title unchanged, `Some None` clears it and `Some (Some text)` replaces it.
The unmarked `score` key must be present and accepts null.
The constructor still follows `:optional` and `:default` independently.
For a handwritten decoder use `(json/decode-optional-field value "title" json/decode-text)` when a present title must be text.

## JSON objects as maps

Use `(map/T text/T V)` for objects whose keys are data.
Each value needs the requested JSON trait.
Writing snapshots the entries and sorts them by their keys in UTF-16 code unit order.
The values need no ordering.
A map with another key type requires an explicit representation.

```dx
(import std/json)
(import std/map)
(import std/text)

(test "a map writes its keys in order"
  (match ((json/read-as (map/T text/T i32/T)) "{\"z\":3,\"a\":1}")
    ((Ok table)
      (match (json/write table)
        ((Ok output) (text/= output "{\"a\":1,\"z\":3}"))
        (_ false)))
    (_ false)))
```

Decoding visits members in source order.
A repeated decoded key fails with `(DuplicateField name)` at the second occurrence.
Value errors also carry the field name.
Use `json/read` to preserve repeated members and the original order.
See [map codec tests](../../../../../tests/json-map.test.dx).

## JSON for enums

An enum can derive either JSON trait or both.
The spelling is case-sensitive and excludes the namespace.
Renaming a constructor changes its wire format.
For a different spelling, write the implementations explicitly.

```dx
(import std/json)
(import std/text)

(enum State (Ready) (InProgress) (Done) :derive [json/Encode json/Decode])

(test "the wire name is the constructor name"
  (match ((json/decode State) (json/of "InProgress"))
    ((Ok state)
      (match (json/of state)
        ((String name) (text/= name "InProgress"))
        (_ false)))
    (_ false)))
```

For a constructor with fields, the first array element is the constructor name.
The remaining elements are the fields in declaration order.
A constructor without fields stays a string even in a mixed enum.
The compiler infers bounds from the payload types, including recursive ones.
Unused type parameters need no codec.

```dx
(import std/json)
(import std/text)

(enum (Update A) (Ready) (Set A bool/T) :derive [json/Encode json/Decode])

(test "an update carries a value and a flag"
  (let source "[\"Set\",42,true]"
    (match ((json/read-as (Update i32/T)) source)
      ((Ok update)
        (match (json/write update)
          ((Ok output) (text/= output source))
          (_ false)))
      (_ false))))
```

An unknown name produces `(UnknownConstructor name)`.
Enums without payloads require a string.
For mixed enums, `json/decode-tag` reads a string or the string at index zero of an array.
After selecting a constructor, `json/check-tag-arity` checks its representation and exact payload count before any field decoder runs.
For example, `"Ready"` is valid and `["Ready"]` is rejected.
A wrong array length produces a `Validation` error.

Use `(json/decode-index value index decoder)` to decode one element.
Missing elements and decoder failures carry `AtIndex` with the original zero-based index.
In the example above the flag is at `$[2]`.
See the [executable codec tests](../../../../../tests/json-derive.test.dx) for nested errors and independent encoding and decoding.

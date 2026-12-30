# Custom JSON decoders

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Glossary](../../../../../docs/glossary.md)

Parse source with `json/read` first.
A syntax error reports a position in the input.
After parsing, a `(json/Decoder Item)` is an ordinary function from `json/T` to `(result/T Item json/DecodeError)`.
Use `try/result` to combine fields in a record constructor.

```dx
(import std/json)
(import std/result)
(import std/text)

(struct Task [(name text/T) (done bool/T)])

(fn task [(value json/T)] (result/T Task json/DecodeError)
  (let/* [
    (name (try/result (json/decode-field value "name" json/decode-text)))
    (done (try/result (json/decode-field value "done" json/decode-bool)))]
    (variant result/T Ok (new Task name done))))

(impl json/Decode Task (decode task))

(test "locate a malformed task"
  (match (json/read "{\"tasks\":[{\"name\":\"first\",\"done\":true},{\"name\":\"second\",\"done\":1}]}")
    ((Ok root)
      (match ((json/decode-field (array/T Task)) root "tasks" json/decode)
        ((Err (AtField outer (AtIndex 1 (AtField inner (UnexpectedKind (Bool) (Number))))))
          (and (text/= outer "tasks") (text/= inner "done")))
        (_ false)))
    (_ false)))
```

A configuration decoder can supply defaults without hiding invalid settings.

```dx
(import std/default)
(import std/json)

(test "an omitted setting uses its type's default"
  (match (json/read "{}")
    ((Ok config)
      (match (json/decode-field-or-else config "verbose" json/decode-bool default/value)
        ((Ok false) true)
        (_ false)))
    (_ false)))
```

- `decode-text` and `decode-bool` require a JSON string and boolean respectively.
  `UnexpectedKind` carries the expected and actual `json/Kind` in that order.
  Use `json/kind` to inspect a value.
- `decode-f32` and `decode-f64` accept complete JSON number tokens, including fractions and exponents.
  They round directly to the requested width with ties to even and preserve negative zero.
  Overflow or malformed tokens produce `(InvalidFloat width token)` with `Binary32` or `Binary64` and the original spelling, including when callers construct `Number` directly.
  Strings remain strings.
  Records with either width can derive both JSON traits.
- `decode-i32` and `decode-i64` accept decimal integer tokens within the signed range, including `-0`.
  Fractions, exponents, overflow and malformed tokens produce `(InvalidInteger target token)` with the target width (`I32` or `I64`) and original spelling.
  A quoted number is a string and yields `UnexpectedKind`.
- `(json/decode-object value)` returns the original member array, including duplicates, or an unexpected-kind error.
- `(json/decode-field value key decode)` requires an object and selects the first matching decoded key, like `json/field`.
  An absent key returns `MissingField key`.
  A present key passes its value to the decoder and wraps any error in `AtField key error`.
  Other keys are ignored.
- `(json/decode-field-or-else value key decode fallback)` calls `fallback` once if the object lacks the key.
  Pass `default/value` for a type-directed fallback or a zero-argument function for an application setting.
  Explicit null goes through `decode` and a nested missing field keeps its error path.
- `(json/decode-nullable decode)` maps explicit null to `None` and successful non-null values to `Some`.
  A missing field still fails.
- `(json/decode-array decode)` builds a decoder for an array.
  It stops at the first error and wraps it in `AtIndex index error` with a zero-based index.
  Read nested errors from the root toward the failing value.

Use `(variant json/DecodeError Validation reason)` when the JSON representation is valid but the value violates a domain rule.
Decode the underlying type first so kind and integer errors remain distinct.
The reason stays available as text for pattern matching.
Display quotes it as a JSON string and retains the enclosing field and index path.

```dx
(import std/json)
(import std/result)
(import std/text)

(struct Byte [(value i32/T :packed 8)])
(struct Pixel [(red Byte)] :derive [json/Decode])

(fn byte [(value json/T)] (result/T Byte json/DecodeError)
  (let n (try/result (json/decode-i32 value))
    (if (or (< n 0) (> n 255))
      (raise (variant json/DecodeError Validation "expected 0..255"))
      (variant _ Ok (new Byte n)))))

(impl json/Decode Byte (decode byte))

(test "validate before packing a byte"
  (match (json/read "{\"red\":256}")
    ((Ok value)
      (match ((json/decode Pixel) value)
        ((Err error) (text/= (text/of error) "$[\"red\"]: validation failed: \"expected 0..255\""))
        (_ false)))
    (_ false)))
```

`json/DecodeError` implements `text/Display`.
Pass it directly to `text/format`, `text/of` or `cli/eprintln`.
Paths start at `$`.
Each field, including a missing one, uses a JSON-quoted key in brackets.
Array indices use bare numbers.
For example, `$["0"][2]` points to the third item under the key `"0"`.
Integer diagnostics quote the original token so an invalid spelling remains visible.

```dx
(import std/json)
(import std/text)

(test "display a field error"
  (match (json/read "{\"count\":1.0}")
    ((Ok value)
      (match (json/decode-field value "count" json/decode-i32)
        ((Err error)
          (text/= (text/of error) "$[\"count\"]: expected a signed 32-bit integer, got \"1.0\""))
        (_ false)))
    (_ false)))
```

The [JSON Lines totals command](../../../../../tests/fixtures/cli/json-total.dx) adds the one-based line number.
It uses [source ranges](json-locations.md) to show a one-based Unicode scalar column for either error and a path for decoding errors.
The command stops on the first failure and preserves output from earlier lines.

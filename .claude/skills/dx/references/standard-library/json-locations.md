# Source ranges for JSON errors

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Typed decoding](decoding.md)

Use `(json/read-located source decoder)` to highlight the input that caused a [decoder](decoders.md) to fail.
The result is `(result/T Item json/LocatedError)`.
The `error` field holds the original `json/ReadError`.
The half-open range from `start` to `end` uses zero-based UTF-16 offsets in the original document.

```dx
(import std/json)
(import std/text)

(struct Config [(port i32/T)] :derive [json/Decode])

(test "underline the original port token"
  (let source "{\"port\": 1.50}"
    (match ((json/read-located Config) source json/decode)
      ((Err {start left end right error (Decode (AtField "port" _))})
        (text/= (text/slice-code-units source left right) "1.50"))
      (_ false))))
```

The reader checks the complete document before calling the decoder once.
A syntax error has an empty range at the parser offset.
Only a decoding error causes the reader to follow the error path through the source.

- A field names the first matching value, even if the key contains escapes.
- A duplicate map key selects the second spelling, including the quotes.
- A missing field or array element has an empty range at the closing delimiter.
- An unknown constructor selects the tag string.
- A path that expects the wrong container stops at the current value.

Use `(json/line-position number line start)` for a one-based line and Unicode scalar column in a [JSON Lines filter](../../../../../tests/fixtures/cli/json-total.dx).
See the [range tests](../../../../../tests/json-location.test.dx) for nested fields, arrays and custom decoding errors.

# Select a JSON value by pointer

[Standard library](../standard-library.md) · [JSON](json.md) · [Glossary](../../../../../docs/glossary.md#json-pointer)

Use `std/json-pointer` when a key or an index depends on the input document.
Parse the path once and apply it to each [JSON value](json.md).

```dx
(import std/json)
(import std/json-pointer :as pointer)

(test "read a nested port"
  (match (pointer/try-parse "/servers/0/port")
    ((Ok path)
      (match (json/read "{\"servers\":[{\"port\":443}]}")
        ((Ok value)
          (match (pointer/resolve path value)
            ((Ok (Number "443")) true)
            (_ false)))
        (_ false)))
    (_ false)))
```

## Path spelling

`pointer/try-parse` accepts the plain string form of [RFC 6901](https://www.rfc-editor.org/rfc/rfc6901.html#section-3).
It returns `(result/T pointer/T i32/T)`.
The error is the zero-based UTF-16 offset of the invalid prefix, malformed escape or unpaired surrogate.
Use `text/of` on a pointer to recover its original spelling.
[`dx eval`](../commands/previews.md#text-and-formatted-values) quotes that spelling when it displays a pointer.

| Pointer | Selected value |
| --- | --- |
| `""` | The entire document |
| `"/"` | The value under the empty key |
| `"/a~1b/~0"` | The key `~` inside `a/b` |
| `"/~01"` | The key `~1` |
| `"/%2F"` | The literal key `%2F` |
| `"/servers/0"` | The first item of the `servers` array or its object member named `0` |

Decode a JSON string before parsing a pointer stored in it.
The parser does not accept URI fragments such as `#/servers/0`.

## Lookups

`pointer/resolve` returns `(result/T json/T pointer/Error)`.
It visits one container per token and returns the selected value, including `(Null)`.
Object keys match exactly without Unicode normalization.
Array indices start at zero and use ASCII decimal digits without leading zeros.

Each error carries the zero-based index of the failing token.
The message from `text/of` numbers tokens from one for display.

| Case | Meaning |
| --- | --- |
| `MissingField` | No member has that key. |
| `DuplicateField` | More than one member has that key. |
| `InvalidIndex` | The array token has invalid syntax, such as `01`. |
| `MissingIndex` | The index is beyond the array or the token is `-`. |
| `NotContainer` | A token remains after reaching a scalar or null. |

Use [json-field --pointer](../../../../../docs/guide/filters.md#stream-json-lines-and-csv) to filter a stream of JSON values.
See the [implementation](../../../../../std/json-pointer.dx) and [tests](../../../../../tests/json-pointer.test.dx) for boundary cases.

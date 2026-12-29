# Select a JSON value by pointer

[Standard library](../standard-library.md) · [JSON](json.md) · [Glossary](../../../../../docs/glossary.md#json-pointer)

Use `std/json-pointer` when a key or an index depends on the input document.
Parse the path or [build it from tokens](#build-a-pointer) once and apply it to each [JSON value](json.md).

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

## Inspect decoded tokens

Use `pointer/token-count` to check a depth limit before resolving a pointer.
Use `pointer/maybe-token` with a zero-based position, including the position from a lookup error.
An empty key gives `(Some "")`.
An index outside the pointer gives `(None)`.

```dx
(import std/json-pointer :as pointer)

(test "inspect a pointer without splitting the escaped spelling"
  (match (pointer/try-parse "/a~1b/")
    ((Ok p) (and
      (= (pointer/token-count p) 2)
      (match (pointer/maybe-token p 0) ((Some "a/b") true) (_ false))
      (match (pointer/maybe-token p 1) ((Some "") true) (_ false))))
    (_ false)))
```

## Build a pointer

Pass an array of decoded tokens to `pointer/of-tokens`.
Use text for field names or an integer array for a sequence of indices.
The constructor displays each token once from left to right using `text/Display`.
The constructor writes `~` as `~0` and `/` as `~1`, so a literal `~1` becomes `~01`.
An empty array selects the document root and a single empty token selects the empty key.

```dx
(import std/json)
(import std/json-pointer :as pointer)
(import std/text)

(test "look up a path containing slash and tilde"
  (match (pointer/of-tokens (array/literal _ "a/b" "~1"))
    ((Ok path)
      (and
        (text/= (text/of path) "/a~1b/~01")
        (match (json/read "{\"a/b\":{\"~1\":42}}")
          ((Ok value) (match (pointer/resolve path value) ((Ok (Number "42")) true) (_ false)))
          (_ false))))
    (_ false)))
```

Pass `(get issue path)` directly to `pointer/of-tokens` for a [validation issue](validation.md).
A validation segment displays as the raw field name or the decimal array index.
A missing field still has a path even though resolving that path in the original document fails.

```dx
(import std/json)
(import std/json-pointer :as pointer)
(import std/text)
(import std/validation :as v)

(struct/private Server [(port i32/T)] :derive [json/Decode])

(test "name the missing port of the first server"
  (match ((json/read-as (array/T Server)) "[{}]")
    ((Err (Decode error))
      (let issue (array/get (get (v/of-json-error error) issues) 0)
        (match (pointer/of-tokens (get issue path))
          ((Ok path) (text/= (text/of path) "/0/port"))
          (_ false))))
    (_ false)))
```

`pointer/of-tokens` copies the displayed keys and returns `(result/T pointer/T i32/T)`.
It stops at the first unpaired surrogate and reports its zero-based UTF-16 offset in the escaped pointer, counting the slashes before each token.
As with parsed pointers, the container determines whether a token names a field or an array element.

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

Use `pointer/is-missing` on a lookup error to decide whether a fallback applies.
It accepts `MissingField`, `MissingIndex` and `NotContainer`.
An invalid index or duplicate match still needs an error report.
A selected null is a successful lookup.

Use [json-field --pointer or json-csv --pointer](../../../../../docs/guide/filters.md#stream-json-lines-and-csv) to filter a stream of JSON values.
See the [implementation](../../../../../std/json-pointer.dx) and [tests](../../../../../tests/json-pointer.test.dx) for boundary cases.

## Edit a value

Use `pointer/edit` for a single [add, replace or remove operation](https://www.rfc-editor.org/rfc/rfc6902.html#section-4) on a decoded document.
Pass the parsed pointer, the document and a `pointer/Edit`.
Every parent must exist and each object key on the path must match at most one member.

| Change | Object | Array | Root |
| --- | --- | --- | --- |
| `(Add value)` | Keep the key’s position or append a new member. | Insert before the index or append at the length or `-`. | Set the document. |
| `(Replace value)` | Set an existing member. | Set an existing element. | Set the document. |
| `(Remove)` | Delete an existing member. | Delete an existing element and shift the rest left. | Remove the document. |

The result is `(result/T (option/T json/T) pointer/Error)`.
Only removing the root produces `(Ok (None))`.
Storing JSON null there gives `(Ok (Some (Null)))`.
An error identifies the first failing token with the same [errors as a lookup](#lookups).

```dx
(import std/json)
(import std/json-pointer :as pointer)
(import std/text)

(test "append a port without changing the original list"
  (let/* [
    (path (match (pointer/try-parse "/ports/-") ((Ok p) p) (_ (trap))))
    (source "{\"ports\":[80]}")
    (doc (match (json/read source) ((Ok v) v) (_ (trap))))]
    (match (pointer/edit path doc (variant _ Add (variant _ Number "443")))
      ((Ok (Some value))
        (and
          (match (json/write value) ((Ok s) (text/= s "{\"ports\":[80,443]}")) (_ false))
          (match (json/write doc) ((Ok s) (text/= s source)) (_ false))))
      (_ false))))
```

The edit copies only the containers along the selected path and preserves the order of other members.
The result shares the supplied value and untouched children with their original owners.
Treat their backing arrays as read-only while you need both versions.

## Apply a JSON Patch

Decode [JSON Patch](https://www.rfc-editor.org/rfc/rfc6902.html) operations once with `(json/read-as patch/T)` and reuse the [plan](../../../../../std/json-patch.dx) for each document.
`patch/edit` takes the plan, the target document and a maximum container depth.
It returns `(result/T (option/T json/T) patch/Error)`.
It leaves its arguments unchanged and shares untouched branches with the result.

```dx
(import std/json)
(import std/json-patch :as patch)
(import std/text)

(test "move an array item to the end"
  (let/* [
    (source "[{\"op\":\"move\",\"from\":\"/0\",\"path\":\"/-\"}]")
    (plan (match ((json/read-as patch/T) source) ((Ok plan) plan) (_ (trap))))
    (doc (match (json/read "[1,2,3]") ((Ok doc) doc) (_ (trap))))]
    (match (patch/edit plan doc 1)
      ((Ok (Some value)) (match (json/write value) ((Ok s) (text/= s "[2,3,1]")) (_ false)))
      (_ false))))
```

Each operation sees the result of its predecessor.
`add`, `replace` and `remove` use the [single edit rules](#edit-a-value).
`copy` adds the value at `from` to `path`.
`move` resolves the destination after removal and rejects a move into a descendant.
`test` uses [exact JSON comparison](json.md#compare-json-values).
Only a root `add` can restore a removed document.

Operation decoding rejects missing or repeated required fields and ignores unused members.
A duplicate target key or excessive depth gives `Target`.
Operation errors give `AtIndex` with the zero-based index and the cause.
No partial result is returned.
See the [filter](../../../../../docs/guide/filters.md#edit-a-document-or-a-stream-of-records) for a command that checks each document independently.

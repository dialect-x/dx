# JSON and typed encoding

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Glossary](../../../../../docs/glossary.md)

Use `(json/quote value)` from `std/json` to encode text as a complete JSON string literal, including the surrounding quotes.
Ordinary Unicode text stays readable.
Quotes, backslashes and U+0000 through U+001F are escaped.
An isolated surrogate from a Wasm host becomes a lowercase four-digit Unicode escape.
[Example script](../../../../../tests/fixtures/cli/quote-args.dx)

`(json/read-string source)` returns `(result/T text/T i32/T)`.
Surrounding space, tab, CR and LF are allowed.
The reader decodes escaped punctuation, controls and four-digit Unicode escapes.
It requires decoded surrogates to pair.
Errors identify the zero-based UTF-16 offset.
A truncated escape points to the end of the input and an unmatched high surrogate points to its start.

Use `json/try-read-string-at` to scan one token starting at its opening quote.
It returns the decoded text and the UTF-16 offset immediately after the closing quote.
Use `json/try-skip-string-at` to validate the same token and get just its end offset.
An error offset is relative to the original input.

```dx
(import std/json)
(import std/text)

(test "a JSON string scanner leaves the separator for its caller"
  (let input "  \"λ\\n🙂\",next"
    (match (json/try-read-string-at input 2)
      ((Ok [value end]) (and (text/= value "λ\n🙂") (= end 9) (= (text/code-unit-at input end) 44)))
      (_ false))))

(test "keep the original spelling of an escaped string"
  (let input " \"a\\u0062\",next"
    (match (json/try-skip-string-at input 1)
      ((Ok end) (text/= (text/slice-code-units input 1 end) "\"a\\u0062\""))
      (_ false))))
```

`(json/read-number source)` returns `(result/T text/T i32/T)`.
For example, reading `" -0.0500E+03 "` yields `Ok` with `"-0.0500E+03"`.
Numbers can exceed machine precision and range.
A leading zero followed by another integer digit, a missing fraction or exponent digit, or trailing content yields the offset where the grammar first fails.

`(json/read source)` returns `(result/T json/T i32/T)`.
Match the payload using these variants.

| Variant | Payload |
| --- | --- |
| `Null` | None |
| `Bool` | `bool/T` |
| `String` | Decoded `text/T` |
| `Number` | Original number token as `text/T` |
| `Array` | `(array/T json/T)` in source order |
| `Object` | `(array/T json/Member)` in source order, including duplicate keys |

Use `(json/field value key)` for a single lookup.
It returns `(option/T json/T)` and scans members in source order.
The first matching decoded key wins.
Matching is case-sensitive.
A member with JSON null yields `Some` containing `Null`.
A missing key or a non-object yields `None`.
The [JSON Lines example](https://github.com/dialect-x/app/blob/main/app/json-field.dx) writes matching values one per line and stops at the first malformed input record.
Use a [JSON Pointer](json-pointer.md) to follow nested keys and array indices or [edit a value](json-pointer.md#edit-a-value).

Use `(json/check-unique value max-depth)` before a lookup when a duplicate anywhere in the document would make it ambiguous.
The check compares decoded keys within each object and visits members in source order, checking a key before descending into its value.
The first error is `DuplicateKey` with that key or `DepthLimit`.
Count one level per array or object, even when empty.
A limit of zero accepts only scalars and a negative limit rejects every value.
The check leaves the original tree intact.

```dx
(import std/json)

(test "an unused field can contain ambiguous keys"
  (match (json/read "{\"id\":7,\"extra\":{\"x\":0,\"\\u0078\":1}}")
    ((Ok value)
      (match (json/check-unique value 2)
        ((Err (DuplicateKey "x")) true)
        (_ false)))
    (_ false)))
```

Read a member with `(get member key)` and `(get member value)`.
Keys follow the same escape and surrogate rules as string values.
Trailing commas, missing separators and extra content produce UTF-16 error offsets.

Use `(json/read-object source)` when diagnostics or edits need the original top-level keys and values.
It returns `(result/T (array/T json/LocatedMember) i32/T)` with one entry per occurrence, including duplicate keys.
Each entry has a decoded `key`, a `value` of type `json/T` and two half-open UTF-16 ranges.
Use `(text/slice-code-units source (get entry start) (get entry key-end))` to recover the key with its quotes and escapes.
The value spans `value-start` to `end` and excludes surrounding whitespace.
Malformed input reports the same offset as `json/read`.
A valid non-object reports the offset of its first token.

Use `(json/read-object source :locate-arrays true)` to retain the immediate elements of every array member.
Read `(get entry elements)` for the `json/LocatedElement` values in source order.
Offsets are relative to the full object source.
The array is empty for other values or when the option is off.

Use `(json/read-object source :locate-fields true)` to locate the immediate fields of each object value.
Read `(get entry members)` for those fields in source order, including duplicate decoded keys.
Each field has the same absolute ranges as a top-level member.
Other values and unrequested objects have an empty `members` array.
This option is independent of `:locate-arrays` and `:locate-rows`.
By default a field keeps its complete value without further locations inside it.
Use `:locate-field-arrays true` to request field locations and the immediate elements of array fields together.
For `{"network":{"ports":[80,443]}}`, the `ports` member then has two entries in `elements`.
This leaves top-level arrays and objects inside array fields unexpanded.

```dx
(import std/json)
(import std/text)

(test "recover the value token of a repeated field"
  (let source "{\"server\":{\"port\":80,\"p\\u006frt\":4.430e2}}"
    (match (json/read-object source :locate-fields true)
      ((Ok (:array {members (:array {key "port"} {key "port" value-start i end j})}))
        (text/= (text/slice-code-units source i j) "4.430e2"))
      (_ false))))
```

Use [`json/try-elements`](decoding.md#reading-one-array-element-at-a-time) to decode the elements of a top-level array one at a time.
Use `(json/read-array source)` for all the array elements with their locations.
It returns `(result/T (array/T json/LocatedElement) i32/T)` in source order.
Each element has a decoded `value` and a half-open range from `start` to `end` in UTF-16 code units.
The range covers the complete value, including the delimiters of any nested container.
Whitespace between elements belongs to neither range.
Malformed input keeps the error from `json/read` and a valid non-array fails at its first token.

```dx
(import std/json)
(import std/text)

(test "recover the original spelling of an array element"
  (let source "[ \"🍋\", 1.50e2, true ]"
    (match (json/read-array source)
      ((Ok (:array _ item _))
        (text/= (text/slice-code-units source (get item start) (get item end)) "1.50e2"))
      (_ false))))
```

Pass `:locate-nested-arrays true` to either reader to populate the `elements` field of each `json/LocatedElement` whose value is an array.
For example, `(json/read-array "[[],[1,2]]" :locate-nested-arrays true)` locates the two rows and both numbers in the second row.
On `json/read-object`, this also enables array element locations for top-level members.
Locations stop after that extra level and use offsets in the original text.

Use `:locate-rows true` on either reader to locate the fields of object elements.
On `json/read-object` this also enables array element locations.
The `members` array of a `json/LocatedElement` holds each `json/LocatedMember` in source order, including duplicate keys.
It is empty for other elements or when the option is off.
A row field keeps its complete decoded value and range.
To locate elements inside array fields of a row, use `(json/read-array source :locate-field-arrays true)` for an array root.
For an object root, use `(json/read-object source :locate-rows true :locate-field-arrays true)`.
The element ranges stay relative to the full document.

```dx
(import std/json)
(import std/text)

(test "find the written key of the second row"
  (let source "{\"servers\":[{\"port\":80},{\"p\\u006frt\":443}]}"
    (match (json/read-object source :locate-rows true)
      ((Ok (:array {elements (:array _ {members (:array {key "port" start i key-end j})})}))
        (text/= (text/slice-code-units source i j) "\"p\\u006frt\""))
      (_ false))))
```

`(json/write value)` returns `(result/T text/T json/WriteError)`.
The output uses compact separators and the same string escaping as `json/quote` for both keys and values.
Every `Number` payload must be a single number token with no surrounding whitespace.
`(InvalidNumber at)` identifies the zero-based UTF-16 offset within that payload.
`(Cycle)` reports a container that refers back to itself through its children.
Reusing the same container in separate branches writes its contents at each occurrence.

## Compare JSON values

Use `(json/equivalent left right max-depth)` to compare decoded documents with the [JSON Patch equality rules](https://www.rfc-editor.org/rfc/rfc6902.html#section-4.6).
An object can list its members in any order.
Array positions matter and strings compare by decoded content without Unicode normalization.
Numbers compare by exact value even when their decimal spellings differ.

The result is `(result/T bool/T json/UniqueError)`.
The function runs `check-unique` on the left and then on the right before comparing any values.
A duplicate key or excessive nesting still produces an error when the roots have different types.
A manually constructed `Number` with invalid JSON syntax compares unequal to every value.

```dx
(import std/json)

(test "large IDs survive a change in field order and decimal spelling"
  (let/* [
    (a (json/read "{\"id\":9007199254740993,\"ok\":true}"))
    (b (json/read "{\"ok\":true,\"id\":9007199254740993.0}"))]
    (match a
      ((Ok left)
        (match b
          ((Ok right) (match (json/equivalent left right 1) ((Ok true) true) (_ false)))
          (_ false)))
      (_ false))))
```

The comparison leaves each document’s member order and number tokens intact.
Use `json/write` on the original value when those details matter.

## Apply a JSON Merge Patch

Use `(json/merge-patch target patch max-depth)` to apply a [JSON Merge Patch](https://www.rfc-editor.org/rfc/rfc7396.html) to a decoded value.
An object patch updates named members recursively.
It treats a missing or non-object target as an empty object.
A null inside the patch object removes a member.
Any other kind of patch replaces the whole value, so arrays are replaced as a unit and a top-level null produces null.

```dx
(import std/json)
(import std/text)

(test "update settings and remove a nested option"
  (match (json/read "{\"ui\":{\"size\":12,\"hint\":true},\"plugins\":[1,2]}")
    ((Ok settings)
      (match (json/read "{\"ui\":{\"hint\":null,\"theme\":\"dark\"},\"plugins\":[]}")
        ((Ok changes)
          (match (json/merge-patch settings changes 2)
            ((Ok updated)
              (match (json/write updated)
                ((Ok s) (text/= s "{\"ui\":{\"size\":12,\"theme\":\"dark\"},\"plugins\":[]}"))
                (_ false)))
            (_ false)))
        (_ false)))
    (_ false)))
```

The result is a `(result/T json/T json/MergeError)`.
The function runs `json/check-unique` on the target first and then on the patch, including subtrees that will be replaced.
`Target` and `Patch` wrap the corresponding `DuplicateKey` or `DepthLimit` error.

Surviving members keep their positions relative to each other.
New members follow in patch order.
The function leaves the inputs untouched and can reuse arrays and nested values from either input.
Treat shared subtrees as read-only.

## Typed JSON encoding

Use `(json/write value)` for any value implementing `json/Encode`, including an existing `json/T` tree.
Use `(json/of value)` when you need the tree itself, for example to embed a typed value inside another JSON object.
A text argument to `json/write` becomes a quoted JSON string.

```dx
(import std/json)
(import std/text)

(struct (Page Item) [(total i32/T) (items (array/T Item))] :derive [json/Encode])

(test "encode a page of two names"
  (let page (new Page 2 (array/literal text/T "Ada" "Max"))
    (match (json/write page)
      ((Ok output) (text/= output "{\"total\":2,\"items\":[\"Ada\",\"Max\"]}"))
      (_ false))))
```

| dX input | JSON value |
|---|---|
| `text/T`, `bool/T` | String or boolean |
| `uuid/T` | Lowercase hyphenated string |
| `date/T`, `datetime/T` | Calendar date or local date-time string without an offset |
| `timestamp/T` | UTC timestamp string with a `Z` suffix |
| `i32/T`, `i64/T` | Exact decimal number token |
| `f32/T`, `f64/T` | Shortest round-trip decimal token for finite values, including `-0` |
| `unit/T`, `None` | Null |
| `Some item` | The encoded item |
| Arrays, lists and vectors | Array of encoded elements in iteration order |
| `(map/T text/T V)` | Object with keys in ascending text order |
| `json/T` | The original tree |
| Enum with `:derive [json/Encode]` | Constructor name as a string, or an array of the name followed by its fields |
| Record with `:derive [json/Encode]` | Object with present members in declaration order |

For NaN or infinity, `json/of` creates a `Number` with the display spelling.
The JSON writer rejects that token with `InvalidNumber`, including inside a record or collection.

Derived records include every field by default, including fields with constructor defaults.
An option holding `None` becomes a key with value `null` unless the field ends in [`:json/optional`](decoding.md#optional-json-properties).
That modifier omits `None` and encodes the payload of `Some` in declaration order, including explicit nulls, false, zero and empty strings.
For handwritten encoders, `json/optional-member` creates an optional member and `json/of-optional-members` builds an object from an array of these members.
The compiler infers bounds from the field encoders.
In the example `Item` needs `json/Encode`.
A type parameter used only as a marker needs no encoder.

Write an implementation to rename keys, select the representation of an enum, or hide part of a record.
Deriving on an opaque record intentionally exposes its fields in the JSON output.

```dx
(import std/json :as j)
(import std/text)

(struct User [(name text/T) (internal-id i32/T)])

(fn encode-user [(u User)] j/T
  (variant j/T Object
    (array/literal j/Member
      (new j/Member "displayName" (j/of (get u name))))))

(impl j/Encode User (encode encode-user))

(test "choose the public representation"
  (match (j/write (new User "Ada" 42))
    ((Ok output) (text/= output "{\"displayName\":\"Ada\"}"))
    (_ false)))
```

Use structural encoding on finite values.
The writer detects cycles in an existing JSON tree.
A cyclic source graph needs a custom encoder that stops traversal, for example by emitting identifiers for repeated references.
The writer validates number tokens even when an encoder supplies them directly.

## Write indented JSON

Use `json/write-pretty` to indent a value that implements `json/Encode`.
The result has the same `json/WriteError` cases as `json/write`.
The writer puts each member or element on its own line, keeps empty containers inline and leaves the final newline to the caller.
It uses two spaces per level and caps indentation at 64 levels.

```dx
(import std/json)
(import std/text)

(struct Page [(name text/T) (ids (array/T i32/T))] :derive [json/Encode])

(test "write an empty list inside a record"
  (match (json/write-pretty (new Page "draft" (array/literal i32/T)))
    ((Ok s) (text/= s "{\n  \"name\": \"draft\",\n  \"ids\": []\n}"))
    (_ false)))
```

A text argument becomes a quoted JSON string.
As with `json/quote`, the writer escapes isolated UTF-16 surrogates from a host.
The reader rejects these even when escaped.
Use `json/try-format` below when the input is a document that needs validation.

## Formatting JSON source

Use `json/try-format` to change whitespace while keeping duplicate keys, member order, numeric spellings and string escapes intact.
It validates with `json/read` and returns the same zero-based UTF-16 offset on malformed input.
The formatter uses LF and two spaces per level with no trailing newline.
Indentation stops growing after 64 levels to bound output growth on deep inputs.
Empty arrays and objects stay on one line.

```dx
(import std/json)
(import std/text)

(test "preserve duplicate keys and numeric precision"
  (match (json/try-format "{\"x\":-0,\"x\":1.00e+02}")
    ((Ok output) (text/= output "{\n  \"x\": -0,\n  \"x\": 1.00e+02\n}"))
    (_ false)))
```

The [directory formatter](https://github.com/dialect-x/app/blob/main/app/README.md#format-a-directory-of-json-files) adds one final newline for files.

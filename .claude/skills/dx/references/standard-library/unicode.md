# Characters, normalization and display

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Glossary](../../../../../docs/glossary.md)

Use [std/character](../../../../../std/character.dx) to classify an integer without constructing text.
`character/is-scalar` accepts values from 0 through U+10FFFF except surrogates.
`character/is-whitespace` checks the Unicode 17.0.0 [White_Space property](https://www.unicode.org/Public/17.0.0/ucd/PropList.txt).
It includes U+0085 and nonbreaking spaces and excludes U+FEFF and U+200B.

`character/is-letter` checks the five Unicode [letter categories](https://www.unicode.org/reports/tr44/tr44-36.html#General_Category_Values).
`character/is-digit` recognizes decimal digits in any script, including Arabic-Indic and fullwidth digits.
It excludes superscripts, fractions and letters used as numerals.
Use `ascii/is-digit` when a format requires ASCII decimal digits.
All four character predicates return false for unpaired surrogates and integers outside the Unicode range.

```dx
(import std/ascii)
(import std/character)

(test "Unicode decimal digits include Arabic-Indic digits and exclude superscripts"
  (and
    (character/is-letter (text/code-unit-at "λ" 0))
    (character/is-digit (text/code-unit-at "٣" 0))
    (! (ascii/is-digit (text/code-unit-at "٣" 0)))
    (! (character/is-digit (text/code-unit-at "³" 0)))))
```

Use [std/grapheme](../../../../../std/grapheme.dx) to iterate [default extended grapheme clusters](https://www.unicode.org/reports/tr29/tr29-47.html#Grapheme_Cluster_Boundary_Rules).
`grapheme/boundaries` yields UTF-16 offsets including zero and the end of the text.
Empty text has one boundary and no clusters.
`grapheme/clusters` yields each original spelling in `value` and its half-open UTF-16 range in `start` and `end`.
It preserves decomposed spellings and gives each unpaired surrogate a cluster of its own.

Use `grapheme/cluster-end` to read one cluster at zero or a previous end without slicing off the prefix.
The result is the absolute UTF-16 offset after that cluster.
It returns `None` at the end, outside the input or inside a surrogate pair.
It assumes a break at the starting offset, so use `grapheme/boundaries` to find the actual boundaries of the whole text.

```dx
(import std/array)
(import std/grapheme)
(import std/iter)

(test "Grapheme boundaries count UTF-16 units in the original text"
  (let s "e\u0301🇨🇿👩\u200d💻"
    (and
      (match (grapheme/cluster-end s 2)
        ((Some 6) true)
        (_ false))
      (match (array/of-iter (grapheme/boundaries s))
        ((:array 0 2 6 11) true)
        (_ false))
      (match (iter/next (grapheme/clusters s))
        ((Some {value "e\u0301" start 0 end 2}) true)
        (_ false)))))
```

Use `text/trim-start`, `text/trim-end` and `text/trim` for Unicode whitespace at the edges of a string.
They preserve interior whitespace and unpaired UTF-16 units.
Use the corresponding `ascii` functions when a protocol specifies ASCII whitespace.

```dx
(import std/character)
(import std/text)

(test "Unicode trimming keeps nonbreaking spaces inside a name"
  (and
    (character/is-scalar 128578)
    (! (character/is-scalar 55296))
    (character/is-whitespace 133)
    (text/= (text/trim "\u3000Ada\u00a0Lovelace\u0085") "Ada\u00a0Lovelace")
    (text/= (text/trim-start "\u202fλ ") "λ ")
    (text/= (text/trim-end " λ\u2003") " λ")))
```

Use [std/unicode](../../../../../std/unicode.dx) for locale-independent full case conversion and folding with Unicode 17.0.0.
Use `unicode/uppercase` and `unicode/lowercase` for display.
Both preserve unpaired UTF-16 units and can change the length of valid text.
Lowercasing looks through case-ignorable characters to decide whether a Greek sigma ends a word.
Use [std/ascii](../../../../../std/ascii.dx) when a protocol restricts case conversion to ASCII.

`unicode/fold-case` produces a comparison key and `unicode/equal-ignore-case` compares two keys computed from the inputs.
Folding can expand a scalar into several characters, so offsets in a key need not correspond to source offsets.
Canonically equivalent inputs can still differ because folding does no normalization.

## Unicode normalization

Use `unicode/nfd` for canonical decomposition with stable combining-mark order.
Use `unicode/nfc` to compose the decomposed text where Unicode permits it.
Both preserve compatibility distinctions such as the ligature `ﬃ`.

Use `unicode/nfkd` to expand compatibility characters and `unicode/nfkc` to recompose the result canonically.
These operations can erase meaningful distinctions such as superscript formatting.
All four forms handle Hangul syllables and preserve unpaired UTF-16 units.

Test for normalized input with `unicode/is-nfd`, `unicode/is-nfc`, `unicode/is-nfkd` or `unicode/is-nfkc`.
Each predicate gives the same answer as comparing the source with its normalized form.
Only ambiguous composition checks need to build normalized text.

```dx
(import std/unicode)

(test "normalization depends on the requested form"
  (and (unicode/is-nfc "Å") (! (unicode/is-nfd "Å"))
    (unicode/is-nfd "ﬃ") (! (unicode/is-nfkc "ﬃ"))))

(test "compatibility expansion precedes composition"
  (and (text/= (unicode/nfkd "ﬃ Ａ\u030a") "ffi A\u030a")
    (text/= (unicode/nfkc "ﬃ Ａ\u030a") "ffi Å")))

(test "canonical composition reconciles different spellings"
  (text/= (unicode/nfc "e\u0301") (unicode/nfc "é")))

(test "case conversion preserves the distinction between lowercase and case folds"
  (and (text/= (unicode/uppercase "Straße") "STRASSE")
    (text/= (unicode/lowercase "ΟΣ") "ος")
    (text/= (unicode/fold-case "ΟΣ") "οσ")))

(test "full case folding expands sharp s"
  (unicode/equal-ignore-case "Straße" "STRASSE"))
```

The character predicates in [std/ascii](../../../../../std/ascii.dx) accept i32 character codes.
`ascii/is-whitespace` recognizes space and codes 9 through 13.
`ascii/is-digit` recognizes the ten ASCII decimal digits.
Both return false for values outside ASCII.

Use `ascii/trim-start`, `ascii/trim-end` or `ascii/trim` to remove that whitespace from the start, end or both ends of text.
Interior whitespace and non-ASCII spaces stay intact.
Trimming and ASCII case conversion preserve unpaired UTF-16 units received from a host.

Use `ascii/lowercase` and `ascii/uppercase` on text to convert only the English letters A through Z and a through z.
Use `ascii/equal-ignore-case`, `ascii/starts-with-ignore-case` and `ascii/ends-with-ignore-case` to compare code units without constructing new strings.
An empty prefix or suffix matches every string, including the empty string.
Non-ASCII characters remain distinct, including accented letters with different case.

```dx
(import std/ascii)
(import std/text)

(test "trim ASCII whitespace but retain a nonbreaking space"
  (and
    (text/= (ascii/trim-start " \tname ") "name ")
    (text/= (ascii/trim-end " name\r\n") " name")
    (text/= (ascii/trim " \t\u00a0a  b\n") "\u00a0a  b")))

(test "ASCII protocol comparison preserves Unicode distinctions"
  (and (ascii/equal-ignore-case "Host" "hOST")
    (ascii/starts-with-ignore-case "HTTPS://example.com" "https://")
    (ascii/ends-with-ignore-case "Guide.Md" ".md")
    (! (ascii/equal-ignore-case "É" "é"))
    (text/= (ascii/lowercase "Résumé") "résumé")
    (text/= (ascii/uppercase "façade") "FAçADE")))
```

Import `std/text` to format a signed integer.
For example, `(text/of-i32 -42)` returns `"-42"`.
Use `text/parse-i32` or `text/parse-i64` to read signed decimal text into an option of that width.
Both accept an optional minus followed by ASCII digits.
Use `text/parse-u64` for digits without a sign through 18446744073709551615.
It returns the corresponding bit pattern as an `i64/T`, so use unsigned comparisons when the high bit can be set.
For example, `"-0042"` yields `Some -42`, while `"+42"` and `"2147483648"` yield `None`.
`text/of-i64` formats the full signed i64 range using the same spelling.
For example, `(text/of-i64 (i64/literal "9007199254740993"))` returns `"9007199254740993"`.
[Implementation](../../../../../std/text.dx)

Use `decimal/parse-u64` when an unsigned field can include a decimal point or exponent.
The result must be an exact whole number from 0 through 18446744073709551615.
Both signs of zero give zero.
A fractional tail still fails even when a floating-point conversion would round it away.
The parser accepts decimal syntax such as `+.5e1`.
For a restricted wire format, check its grammar first.

```dx
(import std/decimal)

(test "an unsigned counter retains the last digit above binary64 precision"
  (and
    (match (decimal/parse-u64 "900719925474099.3e1")
      ((Some n) (i64/= n (i64/literal "9007199254740993")))
      (_ false))
    (match (decimal/parse-u64 "1.0000000000000001")
      ((None) true)
      (_ false))))
```

Use `decimal/equal` to compare decimal text by exact value.
It accepts the same syntax as `decimal/parse-bits`, including a leading plus or a decimal point without a whole part.
Both signs of zero compare equal.
A malformed input always gives false.
Use [JSON value comparison](json.md#compare-json-values) for the stricter JSON number grammar.

```dx
(import std/decimal)

(test "compare decimals without rounding the low digits"
  (and
    (decimal/equal "+.5e1" "5")
    (decimal/equal "1e1000000000000" "10e999999999999")
    (! (decimal/equal "9007199254740993" "9007199254740992"))))
```

Use [`text/of-f32` and `text/of-f64`](../numerics/scalars.md#floating-point-values) for shortest round-trip decimal output.
Both widths implement `text/Display`.
Read finite values with `f32/of-text` or `f64/of-text` from the corresponding namespace.

## Derived display

Import `std/text` in the declaring module and add `:derive [text/Display]`.
An alias such as `(import std/text :as t)` changes the spelling to `:derive [t/Display]`.

```dx
(import std/text)

(struct Point [(x i32/T) (y i32/T)] :derive [text/Display])
(enum Event (Stop) (Move Point) :derive [text/Display])

(test "a derived display renders nested values"
  (text/= (text/of (variant Event Move (new Point 40 2)))
    "(Move (Point {x 40 y 2}))"))
```

Records use the source name even for private types.
A case with no payload displays as its name alone, such as `Stop`.
Each field or payload uses its own formatter once in declaration order.
The compiler infers the bounds those formatters need.
Unused type parameters need no display implementation.

Deriving display exposes every field, including on opaque types.
Write a custom implementation to redact values or handle cycles.
Text appears verbatim, so use a dedicated encoder for data that must round-trip.

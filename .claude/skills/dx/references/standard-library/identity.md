# UUIDs and semantic versions

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Glossary](../../../../../docs/glossary.md)

Use `uuid/try-parse` for exactly 8-4-4-4-12 hexadecimal digits separated by hyphens.
It accepts uppercase and lowercase input and preserves all 128 bits.
Display produces lowercase canonical text.
The [UUID command](https://github.com/dialect-x/app/blob/main/app/uuid.dx) shows how to print a compact identifier with `hex/encode`.
UUIDs support equality, hashing and unsigned network-byte ordering.

```dx
(import std/uuid)
(import std/text)

(test "UUIDs normalize case without changing bits"
  (match (uuid/try-parse "01234567-89AB-4CDE-8012-3456789ABCDE")
    ((Ok id)
      (and (= (uuid/version id) 4)
        (match (uuid/variant-kind id) ((Standard) true) (_ false))
        (text/= (text/of id) "01234567-89ab-4cde-8012-3456789abcde")))
    (_ false)))
```

`uuid/of-bytes` reads exactly 16 bytes in network order.
`uuid/bytes` returns a fresh buffer.
`uuid/v4` takes 16 fresh random bytes from the caller and sets the version and variant bits in a copy.
It has no built-in randomness source.
Only interpret the version nibble for the standard variant.

## Semantic versions

`(semver/try-parse source)` validates a complete [SemVer 2.0.0](https://semver.org/spec/v2.0.0.html) string and returns `(result/T semver/T semver/Error)`.
Supply three decimal components with optional prerelease and build suffixes.
Strip any tag prefix or surrounding whitespace explicitly before parsing.
The parser rejects leading zeros in core numbers and all-digit prerelease identifiers.
It accepts leading zeros in build identifiers.

Use `semver/major`, `semver/minor` and `semver/patch` for the decimal digits as text, including values wider than machine integers.
`semver/prerelease` and `semver/build` each return optional dot-separated text without the initial delimiter.
`text/of` preserves the complete spelling.
`semver/compare` returns an `order/T` for precedence only.
Use the displayed text for exact identity when builds matter.

```dx
(import std/semver)

(test "build labels do not change precedence"
  (match (semver/try-parse "2.1.0+build.007")
    ((Ok a)
      (match (semver/try-parse "2.1.0")
        ((Ok b) (match (semver/compare a b) ((Equal) true) (_ false)))
        (_ false)))
    (_ false)))
```

Each error carries a zero-based UTF-16 offset.
`ExpectedNumber`, `ExpectedDot` and `ExpectedIdentifier` point where a required part was missing.
`LeadingZero` points at the start of the number and `UnexpectedCharacter` at the unconsumed character.
Use `text/of` on the error for a diagnostic as in [latest](https://github.com/dialect-x/app/blob/main/app/latest.dx).

## WIT identifiers

Use `wit-id/parse` to check the exact interface and world identifiers in [component targets](../commands/targets.md#named-components).
It returns `None` for a missing version or invalid name.
A dX WIT identifier starts with a lowercase ASCII letter and uses lowercase letters, digits and single hyphens between nonempty fragments.
Later fragments can start with digits, as in `step-2d` and `read-512`.
For [member labels](https://github.com/WebAssembly/component-model/blob/main/design/mvp/Text.md#import-and-export-definitions), `wit-id/is-label` also accepts uppercase fragments such as `HTTP-2` and rejects mixed case within a fragment.
Use `wit-id/is-identifier` to check a single hyphenated identifier.

```dx
(import std/text)
(import std/wit-id)

(test "a host interface has a qualified path and an exact version"
  (match (wit-id/parse "dx:viewport/metrics@0.1.0")
    ((Some {path "dx:viewport/metrics" version version}) (text/= (text/of version) "0.1.0"))
    (_ false)))
```

Use `text/of` on the complete identifier to retain prerelease and build labels.
A matching path alone does not establish compatibility.

# Unicode tables, normalization and segmentation

[Specification](../../spec.md) · [Standard library](index.md#standard-library) · [Glossary](../glossary.md)

The [Unicode table generator](../../tools/unicode-table.dx) now runs in dX.
The [command](../../tools/unicode.dx) checks each input digest before decoding.
Use [the launcher](../../tools/unicode.sh) with a local UCD directory to work offline.
It compares the generated files by default and replaces each changed file atomically only with `--write`.

[Character predicates](../../std/character.dx) check scalar validity and the Unicode 17.0.0 `White_Space` property.
`text/trim-start`, `text/trim-end` and `text/trim` use that property and preserve unpaired UTF-16 units.
The reader, comment scanner and test-name checker share the predicate without importing the case or normalization tables.

[Word iteration](../../std/text.dx) consumes both units of a valid surrogate pair and counts an isolated surrogate as one position.
The [word tests](../../tests/text.test.dx) cover every surrogate value next to a separator, another surrogate or the end of the input.

[Character classification](../../std/character.dx) recognizes Unicode 17.0.0 letters and decimal digits.
Each predicate links only its own table.
The [Unicode verifier](../../verify/unicode.mjs) compares all four character predicates over the full code point range.

[Extended grapheme clusters](../../std/grapheme.dx) preserve original text and half-open UTF-16 offsets.
The [rule generator](../../tools/grapheme-rule.dx) compiles the Unicode 17 rules into a forward scan with bounded state.
The verifier checks all 766 boundary vectors and [library tests](../../tests/grapheme.test.dx) exercise unpaired surrogates and long joining sequences.

[Unicode case conversion](../../std/unicode.dx) reuses unchanged input and copies the prefix before the first mapped scalar in one operation.
Uppercase, lowercase and case folding share a filter for pages with mappings and units that may expand.
Only candidate units need a table lookup to size the result.
The [case tests](../../tests/unicode.test.dx) cover expansion after this prefix, contextual Greek sigma and unpaired units in foreign text.

[Unicode normalization](../../std/unicode.dx) checks small per-form bitsets before allocating a decomposition buffer.
The [generator](../../tools/unicode-table.dx) marks every block that can require decomposition, reordering or composition.
Long disordered runs use stable counting sort by combining class.
The [normalization tests](../../tests/unicode.test.dx) check raw host text, ordering across skipped blocks and both sorting paths.

[Unicode casing](../../std/unicode.dx) uses the [Unicode 17.0.0 Character Database](https://www.unicode.org/Public/17.0.0/ucd/) under the [Unicode License v3](../../unicode-license.txt).
Use `unicode/uppercase` and `unicode/lowercase` for default full case conversion, including contextual Greek final sigma.
Use `unicode/fold-case` for comparison keys.
All three preserve unpaired UTF-16 units and omit normalization and locale tailoring.

Run `tools/unicode.sh --write UCD_DIRECTORY` to regenerate the tables or omit the directory to fetch the pinned data.
The generator checks the hashes of `UnicodeData.txt`, `SpecialCasing.txt`, `DerivedCoreProperties.txt`, `DerivedNormalizationProps.txt`, `CaseFolding.txt`, `GraphemeBreakProperty.txt` and `emoji-data.txt`.
Run `node verify/unicode.mjs COMPILER.wasm UCD_DIRECTORY` with a Unicode 17.0 Node runtime to check reproducibility, every scalar, sigma contexts, idempotence and tree shaking.
The verification bridge passes raw UTF-16 units so malformed input reaches the implementation.

Use `unicode/nfd` and `unicode/nfc` for canonical decomposition and composition.
Use `unicode/nfkd` and `unicode/nfkc` when compatibility distinctions such as letter width can be discarded.
The generator expands mappings recursively for each family and shares identical sequences within each pool.
Only canonical mappings outside the full composition exclusions supply composition pairs.
Standalone probes for NFD, NFC, NFKD and NFKC occupy 35,858, 47,919, 76,134 and 88,195 bytes respectively.
The runtime orders marks stably and handles Hangul algorithmically.
Use `unicode/is-nfd`, `unicode/is-nfc`, `unicode/is-nfkd` and `unicode/is-nfkc` to test whether normalization would change a string.
The predicates check combining order and the corresponding Unicode Quick_Check property.
A block of 16 basic-plane code units or 1,024 supplementary code points can skip the detailed lookup if every member has combining class zero and Quick_Check Yes.
Skipping a block resets the combining order check.
Any possible change sends the entire source through normalization so a later mark can still combine with an earlier starter.
Only ambiguous composition checks compare against normalized text.
Standalone NFD and NFKD predicates occupy 6,327 and 7,656 bytes respectively.
Include `NormalizationTest.txt` and `GraphemeBreakTest.txt` in the same [verification directory](../../verify/unicode.md) to check every normalization and grapheme boundary vector.
The verifier compares unused imports byte for byte and measures each probe independently.
With the verification bridge, folding occupies 4,243 bytes, uppercase conversion 4,231 and lowercase conversion 8,078.
The [search tests](../../tests/search.mjs) exercise full folding across line endings and paths.

Use `grapheme/boundaries` for UTF-16 offsets at [default extended grapheme boundaries](https://www.unicode.org/reports/tr29/tr29-47.html#Grapheme_Cluster_Boundary_Rules).
An empty input yields only zero.
For a nonempty input the first offset is zero and the last is the input length in UTF-16 units.
Use `grapheme/clusters` for the text between successive offsets and its original range.
Each unpaired surrogate occupies a separate cluster.

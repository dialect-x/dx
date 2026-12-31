# Unicode data and conformance

[Documentation](../docs/index.md) · [Verification](README.md) · [Glossary](../docs/glossary.md)

Run `./dx test verify/utf16.test.dx` to check [UTF-16 validity, counts and error offsets](utf16.test.dx) against the neighbors of each code unit.
The test checks all 65,536 units alone, after a high surrogate and before a low surrogate.
It also checks every sequence of up to five slots drawn from the six units at and around the surrogate boundaries.
These finite checks cover 9,331 boundary sequences, including the empty input.
The [compiled scan proof](utf16-law.md) checks a loop step for an arbitrary valid prefix.

Run `tools/unicode.sh` to download the pinned [Unicode 17.0.0 data](https://www.unicode.org/Public/17.0.0/ucd/) and check the generated tables byte for byte.
Pass a directory of local inputs to skip the download.
Use `--write` before the optional directory when regenerating the tables.

For the full check put all nine Unicode 17.0.0 files in one directory.
Use the basenames from `UnicodeData.txt`, `CaseFolding.txt`, `SpecialCasing.txt`, `DerivedCoreProperties.txt`, `DerivedNormalizationProps.txt`, `auxiliary/GraphemeBreakProperty.txt`, `emoji/emoji-data.txt`, `auxiliary/GraphemeBreakTest.txt` and `NormalizationTest.txt`.
Run [`verify/unicode.sh UCD_DIRECTORY`](unicode.sh) with Wasmtime to check input hashes and reproduce the tables before running the conformance checks.
Use `verify/unicode.sh --compiler FILE.wasm UCD_DIRECTORY` to select a standalone compiler.

The [character check](unicode-character.dx) compares all four predicates over every code point with the categories in `UnicodeData.txt`, including unassigned gaps and surrogate ranges.
The [casing check](unicode-case.dx) builds independent mappings for simple and full case conversion, folding and both sides of final sigma.
The [normalization check](unicode-normalization.dx) reconstructs decomposition and composition from the singleton vectors in Part 1 of `NormalizationTest.txt` and uses the combining classes in `UnicodeData.txt` for ordering.
Both checks compare blocks of 2,048 scalars, check idempotence and exercise [boundary inputs](unicode-data.dx) including lone surrogates.

The [vector check](unicode-vector.dx) verifies all four normalization forms and their predicates for every column of 20,034 rows.
It also compares the complete boundary iterator and successive calls to `grapheme/cluster-end` with the expected UTF-16 offsets in all 766 grapheme vectors.
The final step must report `None`.
The [client](unicode-client.dx) exchanges raw code units with the same separately compiled [conversion module](unicode-probe/conversion.dx) used for [size comparisons](unicode-size.dx).
The size checks compare unused imports byte for byte and ensure that stripped builds drop unused tables.

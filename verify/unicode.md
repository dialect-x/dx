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

For the full check use Node with Unicode 17.0 and put all nine files in one directory.
Use the basenames from `UnicodeData.txt`, `CaseFolding.txt`, `SpecialCasing.txt`, `DerivedCoreProperties.txt`, `DerivedNormalizationProps.txt`, `auxiliary/GraphemeBreakProperty.txt`, `emoji/emoji-data.txt`, `auxiliary/GraphemeBreakTest.txt` and `NormalizationTest.txt`.
Run `node verify/unicode.mjs COMPILER.wasm UCD_DIRECTORY` to check input hashes, reproducibility, unused imports, character classification, casing and normalization against the reference data and runtime.
The verifier also compares every extended grapheme boundary with the official test vectors, using UTF-16 offsets in the original input.

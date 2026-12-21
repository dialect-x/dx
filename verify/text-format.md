# Text format lengths, offsets and validation

[Verification](README.md) · [Library proofs](../docs/spec/proofs.md) · [Optimizer](../docs/spec/optimizer.md)

The [dX checker](text-format.dx) follows the instructions in compiled text-only calls to `text/format`.
It checks the shared helpers for two through four operands and inline copies for five and 130 operands.
The larger case uses multibyte local indices.

Run `tests/commands.sh text-format` for the instruction checks, [executable examples](format-parts.test.dx) and mutation checks.
Run `bash verify/text-format.sh` with Z3 on the path to solve the generated bit-vector queries as well.
Set `DX_COMPILER` to check a particular standalone compiler.

## Measurement

The checker reads a [validated module](integer/fixture.dx) with one function export named `check`.
It follows each input reference to a helper parameter or a saved local and requires a mutable packed i16 array at type index zero.
It checks the first length, every addition and accumulator update, the signed overflow branch and the allocation with the resulting length.

Assume each input has between zero and 2³¹ − 1 UTF-16 units.
Initially the cursor and the accumulator both equal the first length.
The accumulator sign is clear exactly while the measured prefix fits in a signed i32.
When clear, the cursor is the exact prefix length.

Z3 checks an arbitrary step under this invariant.
The query compares a 32-bit addition with an exact 33-bit sum.
The first overflowing addition sets the sign bit and bitwise OR preserves it even if the cursor later wraps.
The branch traps on this sign before allocating the result.
The [driver](text-format.sh) requires the same proof obligation for every accepted fixture.

## Reverse copies

For a fitting prefix of length `at` and next fragment length `n`, Z3 checks that the end is exact and subtracting `n` recovers `at`.
The checker requires each subtraction to update the cursor and each copy to read its entire input from index zero.
The last two destinations in reverse order use the first length and zero directly.
Z3 checks that the second destination plus its length reaches the exact end of the two-fragment prefix.
The copies therefore partition the fresh array in argument order, including empty fragments and repeated references.
Both the inline body and the shared helper finish with a tail call to a function that takes and returns one string.

The original query must return `unsat`.
Replacing OR with XOR loses an earlier overflow for lengths [2147483647, 1, 0].
Reading the second length as the second destination gives offset two instead of one for lengths [1, 2].
Both changes must give `sat` at those specific steps.
The checker also rejects a reversed subtraction, a different source reference or a missing transfer to validation.

## Checking the joined text

The [validation checker](format-validation.dx) follows the tail call to the UTF-16 loop.
It requires a guard that returns the original array immediately for empty input.
At every subsequent iteration a nonempty prefix remains to be checked.
The suffix after it consists entirely of complete Unicode scalar values.

The loop reads the final unit of the prefix.
Only a surrogate needs a second read.
Before reading, the code requires both a low surrogate and a unit before it.
That unit must be a high surrogate.

The second query uses a positive 32-bit prefix length and arbitrary 16-bit values at its last two positions.
For a one-unit input the second value is unconstrained and the code must skip the second read.
Z3 checks each index before use and compares the emitted prefix tests with the inclusive ranges U+D800 through U+DBFF and U+DC00 through U+DFFF.
Every accepted step consumes one complete scalar and strictly decreases the remaining length.
Induction therefore reaches the empty prefix exactly for well-formed input.
The matched exit returns the same array.

A changed five-bit prefix admits a lone high surrogate.
Changing either six-bit tag rejects the pair U+D800 U+DC00.
The driver requires these counterexamples and separately rejects a broken guard on the second read.

## Scope

The arithmetic proof covers every allowed input length at each matched step.
The dX test separately compares 1,024 combinations of five short fragments against forward joining.
The argument trusts Wasm validation, the instruction decoder, the checker and Z3.
It assumes successful allocation for fitting lengths.
The validation proof concerns the fresh output array from the first length read to the final return.
It does not cover the conversion of non-text operands or code outside the matched helpers.
The [emission tests](../tests/signatures.mjs) cover operand effects, mixed formatting, surrogate boundaries and long lists of repeated operands.

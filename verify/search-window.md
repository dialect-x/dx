# A safe skip in literal text search

[Verification](README.md) · [Search implementation](../std/text.dx) · [UTF-16 offsets](../docs/glossary.md#utf-16-offset)

Run `tests/commands.sh search-window` to check the emitted code and generate the solver queries.
Run `bash verify/search-window.sh` with Z3 on the search path to prove the step and replay counterexamples.
The [driver](search-window.sh) builds an ordinary [call to `text/contains`](search-window.test.dx) and validates the module.
The [dX verifier](search-window.dx) checks that `contains` starts at zero, follows the call after the first failed candidate and checks how the mask and stride reach the search loop.

## Why a window can move

Let the needle have length `n` and let the current window begin at `pos`.
The window fits in the source and `n` is at least two.
A match at `pos + d` must align the last unit of this window with `needle[n - (d + 1)]` whenever `0 < d < n`.

The stride is at most the length of the needle.
For each distance `d` below the stride, the mask loop visits `k = d + 1` and marks the unit at `n - k`.
It takes the low six bits of the unit as the shift count, as required by the Wasm `i64.shl` instruction.
Several units can share a bit.
That can cause an extra comparison.

The solver checks an arbitrary such distance and an arbitrary 16-bit unit, including isolated surrogates.
The other bits of the mask are unconstrained because the loop combines marks with bitwise OR.
If this unit has been marked, the step must advance by at most `d`.
Any larger step therefore rules out a match at that distance.

## Checked properties

The verifier reads constants from the compiled stride calculation, the complete mask loop and the part of the search loop that computes the next position.
The bit-vector query asks whether any of these properties can fail.

- The stride lies between two and `n`.
- Each mask iteration reads a valid unit and decrements the counter by one until it reaches one.
- The final unit lies inside the source and aligns with the required needle index.
- The next position advances by at least one and at most the stride without wrapping.
- No shorter shift can align a marked unit and still be skipped.

An `unsat` result establishes these local properties for nonnegative signed 32-bit lengths and valid starting positions.
The proof assumes a validated module, non-null inputs, the instruction reader, the translation and Z3.
The initial search, subsequent comparisons and fallback to prefix matching are outside this step.
[Executable tests](../tests/text.test.dx) check first offsets, collisions, long runs and overlapping matches.

## Controls

The verifier rejects changes to the array width, reference nullability, unsigned read, mask operation, shift or window bound.
A mark that sets an extra bit still admits the proof.
Four other changes must produce witnesses.

| Change | Effect |
| --- | --- |
| Mark with zero | The mask forgets every possible shorter alignment. |
| End the mask loop at two | It misses the unit immediately before the last. |
| Test a different bit | A present unit can appear absent. |
| Advance by two on a hit | A match one unit ahead can disappear. |

For each witness, Z3 chooses the raw unit `u` in a pattern `[42 u 42]`.
The driver passes that pattern and `[33 42 42 u 42]` directly to Wasm.
Only the original module finds the match at offset two.

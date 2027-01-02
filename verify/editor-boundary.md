# UTF-16 editor boundaries

[Documentation](../docs/index.md) · [Verification](README.md) · [Glossary](../docs/glossary.md#utf-16-offset)

Run `tests/commands.sh editor-boundary` for the [cursor model](editor-boundary.test.dx), [edit model](#sequential-editor-changes), query generation and executable witnesses.
Run `bash verify/editor-boundary.sh` with Z3 to solve the queries as well.

## Boundary safety

The [checker](editor-boundary.dx) follows the call from the two-unit replay function `check` to the compiled [editor boundary predicate](../std/line-index.dx).
It requires a validated, import-free Wasm module with the expected signatures and a packed 16-bit array.
It treats the predicate's length as any nonnegative signed 32-bit integer and its offset as any 32-bit pattern.
The two units supplied to the replay function limit only the concrete calls.

The supported instructions can read only the unit at the offset and its immediate predecessor.
Two independent 16-bit variables cover these distinct locations in every input.
The checker tracks a separate safety condition for each symbolic value.
A conditional requires safe evaluation of its test and of the selected branch.
Unsigned array bounds checks include the wrapped subtraction at offset zero.

A counterexample is an out-of-bounds read or a return value different from the expected zero or one.
Offsets from zero through the length are valid except between CR and LF or between a high and a low surrogate.
The specification uses the top six bits of each unit to identify surrogate pairs.
An isolated surrogate has a boundary on both sides.
An `unsat` result rules out both kinds of counterexample for the recognized code.
The argument assumes the Wasm validator, instruction reader, translation and Z3 are correct.

## Concrete witnesses

The [driver](editor-boundary.sh) rejects a module that replaces unsigned array loads with signed loads.
For each type-checked source change below, Z3 must find a counterexample both with free inputs and at the specified witness.
The driver also runs the original and altered Wasm on those inputs.

| Change | Units | Offset | Original | Altered |
| --- | --- | ---: | --- | --- |
| Exclude the last member of each surrogate range | DBFF DFFF | 1 | false | true |
| Test for a second CR in place of LF | 000D 000A | 1 | false | true |
| Use a signed length comparison | 000D 000A | −1 | false | trap |

For the negative offset, the solver can assign neighboring values that would give the expected false answer.
The separate safety condition still catches the invalid read.

## Bounded coordinate model

A forward cursor counts whole symbols independently of the index.
It combines CRLF, advances two UTF-16 units for a supplementary scalar and counts any isolated surrogate once.
The alphabet contains CR, LF and the units on either side of the three surrogate range boundaries.
All 299,593 strings through six units cover 2,054,353 offsets.
The empty input has its own test.
Each of the eight leading units starts a separate test covering all 37,449 suffixes of length zero through five.
The inverse-search mutation must fail all eight groups.

At an editor boundary both the raw position and the diagnostic position must map back to the original offset.
At each of the 113,685 split offsets the raw position has no editor inverse and the diagnostic position maps just past the pair.
The cursor checks the indexed line start at every offset, the first column beyond each line and the final line count.
Changing the inverse search to use strict comparison leaves the compiled boundary fixture byte-identical.
The inverse and line calculations have bounded coverage only.

## Sequential editor changes

Run `./dx test verify/text-change.test.dx` for the [edit model](text-change.test.dx) alone.
For `text-change/replace-at` the model tries every word of up to three units over the five-unit alphabet below.
It checks both offsets from −1 through one past the end and all six replacements of zero or one unit.
The 31,284 cases compare the result with raw slices and check both cuts independently.
The driver drops each endpoint check separately while retaining the numeric bounds and requires this test to fail.

The sequential model checks whole batches.
It compares [`text-change/try-apply`](../std/text-change.dx) with a fresh scan from the beginning of the current text for each endpoint.
It recognizes surrogate pairs by the top six bits of each unit, combines CRLF and rebuilds each edit from raw UTF-16 slices.
It compares the final units on success and the first invalid change index on failure.

For a bound `n`, take every nonnegative row and column with sum at most `n`.
This includes every valid position in any text of at most `n` UTF-16 units.
Use every ordered pair of these positions, including reversed and invalid ranges, plus a whole-document replacement.

- **Pairs** start with all 31 strings through two units over `x`, CR, LF, D800 and DFFF.
  The first change uses bound 2 and inserts the empty string or one alphabet unit.
  Separate tests cover each of the six first insertion values.
  The second change uses bound 3 and inserts `!`.
  This gives 695,082 batches with 7,778 successes, 579,336 errors at index 0 and 107,968 at index 1.
- **Triples** insert `a-b.` after the opening bracket of `[tail]`, choosing each of `a` and `b` from the alphabet.
  Deleting the hyphen can create CRLF or a surrogate pair inside the insertion.
  The third change uses bound 9 and inserts `!`.
  This gives 75,650 batches with 1,380 successes and 74,270 errors at index 2.

The driver changes the splice guard to omit D800.
Starting with DFFF followed by `x`, insert D800 at column 0 to make column 1 split a pair.
The next insertion at that column must fail at index 1.
Both surrogate insertion groups catch the changed guard without a solver.
The other four groups must still pass.
Larger documents, other values and longer batches lie outside this bounded comparison.

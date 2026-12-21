# UTF-16 editor boundaries

[Documentation](../docs/index.md) · [Verification](README.md) · [Glossary](../docs/glossary.md#utf-16-offset)

Run `tests/commands.sh editor-boundary` for the [cursor model](editor-boundary.test.dx), query generation and executable witnesses.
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

At an editor boundary both the raw position and the diagnostic position must map back to the original offset.
At each of the 113,685 split offsets the raw position has no editor inverse and the diagnostic position maps just past the pair.
The cursor also checks the first column beyond each line.
Changing the inverse search to use strict comparison leaves the compiled boundary fixture byte-identical and fails the cursor test.
The inverse and line calculations have bounded coverage only.

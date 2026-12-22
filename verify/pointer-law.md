# Preserving JSON Pointer token boundaries

[Verification](README.md) · [JSON Pointer construction](../.claude/skills/dx/references/standard-library/json-pointer.md#build-a-pointer) · [Implementation](../std/json-pointer.dx)

A token starts with one slash, even when the key is empty.
A slash inside a key becomes `~1` and a tilde becomes `~0`.
All other UTF-16 units must keep their value and position relative to the surrounding escapes.

Run `tests/commands.sh pointer-law` to check the emitted instructions, generate the query and replay fixed inputs without a solver.
Run `bash verify/pointer-law.sh` with Z3 on the path to prove the local steps and replay solver witnesses.

## Two steps in the emitted writer

The [driver](pointer-law.sh) builds and validates a [client](pointer-law.test.dx) of `json-pointer/of-tokens`.
The [dX checker](pointer-law.dx) identifies the unique callback with the token writer's signature and follows its tail call into the escape loop.
It reads the constants from the instructions, including both copy offsets, both output advances and the values stored into the packed array.

The query considers an arbitrary free slot `at` in an output of length `limit` up to 2,147,483,647.
It uses that position independently in each of two steps.

- **Every token starts with a slash.**
  The writer must store the slash at `at` and start either path at `at + 1`.
  When the token fits, the plain path must copy its entire contents from index zero and return the first free position after the copy.
  A zero-length copy may start at the end of the output.
- **Each iteration consumes one input unit.**
  Given room for the reference spelling, the escaping loop must write exactly that spelling and advance by its width without wrapping.
  A second write must immediately follow the first and remain inside the output.
  Neither write may introduce a slash.
  A packed store retains the low 16 bits of its operand.

The matched loop starts at input index zero, tests for the end before reading and adds one to the input index on either branch.
At the end it returns the output position unchanged.
An `unsat` answer therefore lets the unit step extend any correctly written prefix until the token is complete.
The copy path preserves the same boundary when its token contains neither slash nor tilde.

The argument assumes the expected callback environment, separate input and output arrays with no concurrent changes, enough space for the reference spelling and correct selection of the copy path.
It trusts Wasm validation and execution, the [instruction reader](../std/wasm.dx), the checker and Z3.
It covers the recognized writer and loop in this client.
Callback dispatch, measurement, allocation and malformed input handling remain outside the symbolic argument.

## Executable checks

The client tests all 65,536 single units and all 1,048,576 surrogate pairs through the public constructor.
The test groups all pairs with the same high surrogate in one token.
A preceding tilde forces the escaping path and a following empty key exposes the returned position.
Each isolated surrogate must fail at offset two on its own between empty keys and at offset eight after a tilde key, a supplementary character and a slash.

The checker rejects five validated changes to the array width, reference nullability, unsigned read, position update or copy source.
Storing 65,585 in place of 49 still yields the digit `1` after truncation and must admit the proof.
A changed digit, a short advance, a changed separator and a copy over the separator must each yield a counterexample.
The driver passes each witness as an integer to both Wasm clients so the check observes the complete spelling produced by each constructor.

Changing the measurement error to the index within the token leaves the writer query identical.
The executable check still catches the wrong offset for an isolated high surrogate.

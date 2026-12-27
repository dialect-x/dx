# Checking the compiled hexadecimal decoder

[Verification](README.md) · [Library proofs](../docs/spec/proofs.md) · [Hexadecimal bytes](../.claude/skills/dx/references/standard-library/bytes.md#hexadecimal-bytes)

The [client](hex.test.dx) calls [`hex/read-u64`](../std/hex.dx) with a text value and a starting UTF-16 offset.
For a nonempty suffix of ASCII hexadecimal digits, the result must be its unsigned value if it fits in 64 bits and `Overflow` otherwise.
An invalid starting offset or any invalid digit gives `Malformed`, even after overflow.

Run `bash verify/hex-law.sh` with Z3 on the path.
Run `tests/commands.sh hex-law` for the same structural checks, query generation and executable examples without a solver.

## From Wasm to one step

The [driver](hex-law.sh) compiles and validates the client before passing the binary to the [dX checker](hex-law.dx).
The checker follows the exported function into the decoder, the scan loop and the digit classifier.
It checks parameter types, packed input, result layouts, error tags, control flow, array access and local updates.
Only the end of the input may report overflow.
The checker extracts the three range tests, digit offsets and shift counts from the instructions.
It reads the constant fallback passed by the scan and checks that the classifier returns its second argument on a miss.
The query uses the low six bits of each shift count as Wasm does.

Take a stable array of length `n` between zero and 2,147,483,647 inclusive.
The initial unsigned offset test must accept precisely the signed offsets in `[0, n)`.
An accepted start initializes the word to zero and the overflow flag to false.

At the loop boundary the scanned prefix contains only digits.
The word holds its mathematical value modulo 2⁶⁴ and the flag says whether the value is at least 2⁶⁴.
The loop returns at `i = n`.
For every `i < n`, every 16-bit code unit, every word and either flag, the query looks for a counterexample to these properties.

- The next index strictly increases and stays at or below `n`.
- A negative digit result identifies exactly the code units outside 0–9, A–F and a–f.
- For a valid digit the classifier gives its base-16 value.
- The new word equals the low 64 bits of the old word times 16 plus the digit.
- The new flag is true precisely when the old flag was true or the update carries into the high four bits.

The reference uses inclusive ASCII ranges and an exact 68-bit multiply and add.
An `unsat` result establishes the step.
By induction the scan reads within the input and terminates.
Once the value exceeds 64 bits, appending any valid digit cannot make it fit again.
An invalid digit takes the immediate error branch regardless of the flag.

## Checks and assumptions

The driver rejects changes to the input representation, result tags, bounds, reads and loop state.
Changing a left shift from 4 to 68 must preserve the query.
Six further mutations change the accepted alphabet, the fallback, a digit value, the shift or the overflow threshold.
Changing the fallback from `-1` to `0` makes the decoder accept a slash as zero.
The driver uses a concrete prefix and final code unit for each counterexample, constrains the solver to that state and executes the same input in the original and altered modules.
The returned tag separates the full range of successful words from both errors.

The argument assumes Wasm validation, correct execution and sufficient resources.
It trusts the [fixture decoder](integer/fixture.dx), the [instruction reader](../std/wasm.dx), the checker and Z3.
It covers the compiled decoder in this client.
The [reader tests](../tests/reader.test.dx) separately cover token boundaries, source diagnostics and i32 range checks.

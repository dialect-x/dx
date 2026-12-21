# Checking the compiled UTF-16 scan

[Documentation](../docs/index.md) · [Verification](README.md) · [Glossary](../docs/glossary.md)

The [client](utf16.test.dx) calls [`utf16/is-well-formed`](../std/utf16.dx) on a packed input.
For lengths from zero through 2,147,483,647 inclusive, the emitted loop must read within the array, terminate and accept precisely the inputs whose surrogates form complete pairs.

## Reproduce the check

Run `bash verify/utf16-law.sh` with Z3 on the path.
The [driver](utf16-law.sh) builds a standalone module and validates it before the [dX checker](utf16-law.dx) reads its instructions.
Run `tests/commands.sh utf16-law` for the [finite tests](unicode.md), instruction checks and query generation alone.

## One iteration

The checker follows the single `check` export through the predicate into the scan.
It requires a non-null packed i16 array and checks the signatures along this path.
It matches the initial counters, unsigned reads, branches, local updates and signed result test.
It takes the two masks and three surrogate constants from those instructions.

At a loop boundary the first `i` units form a valid prefix of the `n` input units, with `pairs` complete surrogate pairs.
Initially the prefix is empty.
The SMT query considers every state with `0 <= i <= n` and `0 <= pairs <= floor(i / 2)`.
It represents the next two units by independent 16-bit values and the counters by 32-bit words.
Unused values can be arbitrary.

The reference decision uses the inclusive ranges U+D800 through U+DBFF and U+DC00 through U+DFFF.
A high surrogate followed by an available low surrogate consumes two slots.
Any other surrogate starts an error.
An ordinary unit consumes one slot.

An `unsat` result excludes all of the following counterexamples.

- A read can reach or pass the end of the input.
- The loop disagrees with the reference about an error or the width of a valid scalar.
- An advance fails to increase `i`, breaks the counter bounds or increases the scalar count `i - pairs` by a value other than one.
- A failing offset tests negative or a completed scan fails to encode the pair count as its bitwise complement.

The matched instructions add one to the pair count exactly when they advance by two.
Therefore induction preserves the valid prefix and its count.
Every successful step decreases `n - i`, so the loop reaches the end or returns the first unpaired offset.
The final signed comparison accepts only completion.

## Negative controls

The checker rejects validated modules with byte storage, a nullable input, signed reads, a shortened pair step, a changed loop bound or an unsigned result comparison.
The driver also recompiles three changes to the surrogate constants.
For each change it asks Z3 for a failing one-unit input or a valid pair that is rejected.
It replays the resulting units against both modules by constructing the array inside Wasm.
This keeps an isolated surrogate intact across the host boundary.

The argument trusts Wasm validation and execution, the [module decoder](integer/fixture.dx), the [instruction reader](../std/wasm.dx), the checker and Z3.
It assumes a stable array during a call.
It covers the emitted predicate for this client.
The [byte-stream decoder and range operations](../.claude/skills/dx/references/standard-library/packed.md#utf-16-code-units) have separate executable tests.

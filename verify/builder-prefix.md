# A bounded prefix across fragments

[Documentation](../docs/index.md) · [Verification](README.md) · [Glossary](../docs/glossary.md#utf-16-offset)

The [builder](../std/text.dx) can end one fragment with a high surrogate and start the next with its low surrogate.
A budget that ends between them must exclude both.
A high surrogate followed by an ordinary unit still fits.

Run the following commands with Wasmtime and Z3 on the search path.

```sh
./dx check std/text.dx
./dx run verify/text-prefix.dx --builder < std/text.dx | z3 -in
```

## What the proof checks

The [shape check](builder-shape.dx) reads the declarations and checks the buffer, the source and destination of each copy, the initial offsets and the final call to `prefix-code-units`.
It checks the individual stores for one and two units and the bulk copy for longer fragments.
All three paths advance by the same length expression.
The [translator](text-prefix.dx) uses the actual capacity, comparison, next fragment index, next offset and final count from those declarations.
Unsupported operations stop translation.

For an interior budget `k`, the proof checks that the temporary buffer is nonempty, fits in the input and holds at most `k + 1` units.
A nonpositive budget returns empty text and a budget covering the whole input returns the joined text.

Suppose the first `i` fragments supplied `a` units of a buffer of length `p`.
The copied units equal the first `a` input units in order.
Initially both offsets are zero.
Since fragments are nonempty, `i ≤ a`.
While `a < p`, there must be another fragment because `p` is at most the combined length.

The query considers every such state and every possible length `m` for the next fragment.

- A recursive step must copy all `m` units, advance the index by one and reach exactly `a + m` without wrapping or filling the buffer.
  Each step consumes at least one remaining unit.
- A final step must copy exactly `p − a` units from a fragment that holds at least that many.

These checks establish the induction step for a contiguous prefix of length `p`.
The [text proof](text-prefix.md) can then reason about the same input units up to that length.
It checks the boundary and maximality against the **full** input, so missing the low surrogate just beyond the budget is observable.

An `unsat` result rules out a violation of the arithmetic or prefix obligations in this model.
The argument assumes an unchanged builder with nonempty fragments whose total fits in a signed 32-bit integer and agrees with `builder-length`.
It assumes successful allocation, the contracts of vector access, array copy and `of-builder` and the [text proof assumptions](text-prefix.md#scope).

## Executable checks

Run [`verify/text-prefix.sh`](text-prefix.sh) for the original implementations and their negative controls.
The builder replay appends `A`, the high half of `🙂` and its low half separately.
For budgets of two, one and three the expected lengths are one, one and three.

| Temporary change | Expected observation in Wasm |
| --- | --- |
| Allocate only the budget or omit the final copied unit | A budget of two leaves a high surrogate at the end. |
| Allocate two extra units or recurse on an exact fit | The copy reads past the last fragment and traps. |
| Skip a fragment or reuse the old destination offset | The buffer cannot fill before the fragments run out and the copy traps. |

The [library tests](../tests/text.test.dx) compare all 64 partitions of a seven-unit input against both a known cut and the contiguous function.
The [command tests](../tests/commands/list-law.sh) exercise rejection of unsupported edits without a solver.

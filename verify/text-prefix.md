# A maximal UTF-16 prefix

[Documentation](../docs/index.md) · [Verification](README.md) · [Glossary](../docs/glossary.md#utf-16-offset)

Run `verify/text-prefix.sh` from the repository root with Wasmtime and Z3 on the search path.
The [driver](text-prefix.sh) checks [the text module](../std/text.dx), runs the proof and replays the original and five temporary edits in Wasm.
It also runs the [builder proof](builder-prefix.md) and its six temporary edits.
To inspect just the original query, run these commands.

```sh
./dx check std/text.dx
./dx run verify/text-prefix.dx < std/text.dx | z3 -in
```

## What the result means

An `unsat` result rules out a counterexample in the model.
The input can be any sequence of UTF-16 units, including isolated surrogates.
Its length is a nonnegative signed 32-bit integer and the budget can be any signed 32-bit integer.

The [dX checker](text-prefix.dx) reads the bodies of `prefix-code-units` and `next-symbol`.
Every supported text value is the input, the empty string or a slice from zero, so its length specifies its contents.
The checker carries a separate safety condition for each expression.
A binding must be safe even when its value is unused.
Only the chosen arm of a conditional must be safe.

The query asks whether a read or slice can go out of bounds, the length can exceed the clamped budget or the cut can split a pair.
It also asks whether some longer valid prefix fits.
The boundary predicate identifies high and low surrogates by their top six bits, independently of the decimal ranges in the implementation.

## Negative controls

The driver requires `sat` for every mutation and checks the concrete results below.
The first three samples have a budget of two units.

| Change | Wasm observation |
| --- | --- |
| [Swap the operands](../.claude/skills/dx/references/commands/rewrite.md#reorder-or-repeat-arguments) of the boundary comparison | `A🙂` keeps two units and ends in a high surrogate. |
| Always back up at an interior cut | `ABC` keeps one unit even though two fit. |
| Exclude the final low surrogate from the range | A cut through the pair for U+10FFFF leaves its high surrogate. |
| Treat zero as an interior cut | A zero budget for `x` reads at index −1 and traps. |
| Bind an unused slice ending past the input | Evaluating the binding traps. |

## Scope

The proof assumes a type-checked module, the documented behavior of `slice-code-units`, the text intrinsics, the reader, the translation to bit vectors and Z3.
It covers source semantics and leaves compilation and allocation behavior to the [executable tests](../tests/text.test.dx).
The accepted fragment includes direct standard imports, nonnegative integer literals, addition, subtraction, signed comparisons, lexical bindings and conditionals.
Each match must have a single inclusive range, an optional guard and a fallback.
The [checker tests](text-prefix.test.dx) exercise shadowed variables, eager reads and rejection of unsupported operations.
An alternative binding for `text` or a local declaration of a modeled operator could change the meaning of unchanged syntax, so the checker rejects both.

The `list-law` command group checks translation of the real module without requiring a solver.
Run the full driver after editing either body or the checker.

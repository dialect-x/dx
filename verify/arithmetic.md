# Integer operations in emitted Wasm

[Documentation](../docs/index.md) · [Verification](README.md) · [Glossary](../docs/glossary.md)

## Integer widening proof

Run both optional proofs from the repository root with the standalone dX toolchain, Node, wasm-tools and a Python virtual environment.
Set `DX_COMPILER` to an absolute path to reuse an already verified command across both runs.

```sh
(
  set -eu
  work=$(mktemp -d)
  trap 'rm -rf -- "$work"' EXIT
  python3 -m venv "$work/proof"
  python="$work/proof/bin/python"
  "$python" -m pip install z3-solver==4.15.4.0
  "$python" -B verify/widening.py
  "$python" -B verify/wide.py
)
```

The checker compiles six unary functions with `dx build --module` and decodes each binary directly.
Each function is exported as `check`.

| Fixture | Property for every input |
|---|---|
| Signed and unsigned widening | The low 32 bits equal the i32 input. Signed widening copies bit 31 into every high bit. Unsigned widening clears the high word. |
| Widen then wrap | Both round trips recover the original i32. |
| Wrap then widen | For every i64 input, the result depends only on its low word, interpreted with the chosen signedness. |

The decoder checks the module header, function signature, export and body.
Its instruction model supports `local.get 0`, `i64.extend_i32_s`, `i64.extend_i32_u`, `i32.wrap_i64` and `end`.
It accepts one straight-line function with no declared locals or imports and skips custom sections.
An unsupported module shape or opcode fails the check.

All six queries asking whether the decoded body differed from the property returned `unsat`.
As a negative control, the checker changes the signed extension opcode to unsigned in a copy of the signed fixture.
Z3 returned input −1.
Replaying that input in Node returned −1 from the original module and 4,294,967,295 from the mutated one.

The proof covers the emitted fixture bodies across their entire input domains.
It assumes the decoder, the bit-vector interpretation of the supported Wasm instructions and Z3 are correct.
Runtime replay provides a separate check of the concrete counterexample.

## Two-word addition and subtraction proof

The checker compiles two public Wasm wrappers around the actual [wide library](../std/wide.dx).
It validates each binary with wasm-tools and checks the argument order, pair constructor and tail call in the disassembly.
It then symbolically executes the pair field reads, arithmetic and carry or borrow calculation.
Unsupported instructions or changes to the expected wrapper fail the check.

With Binaryen's `wasm-opt` on the search path, add `--optimized` to the `verify/wide.py` invocation above to repeat the proof after `-O3` inlining.
The optional run was checked with Binaryen 125 and 132.

Z3 checks whether the two returned words, concatenated high then low, can differ from addition or subtraction modulo 2¹²⁸.
Both queries return `unsat`.
Replacing each export’s unsigned comparison with a signed one gives a satisfiable query.
For each proof the checker replays the witness against that binary and its mutated copy in Node and compares both result words with the model.

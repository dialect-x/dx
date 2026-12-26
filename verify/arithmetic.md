# Integer operations in emitted Wasm

[Documentation](../docs/index.md) · [Verification](README.md) · [Glossary](../docs/glossary.md)

Run `tests/run-wasm.sh wide` to compare [portable two-word arithmetic](../tests/wasm/wide/check.dx) and native instructions with an [independent base-256 calculation](../tests/wasm/wide/native.dx).
Use `tests/run-wasm.sh wide-recovery` to check [both result words and operand order](../tests/wasm/wide-recovery/check.dx) after recovering Wasm as dX.

## Run the proofs

Run from the checkout root with the [standalone dX toolchain](../README.md#quick-start), Wasmtime, wasm-tools, Cargo and the `z3` executable on the search path.
Use the native [Rust host](../host/README.md#integer-verification) on Linux or Apple Silicon macOS.
The ordinary compiler, runtime and dX tests do not need Z3 or its Python bindings.

```sh
./dx test --workspace . verify/integer
cargo test --locked -p dx-solver
./dx test verify/integer-model.test.dx verify/integer-mutation.test.dx
verify/integer.sh
```

Pass `--compiler FILE.wasm` to the [runner](integer.sh) to use a specific standalone compiler.
With Binaryen's `wasm-opt` on the search path, append `--optimized` to repeat the two-word proof and its negative controls after `-O3` inlining.

The [dX driver](integer-proof.dx) generates fixtures for a single batch compilation.
The [negative controls](integer-mutation.dx) use wasm-tools to disassemble and reassemble each selected module.
The runner validates each binary with wasm-tools and the driver checks that exactly the intended opcode byte changed.
The [dX component](integer/verify.dx) reads the binary instructions and constructs a quantifier-free bit-vector formula for a counterexample.
It asks the [solver interface](../wit/README.md#bit-vector-solver) whether the computed result can differ from the specification.
Only `unsat` discharges an obligation.
Every deliberate change must produce `sat` and a model whose results agree with execution of both binaries in Wasmtime.
An unsupported module, trap, invalid model, unavailable solver, timeout or `unknown` result fails the run.

## Integer widening proof

The [reader](integer/fixture.dx) requires a single function export named `check` and accepts only type, function, export, code and custom sections.
The [widening model](integer/widening.dx) accepts one unary function without locals.
Its body must read local zero, perform at most two `i64.extend_i32_s`, `i64.extend_i32_u` or `i32.wrap_i64` conversions of the appropriate input width and end at the expected width.

| Fixture | Property for every input |
| --- | --- |
| Signed and unsigned widening | Both preserve the low word and fill the high word with copies of bit 31 for signed widening or zeros for unsigned widening. |
| Widen then wrap | Both round trips recover the original i32. |
| Wrap then widen | The result depends only on the low word of the i64 input with the selected signedness. |

The requested model contains the input, computed result and specified result in that order.
The driver replaces the signed extension with an unsigned extension in a copy of the first fixture.
At input −1 the original returns −1 and the changed module returns 4,294,967,295.
The check accepts any negative witness that reproduces the discrepancy.

## Two-word addition and subtraction proof

The driver builds wrappers around [wide addition and subtraction](../std/wide.dx).
The [arithmetic model](integer/arithmetic.dx) checks the signatures, pair construction, argument order and tail call of each wrapper or reads the inlined operations directly.
It interprets the local variables, field reads, arithmetic and carry or borrow computation.
The specification concatenates the high and low words of each input and performs one addition or subtraction modulo 2¹²⁸.

The solver supplies four input words, two computed words and two specified words.
Each pair is low word first.
Changing the unsigned comparison to a signed comparison must produce a counterexample.
The driver also checks the specified result with [independent 128-bit modular arithmetic](integer-model.dx) over four 32-bit limbs.

## Scope

Each proof covers the entire input domain of the emitted fixture.
It assumes correct validation and decoding of the Wasm, correct symbolic semantics for the supported instructions and a sound solver.
Concrete replay checks witnesses, while unsatisfiability still relies on the solver.
These checks establish no property of other emitted programs.

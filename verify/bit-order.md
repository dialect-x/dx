# Checking byte swaps and bit reversal

[Verification](README.md) · [Library proofs](../docs/spec/proofs.md) · [Integer operations](../.claude/skills/dx/references/numerics/scalars.md#byte-order-and-bit-order)

Run `tests/commands.sh bit-order` to prove the four compiled operations in [std/i32](../std/i32.dx) and [std/i64](../std/i64.dx).
The [driver](bit-order.sh) builds each operation as the only export of a standalone client.
It validates the binary with `wasm-tools` before the [dX verifier](bit-order.dx) reads it.
The proof runs without a solver.

## What each output bit contains

Number bits from zero at the least significant end of a word of width `w`.
Bit reversal sends input bit `w - 1 - i` to output bit `i`.
For a byte swap, write `i = 8b + k` with `0 ≤ k < 8`.
Output bit `i` must come from input bit `8(w/8 - 1 - b) + k`.

The verifier starts with a distinct symbol for each input bit.
Every intermediate bit must be zero, one or one of these symbols.
Local reads, writes and calls preserve these meanings.
Wrapping keeps the low 32 positions and unsigned extension fills the new positions with zero.
A rotation permutes the positions and a logical shift fills vacated positions with zero.
The effective shift count must be constant after taking the low five or six bits.

For AND and OR, a constant bit determines the answer or leaves the other bit unchanged.
Combining a symbol with itself preserves it.
Combining two distinct symbols stops the proof.
Thus every accepted instruction preserves the exact value of every position for any assignment of the input bits.
Equality of the final symbols with the required positions proves the result for all input words.
If two positions differ, some assignment distinguishes them.
A constant output bit also fails because the required input bit can take either value.

## Limits and checks

The [fixture reader](integer/fixture.dx) accepts an import-free module with one function export named `check`.
The verifier follows direct calls from that entry and checks each signature, local slot and operand stack.
It accepts straight-line unary integer functions with equal input and output widths, up to 16 extra i32 locals and bodies under 256 bytes.
A shared budget permits at most 32 invocations across the call tree.
Unsupported instructions, a nonconstant effective shift count or an exhausted budget leave the claim unproved.

The [dX tests](bit-order.test.dx) include a signed rotation immediate and a mismatched function signature.
The driver changes masks, local indices and shifts in the compiled binaries and replays three wrong results in Wasmtime.
It also checks that equivalent shift counts still pass and that unsupported changes stop the proof.
The [library tests](../tests/bit-order.test.dx) cover explicit examples and the relationship to packed byte fields.

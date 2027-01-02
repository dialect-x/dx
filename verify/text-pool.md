# Eager text initialization

[Verification](README.md) · [Text literals](../docs/spec/runtime.md) · [Binary writer](../compiler/binary.dx)

Run these checks from the checkout root with the current dX compiler, Wasmtime, wasm-tools and Z3.

```sh
./dx test verify/text-pool.test.dx verify/text-size.test.dx
bash verify/text-pool.sh
```

The [driver](text-pool.sh) checks the command compiler, its adapter, the verifier itself and three clients with user startup and both active and passive data.
One client has more than 512 literals so that its initializer calls private blocks.
It also checks the size proof on the actual writer.
Run `tests/commands.sh text-pool` to check the verifier, all three clients, nine altered binaries and the shape of the live writer without Z3.
The ordinary dX tests also require no solver.

## Checking another module

Validate the binary before supplying it to the checker.
Use `--start N` after the script name when the generated initializer must call user function index `N`.
Without this argument the checker requires the initializer to return immediately after dropping its segment.

```sh
wasm-tools validate client.wasm
./dx run verify/text-pool.dx < client.wasm
```

The [dX checker](text-pool.dx) reads the global declarations, data headers, start index and decoded instructions.
It identifies every immutable global allocated as a fresh mutable array of packed 16-bit units.
Each global must appear exactly once in declaration order.
The final passive segment supplies all the bytes.

Before each copy the running byte offset equals twice the sum of the preceding lengths.
It starts at zero.
For an array of length `n`, the verifier first requires `n ≤ (size − offset) / 2`, using integer division.
This prevents overflow in the verifier itself.
An inline copy must use destination zero, the current offset, the exact unit count and the pool index.
A call must pass the current offset and array to the same local helper.
The helper must take those two arguments, issue that copy using `array.len` and return the offset plus the length shifted left once.
An empty array consumes zero bytes and still requires its own copy.

Above 512 literals the initializer calls private blocks in turn.
Each block must take one i32 and return one, start from that parameter and then call the helper for at least one global.
The checker puts the block bodies in call order and requires the result to be the same sequence of copies.

After the last copy the offset must equal the segment size.
The only remaining instructions may discard the helper result, drop the private segment exactly once and invoke the specified user entry, discarding its result if present.
No other data segment or host call occurs in this prefix.

## Arithmetic for all lengths

The [source checker](text-size.dx) matches the actual definitions of `advance`, `after-literal` and `append-text` with the [declaration matcher](source-shape.dx).
To inspect and solve its counterexample query, run these commands.

```sh
./dx check compiler/binary.dx
./dx run verify/text-size.dx < compiler/binary.dx | z3 -in
```

An `unsat` result rules out a counterexample for every nonnegative signed i32 offset and length.
The reference sum uses 64 bits, enough for the starting offset plus twice the number of units.
The guard must reject exactly the sums above 2,147,483,647, including cases where a wrapped multiplication followed by addition produces a nonnegative result.
For accepted inputs the measured end and the helper’s shifted addition both equal the reference sum.

At an arbitrary unit index below the length the query assumes the running offset for that index.
It checks both byte positions, the next unit index and the next byte offset against widened arithmetic.
The low eight bits and the shifted high byte must reconstruct an arbitrary 16-bit unit, including an isolated surrogate.
The initial index is zero and each successful step establishes the same offset relation for the next index.
At the length the recursion returns the exact end without another write.

## Controls and limits

The driver validates each changed Wasm module before requiring rejection.
It changes the helper stride, overlaps two inline copies and redirects, duplicates or omits the drop.
It also restarts the offset before a block, repeats a block, omits one and inserts an empty block.
Five type-checked source edits must each produce `sat`.
They use an unsigned comparison, reject empty copies, measure one byte per unit, advance by one byte or shift by seven bits.
The [binary tests](text-pool.test.dx) and [source tests](text-size.test.dx) cover extra bytes, missing bytes, startup order, distinct slots, signatures and shadowed operators.

The binary argument applies to each accepted module.
It assumes correct validation and decoding, successful allocation and active segment initialization, standard WasmGC semantics and a trusted user entry index.
It stops at the user call and treats the segment contents as given.
It does not establish that a source program supplied those literals in that order.
The command accepts up to 8 MiB and supports only function imports, immutable text allocations and function references, passive data and active data at nonnegative i32 constant offsets.
Unsupported shapes leave the property unverified.

The source argument assumes a type-checked writer, the standard intrinsics, a correctly sized output buffer, the dX reader and a sound bit-vector translation and solver.
It covers the three matched definitions and the arithmetic of the recognized helper.
The selection of literals and the caller’s reservation of the buffer remain outside that proof.

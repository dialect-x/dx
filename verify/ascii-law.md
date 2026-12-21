# ASCII comparison over UTF-16 units

[Verification](README.md) · [Library proofs](../docs/spec/proofs.md) · [ASCII implementation](../std/ascii.dx)

For one-unit texts containing `a` and `b`, `ascii/equal-ignore-case` returns true exactly when `lower(a) = lower(b)`.
Here `lower` adds 32 to ASCII `A` through `Z` and leaves every other UTF-16 unit unchanged.
The domain includes NUL and unpaired surrogates.

## Run the proof

Run `bash verify/ascii-law.sh` with Z3 on the path.
The [driver](ascii-law.sh) first runs the [dX test](ascii-pair.test.dx) on every unit paired with itself and with each of its 16 single-bit changes.
Those 1,114,112 examples include both directions of every ASCII case pair.
The driver then builds that same client as a standalone Wasm module and asks Z3 for any disagreement across all 4,294,967,296 ordered pairs.

Run `tests/commands.sh ascii-law` without Z3 for the examples, query generation and rejection checks.
This mode also verifies that changing the alphabet width in the source changes the generated query.

## From Wasm to the query

The [checker](ascii-law.dx) follows direct tail calls from the single export `check` in a validated, import-free module.
Each argument initializes one packed i16 element.
Both lengths are one, so the equal-length branch starts the scan at two zero indices.
The unsigned reads return the original units extended to 32 bits.
Failure returns zero immediately.
Success increments both indices to one, reaches the loop exit and returns one.

The checker reads the XOR difference, OR mask, range start and width from those instructions.
The query models subtraction modulo 2³² and unsigned comparison.
It uses a separate 16-bit definition of `lower`.
An `unsat` result rules out a mismatch.

The driver also compiles two type-checked copies of the library.
With a width of 25, Z3 finds `Z` and `z` and the answer changes from one to zero.
With 27, it finds `[` and `{` and the answer changes from zero to one.
The driver replays the solver’s actual inputs against both compiled modules.
It also requires rejection of valid modules with narrower storage, duplicated inputs, signed reads, a signed range test or a wrong index update.

## Scope

The proof covers this one-unit client emitted by the selected standalone compiler.
It assumes successful allocation and trusts Wasm validation and execution, the [module decoder](integer/fixture.dx), the [instruction reader](../std/wasm.dx), the checker and Z3.
A different instruction sequence requires a fresh check.
Longer strings, prefix and suffix offsets and Unicode case folding are outside the claim.

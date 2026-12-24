# Comparing command and library behavior

[Documentation](../../../../../docs/index.md) · [Compiler testing](../migration.md) · [Glossary](../../../../../docs/glossary.md)

Run `./dx test compiler` across stages.
The self-host check runs recursive `*.test.dx` discovery and execution with the candidate.
Keep compiler-internal suites in `compiler/` on the candidate because they import the evolving implementation.
For host operations or diagnostic checks, run a fixture in a [command group](../../../../../tests/commands.mjs).
For example, `tests/commands.sh --compiler FILE.wasm derived-traits` runs [the fixture and rejection cases](../../../../../tests/commands/derived-traits.sh) before the full runtime checks.
Use `./dx test tests/fixtures/default.dx` for a focused run.

[tests/signatures.mjs](../../../../../tests/signatures.mjs) drives `lookup.dx` on fixtures and real files.
Keep header queries independent of the body.
A body query checks one function against its declared result and only inspects callees’ signatures.
Compare both success and failure, including source positions when available.
For example, check a generic function whose callback captures two outer parameters.

When modeling a [library law](../../../../../verify/README.md#library-laws-and-integer-proofs) from source, resolve the calls or reject bindings that could change their meaning.
Test a well-typed local operator and an import alias with unchanged call syntax.
The [text prefix checker](../../../../../verify/text-prefix.md) tests both and replays counterexamples in Wasm.

After changing UTF-16 validation or the shape of its emitted loop, run `tests/commands.sh utf16-law` to check the instruction sequence.
Run `bash verify/utf16-law.sh` with Z3 to [check one iteration](../../../../../verify/utf16-law.md) and replay the solver’s inputs against both the original and changed Wasm.

After changing literal search in `std/text`, run `tests/commands.sh search-window` to check the compiled mask and window step.
Run `bash verify/search-window.sh` with Z3 to [verify safe skips](../../../../../verify/search-window.md) and replay witnesses for missed matches.

For `hex/read-u64` or its emitted shifts and digit tests, run `tests/commands.sh hex-law`.
Run `bash verify/hex-law.sh` with Z3 to check the [64-bit update and overflow proof](../../../../../verify/hex-law.md).

After changing integer bit permutations or the shifts, rotations and masks they use, run `tests/commands.sh bit-order`.
The [dX verifier](../../../../../verify/bit-order.md) checks every input bit in four compiled modules without an external solver.

After changing startup literals, run `tests/commands.sh text-pool` to check the compiled initializer and its negative cases.
Run `bash verify/text-pool.sh` with Z3 to [check the writer’s arithmetic](../../../../../verify/text-pool.md) and verify the compiler and adapter themselves.

After changing `text/format` emission, run `tests/commands.sh text-format text-emission` for shared and inline copies, operand effects and UTF-16 validation.
Run `bash verify/text-format.sh` with Z3 to [check length overflow, copy offsets and the UTF-16 loop](../../../../../verify/text-format.md) against the emitted instructions.
Measure a single format and a second occurrence of the same arity, since repeated calls with literals can use a shared helper.
Include inputs that split a surrogate pair between fragments and an unpaired unit before a valid suffix.

For syntax that should erase, compare the emitted bytes with an explicit equivalent and execute one version against an independent expected result.
Pair a valid annotation with an invalid operand so stripping syntax too early cannot bypass validation.
Run one group per invocation of `tests/signatures.mjs`, such as `--bindings` for constructor specialization or `--globals` for constant folding.

```sh
./dx run --read-dir . compiler/lookup.dx --std --entry std/array.dx body map
tests/commands.sh signature-queries
```

Group live comparisons by entry file and query kind.
Pass the names together to `lookup.dx` and compare each answer in order.
Keep an independent check that a failing batch emits no partial output.

For [graph checks](../lookup/declarations.md#checking-a-local-import-graph), compare the union of qualified names from the compiler commands against an independent scan of compiler sources.
A passing command can silently miss a disconnected module.
Register each independent command or host adapter in `compilerEntries` in `tests/signatures.mjs` and rerun `tests/commands.sh --compiler FILE.wasm source-emission`.
The documentation reader lists private, public and imported functions without traversing the import graph.
Query their signatures in one batch per file.
Keep compiler and library inputs stable until the run reports the declaration count and exits.
To test coverage, add an unreferenced file containing only a private function in a disposable checkout and verify that the error names it.

Use the checkout’s rebuilt command for queries on the compiler itself.
Run `node tests/signatures.mjs --types` for signature checks and `node tests/signatures.mjs --source` to include the adapter rebuild and byte comparison.

For derived bounds, pair a stored parameter that requires a trait through recursion with a phantom parameter that must remain unconstrained.
When an implementation constrains a container element, check that bound in the current derivation pass.
Starting a fresh solver loses the enclosing record and can exhaust the stack for a record containing an array of itself.
Exercise both a leaf and a nested value in `checkStaticMethods` in the comparison suite.

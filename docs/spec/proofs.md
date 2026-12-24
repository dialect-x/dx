# Library proofs and executable laws

[Specification](../../spec.md) · [Testing and verification](index.md#testing-and-verification) · [Glossary](../glossary.md)

The [variant reducer](../../verify/variant-law.dx) checks the option and result conversions and all four tag predicates with symbolic payloads.
The [mutation tests](../../tests/commands/list-law.sh) type-check every edited module before verifying that its law fails.

The [result proof](../../verify/result-law.dx) checks which payload reaches a callback and whether its reply is returned directly or wrapped.
The [runtime examples](../../verify/result-law.test.dx) exercise both reply constructors with distinct reference values.

The [ASCII comparison proof](../../verify/ascii-law.md) checks the emitted one-unit comparison against lowercasing ASCII letters for every UTF-16 pair.
The [UTF-16 validity proof](../../verify/utf16-law.md) checks the compiled loop against the surrogate ranges, including safe reads and progress.
The [search window proof](../../verify/search-window.md) checks the emitted mask and the distance to the next possible literal match.
The [JSON Pointer proof](../../verify/pointer-law.md) checks separator placement, bulk copy bounds and escape widths in the compiled token writer.
The [hexadecimal proof](../../verify/hex-law.md) checks the compiled digit ranges and 64-bit updates against wider arithmetic.
The [bit order proof](../../verify/bit-order.md) follows each bit through byte swapping and bit reversal in 32-bit and 64-bit Wasm.

The [editor boundary proof](../../verify/editor-boundary.md) checks both the returned value and the safety of each UTF-16 read for every signed offset.
A separate cursor model tests the raw and diagnostic positions through six code units.
The [edit model](../../verify/editor-boundary.md#sequential-editor-changes) checks the resulting text and first invalid index for bounded pairs and triples of changes.

The [text format proof](../../verify/text-format.md) checks overflow detection, reverse copy offsets and UTF-16 validation in shared and inline Wasm for text operands.

The [array proof](../../verify/array-law.md) checks the Wasm emitted for `array/prepend`.
It tracks a fresh allocation and a bulk copy to prove that the first slot holds the supplied item and all remaining slots preserve the input order.

The [list law checker](../../verify/list-law.dx) checks the list declaration, option import and generic signatures before reducing the constructor laws.
The [option law checker](../../verify/option-law.dx) checks both constructors, callback counts and the identity of a retained `Some`.
The [mutation tests](../../tests/commands/list-law.sh) include type-correct restrictions on the generic signatures of `tail` and `and-then`.

The [lexical path argument](../../verify/paths.md#source-argument) establishes idempotence of `path/normalize` by induction on the current component stack.
The [path tests](../../tests/path.test.dx) cover 15,624 generated paths and all 65,536 single-unit components.
Run `bash verify/path-law.sh` to replay a counterexample with a mutated copy of the implementation.

The [path model](../../verify/paths.md#executable-checks) checks 15,624 normalization cases, 7,810 resolution cases and 5,625 relative path pairs.
It distinguishes unresolved relative parents from parents clamped at the absolute root.

The [integer proofs](../../verify/arithmetic.md) interpret the standalone compiler's Wasm in dX and submit counterexample queries through a [versioned solver interface](../../wit/README.md#bit-vector-solver).
The two-word proof also supports an optional optimized run with `wasm-opt`.
Both proofs replay signedness counterexamples against the original and altered instructions.

The [list constructor proof](../../verify/laws.md#list-constructor-laws) now runs in dX against the current source.
The [option laws](../../verify/laws.md#option-laws) cover ten operations, including both replies of a fallible transformation and both outcomes of a filter predicate.
The [result laws](../../verify/laws.md#result-laws) check both constructors and nine operations with independent success and error types.
The [reducer](../../verify/variant-law.dx) treats a callback reply as an arbitrary value and assumes the call returns normally.
Run `tests/commands.sh list-law array-law` for both groups without Node.
On Linux amd64 run `tools/test-host.sh` in a fresh checkout to supply the reporter and discovery helpers used by `./dx test`.
The [command inventory](../../tests/command-groups.txt) also runs `effect-model`, `bit-order` and the groups marked `--check` through the focused shell runner.
The `--check` groups generate and validate proof inputs without running the solver.
Run the corresponding script directly without `--check` for the solver-backed checks.
The [shared compiler setup](../../verify/compiler.sh) builds the current command from the checkout seed when no compiler has been selected.
The standalone `list-law` command group type-checks each module and tests all three proofs against type-correct mutations.

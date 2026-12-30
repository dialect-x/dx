# Parsers, validation and shrinking

[Specification](../../spec.md) · [Standard library](index.md#standard-library) · [Glossary](../glossary.md)

## Typed parser combinators

[Text grammars](../../.claude/skills/dx/references/standard-library/parsing.md#typed-parser-combinators) preserve distinct field types through nested pairs and destructuring.
Use `parser/and-then` to select a parser from an earlier value, `parser/natural` for bounded decimal lengths, `parser/take` for scalar counts and `parser/repeat` for item counts.
The [tagged tree query](../../tools/sexp-query.dx) combines a recursive grammar with the JSON string scanner.
Run `./dx test tests/parser.test.dx tests/sexp.test.dx` for scanner comparisons, failure offsets and recursion limits.

## Property shrinking

[Bounded shrinking](../../.claude/skills/dx/references/standard-library/generation.md#shrinking-failing-inputs) reuses the test runner’s seed and equality diagnostics.
The [array shrinker](../../std/shrink.dx) copies the retained prefix and suffix of each deletion and clones the input before replacing a single element.
Run `./dx test tests/shrink.test.dx` for candidate order, shared references, search limits, replay and integer boundaries.
The [runner checks](../../tests/dx-test.mjs) replay a byte round trip that reduces to a single out-of-range integer.

## Typed validation

[Validation rules](../../.claude/skills/dx/references/standard-library/validation.md) support predicate checks and typed results with field and index paths.
Independent checks share a limit on retained issues with alternatives.
A later successful alternative discards its own earlier failures and restores the budget.
Run `./dx test tests/validation.test.dx` for the pure API and the [application command checks](https://github.com/dialect-x/app/blob/main/tests/codec.sh) for [configuration checks](https://github.com/dialect-x/app/blob/main/app/check-config.dx).

## Reproducible array sampling

[Array sampling](../../.claude/skills/dx/references/standard-library/generation.md#sampling-and-shuffling) and shuffling share a deterministic stream and return the state after the last required draw.
Run `tests/run-wasm.sh random` to compare sample prefixes and subsequent words against an independent model.
Run `./dx test tests/random.test.dx tests/gen.test.dx` for input preservation, replay and generator composition.

## Lazy selections and stream composition

[Combinations and permutations](../../.claude/skills/dx/references/standard-library/folds.md#combinations-and-permutations) operate on array snapshots and emit independent rows in position order.
[`iter/intersperse`](../../.claude/skills/dx/references/standard-library/iterators.md) places the same separator between successive items and buffers one item when yielding a separator.
[`iter/zip-longest`](../../.claude/skills/dx/references/standard-library/lookahead.md) aligns two streams of possibly different types and uses `None` on the shorter side until both are exhausted.
The [cursor tests](../../tests/cursor.test.dx) check pulls from both sources for every pair of lengths from zero to four.
`iter/zip-all` and `iter/interleave` consume complete rounds from any number of same-typed streams.
Run `./dx test tests/selection.test.dx` for cursor boundaries and the [recursive model](../../tests/selection-model.dx) that checks every selection size through seven input positions.
Run `tests/run-wasm.sh iterators` to repeat the model under Wasm and check exported row handles and repeated exhaustion.

[`shrink/trace`](../../.claude/skills/dx/references/standard-library/generation.md#shrinking-operation-traces) reduces failing operation sequences with a fresh model per replay.
The [queue model](../../tests/shrink.test.dx) rejects invalid operations and distinguishes two failures.
The [runner check](../../tests/dx-test.mjs) reproduces a lossy store and load with the reported seed.

The standalone compiler marks [validation assertions](../../.claude/skills/dx/references/commands/tests.md) for the test runner.
`(text/= (validation/diagnostics rule value) "")` reports complete typed paths as JSON on failure.
The runner reads the stored result without repeating the validation.

`validation/collect` and `validation/collect-each` check independent requirements and array items in order.
[Configuration validation](https://github.com/dialect-x/app/blob/main/app/check-config.dx) accepts `--json` for structured reports from decoding and domain checks.
`validation/of-json-error` preserves typed paths while omitting rejected tokens.

`parser/take-bounded` reads a range of matching Unicode scalars without consuming the next field.
The [library guide](../../.claude/skills/dx/references/standard-library/parsing.md#typed-parser-combinators) exercises adjacent fixed-width fields.
`parser/label` names a recoverable expectation at the start of a parser while preserving deeper and fatal errors.
The [tree reader](../../std/sexp.dx) diagnoses a bare record at its original offset even at the start of a batch.
`parser/longest` chooses the longer successful alternative and honors fatal errors from either branch.

[`parser/located`](../../std/parser.dx) pairs a decoded value with its half-open UTF-16 source range.
The [S-expression reader](../../std/sexp.dx) shares one grammar across ordinary and located reads.
[`sexp-query --records`](../../tools/sexp-query.dx) selects matching top-level records with their original spelling after validating the entire input.
Run `tests/commands.sh tree-query` to [check numeric spelling, record selection and empty output on invalid input](../../tests/commands/tree-query.sh).

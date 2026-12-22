# Compiler verification

[Documentation](../docs/index.md) · [Glossary](../docs/glossary.md)

Choose a property to find its assumptions, test inputs and expected results.
Run the commands from the repository root.

## Host access through callbacks

[Run the verifier](effects.md) or find a specific `--model` selector in the [effect model index](models.md).
Use [generators and predictions](generators.md) to trace a case to its source and [mutations](mutations.md) to check that a deliberate compiler error produces a witness.

| Property | Models |
| --- | --- |
| Reachable host calls | [Recursive callbacks and static methods](recursion.md) · [Host grants and callback bounds](bounds.md) · [Pipelines, conditions and guards](control-flow.md) · [Thrown and caught callbacks](exceptions.md) · [Matches and pattern bindings](patterns.md) |
| Callback inputs and inferred rows | [Callback arguments and helper choices](callback-inputs.md) · [Row substitution and forwarding](forwarding.md) · [Helper contracts and generic transforms](helper-rows.md) · [Independent result rows and delegation](result-rows.md) · [Optional and nullable callbacks](optional-callbacks.md) |
| Stored callbacks and collections | [Record fields and projections](records.md) · [Bounds on stored callbacks](storage.md) · [Callbacks in arrays](array-callbacks.md) · [Lists and lazy iterators](traversals.md) |
| Returned callbacks and error handling | [Callback producers and exits](producers.md) · [Captures and returned functions](returned-callbacks.md) · [Result splitting and propagation](result-propagation.md) · [Error mapping and fallback callbacks](error-handling.md) |

## Library laws and integer proofs

- Verify [eager text initialization](text-pool.md) in emitted Wasm and prove the writer’s UTF-16 byte arithmetic.
- Prove [text format lengths, copy offsets and UTF-16 validation](text-format.md) for shared and inline joins in emitted Wasm.
- Verify [array prepending](array-law.md) against the instructions in compiled clients.
- Prove [UTF-16 editor boundary safety](editor-boundary.md) in emitted Wasm, test position round trips and compare [sequential edits](editor-boundary.md#sequential-editor-changes) with a model.
- Prove [ASCII comparison](ascii-law.md) for every pair of UTF-16 units in a compiled client.
- Check [UTF-16 validity](utf16-law.md) and the safety and progress of the emitted loop.
- Prove that a [literal search window](search-window.md) advances without skipping a possible match.
- Check [JSON Pointer token boundaries](pointer-law.md) in both write paths of a compiled constructor.
- Prove the [hexadecimal decoder](hex-law.md) preserves all 64 bits and distinguishes malformed input from overflow.
- Prove [byte swapping and bit reversal](bit-order.md) for every 32-bit and 64-bit input.
- Check the [list constructor laws](laws.md#list-constructor-laws), [option laws](laws.md#option-laws) and [result laws](laws.md#result-laws) against the library definitions.
- Prove that [text prefixes](text-prefix.md) and [builder prefixes](builder-prefix.md) use safe indices and preserve as much text as the UTF-16 budget permits.
- Compare the [source argument for path normalization](paths.md#source-argument) with the [executable checks](paths.md#executable-checks).
- Use the [dX verifier and optional Z3 host](arithmetic.md#run-the-proofs) to prove [integer widening](arithmetic.md#integer-widening-proof) and [two-word addition and subtraction](arithmetic.md#two-word-addition-and-subtraction-proof) over emitted Wasm.

## Module boundaries and reference data

- Test [WasmGC module boundaries](abi.md) for record, array and enum identity and for native callbacks and closures.
- Compare [Unicode data and behavior](unicode.md) with the pinned tables and conformance vectors.
- Check [paired indicators](indicators.md) against TA-Lib.

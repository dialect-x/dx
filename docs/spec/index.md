# Specification topics

[Current bootstrap](../../spec.md#current-bootstrap) · [Next milestone](../../spec.md#next-small-milestone) · [Documentation](../index.md) · [Glossary](../glossary.md)

These notes describe supported behavior, implementation choices and the checks behind each feature.
Start with [design goals](../../spec.md#design-goals) for priorities and unfinished work.
Use the [language guides](../index.md#write-a-program) for examples and [verification guide](../../verify/README.md) to run a model.

## Direction and open work

- [Delivery order and library priorities](goals.md)
- [Feature milestones and exit conditions](milestones.md)
- [Protocols and host access](protocols.md)
- [Applications, interfaces and runtime selection](applications.md)
- [Organization and website](organization.md)

## Bootstrap and distribution

- [Reproducing the command and adapter](self-checks.md)
- [Standalone queries, tests and source entry points](self-entry.md)
- [Release checks and self-hosting coverage](bootstrap.md)
- [Installation, native packages and upgrades](installation.md)
- [Command entry points, builds and imports](commands.md)
- [Libraries, names and dependency resolution](dependencies.md)
- [Source exports and visibility](../../.claude/skills/dx/references/language/namespaces.md#source-exports)
- [Package selection, reuse and native files](package-policy.md)
- [Import JSON settings](data-imports.md), [single records](data-imports.md#single-records) and [typed rows](data-imports.md#arrays-of-objects)
- [Import CSV columns](csv-imports.md)
- [Component worlds and named targets](components.md)
- [Local host providers](providers.md)

## Reader and developer tools

- [Reader output and declaration lookup](representation.md)
- [Reading and reusing source forms](reader.md)
- [Documentation comments and offline help](documentation.md)
- [Formatting and delimiter repair](formatting.md)
- [Selectors and literal search](selector.md)
- [Structural queries and atomic patches](structural.md)
- [Type queries and definitions](inspection.md)
- [References, renaming and positions](positions.md)
- [Source maps and mapped traps](mapping.md)
- [Binding snapshots, calls and flow analysis](bindings.md)

## Iteration and execution

- [Launcher paths and loose scripts](launcher.md)
- [Compiler caches and launch latency](launch-cache.md)
- [In-memory compiler and transfers](embedding.md)
- [Resident checks and session inputs](sessions.md)
- [Reusing source revisions and dependencies](revisions.md)
- [Incremental checks after edits](editor-reuse.md)
- [Expression evaluation and value previews](evaluator.md)
- [Build-time constants](compile.md)

## Type checking

- [Checking expressions and planning arguments](inference-pass.md)
- [Function bodies and call signatures](body-checks.md)
- [Error locations and suggestions](diagnostics.md)
- [Contextual inference and annotations](inference.md)
- [Callbacks and argument constraints](call-inference.md)
- [Sharing partial result types](partial.md)
- [Local calls and lambda constraints](local-inference.md)
- [Polymorphic local functions](polymorphism.md)
- [Records, enums and pattern coverage](declaration-pass.md)
- [Matching, binding and pattern errors](patterns.md)
- [Pipelines and stage signatures](pipelines.md)
- [Error propagation and callback paths](propagation.md)

## Traits and generics

- [Trait and projection checks](trait-pass.md)
- [Lookup, overlap and inference](traits.md)
- [Bound and unbound methods](methods.md)
- [Associated types and shared item types](associated.md)
- [Packed views and receiver patterns](views.md)
- [Specialization and generic layouts](specialization.md)
- [Enum derivation and layout](enums.md)

## Typed effects

- [Host bounds and design goals](host-effects.md)
- [Row polymorphism and proof obligations](row-polymorphism.md)
- [Callback positions and variance](helper-positions.md) and [rows on returned helpers](helper-positions.md#rows-on-returned-helpers)
- [Parameter and result permissions](bounds.md)
- [Field and payload permissions](field-bounds.md)
- [Checking named contracts](contracts.md)
- [Written rows and aliases](row-syntax.md)
- [Reusing proofs of host access](effect-inference.md)
- [Finding dependencies through patterns](effect-paths.md)
- [Inspecting inferred effects](reports.md)
- [Reachable arms and guards](reachability.md)
- [Matching known and captured constructors](match-effects.md)

## Higher-order effects

- [Higher-order and optional helpers](helpers.md)
- [Substitution, forwarding and delegation](substitution.md)
- [Stored callbacks and array indices](stored.md)
- [Rows in recursive collections](recursive-rows.md)
- [Callbacks crossing exception handlers](exception-rows.md)
- [Returned closures and payloads](returned.md)
- [Summaries for closure factories](factory-rows.md)
- [Forwarding results through helpers](forwarding.md)
- [Callback returns and error mappers](mapper-rows.md)
- [Rows for inputs and paired results](result-inputs.md)
- [Inference inside result cases](result-case-rows.md)
- [Independent result rows and nested options](result-rows.md)

## Code generation

- [From checked programs to Wasm](lowering.md)
- [Standalone emission and control flow](emission.md)
- [Heap layout and runtime identity](heap.md)
- [Imports, memory and dependency groups](wasm-imports.md)
- [Functions, closures and propagation](function-values.md)
- [Runtime storage and module dependencies](runtime.md)
- [Binary encoding and branch hints](binary-writer.md)
- [Reuse of local values and layouts](optimizer.md)
- [Eliminating allocations and unused work](elimination.md)
- [Direct calls and closure adapters](callbacks.md)
- [Branches, block exits and tail calls](control-emission.md)
- [Deep expressions and explicit stacks](depth.md)

## Wasm types and recovery

- [Structural records and packed data](record-types.md)
- [Declared arrays and recursion](array-types.md)
- [Recursive types and interleaved groups](recursive-types.md)
- [Custom descriptors and matching links](descriptors.md)
- [Exact reference types](exact.md)
- [External handles and typed tables](external.md)
- [Linear memory and segments](memory.md)
- [Continuations, tags and suspension](continuations.md)
- [Globals and constant expressions](globals.md)
- [Native calls and stored signatures](native-calls.md)
- [Binary sections and debug names](sections.md)
- [Private records, arrays and identity](reference.md)
- [Recovering typed callbacks](native-recovery.md)
- [Recovering control flow and scalar values](control-recovery.md)

## Standard library

- [Collection traversal, folds and iterators](collections.md)
- [Ordered indexes, sorting and text prefixes](ordered.md)
- [Packed bytes, text and stream I/O](codecs.md)
- [Unicode tables, normalization and segmentation](unicode.md)
- [Decimal conversion and numeric instruction coverage](decimal.md)
- [JSON and typed encoders](json.md)
- [Markdown blocks and source ranges](../../.claude/skills/dx/references/standard-library/markdown.md)
- [Parsers, validation and shrinking](parsing.md)
- [Checksums and compression](compression.md)
- [Paths, argument parsing and command examples](paths.md)
- [Dates, instants and time zones](calendar.md)

## Services and data

- [Loopback TCP, message framing and extensions](network.md)
- [HTTP and JSON-RPC](http.md)
- [Channels, retries and deadlines](concurrency.md)
- [XML and CSV processing](xml.md)

## Testing and verification

- [Discovering and building tests](test-discovery.md)
- [Test workers, caches and host setup](tests.md)
- [Compiler pipeline coverage](compiler-tests.md)
- [Executable Wasm checks](runtime-tests.md)
- [Binding and diagnostic fixtures](scope-tests.md)
- [Trait and editor fixtures](trait-tests.md)
- [Emission and optimization checks](emission-tests.md)
- [Effect verifier, models and mutations](verification.md)
- [Result model coverage](result-tests.md)
- [Models for returned callbacks](return-tests.md)
- [Storage and collection models](storage-tests.md)
- [Grant and row models](grant-tests.md)
- [Library proofs and executable laws](proofs.md)

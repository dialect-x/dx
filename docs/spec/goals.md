# Delivery order and library priorities

[Specification](../../spec.md) · [Direction and open work](index.md#direction-and-open-work) · [Glossary](../glossary.md)

## Delivery order

1. **Everyday tools and libraries.**
   Build the directory report, a streaming CSV and JSON filter and a command that updates files safely.
   Use these programs to identify missing operations in paths, collections, streams, text and structured errors.
   Keep I/O adapters thin and test the same pure logic with in-memory data.
   Each addition needs a documented contract, edge cases, a working caller and a check on the standalone compiler.
2. **Embedded extensions and typed effects.**
   Give a plugin one input document and a bounded host interface.
   Check its declared effects and exercise denied access, cancellation and resource limits in the host.
3. **Services.**
   Use the same protocol logic over streams and a local network transport.
   Exercise deadlines, backpressure, cancellation, partial messages and cleanup after a peer disconnects.
4. **Larger applications.**
   Replay the same game simulation on two WasmGC hosts and compare state at each tick.
   Use an extension to test the host boundary under an interactive workload.

Keep language work focused on problems exposed by these programs, compiler correctness and bootstrap reliability.
Measure feedback time and binary size at each milestone.
Prioritize changes that shorten repeated edit, check and test cycles.
Move portable tooling logic from JavaScript into dX as the language gains the necessary capabilities.
Check the ordinary command, compare diagnostics and measure cold and warm runs before removing an existing host path.
Advance verification alongside the code it covers.

## Standard library roadmap

Cover common tasks in the standard library even when a task can also be solved by composing several lower-level functions.
Organize APIs around the data and contracts they share.
Give each addition a runnable example, a failure or boundary test and a check that unused imports add no runtime cost.
Treat this list as planned work and consult the [library guide](../../.claude/skills/dx/references/standard-library.md) for available APIs.

1. **Collections and text.**
   Keep Unicode case conversion separate from the existing ASCII protocol operations.
2. **Parsing and validation.**
   Use [XML paths](../../.claude/skills/dx/references/standard-library/markup.md#selecting-xml-elements) for direct child queries and tokens for other document consumers.
   Keep external resources disabled.
3. **Testing and tools.**
   Extend bounded interactive previews to additional value types.
4. **Concurrency and services.**
   Exercise event subscriptions with real service workloads alongside bounded channels, circular selection, serial work and task groups.
   Check cancellation, timeouts, retries, throttling and stream backpressure before adding scheduler adapters.
   Build supervised actors, remote request handling and clock synchronization on those contracts.

## Priorities for everyday use

1. **A useful standard library.**
   Cover routine text, collections, bytes, file traversal, data formats, time and command-line work in dX.
   Use familiar names, predictable iteration order where specified and typed errors with enough context to act on them.
2. **Fast feedback.**
   Long term, aim for a median under 50 ms to run a cached small script, measured from invocation through exit.
   Aim for the same budget from an edit to the next diagnostic in a warm checker.
   Measure cold startup, unchanged checks, valid and invalid dependency edits separately.
   Record the machine, toolchain, workload and sample count.
   Keep diagnostic accuracy and cache invalidation under test.
3. **Concise scripts.**
   Reduce boilerplate in real examples.
   Start with typed formatting via `text/Display` and propagating errors with context.
   Evaluate interpolation, return type inference, record access, iteration forms, pipelines and derived codecs against concrete programs.
   These are design candidates.
   Check evaluation order, type errors and source positions before adopting syntax.
4. **Testing and interactive work.**
   Build on replayable property tests and checked examples with type and documentation queries, editor support and an interactive evaluator sharing the compiler.
5. **System access and distribution.**
   Extend explicit host grants to support processes, networking and concurrent work where feasible.
   Keep portable WasmGC commands usable without rebuilding.
   Measure startup and artifact size and add standalone packaging one verified platform at a time.

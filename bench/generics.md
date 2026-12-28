# Pipelines, layouts and specialization

[Benchmarks](README.md) · [Documentation](../docs/index.md) · [Glossary](../docs/glossary.md)

## Pipeline depth

Run `bench/pipeline.sh COMMAND.wasm ADAPTER.wasm [BASELINE.wasm]` from the checkout.
Build the adapters from `compiler/adapter.dx` and use the candidate command for the first adapter.
Rebuild both with the [open-selections](../docs/guide/compiler.md) export before comparing revisions.
The first adapter and CLI must handle 128, 129 and 1,024 unary stages.
The cases include repeated functions, alternating integer and boolean signatures, pairs of callback calls and lifted closures with captures.
Alternating a declared function with a callback tests the transition between direct and indirect emission.
Pairs such as `f f g g` also test whether the emitter can suspend a run of repeated calls before emitting its input.
The [dX driver](pipeline.dx) generates a verifier that imports each CLI module and checks its final value.
The odd mixed and callback cases return `bool/T` and require that exact dX signature in the verifier.
With a baseline it also compares diagnostics, selected symbol details and compilation results across 168 programs within the old limit.

Each timing uses a fresh in-memory snapshot and excludes fixture generation and CLI startup.
Each row reports the median of 15 checks after nine warmups, alternating adapter order.
Run `DX_BENCH_STACK=262144 bench/pipeline.sh COMMAND.wasm ADAPTER.wasm` to limit the Wasm stack to 256 KiB during adapter checks and boundary execution.
This limit does not apply to separate CLI builds.

### Earlier pipeline measurements

Two local runs on an Intel Core i9-9980HK with Node 26.15.0 compared the iterative checker with `6ece5315`.
At 128 repeated generic identity stages the candidate took 0.27–0.97 ms and the baseline took 1.37–5.72 ms.
The corresponding speedups were 5.1× and 5.9×.
Repeated named functions took 0.49–0.56 ms against 0.75–0.88 ms and local callbacks took 0.64–0.65 ms against 0.78 ms.
The absolute times vary with host load and Wasm compilation.

## Generic layouts

Run `bench/generic-layout.sh BEFORE.wasm AFTER.wasm` with one or more compiler adapters built from `compiler/adapter.dx`.
The launcher binds the `check-files` export from each adapter to the [dX driver](generic-layout.dx) in Wasmtime.
Each check starts with a fresh snapshot and includes parsing, resolution and layout checks.
The fixtures cover shared and independent leaf targets, chains with zero, one or many wrapped edges and a cycle that must report its first expanding edge.
The benchmark rotates adapter order and reports the median of 15 checks after nine warmups per fixture.
Each JSON line lists the adapter paths and median milliseconds in argument order.
Repeat with the adapters reversed to check for order effects.
The timer covers the direct Wasm call and excludes fixture creation, reply validation and host text conversion.
Remeasure both builds together when comparing with historical Node results.

## Trait receivers

Run `bench/generic-layout.sh --receivers BEFORE.wasm AFTER.wasm` with adapters built from `compiler/adapter.dx`.
The [driver](generic-layout.dx) uses the same rotation, warmups and validation as the [layout checks](#generic-layouts).
Repeat with the adapter paths reversed.

Each fixture makes 1,023 method calls, alternating among an integer, a box of integers and a box of booleans.
The `few` case declares just the integer and box implementations.
The `many` case adds 32 unrelated record implementations of the same trait.
The `pattern` case keeps those records and replaces the bare box implementation with an explicit receiver parameter.
Compare the first two cases for the cost of scanning declarations and the last two for the cost of matching receiver arguments.

## Derived bounds

Run `bench/generic-layout.sh --derivations BEFORE.wasm AFTER.wasm` with the same adapters as the [layout checks](#generic-layouts).
Reverse their order and compare the medians for each shape.
The [driver](generic-layout.dx) supplies the equality trait as a separate module so each check starts with the same two source files.

Each fixture derives equality along a chain of 32 references between 33 records.
The `concrete` records have no type parameters.
The `phantom` records pass a parameter along the chain and leave the last record empty.
The `bound` records add a field of that type to the last record, so the checker must propagate its [equality requirement](../docs/spec/trait-pass.md) back through the chain.

## Edits that preserve generic specializations

These historical measurements describe the earlier bootstrap compiler at `63ecbae`.
The self-hosted checker can reuse entire independent namespaces during a public or private function body edit.
It reruns specialization checks across the assembled program.

In an instrumented release checker, changing the payment amount inside `array/fold` took about 9.5 ms through declaration and trait preparation and 18.5 ms in concrete body checking.
A change confined to an independent scalar helper in the same file took about 10 ms overall.
The fold caused the checker to enqueue a generic function, which previously prevented reuse of the concrete body checks.

That compiler compared the ordered list of specializations added by each edited function, including structural type arguments.
When a list differed, it retried the full body pass against the same loaded source.
This preserved the order in which bodies could report errors.
Edits to explicitly typed functions in imported files used the same rule.

For a paired comparison, two release WasmGC compiler instances in one Node process checked the same payment revisions from memory.
The order alternated after each edit.
After 12 warmups, all replies agreed across 32 valid and 16 invalid changes.
Valid edit medians fell from 26.86 to 10.28 ms and invalid ones from 19.13 to 9.72 ms.
These timings exclude filesystem and stdio overhead.

The final stdio runs included file reads and checked each response against a fresh CLI invocation.
Median times in milliseconds on the same machine were as follows.

| `bench/check-session.sh` option | Valid edit | Invalid edit |
|---|---:|---:|
| `--payments` | 17.31 | 19.01 |
| Default 64-module chain | 7.19 | 7.15 |
| `--wasm` | 27.13 | 25.17 |

Measure again on the target machine.
These are warm checks.
Startup, queries for new cursor positions, signature edits and changes to the specialization queue have different costs.

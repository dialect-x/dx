# Renaming and querying source positions

[Benchmarks](README.md) · [Documentation](../docs/index.md) · [Glossary](../docs/glossary.md)

## Renaming and type queries

Run `bench/rename.sh ADAPTER.wasm [OTHER.wasm]` to measure local rename previews.
Each adapter must export [prepare-renames](../docs/guide/compiler.md).
The driver reads the checkout sources and creates the file tables before starting the clock.
The first preview includes opening the entry.
Each timing ends when the dX callback returns, before comparing the complete source text.
The previous JavaScript runner also timed copying the result into the host.
The benchmark checks the full output against explicit edits in a small tool and a compiler module.
It reports the first request and the median of six further requests in milliseconds.
Each request uses a fresh replacement name on the same snapshot to avoid answer cache hits.
Passing two adapters alternates their order between requests.

### Local and batched positions

Run `bench/type-query.sh` to measure three distinct local type queries in `tools/find-files.dx`.
The first request includes startup.
The next two first visits run the checker in the open session.
After two rounds, the benchmark reports medians for 15 revisits and 15 immediate repeats.
It also queries 14 previously unseen columns in two identifiers to measure uncached positions in the warm checker.
It checks every returned type.
Add `--offsets` to address the same tokens by their zero-based UTF-16 offsets with the self-hosted compiler or adapter.
This also compares the total latency of the 14 individual requests with the median latency of a single batch.
Each batch rotates the same positions to avoid reusing a cached reply and checks all answers in request order.

Run `bench/type-query.sh --adapter ADAPTER.wasm` for the same requests against an in-memory compiler built from `compiler/adapter.dx`.
Rebuild older adapters to expose [open-positions](../docs/guide/compiler.md).
Wasmtime loads the adapter before timing begins.
The first request includes reading the tool and standard library sources and opening the entry.
Keep these startup measurements separate from older Node runs that included loading the adapter.
Unseen positions reuse the checked graph and its source reports after a successful check or lookup.
Repeated requests measure the snapshot reply cache.

Add `--large` to `bench/type-query.sh --adapter ADAPTER.wasm` to query `compiler/position.dx` and its dependencies.
Add `--check` to start with whole-program validation and time the first cursor move separately.
Compare the combined cost of checking and moving the cursor as well as each phase.
Compare the initial visit separately from previously unseen positions in the same snapshot.
The large fixture contributes 12 previously unseen columns and rotates all 12 batch orders in offset mode.
The unseen positions bypass the reply cache while reusing the checked graph.
Repeated visits measure the reply cache itself.

The adapter snapshot stays immutable, so open a new snapshot after changing an entry or import.

### Earlier position cache measurements

With a single cached position, rotating through those three positions took a median 46.72 ms per revisit during a local runtime suite run.
With a bounded cache of 64 positions, revisits during another runtime suite run took 0.41 ms.
Treat these as illustrative timings under concurrent load.
These older timings measure reply reuse alone.

## Batched definition locations

Run `bench/definition-batch.sh BEFORE.wasm AFTER.wasm` with adapters built from `compiler/adapter.dx`.
Both adapters must export [prepare-queries](../docs/guide/compiler.md).
Build a current adapter with `./dx build --module compiler/adapter.dx -o adapter.wasm`.
A single adapter works for a baseline.
The benchmark checks 128 reads of the same binding in a short function and again after 10,000 comment lines containing CRLF and a supplementary character.
Each sample uses a newly checked snapshot and times the definition batch, including the first index build.
The [dX driver](definition-batch.dx) checks every location, reverses case order between rounds and reports nine samples after four warmup rounds.
It times the WasmGC callback through JSON encoding and checks the returned array after stopping the clock.
Compare runs of the same driver because the former JavaScript measurements included host transfers and JSON parsing.

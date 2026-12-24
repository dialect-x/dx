# Emitting and recovering Wasm

[Benchmarks](README.md) · [Documentation](../docs/index.md) · [Glossary](../docs/glossary.md)

## Repeated call positions

Run `bench/call-positions.sh 7` to time mapped command builds with 500 to 16,000 call sites.
Pass an optional saved compiler command after the sample count to alternate builds against a previous revision.
The [dX runner](call-positions.dx) snapshots both commands and checks each complete mapped build byte for byte, including the source names and markers.
Each compiler gets one untimed warmup per fixture.
The JSON report lists raw samples and median milliseconds in compiler argument order with the current checkout last.
The timer covers starting Wasmtime, compiling the fixture and collecting the reply.
Outside the timer, wasm-tools validates the module and the [position check](position-check.dx) independently decodes the generated map to check every call against its written line and column.
Use paired runs only when both compilers should emit identical code and locations.

## Wasm source recovery

Run `bench/recover.sh` with Wasmtime and wasm-tools to recover 600 exported functions with one reader instance.
The [dX driver](recover.dx) calls the reader directly and copies data through its exported 64 KiB page.
The `median_ms` field covers binary decoding, source emission and taking the final text snapshot.
The `with_transfers_ms` median also covers copying the binary into the reader and reading the text back into the driver.
The [fixture](recovery-case.dx) fits the input on one page and spans two pages of UTF-16 output.
Remeasure the same compiler on Wasmtime when comparing with historical results because the earlier harness used Node buffers.
Assembly and reader compilation take place outside both timers.
The benchmark checks the complete generated source and reports its digest and byte count alongside 45 samples after 40 warmups.

## Direct binary emission for fixtures

Run `bench/binary-emission.sh 21` with Wasmtime and wasm-tools to measure repeated in-memory compilations.
The [driver](binary-emission.dx) times the adapter’s `build-files` call with a fresh snapshot on each round.
The JSON Lines report gives the workload, declaration count, sample count, binary size and median milliseconds.
The fixture set covers constants, mixed signatures, arithmetic, direct calls, tail recursion, local bindings and discarded results.
Every timed build must match its untimed reference byte for byte.
The runner validates all ten reference binaries before printing results.
The empty command must stay byte-identical after adding 129 unused functions.
Run `tests/commands.sh command-references command-exports` for checks covering imports, exports and host calls.

# Repeated builds and dependency edits

[Benchmarks](README.md) · [Documentation](../docs/index.md) · [Glossary](../docs/glossary.md)

## Editing one imported function

Run `bench/edit-command.sh` on Linux amd64 to compare the launcher with and without a saved command record.
Set `DX_COMPILER` to use a particular command or let the driver build one from the checkout.
The command imports a chain of 64 source files and prints its result through `std/cli`.
The leaf returns an i32 literal.
Each edit changes only that literal.
The driver primes [the launcher cache](../docs/spec/commands.md) before each edit and verifies the saved Wasm against the command output.
For `fresh` it removes the command and its input record before starting the timer.
For `incremental` it leaves the prior revision in place so the launcher has to detect the change.
This measures a one-shot build with a stale record and makes no assumption about reuse of individual functions.
The edited Wasm must differ from the priming build and match the other mode byte for byte.
The driver alternates order and reports ten samples per mode after two warmup pairs.

## Structured text and dependency edits

Run `bench/payment.sh` with Wasmtime and a warm compiler cache.
The [dX driver](payment-build.dx) uses `DX_COMPILER` when set and builds the checkout command otherwise.
The [payment module](payment.dx) reads 512 payments from 22,861 bytes of UTF-8 JSON.
It decodes typed records and totals qualifying payments for Zürich while skipping unpaid items and other cities.
The driver computes the expected answer independently and checks invalid UTF-8, truncated JSON, a type error and an out-of-bounds length.

Each revision changes the [minimum](payment-rule.dx) in a temporary copy of an imported file.
The driver alternates build order and compares every output byte before running it.
Build medians cover seven edits after two warmups.
The first resident build is reported separately and includes process launch.
Every revision starts a fresh Wasmtime process with its compilation cache disabled.
Startup runs from the launch request to the [call driver](payment-call.dx) signaling readiness before it loads the fixture.
It includes process launch, compilation and instantiation of both modules, so it cannot be compared directly with the earlier in-memory Node startup measurements.
The first call includes the initial execution of the decoder.
Warm results use the median of the last eleven calls per revision.
Each call copies bytes from linear memory, decodes UTF-8, parses JSON and traverses the batch.

### Earlier payment measurements

On one logical CPU of an i9-9980HK with Node 26.15.0, sharing the host process with compiler selection reduced median fresh builds from 229.7 ms to 196.7 ms.
Resident builds took 69.1 ms and 69.3 ms respectively.
The resulting 13,140-byte module took 0.39 ms to instantiate including compilation and 0.97 ms per warm call.
These are local observations and carry no timing threshold.

## Build sessions

Run `bench/build-session.sh 7` to compare a fresh launcher and a [resident build session](../.claude/skills/dx/references/commands/check.md#build-sessions).
Select the standalone compiler with `DX_COMPILER` or use the local compiler from a seeded checkout.
Set `DX_BASELINE` to another compatible standalone command for a second resident session.
Each workload alternates invocation order, excludes one warmup and compares the published Wasm bytes against a fresh launcher after every dependency edit.
The [driver](build-session.dx) also rejects an unchanged one-shot output after an edit.
It publishes all four JSON rows together once both modes pass and the workers exit successfully.
Session times include routing the request, compilation, publication and parsing the JSON reply.
Workers write replies directly to the driver because only one request is outstanding at a time.
They exclude startup.

### Earlier build sessions

A nine-round comparison against `61e7b44` measured the following local medians.
The tiny arithmetic workload paid a small validation overhead while edits importing `std/cli` benefited from syntax reuse.

| Workload | Previous session | New session | Fresh launcher |
|---|---:|---:|---:|
| Arithmetic command | 4.57 ms | 5.37 ms | 337 ms |
| Arithmetic module | 4.35 ms | 4.99 ms | 319 ms |
| CLI command | 76.75 ms | 14.23 ms | 510 ms |
| CLI module | 72.31 ms | 21.85 ms | 482 ms |

# Checking changed documents

[Benchmarks](README.md) · [Documentation](../docs/index.md) · [Glossary](../docs/glossary.md)

## Valid and invalid edits

Run `bench/check-session.sh` to compare `./dx check --stdio` with one-shot `./dx check` on a 64-module chain.
It alternates invocation order, edits a leaf on disk and checks both valid and invalid revisions.
Set `DX_COMPILER` to the candidate command and optionally set `DX_BASELINE` to a previous command to measure both sessions on identical revisions.
Both sessions must agree with the candidate’s one-shot diagnostics.
For example, compare a leaf edit with the default workload and an entry edit with `--payments`.

The [dX driver](check-session.dx) checks each session with the same temporary files and publishes timings only after every worker exits successfully.
Session timing includes sending the request through the shell relay and parsing its complete reply.
One-shot timing includes process startup and checking stdout separately from the diagnostic.

The benchmark repeats each session request before the next edit.
A changed file still invokes the compiler.
It validates the complete diagnostic against the one-shot command after each edit.
Its `valid_edit` and `invalid_edit` fields separate the two workloads.
The first request includes startup with the current compiler build state.

Run `bench/check-session.sh --unsaved` to send the payment edits as JSON strings over a resident session and compare each reply with `dx check -`.
The benchmark keeps the entry on disk unchanged and normalizes the one-shot `<stdin>` path before comparing diagnostics.
Times include JSON encoding, transport and response parsing.
The driver verifies that the saved entry remains byte-identical after the last request.

Run `bench/check-session.sh --payments` to edit the payment amount expression in a temporary copy of `tests/fixtures/cli/json-total.dx`.
The entry includes derived decoders and calls a generic fold.
A valid edit adds an integer to the amount and an invalid edit replaces the expression with a boolean.
The default workload edits a leaf in a chain of 64 modules.

Compare `invalid_edit.session_ms` and `unchanged_invalid_ms` separately.

### Earlier edit measurements

In one paired run against `2408857`, reusing unchanged syntax reduced median valid edit time from 176.4 to 24.6 ms on payments and from 48.9 to 9.6 ms on the import chain.
Invalid edits took 13.1 and 14.3 ms respectively, down from 175.8 and 63.8 ms.
These local timings exclude startup and vary with machine load.

After three warmup edits, the initial medians across 15 edits were 11.7 ms for the session and 226.9 ms for the one-shot command.
The first session check took 559 ms with a built checker artifact.

On a local run with the runtime suite active, the median of ten unchanged requests fell from 14.7 ms to 0.84 ms after reusing the last successful result.
The 15 edited requests measured 15.4 ms before and 17.4 ms after.
These timings include file reads and the JSON reply.

The following local medians in milliseconds include I/O and the complete stdio reply.
Both runs compared every check and repeat with the one-shot CLI.
The last two columns compare repeating an invalid revision before and after retaining the last diagnostic.

| Workload | Valid edit | Invalid edit | Valid repeat | Invalid repeat before | Invalid repeat after |
|---|---:|---:|---:|---:|---:|
| Payment totals | 70.5 | 71.7 | 0.31 | 68.73 | 0.55 |
| Import chain | 36.1 | 33.7 | 1.46 | 10.86 | 1.45 |

These are separate runs on one machine.
Reusing a diagnostic saves work on identical inputs only.
At this stage changed payment expressions still exceeded the 50 ms goal.

## In-memory document edits

Run `bench/snapshot-edit.sh BEFORE.wasm AFTER.wasm` with one or more compiler adapters built from `compiler/adapter.dx`.
Use `bench/snapshot-edit.sh --extra-files 16384 BEFORE.wasm AFTER.wasm` to include 16,384 additional documents that the entry never imports.
The extra file count defaults to zero and accepts integers up to 65,536.
The driver creates those documents before timing so the comparison isolates how the workspace size affects a checked edit.
Each adapter checks [json-total](../tests/fixtures/cli/json-total.dx) with the standard library before timing starts.
Each round edits one digit in the payment accumulator and checks the resulting snapshot.
Use digits one through nine so the source never reverts to the initial zero during the run.
Rebuild older adapters to expose [prepare-editor](../docs/guide/compiler.md).
The timer covers the edit callback, including import resolution and type checking.
The driver compares the returned file with the expected source outside the timer and stops on the first mismatch.
After timing, the driver inserts a line with a supplementary character and checks the new definition location and type through the same editor.
The benchmark reverses adapter order between rounds and reports nine samples after four warmups.
The report includes `median_thread_cpu_ms` only when the WASI host supplies thread CPU time for every measured sample.

## Checker regression suite

Use `tests/commands.sh check-edits callback-edits pattern-edits project-edits` for editor regressions.
Compare warm requests with fresh checks after both valid and invalid edits.

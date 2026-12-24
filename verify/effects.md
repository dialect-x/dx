# Host access through callbacks

[Documentation](../docs/index.md) · [Verification](README.md) · [Glossary](../docs/glossary.md)

The [checker comparison](effect.sh) generates every program in a small language and sends each one through the standalone compiler's `session` protocol.
It requires a host-access diagnostic naming a reachable import outside the declared bound.
A syntax error or unrelated type error fails the comparison.

Use the [model index](models.md) to find a check by topic or selector and the [mutation guide](mutations.md) to test whether it detects a deliberate error.

## Choose a compiler

Run `verify/effect.sh` for all 308 models with dX and Wasmtime, including [pipelines](control-flow.md#pipelines-and-early-exits) and [exception handlers](exceptions.md).
Use `verify/effect.sh --list` for each selector, program count and mode.
Use `verify/effect.sh --model callbacks --model caughtCases` to combine a checker-only model with an executable one.
The [selector](effect-select.dx) validates the mutation sites and generates typed calls to the selected generators from the [model table](model.dx).
The [driver](effect-check.dx) generates each program once and checks the ordered replies against its predictions.
For each pipeline case it compiles the declared program on acceptance or the unbounded program on rejection.
The [replay host](effect-replay.dx) checks the result, call count and arguments at each stage, including early exits.

Use `verify/effect.sh --model callbacks --mutate` for a [standalone mutation check](mutations.md#run-mutation-checks).
Use `verify/effect.sh --mutate` for the full suite, including row substitution and shape collisions.
The runner builds the checkout compiler by default.
Pass `--compiler FILE.wasm` to use a command built from the same sources.
The command must support [grouped source inspections](../.claude/skills/dx-compiler/references/lookup.md).

## Select models

Every effect model generates its programs and predictions in dX.
The [model table](model.dx) registers each generator with its predicted case count, execution mode and compiler edit.
The selector follows the generator's exported name, so `generic-results` becomes `genericResults`.
Use `./dx run verify/site.dx --models` to inspect the registry without loading any generator or granting directory access.
Append a case-sensitive substring such as `importedCaptures`, `row.dx` or `transform-data.dx` to filter the listing.

Each tab-separated line gives the selector, expected case count, generator path and exported function.
Additional fields identify a source input as `fixture=PATH`, a generated library as `library=FUNCTION` or a copied fixture as `ALIAS.dx=PATH`.
For example, `./dx run verify/site.dx --models imported-captures` locates `importedCaptures` in `verify/row.dx` and shows which file supplies its `data.dx` import.
The command exits with status 1 when no line matches and status 2 when combined with `--check`.

The mutation runner loads the selected generators before checking any program and reuses their output for mutations.
For an empty effect bound, a `path` of function names lets the [writer](writer.dx) predict both the root report and the full rejection.
The path ends at a read by default.
Set `unresolved` for an indirect call.
Use a null path for an empty report and omit the field for a check without a root query or a custom `report`.
The [writer tests](writer.test.dx) cover both forms and escaped names.

For a callback contract or a different bound, predict the complete message in the generator’s `diagnostics` array.
An explicit array takes precedence when the root of the unbounded program follows a different path.
Use an empty array for acceptance and list every permitted message when several shortest paths tie.
The [diagnostic helpers](diagnostic.dx) cover calls from `root` and checks at a callback field, payload or argument.
For example, use `(diagnostic/call expected "tick" "read" "relay")` when a read through `relay` violates a root that permits only ticks.

Repeat `--model` to run several checks together, for example `verify/effect.sh --model capturedEnums --model enumParameters`.
The selector rejects duplicate registrations and unknown names before loading any generator.
Repeated selectors run once in table order.
The verifier reports unknown names once in the order they appeared on the command line.
Even focused runs check that every registered mutation still matches one site in the compiler.

## Parallel workers and compiler sessions

The standalone runner assigns independent models to workers in round-robin order and prints results in registration order.
It uses the processor count from `nproc` or `getconf` and defaults to eight workers when neither is available.
Use `--jobs N` to change the limit or `--jobs 1` for serial execution.
Each model gets a fresh batch session with a fixed entry and a file of grouped requests.

For each program the verifier inspects effects and types, requests any unbounded module and checks the declared bound.
When an inspection and a module request use the same source, the compiler can reuse checked functions.
The verifier reads newly emitted modules directly from compiler replies.
The [replay driver](effect-replay.dx) checks byte equality for cases marked `sameAsPrevious` and reads the emitted signatures to select the [host imports](effect-environment.wast).
Wasmtime reuses a module definition for equal binaries within a model and instantiates each program separately.
The [dX host](effect-host.dx) resets the call log for each input and checks the first setup call separately from later forbidden calls.
The replay compares return values, read and tick counts, read arguments and fold steps with the predictions.
A [closure exchange](effect-exchange.wast) passes the callback returned by `offer` back into `invoke`.
The [runner](effect-replay.sh) compiles these short scripts without nested parallel compilation because the model workers already run concurrently.

## Read the summary

The summary counts checked programs, compiled modules and executions separately.
Use `check` for models without runtime predictions and `run` for ordinary replay.
Use `rows` to compare replay with row substitution disabled and `collision` to force equal shape keys.
Run `./dx test verify/model.test.dx` to check selector uniqueness, edit targets and additional mutation probes.
The verifier checks this selection against the presence of an expected call count or explicit runs in every program.
Each replay model must run every generated program on at least one input.

## Compare compiler revisions

Mutation checks start after the selected models pass.
The [runner](effect-mutation.sh) snapshots the compiler sources once and builds a private command for each distinct edit.
Models that share an edit reuse its binary with separate sessions.
The [mutation driver](effect-mutation.dx) sends one case at a time through a named pipe and checks every decision up to the first counterexample.
A fresh process emits the incorrectly accepted program for replay.

With `sha256sum` and a writable cache, the runner keeps one modified command per edit slot under `$DX_CACHE_DIR/effect-v1`.
The default directory is `_build/effect-v1`.
A hit requires the same seed bytes, standard library and patched compiler sources, including file names.
The runner verifies the copied binary against its recorded digest and rebuilds a missing or mismatched entry.
It always runs the selected models, compares replies and replays the witnesses.
Use a fresh absolute `DX_CACHE_DIR` to measure a cold build or to isolate a comparison between checkouts.

For `rows`, the runner disables row substitution and compares the entire reply stream byte for byte, including type inspections and emitted modules.
It also replays the modules against the original predictions.
For `collision`, forcing equal shape keys must preserve every reply before the bound is changed.
The specialization probe requires a specific rejection after changing the error type of a safe discarded callback.

The [witness host](effect-witness.dx) returns zero for permitted imports and exempts only the predicted initial setup call.
It sets a marker and traps at the first forbidden call so that a later loop cannot hide the violation.
The [driver](effect-replay.dx) resets the marker before each invocation and requires both an unreachable trap and the marker.
An unrelated trap, incorrect setup order, normal return or exhausted Wasmtime fuel fails the check.
Run `bash tests/effect-witness.sh FILE.wasm` for the [positive and negative controls](../tests/effect-witness.sh).

## Load generators and fixtures

The standalone runner compiles one driver that imports only the selected generators.
Before any worker starts, it writes each shared library once and rejects conflicting sources for the same file.
A generator can also read a fixture directly through the separate test directory grant.
The [inspection plan](effect-program.dx) groups adjacent queries by source and preserves setup calls, forbidden imports and module equality checks for replay.

The [writer](writer.dx) completes predictions in the driver before the first inspection.
Mutation checks reuse the saved cases and requests.

## Change a shared generator

See [generators and predictions](generators.md) for the checks that share inputs and expected results.

The verifier checks that every dX selector emits distinct source texts before it asks the compiler to check any program.
Run `./dx test verify/delivery.test.dx verify/row.test.dx verify/option-callback.test.dx verify/receiver.test.dx verify/callback-result.test.dx verify/error-mapper.test.dx verify/enum-callback.test.dx verify/callback-helper.test.dx verify/pattern.test.dx` to check source uniqueness, input coverage and witnesses without building a mutant.

Before replacing a shared generator, find every model that calls it, including models defined later in the file.
Compare each model’s ordered sources, predictions and mutation witnesses against the original with `--jobs 1`.
If a mutation can both accept a forbidden call and reject a safe one, order the missed call first.
Check that the mutated program executes the forbidden import.

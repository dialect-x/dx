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
Use `node verify/effect.mjs --mutate` for the [full mutation suite](effect.mjs), including row substitution and shape collisions.
Both runners build the checkout compiler by default and accept `--compiler FILE.wasm` to use a particular command.
The selected command must support [grouped source inspections](../.claude/skills/dx-compiler/references/lookup.md).
The Node runner also needs streaming support for `module-inputs` to load a missing writer or generator.
For repeated compiler edits, use `--adapter ADAPTER.wasm` with a trusted import-free [compiler seed](../docs/guide/compiler.md#bootstrap-the-standalone-compiler).
The adapter builds a fresh command from the checkout and reuses the same compiler and standard library sources for mutations.
With `--mutate` and no explicit adapter, the selected command builds `compiler/adapter.dx` once after the baseline passes.
The verifier builds every mutation from the same source snapshot.
It checks and replays the original programs through a standalone command.
Choose one of `--adapter` and `--compiler` per run.

The [command runner](../tests/commands.mjs) shares one adapter across all emission groups and effect mutations when the complete emission suite is selected.
The full native bootstrap supplies the adapter it already compared with the launcher and in-memory compiler.
For split runs with `--commands-only`, pass `--shared-adapter FILE.wasm` if the adapter was built with the same command and sources.
The verifier still runs the selected command on the original programs before using the shared adapter for mutations.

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
Both runners reject duplicate registrations and unknown names before loading any generator.
Repeated selectors run once in table order.
The verifier reports unknown names once in the order they appeared on the command line.
Even focused runs check that every registered mutation still matches one site in the compiler.

## Parallel workers and compiler sessions

The standalone runner assigns independent models to workers in round-robin order and prints results in registration order.
It uses the processor count from `nproc` or `getconf` and defaults to eight workers when neither is available.
Both runners accept `--jobs N` to change the limit or `--jobs 1` for serial execution.

The Node runner uses up to 16 workers by default, bounded by available CPUs and one GiB of available memory per worker.
Parallel workers can finish revisions in a different order, which changes the order of printed witnesses.
Compare complete witnesses by model or use `--jobs 1` to compare the combined logs byte for byte.

In the Node runner the first worker waits for a compiler reply before the others start so that Wasmtime can reuse compiled code on a cold run.
Each model uses a private entry path and runs its cases in order.
Each request supplies one complete entry source in memory.
A worker submits the revisions of up to four consecutive cases so compilation can overlap reply checks.
It checks replies in case order and collects emitted modules for one replay per model.
If verification fails, the worker closes the session without replacing the original failure with a shutdown error.
In-memory mutations still inspect one case at a time and stop at the first witness.
Adjacent inspections of that source within a case use the same validated imports.
The compiler rechecks imported files before reusing an answer in a later request.
Each worker keeps one Wasmtime process and starts a fresh compiler session for each model.
The compiler accepts entry switches only to the declared model paths and resets its caches at each switch.
Only this internal batch session accepts a module request with an unsaved entry.

For each program the verifier inspects effects and types, requests any unbounded module and checks the declared bound.
When an inspection and a module request use the same source, the compiler can reuse checked functions.
The verifier reads newly emitted modules directly from compiler replies.
The [replay driver](effect-replay.dx) checks byte equality for cases marked `sameAsPrevious` and reads the emitted signatures to select the [host imports](effect-environment.wast).
Wasmtime reuses a module definition for equal binaries within a model and instantiates each program separately.
The [dX host](effect-host.dx) resets the call log for each input and checks the first setup call separately from later forbidden calls.
The replay compares return values, read and tick counts, read arguments and fold steps with the predictions.
A [closure exchange](effect-exchange.wast) passes the callback returned by `offer` back into `invoke`.
The [runner](effect-replay.sh) compiles these short scripts without nested parallel compilation because the model workers already run concurrently.
Progress lines from different models can interleave.

## Read the summary

The summary counts checked programs, compiled modules and executions separately.
Use `check` for models without runtime predictions and `run` for ordinary replay.
Use `rows` to compare replay with row substitution disabled and `collision` to force equal shape keys.
Run `./dx test verify/model.test.dx` to check selector uniqueness, edit targets and additional mutation probes.
The verifier checks this selection against the presence of an expected call count or explicit runs in every program.
Each replay model must run every generated program on at least one input.

## Compare compiler revisions

Mutation checks start after the selected models pass.
For `check` and `run` models the standalone runner groups identical edits and uses a named pipe for one request and reply at a time.
It stops at the first changed decision and checks the same witness as the Node runner.

The following additional comparisons use the Node runner.
The row substitution comparison uses a second standalone command.
The comparison runs the selected row models through fresh sessions and compares the original type and check replies and Wasm modules byte for byte.

The reporting mutation, stale type argument check and collision checks each use a fresh import-free adapter.
The verifier queries effects directly on the snapshot containing the unbounded program before checking its bounded counterpart.
For bound mutations, the verifier groups identical edits of the same file and builds one import-free compiler adapter per revision.

The [revision workers](effect-mutant.mjs) use the same job limit and recheck available memory before starting when no limit was supplied.
A single job or a single revision needs no worker threads.
Each worker can reuse checked functions outside the edited file and its importers after validating the revision plan.
Each worker builds a fresh adapter for its revision and [checks its assigned models](effect-case.mjs) locally.
The seed transfers and validates the standard library once, then each trusted adapter gets a fresh source table containing those sealed texts.
Each model has an independent compiler instance and supplies only the current entry, the fixed support modules and the standard library.
A second instance emits the first incorrectly accepted program for each model.
Workers return the source, Wasm bytes, input, setup prediction and denied imports.
The parent checks that the selected model names match the witnesses exactly and replays the batch before printing the programs.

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

The Node runner shares the same cases across the original and mutated compilers.
The [tool loader](../tools/standalone-session.mjs) checks the writer and each selected generator against the current compiler and source files.
The first miss starts one Wasmtime process for the remaining misses, so the writer can select generators without starting another compiler.
Each output has an independent cache entry.
An unselected generator can contain a syntax error without affecting the run.

Each dX generator passes a `json/T` value to a single [writer](writer.dx) through a typed WasmGC reference.
The writer serializes the cases once before the verifier starts any compiler session.
For a selected model that uses a fixture, the verifier reads the file once and passes its sealed text through the same writer to the generator.

## Change a shared generator

See [generators and predictions](generators.md) for the checks that share inputs and expected results.

The verifier checks that every dX selector emits distinct source texts before it asks the compiler to check any program.
Run `./dx test verify/delivery.test.dx verify/row.test.dx verify/option-callback.test.dx verify/receiver.test.dx verify/callback-result.test.dx verify/error-mapper.test.dx verify/enum-callback.test.dx verify/callback-helper.test.dx verify/pattern.test.dx` to check source uniqueness, input coverage and witnesses without building a mutant.

Before replacing a shared generator, find every model that calls it, including models defined later in the file.
Compare each model’s ordered sources, predictions and mutation witnesses against the original with `--jobs 1`.
If a mutation can both accept a forbidden call and reject a safe one, order the missed call first.
Check that the mutated program executes the forbidden import.

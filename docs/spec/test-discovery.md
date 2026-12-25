# Discovering and building tests

[Specification](../../spec.md) · [Testing and verification](index.md#testing-and-verification) · [Glossary](../glossary.md)

The [clean bootstrap](../../tests/bootstrap.mjs) chooses up to 16 workers based on available CPUs and a budget of one GiB of available memory per worker.
Use `--check-jobs N` to override the limit for example and adapter builds, independent checks and native command groups.
Each pool starts at most one worker per task.
When the worker limit is at least twice the number of portable suites, the native bootstrap gives one worker to each suite and the rest to Wasm.
With fewer workers, Wasm uses the full pool after the portable suites finish.
Only the native checks see the system toolchain.
Use `--check-jobs 1` to isolate failures within these pools.
Each suite gets its own temporary directory and dX cache.

The [test runner](../../tools/test-compiler.mjs) verifies cached inputs before filtering names.
It skips Wasm decoding for a cached suite without matching tests.
When excluded tests are the only users of a missing host function, the runner can cache one narrowed module per saved suite alongside the full record.
The narrowed record must match the requested filter and pass the same input checks.
An unresolved import still required by the selected tests or by startup reports its kind, module and symbol before instantiation.
The [command tests](../../tests/dx-test.mjs) check that a matching run repairs a broken payload and that a filtered run still diagnoses missing dependencies.

Run `./dx test` to discover `*.test.dx` files recursively from the working directory.
Pass a file explicitly to run tests in any dX source or Markdown document.

[Test compilation](../../bench/tests.md#test-runner-feedback) uses up to 12 workers by default, limited by available CPUs and a budget of one GiB of available memory per worker.
After discovery, the [Linux amd64 launcher](../../tools/test-command.sh) can use up to 24 workers under that budget when more than 16 selected modules need individual preparation.
Loose suites share the private compiler image and digest captured for discovery.
Each worker still checks that the compiler on disk matches the image before staging its suite.
The [preparation protocol](tests.md#native-test-discovery) also shares a compiler process across small loose siblings on broad unfiltered misses.
The [native host tests](../../tests/test-host.mjs) edit one sibling after compilation and compare all cached modules and input proofs with a serial run.
Uncached loose suites in the same directory can share a compiler process with identical workspace grants.
Each group contains at most four entries.
Documentation blocks can share a batch with other blocks, including different examples from the same file.
Library suites and large compiler suites keep separate invocations.
The compiler builds an independent source graph per suite and returns its module, listing or diagnostic before processing the next entry.
The [command tests](../../tests/dx-test.mjs) compare the framed bytes with individual compilations across an intervening failure.
The runner gives each case a fresh instance and reports results in discovery order.
Imported suites run serially.
The native test host loads independent modules concurrently within the requested worker limit and the available CPU set.
It waits for all loads to finish and checks their status in input order before instantiating any suite.
A later unsupported import can still send the entire batch to the general runner without replaying a test.
The runner shares workers across ready suites without Wasm imports.
It splits large selections at test boundaries and drains pending results before a host call, a file error or the next validation batch.
All seeds of a property run in order and stop at the first failure.
If a worker runs out of stack space, the main thread retries the affected case.
A host that forbids worker threads runs tests serially.
Use `./dx test --jobs 1` for a serial comparison.

Use `./dx test --compiler FILE.wasm` to compile source tests with a [standalone compiler](../guide/compiler.md#bootstrap-the-standalone-compiler).
The same runner handles filtering, ordered reporting and property replay.
Pass a Markdown file or use `./dx test --markdown DIR` to compile named examples from a directory tree.
The standalone compiler checks each file or example and resolves standard library sources from the launcher’s checkout.
The runner caches compiled suites and checked listings.
The compiler hashes each source snapshot before returning the suite.
The runner verifies the compiler bytes and every input hash before reuse and runs each selected case again.
Suites in one synchronous validation batch share hashes of imported dX files.
When listing several siblings together on Linux amd64, the compiler starts with at least 512 MiB of heap if the launcher can confirm one GiB of available memory per worker.
The saved record keeps the heap selected for building that file independently.

A discovery worker keeps one successful program check after two loose sibling suites load the same imported units in the same order.
[The revision check](../../compiler/revision.dx) compares every transitive import by identity and excludes entries with declarations other than functions and tests.
The worker checks each new entry and its test bodies independently.
A failed listing cannot supply a new baseline.
[The regression test](../../compiler/revision.test.dx) compares diagnostics after a helper error and a broken transitive import with fresh checks.

On Linux amd64 with Bash 5.1 or newer, discovery can start another group as soon as one worker finishes.
When building selected suites, the launcher also starts the next uncached module as soon as a compiler slot opens.
It reports results and compile-time failures in discovery order and waits for all workers before retrying a request.
Even with `--jobs 1`, a listing can validate up to 32 suites together and report the names from each suite in order.
It still compiles each miss separately with one job.
Every record still checks the canonical path and its own expected digest.
Entries, documentation blocks, manifests and lockfiles are checked independently.
Each saved Markdown block has its own record keyed by document path and block number.
Library suites also track the granted workspace, each manifest, the presence and contents of `dx.lock` and every verified Git snapshot file.
For `--list` it returns test names and source ranges without generating Wasm.
The runner filters after checking all test bodies and reports locations in Unicode scalar columns.

[File-based CLI checks](../../bench/tests.md#cli-file-fixtures) run independently through `tests/run-wasm.sh cli-diagnostics`, `cli-imports` and `cli-recovery-pipeline`.
Diagnostics share one compiler build across four isolated projects.

The `ignored` benchmark now varies alias depth, call count and callback reuse independently with `bench/effect.sh --ignored`.
The `captureCollisions` model checks all pairs of three-argument permutations and detects reuse across different slot assignments.
The `indexed` benchmark checks 500 calls through 500 conditional aliases and now reuses one helper proof per local binding.
Only the proof is shared across calls and each invocation still carries its own index.
The `indexAliases` model checks 144 programs against 288 Wasm executions and detects a substituted index.
The `indexChoices` model checks 192 conditional helpers against 384 Wasm executions and detects a dropped branch.
The `helperIndices` and `lambdaIndices` models exercise 288 programs with 576 Wasm executions.
The `indexedInputs` model compares 64 pairs of annotated and inferred programs and detects a shifted array index.
The `indexedGrants` model checks 48 programs and detects a grant extended to a neighboring slot.
The `safeLookup` model compares 288 programs with 1,152 Wasm executions.
The [compiler tests](../../compiler/program.test.dx) cover generic construction, different literal indices in one caller and mutable storage.

The [focused test catalog](../../tools/test-group.dx) now exposes immutable slots through a lazy iterator.
The [immutable-array tests](../../tests/immutable-array.test.dx) cover negative and extreme indices, empty input, shared references, stopping on failure and a 100,000-element fold.
The resident checker verifies callback paths through both public folds under a namespace alias.

The [release checks](../../tests/release.sh) recover a module with the installed launcher and rebuild it byte for byte.

Run `command-references` and `command-exports` to check reachability and exported adapters.
The latter runs the shared optimization cases through the resident dX compiler.

The [command runner](../../tests/commands.sh) and [Wasm runner](../../tests/run-wasm.sh) build the self-hosted compiler from the checkout seed by default.
Both reuse the compiled command across runs and isolate each suite’s test artifacts in a private temporary directory.
Use `--list` without a seed to see the default groups.
Pass `--compiler FILE.wasm` to select a particular build.

Run `tests/commands.sh calendar formats` to check the two groups together without Node.
Run `tests/commands.sh --native --timings paths display files lines` to include native file and line commands and report how long each group takes.
The shell runner handles requests containing only [standalone scripts](../../tests/command-groups.txt) with optional `--compiler`, `--native`, `--jobs` and `--timings` arguments.
It runs each group once and waits for the remaining groups after a failure.
By default it reports results in request order.
With `--timings` each group reports as soon as it finishes and stderr includes elapsed seconds per group and for the whole run.
The [timing formatter](../../tests/command-time.sh) prints two decimal places and carries rounding into the next second.
The shell also lists the complete inventory without Node.
Mixed execution requests go to the [full runner](../../tests/commands.mjs) as a single invocation.

The [standalone launcher checks](../../tests/launcher.mjs) compare warm and cold diagnostics for missing transitive dependencies and invalid generic declarations.
Failed builds preserve the last successful output and restoring its inputs reuses the cached bytes.
Even a complete compiler reply cannot populate the cache if the process exits unsuccessfully.
Replacing the compiler during a build leaves that request on its original snapshot and invalidates the next cache lookup.
Run `node tests/launcher.mjs --compiler FILE.wasm --cache` for a focused check.

The launcher tests synchronize two cache misses after repairing an invalid transitive dependency.
Both outputs must match a fresh compilation.
With further compilation disabled, `build` and `run` must reuse the result while arguments and environment permissions change on each launch.

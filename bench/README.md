# WasmGC performance baseline

Run `node bench/run.mjs` from the repository root.
The runner uses the self-hosted compiler, works in a temporary directory and writes JSON after the measurements pass their correctness checks.
The report includes raw wall-clock samples in milliseconds, their median, tool versions, CPU, kernel, binary sizes and SHA-256 hashes.

Install the pinned command with `node tools/seed.mjs` on a fresh checkout.
Use `DX_COMPILER` to select a fixed command or let the launcher rebuild from the checkout seed.
Use a fresh private directory under the system temporary directory for disposable reports and set `DX_CACHE_DIR` to an absolute path inside it for temporary inputs.
The [historical measurements](https://github.com/dialect-x/dx/blob/0c1eacb/bench/README.md) used a separate reference toolchain and different workloads.

## Expression evaluation

Run `node bench/eval.mjs` with a current standalone compiler.
Repeat with `node bench/eval.mjs --timeout 100` to include the per-call deadline in both modes.
Use `node bench/eval.mjs --type` to check the same expressions without emitting or running their modules.
The resident check requires exactly the success flag and inferred type.
Use `node bench/eval.mjs --import std/path` for path resolution and append `--type` for type queries over the same calls.
Alternate runs on the same host to account for load and engine cache variation.
Set `DX_COMPILER` to its absolute path to skip checkout rebuild checks.
The benchmark checks 12 different expressions in separate launcher processes and runs 251 in one resident session starting with those same expressions.
It reports the mean fresh process time including shutdown, the first resident reply including startup and the mean and 95th percentile of the 250 subsequent round trips.
The engine may cache compiler code between processes.

## Stored prefix lookup

Run `node bench/prefix.mjs` from the repository root.
The [Wasm workload](prefix.dx) compares a linear scan with a compressed radix trie for the longest stored prefix of each request.
It prepares numbered routes and a shared fallback before timing.
Each batch includes 4,096 requests split equally between exact keys, longer paths, fallback matches and misses.
The runner checks the sum of matched lengths against an independent calculation.
It alternates the lookup order, discards four warmup rounds and reports medians over nine rounds.
Construction time covers the trie alone and stays separate from both lookup timers.
Include construction cost when evaluating a short-lived command and use representative key distributions before choosing an index.

## Workloads

| Workload | Timed interval |
|---|---|
| Small module | Compile two functions that return 42 through a private helper. |
| Generic collection | Compile the [map client](map.dx), including its bundled dX dependencies. |
| Import graph | Compile 256 supplied source modules. Each imports its predecessor and shares a dependency on the first module. The root computes 256. |
| Map execution | Insert, replace, look up and remove 4,096 distinct three-code-unit text keys. Each phase has its own timer and runs its loop inside Wasm. Each round starts with a fresh map. Insertion includes table growth. Keys are prepared once and lookups sum the values. |

Compilation timing includes writing fixture inputs, starting Wasmtime, compiling to Wasm and reading the binary.
Each output is instantiated and exercised after the timer stops.
The runner checks byte reproducibility across rounds.
Map timings measure execution inside Wasm.

Each workload has ten warmup rounds and nine measured rounds.
Compare results on the same machine under similar load.

## Host-access bounds

Run `node bench/effect.mjs` with a self-hosted compiler that supports `:effects []`.
Set `DX_COMPILER` to compare compiler builds.
The benchmark checks one cycle of 500 functions with zero, one or all functions annotated.
The `choices` case passes a conditional callback through 500 immutable bindings.
Each step chooses between two references to the previous binding, so the checker should keep just two distinct targets.
The `ignored` case calls one local helper 500 times through a chain of 500 aliases.
Each call passes a fresh lambda that would read from the host.
The checker must reject a helper that invokes it and accept the edited helper that ignores it.
Reusing the proof for the same binding and parameter slot avoids walking the chain again at each call.

Run `node bench/effect.mjs --ignored` to isolate the cost of repeated calls.
The `shallow` case shortens the alias chain to one link and `short` keeps the full chain with just one call.
The `shared` case passes one closure to every call and `half` creates 250 distinct callbacks instead of 500.
If doubling the number of distinct callbacks nearly quadruples the check time, inspect the invocation lookup in `compiler/effect.dx`.
Compare the same workloads with `DX_COMPILER` set to each compiler under test.

The `indexed` case calls a captured helper 500 times through 500 conditional aliases.
It copies a literal index through the caller and helper, checks that slot zero exposes the import and times edits selecting slot one.
The `fields` case swaps two callbacks through 500 record constructions using reversed named fields.
The `nested` case repeats the same swaps with each callback inside its own immutable record.
Compare these medians to see how much the extra field traversal costs.
Each step reads both fields of the previous record.
The final record passes to a helper that calls the selected field.
The checker should reuse the targets stored with each binding.
Even the safe version stores a host import in the unselected field.

Before timing, the benchmark makes the import reachable through the cycle, a conditional branch or the selected field.
It checks the expected diagnostic for each bounded case and restores the safe program.
Each timed request changes an integer literal to avoid measuring an unchanged-file cache hit.
The report gives nine warm `check --stdio` samples per case and their medians in milliseconds.
The order rotates between rounds.
Outside the timed interval, the benchmark builds a text editing command with and without the bound and requires byte-identical output.

All annotated roots in the same cycle reach the same functions.
Checking every root should take time comparable to checking one root.
If the gap grows with graph size, check that `compiler/effect.dx` shares successful visits within one pass and clears them after an edit.

## Repeated call positions

Run `node bench/call-positions.mjs 7` to time mapped command builds with 500 to 16,000 call sites.
Pass an optional saved compiler command after the sample count to alternate builds against a previous revision.
The benchmark validates the generated Wasm, checks that every call maps to its written line and compares the full mapped output byte for byte.
Use paired runs only when both compilers should emit identical code and locations.

## Editing one imported function

Run `node bench/edit-command.mjs` to compare the current launcher with and without a saved command record.
The command imports a chain of 64 source files and prints its result through `std/cli`.
The leaf returns an i32 literal.
Each edit changes only that literal.
Every measured pair must produce identical Wasm.

## Wasm source recovery

Run `node bench/recover.mjs` to recover 600 exported functions with one reader instance.
The `median_ms` field covers binary decoding, source emission and taking the final text snapshot.
The `with_transfers_ms` median also covers copying the binary into the reader and reading the text back in the host.
Assembly and reader compilation take place outside both timers.
The benchmark checks the complete generated source and reports its digest and byte count alongside 45 samples after 40 warmups.

## Editor check latency

Run `node bench/check-session.mjs --wasm` to edit a temporary copy of `tools/wasm-to-dx.dx`.
After three warmups it measures ten valid body edits, five invalid edits and a repeat of each check.
Each edit compares the entire session response with a fresh check, including the diagnostic location.

Run `node bench/check-session.mjs --large` to check `lookup.dx` while editing the fallback in `position/offset` in a temporary copy of the compiler.
Each cycle changes a valid integer, introduces a type error and repairs it.
The `recovery_edit` medians cover the five repairs included in `valid_edit`.
The `edit_cycle` medians sum the three changed checks in each cycle before comparing cycles.
Use that total alongside the individual steps because collection pauses can move from one edit to the next.
The edit invalidates `position`, `pipeline`, `rename` and `lookup`.
A temporary counter comparing checked function identities found 1,578 of 1,692 records shared with the initial successful pass on each valid edit.
This count includes host declarations and will change as the compiler grows.
Set `DX_BASELINE` to an earlier compiler command to compare both sessions against fresh checks on the same files.

Run `node bench/check-session.mjs --position` to use the same edits with `position.dx` as the entry.
This puts a type error before its dependencies in loader order.
The checker must still diagnose dependencies first and match the fresh diagnostic.
Both workloads use a temporary project outside the compiler checkout, so the entry size and available memory determine the initial heap.

Run `node bench/edit-query.mjs COMMAND.wasm [BASELINE.wasm]` to measure the first request after an edit check.
The benchmark copies the compiler sources and makes six valid edits to `position/offset` with a 512 MiB initial heap.
It alternates which request follows `check` immediately, giving three samples each for `type` in `lookup/spelling` and `calls --bindings`.
It also asks for the definition and compares all four replies byte for byte with a fresh session on every revision.

| Median time | Before (`d2faf5a`) | Shared pass |
| --- | ---: | ---: |
| Edit check | 260 ms | 134 ms |
| First type query | 1,400 ms | 14 ms |
| First call report | 1,629 ms | 163 ms |

Add `--site gap` to change a comment before `position/offset` and move every declaration after it.
The first edit inserts the comment and the following five replace it.

Add `--files` to edit `revision/common-prefix` in addition to the selected site in `position.dx`.
The two files share importers in the compiler graph.
Each check sees both edits together and the benchmark compares every response with a fresh session.

Add `--multiple` to change both the fallback in `position/offset` and the diagnostic in `position/spelling-at` on each revision.
The first replacement shifts the second function by one UTF-16 code unit relative to the original source.
Compare the median check time with a compiler built before support for multiple body edits.

Add `--site validate-offset` to edit a diagnostic in `position/validate-offset`, which returns `(result/T unit/T text/T)`.
Against `1aa3319`, the median check fell from 987 to 120 ms across six edits.
The median first type query took 8 ms in both versions and the first call report took 71 ms before and 62 ms after.
All replies matched fresh sessions.

Use `--site spelling-at` to change a diagnostic in the public function `position/spelling-at`.
Across six edits the median check fell from 1,054 ms at `ba678df` to 123 ms.
The first type query took 9 ms in both versions and the first call report fell from 85 to 68 ms.
Every reply matched a fresh session.

Use `--site record` to introduce a local binding in the generic function `position/record`.
Across six edits the median check fell from 1,074 ms at `1837c62` to 129 ms.
The first type query took 9 ms before and 10 ms after while the first call report took 65 ms before and 67 ms after.
Every reply matched a fresh session.

A separate run rotated the first request across all four commands for 100 edits.
Resident memory stayed at 558 MiB at the initial check and every 25 edits.
All four replies matched a fresh session at each sampling point.
These local measurements used Wasmtime 48.0.11 on Linux x86-64 during concurrent tests.
Treat the small samples as indicative.

A local Wasmtime probe timed nine warm edits in a temporary instrumented command.
It wrote markers to standard error around the input scan, source loading, declaration preparation and validation in `compiler/lookup.dx`.
The median times were 6.5 ms for the scan, 5.8 ms for loading and 8.1 ms for preparation.
The interval from invoking the prepared check through receiving its reply took 1,712 ms.
This includes body checking and recording positions for subsequent queries.
The probe excluded process startup and the initial check.

A follow-up guest profile of `2c52914` showed repeated alias sorting during type rendering and repeated resolution of enum payloads across match arms.
The checker now indexes preferred aliases when registering a namespace and shares resolved constructors across arms for the same subject.
A separate probe alternated ten valid edits with editor position recording enabled and disabled.
The local declaration and body pass took a median of 1,299 ms with recording and 1,280 ms without it.
The specialization check took about 41 ms and the final effect check through the reply took less than 1 ms.
Individual functions can also check callback contracts during the body pass.
These results apply to the compiler workload on Linux x86-64 with Wasmtime 48.0.11 and concurrent tests.
Keep position recording enabled when measuring normal editor behavior.

Run `node bench/rename.mjs ADAPTER.wasm [OTHER.wasm]` from the repository root to measure local rename previews.
The benchmark checks the full output against explicit edits in a small tool and a compiler module.
It reports the first request and the median of six further requests in milliseconds.
Each request uses a fresh replacement name on the same snapshot to avoid answer cache hits.
Passing two adapters alternates their order between requests.

Add `--large` to `node bench/type-query.mjs --adapter ADAPTER.wasm` to query `compiler/position.dx` and its dependencies.
Add `--check` to start with whole-program validation and time the first cursor move separately.
Compare the combined cost of checking and moving the cursor as well as each phase.
Compare the initial visit separately from previously unseen positions in the same snapshot.
The first operation includes module startup, source transfer and checking.
The unseen positions bypass the reply cache while reusing the checked graph.
Repeated visits measure the reply cache itself.

Run `node bench/type-query.mjs` to measure three distinct local type queries in `tools/find-files.dx`.
The first request includes startup.
The next two first visits run the checker in the open session.
After two rounds, the benchmark reports medians for 15 revisits and 15 immediate repeats.
It also queries 14 previously unseen columns in two identifiers to measure uncached positions in the warm checker.
It checks every returned type.
Add `--offsets` to address the same tokens by their zero-based UTF-16 offsets with the self-hosted compiler or adapter.
This also compares the total latency of the 14 individual requests with the median latency of a single batch.
Each batch rotates the same positions to avoid reusing a cached reply and checks all answers in request order.

Run `node bench/type-query.mjs --adapter ADAPTER.wasm` for the same requests against an in-memory compiler built from `compiler/adapter.dx`.
The first request includes reading the adapter and packing the tool and standard library sources.
Unseen positions reuse the checked graph and its source reports after a successful check or lookup.
Repeated requests measure the snapshot reply cache.

With a single cached position, rotating through those three positions took a median 46.72 ms per revisit during a local runtime suite run.
With a bounded cache of 64 positions, revisits during another runtime suite run took 0.41 ms.
Treat these as illustrative timings under concurrent load.
These older timings measure reply reuse alone.
A changed entry or imported file invalidates both the replies and the checked graph.

Run `node bench/query-session.mjs` with `DX_COMPILER` pointing to a standalone command to measure unchanged queries on `app/json-total.dx`.
The first check includes process startup.
The benchmark verifies each answer during ten mixed rounds and reports first visits separately from revisit medians.
In one local comparison, median check, type, definition and effects times fell from 26.1, 28.4, 28.6 and 156.9 ms to 1.38, 1.41, 1.42 and 1.45 ms respectively.
The first effects request still checked the program and took 167 ms with reuse enabled.
Every revisit verified file contents including standard library sources.

Run `node bench/query-session.mjs --unsaved` to repeat the mixed requests with an extra line at the start of the entry.
Each request includes the full JSON string and the benchmark checks that definition lines move with the edit.
A paired selector also checks that both written occurrences of `total` resolve to the same function and that the returned ranges select its name.
The next request uses `--sexp` and compares both printed forms with the spans, types and definition paths in the paired reply.
A rename preview checks that the parameter and use of `batch` in `total` change together while a separate binding and comments remain intact.
The patch benchmark checks the complete revised entry against three fresh `dx select --source --check` invocations on stdin.
It also measures eleven different replacements inside the same function body, reporting the first separately from the median of the next ten.
These distinct requests exercise incremental checking without a repeated answer.

Run `node bench/check-session.mjs` to compare `./dx check --stdio` with one-shot `./dx check` on a 64-module chain.
It alternates invocation order, edits a leaf on disk and checks both valid and invalid revisions.
Set `DX_COMPILER` to the candidate command and optionally set `DX_BASELINE` to a previous command to measure both sessions on identical revisions.
Both sessions must agree with the candidate’s one-shot diagnostics.
For example, compare a leaf edit with the default workload and an entry edit with `--payments`.

In one paired run against `2408857`, reusing unchanged syntax reduced median valid edit time from 176.4 to 24.6 ms on payments and from 48.9 to 9.6 ms on the import chain.
Invalid edits took 13.1 and 14.3 ms respectively, down from 175.8 and 63.8 ms.
These local timings exclude startup and vary with machine load.

After three warmup edits, the initial medians across 15 edits were 11.7 ms for the session and 226.9 ms for the one-shot command.
The first session check took 559 ms with a built checker artifact.
Session timing includes sending the request and reading its complete reply.
One-shot timing includes process startup.

The benchmark repeats each session request before the next edit.
On a local run with the runtime suite active, the median of ten unchanged requests fell from 14.7 ms to 0.84 ms after reusing the last successful result.
The 15 edited requests measured 15.4 ms before and 17.4 ms after.
These timings include file reads and the JSON reply.
A changed file still invokes the compiler.

The checker benchmark validates the complete diagnostic against the one-shot command after each edit.
Its `valid_edit` and `invalid_edit` fields separate the two workloads.
The first request includes startup with the current compiler build state.

Run `node bench/check-session.mjs --unsaved` to send the payment edits as JSON strings over a resident session and compare each reply with `dx check -`.
The benchmark keeps the entry on disk unchanged and normalizes the one-shot `<stdin>` path before comparing diagnostics.
Times include JSON encoding, transport and response parsing.

Run `node bench/check-session.mjs --payments` to edit the payment amount expression in a temporary copy of `app/json-total.dx`.
The entry includes derived decoders and calls a generic fold.
A valid edit adds an integer to the amount and an invalid edit replaces the expression with a boolean.
The default workload edits a leaf in a chain of 64 modules.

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
Compare `invalid_edit.session_ms` and `unchanged_invalid_ms` separately.

### In-memory document edits

Run `node bench/snapshot-edit.mjs BEFORE.wasm AFTER.wasm` with one or more compiler adapters built from `compiler/adapter.dx`.
Each adapter checks [json-total](../app/json-total.dx) with the standard library before timing starts.
Each round edits one digit in the payment accumulator and checks the resulting snapshot.
Use digits one through nine so the source never reverts to the initial zero during the run.
The timer covers `withChanges` and `check`, including import resolution and type checking.
The benchmark reverses adapter order between rounds and reports nine samples after four warmups.
When Node provides thread CPU timing, compare its median with elapsed time to identify scheduling noise.

### Pipeline depth

Run `node bench/pipeline.mjs COMMAND.wasm ADAPTER.wasm [BASELINE.wasm]` from the checkout.
Build the adapters from `compiler/adapter.dx` and use the candidate command for the first adapter.
The first adapter and CLI must handle 128, 129 and 1,024 unary stages.
The cases include repeated functions, alternating integer and boolean signatures, pairs of callback calls and lifted closures with captures.
Alternating a declared function with a callback tests the transition between direct and indirect emission.
Pairs such as `f f g g` also test whether the emitter can suspend a run of repeated calls before emitting its input.
The benchmark executes each CLI module and checks the final value.
With a baseline it also compares diagnostics, selected symbol details and compilation results across 168 programs within the old limit.

Each timing uses a fresh in-memory snapshot and excludes fixture generation and CLI startup.
Each row reports the median of 15 checks after nine warmups, alternating adapter order.
Run `node --stack-size=256 bench/pipeline.mjs COMMAND.wasm ADAPTER.wasm` to exercise the candidate under a smaller Node stack.
This is a stack budget check, not a measurement of exact frame sizes.

Two local runs on an Intel Core i9-9980HK with Node 26.15.0 compared the iterative checker with `6ece5315`.
At 128 repeated generic identity stages the candidate took 0.27–0.97 ms and the baseline took 1.37–5.72 ms.
The corresponding speedups were 5.1× and 5.9×.
Repeated named functions took 0.49–0.56 ms against 0.75–0.88 ms and local callbacks took 0.64–0.65 ms against 0.78 ms.
The absolute times vary with host load and Wasm compilation.

### Generic layouts

Run `node bench/generic-layout.mjs BEFORE.wasm AFTER.wasm` with compiler adapters built from `compiler/adapter.dx`.
Each check starts with a fresh snapshot and includes parsing, resolution and layout checks.
The fixtures cover shared and independent leaf targets, chains with zero, one or many wrapped edges and a cycle that must report its first expanding edge.
The benchmark rotates adapter order and reports the median of 15 checks after nine warmups per fixture.
Repeat with the adapters reversed and use `node --no-liftoff` to isolate optimized Wasm execution when compilation during warmup obscures small differences.

### Batched definition locations

Run `node bench/definition-batch.mjs BEFORE.wasm AFTER.wasm` with adapters built from `compiler/adapter.dx`.
A single adapter works for a baseline.
The benchmark checks 128 reads of the same binding in a short function and again after 10,000 comment lines containing CRLF and a supplementary character.
Each sample uses a newly checked snapshot and times the definition batch, including the first index build.
The runner checks every location, reverses case order between rounds and reports nine samples after four warmup rounds.

### Analysis snapshots

Run `node bench/query-session.mjs FILE` with `DX_COMPILER` pointing to a standalone compiler.
It requests `calls --bindings` over `check --stdio` and checks the result against three independent CLI runs.
The first resident request includes startup.
The warm median covers ten unchanged round trips including input validation and receipt of the complete JSON line.

| Entry | S-expression bytes | Fresh CLI median | First resident | Warm median |
| --- | ---: | ---: | ---: | ---: |
| `app/json-total.dx` | 1,984 | 763 ms | 811 ms | 3.2 ms |
| `compiler/call-site.dx` | 7,140 | 4,919 ms | 4,239 ms | 4.1 ms |

These local samples used an Intel Core i9-9980HK with Node 26.15.0 and Wasmtime 48.0.11.
They measure unchanged inputs only.
An edit invalidates the checked graph and its replies.

### Flow rules

Build [check-flow](../pkg/check-flow.dx) once and compare one run with two separate runs using `--rule unit` and `--rule encoding`.
Use the same `dx calls --bindings` snapshot for all runs and compare the combined output byte for byte with the two individual reports in that order.
Alternate execution order and exclude the first warmup pair.

A local run with 200 copies of the [dual annotation test](../pkg/flow-lint.test.dx) entry function used a 62,477-byte snapshot with 800 calls.
Each copy called the same three shared declarations.
The output contained 400 unit warnings and 200 repeated encodings.
Across 11 measured pairs the median was 363 ms for the two processes together and 207 ms for one combined process.
These Wasmtime CLI timings include process startup, loading sources, validating the snapshot, indexing, tracing and printing.
They exclude compiler and snapshot generation time.

### Edits that preserve generic specializations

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

| `node bench/check-session.mjs` option | Valid edit | Invalid edit |
|---|---:|---:|
| `--payments` | 17.31 | 19.01 |
| Default 64-module chain | 7.19 | 7.15 |
| `--wasm` | 27.13 | 25.17 |

Measure again on the target machine.
These are warm checks.
Startup, queries for new cursor positions, signature edits and changes to the specialization queue have different costs.

### Checker regression suite

Use `tests/commands.sh check-edits callback-edits pattern-edits project-edits` for editor regressions.
Compare warm requests with fresh checks after both valid and invalid edits.

### CLI argument conversion

These are uncompressed Wasm bytes from the same command builds at `70dbc04` and after separating argument position from conversion.
Each small command parses a single field and discards the result.
This keeps validation reachable without adding a handler or output formatting.

| Declaration or example | Before | After | Bytes saved |
|---|---:|---:|---:|
| `flag` | 37,048 | 34,548 | 2,500 |
| `integer` | 37,886 | 37,068 | 818 |
| `required-integer` | 37,802 | 36,955 | 847 |
| `optional-integer` | 37,804 | 36,952 | 852 |
| `rest-integers` | 37,465 | 36,657 | 808 |
| `duration` | 40,675 | 38,211 | 2,464 |
| `decimal` | 42,410 | 39,973 | 2,437 |
| `app/repeat.dx` | 41,597 | 40,696 | 901 |
| `app/utf8-decode.dx` | 37,895 | 37,086 | 809 |

Run `tests/commands.sh option-reachability` to check which commands include the signed integer and duration parsers.
To remeasure, use the [same fixtures](../tests/commands/option-reachability.sh) with `./dx build FILE.dx -o FILE.wasm` and count bytes with `wc -c FILE.wasm`.
Compare both commands that use a converter and those that omit it.
Moving conversion behind a callback alone increased integer command size in an intermediate build.
Sharing the same conversion rule across positions reduced both sizes.

### CLI file fixtures

Use `tests/run-wasm.sh cli-diagnostics` for name, trait, call, pattern and type alias diagnostics.
Run `tests/run-wasm.sh --compiler dx.wasm cli-diagnostics` to check the same cases with a standalone compiler.
Add `cli-imports` or `cli-recovery` to exercise more of the CLI with the same build.
Each fixture runs in a separate Node process with a private scratch directory and the same read-only compiler snapshot.
If a fixture fails, the runner waits for the others before returning a nonzero status.

### Compiler heap sizing

The compiler and its pipeline tests load enough of the same graph to make garbage collection a major cost.
The launcher normally starts the Wasmtime compiler with a 128 MiB GC heap for one-shot queries, test listings and test execution.
For a project entry of at least 32 KiB on a host with at least 1 GiB of available memory, the [standalone helper](../tools/standalone.mjs) uses 256 MiB for checks, inspections and builds.
A single setting lets Wasmtime reuse compiled code across these operations.
The direct shell path for simple inspections can match the larger heap on Linux.
It reads at most 32 KiB from the entry and checks host memory and the visible cgroup limits.
It keeps 128 MiB on constrained hosts and when the required information is unavailable.
A direct inspection and a helper query can then populate separate Wasmtime cache entries.
Small `check --stdio` sessions start with 64 MiB.
On Linux hosts eligible for the 1.5 GiB bootstrap heap they use 128 MiB to reuse Wasmtime’s compiled code across one-shot and resident project queries.
A long session can then retain more memory between edits.
The same 32 KiB input and 1 GiB memory thresholds raise the session heap to 256 MiB.
Either the saved entry or the first request can meet the size threshold.
This leaves room for a checked graph and its next revision at the cost of a larger possible resident set.
When querying this checkout’s compiler, it normally starts with 256 MiB for ordinary sources and uses the bootstrap heap for compiler test suites and bootstrap entries.
Evaluation sessions and ordinary batch workers start with 32 MiB.
For a project entry, `build --stdio` starts with 128 MiB or 256 MiB when the saved entry is at least 32 KiB.
It falls back to 32 MiB if less than 1 GiB of memory is available.
A matching heap lets Wasmtime reuse the compiled engine after a project check.
A resident builder can then retain more memory between edits and a switch to a different heap can require a separate warmup.
When a regular `.test.dx` file outside the launcher’s compiler directory is at least 64 KiB, all ordinary test files in that invocation share the 256 MiB project heap.
A symlink to a file does not trigger the larger heap.
Documentation examples and the checkout reader that collects them share the ordinary test heap.
Test listings, execution and the reader use 32 MiB when the system reports less than 1 GiB of available memory per requested worker.
The bootstrap heap starts at 512 MiB.
On Linux it starts at 1.5 GiB when at least 32 GiB is available and every visible cgroup allows unlimited memory.
Any visible `memory.high` or `memory.max` limit or an unreadable controller keeps the smaller setting.
Compiling or listing this checkout’s compiler suites uses the bootstrap heap, capped at 512 MiB when the runner has less than 1 GiB per requested worker.
Builds, checks and sessions on this checkout’s `compiler/lookup.dx` and `compiler/adapter.dx` share the bootstrap heap.
On hosts eligible for the 1.5 GiB setting, `check --stdio` and `build --stdio` also use it for a saved regular file of at least 64 KiB in this checkout’s compiler directory.
This can save an engine warmup after a compiler rebuild, while switching from a smaller session can require another warmup.
Each active session can retain the full heap across edits.
With at least 1 GiB available, other one-shot checks and inspection queries in the same compiler directory can share it too.
This includes source overlays and stdin with an explicit `--workspace compiler`.
Wasmtime caches each initial heap size separately, so a subsequent compiler test can reuse the code compiled for the inspection.
These settings apply to the compiler process and leave the application's runtime configuration unchanged.

To measure a checkout edit, change one diagnostic and time a check followed by a filtered compiler test in the same private Wasmtime cache.
Start each comparison with a fresh cache so the previous build cannot mask compiler startup.
The `--large` and `--position` edit benchmarks use a temporary checkout with ordinary session and one-shot settings.
The edit-query benchmark explicitly selects the bootstrap heap for both resident and fresh compiler sessions.
When comparing settings, record the host, Wasmtime version, worker count, peak resident memory and median elapsed time.
Measure pipeline suite compilation separately from test execution.

Use the same trusted command for both runs and bypass the test cache when measuring heap changes.
Repeat with the sizes reversed to check sensitivity to host load and engine caches.

```sh
(
  set -eC
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  for mib in 256 512
  do
    time wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y \
      -O "gc-heap-initial-size=$((mib * 1024 * 1024))" \
      --dir compiler::. --dir std::std lib/dx.wasm \
      --std-preopen --entry pipeline.test.dx tests > "$work/$mib.wasm"
  done
  cmp "$work/256.wasm" "$work/512.wasm"
)
```

### Test runner feedback

Run `node bench/test-runner.mjs 3` with a trusted seed at `lib/dx.wasm`.
The benchmark copies the sources into a temporary directory and checks that the copy includes the same test files as the checkout.
It builds once and alternates the order of one and four workers by default.
Append distinct worker counts to compare other configurations, for example `node bench/test-runner.mjs 3 4 8 12 16`.
Use an odd sample count and keep other compiler jobs idle during the run.
The benchmark changes a diagnostic in the checker to force a compiler rebuild and invalidate the test cache.
It then runs the same suite unchanged and after appending a comment to `tests/argument.test.dx`.
Each invocation must produce exactly the same test output.

The child processes use a private home directory and private dX and Wasmtime caches.
This keeps an earlier run of the same edit from precompiling the measured compiler.
The unchanged and test-edit phases reuse the engine code from their compiler-edit phase.

### Full runtime suite

Run `tests/run-wasm.sh` for the command, filesystem, runtime and ABI checks.
For rapid emitter feedback, use `tests/run-wasm.sh --runtime --adapter ADAPTER.wasm` with a current build of `compiler/adapter.dx`.
The adapter shares one Wasm instance and standard library across fixtures.
The full suite also covers private source trees and fresh compiler processes.

## Focused runtime checks

Use `tests/run-wasm.sh --list` to find a group.
Measure an individual group separately from the full suite because the runner overlaps CLI fixtures and runtime checks.

## Command size

Run `node bench/command-size.mjs` to build and execute an empty command, a greeting and variants with unused globals or unused JSON and WebSocket imports.
Add `--optimize` to compare external pruning and size optimization with `wasm-opt`.
Add `--native` on Linux x86-64 with the Wasmtime SDK installed to measure the standalone greeting too.
Every stage checks stdout and exit status.
The report includes the code section size and the count of result blocks in the disassembly.
The benchmark checks exports, compares binaries with and without an explicit export policy and requires all greetings to be the same size at each stage.
The default greeting must remain byte-identical in both variants.
One adds unused numeric and text globals and a callback to an unavailable host function.
The other imports JSON and WebSocket modules without calling them.

At `8a9bf15e`, the self-hosted compiler produced a 49-byte empty command and a 1,486-byte greeting with or without unused globals and imports.
Binaryen 132 produced a 1,256-byte greeting with `-Oz`.
These are uncompressed Wasm sizes before adding a runtime.
The optimized checks enable the features needed by the fixtures so both Wasmtime and Node can read the resulting import sections.

The [discard checks](../tests/discard.mjs) compare discarded branches with equivalent commands that omit the unused work.
Removing a branch with a host call in the condition reduced the fixture from 150 to 85 bytes.
A nested conditional with no observable effects shrank from 94 bytes to the same 49 bytes as an empty command.

## Warm command launches

Run `node bench/warm-run.mjs 15` to time cached execution, compiler hashing, running the Wasm directly and writing Wasm and WAT.
Use `--runs-only` to omit the build and engine comparisons.
The benchmark selects one compiler before warmup and gives each launcher its own temporary command cache.
Pass a second launcher after the sample count to alternate measurements on the same workload.
This keeps each checkout's standard library path from invalidating the other launcher's warm entries.
Every invocation must reproduce the expected output.
Treat stage times as independent observations because some of the work overlaps.

### Streaming selectors

Run `node bench/warm-run.mjs --streams 9` to include CSV column selection and JSON Lines field selection.
Each process reads 1,024 records from stdin and must print the expected output byte for byte.
The first run includes compiling and caching that script with the selected compiler.
The compiler and operating system caches may already be warm.
The report includes the compiled Wasm size and separate medians for the cached script and direct Wasmtime execution.

### Script heap sizing

Plain source scripts launched with `dx run` start with an 8 MiB Wasmtime GC heap.
This reduces collections while the working set grows and still allows the heap to expand.
The compiler and the native host for granted scripts have separate settings.
Wasmtime caches compiled code separately for each initial heap size, so warm each launcher before comparing repeated runs.

Run `node bench/warm-run.mjs --compiler FILE.wasm --runs-only --streams 9` in each checkout to check small commands and streaming workloads.
For a script that retains 15,000 inputs, run the following in Bash with the same `DX_COMPILER` on each revision.
Use separate caches, alternate launcher order between trials and compare elapsed time and peak resident memory after warmup.

```bash
set -o pipefail
time seq 0 29999 | ./dx run app/median.dx 15000 | cmp - <(seq 7499 22499)
```

### Source scripts with host grants

Run `node bench/warm-run.mjs --runs-only --grants 9 [BASELINE]` on Linux x86-64 with the [native build prerequisites](../docs/guide/scripts.md#native-build-tools) and the shared library from the same SDK.
This adds two scripts to the ordinary warm comparison.
One lists a temporary directory containing a single file.
The other captures the output of `/bin/echo`.
Both must print exactly `hello` followed by a newline.
Keep each launcher’s matching C sources and headers when comparing revisions.

### Reusing compiled guest code across script hosts

The embedded runner can reuse the same verified Wasm as an ordinary run.
On Linux a directory grant does not change the cached command for a loose script.
Use a fresh absolute `DX_CACHE_DIR` and block `node` on the second run to check reuse when the directory changes.
Use `tests/commands.sh --native directory files` to check access rights on the reused command.
It still validates the engine features and builds a fresh host with the requested grants.
Wasmtime 48.0.11 includes the executable’s modification time in its cache directory name.
A new timestamp per temporary executable prevented reuse across launches.
Giving the temporary runner the linked SDK library’s timestamp lets Wasmtime reuse compiled guest code.
The timestamp plays no role in validating dX sources or selecting the compiler.

## Cached repository search

Run `node bench/search.mjs --profile` to compare `dx search` with direct invocation of the same search host.
The `single` and `repository` workloads list paths while `compiler-rows` and `repository-rows` print every matching line.
All workloads use the same fixed compiler and compare every result with a warmup run.
The report records output bytes and a digest alongside the path or row count.
The profile reports startup, matcher loading, instantiation and scanning separately.
Avoid changing repository contents during measurement.

## Callback inputs in the resident checker

Run `node --liftoff-only bench/callback-inputs.mjs 15` on an idle machine.
An optional second argument names a saved in-memory compiler adapter for a paired comparison.
The runner alternates session order, discards five warmups and reports median milliseconds per changed source.
Each session sees only literal edits.
Source generation, type queries, command output comparisons and diagnostic checks run outside the timer.

The workloads vary the number of independent callback calls, the length of a flat `let/*` alias chain and the depth of nested initializers.
Each has a control with an explicit callback parameter type.
The `results` workload instead binds many lambdas with typed parameters in a single `let/*` and calls one directly.
Its control writes each result type explicitly.
Use this pair to detect a checker that repeatedly scans the rest of the chain for a possible result hint.
Compare columns within a row.
CPU frequency and compilation tier can move absolute times considerably between runs.

### Direct local calls with nested arguments

Use the `direct` workload to compare typed and inferred parameters at increasing depths.
Pass a sample count, adapter path and workload name to select a single shape.

### Many callbacks in one binding chain

The `local` workload calls a local receiver with each callback in a sequence.
Check scaling against the number of independent bindings.

### Fixed signatures on named functions

The `named` workload replaces the local receiver with a named function.
Both workloads check the first and last parameter types after narrowing the callback.

### Generic callback inputs

The `generic` workload alternates integer and boolean arguments to one generic receiver.
It checks type queries across literal edits, verifies identical command bytes for explicit and inferred forms and compares errors against a fresh compiler.

## Derived enum operations

Build the in-memory compiler from the checkout with a trusted Wasm seed and run the benchmark with wasm-tools 1.264.0 on the search path.

```sh
(
  set -eu
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  node tools/bootstrap.mjs --module "$work/adapter.wasm" lib/dx.wasm
  node bench/enum-size.mjs "$work/adapter.wasm"
)
```

Each command exports one operation on dynamic enum inputs and an empty command entry.
The benchmark validates the generated WasmGC and measures bytes after stripping the name section.
The following sizes were identical for 1, 2, 8, 32 and 128 cases declared in the entry file.

| Operation | Type section | Code section | Command |
| --- | ---: | ---: | ---: |
| Equality | 40 | 46 | 132 |
| Hashing | 22 | 35 | 96 |
| Ordering | 84 | 85 | 211 |

Payload-free cases share a single struct type with an integer tag.
Equality compares the tags, hashing returns the tag and ordering compares the tags as integers.
These fixtures exclude the cost of constructing an array of every case.

Imported payload-free enums use a sibling function type in their recursion group.
Its result types encode the case count in base four, least significant digit first.
This preserves the distinction between different case counts without adding fields to instances.
Changing the order of cases can change the meaning of a tag even when the count matches.
Run `node verify/nominal-enums.mjs` to exercise independent producers and consumers.

## Derived enumeration

The [enum benchmark](#derived-enum-operations) also measures a command that exports a function returning every case in declaration order.
The baseline is the self-hosted compiler at `6b7bcbc`.
The table shows complete command sizes in bytes.

| Cases | Before | After |
| ---: | ---: | ---: |
| 8 | 135 | 135 |
| 9 | 140 | 138 |
| 32 | 257 | 138 |
| 128 | 802 | 140 |
| 10,001 | 143,606 | 142 |

The compiler uses a fixed array literal for up to eight cases.
At nine cases a loop becomes smaller.
It seeds every slot with case zero and replaces the remaining slots with fresh values in reverse index order.
Only the array length and starting index constants grow with the case count.
The old emitter expanded large literals into individual stores above the 10,000-element limit for `array.new_fixed`.
Run `node tests/command-exports.mjs --compiler FILE.wasm derivations` to inspect every tag and compare identities across two calls at 10,001 cases.

## Constant byte literals

Run `node bench/byte-size.mjs`.
Each command exports a function that builds a mutable byte buffer.
The benchmark instantiates the command and checks that two calls return distinct objects.
Sizes include code and data.

A byte can use a signed i32 constant between −128 and 127.
Values between −64 and 63 take one immediate byte.
Others take two.
Each constant also needs an opcode.
A passive segment stores one byte per element.
For a single small segment with one-byte indices, the extra cost of `array.new_data`, the data count and the data section is 12 bytes relative to `array.new_fixed`.
The compiler chooses a segment when the estimated saving exceeds that cost.
The estimate ignores sharing and changes to section length encodings.
For two or more copies of one byte, `array.new` needs only a value and a count.

## Direct binary emission for fixtures

Run `node bench/binary-emission.mjs 21` to measure repeated in-memory compilations.
The fixture set covers constants, mixed signatures, arithmetic, direct calls, tail recursion, local bindings and discarded results.
The benchmark validates each binary and checks that all subsequent builds reproduce the same bytes.

## Direct command builds

The same benchmark builds an empty command with and without 129 dead functions.
It verifies that unreachable functions add no bytes.
Run `tests/commands.sh command-references command-exports` for checks covering imports, exports and host calls.

## Structured text and dependency edits

Run `node bench/payment.mjs` with the self-hosted compiler and a warm compiler cache.
The [payment module](payment.dx) reads 512 payments from 22,861 bytes of UTF-8 JSON.
It decodes typed records and totals qualifying payments for Zürich while skipping unpaid items and other cities.
The driver computes the expected answer independently and checks invalid UTF-8, truncated JSON, a type error and an out-of-bounds length.

Each revision changes the [minimum](payment-rule.dx) in a temporary copy of an imported file.
The driver alternates build order and compares every output byte before running it.
Build medians cover seven edits after two warmups.
The first resident build is reported separately and includes process launch.
Every revision starts a fresh Node process for execution.
Startup measures Wasm compilation and instantiation from memory.
The first call includes the initial execution of the decoder.
Warm results use the median of the last eleven calls per revision.
Each call copies bytes from linear memory, decodes UTF-8, parses JSON and traverses the batch.

On one logical CPU of an i9-9980HK with Node 26.15.0, sharing the host process with compiler selection reduced median fresh builds from 229.7 ms to 196.7 ms.
Resident builds took 69.1 ms and 69.3 ms respectively.
The resulting 13,140-byte module took 0.39 ms to instantiate including compilation and 0.97 ms per warm call.
These are local observations and carry no timing threshold.

## Build sessions

Run `node bench/build-session.mjs 7` to compare a fresh launcher and a [resident build session](../.claude/skills/dx/references/commands/check.md#build-sessions).
Select the standalone compiler with `DX_COMPILER` or use the local compiler from a seeded checkout.
Set `DX_BASELINE` to another compatible standalone command for a second resident session.
Each workload alternates invocation order, excludes one warmup and compares the published Wasm bytes against a fresh launcher after every dependency edit.
Session times include the request, compilation, publication and the JSON reply.
They exclude startup.

A nine-round comparison against `61e7b44` measured the following local medians.
The tiny arithmetic workload paid a small validation overhead while edits importing `std/cli` benefited from syntax reuse.

| Workload | Previous session | New session | Fresh launcher |
|---|---:|---:|---:|
| Arithmetic command | 4.57 ms | 5.37 ms | 337 ms |
| Arithmetic module | 4.35 ms | 4.99 ms | 319 ms |
| CLI command | 76.75 ms | 14.23 ms | 510 ms |
| CLI module | 72.31 ms | 21.85 ms | 482 ms |

## Fixed-step motion

Run `./dx run --workspace . --allow-clock bench/motion/main.dx` with the self-hosted compiler and Wasmtime C SDK.
The [benchmark](motion/main.dx) compares the [motion package](../pkg/physics/motion.dx) with a scalar loop that also uses separate arrays for each coordinate and velocity.
Both paths start from the same points, update vertical velocity before position and apply the same floor response.
The timed interval includes only repeated steps on resident arrays.
Each sample starts with fresh arrays and compares every final field bit for bit after timing.
The benchmark alternates execution order and reports the median of nine pairs after two warmup pairs.

On an Intel Core i9-9980HK with Wasmtime 48.0.11 on Linux x86-64, pinning the command to one logical CPU with `taskset -c 4` gave the following sample.

| Points | Steps | Scalar ms | SIMD ms | Speedup |
| ---: | ---: | ---: | ---: | ---: |
| 17 | 123,360 | 50.43 | 16.37 | 3.08× |
| 4,099 | 512 | 47.40 | 11.81 | 4.01× |
| 65,536 | 32 | 46.90 | 11.88 | 3.95× |

These numbers describe the integration loop for independent points.
Packing, snapshots, startup and interactions between bodies would change the cost of a complete frame.

## Paired indicators

Run `./dx run --workspace . --allow-clock bench/indicator/main.dx` with the self-hosted compiler and Wasmtime C SDK.
The [benchmark](indicator/main.dx) computes a period of 20 over two deterministic price histories of 65,536 observations each.
It compares two scalar binary64 passes with one SIMD pass over the same prices.
The arrays are resident before timing and each sample repeats the calculation 16 times.
After each pair it checks both output lanes against the scalar baseline with an absolute tolerance of 1e-12.
Both versions use compensated sums for the sliding mean and the initial exponential mean.
The benchmark alternates order and takes medians of nine samples after two warmup pairs.

On an AMD Ryzen 9 7950X3D running Linux x86-64 with Wasmtime 48.0.11 and `taskset -c 4`, the measured times for 16 repetitions were as follows.

| Indicator | Scalar ms | SIMD ms | Speedup |
| --- | ---: | ---: | ---: |
| Simple moving average | 5.16 | 2.68 | 1.93× |
| Exponential moving average | 3.94 | 1.98 | 1.99× |
| Relative strength index | 15.81 | 2.81 | 5.63× |

Building `indicator.dx` with `./dx build --module` produced a 1,092-byte module.
The [host adapter](../pkg/technical-analysis/kernel.dx) including all three algorithms and exported linear memory occupied 1,375 bytes.
A consumer exposing only the [twenty-observation SMA example](../pkg/technical-analysis/README.md) produced a 553-byte module.
These sizes are uncompressed and exclude the runtime.

For the adapter, run the [Python verification](../verify/indicators.md) with `--timings`.
The median of 19 calls after four warmups was 0.319 ms for SMA, 0.275 ms for EMA and 0.328 ms for RSI on the same CPU with the Wasmtime 51 Python bindings.
Each call processes 65,536 pairs once and includes the host call, GC allocation and transfers between Wasm linear memory and the GC array.
Preparing the input in Python, copying it into linear memory and reading the results from Python are outside that timer.

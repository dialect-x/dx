# Checking edits to compiler sources

[Benchmarks](README.md) · [Documentation](../docs/index.md) · [Glossary](../docs/glossary.md)

## Editor check latency

Run `bench/check-session.sh --wasm` to edit a temporary copy of `tools/wasm-to-dx.dx`.
After three warmups it measures ten valid body edits, five invalid edits and a repeat of each check.
Each edit compares the entire session response with a fresh check, including the diagnostic location.

Run `bench/check-session.sh --large` to check `lookup.dx` while editing the fallback in `position/offset` in a temporary copy of the compiler.
Each cycle changes a valid integer, introduces a type error and repairs it.
The `recovery_edit` medians cover the five repairs included in `valid_edit`.
The `edit_cycle` medians sum the three changed checks in each cycle before comparing cycles.
Use that total alongside the individual steps because collection pauses can move from one edit to the next.
The edit invalidates `position`, `pipeline`, `rename` and `lookup`.

Set `DX_BASELINE` to an earlier compiler command to compare both sessions against fresh checks on the same files.

Run `bench/check-session.sh --position` to use the same edits with `position.dx` as the entry.
This puts a type error before its dependencies in loader order.
The checker must still diagnose dependencies first and match the fresh diagnostic.
Both workloads use a temporary project outside the compiler checkout, so the entry size and available memory determine the initial heap.

### First request after an edit

Run `bench/edit-query.sh COMMAND.wasm [BASELINE.wasm]` to measure the first request after an edit check.
The [driver](edit-query.dx) copies the workload into a private workspace and makes six valid edits to `position/offset`.
Resident and fresh compilers use the same 1,536 MiB initial Wasmtime heap.
The driver locates the declaration and reference independently of the query results.
It alternates which request follows `check` immediately, giving three samples each for `type` in `lookup/spelling` and `calls --bindings`.
It also asks for the definition and compares all four replies byte for byte with a fresh session on every revision.

Add `--site gap` to change a comment before `position/offset` and move every declaration after it.
The first edit inserts the comment and the following five replace it.

Add `--files` to edit `revision/common-prefix` in addition to the selected site in `position.dx`.
The two files share importers in the compiler graph.
Each check sees both edits together and the benchmark compares every response with a fresh session.

Add `--multiple` to change both the fallback in `position/offset` and the diagnostic in `position/spelling-at` on each revision.
The first replacement shifts the second function by one UTF-16 code unit relative to the original source.
Compare the median check time with a compiler built before support for multiple body edits.

Add `--site validate-offset` to edit a diagnostic in `position/validate-offset`, which returns `(result/T unit/T text/T)`.

Use `--site spelling-at` to change a diagnostic in the public function `position/spelling-at`.

Use `--site record` to introduce a local binding in the generic function `position/record`.

Keep position recording enabled when measuring normal editor behavior.

### Earlier editor measurements

In the `--large` workload, a temporary counter comparing checked function identities found 1,578 of 1,692 records shared with the initial successful pass on each valid edit.
This count includes host declarations and will change as the compiler grows.

For the edits to `position/offset`, the comparison used the following medians.

| Median time | Before (`d2faf5a`) | Shared pass |
| --- | ---: | ---: |
| Edit check | 260 ms | 134 ms |
| First type query | 1,400 ms | 14 ms |
| First call report | 1,629 ms | 163 ms |

#### Diagnostic in `position/validate-offset`

Against `1aa3319`, the median check fell from 987 to 120 ms across six edits.
The median first type query took 8 ms in both versions and the first call report took 71 ms before and 62 ms after.
All replies matched fresh sessions.

#### Public function `position/spelling-at`

Across six edits the median check fell from 1,054 ms at `ba678df` to 123 ms.
The first type query took 9 ms in both versions and the first call report fell from 85 to 68 ms.
Every reply matched a fresh session.

#### Generic function `position/record`

Across six edits the median check fell from 1,074 ms at `1837c62` to 129 ms.
The first type query took 9 ms before and 10 ms after while the first call report took 65 ms before and 67 ms after.
Every reply matched a fresh session.

#### Rotating the first request

A separate run rotated the first request across all four commands for 100 edits.
Resident memory stayed at 558 MiB at the initial check and every 25 edits.
All four replies matched a fresh session at each sampling point.
These local measurements used Wasmtime 48.0.11 on Linux x86-64 during concurrent tests.
Treat the small samples as indicative.

#### Time inside the checker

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

# Checking a thin assignment

Use [thin](https://github.com/mirek/thin) locally to check the inputs and test selection before spending a model request.
Keep the goal, acceptance decision and integration in the primary session.

After updating a source checkout, compare `./thin dx` with the [toolchain pin](https://github.com/mirek/thin/blob/main/scripts/toolchain.lock).
If the pin changed, unset compiler overrides and run `scripts/bootstrap-dx` and `./thin build` in that checkout.
Run `./thin doctor --json` and `./thin query '(usage)'` with the worker's environment and read grant before dispatch.
When a source engine [times out in doctor](https://github.com/mirek/thin/issues/59) on a cold cache, run `./thin warm --source` once with the same compiler and cache.
Repeat the original doctor check with the worker profile and grants before dispatching.
On Apple Silicon the source engine can [pass without a grant](https://github.com/mirek/thin/issues/50) even when a directory grant requires the [Wasmtime C SDK](../../../../docs/guide/scripts.md#native-build-tools).

Before relying on symbol search after a syntax change, give the worker a small module with the new declaration heads.
Compare its [symbol results](https://github.com/mirek/thin/issues/51) with the names and locations in the source.
Use `dx help --file FILE` for the public declarations if the worker's reader omits explicit exports.

## Check the import root

For a loose test, start in the directory from which the file resolves its imports.
A [nested loose test](https://github.com/mirek/thin/issues/18) can resolve the same name in two directories.
Thin rejects that ambiguity when it supports `--loose-root`.
For `demo/value.test.dx` with an import beside the suite, pass [`--loose-root demo`](https://github.com/mirek/thin/blob/main/docs/queries.md#choose-the-root-for-loose-imports) to both `thin snapshot --entry` and `thin test --affected`.
Keep each filename relative to the original grant, including the `demo/` prefix.
Check `paths` because `--loose-root .` can select the same test with a different module.
Run the test by filename with the same dX installation.
Compare a distinguishing value from the intended module when the names overlap.
For a library, start at the workspace root and check the paths against its manifest.

The [batch supervision suite](https://github.com/dialect-x/app/blob/main/app/supervise.test.dx) imports its sibling [supervise](https://github.com/dialect-x/app/blob/main/app/supervise.dx).
This example takes only those two files from the application repository.
It avoids scanning unrelated application manifests.
Run it with Bash from the root of [dialect-x/app](https://github.com/dialect-x/app) with `thin` on your path.
The commands run offline without a worker.
Keep thin’s usual compiler for both runs and check the path printed by `thin dx`.
Changing `DX` can bypass [thin’s cached engine](https://github.com/mirek/thin#run-locally) and require the Wasmtime C API to build from source.

```bash
(
  set -euCo pipefail
  job=$(mktemp -d "${TMPDIR:-/tmp}/dx-thin.XXXXXXXX")
  printf 'Review files in %s\n' "$job"
  export DX_CACHE_DIR="$job/cache"
  cd app
  export THIN_READ="$PWD"
  thin dx
  thin snapshot --entry supervise.test.dx --list --json
  thin snapshot --entry supervise.test.dx "$job/work"
  cmp supervise.dx "$job/work/supervise.dx"
  cmp supervise.test.dx "$job/work/supervise.test.dx"
  thin dx test --workspace . supervise.test.dx > "$job/direct"
  cd "$job/work"
  export THIN_READ="$PWD"
  thin test --list --json --affected supervise.dx
  if [[ $OSTYPE == linux* && -L /proc/self/fd/2 ]]; then
    thin test --affected supervise.dx > "$job/affected"
    sed '1d' "$job/affected" | cmp - "$job/direct"
  else
    thin dx test --workspace . supervise.test.dx > "$job/copied"
    cmp "$job/copied" "$job/direct"
  fi
  cat "$job/direct"
)
```

Check that the preview and affected list contain both files and only the named suite.
On Linux with descriptor paths the comparison removes the selection header from the affected run.
On macOS and other hosts without [Linux descriptor paths](https://github.com/mirek/thin/issues/19), the example lists the selection and runs the copied suite by filename.
Both paths check every test name, outcome and the summary in order.
The printed temporary directory holds the inspected copy, cache and two reports.
Remove it when the review ends.

## Select compiler tests

From the checkout root, compare the inputs for [one regression suite](../../../../compiler/lock.test.dx) with the callers of [the resolver](../../../../compiler/lock.dx).
The [larger scan limits](https://github.com/mirek/thin/blob/main/docs/queries.md#larger-files-during-import-discovery) apply to discovery alone.

```bash
(
  set -eu
  export THIN_READ="$PWD/compiler" THIN_SCAN_MIB=6 THIN_SCAN_FILE_KIB=1024
  thin test --list --json --affected lock.test.dx
  thin test --list --json --affected lock.dx
)
```

Check `tests`, `paths` and `uncovered` in both lists.
Use the first list to [compare a proposed regression](#check-a-regression-before-approval) in a small copy.
Include any new imports the proposal needs.
Use the second list to check callers in the full checkout.
An empty `uncovered` list inside a copy says nothing about omitted callers.

The callers can exceed the 2 MiB staging limit or include files over 256 KiB, such as [program.test.dx](../../../../compiler/program.test.dx).
In that case run the selected suites directly with the checkout compiler.
Use the [path list below](#find-callers-of-a-standard-module) with `thin affected --test-plan lock.dx` under the same grant and prefix each suite with `compiler/`.
Substitute `derive.dx` to inspect callers of [the derivation checker](../../../../compiler/derive.dx).
Check the [command and Wasm groups](../../../../docs/spec/compiler-tests.md) separately.
If `uncovered` contains both [dependency-report](../../../../compiler/dependency-report.dx) and [lookup](../../../../compiler/lookup.dx), exercise the same project through the default launcher and `--compiler` with a fresh command.
The default launcher can use the smaller reporter while an explicit compiler handles the query itself.

When [fetch](../../../../compiler/fetch.dx) is uncovered, run `tests/commands.sh --compiler FILE.wasm git-graph git-libraries` with a fresh command.
Repeat the locked fetch with the [packaged launcher](../../../../tools/distribute.sh) and no compiler override.
Trace the Wasmtime arguments to check that one run used the command and the other used `lib/fetch.wasm`.
Compare the pins, lockfile, dependency report and cached files.

## Select libraries by subject

With dX v0.19.0 or later, produce a [NUL-terminated registry listing](../../../../docs/spec/dependencies.md#passing-package-directories-to-another-command) from a copy of the collection.
For a change to a package, use [`--affected PACKAGE`](../../../../docs/spec/dependencies.md#selecting-affected-packages) to include indirect consumers across subjects.
Check this selection against the local dependencies in each consumer’s `dx deps --workspace . --json DIR` report.

When several direct Git pins share local dependencies, check [`--pin-group PACKAGE`](../../../../docs/spec/dependencies.md#finding-packages-to-pin-together) in both registry revisions.
Follow each local path in both directions and compare the resulting set with the command output.
A [shared dependency](../../../../docs/spec/package-policy.md#updating-connected-packages) can require moving another consumer even when its own sources are unchanged.
Verify the proposed pins with `dx fetch --print-lock` and select tests separately with `--affected`.

For a small selection, run this Bash example with `thin` and `dx` on your path.
Start in the copy and replace `--subject ui` with your selector.

```bash
(
  set -euCo pipefail
  export THIN_READ="$PWD"
  job=$(mktemp -d "${TMPDIR:-/tmp}/dx-library.XXXXXXXX")
  trap 'rm -rf -- "$job"' EXIT
  export DX_CACHE_DIR="$job/cache"
  dx deps --registry --subject ui --print0 . > "$job/dirs"
  set --
  while IFS= read -r -d '' package; do
    set -- "$@" --library "$package"
  done < "$job/dirs"
  if (( $# )); then
    thin test --list --json "$@" > "$job/plan"
    jq -e '.uncovered == [] and (.tests | length) > 0' "$job/plan" > /dev/null
    cat "$job/plan"
    thin test "$@"
  fi
)
```

For a large selection or a host without thin test execution, use `dx test --workspace . --files0-from "$job/dirs"` directly after saving the listing.
An empty list gives status 1 without running the rest of the collection.

For a package that targets a released compiler, check the thin plan with thin's pinned toolchain and run the selection with the package's declared release.
Setting `DX` for a source build of thin can also change the compiler used to build thin itself.

Compare `tests` against the suites owned by the selected libraries.
The [library query](https://github.com/mirek/thin/blob/main/docs/queries.md#run-a-librarys-own-tests) follows imports to other manifests without adding their own suites.
Strip only the `Library unit-test files N` header after checking the count.
Compare the remaining names and results in the order of the listed files, retaining assertion order inside each suite.

## Check a locked project

Even a `thin test --locked --list` preview requires Node and Linux with `/proc/self/fd` to [verify an installed version 2 lock](https://github.com/mirek/thin/blob/main/docs/queries.md#use-an-installed-git-dependency-offline).
`thin affected --test-plan` cannot follow installed Git dependencies.
Use a project with Git dependencies and only visible dX sources in the installed inventories.
An installed library can import a sibling by path at the same repository and commit.
For example, run the following in the [panels project](https://github.com/dialect-x/pkg/blob/1d742ad5c91d3be8c0c6b3b09348b1b7f11a4d52437c9cb157adae8fe03381a2/README.md#update-one-package-at-a-time) after fetching both packages.
Use dX v0.16.0 or later for independent commits in different directories of one repository.
If `thin dx` selects an older compiler, set `DX` to the absolute path of the compatible launcher and check the selection again.

```bash
(
  set -eu
  export THIN_READ="$PWD"
  thin dx
  thin dx deps --workspace . --json
  thin test --locked --list --json --affected panels.test.dx
  thin test --locked --affected panels.test.dx
)
```

Check that the list includes the lock, all three manifests, the installed files and the one panel suite.
For a missing file, match the reported library and directory digest to `dx.lock`.

On macOS or a host without Node, check the installed files with `dx deps --workspace . --json` and run the known consumer with `dx test --workspace . panels.test.dx`.
This checks the named suite only.
To find other affected suites on Linux, pass the changed project module after `--affected` in the preview.
If the origin is offline and the installation is missing, [restore a reviewed export](../../../../docs/guide/package-updates.md#restore-from-another-project) with `dx fetch --locked --from DIR .`.

Check the `roots` values in `dx.lock` before assigning a [project with multiple nicknames](../../../../docs/guide/package-updates.md#save-a-trusted-starting-point).
The shipping example maps both `billing` and `preview` to one [installation](https://github.com/mirek/thin/issues/35) of `shipping`.
From the shop, compare `thin dx deps --workspace . --json` with `thin test --locked --list --json --affected quote.test.dx`.
Expect both nicknames in the graph and one copy of each installed path in the listing.

Check how the installed library declares each dependency.
A relative `path` selects a sibling at the same repository and commit.
An [explicit Git pin](https://github.com/mirek/thin/issues/38) can select another directory at a different commit when the root grants that pin.
Follow the importing library’s nickname to its target in `dx.lock` and compare the repository, commit and directory with the root pin.
Compare `thin test --locked --affected FILE` with `thin dx test --workspace . FILE` and check that the lock remains unchanged.
If an older thin rejects the shared installation or the explicit pin, verify the graph and run the suite directly before assigning work.

For a standalone assignment, set `THIN_READ` to the original consumer and review its staged `lib.dx`, `dx.lock` and entry points.
Preview the selection with `thin snapshot --locked --entry FILE --list --json`.
If a small snapshot fails at [Git rev-parse](https://github.com/mirek/thin/issues/45), try `git --no-lazy-fetch rev-parse --show-object-format` in the same checkout before raising limits.

For a [locked assignment](https://github.com/mirek/thin/blob/fe79af40a2a200d6f68fd24e2df4d3ea78f846ae15dc19a8bf9282bc46b819a6/docs/sessions.md#assign-a-project-with-installed-git-packages), keep `THIN_READ` on the original consumer and pass `--locked --entry FILE` to `thin assign prepare`.
Repeat `--entry` for each required consumer in both commands.
Compare the plan’s manifest and lock IDs with `git rev-parse :lib.dx :dx.lock`.
Check the rewritten manifest and `thin-deps/` in the [assigned copy](#check-the-assigned-copy) against the paths, sizes and object IDs in the preview.

After reviewing a proposal, run `thin assign test "$job" --turn N ID --destination --list --json` from the original project.
Check for affected tests outside the worker’s copy, then repeat with `--destination` alone after the proposal ID.
Keep [approval](https://github.com/mirek/thin/blob/fe79af40a2a200d6f68fd24e2df4d3ea78f846ae15dc19a8bf9282bc46b819a6/docs/edits.md#approve-a-locked-assignment) in the original checkout and apply changes only to existing project modules.

## Find callers of a standard module

By default thin treats `std/` imports as external.
Use [`--std-root`](https://github.com/mirek/thin/blob/main/docs/queries.md#find-callers-of-a-standard-module) to follow the standard sources present in a bounded copy.
Use `--loose-root tests` in the same command to resolve imports between loose modules under `tests/`.
Both options apply to discovery.
Run the selected suites with the dX installation that contains the intended standard library.

Use [`thin affected --test-plan`](https://github.com/mirek/thin/blob/main/docs/queries.md#print-a-test-plan-without-node) to check coverage and select suites in one scan with Node blocked.
Check `uncovered` before running any tests, even when the plan selects some suites.
The example uses `jq` to turn the ordered array into a [NUL-terminated list](../../../../docs/spec/tests.md#reading-test-paths) without putting every path on the command line.

This Bash example checks [lookup](../../../../std/lookup.dx) and [cli](../../../../std/cli.dx) against the committed loose suites directly under [tests](../../../../tests).
Keep `tests/` and `std/` side by side in the copy and set `THIN_READ` to their common parent.
Omitting `--loose-root tests` can [hide an indirect caller](https://github.com/mirek/thin/issues/34) even when a direct caller leaves `uncovered` empty.
Run it from the dX checkout with `thin` on your path.
Keep thin’s usual compiler selection for discovery and run the selected suites with `./dx`.
The archive omits untracked files, so check any new modules and suites separately.

```bash
(
  set -euCo pipefail
  git diff --quiet HEAD -- std tests
  job=$(mktemp -d "${TMPDIR:-/tmp}/dx-thin.XXXXXXXX")
  printf 'Review files in %s\n' "$job"
  export DX_CACHE_DIR="$job/cache"
  mkdir "$job/files"
  git archive HEAD -- std ':(glob)tests/*.dx' | tar -xf - -C "$job/files"
  export THIN_READ="$job/files" THIN_SCAN_MIB=5 THIN_SCAN_FILE_KIB=1024
  thin affected --test-plan --std-root std --loose-root tests std/lookup.dx std/cli.dx > "$job/plan"
  jq -ej 'select(.uncovered == []) | .tests[] | . + "\u0000"' "$job/plan" > "$job/suites"
  ./dx test --files0-from "$job/suites" | tee "$job/results"
  for expected in lookup lazy-defaults zoned; do
    grep -Fq "ok tests/$expected.test.dx " "$job/results"
  done
)
```

[Lookup](../../../../tests/lookup.test.dx) and [lazy defaults](../../../../tests/lazy-defaults.test.dx) import `std/lookup` directly.
[Zoned](../../../../tests/zoned.test.dx) reaches `std/cli` through [calendar-zone](../../../../tests/calendar-zone.dx).
With the same grant, `thin affected --std-root std --loose-root tests --json std/lookup.dx std/cli.dx` shows the distance and preceding import for each caller.
The affected list can put a direct caller ahead of an earlier filename.
For a comparison with full discovery, take each selected file’s results in the order printed by `thin affected` and keep every assertion in its original order.
Compare each complete listed name first because a literal title can end in `(100 cases)`.
For a [seeded test](../../dx/references/commands/tests.md#seeded-tests), expect the runner to append the requested count, such as `(1 case)` or `(100 cases)`.
Use `./dx select` to locate the declaration because `./dx test --list` points to the test body.
For a cross-check, compare the saved list byte for byte with `thin affected --std-root std --loose-root tests --tests --print0 std/lookup.dx std/cli.dx` under the same grant.
The source list omits imported CSV and JSON data.
Keep those inputs available when running the original tests.
Nested suites, other workspaces and callers outside the copy need separate checks.
Remove the printed directory after review.

For a standard module such as [WIT names](../../../../std/wit-id.dx), run `./dx select '(form import std/wit-id)' std tests tools compiler` to find the direct callers first.
For each additional loose directory, replace `tests` in both the archive pattern and `--loose-root`.
Use `THIN_SCAN_MIB=8` for the combined compiler and standard library sources.
Check that the result includes indirect callers such as [the library tests](../../../../compiler/library.test.dx) through [the manifest reader](../../../../std/manifest.dx).

### Check a module shared with a package

[The fixture reader](../../../../verify/integer/fixture.dx) has callers in both `verify` and [its nested package](../../../../verify/integer/lib.dx).
Use thin with [shared module discovery](https://github.com/mirek/thin/issues/43).
Keep `DX_COMPILER` unset for discovery and scope any compiler override to the `./dx test` command.
Run this in the checkout with the same tools as the [standard module example](#find-callers-of-a-standard-module).

```bash
(
  set -euCo pipefail
  git diff --quiet HEAD -- std verify wit/solver/0.1.0
  job=$(mktemp -d "${TMPDIR:-/tmp}/dx-thin.XXXXXXXX")
  printf 'Review files in %s\n' "$job"
  mkdir "$job/files"
  git archive HEAD -- std ':(glob)verify/*.dx' verify/integer wit/solver/0.1.0 | tar -xf - -C "$job/files"
  export DX_CACHE_DIR="$job/cache" THIN_READ="$job/files" THIN_SCAN_MIB=5 THIN_SCAN_FILE_KIB=1024
  thin affected --test-plan --std-root std --loose-root verify verify/integer/fixture.dx > "$job/plan"
  jq -ej 'select(.uncovered == [] and (.manifests | index("verify/integer/lib.dx"))
    and (.tests as $selected | (["verify/array-law.test.dx", "verify/bit-order.test.dx",
      "verify/integer/arithmetic.test.dx", "verify/integer/widening.test.dx"] - $selected) == [])) |
    .tests[] | . + "\u0000"' "$job/plan" > "$job/suites"
  ./dx test --files0-from "$job/suites" | tee "$job/results"
)
```

Check that the plan includes the package manifest, [arithmetic](../../../../verify/integer/arithmetic.test.dx), [widening](../../../../verify/integer/widening.test.dx), [array laws](../../../../verify/array-law.test.dx) and [bit order](../../../../verify/bit-order.test.dx).
Omitting `verify/integer/lib.dx` can drop both package suites even when `uncovered` is empty.
Check those four paths in the results.

If a shared import is ambiguous, compare the paths it resolves to from each root.
When checking each root separately, stop after `thin affected` because the `jq` check requires all four suites.
For a separate loose plan, replace `verify/integer` in the archive with `verify/integer/fixture.dx` in a fresh copy.
For a package plan, archive `std verify/integer wit/solver/0.1.0` and omit `--loose-root verify`.
Compare the union of the two plans with the combined selection.
Remove the printed directories after review.

## Check the assigned copy

Use the same import root, dX executable and file selection when preparing the assignment.
Review the model, fallback, request and tool limits, file list and actual bytes before starting it.
For checked work, run `THIN_CHECK=1 thin doctor --json` under the same read grant and require a `checker` entry with `ok` set to `true` in the `checks` array.
The default report can pass without testing the checker.
If a known good profile [fails to load](https://github.com/mirek/thin/issues/44), run `env -i "$(node -p process.execPath)" --version` to check that the Node executable can start in an empty environment.
After a compiler update, check an existing profile offline with `thin config profiles FILE.dx`.
A [type error without a location](https://github.com/mirek/thin/issues/56) can mean that the configuration still declares `(fn profiles ...)` privately.
Export the entry point with `export/fn` and verify the selected model and tools with `thin doctor --profile NAME --json`.
Run `thin assign check DIR` to type-check the selected sources.

Run `THIN_READ="$PWD" thin assign diff DIR --json` from the original selection root before reusing a plan.
Require a successful exit and `same` equal to `total`.
The comparison covers the original paths in the Git index.
For a locked assignment, count the selected project sources, `lib.dx` and `dx.lock` even when the worker copy has more files under `thin-deps/`.
Check unstaged edits, newly required imports and the current installation separately.

For a missing syntax example, query the relevant forms together under the same read grant.
For example, run `THIN_READ="$PWD" thin query --json '(help "struct")' '(help "new")' '(help "get")'` before a record assignment.
Check the name and example in each reply and compile the examples together with the selected dX command.
For a [derived JSON record](../../../../bench/payment.dx), include the derivation as well as the declaration.

A named skill must be a regular staged file at `.agents/skills/NAME/SKILL.md`.
This checkout links the skills directory.
For an isolated assignment that needs guidance, stage the [portable dX skill](../../../../plugins/dx-language/skills/dx/SKILL.md) as a regular file under the private root and select `--skill dx`.
Compare every copied source and the complete skill with the intended revision.
Linked references stay outside the selection.
Review any changes against the original checkout again before adoption.

## Check a regression before approval

For a proposal that changes both an implementation and a `*.test.dx` suite, use [thin’s test control](https://github.com/mirek/thin/blob/main/docs/edits.md#compare-a-test-on-two-revisions) on Linux.
Use the proposal ID from the checked receipt and the same `THIN_READ` and `THIN_STATE_DIR` as the proposal.
Check `thin dx` and inspect the diff before running the code.

```bash
thin review --json "$id"
thin test --proposal "$id" --control --list --json
thin test --proposal "$id" --control --json
```

Compare the original and proposed digests for each file with the sources you intend to test.
A [splice](../../dx/references/commands/rewrite.md#insert-sibling-forms) preserves whitespace inside the brackets, so a blank line can shift a reported assertion.
Check the paths in both plans because the imports can change.
The comparison runs the proposed suites against the original implementation and the revision.
Check the reported false assertions against the intended failure locations and run any uncovered callers separately.
For [the waiting period](../../../../compiler/pin-observation.test.dx), a test one nanosecond after the cutoff can pass on both implementations.
Testing the exact cutoff exposes a strict comparison that would delay acceptance.
A successful comparison can still miss a second mistake in the same file.

For a test-only change, an optimization that preserves behavior or a new API missing from the original, introduce a specific fault in a disposable copy and verify the expected failing test.
Keep approval separate from these checks.

## Measure a handoff

For a single ChatGPT request, set `THIN_TOOLS=off` and `THIN_MAX_REQUESTS=1`.
A named profile can select native tools even with `THIN_TOOLS=off`.
Use a profile that disables tools or select the provider and model directly.
Verify that `thin doctor --json` reports `provider.tools` as `off` in the exact worker environment.
The [output token and cost limits](https://github.com/mirek/thin/blob/main/docs/sessions.md#limits-and-failure-handling) apply only to the HTTP provider.
If [the provider check fails while the budget check passes](https://github.com/mirek/thin/issues/53), compare `thin doctor --json` with and without `THIN_MAX_OUTPUT_TOKENS` and `THIN_MAX_COST_USD` before changing credentials.

If you need a retrospective for a single turn, give `thin ask` a session name and keep its private state directory through review.
A standalone event stream lacks the journal that `thin retro` reads.
Run `thin doctor --json` with the worker’s environment and inspect the `state` and `flock` checks before choosing a name.
A profile with tools off can pass the overall check without `flock`.
After a lock failure, restore locking and check whether a journal or request exists before retrying.
Current thin locks the journal before [reserving its name](https://github.com/mirek/thin/issues/36).
Older builds can leave an empty journal that requires a fresh name.

For [thin timing](https://github.com/mirek/thin/blob/main/docs/sessions.md#measure-time-to-a-checked-proposal), give each comparison its own private directory outside the source grant.
Before preparing the jobs, run `samples=$(mktemp -d "${TMPDIR:-/tmp}/thin-time.XXXXXXXX")` with an absolute temporary root and export `THIN_TIMING_DIR="$samples"`.
Keep state, receipts and logs outside that directory.
An unrelated file can prevent timing publication after the test succeeds.
If that happens, check the test result and record the duration as unknown.
Once the jobs have finished, run `thin retro --json --timing --samples "$samples" --job "$first" --job "$second"` before cleaning up.
Omit `--samples "$samples"` to measure only the events in the selected journals.
Unset `THIN_TIMING_DIR` when the comparison ends.

Check the sample counts for the first successful result, first checked proposal and end of turn.
A turn can end without a successful tool call.
The local samples cover commands such as `assign check` and `test --proposal` and carry no session IDs.
Report failed commands alongside the successful timings and record the time spent reading and correcting the work separately.

## Check the result

Inspect the answer, summary and actual diff even when the worker reports success.
For a table of boundary tests, give a tools-off worker one compiling helper call and the expected result for each input.
Compare every returned row with the table before counting the tests as accepted.
For a rejected graph, check the diagnostic and include a passing variant with one edge changed.
If two constraints fail together, isolate each cause before accepting the worker’s explanation.
For a language counterexample with tools off, give the worker a small example that already passes `dx check`.
For binding questions, use `dx bindings FILE` to confirm which names the operation reads before relying on the proposed failure.
For a tools-off implementation, show the exact parameter types and a legal helper name, such as `(fn is-dash [(c i32/T)] bool/T (= c 45))`.
For a parser that returns variants, show a local binding with an explicit enum name and use `text/=` for words.
A constructor that infers its type in the return position may lack that context in a `let` binding.
For a batch reporter, specify the `unit/T` callback required by `array/for-each` and collect warning status separately.
Put a clean entry after a warning and compare every emitted record with independent checks.
A short-circuiting predicate can return the expected status while dropping the last report.
Check the unedited form in a disposable copy with its declarations in scope before making any repairs.
If the reader reports an unclosed form, inspect `dx fix --edits FILE` and the full `dx fix FILE` preview before requesting another turn.
Review the repaired diff and verify the behavior, including the failing test under a deliberate mutation.
Distinguish an accepted edit with a local repair from an unchanged answer.
Read the report with `THIN_STATE_DIR="$job/state" thin report --trace --json "$session"` using the assignment directory and its session name.
For one named session, use `thin retro --json --state "$job/state" "$session"` and compare its request and tool counts with the report.
To compare two finished assignments, pass their directories to [`thin retro --json --job "$first" --job "$second"`](https://github.com/mirek/thin/blob/main/docs/sessions.md#review-a-group-of-workers).
This local command combines their counters without another model call.
Track accepted findings, accepted edits and review time separately.
For [work per accepted item](https://github.com/mirek/thin/blob/main/docs/sessions.md#measure-work-per-accepted-item), choose one unit such as a verified test and include rejected attempts in the same selection.
For one saved session, use `thin retro --json --accepted "$count" --state "$state" "$session"` with your reviewed count.
Use zero if nothing passed review and treat null rates as unknown.
A missing cost or token report on any request leaves the corresponding average unknown.
To check [usage coverage](https://github.com/mirek/thin/blob/main/docs/sessions.md#check-usage-coverage) and tool errors before reading traces, run `thin retro --json --accepted "$count" --errors --coverage --timing --state "$state" "$session"`.
For each entry in `coverage`, compare `tokenTurns` and `costTurns` with `turns` first.
Then compare `tokenReports` and `costReports` with `requests` because one final answer can report usage for several requests.
The `operationErrors` array lists only operations with failures and counts all their attempts, including calls outside the trace window.
For repeated turns, check `work.context.reported` against `work.requests` and compare `outcome.contextUnitsPerItem` at fixed model, tools and acceptance criteria.
That rate counts UTF-16 units of serialized messages each time they are sent, including repeated history.
Measure review effort separately and leave quota savings unknown without comparable billing data.
A checked proposal can still fail review and a read-only finding can pass without a proposal.

A `thin query` can succeed when its task failed or timed out.
For a required test task, check `job.state` for `passed`, `job.code` for zero and the output handle for the expected names and totals.
A failed `thin test --affected` includes dX’s final counts when available.
If the counts are missing, check for a timeout or an incomplete run before comparing the selected suites by filename.
Investigate uncovered files separately.
A standalone helper can have callers outside the import graph.

Before reviewing a standard module, check that `THIN_READ="$PWD" THIN_CHECK=1 thin query --json '(page (api "std/array" "sorted"))'` returns a row with the expected name and signature on the selected compiler.
A query can return [a checker error](https://github.com/mirek/thin/issues/24) as data with exit status zero.
If the query fails, inspect the `checker` result from `THIN_CHECK=1 thin doctor` under the same read grant.
When the checker is unavailable, use `thin dx help std/array sorted` for thin’s installation or `./dx help std/array sorted` for this checkout.

## Compare standard interfaces

To find a member across modules, ask for the matching rows in [one catalog read](https://github.com/mirek/thin/issues/32).

```bash
THIN_READ="$PWD" THIN_CHECK=1 thin query --json '(page (column (api "std" "length") "module"))'
```

Check for `std/array`, `std/immutable-array`, `std/list` and `std/vector`.
For a complete interface, save the module’s API once and read its pages in the same `thin query --json` invocation.
Inline pages can report `next`, but pages read by handle omit it, so check the row total against the original `count`.
For example, [`std/wasm`](../../../../std/wasm.dx) needs more than one page even at the limit of 100 rows.

Compare each module’s ordered names and signatures with [structured help](../../dx/references/commands/scripts.md) from the same installation.
In the commands below, set `DX` to the absolute launcher path reported by `thin dx`.

```bash
"$DX" help --sexp std | "$DX" select --forms '(nth (form member) 1)' -
"$DX" help --sexp std | "$DX" select --forms '(nth (form member) 2)' -
```

The first command lists the qualified names and the second lists their signatures.
Use `std/glob` in place of `std` to check just that module.
This keeps the `builtin` form for operations such as `text/format` and skips examples in documentation.
Check changes of declaration kind even when a name stays the same.
For example, changing `glob/T` from `struct/opaque` to `enum/opaque` required [testing both directions of a Wasm upgrade](../../../../verify/abi.md#opaque-records-across-upgrades).

# Test feedback and runtime coverage

[Benchmarks](README.md) · [Documentation](../docs/index.md) · [Glossary](../docs/glossary.md)

## Focused ARM64 checks

To reproduce a failing portable command group on its native host, use the [manual command workflow](../.github/workflows/command-checks.yml).
Choose `macOS` for Apple Silicon with the system Bash or `Linux` for the native Ubuntu ARM64 runner.
Supply group names from `tests/commands.sh --list` separated by spaces.

```sh
gh workflow run command-checks.yml --ref main -f platform=macOS -f groups=project-rename
```

The workflow builds the checkout command using the pinned seed.
Add `-F private_tools=true` to [test the installer](../tests/install-tools.sh) with a temporary toolchain before running the selected groups.
It downloads the pinned host archives once and exercises private installation, offline upgrades and repairs.
The installer and command groups share the same compiler.

```sh
gh workflow run command-checks.yml --ref main -f platform=Linux -f groups='offline-help completion' -F private_tools=true
```

Use the [release workflow](../docs/spec/self-checks.md#release-checks) to check the exact Linux-built archive on all three native hosts.

## Installed test workers

Run [`bench/portable-tests.sh release`](portable-tests.sh) with the four [release files](../docs/spec/organization.md#publishing-a-milestone) in `release/`.
The benchmark verifies both checksums and the compiler in the archive before extracting a private copy.
It times twelve library suites with one worker and then with up to three workers.
Each setting starts with a separate empty dX and Wasmtime cache and repeats the same request.
The comparison checks every output byte across the four runs and matches the test names against a separate listing.

The [manual release workflow](../docs/spec/self-checks.md#release-checks) runs the same archive on Linux amd64, Linux ARM64 and Apple Silicon macOS.
Compare the SHA-256 of `1-cold` across the logs before comparing elapsed times.
Each time describes a single invocation and excludes runner assignment, setup and package extraction.
Use repeated runs on an idle machine to estimate a speedup.

### Previewing tests after a change

The [input selector](../docs/spec/tests.md#selecting-tests-by-input) found 82 of 968 tests across 15 of 95 suites for a change to `listbox.dx`.
This included consumers in the GUI and terminal packages.
The first preview saved 15 complete test tables and 80 input graphs.
A second preview could rule out the same 80 suites without checking their bodies.
The next complete listing checked them all.

Each time is a median over seven runs per build on Linux amd64 with a Ryzen 9 7950X3D, 32 logical CPUs and Wasmtime 48.0.11.
The builds alternated order and used separate empty dX caches for each four-command sequence.
The system Wasmtime cache was shared.

| Request | [First selector](https://github.com/dialect-x/dx/commit/21503c6f610436ccbf699b446b74b368e18605ef0bf95040eeea489d2aeea0b2) | With saved input graphs |
|---|---:|---:|
| First preview | 744 ms | 743 ms |
| Repeat preview | 392 ms | 60 ms |
| List every test | 446 ms | 430 ms |
| Preview after full discovery | 61 ms | 61 ms |

To repeat one sequence, set `PKG` to a local [package collection](https://github.com/dialect-x/pkg) checkout with the revision below.
Put the installed build first on `PATH` and run this block in Bash.
The extracted tree has no Git metadata.
The comparisons select the known caller suites from ordinary discovery and include every name and position in order.

```bash
set -euCo pipefail
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-test-preview.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
git -C "$PKG" archive 376cbc62d3eed2f60decc7684f82dc9a4b10edda4082ae2bda26f694da353e0a | tar -xf - -C "$work"
cd -P "$work"
export DX_CACHE_DIR="$PWD/.cache"
preview() {
  dx test --workspace . --list --affected stable/ui/components/listbox.dx stable incubator
}
time preview > first
time preview > again
time dx test --workspace . --list stable incubator > all
time preview > after
grep -E '^(stable/ui/components/(grid|listbox|window)|stable/ui/gui/(canvas-control|command-control|grid-control|host|layout|listbox-control|navigation|scene-control|slider-control|view)|incubator/ui/tui/(disclosure|inspector))\.test\.dx:' all > expected
cmp first expected
cmp again expected
cmp after expected
wc -l first all
```

### Previewing a Git working tree

An edit to `stable/ui/components/listbox.dx` in [the package collection](https://github.com/dialect-x/pkg/tree/4d60223c18b58646a2bb51643f9e5d91e611ad2e9f18b6b0b17c368d21675439) selected 89 tests in 15 suites.
All 89 passed.
The [Git selector](../docs/spec/tests.md#testing-a-git-working-tree) and an explicit input produced identical test locations and reasons.
A separate listing of the 15 named suites with an empty cache also matched.

Use a clean disposable checkout of that revision and add a comment to `stable/ui/components/listbox.dx`.
Point `DX_CACHE_DIR` at an empty directory outside the checkout.
With the installed tools and no optional native hosts, run the first command once and then alternate the two previews seven times.

```sh
dx test --workspace . --list --changed --explain stable incubator
dx test --workspace . --list --affected stable/ui/components/listbox.dx --explain stable incubator
```

On the same Linux amd64 machine the first Git preview took 991 ms.
The median repeat took 73 ms with Git and 58 ms with the explicit path.
The [directory walker](../tools/test-files.dx) converts the two NUL-delimited Git lists into test inputs in one pass through the launcher.
With 10,000 unrelated untracked files and one new test in a five-library workspace, the median preview fell from 316 ms with a shell loop to 52 ms with the dX reader.
With just the new test it went from 35 to 39 ms.

### Running tests while editing

A [watched selection](../docs/spec/tests.md#watching-a-project) reads the current bytes even when the file length and modification time are unchanged.
On Linux amd64 with the same CPU and Wasmtime version the installed observer took a median of 0.25 ms to rescan the offline catalog and 1.0 ms to rescan `compiler/` over twelve repetitions.
These times cover the observation itself, including the request and reply.
They exclude the wait between observations and execution of the tests.

For an end-to-end measurement, use an empty directory containing `value.dx` and `value.test.dx`.
Export `(export/fn number [] i32/T 1)` from the first file.
Import `value` in the second and add `(test "one" (= (value/number) 1))`.
Run `dx test --watch` with the installed Linux amd64 test host.
As soon as the watcher reports readiness, replace the first file by atomic rename, alternating the return value between 2 and 1.
Time each replacement through the next readiness message and check the alternating failure and success counts.

Across ten replacements the median fell from 413 ms with a fixed 250 ms wait to 160 ms with an immediate scan after each run.
The latter measures a save at the end of a run.
A save after a long pause can wait up to another polling interval before the next scan begins.

### Following a library edit in Outline

In a clean copy of the [applications](https://github.com/dialect-x/app/tree/7e9c989cc44df70a9dcd16eeba7eb9bcb762f9cf07580e1e247b731ff86d4cfb), default discovery found 118 tests.
[Inline discovery](../docs/spec/tests.md#discovering-inline-tests) added 19 tests from seven ordinary source files, including the marked example in `app/json-field.dx`.
All 137 passed.
After ten separate edits to sources or manifests, the Git selection agreed with fresh v0.43.0 runs using explicit suite names and `--affected FILE`.
The comparisons covered test locations, input reasons and execution results.

Use the installed Linux amd64 test host and start each command separately from the application root.

```sh
dx test --workspace . --inline --watch app/outline
dx test --workspace . --inline --watch --changed --explain app/outline
```

For the second command, add a comment to `app/outline/api.dx` so that the Git selection includes its six tests after every repair.
After each readiness message replace `vendor/documentation/declaration.dx` by atomic rename.
Change `(line (+ 1 (location/offset cursor at)))` to add 2 and then restore it.
Check for four failures on each change and six passes on each repair.
Measure from staging the new bytes through the next readiness message.

Over ten pairs of edits on the same machine, the median times were 208 ms to report the failures and 213 ms to report a repair.
With Git selection they were 224 ms and 222 ms.
Restoring both files left the Git selection empty.

### Portable test batches

Use `./dx test tests/random.test.dx` for a small suite dominated by repeated seeds.
Use `./dx test tests/selector.test.dx` to include a larger table with both ordinary and generated cases.
Use `./dx test compiler/program.test.dx` to measure a large table of ordinary tests.
Run each command in a checkout without the native test host and compare the [portable runner](../docs/spec/tests.md) with a matching compiler on both sides.
Give each checkout a private `HOME`, `XDG_CACHE_HOME` and `DX_CACHE_DIR`.
After warming each command once, alternate the order of timed runs and compare the complete output before reporting medians.

To time the Apple Silicon checkout step, start with the [pinned seed](../tools/seed.txt) in each tree and run `PATH="/bin:$PATH" /bin/bash tests/checkout-portable.sh --test --jobs 3`.
The [script](../tests/checkout-portable.sh) blocks Node and creates a fresh dX cache on every run.
On an M1 with Wasmtime 48.0.11, [grouping small suites](../docs/spec/tests.md) cut the median from 52.15 s to 42.56 s over three alternating pairs with warm engine caches.
Both versions produced identical reports for all 6,253 tests.

### ARM64 Linux under QEMU

The [portable development rehearsal](https://github.com/dialect-x/dx/actions/runs/52020873904) at `b9346266` built one tool archive for all four machines.
The local Linux host used a Ryzen 9 7950X3D.
QEMU 10.2.1 ran Ubuntu 24.04 ARM64 with four virtual CPUs, 4 GiB of memory and software translation on that host.
All 16 invocations passed the same 307 tests with Wasmtime 48.0.11 and produced identical output.

| Workers | Cache | Local Linux amd64 | QEMU Linux ARM64 | [Hosted Linux amd64](https://github.com/dialect-x/dx/actions/runs/52020873904/job/160845602106) | [Hosted macOS ARM64](https://github.com/dialect-x/dx/actions/runs/52020873904/job/160845601865) |
|---:|---|---:|---:|---:|---:|
| 1 | Cold | 7.293 s | 99.721 s | 11.675 s | 16.003 s |
| 1 | Warm | 2.784 s | 54.184 s | 4.365 s | 11.116 s |
| 3 | Cold | 6.282 s | 94.259 s | 17.648 s | 14.255 s |
| 3 | Warm | 1.472 s | 28.334 s | 2.508 s | 6.654 s |

With three workers the guest took 6.6 times as long as the Mac on a cold start and 4.3 times as long on the repeat.
These samples exclude VM startup and measure different machines as well as different operating systems.

### Full test discovery

At the [v0.14.0 candidate](https://github.com/dialect-x/dx/actions/runs/52027063657) (`5e402c1d`), the installed command ran `dx test --jobs 3` on a pristine copy of the repository with Node blocked.
The final tag points to the same commit and shipped the same archive.
All four cold runs passed 6,145 tests across 395 files and printed byte-identical results.
Other builds ran on the host during both trials.

| Guest load on the host | Native Linux amd64 | ARM64 Linux guest | Guest to native ratio |
|---|---:|---:|---:|
| Another VM active for part of the run | 69.839 s | 1,832.041 s | 26.2× |
| One VM throughout | 67.954 s | 1,887.045 s | 27.8× |

The native Mac took [341 seconds for the candidate](https://github.com/dialect-x/dx/actions/runs/52027063657/job/160865381228) and [354 seconds for the final tag](https://github.com/dialect-x/dx/actions/runs/52029486916/job/160878648334) for the corresponding checkout test step.
Its launcher and cache setup differ from the installed command.
Both guest runs took longer than the 30 minutes allowed for the entire Mac job.
Use the [native Linux ARM64 job](../docs/spec/self-checks.md#release-checks) for new measurements.
Keep the [native macOS checks](../docs/spec/self-checks.md#release-checks) for Apple's Bash, system utilities and filesystem.

Another trial used the archive from the [development rehearsal at `73748453`](https://github.com/dialect-x/dx/actions/runs/52056072786) with the guest clock set to the host time.
The installed archive ran 6,168 tests across 395 files in 153.626 seconds on Linux amd64 and 2,214.713 seconds under QEMU.
Both runs used three workers and printed byte-identical results while other builds shared the host.
The [Apple Silicon job](https://github.com/dialect-x/dx/actions/runs/52056072786/job/160959169631) waited two seconds for a runner, ran the same checkout suites in 341 seconds and finished in 1,027 seconds.

To repeat the release measurement on either Linux system, install [v0.14.0](https://github.com/dialect-x/dx/releases/tag/v0.14.0) on `PATH` and start in a clean source tree for the same tag with Node absent.
The guest used `qemu-system-aarch64` with `-machine virt,gic-version=3 -accel tcg,thread=multi -cpu max -smp 4 -m 4096` and `RAYON_NUM_THREADS=4`.
Run the following commands in Bash and check for 6,145 passes and SHA-256 `762bf2c46ee85f211588edc50db48a687f61971f80cb9e0ec88d3cc6f86079b0` before comparing times.

```sh
(
  set -eu
  command_path=$(type -P dx)
  temp=$(mktemp -d)
  printf 'Caches and test output in %s\n' "$temp"
  unset DX_COMPILER
  export HOME="$temp" XDG_CACHE_HOME="$temp/.cache" DX_CACHE_DIR="$temp/dx"
  time "$command_path" test --jobs 3 > "$temp/results"
  tail -n 1 "$temp/results"
  sha256sum "$temp/results"
)
```

### First evaluator reply

With the [development archive at `90f54094`](https://github.com/dialect-x/dx/actions/runs/52052838957), the [installed session checks](../tests/portable-check.sh) timed out twice in the ARM64 Linux guest.
Both attempts waited 15 seconds for the first reply to `21` followed by a carriage return.
The native Linux control passed both times.

A fresh VM used the same [QEMU settings](#arm64-linux-under-qemu) and let the first evaluator request finish.
Each evaluator process had a new dX cache and shared the Wasmtime cache with the next process.
The unchanged suite then passed, including recovery after a worker closed its input.

| Operation | Native Linux amd64 | QEMU Linux ARM64 |
|---|---:|---:|
| First reply with an empty engine cache | 2.267 s | 26.717 s |
| First reply in a second process | 0.053 s | 0.858 s |
| Complete session suite after both replies | 4.122 s | 49.636 s |

The guest kernel initially reported a date in January 1970.
Set the guest clock at boot before testing cache reuse because the [launcher](../dx) rejects check records older than an imported source file.
With the guest clock set to the host time the cold suite still missed its deadline and the warm retry passed.
In a fresh VM the first reply took 20.118 s and the second took 0.849 s.
The full session suite then passed in 52.435 s.

To reproduce this comparison, start from a clean checkout of [`90f54094`](https://github.com/dialect-x/dx/commit/90f540943dab6d27e6def8d46c8809fdebc222c21a6664e43ae680c25b0c1a43) and leave `DX_COMPILER` unset.
On Linux amd64 run `tools/seed.sh` and `tools/release.sh "$(node tools/local-compiler.mjs)" release`.
The SHA-256 of `release/dx-tools.tar.gz` was `3a8d96d65bbab54a18ae0b7dac16d1724e57e46c27c71b013cfcdddfab6f3dd4`.
Extract the archive on each machine and set `tools` to the absolute path of the extracted `dx-tools` directory.

1. Start with empty `HOME`, `XDG_CACHE_HOME` and `DX_CACHE_DIR` directories.
   Run `bash tests/portable-check.sh "$tools"` twice.
2. Start again with empty caches.
   Launch `"$tools/dx" eval --stdio` with the [request and reply pipes](../tests/portable-check.sh).
   Time the interval from `printf '21\r'` to the first complete JSON line, keeping stdin open until the reply arrives.
   Allow up to 180 seconds for this measurement and check that the result is `21` of type `i32/T`.
3. Close stdin and wait for the evaluator to exit.
   Repeat the measurement with a new `DX_CACHE_DIR` and the same `XDG_CACHE_HOME`.
   Run `bash tests/portable-check.sh "$tools"` again with its original 15-second deadline.

## Runner availability

Of 43 Apple Silicon job attempts for releases and candidates from v0.4.0 through v0.14.0, 13 waited 900 to 901 seconds without acquiring a runner.
Six failed after starting, 21 passed and three were skipped.
The median wait among the 27 attempts that received a runner was 302 seconds.
The [first v0.14.0 attempt](https://github.com/dialect-x/dx/actions/runs/52029486916/job/160873250544) waited 900 seconds without a runner.
The [retry on the same commit](https://github.com/dialect-x/dx/actions/runs/52029486916/job/160878648334) waited 304 seconds and passed in 875 seconds.

Check the job ID at the end of the GitHub job URL.
Inspect runner assignment, steps and annotations with the GitHub CLI.

```sh
job=160772345142
gh api "repos/dialect-x/dx/actions/jobs/$job" \
  --jq '[.status, .conclusion, .created_at, .started_at, .completed_at, .runner_name, (.steps | length)] | @tsv'
gh api "repos/dialect-x/dx/check-runs/$job/annotations" --jq '.[].message'
```

The [cancelled job](https://github.com/dialect-x/dx/actions/runs/51997983699/job/160772345142) had no runner name and zero steps.
GitHub confirmed that a runner never acquired it.
Its creation and start times were identical, so the 901 seconds until cancellation were all waiting time.
Follow the [release checklist](../docs/spec/organization.md#publishing-a-milestone) to retry that job on the same commit.

The [successful job](https://github.com/dialect-x/dx/actions/runs/52025154702/job/160859322736) carried the same general capacity warning.
It waited two seconds for a runner and ran for 815 seconds, including 325 seconds for 6,145 checkout tests.
When steps have run, inspect their results and durations before changing a test timeout.
For example, [one rehearsal](https://github.com/dialect-x/dx/actions/runs/52052838957/job/160948742418) passed all 6,168 checkout tests and then failed because the Mac lacked GNU `timeout`.
The [native reader](../tests/component-string.c) now sets its own alarm before reading stdin.
The [next rehearsal](https://github.com/dialect-x/dx/actions/runs/52056072786/job/160959169631) passed all nine native groups in 26.57 seconds.

When comparing retries, include every attempt and check the job times before adding up the waits.

```sh
run=52262111498
gh api "repos/dialect-x/dx/actions/runs/$run/jobs?filter=all&per_page=100" --paginate \
  --jq '.jobs[] | select(.name == "apple-silicon") | [.run_attempt, .id, .created_at, .started_at, .completed_at, (.steps | length), .conclusion] | @tsv'
```

Retrying failed jobs can carry a successful job forward under a new ID.
For [v0.17.0](https://github.com/dialect-x/dx/actions/runs/52262111498), jobs `161619459703` and `161632399780` have the same start and finish times.
The second record was created 14 seconds after the job finished.
Count that execution once.
The two v0.14.0 attempts above have different times and count separately.

### Cold starts in checkout sessions

The [Linux command job for v0.17.0](https://github.com/dialect-x/dx/actions/runs/52262111498/job/161619459789) missed the first reply to an unsaved import in [checkout-session](../tests/commands/checkout-session.sh).
To reproduce the timing on Linux amd64, start four copies of this group together with the same two logical CPUs, an empty Wasmtime cache and a separate temporary directory per copy.
Use a trusted compiler and trace each copy with Bash 5, `PS4='+$EPOCHREALTIME '` and `BASH_XTRACEFD` pointing to a private log.
Time each [read](../tests/commands/query-fixture.sh) through the following print of the reply.

At `d6220859` all four copies missed the 20-second limit.
Allowing 60 seconds for the first request in each session produced all 260 expected replies.
The initial launch and the switch to a different compiler took 22.3 to 25.1 seconds each.
All 240 requests after startup finished within 0.12 seconds and still have a 20-second limit.

## Test runner feedback

Run `bench/test-runner.sh 3` on Linux amd64 with a trusted seed at `lib/dx.wasm` and a native build host.
The script builds a test host in the copy with the [Wasmtime C API SDK](../docs/guide/installation.md).
The benchmark copies the sources into a temporary directory and checks that the copy includes the same test files as the checkout.
It builds once and alternates the order of one and twelve workers by default.
Append distinct worker counts to compare other configurations, for example `bench/test-runner.sh 3 4 8 12 16`.
Use an odd sample count and keep other compiler jobs idle during the run.
The benchmark changes a diagnostic in the checker to force a compiler rebuild and invalidate the test cache.
It then runs the same suite unchanged and after appending a comment to `tests/argument.test.dx`.
The [driver](test-runner.dx) checks the success count against the named tests and compares each complete output byte for byte with the first run.
Before reporting times, the script checks that the compiler cache contains a distinct binary for the baseline and each diagnostic edit.

The child processes use a private home directory and private dX and Wasmtime caches.
This keeps an earlier run of the same edit from precompiling the measured compiler.
The unchanged and test-edit phases reuse the engine code from their compiler-edit phase.

### Resident test tables

On Linux amd64 with the [Wasmtime C SDK](../docs/guide/scripts.md#native-build-tools), compare [test sessions](../docs/spec/tests.md#resident-test-execution) with different numbers of cheap tests.

```sh
tools/build-host.sh
tools/test-host.sh --refresh
bench/test-session.sh 128
bench/test-session.sh 512
bench/test-session.sh 2048
bench/test-session.sh 2048 results
```

The [driver](test-session.dx) generates 1 to 4,096 tests in a temporary suite.
Each test increments the same mutable global and passes only if it sees one.
Reusing an instance for two tests would fail the second test.
The default `test` request checks the complete output, exit status and empty error stream.
Use `results` to include each label, source position and outcome in the comparison.

The JSON field `first_ms` includes starting the session, compiling the suite and reading the first reply.
The `warm` field gives the next fifteen round trips in milliseconds and their median.
The driver verifies each reply outside the timed interval and writes a report only after all sixteen match.
Alternate [compiler revisions](README.md#compare-two-revisions) with the same host and request.
Compare with real suites as well because checking a program or running an expensive test can dominate the cost of instantiation.

## Full runtime suite

Run `tests/run-wasm.sh` for the command, filesystem, runtime and ABI checks.
For rapid emitter feedback, use `tests/run-wasm.sh --runtime --adapter ADAPTER.wasm` with a current build of `compiler/adapter.dx`.
The adapter shares one Wasm instance and standard library across fixtures.
The full suite also covers private source trees and fresh compiler processes.

## Focused runtime checks

Use `tests/run-wasm.sh --list` to find a group.
Measure an individual group separately from the full suite because the runner overlaps CLI fixtures and runtime checks.

## CLI file fixtures

Use `tests/run-wasm.sh cli-diagnostics` for name, trait, call, pattern and type alias diagnostics.
Run `tests/run-wasm.sh --compiler dx.wasm cli-diagnostics` to check the same cases with a standalone compiler.
Add `cli-imports` or `cli-recovery-pipeline` to exercise more of the CLI with the same build.
Each fixture uses a private scratch directory and the same read-only compiler snapshot.
The [import checker](../tests/wasm/cli-imports/check.dx) runs compiled projects through Wasmtime.
Use `tests/run-wasm.sh cli-imports cli-diagnostics` to check project loading and all four diagnostic families without Node.
If a fixture fails, the runner waits for the others before returning a nonzero status.

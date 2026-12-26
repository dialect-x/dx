# Test feedback and runtime coverage

[Benchmarks](README.md) · [Documentation](../docs/index.md) · [Glossary](../docs/glossary.md)

## Installed test workers

Run [`bench/portable-tests.sh release`](portable-tests.sh) with the four [release files](../docs/spec/organization.md#publishing-a-milestone) in `release/`.
The benchmark verifies both checksums and the compiler in the archive before extracting a private copy.
It times twelve library suites with one worker and then with up to three workers.
Each setting starts with a separate empty dX and Wasmtime cache and repeats the same request.
The comparison checks every output byte across the four runs and matches the test names against a separate listing.

The [manual release workflow](../docs/spec/self-checks.md#release-checks) runs the same archive on Linux amd64 and Apple Silicon macOS.
Compare the SHA-256 of `1-cold` in both logs before comparing elapsed times.
Each time describes a single invocation and excludes runner assignment, setup and package extraction.
Use repeated runs on an idle machine to estimate a speedup.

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

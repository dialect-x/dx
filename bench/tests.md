# Test feedback and runtime coverage

[Benchmarks](README.md) · [Documentation](../docs/index.md) · [Glossary](../docs/glossary.md)

## Test runner feedback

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
Add `cli-imports` or `cli-recovery` to exercise more of the CLI with the same build.
Each fixture runs in a separate Node process with a private scratch directory and the same read-only compiler snapshot.
If a fixture fails, the runner waits for the others before returning a nonzero status.

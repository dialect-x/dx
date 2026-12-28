# Repeated builds and dependency edits

[Benchmarks](README.md) · [Documentation](../docs/index.md) · [Glossary](../docs/glossary.md)

## Editing one imported function

Run `bench/edit-command.sh` on Linux amd64 to compare the launcher with and without a saved command record.
Set `DX_COMPILER` to use a particular command or let the driver build one from the checkout.
The command imports a chain of 64 source files and prints its result through `std/cli`.
The leaf returns an i32 literal.
Each edit changes only that literal.
The driver primes [the launcher cache](../docs/spec/commands.md) before each edit and verifies the saved Wasm against the command output.
For `fresh` it removes the command and its input record before starting the timer.
For `incremental` it leaves the prior revision in place so the launcher has to detect the change.
This measures a one-shot build with a stale record and makes no assumption about reuse of individual functions.
The edited Wasm must differ from the priming build and match the other mode byte for byte.
The driver alternates order and reports ten samples per mode after two warmup pairs.

## Structured text and dependency edits

Run `bench/payment.sh` with Wasmtime and a warm compiler cache.
The [dX driver](payment-build.dx) uses `DX_COMPILER` when set and builds the checkout command otherwise.
The [payment module](payment.dx) reads 512 payments from 22,861 bytes of UTF-8 JSON.
It decodes typed records and totals qualifying payments for Zürich while skipping unpaid items and other cities.
The driver computes the expected answer independently and checks invalid UTF-8, truncated JSON, a type error and an out-of-bounds length.

Each revision changes the [minimum](payment-rule.dx) in a temporary copy of an imported file.
The driver alternates build order and compares every output byte before running it.
Build medians cover seven edits after two warmups.
The first resident build is reported separately and includes process launch.
Every revision starts a fresh Wasmtime process with its compilation cache disabled.
Startup runs from the launch request to the [call driver](payment-call.dx) signaling readiness before it loads the fixture.
It includes process launch, compilation and instantiation of both modules, so it cannot be compared directly with the earlier in-memory Node startup measurements.
The first call includes the initial execution of the decoder.
Warm results use the median of the last eleven calls per revision.
Each call copies bytes from linear memory, decodes UTF-8, parses JSON and traverses the batch.

### Earlier payment measurements

On one logical CPU of an i9-9980HK with Node 26.15.0, sharing the host process with compiler selection reduced median fresh builds from 229.7 ms to 196.7 ms.
Resident builds took 69.1 ms and 69.3 ms respectively.
The resulting 13,140-byte module took 0.39 ms to instantiate including compilation and 0.97 ms per warm call.
These are local observations and carry no timing threshold.

## Packages in one Git repository

The [registry fixture](registry.dx) creates 4,096 independent packages in 64 groups.
Each has a manifest, a module, a README and an unused CSV file.
Four projects select 1, 8, 32 and 96 scattered directories at one commit.
The [listing check](../docs/spec/dependencies.md#discovering-packages) verifies every name, directory, source root, exposure and target list in order.

Run this example from a checkout with the current compiler.
Use a private temporary directory on a filesystem with enough space for 16,384 files.

```sh
(
  set -euCo pipefail
  work=$(mktemp -d "${TMPDIR:-/tmp}/dx-registry-XXXXXXXX")
  work=$(cd -P -- "$work" && pwd)
  trap 'rm -rf -- "$work"' EXIT
  export DX_CACHE_DIR="$work/cache"
  ./dx run --write-dir "$work" bench/registry.dx create
  repo=$work/registry
  ./dx deps --json --registry "$repo" | ./dx run bench/registry.dx verify
  git -C "$repo" init --quiet --template=
  git -C "$repo" add .
  git -C "$repo" -c user.name=Benchmark -c user.email=benchmark@example.invalid \
    -c core.hooksPath=/dev/null -c commit.gpgsign=false commit -qm Registry
  revision=$(git -C "$repo" rev-parse HEAD)
  ./dx run --write-dir "$work" bench/registry.dx clients "$revision"
  for size in 1 8 32 96; do
    client="$work/client-$size"
    ./dx fetch "$client" > "$work/$size.pins"
    test "$(wc -l < "$work/$size.pins")" -eq "$size"
    cp "$client/dx.lock" "$work/$size.lock"
    time ./dx fetch --locked "$client" | cmp - "$work/$size.pins"
    cmp "$client/dx.lock" "$work/$size.lock"
    ./dx deps --json "$client" > "$work/$size.graph"
  done
)
```

The timed command includes Git transfer from a local origin and verification of existing snapshots.
When comparing revisions, generate one origin and give both compilers copies of the same clients with separate caches.
Alternate their execution order, warm each compiler before sampling and keep compiler builds and test suites out of the timed runs.
Compare the lockfiles, graph reports and snapshot files byte for byte.
For a smaller regression check, `tests/commands.sh git-graph` removes the private Git listing after the first package selects its files and checks that the second package still loads.

### Restoring an accepted graph

A second project can use a copy of the first project's snapshots to verify the same lock offline.
Insert this block after the graph report inside the loop above.
Both projects start with the same reviewed manifest and lock.
One runs a locked fetch from the local Git repository.
The other copies only the fixture's dependency snapshots.
Both then print the complete verified graph.

```sh
    for method in fetch copy; do
      project="$work/$method-$size"
      mkdir -p "$project/_build"
      cp "$client/lib.dx" "$client/dx.lock" "$project/"
      time (
        if [[ $method == fetch ]]; then
          ./dx fetch --locked "$project" > "$work/$size.fetched"
        else
          cp -R "$client/_build/dx-deps" "$project/_build/dx-deps"
        fi
        ./dx deps --json "$project" > "$work/$size.$method.graph"
      )
      cmp "$work/$size.lock" "$project/dx.lock"
      cmp "$work/$size.graph" "$work/$size.$method.graph"
      diff -r "$client/_build/dx-deps" "$project/_build/dx-deps"
    done
    cmp "$work/$size.pins" "$work/$size.fetched"
```

The table gives median elapsed milliseconds over 12 pairs on Linux amd64 with a Ryzen 9 7950X3D, four logical CPUs and ext4.
I used a standalone build of [840545c8](https://github.com/dialect-x/dx/commit/840545c8bc8b5d28e401d26a48ae2cf555e025b998ff5e2eb2c9dcd094297de3) for both commands, a local SHA-256 Git repository and ordinary copies with reflinks disabled.
Each pair used fresh project directories after one warmup pair.
I alternated the order and timed the two operations separately.
The last column is the time spent in `dx deps --json` within the copy route.
Both routes produced identical locks, graphs and snapshot files in every pair.

| Source | Packages | Fetch and report (ms) | Copy and report (ms) | Verification after copy (ms) |
| --- | ---: | ---: | ---: | ---: |
| Generated | 1 | 121.7 | 10.9 | 10.3 |
| Generated | 8 | 141.1 | 11.5 | 10.7 |
| Generated | 32 | 211.2 | 14.2 | 12.4 |
| Generated | 96 | 397.3 | 18.7 | 14.7 |
| Analysis | 1 | 91.8 | 12.3 | 11.6 |
| All registry libraries | 8 | 119.5 | 15.1 | 13.7 |

The last two rows use [a local clone at 54c6a478](https://github.com/dialect-x/pkg/commit/54c6a478f191478f707d9b81c939229dbb6eee20e0e21e0741a123578b7ffc2e) in place of the generated repository.
Pin the first directory or all eight in `dx deps --json --registry` order.
The 96 generated packages contain only 5,376 bytes of selected files.
The eight real packages contain 240,876 bytes.
These results measure a complete cache hit with the files already available locally.
A cache lookup, network transfer and pruning would have separate costs.

With the repository moved away and Git and Node blocked, I changed one copied file without changing its size or timestamp and then removed it.
Both `dx deps --json` and `dx deps --json --compare-lock` rejected each damaged copy.
The original graph still verified and the lock stayed unchanged.
See [the storage study](../docs/spec/package-policy.md#snapshot-reuse-across-revisions) for the distinction between sharing snapshots and sharing individual files.

## Build sessions

Run `bench/build-session.sh 7` to compare a fresh launcher and a [resident build session](../.claude/skills/dx/references/commands/check.md#build-sessions).
Select the standalone compiler with `DX_COMPILER` or use the local compiler from a seeded checkout.
Set `DX_BASELINE` to another compatible standalone command for a second resident session.
Each workload alternates invocation order, excludes one warmup and compares the published Wasm bytes against a fresh launcher after every dependency edit.
The [driver](build-session.dx) also rejects an unchanged one-shot output after an edit.
It publishes all four JSON rows together once both modes pass and the workers exit successfully.
Session times include routing the request, compilation, publication and parsing the JSON reply.
Workers write replies directly to the driver because only one request is outstanding at a time.
They exclude startup.

### Earlier build sessions

A nine-round comparison against `61e7b44` measured the following local medians.
The tiny arithmetic workload paid a small validation overhead while edits importing `std/cli` benefited from syntax reuse.

| Workload | Previous session | New session | Fresh launcher |
|---|---:|---:|---:|
| Arithmetic command | 4.57 ms | 5.37 ms | 337 ms |
| Arithmetic module | 4.35 ms | 4.99 ms | 319 ms |
| CLI command | 76.75 ms | 14.23 ms | 510 ms |
| CLI module | 72.31 ms | 21.85 ms | 482 ms |

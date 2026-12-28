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

A second project can [restore from the first project's snapshots](../docs/spec/dependencies.md#restoring-snapshots-without-git).
Insert this block after the graph report inside the loop above.
Each trial starts with the same reviewed manifest and lock.
The Git fetch and plain copy start empty.
The transfer trial exports into a new directory and restores from it into an empty cache.
The three direct restore trials start with no snapshots, half already available or a complete local cache.
Time each operation together with the same graph report.

```sh
    source=$client/_build/dx-deps
    items=("$source"/*)
    export_dir="$work/export-$size"
    for method in fetch copy restore transfer half full; do
      if [[ $method == half && $size == 1 ]]; then continue; fi
      project="$work/$method-$size"
      cache=$project/_build/dx-deps
      mkdir -p "$project/_build"
      cp "$client/lib.dx" "$client/dx.lock" "$project/"
      if [[ $method == half || $method == full ]]; then
        count=$size
        if [[ $method == half ]]; then count=$((size / 2)); fi
        mkdir "$cache"
        cp -R "${items[@]:0:count}" "$cache/"
      fi
      time (
        case $method in
          fetch) ./dx fetch --locked "$project" > "$work/$size.$method.pins" ;;
          copy) cp -R "$source" "$cache" ;;
          transfer)
            ./dx fetch --locked --export "$export_dir" "$client" > "$work/$size.export.pins"
            ./dx fetch --locked --from "$export_dir" "$project" > "$work/$size.$method.pins" ;;
          *) ./dx fetch --locked --from "$source" "$project" > "$work/$size.$method.pins" ;;
        esac
        ./dx deps --json "$project" > "$work/$size.$method.graph"
      )
      if [[ $method == transfer ]]; then
        cmp "$work/$size.pins" "$work/$size.export.pins"
        diff -r "$source" "$export_dir"
      fi
      if [[ $method != copy ]]; then cmp "$work/$size.pins" "$work/$size.$method.pins"; fi
      cmp "$work/$size.lock" "$project/dx.lock"
      cmp "$work/$size.graph" "$work/$size.$method.graph"
      diff -r "$source" "$cache"
    done
```

The table gives median elapsed milliseconds over 12 rounds on Linux amd64 with a Ryzen 9 7950X3D, four logical CPUs and ext4.
I used the installed development toolchain with the [fetch helper](../compiler/fetch.dx), a local SHA-256 Git repository and ordinary copies with reflinks disabled.
After a warmup I reversed the order each round and used fresh project directories.
Git and Node were blocked for all offline operations.
Every lock, pin report, dependency graph and snapshot file matched.
The restore trials kept each existing file in place and gave the two projects independent files.

| Source | Packages | Git (ms) | Plain copy (ms) | Export and restore (ms) | Restore into empty (ms) | Half present (ms) | All present (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Generated | 1 | 84.6 | 11.7 | 41.8 | 25.6 | — | 23.4 |
| Generated | 8 | 107.2 | 12.4 | 43.7 | 27.0 | 26.6 | 24.7 |
| Generated | 32 | 184.5 | 15.0 | 51.8 | 33.2 | 32.0 | 28.7 |
| Generated | 96 | 384.3 | 19.2 | 68.5 | 45.4 | 40.3 | 32.9 |
| Analysis | 1 | 62.7 | 13.4 | 50.3 | 30.6 | — | 27.1 |
| All registry libraries | 8 | 91.9 | 16.2 | 59.3 | 38.0 | 36.7 | 31.1 |

The last two rows use [a local clone at 54c6a478](https://github.com/dialect-x/pkg/commit/54c6a478f191478f707d9b81c939229dbb6eee20e0e21e0741a123578b7ffc2e) in place of the generated repository.
Pin the first directory or all eight in `dx deps --json --registry` order.
The 96 generated packages contain only 5,376 bytes of selected files.
The eight real packages contain 240,876 bytes.
The plain copy measures a lower bound for these fixtures because it takes the entire source tree and verifies only after copying.
The restore checks the accepted graph before writing and leaves unrelated files behind.
The export adds a second verified copy that can travel independently of the original project.
The measurements include both commands on the same host and exclude any transfer between machines.
With every snapshot already present, `dx deps --json` alone suffices to verify the project.

With the repository moved away and Git and Node blocked, I changed one copied file without changing its size or timestamp and then removed it.
Both `dx deps --json` and `dx deps --json --compare-lock` rejected each damaged copy.
The original graph still verified and the lock stayed unchanged.
See [the storage study](../docs/spec/package-policy.md#snapshot-reuse-across-revisions) for the distinction between sharing snapshots and sharing individual files.

On an Apple M1 running macOS 27.3, I prepared the generated clients with v0.17.0 and upgraded the installation before timing.
The table shows median milliseconds over 12 rounds after one warmup, reversing the order each round.
I used Apple Bash 3.2, Apple Git 2.54.0 with a local SHA-256 repository, Wasmtime 48.0.11 and the default `cp -R` on APFS.
Each trial used a fresh project directory and included the graph report.
Every lock, pin report, graph and snapshot matched.
Offline operations ran with Git and Node blocked and kept existing files in place.

| Packages | Git (ms) | Plain copy (ms) | Export and restore (ms) | Restore into empty (ms) | Half present (ms) | All present (ms) |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 245.0 | 31.9 | 123.2 | 74.1 | — | 67.6 |
| 8 | 356.8 | 37.5 | 139.4 | 86.7 | 84.0 | 72.8 |
| 32 | 734.6 | 56.9 | 193.8 | 124.7 | 115.6 | 89.6 |
| 96 | 1738.7 | 103.7 | 336.6 | 225.9 | 196.8 | 125.3 |

The [batch reader](../compiler/git-blob.dx) creates the staging directory after checking the selected blobs.
When a new snapshot is published, the [launcher](../tools/fetch.sh) skips removing the directory that was just moved.
In a separate 12-pair comparison on the same Mac, these changes reduced the median time for a fresh locked fetch and graph report for 96 packages from 2,131 to 1,736 ms.

## Selecting provider builds

A [provider review](../docs/guide/provider-builds.md) can select two builds from three inventories or a few builds from hundreds.
The launcher used to start one Base64 encoder per inventory.
It now [reads up to 32 files at once](../tools/component-command.sh) and separates the JSON documents with NUL bytes.
The [report reader](../tools/component-report.dx) checks the number of documents before associating errors with file names.
It still validates each inventory, including the unselected ones.

To repeat the comparison, start with the printer example’s ARM64 GNU inventory for `stock`, `supply` and `roll`.
Copy its three file entries and pin into each test inventory and vary only the profile from `config0` through `config511`.
Use paths such as `../offers/build 0 λ.json` in ascending order.
The test files were 750 to 752 bytes each.
Run `dx deps --workspace .. --json --provider-variants stock supply roll` from the receiving project with the inventory paths last.
For a selection, put one `--select aarch64-unknown-linux-gnu PROFILE` before the paths for each requested profile.
Pick evenly spaced indices in descending order, including both endpoints.
For example, the four selections from 512 files used 511, 340, 170 and 0.

These are median milliseconds for seven alternating pairs after a warmup with two inventories.
Each invocation includes launcher startup, lock and contract checks and reading the complete JSON reply.
Both packages used the same v0.20.0 compiler on Linux amd64 with a Ryzen 9 7950X3D, Wasmtime 48.0.11 and wasm-tools 1.264.0.
Both shells ran on the same Linux host with warm caches.
All reports matched byte for byte.

| Inventories | Selection | Bash 5.3 before | Bash 5.3 batched | Bash 3.2 before | Bash 3.2 batched |
| ---: | --- | ---: | ---: | ---: | ---: |
| 1 | List all | 45.2 | 45.4 | 48.3 | 48.5 |
| 3 | Pick 2 | 49.4 | 45.9 | 52.0 | 49.0 |
| 64 | Pick 4 | 125.7 | 50.9 | 132.6 | 57.6 |
| 512 | Pick 4 | 709.5 | 94.4 | 716.3 | 156.1 |
| 512 | Pick all | 763.2 | 116.2 | 805.9 | 204.6 |

A separate trace of the 512-file selection counted 512 encoders before the change and 16 batch reads afterward.
The report helper grew from 413,031 to 413,678 bytes.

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

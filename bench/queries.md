# Resident queries and analysis snapshots

[Benchmarks](README.md) · [Documentation](../docs/index.md) · [Glossary](../docs/glossary.md)

## Repeated queries

Run `bench/query-session.sh` with `DX_COMPILER` pointing to a standalone command to measure unchanged queries on `tests/fixtures/cli/json-total.dx`.
The first check includes process startup.
Without `DX_COMPILER`, the script builds the command once before timing.
The [fixture checks](query-case.dx) locate the declaration in the source and derive its line and column before the first request.
A missing or ambiguous declaration stops the run.
The benchmark verifies each answer during ten mixed rounds and reports first visits separately from revisit medians.

Run `bench/query-session.sh --unsaved` to repeat the mixed requests with an extra line at the start of the entry.
Each request includes the full JSON string and the benchmark checks that definition lines move with the edit.
A paired selector also checks that both written occurrences of `total` resolve to the same function and that the returned ranges select its name.
The next request uses `--sexp` and checks both printed forms against the same independently located spans, types and definition paths.
A rename preview checks that the parameter and use of `batch` in `total` change together while a separate binding and comments remain intact.
The patch benchmark checks the complete revised entry against three fresh `dx select --source --check` invocations on stdin.
It also measures eleven different replacements inside the same function body, reporting the first separately from the median of the next ten.
These distinct requests exercise incremental checking without a repeated answer.

### Earlier resident query measurements

In one local comparison, median check, type, definition and effects times fell from 26.1, 28.4, 28.6 and 156.9 ms to 1.38, 1.41, 1.42 and 1.45 ms respectively.
The first effects request still checked the program and took 167 ms with reuse enabled.
Every revisit verified file contents including standard library sources.

## Analysis snapshots

Run `bench/query-session.sh FILE` with `DX_COMPILER` pointing to a standalone compiler.
It requests `calls --bindings` over `check --stdio` and checks the result against three independent CLI runs.
The first resident request includes startup.
The warm median covers ten unchanged round trips including input validation and receipt of the complete JSON line.

### Recorded Linux query timings

The following runs used a Ryzen 9 7950X3D on Linux x86-64 at `ef25f38d`, with Node 26.15.0 and Wasmtime 48.0.11.
The processes had access to 12 logical CPUs and reused an engine cache.
Each cell reports the median across three independent sessions.
The fresh column uses the median of three CLI invocations per session and the warm column uses the median of ten replies.

| Entry | S-expression bytes | Fresh CLI | First resident | Warm resident |
| --- | ---: | ---: | ---: | ---: |
| [JSON total](../tests/fixtures/cli/json-total.dx) | 2,113 | 53.49 ms | 70.21 ms | 0.36 ms |
| [Call sites](../compiler/call-site.dx) | 8,955 | 167.77 ms | 230.54 ms | 0.68 ms |

The first resident response took longer than one CLI invocation for both inputs.
The resident checker reused its checked snapshot on unchanged requests.
Both the machine and the returned snapshots differ from the earlier sample.

### Earlier analysis snapshots

| Entry | S-expression bytes | Fresh CLI median | First resident | Warm median |
| --- | ---: | ---: | ---: | ---: |
| `tests/fixtures/cli/json-total.dx` | 1,984 | 763 ms | 811 ms | 3.2 ms |
| `compiler/call-site.dx` | 7,140 | 4,919 ms | 4,239 ms | 4.1 ms |

These local samples used an Intel Core i9-9980HK with Node 26.15.0 and Wasmtime 48.0.11.
They measure unchanged inputs only.
An edit invalidates the checked graph and its replies.

### Unchanged lint previews

Run `dx lint --preview-fix --stdin-file FILE.dx < FILE.dx` with a packaged command from a checkout that includes [lint previews](../docs/spec/bindings.md).
The binding query checks the graph before proposing edits.
When the preview matches the checked source, the launcher can skip a second compiler invocation.
Changed previews still check the complete proposal against current dependencies.

On Linux amd64 with a Ryzen 9 7950X3D and Wasmtime 48.0.11, two packages differed only in the launcher.
The baseline was `171360e96`.
After one warm-up per file and launcher, three measured runs alternated the two launchers and compared each result with the input.
These medians cover process startup, the binding report, the preview and receipt of all output.

| Entry | Always recheck | Reuse the unchanged check |
| --- | ---: | ---: |
| [Array](../std/array.dx) | 149 ms | 80 ms |
| [Editor compiler](../compiler/editor.dx) | 4,086 ms | 2,112 ms |

The [launcher test](../tests/commands/lint.sh) counts compiler invocations and changes an imported function's return type before checking a changed preview.
It requires empty standard output on failure.

### Directory lint

Run `dx lint --workspace . --sexp app` at the root of [the application checkout](https://github.com/dialect-x/app/tree/95344dc9f34939fa3cc48d4beead6c3016fb46f5007f9740fe88b6ec9e9c5c0c).
The 78 entries include shared modules, manifests and generated WIT adapters.
The default [unread name check](../docs/spec/bindings.md) sends groups of up to 16 entries to the compiler and verifies each successful snapshot against the source.

On Linux amd64 with a Ryzen 9 7950X3D and Wasmtime 48.0.11, the installed command at `c9586d2dd` took 5.85 seconds and the grouped command took 1.57 seconds.
These medians include discovery, compiler startup, source validation and receipt of all 13,892 output bytes.
Each package used a separate empty Wasmtime cache and ran once to warm it.
Three measured pairs alternated which package ran first.
Both packages produced byte-identical reports with status zero and empty standard error on every run.
The [launcher test](../tests/commands/lint.sh) compares both streams when some entries fail and checks that incomplete batches cannot report success.

### Directory lint with all rules

Run `dx lint --workspace . --rule all --sexp app` from [the updated application checkout](https://github.com/dialect-x/app/tree/c717defb185d2d9eb0b3f8da48ec0e28f41fdc856555ec07daf32ba72c5f65b4).
This includes the same 78 entries after regenerating six WIT projects with v0.47.0.
Each entry needs both calls and bindings for the unit and encoding checks.
The launcher now checks up to 16 entries with the same import root and path conventions in one compiler invocation.

After warming both commands on the same machine with separate `DX_CACHE_DIR` values and the normal Wasmtime cache, the median fell from 6.34 seconds with [v0.47.0](https://github.com/dialect-x/dx/releases/tag/v0.47.0) to 2.44 seconds with grouped queries.
All three measured pairs returned status zero, identical 53,556-byte reports and empty standard error.
The launcher still [checks files individually](../docs/spec/bindings.md) with an explicit compiler.
A failed lookup in a nested loose directory can retry the entry with the enclosing workspace to find its caller.

### Sharing the report reader

The [launcher](../dx) now starts one reader for a complete group of successful compiler replies.
Each entry keeps its own source check.
When a reader fails, the launcher discards the staged output and checks the individual replies in order.
The [regression test](../tests/commands/lint.sh) interrupts a reader after it writes a partial report.
It also checks for a clean record after a warning with `--deny-warnings`.

The comparison uses [3015c0cd9](https://github.com/dialect-x/dx/commit/3015c0cd95d510f1b0184b79d92650904cebfe13d24cde0971796bb72546896c) as the baseline with a separate reader for each entry.
Both installed commands ran on the same Linux host with separate `DX_CACHE_DIR` values and the normal Wasmtime cache.
After a warmup pair, three timed pairs alternated execution order.
Each pair produced identical output with status zero and empty standard error.

| Input | Rule | Entries | Separate readers | Shared reader | Output bytes |
| --- | --- | ---: | ---: | ---: | ---: |
| Applications | `unused-local` | 78 | 1.47 s | 1.16 s | 11,600 |
| Applications | `all` | 78 | 2.45 s | 2.05 s | 53,556 |
| Registry | `all` | 291 | 6.62 s | 4.93 s | 207,251 |

Repeat the [application command](#directory-lint-with-all-rules) with each rule.
For the registry use a temporary copy of [the package tree](https://github.com/dialect-x/pkg/tree/aefe1c133216483181e88410ac716fdaa49eeeb4a247d1bd483202126c7dd687).
From `incubator/tooling/wasi-host`, run `dx deps --workspace ../../.. --wit --target app --write-adapters app` with dX v0.47.0.
Return to the root and run `dx lint --workspace . --rule all --sexp stable incubator`.

### Lint after a library edit

Start with separate temporary copies of [the applications](https://github.com/dialect-x/app/tree/c717defb185d2d9eb0b3f8da48ec0e28f41fdc856555ec07daf32ba72c5f65b4) and [the registry](https://github.com/dialect-x/pkg/tree/06ab39f734096d6f573568812ee2eff1eedc91aecd25910957abe53c4bb38615).
Prepare the registry adapters as in [the reader comparison](#sharing-the-report-reader).
Commit each baseline to a temporary Git repository, then append a newline to the named input in each copy.

| Tree | Edited file | Selected | Full | Changed | List only |
| --- | --- | ---: | ---: | ---: | ---: |
| Applications | `app/chart/font.dx` | 3 of 78 | 2.074 s | 0.278 s | 0.193 s |
| Registry | `incubator/tooling/analysis/binding.dx` | 9 of 291 | 4.914 s | 0.735 s | 0.494 s |

Run `dx lint --workspace . --rule all --sexp app` and add `--changed` before the directory for the second command.
Use `dx lint --workspace . --changed --print0 app` to time selection alone.
For the registry replace `app` with `stable incubator` in all three commands.
Each median covers three runs on Linux amd64 with Wasmtime 48.0.11.
Warm each installed command in its own engine cache, then alternate the two versions.
The [earlier command](https://github.com/dialect-x/dx/commit/0bff6977c3f3de0fce10894480f568845978b29023059365efb522fe33f6832c) took 0.474 s and 1.132 s for changed files.
Its full scans took 2.071 s and 4.931 s.

Sharing parsed standard dependencies within a selection batch reduced listing time from 0.387 s for the applications and 0.882 s for the registry.
Count relative `.dx` and `.lock` opens separately with `strace -f -e trace=openat2` on Linux.
Application opens fell from 3,000 to 495, including searches for loose callers.
Registry opens fell from 7,710 to 1,840.
Project inputs are still read for each graph.

The full scans and explicit lists produced the same 2,024 and 11,340 bytes for the selected entries as the changed scans.
Every command returned zero with empty standard error.
The [selection](../docs/spec/bindings.md#linting-a-git-working-tree) reads the dependency graph on each run.
Edits to widely used modules can leave most of the checking work in place.

To measure selection with heavily shared project imports, use a clean [compiler checkout](https://github.com/dialect-x/dx/tree/8144e96e3e9ac81f2a85d25d468526ec49de765992a5e73bfb9c9bca353baa14) with its Git history.
Run the same launcher with `DX_COMPILER` set to the absolute path of each command build and a separate `DX_CACHE_DIR` for each.
Compare both the path list on standard output and the reasons on standard error.

```sh
./dx lint --workspace . --changed --base 0bff6977c --list --explain compiler
./dx lint --workspace . --changed --base 12b99ef3d --list --explain std compiler tools support
```

Reusing decoded text from the previous graph after comparing the original bytes reduced the first median from 1.80 s to 1.33 s and the second from 2.57 s to 2.11 s.
The earlier compiler came from the same checkout.
Each median covers three alternating warm runs on a Ryzen 9 7950X3D with Linux amd64 and Wasmtime 48.0.11.
The lists of 132 and 69 entries and all their reasons matched byte for byte.
Peak resident memory stayed below 177 MiB for both compilers.

## Flow rules

Build [check-flow](../support/check-flow.dx) once and compare one run with two separate runs using `--rule unit` and `--rule encoding`.
Use the same `dx calls --bindings` snapshot for all runs and compare the combined output byte for byte with the two individual reports in that order.
Alternate execution order and exclude the first warmup pair.

### Earlier flow rule measurements

A local run with 200 copies of the [dual annotation test](../support/flow-lint.test.dx) entry function used a 62,477-byte snapshot with 800 calls.
Each copy called the same three shared declarations.
The output contained 400 unit warnings and 200 repeated encodings.
Across 11 measured pairs the median was 363 ms for the two processes together and 207 ms for one combined process.
These Wasmtime CLI timings include process startup, loading sources, validating the snapshot, indexing, tracing and printing.
They exclude compiler and snapshot generation time.

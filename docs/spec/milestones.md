# Feature milestones and exit conditions

[Specification](../../spec.md) · [Direction and open work](index.md#direction-and-open-work) · [Glossary](../glossary.md)

## Release roadmap

Each version has a [GitHub milestone](https://github.com/dialect-x/dx/milestones).
The release links lead to downloadable compilers, tool archives and their checksums.
Proposed versions describe the order of work and can change as we test the design.

| Version | GitHub milestone | Delivery |
|---|---|---|
| v0.1.0 | [Self-hosted WasmGC compiler](https://github.com/dialect-x/dx/milestone/1) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.1.0) |
| v0.2.0 | [Executable scripts and offline help](https://github.com/dialect-x/dx/milestone/2) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.2.0) |
| v0.3.0 | [Pipelines, Unicode 17 and checked edits](https://github.com/dialect-x/dx/milestone/3) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.3.0) |
| v0.4.0 | [Resident development without Node on Linux amd64](https://github.com/dialect-x/dx/milestone/4) | [Historical release](https://github.com/dialect-x/dx/releases/tag/v0.4.0) |
| v0.5.0 | [Cross-file lint and pinned component providers](https://github.com/dialect-x/dx/milestone/5) | [Prerelease](https://github.com/dialect-x/dx/releases/tag/v0.5.0) |
| v0.5.1 | [Portable launchers and resident test fixes](https://github.com/dialect-x/dx/milestone/10) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.5.1) |
| v0.6.0 | [Generated WIT adapters and WASI 0.3 streams](https://github.com/dialect-x/dx/milestone/6) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.6.0) |
| v0.7.0 | [Wasm inspection on a smaller heap](https://github.com/dialect-x/dx/milestone/7) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.7.0) |
| v0.8.0 | [Shared host effects across generic calls](https://github.com/dialect-x/dx/milestone/8) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.8.0) |
| v0.9.0 | [Portable installed tools without Node](https://github.com/dialect-x/dx/milestone/9) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.9.0) |
| v0.10.0 | [Portable Wasm source maps](https://github.com/dialect-x/dx/milestone/11) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.10.0) |
| v0.11.0 | [Release checks without Node](https://github.com/dialect-x/dx/milestone/12) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.11.0) |
| v0.12.0 | [Generic callback factories](https://github.com/dialect-x/dx/milestone/13) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.12.0) |
| v0.13.0 | [Repeatable installs by version](https://github.com/dialect-x/dx/milestone/14) | [Next release](#v0130-release-milestone) |
| v0.14.0 | [Portable checkout builds](https://github.com/dialect-x/dx/milestone/15) | [In development](#v0140-release-milestone) |
| v0.15.0 | [Tool archives without JavaScript](https://github.com/dialect-x/dx/milestone/16) | [Proposed](#v0150-release-milestone) |
| v0.16.0 | [Managed upgrades by version](https://github.com/dialect-x/dx/milestone/17) | [Proposed](#v0160-release-milestone) |
| v0.17.0 | [Callbacks from generic static methods](https://github.com/dialect-x/dx/milestone/18) | [Proposed](#v0170-release-milestone) |
| v0.18.0 | [Portable checkout tests](https://github.com/dialect-x/dx/milestone/19) | [Proposed](#v0180-release-milestone) |
| v0.19.0 | [Portable checkout evaluation](https://github.com/dialect-x/dx/milestone/20) | [Proposed](#v0190-release-milestone) |
| v0.20.0 | [WASI imports in portable tests](https://github.com/dialect-x/dx/milestone/21) | [Proposed](#v0200-release-milestone) |
| v0.21.0 | [Offline installation and upgrades](https://github.com/dialect-x/dx/milestone/22) | [Proposed](#v0210-release-milestone) |
| v0.22.0 | [Faster repeated script runs and checks](https://github.com/dialect-x/dx/milestone/23) | [Proposed](#v0220-release-milestone) |
| v0.23.0 | [Faster repeated test runs](https://github.com/dialect-x/dx/milestone/24) | [Proposed](#v0230-release-milestone) |

Follow the [release checklist](organization.md#publishing-a-milestone) before tagging and after publication.
Run `tools/check-milestones.sh` to compare this table with the public releases, tags and milestone states.
The check also compares each published commit and all four file digests with the [download records](../../releases/downloads.txt).
The [latest installer](https://github.com/dialect-x/dx/releases/latest) must serve the highest version marked `Released`.
The check skips historical releases and prereleases when comparing versions.

## First releases

The [v0.1.0 archive](https://github.com/dialect-x/dx/releases/tag/v0.1.0) at `69c218e1` shipped the self-hosted compiler and a launcher for unpacked toolchains.
[v0.2.0](../../releases/v0.2.0.md) at `709e789b` introduced executable scripts, offline help and managed upgrades.
The [v0.3.0 example](../../releases/v0.3.0.md) at `01680b53` combines pipelines, Unicode 17 and a checked edit.

For each version, a Linux rebuild from the published compiler reproduced the compiler, tool archive and both checksum files byte for byte.
The rebuilt compiler also matched the output of the in-memory compiler and the packaged tools passed the external project tests from their own tag.
The [first greeting](https://github.com/dialect-x/dx/blob/v0.1.0/app/hello.dx), the executable script and the Unicode example ran with their original downloads and the v0.8.0 toolchain.
Follow the [upgrade guide](../guide/installation.md) to move an older installation to the latest release.

## v0.6.0 release milestone

The [candidate](https://github.com/dialect-x/dx/actions/runs/51937918757) and [release](https://github.com/dialect-x/dx/actions/runs/51939941026) passed the Linux and Apple Silicon checks at `5691e3e7`.
The [published package](https://github.com/dialect-x/dx/releases/tag/v0.6.0) matched both local builds and the public compiler rebuilt itself byte for byte.

Build a standalone component from a WIT world and a dX implementation.
The [release example](../../releases/v0.6.0.md) passes a list of scores to a component and returns the scores at or above a cutoff.
Use the [adapter generator](components.md#generating-all-adapter-modules) to update the imports, exports and shared types together.

- Run the release example from the installed archive on Linux amd64 and Apple Silicon macOS.
  Check that Apple's Bash can report the WIT package and update the adapter files.
- Regenerate the [WASI line counters](components.md#wasi-command) and check that the committed adapters match.
  Count lines in a multi-chunk stream and report errors for paths outside the granted directories.
- Run the [WASI 0.3 directory listing](../../app/README.md#list-a-directory-through-wasi), HTTP echo service and fetch client with Wasmtime 48.
  Check typed stream batches, trailers, failed reads and completion futures.
- Compose a guest with pinned providers and [publish the bundle](providers.md#publishing-a-composed-bundle) for offline use.
  Verify its recorded file digests before running it.
- Exercise the installed Linux amd64 tools with Node blocked and repeat the component and provider groups.
  Check an upgrade from v0.5.1 while an existing build session edits a dependency.

## v0.7.0 release milestone

The [candidate](https://github.com/dialect-x/dx/actions/runs/51943998624) and [release](https://github.com/dialect-x/dx/actions/runs/51945783419) passed the Linux and Apple Silicon checks at `6728efa5`.
The [published package](https://github.com/dialect-x/dx/releases/tag/v0.7.0) matched both local builds and the public compiler rebuilt itself byte for byte.

Inspect large modules with less temporary storage.
The [release example](../../releases/v0.7.0.md) lists a module's exports without running it.
The [reader measurements](../../bench/workloads.md#wasm-exports-and-sections) compare the minimum heap, run time and stripped size with the previous readers.

- Read 12,000 exports and 12,000 custom sections under fixed heap limits that reject the previous implementations.
- Compare names, indices, section offsets and errors on both compiler interfaces, including malformed lengths and truncated input.
- Measure the stripped size of each reader alone and check neighboring readers for code growth.
  Run the [shared Wasm checks](compiler-tests.md) with Node blocked.
- Use the installed tools to build a sample module, list its exports and reject a truncated input on both release platforms.

## v0.8.0 release milestone

The [candidate](https://github.com/dialect-x/dx/actions/runs/51951904764) and [release](https://github.com/dialect-x/dx/actions/runs/51954145226) passed the Linux and Apple Silicon checks at `2b7cd5ad`.
The [published package](https://github.com/dialect-x/dx/releases/tag/v0.8.0) matched both local builds and the public compiler rebuilt itself byte for byte.

The [release example](../../releases/v0.8.0.md) uses the same factory to convert a delay and calculate a deadline.
The [effect checker](row-polymorphism.md) puts both captured callbacks’ host requirements on the returned function.

- Compose the callbacks through a generic helper in another library.
  Follow the original parameter slots through aliases, named arguments and a relay that moves the callbacks.
- Specialize the two calls independently so the conversion stays pure when the deadline needs a clock.
  Report the full path through the helper when the caller omits the clock permission.
- Compare the signatures, paths, return values and host calls with the [independent model](../../verify/helper-rows.md#independent-calls-across-a-library-boundary).
  Check that disabling capture tracking admits a forbidden read.
- Check the installed example on both platforms and exercise the runtime clock grant on Linux amd64.

## v0.9.0 release milestone

The [candidate](https://github.com/dialect-x/dx/actions/runs/51970667377) and [release](https://github.com/dialect-x/dx/actions/runs/51975159936) passed the Linux and Apple Silicon checks at `bfeed930`.
The [published package](https://github.com/dialect-x/dx/releases/tag/v0.9.0) matched both local builds and the public compiler rebuilt itself byte for byte.

Use the [shipment example](../../releases/v0.9.0.md) to check the installed command on Linux amd64 and Apple Silicon macOS without Node or npm.

- Check the [compiler digest](../guide/installation.md#identify-the-compiler) offline from another directory with automatic selection, `DX_COMPILER` and `--compiler`.
  Keep `--version` available to guest programs.
- Start with an empty home directory, install the archive and upgrade through the managed launcher.
  After a failed upgrade the previous launcher must still work.
- Test the program, apply a checked edit and run the resulting module.
  Repeat in a copy without JavaScript files, including a pinned Git dependency and a component with providers.
- Check evaluation, build and test sessions across edits and traps.
  Send one request terminated by CR and require a reply before sending LF.
  Reject a NUL inside a number and accept the following request.
- Compare all 70 display helpers with an independent bootstrap and reproduce the compiler from the public seed.
  Track [remaining JavaScript dependencies](#removing-node-and-non-browser-javascript) separately.

## v0.10.0 release milestone

The [candidate](https://github.com/dialect-x/dx/actions/runs/51979248692) and [release](https://github.com/dialect-x/dx/actions/runs/51980485533) passed the Linux and Apple Silicon checks at `1924a11d`.
The [published package](https://github.com/dialect-x/dx/releases/tag/v0.10.0) matched both local builds and the public compiler rebuilt itself byte for byte.

Use the [calibration example](../../releases/v0.10.0.md) to test [source maps](mapping.md) with a portable installation on Linux amd64 and Apple Silicon macOS.

- Block Node and npm and build both a command and a module with `--source-map`.
  Verify the encoded sidecar URL and every mapped instruction against the original source.
- Run a command that traps in a local import and another that traps in a workspace dependency.
  Check the source path, line, column and exit status through both the default compiler and an explicit selection.
- Change a dependency and verify the remapped trap.
  A failed compilation or invalid Wasm must preserve the previous module and sidecar.

## v0.11.0 release milestone

The [candidate](https://github.com/dialect-x/dx/actions/runs/51984000715) and [release](https://github.com/dialect-x/dx/actions/runs/51987412612) passed the Linux and Apple Silicon checks at `b42f2b07`.
The [published package](https://github.com/dialect-x/dx/releases/tag/v0.11.0) matched both local builds and the public compiler rebuilt itself byte for byte.

Follow the [release example](../../releases/v0.11.0.md) to reproduce the downloaded [archive and compiler](bootstrap.md) with Node and npm unavailable.

- Print the installed toolchain version with `dx --version` and require a matching candidate in the [release check](../../tools/release-plan.dx).
  Preserve `--version` as a program argument when running a script.
- Verify the public downloads and compare the compiler in the archive with the standalone file.
  Reject a changed byte, a wrong checksum and a malformed compiler.
- Rebuild the compiler, adapter and display helpers from the release seed.
  Compare them with the independent bootstrap and exercise both compiler interfaces.
- Use the same checks in a fresh workspace and on the release runners.
  Preserve the diagnostics and failure cases of each replaced test driver.
  Track any [remaining JavaScript](#removing-node-and-non-browser-javascript) in the repository and the archive separately.

## v0.12.0 release milestone

The [candidate](https://github.com/dialect-x/dx/actions/runs/51990811134) and [release](https://github.com/dialect-x/dx/actions/runs/51991929521) passed the Linux and Apple Silicon checks at `8607c520`.
The [published package](https://github.com/dialect-x/dx/releases/tag/v0.12.0) matched both local builds and the public compiler rebuilt itself byte for byte.

Use the [order example](../../releases/v0.12.0.md) to check [returned callbacks](row-polymorphism.md) from one imported generic factory.

- Use the same imported factory at two concrete data types with different host requirements.
  Building the closure stays pure unless its setup itself calls the host.
- Compare the inferred rows, call paths and actual host calls with [independent examples](../../verify/helper-rows.md).
  Reject a missing permission on one call without adding that permission to the other.
  Run `verify/effect.sh --model factoryRows --mutate` with both orders of the two concrete calls.
- Keep a conservative result when the checker cannot resolve a captured call or prove that an intermediate value carries only data.
  Include a counterexample that fails when capture tracking is disabled.

## v0.13.0 release milestone

Repeat a [managed install](../guide/installation.md#install-a-specific-release) using the version and archive digest from the [release example](../../releases/v0.13.0.md).

- Request a specific published release and verify its compiler and optional saved archive checksum.
  Reject a malformed version before downloading anything.
- Keep the current launcher and open sessions working after a failed download, a mismatched digest or a failed sample build.
- Run the installer twice and check that the second run reuses the same toolchain.
  Run `dx upgrade` and confirm that it follows the latest release.

## v0.14.0 release milestone

Run the [checkout build](../guide/compiler.md#bootstrap-the-standalone-compiler) with Node blocked on Linux amd64 and Apple Silicon macOS.

- Start with the pinned compiler and exercise `./dx check`, `./dx run` and `./dx build` from a fresh checkout.
  Repeat with an explicit compiler and with a cache directory containing spaces.
- Edit a compiler input, verify that automatic selection sees the edit and confirm that explicit selection still uses the supplied bytes.
  Reject a broken edit without serving the previous build.
- Compare the rebuilt command and adapter with the independent bootstrap.
  Keep installed toolchains independent of checkout sources.

## v0.15.0 release milestone

Remove JavaScript from the [portable archive](../guide/installation.md#working-without-node) after verifying its remaining callers.

- Compare the complete archive inventory and reject any remaining JavaScript file.
  Keep the checkout reference tests available for independent comparisons.
- Check the installed commands, including sessions, evaluation, checked edits, source maps, locked dependencies and component providers on both native platforms.
  Exercise automatic and explicit compiler selection and retain diagnostics for unsupported combinations.
- Upgrade a previous installation with an open session and reproduce the published tools from the new seed.
  Compare archive size and cold command latency with the previous release.

## v0.16.0 release milestone

Switch a [managed installation](../guide/installation.md) to the toolchain used by a teammate or a build server.

- Select a published version with `dx upgrade --release vX.Y.Z` and verify its compiler and archive.
  Check a saved archive checksum even when the requested version is active.
- Reject an invalid version, a failed download and a wrong checksum while keeping the current toolchain usable.
- Keep an existing session running during the switch.
  Run an ordinary upgrade and verify that it follows the latest stable release again.

## v0.17.0 release milestone

Track host effects when a generic static method returns a callback.

- Call the same method with two concrete data types in both orders.
  Compare the inferred effects with the selected implementation.
- Distinguish effects incurred while building the callback from those incurred when invoking it.
  Reject a bound that omits a required host operation.
- Compare compiler decisions and observable results with an independent model.
  Verify that the model detects a deliberately incorrect prediction.

## v0.18.0 release milestone

Run [checkout tests](tests.md#portable-test-execution) without Node on Linux amd64 and Apple Silicon macOS.

- Start with just the pinned seed in `lib/`.
  Check saved files, unsaved input, directory discovery, listings, Markdown examples and a resident test session.
- Compare the discovered names and reports with the ordinary test run.
  Check startup diagnostics and record any attempt to launch Node.
- Break a compiler input and confirm that automatic selection reports the error while a supplied compiler still runs the same test.

## v0.19.0 release milestone

Use [expression evaluation](evaluator.md) from a checkout without Node on Linux amd64 and Apple Silicon macOS.

- Check a scalar, a text result and an array with automatic and explicit compiler selection.
  Compare plain lines and JSON replies with the installed command.
- Use a standard library import and verify that the expression receives no filesystem grants.
  Check a timed value and recovery after an invalid request.
- Build only the helpers the session needs and compare them with the packaged modules.
  Keep the seed directory unchanged.

## v0.20.0 release milestone

Run [portable tests](tests.md#portable-test-execution) that import WASI Preview 1 functions.

- Read the monotonic clock and its resolution, yield and verify that the runner grants no preopened directory.
- Compare import diagnostics and traps with native execution.
  Keep output from a module start function and distinguish a linking failure from a trap in the first test.
- Check the same mixed sequence of failing and passing suites through a test session.
  Run the clock example from the installed toolchain on Linux amd64 and Apple Silicon macOS.

## v0.21.0 release milestone

Reuse a verified tool archive without downloading it again.

- Install with the [installer](../../install.sh) in a new home and upgrade through the installed launcher.
  Pass a version, a saved digest and a local archive path containing spaces.
- Block network tools and Node throughout the transaction.
  Check the toolchain version, a sample command and a failed edit followed by a repair.
- Reject a bad digest, a mismatched version and a broken archive.
  Keep the previous launcher and any running commands usable after a failed upgrade.

## v0.22.0 release milestone

Shorten the path from an edit to a result for [installed commands](../guide/installation.md#working-without-node).

- Measure a small script and a check with a new cache and again with the same inputs.
  Report the runtime, host, sample count and cache state.
- Match the result of a fresh compiler after changing a source, import, standard module or compiler.
  Include an edit that preserves the file size and timestamp.
- Discard a stale proof, a damaged module or an unsupported input layout.
  Compare successful runs and diagnostics with Node blocked on Linux amd64 and Apple Silicon macOS.

## v0.23.0 release milestone

Make repeated [focused tests](tests.md#portable-test-execution) faster in a small external project.

- Time the first invocation, a repeat and a dependency edit with the installed CLI.
  Record compiler starts alongside the timings.
- Exercise unfiltered and selected cases in both orders.
  Reuse only a module built for the requested selection and run every selected case again.
- Preserve stdout, stderr and test order across a failed edit and recovery.
  Compare a damaged cache with a clean run and include execution with the system Bash on Apple Silicon.

## v0.5.1 release milestone

The [maintenance milestone](https://github.com/dialect-x/dx/milestone/10) addresses the [v0.5.0 prerelease](https://github.com/dialect-x/dx/releases/tag/v0.5.0) failures.
The [third candidate](https://github.com/dialect-x/dx/actions/runs/51930272779) and the [release](https://github.com/dialect-x/dx/actions/runs/51931934198) passed the same Linux and Apple Silicon checks at `ad68cc63`.
Both routes to the [published compiler](https://github.com/dialect-x/dx/releases/tag/v0.5.1) served the tested files and the compiler rebuilt itself byte for byte.
Use the [release example](../../releases/v0.5.1.md) in an empty directory outside the checkout.

- Discover tests without arguments and apply a checked edit with Apple's Bash on Apple Silicon macOS.
- Check that launcher cleanup preserves the caller's directory on Bash 3.2.
- Reject a mismatched archive or a failed smoke test before switching the installed launcher.
- Cancel a running expression immediately after submission and run the next expression on Linux amd64.
- Give the compatibility probe and the evaluation worker the same heap settings so Wasmtime can reuse the compiled code.
- Compare resident tests with fresh runs across a long sequence of edits and verify that a stalled reply still times out.
- Install the same Linux-built archive on both platforms and check the tagged and latest downloads after publication.

## v0.5.0 release milestone

The [prerelease](https://github.com/dialect-x/dx/releases/tag/v0.5.0) preserves the original tag at `0cea9590` and its Linux-tested files.
The [hosted checks](https://github.com/dialect-x/dx/actions/runs/51918150102) exposed a Bash 3.2 discovery error on Apple Silicon and two timing failures on Linux.
See [v0.5.1](#v051-release-milestone) for the maintenance work.

The opt-in `dx lint` command explains mistakes across files without running the program.
The [analysis rules](../../pkg/analysis/README.md) use the compiler for resolved names, calls and source locations.
The [release example](../../releases/v0.5.0.md) checks a timeout and repairs a mismatch between milliseconds and nanoseconds.

- Run `dx lint FILE` from the installed Linux amd64 toolchain with Node blocked.
  Report unread bindings, mismatched units and mismatched encodings without shell pipelines or hand-written file mappings.
- Check a library from its workspace and follow imported declarations within the granted source roots.
  Distinguish shadowed names, reordered arguments and independent calls to the same helper.
- Show the source and use of a mismatched value in human-readable output and a versioned machine-readable report.
  Distinguish incomplete analysis from a successful check and support a failing exit status for automation.
- Exercise an external project through a failing check, an edit to a dependency and a clean rerun.
  Verify the live upgrade from v0.4.0 and keep lint work out of ordinary checks and builds.

Track edit latency and full suite throughput against v0.4.0 on linux.local as [regression checks](../../bench/README.md).

### Linux amd64 rehearsal

The [v0.4.0 tag workflow](https://github.com/dialect-x/dx/actions/runs/51392455694) failed before publication.
The rehearsal therefore used both the published v0.3.0 archive and the tagged v0.4.0 candidate.
The v0.3.0 session used Node before the switch.
The new installer and subsequent commands ran with Node blocked.
For v0.4.0 the existing launcher performed the upgrade.

Both builders stayed active while the new installation checked [lint rules](../../tests/release-loop.sh) in an external workspace.
Changing a dependency from milliseconds to seconds cleared the warning and removing the annotation produced an incomplete result.
Each original builder observed an edit after the switch and emitted the same Wasm as a new session.

At `02e1fa7b` on linux.local, ten paired rounds of resident checks, builds and tests agreed with v0.4.0 on all replies and emitted bytes.
Median first replies took 0.3–0.8 ms longer and median edit times changed by less than 0.03 ms.
Both installations listed and passed the same 5,680 tests from the v0.4.0 tag.
Across three warm runs the median suite time was 2.164 s compared with 2.161 s for the tagged candidate.

### Package and provider rehearsal on Linux amd64

At [`643a1ecf`](https://github.com/dialect-x/dx/commit/643a1ecf8e91bdcc493854b252982a81af7a16eead36cc0fd2312716933841e2), independent rebuilds from the published v0.3.0 seed produced identical compiler, adapter and package bytes.
The clean native checks passed all 6,004 dX tests.
The managed installation and external-project checks exercised Git fetching, pinned provider publication and offline composition with Node blocked in the new installation.
Live upgrades from published v0.3.0 and the archived v0.4.0 tag candidate preserved the original build sessions.
The old sessions rebuilt an edited dependency and emitted the same Wasm as fresh sessions in the new installation.

Ten paired rounds on linux.local compared resident checks, command builds, module builds, large module builds and tests against v0.4.0.
The replies and emitted Wasm matched through edits and recovery.
Median first replies were 1.4–5.6 ms slower and median edits were within 0.03 ms across the five workloads.
Both packages listed and passed the same 5,680 tests from the v0.4.0 fixture tree with the manifest filenames available to both versions.
Across three warm runs the median suite time was 2.147 s for the candidate and 2.161 s for v0.4.0.

## Removing Node and non-browser JavaScript

Keep JavaScript only for browser host integration such as the [frame host](../../host/gpu/web/frame.mjs) and [viewport adapter](../../host/viewport.mjs).
The exception excludes Node-based tests of browser hosts, development tools and the installed CLI.
Track these separately from whether a particular command can run with Node blocked.
At the v0.4.0 tag the repository tracks 227 `.mjs` files and one `.js` grammar, and the toolchain ships 30 `.mjs` files.
The [native installation checks](../../tests/release-loop.sh) now require an empty JavaScript inventory under `tools/` on Linux amd64.
At v0.11.0 the repository tracks 81 `.mjs` files and one `.js` grammar.
The portable archive still includes 19 JavaScript files under `tools/`.
The [package rehearsal](../../tests/release.sh) blocks the JavaScript commands throughout both checks, including the bootstrap.
The [Node comparisons](../../tests/release-node.sh) still exercise the JavaScript bootstrap options and native build session reference.
The [installer checks](../../tests/install.sh) set those files aside in a separate copy and repeat the edit, provider and dependency workflows.

- Move remaining command behavior into dX, including package fetching, general evaluation and component tooling.
  Keep platform integration in small hosts and verify the [supported commands](../guide/installation.md#working-without-node) on each native platform before removing their fallbacks.
- Replace JavaScript fixtures, test drivers and benchmarks with dX equivalents while preserving independent comparisons, diagnostics and failure cases.
  Cover bootstrap, packaging, editor grammar generation and release verification in the migration.
- Verify a clean checkout and installed package with Node and npm unavailable.
  Inspect both tracked sources and archive contents for JavaScript, including embedded scripts, and verify that every exception runs in a browser host.

## v0.4.0 release milestone

The [historical release](https://github.com/dialect-x/dx/releases/tag/v0.4.0) preserves the original December 23 tag at `f9660608`.
The Linux amd64 rebuild passed 5,680 tests and reproduced all four original GitHub files byte for byte.
The [hosted workflow](https://github.com/dialect-x/dx/actions/runs/51392455694) failed the Linux command and Apple Silicon launcher checks.
The release notes document the process input, help and source-map limitations.
This version stays off the latest installer channel.

The everyday dX development loop runs without Node on Linux amd64.
Use dX for the portable command logic and keep the engine integration small.

- Install and upgrade the packaged toolchain without Node on the command path.
- Use the installed toolchain for scripts, checks, core Wasm builds, test discovery and execution, formatting, help, search and structural edits.
  Exercise both standalone invocations and the resident check, build and test sessions.
- Bootstrap the command and the in-memory compiler from the pinned release in a clean checkout.
  Compare both with their own rebuilds.
- Preserve diagnostics, compile-time evaluation, Wasm validation, host grants and atomic publication in the workflows we migrate.
  Test those workflows with an external project on Linux amd64.
- Reduce the median first reply for representative resident builds by at least 20% on linux.local.
  Keep warm edit and test latency within baseline variation on paired runs that compare results and emitted bytes.

Verify Apple Silicon coverage separately on a native macOS host.

The Linux amd64 candidate at [b1e075fc](https://github.com/dialect-x/dx/commit/b1e075fcb3e5246c75262c4558239ffa0d52299258da1de8c2e4865c7782936f) passed the installed development loop and upgrade from v0.3.0.
Independent builds from the pinned seed reproduced the command, adapter and release archive byte for byte.
All 65 installed evaluation helpers matched the bootstrap.
Removing individual helpers triggered the general evaluator and restoring them returned the same requests to native execution.
The upgraded installation exercised workspace tests and directory grants while a resident v0.3.0 builder kept its compiler and observed a dependency edit.

With Node blocked, the package discovered and ran all 5,680 tests in an external project in the same order.
On linux.local with 32 logical CPUs, the first run after discovery took 10.37 seconds.
Across three more runs with a fresh dX cache each time and a warm Wasmtime cache, median discovery took 1.38 seconds and execution took 5.83 seconds.
Listing the tests again took 86 ms and reproduced the original output byte for byte.

Across nine measured rounds on eight logical CPUs on linux.local, median first replies improved by 34% for checks, 29% for command builds, 34% for modules, 34% for large modules and 35% for tests.
Warm, edit and recovery medians improved for all five workloads.
Command builds had the longest median first reply at 51.0 ms, down from 71.6 ms.
Large module edits took 1.12 ms, down from 2.35 ms.
The v0.3.0 package, current general runner and current native package agreed on replies and emitted bytes through a failed edit and recovery.
See the [release notes](../../releases/v0.4.0.md) for the upgrade path and the commands that still use Node.
Repeat the [installed package checks](../../tests/release-loop.sh) and [bootstrap](../../tools/bootstrap.sh) before tagging.
Use the [benchmark guide](../../bench/README.md) to record the host, toolchain and cache state.

## Feature milestones

Implement one feature family at a time and test its supported behavior, diagnostics and runtime results.
The links identify releases or planned milestones with a concrete example for each area.
An example can cover part of a longer goal and its version can be later than the first implementation.
The [website and repository split](organization.md#repository-and-website) have no assigned release yet.

| Area | Versioned examples | Working milestone |
|---|---|---|
| Typed scalar functions (landed) | [v0.1.0 factorial](https://github.com/dialect-x/dx/blob/v0.1.0/tests/run-wasm.sh#L429) | Compile and run factorial, reject a non-boolean condition and resolve a forward call to the intended function. |
| GC records and lexical bindings (landed) | [v0.1.0 nominal records](https://github.com/dialect-x/dx/blob/v0.1.0/tests/checked-patterns.test.dx) | Pass a nominal record between functions, infer the type of a local, read and update a mutable field and reject an invalid field or mutation. |
| Algebraic data and matching (nested constructor patterns landed) | [v0.1.0 enum cases](https://github.com/dialect-x/dx/blob/v0.1.0/tests/enum-equality.test.dx) | Destructure nested enum payloads, run a recursive list traversal and reject a match that omits a case. |
| MoonBit-style polymorphism (initial milestone landed) | [v0.1.0 generic methods](https://github.com/dialect-x/dx/blob/v0.1.0/tests/generic-methods.test.dx) | Instantiate an enum and a function at two types, infer type arguments, reject inconsistent substitutions and check trait bounds, method resolution and generic equality. |
| Higher-order functions and errors | [v0.2.0 error propagation](https://github.com/dialect-x/dx/blob/v0.2.0/tests/propagation.test.dx) | Pass a capturing closure to a function, run typed raises, propagation and handlers and check package visibility, methods and signatures across modules. |
| Scalar and control coverage | [v0.3.0 arithmetic](https://github.com/dialect-x/dx/blob/v0.3.0/tests/arithmetic.mjs) | Compare all integer and float widths, conversions, multiple results, loops, branches, blocks, tail calls and indirect calls with executable Wasm fixtures, including signedness, traps and literal precision. |
| WasmGC and module coverage | [v0.3.0 GC recovery](https://github.com/dialect-x/dx/blob/v0.3.0/tests/gc-recovery.mjs) | Validate accepted and rejected modules covering recursion groups, subtyping, arrays, nullability, casts, function references, tables, globals, imports, exports, memories and segments. |
| Remaining instruction and proposal coverage | [v0.3.0 atomics](https://github.com/dialect-x/dx/blob/v0.3.0/tests/atomic-recovery.mjs) and [v0.3.0 SIMD](https://github.com/dialect-x/dx/blob/v0.3.0/tests/simd-recovery.mjs) | Check feature flags and validation for exception handling, bulk memory, memory64, multiple memories, SIMD, atomics, stack switching, wide arithmetic, hints, custom pages and opt-in extensions. |
| Binary and tooling parity | [v0.10.0 source maps](#v0100-release-milestone) | Assemble, validate, decode and recover dX, WAT and Wasm fixtures with metadata, then check source diagnostics, source maps, editor actions and CLI workflows. |
| Standard library and packages | [v0.3.0 pipelines and Unicode](../../releases/v0.3.0.md) and [v0.5.1 upgrades](#v051-release-milestone) | Exercise options, results, collections, iterators, text, bytes, numeric conversions, ordering, maps, sets and parser utilities from client modules with explicit visibility and package dependencies. |
| [Organization and website](../../spec.md#organization-and-website) | [v0.11.0 toolchain rebuilds](#v0110-release-milestone) | Rebuild the toolchain from a fresh `dialect-x/dx` checkout, pass integration checks with pinned `pkg` and `app` revisions and serve tested examples over HTTPS at `dialect-x.com`. |
| [Row-polymorphic host effects](../../spec.md#row-polymorphic-host-effects) | [v0.8.0 callback composition](#v080-release-milestone) and [v0.12.0 generic factories](#v0120-release-milestone) | Infer a shared row for a helper and its callback and [specialize it independently at each call across a library boundary](../../verify/helper-rows.md#independent-calls-across-a-library-boundary). |
| Performance and verification | [v0.7.0 reader heaps](#v070-release-milestone) | Track compiler time, binary size and runtime against the [WasmGC baseline](../../bench/README.md) and verify [integer widening](../../verify/arithmetic.md#integer-widening-proof) and [list constructor laws](../../verify/laws.md#list-constructor-laws). |

Track each feature with its dX spelling, validation rules and executable tests.
Exercise optional WebAssembly proposals with a runtime or validator that supports them.

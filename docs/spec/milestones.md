# Feature milestones and exit conditions

[Specification](../../spec.md) · [Direction and open work](index.md#direction-and-open-work) · [Glossary](../glossary.md)

## Release roadmap

Each version has a [GitHub milestone](https://github.com/dialect-x/dx/milestones).
The release links lead to downloadable compilers, tool archives and their checksums.
Each planned release groups the changes needed to complete a workflow.
Work beyond the next few milestones stays unversioned until its scope is clear.
The [package version](../../tools/version.txt) is `unreleased` during development.
It changes to the target version when the whole milestone is ready for a candidate.
The [latest release](https://github.com/dialect-x/dx/releases/latest) identifies the default download.
For a preview on `main`, use the checkout CLI and the [editor preview](../../plugins/vscode/README.md#install).
Each preview still needs a [numbered candidate and verified downloads](organization.md#publishing-a-milestone) before its milestone closes.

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
| v0.13.0 | [Managed installations and upgrades](https://github.com/dialect-x/dx/milestone/14) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.13.0) |
| v0.14.0 | [Portable development without Node](https://github.com/dialect-x/dx/milestone/15) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.14.0) |
| v0.15.0 | [Generic methods and host effects](https://github.com/dialect-x/dx/milestone/16) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.15.0) |
| v0.16.0 | [Checked edits across library projects](https://github.com/dialect-x/dx/milestone/25) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.16.0) |
| v0.17.0 | [Review Git package updates offline](https://github.com/dialect-x/dx/milestone/26) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.17.0) |
| v0.18.0 | [Transfer reviewed packages offline](https://github.com/dialect-x/dx/milestone/27) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.18.0) |
| v0.19.0 | [Review component deployments across projects](https://github.com/dialect-x/dx/milestone/28) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.19.0) |
| v0.20.0 | [Review Git updates before replacing the lock](https://github.com/dialect-x/dx/milestone/29) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.20.0) |
| v0.21.0 | [Choose provider builds before transferring files](https://github.com/dialect-x/dx/milestone/30) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.21.0) |
| v0.22.0 | [Share verified package snapshots across projects](https://github.com/dialect-x/dx/milestone/31) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.22.0) |
| v0.23.0 | [Build a report from files and a pipe](https://github.com/dialect-x/dx/milestone/32) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.23.0) |
| v0.24.0 | [Run an extension over several documents](https://github.com/dialect-x/dx/milestone/33) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.24.0) |
| v0.25.0 | [Publish a library with a swappable Wasm interface](https://github.com/dialect-x/dx/milestone/34) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.25.0) |
| v0.26.0 | [Inspect and share both library interfaces](https://github.com/dialect-x/dx/milestone/35) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.26.0) |
| v0.27.0 | [Review a library update before accepting its lock](https://github.com/dialect-x/dx/milestone/36) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.27.0) |
| v0.28.0 | [Review changes to both public interfaces](https://github.com/dialect-x/dx/milestone/37) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.28.0) |
| v0.29.0 | [Exchange records between component implementations](https://github.com/dialect-x/dx/milestone/38) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.29.0) |
| v0.30.0 | [Handle typed failures across component implementations](https://github.com/dialect-x/dx/milestone/39) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.30.0) |
| v0.31.0 | [Build native hosts from pinned source packages](https://github.com/dialect-x/dx/milestone/40) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.31.0) |
| v0.32.0 | [Share types across replaceable component interfaces](https://github.com/dialect-x/dx/milestone/41) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.32.0) |
| v0.33.0 | [Review a package update without interrupting the active project](https://github.com/dialect-x/dx/milestone/42) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.33.0) |
| v0.34.0 | [Reuse dX library types in a replaceable Wasm interface](https://github.com/dialect-x/dx/milestone/43) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.34.0) |
| v0.35.0 | [Prepare and accept a complete package update](https://github.com/dialect-x/dx/milestone/44) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.35.0) |
| v0.36.0 | [Run a bounded loopback service on every native host](https://github.com/dialect-x/dx/milestone/45) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.36.0) |
| v0.37.0 | [Replay an interactive application across WasmGC hosts](https://github.com/dialect-x/dx/milestone/46) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.37.0) |
| v0.38.0 | [Build, revise and share a command from a fresh installation](https://github.com/dialect-x/dx/milestone/47) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.38.0) |
| v0.39.0 | [Navigate, test and build a project from an editor](https://github.com/dialect-x/dx/milestone/48) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.39.0) |
| v0.40.0 | [Check and rename a project API across its callers](https://github.com/dialect-x/dx/milestone/49) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.40.0) |
| v0.41.0 | [Apply a reviewed project rename from the terminal](https://github.com/dialect-x/dx/milestone/50) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.41.0) |
| v0.42.0 | [Run the tests affected by a project change](https://github.com/dialect-x/dx/milestone/51) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.42.0) |
| v0.43.0 | [Run one typed service from scripts, agent tools and loopback clients](https://github.com/dialect-x/dx/milestone/52) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.43.0) |
| v0.44.0 | [Repeat local commands and test the changes in a working tree](https://github.com/dialect-x/dx/milestone/53) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.44.0) |
| v0.45.0 | [Find commands and choose project targets from the terminal](https://github.com/dialect-x/dx/milestone/54) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.45.0) |
| v0.46.0 | [Explore library calls at the prompt and in the editor](https://github.com/dialect-x/dx/milestone/55) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.46.0) |
| v0.47.0 | [Find and fix unread names before saving](https://github.com/dialect-x/dx/milestone/56) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.47.0) |
| v0.48.0 | [Trace unit mismatches and repeated encodings across calls](https://github.com/dialect-x/dx/milestone/57) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.48.0) |
| v0.49.0 | [Explore project APIs in a running prompt](https://github.com/dialect-x/dx/milestone/58) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.49.0) |
| v0.50.0 | [Start a project and try its first packages before accepting them](https://github.com/dialect-x/dx/milestone/59) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.50.0) |
| v0.51.0 | [Inspect and refactor function arguments across a project](https://github.com/dialect-x/dx/milestone/60) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.51.0) |
| v0.52.0 | [Find an exported function and add its import](https://github.com/dialect-x/dx/milestone/61) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.52.0) |
| v0.53.0 | [Build and run project tasks with a pinned toolchain](https://github.com/dialect-x/dx/milestone/62) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.53.0) |
| v0.54.0 | [Bring a complete dX toolchain to an offline project](https://github.com/dialect-x/dx/milestone/63) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.54.0) |
| v0.55.0 | [Find and try a package from a pinned Git registry](https://github.com/dialect-x/dx/milestone/64) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.55.0) |
| v0.56.0 | [Trace a dependency and review its removal offline](https://github.com/dialect-x/dx/milestone/65) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.56.0) |
| v0.57.0 | [Run a pipeline from an editable prompt](https://github.com/dialect-x/dx/milestone/66) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.57.0) |
| v0.58.0 | [Launch a project command and manage its jobs](https://github.com/dialect-x/dx/milestone/67) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.58.0) |
| v0.59.0 | [Process a batch of files with bounded pipelines](https://github.com/dialect-x/dx/milestone/68) | [Next release](#v0590-release-milestone) |

Follow the [release checklist](organization.md#publishing-a-milestone) before tagging and after publication.
Run `tools/check-milestones.sh` to compare this table with the public releases, tags and milestone states.
The check also compares each published commit and all file digests with the [download records](../../releases/downloads.txt).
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
- Run the [WASI 0.3 directory listing](https://github.com/dialect-x/app/blob/main/app/README.md#list-a-directory-through-wasi), HTTP echo service and fetch client with Wasmtime 48.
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

The [candidate](https://github.com/dialect-x/dx/actions/runs/52006119665) and [release](https://github.com/dialect-x/dx/actions/runs/52007672202) passed the Linux and Apple Silicon checks at `0be77d37`.
The [published package](https://github.com/dialect-x/dx/releases/tag/v0.13.0) matched both local builds and the public compiler rebuilt itself byte for byte.

Reproduce a teammate's [managed toolchain](../guide/installation.md#install-a-specific-release), compare it with another release and switch without interrupting an open project.

- Exercise the [installer](../../releases/v0.13.0.md) and `dx upgrade` with a published version and an optional saved archive digest.
  Check a saved local archive offline and repeat the installation without creating another copy.
- Compare the installed archive with the latest release or a selected version without switching.
  Distinguish two archives with the same compiler and report failures separately from differences.
- Keep a checker open during a switch and after a bad digest, interrupted download or failed sample build.
  Check that it still reads edits and that a plain upgrade returns to the latest release.
- Verify the public downloads, release links and adjacent binary replies from an installed build session on both platforms.

## v0.14.0 release milestone

The [candidate](https://github.com/dialect-x/dx/actions/runs/52027063657) and [release](https://github.com/dialect-x/dx/actions/runs/52029486916) passed the Linux and Apple Silicon checks at `5e402c1d`.
The [public downloads](https://github.com/dialect-x/dx/releases/tag/v0.14.0) matched the local package and the public compiler reproduced both compiler interfaces and the complete archive.
Try the [release examples](../../releases/v0.14.0.md) with Node blocked.

Develop the same project in a [fresh checkout](../guide/compiler.md#bootstrap-the-standalone-compiler) and an [installed archive](../guide/installation.md#working-without-node) with Node blocked on Linux amd64 and Apple Silicon macOS.

- Check, run, build, test and evaluate with the pinned seed and with an explicit compiler.
  Verify compiler edits, failed rebuilds and recovery without writing helpers into the seed directory.
- Cover saved and unsaved tests, discovery, documentation examples, sessions and WASI imports.
  Compare output, traps and diagnostics with the reference runners.
- Measure cold starts and repeated scripts, checks and tests.
  Verify that a changed import invalidates a reused module and that every test still runs.
- Reproduce every file in the portable archive and reject JavaScript or missing tools.
  Exercise a real upgrade, locked dependencies, checked edits, source maps and component providers.

## v0.15.0 release milestone

Use [generic methods](methods.md) in a library and [verify which calls reach the store](../guide/method-effects.md).

- Infer method types when possible and accept explicit arguments on instance calls, static calls and references.
  Check inherited declarations, aliases, bounds and conflicting argument types through the compiler and editor queries.
- Follow a returned callback through a generic static method.
  Separate the effects of creating the callback from those of invoking it.
- Limit a [static method effect](row-polymorphism.md#static-method-effects) to one receiver and one ordered set of known data types.
  Reject a call at a different specialization even if its host calls match.
- Compare the reported effects and paths with executed Wasm programs.
  Require the generated examples to catch a checker that ignores the selected types.
- Run the [outbox](../../releases/v0.15.0.md) and [order](../guide/method-effects.md) examples with the packaged compiler on Linux amd64, Linux ARM64 and Apple Silicon macOS.
  Verify that an [upgrade from v0.14.0](self-checks.md#release-checks) accepts the same source at the same path with the same cache.

The [candidate](https://github.com/dialect-x/dx/actions/runs/52096896739) passed on Linux amd64, Linux ARM64 and Apple Silicon macOS.
The [release](https://github.com/dialect-x/dx/actions/runs/52100811649) passed on Linux amd64 and Apple Silicon macOS.
The [public compiler](https://github.com/dialect-x/dx/releases/tag/v0.15.0) reproduced both compiler interfaces, the tool archive and both checksums byte for byte.

## v0.16.0 release milestone

Change a library module, check its callers and run their tests before saving the change.
The [quantity discount](../guide/inspection.md#test-a-module-before-saving-it) demonstrates the workflow with a transitive import.
The [delivery example](../../releases/v0.16.0.md) and [installed project checks](../../tests/release-loop.sh) also rebuild a command in a sibling library.

- Resolve a [module in its library](commands.md#checking-a-file-as-a-library-module) for inspection and structural edits.
  Use the same name, imports and source positions on disk and in an editor buffer.
- Check a draft through a saved caller and a saved suite, including indirect imports and a sibling library.
  Repeat the edits in [checker](sessions.md) and [test sessions](../../.claude/skills/dx/references/commands/tests.md#test-sessions) and return to the saved files after a rejected draft.
  Distinguish project files under `std/` from the standard library and keep locked Git snapshots immutable.
- Report an incompatible call at its use and a failed comparison at its test expression.
  Run the module’s own tests and examples, check multiple callers and run their suites against the same staged bytes before a single write.
  Confirm a rejected edit leaves the project files and saved test results intact.
- Build the saved consumer against a [draft dependency](commands.md#checking-a-change-to-an-imported-module) before applying the edit.
  Repeat the preview in a build session and check that a failed draft preserves the output.
  Apply a passing revision and compare the rebuilt consumer with the preview byte for byte.
  Check repeated edits with warm caches, including a change that preserves file size and modification time.
- Run the complete example with a source checkout and the installed tools without Node.
  Check an upgrade from v0.15.0 on Linux amd64, Linux ARM64 and Apple Silicon macOS.

The [candidate](https://github.com/dialect-x/dx/actions/runs/52191241286) passed on Linux amd64, Linux ARM64 and Apple Silicon macOS.
The [release](https://github.com/dialect-x/dx/actions/runs/52196077327) passed on Linux amd64 and Apple Silicon macOS.
The [public compiler](https://github.com/dialect-x/dx/releases/tag/v0.16.0) reproduced both compiler interfaces, the tool archive and both checksums byte for byte.

## v0.17.0 release milestone

Follow the [shipping example](../guide/package-updates.md) to review an update to a Git package and replay the accepted dependency graph in a clean project.
The [invoice example](../../releases/v0.17.0.md) runs outside the checkout with the installed toolchain.

- Select two libraries in one [registry checkout](dependencies.md#discovering-packages) by directory.
  Update one independently and identify any shared dependencies reached through different nicknames.
- Use [`dx deps --compare-lock`](dependencies.md#comparing-git-locks) to compare the verified graph offline with a separately trusted lock.
  Show direct and transitive changes, both pins, added or removed files and the paths from the root.
  Distinguish a changed commit with identical contents from a change to the inventory.
- Review changes to repository grants and editable paths alongside the lock.
  Try the [example waiting period](https://github.com/dialect-x/dx/blob/v0.17.0/app/pin-age.dx) with a backdated Git commit and explain [which evidence establishes the age of a pin](package-policy.md#when-is-a-new-dependency-old-enough).
- Populate a clean project with `dx fetch --locked` and run the example, tests and build with Git and Node blocked.
  Reject stale declarations, missing snapshots and altered contents without modifying the accepted lock.
- Run the workflow with the checkout and installed tools on Linux amd64, Linux ARM64 and Apple Silicon macOS.
  Check an upgrade from v0.16.0.

The [candidate](https://github.com/dialect-x/dx/actions/runs/52257818868) passed on Linux amd64, Linux ARM64 and Apple Silicon macOS.
The [release](https://github.com/dialect-x/dx/actions/runs/52262111498) passed on Linux amd64 and Apple Silicon macOS.
The [public compiler](https://github.com/dialect-x/dx/releases/tag/v0.17.0) reproduced both compiler interfaces, the tool archive and both checksums byte for byte.

## v0.18.0 release milestone

[Move a reviewed graph between projects](https://github.com/dialect-x/dx/milestone/27) without access to the Git repositories.
Start with a project that has already fetched the [invoice dependencies](../../releases/v0.17.0.md).
Finish with a second copy that can check, test and build the same application offline.
The [warehouse example](../../releases/v0.18.0.md) walks through the transfer with the installed commands.

- Export the [verified snapshots](dependencies.md#resolving-dependencies) named by the reviewed lock.
  Exclude unrelated packages, unlisted files, editable sources and build outputs.
  Include the required data, WIT files and provider manifests.
- Restore a fresh project from an explicit directory of snapshots with Git and Node blocked.
  Check the declared pins and grants before using the verified contents.
  Preserve the lock byte for byte and keep `dx fetch --locked` available for a fetch from Git.
- Reuse matching inventories across projects and revisions while keeping each selected library’s identity.
  Check aliases, independent directories, a shared transitive dependency and an editable neighbor.
  Compare the restored report and program output with a clean locked fetch.
- Transfer one [published provider build](providers.md#importing-a-published-provider) separately from the sources and compare the composed components.
  Check the selected variant and reject mismatched pins or file digests without replacing a working build.
- Reject a malformed or stale lock, a missing snapshot and altered contents before installing an invalid package.
  Leave existing snapshots intact.
  Verify that editing or removing either copy cannot affect the other.
- [Measure restoration](../../bench/builds.md#restoring-an-accepted-graph) with a fresh cache and with overlapping projects.
  Test the checkout, an installed toolchain and an upgrade from v0.17.0 on Linux amd64, Linux ARM64 and Apple Silicon macOS.

The [candidate](https://github.com/dialect-x/dx/actions/runs/52295372684) at `eee50ef1` passed on Linux amd64, Linux ARM64 and Apple Silicon macOS.
The [release](https://github.com/dialect-x/dx/actions/runs/52311915503) passed on Linux amd64 and Apple Silicon macOS at the same commit.
The [public compiler](https://github.com/dialect-x/dx/releases/tag/v0.18.0) reproduced both compiler interfaces, the tool archive and both checksums byte for byte.

## v0.19.0 release milestone

[Review a component deployment in another project](https://github.com/dialect-x/dx/milestone/28) before running it.
Start with a working guest and a [recorded composition plan](providers.md#inspecting-a-composition-plan).
The [widget walkthrough](../guide/deployment.md) shows how to distinguish a new build directory from a changed guest.
Give a second project the reviewed sources, the plan and only the selected provider builds.
Finish the review offline with the original project unavailable.
Try the [printer example](../../releases/v0.19.0.md) with the installed commands in an empty directory.

- Export each selected [pinned provider](providers.md#importing-a-published-provider) by ID, target, triple and profile.
  Copy its current inventory and listed files without older builds, other variants or unlisted files.
  Keep the source lock unchanged and run no builder or guest.
- [Compare the plans](providers.md#comparing-composition-plans) from the two projects.
  Distinguish changes to local paths from changes to pins, target variants, grants, provider selection, file roles or content digests.
  Check the guest and composed component digests, instance order, interface edges and type bindings.
- Keep [plan verification](providers.md#verifying-a-recorded-composition-plan) exact.
  A comparison cannot authorize a build or a run.
  Review the receiving plan and use it to reproduce the component after removing the original project.
- Exercise shared providers, different guest paths and repeated imports of identical builds.
  Reject a wrong profile, a glibc build used for musl and swapped or damaged files.
  Check that failures preserve the previous output and that both projects can still use their own copies.
- Test the complete review with an installed toolchain and an upgrade from v0.18.0 on Linux amd64, Linux ARM64 and Apple Silicon macOS.

The [candidate](https://github.com/dialect-x/dx/actions/runs/52336079078) at `bcdcf289` passed on Linux amd64, Linux ARM64 and Apple Silicon macOS.
The [release](https://github.com/dialect-x/dx/actions/runs/52339128306) passed on Linux amd64 and Apple Silicon macOS at the same commit.
The [public compiler](https://github.com/dialect-x/dx/releases/tag/v0.19.0) reproduced both compiler interfaces, the tool archive and both checksums byte for byte.

## v0.20.0 release milestone

[Review a Git package update](https://github.com/dialect-x/dx/milestone/29) before replacing the accepted lock.
Start with a working project and an earlier reviewed manifest and lock.
Try the [box office example](../../releases/v0.20.0.md) in an empty directory with the installed commands.
Use the [shipping example](../guide/package-updates.md) to follow an edit through a shared dependency.

- [Compare the direct requests](dependencies.md#comparing-root-fetch-plans) before contacting Git.
  Include editable paths and repository grants even when the locked dependencies stay the same.
  [Find packages to pin together](dependencies.md#finding-packages-to-pin-together) through shared local dependencies before editing a group of requests.
- [Prepare a proposed lock](dependencies.md#preparing-a-candidate-lock) and compare its verified graph with the accepted lock offline.
  [Identify edits to existing files](dependencies.md#finding-modified-files) in cached versions and distinguish them from a directory move or a new commit with identical files.
  Reject stale pins, damaged snapshots and incomplete reads without replacing the accepted lock.
- Let the consumer [require a waiting period](dependencies.md#checking-the-age-of-git-pins) for each new or replaced pin, including transitive dependencies.
  Use independently stored observations and a trusted clock.
  Test missing and future observations, the exact deadline and a backdated Git commit.
- [Accept the reviewed lock](dependencies.md#accepting-a-reviewed-lock) offline and replay its exact bytes in a fresh project.
  [Transfer the snapshots](dependencies.md#restoring-snapshots-without-git) and run the [affected tests](dependencies.md#selecting-affected-packages) offline.
  Check SHA-1 and SHA-256 repositories, the installed commands and upgrades from v0.19.0 on Linux amd64, Linux ARM64 and Apple Silicon macOS.

The [candidate](https://github.com/dialect-x/dx/actions/runs/52397010718) at `113d87db` passed on Linux amd64, Linux ARM64 and Apple Silicon macOS.
The [release](https://github.com/dialect-x/dx/actions/runs/52399404409) passed on Linux amd64 and Apple Silicon macOS at the same commit.
The [published compiler](https://github.com/dialect-x/dx/releases/tag/v0.20.0) reproduced both compiler interfaces, the tool archive and both checksums byte for byte.

## v0.21.0 release milestone

[Choose provider builds](https://github.com/dialect-x/dx/milestone/30) for several targets before transferring files.
Use the [printer walkthrough](../guide/provider-builds.md) to offer three builds of a locked package and choose two of them.

- [Export just the inventory](providers.md#exporting-a-published-provider) for each build after checking the published files in place.
  A missing or changed file must stop the offer.
- [Request exact triples and profiles](providers.md#choosing-a-provider-build) and check every inventory against the source pin and provider contract.
  Return the selected builds in request order or report all missing and ambiguous choices together.
  Exercise a large set of unselected builds, including a malformed inventory in the last batch.
- Transfer only the chosen builds.
  Compare separate copies of the reviewed inventory on both [export](providers.md#exporting-a-published-provider) and [import](providers.md#importing-a-published-provider).
  Reject a republished inventory, changed file, mismatched pin or shared review file without replacing a working build.
- Keep one source lock across targets and repeat the transfer with the original project offline.
  Distinguish glibc from musl and ARM64 from x86-64, including when two object files have the same digest.
  Run no foreign object when resolving builds.
- Verify packaged commands and upgrades from v0.20.0 on Linux amd64, Linux ARM64 and Apple Silicon macOS.

The [candidate](https://github.com/dialect-x/dx/actions/runs/52455572503) at `e4c5fd82` passed on Linux amd64, Linux ARM64 and Apple Silicon macOS.
The [release](https://github.com/dialect-x/dx/actions/runs/52457282986) passed on Linux amd64 and Apple Silicon macOS at the same commit.
The [public compiler](https://github.com/dialect-x/dx/releases/tag/v0.21.0) reproduced both compiler interfaces, all 70 evaluation helpers, the tool archive and both checksums byte for byte.

## v0.22.0 release milestone

[Share verified package snapshots](https://github.com/dialect-x/dx/milestone/31) across projects with overlapping dependencies.
Start with two working projects that share one package and use different revisions of another.

- Preview the transfer offline before writing files.
  Show each project's pins and the distinct snapshot, file and byte counts for the combined selection.
  [Measure reuse](package-policy.md#snapshot-reuse-across-revisions) on real packages and check the totals against the exported files.
- Check each project's manifest, lock, repository grants and snapshots independently.
  A damaged duplicate or invalid grant in the last project must stop publication.
  [Export](dependencies.md#exporting-reviewed-snapshots) one copy of each selected snapshot without merging distinct package identities.
- Send a later update without copying snapshots the receiver already has.
  [Restore](dependencies.md#restoring-snapshots-without-git) from the original transfer and the update with [repeated `--from` options](../guide/package-updates.md#start-a-new-project-from-both-transfers) and with Git and Node unavailable.
  Reject an incomplete or altered snapshot without borrowing individual files from a second copy.
- Remove the transfer directories and edit one project.
  Verify that the other still builds offline with its original lock and independent files.
- Use the restored [session report](../guide/session-report.md) to [edit and export JSON records](../guide/filters.md#edit-a-document-or-a-stream-of-records).
  Check exact numbers, failed preconditions and input larger than the working heap.
  [Apply a patch across files](https://github.com/dialect-x/app/blob/main/app/README.md#patch-several-json-files) and verify that one failed precondition prevents writes to the entire selection.
- Check both Git object formats and upgrades from v0.21.0 on Linux amd64, Linux ARM64 and Apple Silicon macOS.

The [candidate](https://github.com/dialect-x/dx/actions/runs/52476027676) at `08f9bd6d` passed on Linux amd64, Linux ARM64 and Apple Silicon macOS.
The [release](https://github.com/dialect-x/dx/actions/runs/52478284496) passed on Linux amd64 and Apple Silicon macOS at the same commit.
The [public compiler](https://github.com/dialect-x/dx/releases/tag/v0.22.0) reproduced both compiler interfaces, all 70 evaluation helpers, the tool archive and both checksums byte for byte.

## v0.23.0 release milestone

[Build a report from files and a pipe](https://github.com/dialect-x/dx/milestone/32) and publish it only when the inputs succeed.
Run the [installed example](../../releases/v0.23.0.md) to check the preview and the saved report from an empty directory.

- [Combine CSV and JSON inputs](../guide/filters.md#combine-files-and-stdin) in argument order.
  Check independent headers, quoted line endings, exact JSON numbers and a missing final newline.
- [Preview the first N records](../guide/filters.md#preview-a-few-records) without waiting for EOF or opening later files.
  Verify that a header consumes no allowance and an empty input cannot skip a record in the next one.
- [Propagate typed failures](../../.claude/skills/dx/references/commands/streams.md#read-a-file-or-stdin) and name the failing file and record.
  Keep earlier output on stdout and close every opened file, even on a callback error.
- [Save a report](../guide/filters.md#save-a-report-after-success) through a sibling stage in a trusted directory.
  Preserve an existing report after a late parse, write or close failure.
  Check a denied grant, an occupied staging path and failed cleanup.
- Run the [installed filters](../guide/installation.md#run-an-installed-example) on input larger than the working heap and compare their output with an independent reader.
  Measure [command size and edit and launch times](../../bench/launch.md#installed-csv-and-json-filters).
  Check upgrades from v0.22.0 on Linux amd64, Linux ARM64 and Apple Silicon macOS.

The [candidate](https://github.com/dialect-x/dx/actions/runs/52490051596) and the [release](https://github.com/dialect-x/dx/actions/runs/52505144371) passed at `0a29a292`.
The downloaded compiler reproduced both compiler interfaces, all 70 evaluation helpers and the four public files byte for byte.

## v0.24.0 release milestone

[Run one dX extension over several documents](https://github.com/dialect-x/dx/milestone/33) with a bounded host interface.
Try the [installed host](../../releases/v0.24.0.md) with three documents, including one invalid byte between two successful edits.

- Compile the [text extension](../guide/wasm.md#embed-a-text-extension) once and isolate mutable state between documents.
  Compare the results with independent single-document runs.
- Check declared effects and reject unsupported imports before consuming any documents.
- Bound input, output, memory and execution per document.
  Identify the failing document on a limit, cancellation or trap and verify clean recovery for the next one.
- Compare startup and repeated processing time with the single-document host.
  Check the installed host example and upgrades from v0.23.0 on Linux amd64, Linux ARM64 and Apple Silicon macOS.

The [candidate](https://github.com/dialect-x/dx/actions/runs/52522665991) and the [release](https://github.com/dialect-x/dx/actions/runs/52530672267) passed at `d12f23bb`.
The public compiler reproduced all 73 Wasm files and the four release files byte for byte.

## v0.25.0 release milestone

[Publish a library with a swappable Wasm interface](https://github.com/dialect-x/dx/milestone/34) and a richer API for dX callers.
The [release example](../../releases/v0.25.0.md) checks two providers against the selected WIT world before linking the same client with each one.

- Import the library's [exposed modules](dependencies.md) directly from a dX project.
  Keep source-only functions and types out of its component contract.
- [Generate a versioned WIT package](../guide/library.md) from a small `wasm.dx` adapter and check it for drift.
  Generate [several worlds](components.md#several-worlds-in-one-library) in either order without changing a sibling contract.
  Preserve handwritten sibling files and [start a replacement from WIT](components.md#starting-from-an-existing-wit-world) without losing unsigned types.
- Run one compiled client with a dX component and an independent implementation of the same contract.
  [Link local binaries](components.md#linking-component-files) without rebuilding the client and share each provider instance across its exports.
  Reject incompatible implementations before the first call.
- Repeat the example with an installed toolchain and a locked consumer.
  Keep a client built with v0.24.0 and run it against both implementations after the upgrade.
  Check upgrades from v0.24.0 on Linux amd64, Linux ARM64 and Apple Silicon macOS.

The [candidate](https://github.com/dialect-x/dx/actions/runs/52550316032) and [release](https://github.com/dialect-x/dx/actions/runs/52554349889) passed at `266b376f4`.
The public compiler reproduced all 73 Wasm files and the four release files byte for byte.

## v0.26.0 release milestone

[Inspect and share both library interfaces](https://github.com/dialect-x/dx/milestone/35) with a dX caller and an implementer in another language.

- Make declarations private by default and [migrate v0.25.0 sources](../../releases/v0.26.0.md#upgrading-from-v0250) with the installed tools.
  Check the same exports through an imported module, library help, a core Wasm build and a component.
- Show the [public dX signatures and documentation](documentation.md#library-help) under the library name and the client's import name.
  Check an editable library and a locked dependency with Git offline.
- Carry the [public summaries](components.md#sharing-wit-with-an-implementer) from `wasm.dx` into a standalone WIT file and back into starter functions for a replacement.
  Keep private declarations and source-only types out of the contract.
- [Export a WIT package](components.md#exporting-a-wit-package) with its sibling worlds and dependencies.
  Refuse to add summaries when a generated signature has changed.
  [Build a C implementation](../guide/library.md#try-an-implementation-in-c) using just that package and run the original client with both providers.
- Keep the previous lock, WIT and compiled client across an installed upgrade from v0.25.0 on Linux amd64, Linux ARM64 and Apple Silicon macOS.

The [candidate](https://github.com/dialect-x/dx/actions/runs/52612763396) and [release](https://github.com/dialect-x/dx/actions/runs/52615477139) passed at `e45737c31`.
The public compiler reproduced all 73 Wasm files and the four release files byte for byte.

## v0.27.0 release milestone

[Review a library update before accepting its lock](https://github.com/dialect-x/dx/milestone/36) from an existing client with two import names for one package.

- Keep the installed lock intact while [preparing a proposal](dependencies.md#preparing-a-candidate-lock) and comparing changed files.
  [Inspect the proposed dX signatures and documentation](../guide/library.md#review-a-proposed-update) under the client's import names with Git offline.
- [Check a saved caller](commands.md#checking-a-caller-before-accepting-a-lock) against the proposed dependencies without using or updating a check record for the installed lock.
  Report a changed name or signature at the source location that would fail after acceptance.
  [Test a change in behavior](tests.md#testing-a-proposed-lock) that keeps the same signature and compare the failure with the accepted version.
- Export a [documented WIT package](components.md#exporting-a-wit-package) from the same proposal and check a replacement component.
  Keep a new source-only declaration out of the WIT contract.
- Reject stale pins and damaged snapshots before producing output.
  Compare both interfaces and caller diagnostics after [accepting the reviewed lock](dependencies.md#accepting-a-reviewed-lock) offline.
- Upgrade an installed v0.26.0 project on Linux amd64, Linux ARM64 and Apple Silicon macOS.
  Check the resulting program against a fresh build.

The [candidate](https://github.com/dialect-x/dx/actions/runs/52635973365) and [release](https://github.com/dialect-x/dx/actions/runs/52638369443) passed at `278160b3f`.
The public compiler reproduced all 73 Wasm files and all four [release files](https://github.com/dialect-x/dx/releases/tag/v0.27.0) byte for byte.
Follow the [release example](../../releases/v0.27.0.md) to try the review from an installed client.

## v0.28.0 release milestone

[Review changes to both public interfaces](https://github.com/dialect-x/dx/milestone/37) before accepting a library update.
The [release example](../../releases/v0.28.0.md) offers a new operation to dX callers first and Wasm callers second.

- [Compare the public modules and dX signatures](dependencies.md#comparing-public-dx-declarations) in two verified snapshots alongside their [file changes](dependencies.md#finding-modified-files).
  Distinguish additions, removals and changes to generic declarations while ignoring private helpers, opaque layouts and function bodies.
- Compare the [whole WIT package](components.md#comparing-a-wit-package), including interfaces without a world.
  Report a shared definition once and show which worlds add or drop a reference.
- Compare the selected [component world](components.md#comparing-a-wit-world) independently.
  Include imports, exports and public types even if no function mentions them.
  Ignore changes confined to documentation or another world.
- Exercise a source-only addition, a WIT-only change and an [incompatible replacement](components.md#checking-a-replacement-component) with a working client.
  Report a missing or damaged snapshot before producing any partial comparison.
- Run a saved [README](tests.md#testing-a-proposed-lock) against the proposal and compare listings, examples and failure positions with the accepted lock.
- Match the review before and after [accepting the proposal](dependencies.md#accepting-a-reviewed-lock) offline.
  Upgrade a v0.27.0 project on Linux amd64, Linux ARM64 and Apple Silicon macOS.

The [candidate](https://github.com/dialect-x/dx/actions/runs/52652474073) passed on all three native hosts at `320e8b77d`.
The [release](https://github.com/dialect-x/dx/actions/runs/52654622037) published the same four files from that commit.
The public compiler reproduced the archive byte for byte.

## v0.29.0 release milestone

[Exchange records between component implementations](https://github.com/dialect-x/dx/milestone/38) while keeping the [dX API](../guide/library.md) independent.
The [release example](../../releases/v0.29.0.md) links one client twice and detects an incompatible field before installing the update.

- Generate [WIT](components.md#generating-wit-from-dx) from documented public structs and functions in `wasm.dx`.
  Include nested fields and reject references to private types.
- Share each record with its implementation and generate independent types for a client.
  Exercise [several worlds](components.md#several-worlds-in-one-library) and interfaces with identically named records.
  Run [`dx example shapes demo`](../guide/record-exchange.md) and check a Rust replacement built from the shared WIT.
- Link one compiled client to a dX provider and an independent implementation.
  Check [aligned fields](components.md#record-results) across repeated calls, reject an incompatible field and preserve working files on failure.
- Review the [WIT changes](components.md#comparing-a-wit-package) from a pinned client before and after accepting the proposed lock.
  Run the earlier client through an [installed upgrade](self-checks.md#release-checks) from v0.28.0 on Linux amd64, Linux ARM64 and Apple Silicon macOS.

The [candidate](https://github.com/dialect-x/dx/actions/runs/52665609168) passed on Linux amd64, Linux ARM64 and Apple Silicon macOS at `90f14058e`.
The [release](https://github.com/dialect-x/dx/actions/runs/52667848700) passed at the same commit after three attempts waited for an Apple runner without starting.
The four published files matched the candidate and the public compiler reproduced the full archive.

## v0.30.0 release milestone

[Handle typed failures across component implementations](https://github.com/dialect-x/dx/milestone/39) with one compiled client.
The [release example](../../releases/v0.30.0.md) runs the same requests twice and catches a change to one error payload before accepting a new lock.

- Generate documented WIT enums and variants from public declarations in `wasm.dx`.
  Preserve case order and payloads, reject private types and generate independent bindings for a client.
- Exchange the same requests with dX, WebAssembly and native C providers.
  Run [`dx example shipping demo`](../guide/typed-errors.md), generate C bindings from the shared contract and check signed 64-bit errors on repeated calls.
- Review a proposed dependency update [offline](components.md#previewing-a-clients-wit-dependencies).
  Report incompatible cases, reject the changed provider and rerun the original client with its lock intact.
- Check the packaged example and an [installed upgrade](self-checks.md#release-checks) from v0.29.0 on Linux amd64, Linux ARM64 and Apple Silicon macOS.

The [candidate](https://github.com/dialect-x/dx/actions/runs/52677979634) passed on Linux amd64, Linux ARM64 and Apple Silicon macOS at `6992bfd32`.
The [release](https://github.com/dialect-x/dx/actions/runs/52683167645) reused those native checks after confirming the same commit and comparing all four files with the newly built package.
Both download routes served the verified bytes and the public compiler reproduced the archive.

## v0.31.0 release milestone

[Build native hosts from pinned source packages](https://github.com/dialect-x/dx/milestone/40) without a registry checkout.
Use the same verified sources on each machine.

- Include portable [shared files](dependencies.md#sharing-source-files-with-other-tools) in the lock without running a build script.
  Keep imported data and WIT selection explicit and detect a header edit that leaves the dX API unchanged.
- [Review additions at an unchanged pin](dependencies.md#reviewing-new-files-at-the-same-commit) after verifying all earlier paths and their digest.
  Require a fresh [observation](dependencies.md#checking-the-age-of-git-pins) for the expanded package and preserve the old lock until acceptance.
- [Unpack a direct dependency](dependencies.md#unpacking-one-dependency) or [its sibling packages](dependencies.md#unpacking-a-package-with-its-siblings) offline.
  Preserve paths, fail before publication on an incomplete graph and [build a native host and guest](../guide/native-host.md) from a pinned registry example.
- Exercise the [installed upgrade](self-checks.md#release-checks) from v0.30.0, restore in a clean project and verify native builds on Linux amd64, Linux ARM64 and Apple Silicon macOS.

The [candidate](https://github.com/dialect-x/dx/actions/runs/52688421286) at `5dac9d7b5` passed on all three native hosts.
Each host ran a C caller against both the proposed and the accepted packages across the v0.30.0 upgrade.
The [release](https://github.com/dialect-x/dx/actions/runs/52690535194) verified the same revision and all four candidate files before reusing those results.
The versioned and latest downloads matched and the public compiler reproduced the archive.

## v0.32.0 release milestone

[Share types across replaceable component interfaces](https://github.com/dialect-x/dx/milestone/41) so one client can pass a value from one interface to another.
Change providers without recompiling the client.

- Generate records, enums and variants with one owner across interfaces in [`wasm.dx`](components.md#sharing-a-type-between-generated-interfaces).
  Keep aliases stable, identify cycles in the source and check for unexpected host imports.
- Pass a [rejected price](../guide/shared-types.md) through a typed error with both dX and Rust providers.
  [Regenerate an implementation](components.md#starting-from-an-existing-wit-world) from the exported WIT alone.
- Export the [client's WIT package](components.md#previewing-a-clients-wit-dependencies) for a proposed graph before acceptance.
  Detect a change to a shared type in a transitive dependency and preserve the lock, adapters and last successful build.
- Repeat the review offline after transfer and an [installed upgrade](self-checks.md#release-checks) from v0.31.0 on Linux amd64, Linux ARM64 and Apple Silicon macOS.

The [candidate](https://github.com/dialect-x/dx/actions/runs/52696196671) at `338db0d3c` passed on all three native platforms.
Each upgrade exercised the shared price, rejected a transitive type change offline and ran the native package consumer.
The [release](https://github.com/dialect-x/dx/actions/runs/52698327693) verified the same revision and four identical candidate files before reusing those results.
Both public download routes matched and the public compiler reproduced the toolchain archive.

## v0.33.0 release milestone

[Review a package update without interrupting the active project](https://github.com/dialect-x/dx/milestone/42).
Use one proposed manifest and lock for a local review and an offline handoff.
Ordinary commands should keep building and testing the accepted graph throughout.

- Compare the proposed [Git requests and grants](dependencies.md#comparing-root-fetch-plans) offline.
  Resolve the reviewed file in the original workspace and save the proposed lock separately.
- Compare files and [public declarations](dependencies.md#comparing-public-dx-declarations), check the age of new pins and inspect library help.
  Check callers, list tests and run both source and Markdown tests without changing the ordinary results.
- Export the [client's WIT](components.md#previewing-a-clients-wit-dependencies) and check its adapters and component with the proposed dependencies.
  Send just the missing snapshots to a second project, restore them offline and unpack a proposed package.
- Show rejection and explicit acceptance with a real registry consumer and a packaged example.
  Run the [installed upgrade](self-checks.md#release-checks) from v0.32.0 on Linux amd64, Linux ARM64 and Apple Silicon macOS.

The [candidate](https://github.com/dialect-x/dx/actions/runs/52706940563) at `3a48f9b9f` passed on all three native platforms.
Each upgrade tested the active and proposed projects and matched the accepted build to the preview.
The [release](https://github.com/dialect-x/dx/actions/runs/52712497440) verified the same revision and all four candidate files before reusing the results.
Both public download routes matched and the public compiler reproduced the toolchain archive.

## v0.34.0 release milestone

[Reuse dX library types in a replaceable Wasm interface](https://github.com/dialect-x/dx/milestone/43).
Use the same data in the dX API and in the narrower component surface selected by `wasm.dx`.

- Generate named [WIT types](components.md#generating-wit-from-dx) for portable aliases.
  Check that a list and an optional result retain their names and values through a real component.
- Select public declarations from other modules in the same library and preserve the identity of referenced types across interfaces.
  Check the source positions for private, ambiguous or unsupported declarations.
- Update the contract and bindings in one pass or check them against a proposal without writing.
  Keep handwritten files and existing generated outputs intact if any destination fails validation.
- Change a selected type without touching `wasm.dx`.
  Detect the stale generated contract on a cached build and recover the documented interface from a verified offline copy.
- Use a real library with both dX and an independent implementation and compare the same client across providers.
  Run the [installed upgrade](self-checks.md#release-checks) from v0.33.0 on Linux amd64, Linux ARM64 and Apple Silicon macOS.

The [candidate](https://github.com/dialect-x/dx/actions/runs/52718918165) at `ac5e7899b` passed on all three native platforms.
Each upgrade checked the same client and WIT before and after sharing the dX price and error types.
The [release](https://github.com/dialect-x/dx/actions/runs/52722652312) verified the same revision and all four candidate files before reusing the results.
Both public download routes matched and the public compiler reproduced the toolchain archive.

## v0.35.0 release milestone

[Prepare and accept a complete package update](https://github.com/dialect-x/dx/milestone/44).
Choose new revisions, review the proposed graph and install the approved files while retaining an independent copy of the original project inputs.
[Try the timetable](../../releases/v0.35.0.md) in one project or [pass the reviewed shipping fee](../guide/package-updates.md#send-only-new-snapshots) to an offline shop.

- Prepare a review from the live manifest and optional lock.
  Change selected Git pins without disturbing unrelated revisions, comments or paths.
- Resolve the proposed graph in the live workspace, keep the previous draft after a failure and compare both versions even for the first or last Git pin.
- Enforce an optional [consumer waiting period](dependencies.md#checking-the-age-of-git-pins) during offline acceptance.
  Preserve local edits and restore the original manifest if installing or removing the lock fails.
- Send the proposal and missing snapshots to another project without Git and reproduce the reviewed command and component builds after acceptance.
  Check the [installed upgrade](self-checks.md#release-checks) from v0.34.0 on Linux amd64, Linux ARM64 and Apple Silicon macOS.

The [candidate](https://github.com/dialect-x/dx/actions/runs/52728435664) at `eccaaa281` passed on all three platforms.
The Apple Silicon job needed a second request for a runner.
Each upgrade reproduced the selected revisions and both preview builds after offline acceptance.
The [release](https://github.com/dialect-x/dx/actions/runs/52733360892) verified the same revision and all four candidate files before reusing the results.
Both public download routes matched and the public compiler reproduced the toolchain archive.

## v0.36.0 release milestone

[Run a bounded loopback service on every native host](https://github.com/dialect-x/dx/milestone/45).
[Retry a failed order check](../../releases/v0.36.0.md) without publishing another change.
Copy one editable service, check it in memory and serve clients with a fixed number of connections and a deadline for each exchange.

- Enforce independent TCP connect and listen grants on Linux amd64, Linux ARM64 and Apple Silicon macOS.
  Exercise native executables and installed scripts with the [same loopback protocol](network.md#loopback-tcp).
- Use a typed HTTP client that separates invalid requests, transport failures and malformed responses.
  Verify in-memory exchanges and check unused imports on a standalone command.
- Handle partial messages and disconnects without retrying a completed operation.
  Exercise [a slow subscriber](concurrency.md), retry the publication after a guarded cancellation and reject stale acknowledgements.
- Run a fixed lint or test command under [time and output limits](launcher.md#timed-process-capture).
  Leave work queued on failure and confirm only the delivery that succeeded.
- Copy the editable project and run its tests after [upgrading from v0.35.0](self-checks.md#release-checks) without Node.
  Verify the installed server and client and reuse the port after shutdown on all three native runners.

The [candidate](https://github.com/dialect-x/dx/actions/runs/52740893230) at `8f78ab73b` passed on all three platforms.
Apple Silicon needed a second runner request.
The installed service kept a failed check queued and retried it successfully after the fix.
The [release](https://github.com/dialect-x/dx/actions/runs/52746038924) verified the revision and all four candidate files before reusing those results.
The public compiler reproduced both interfaces, all evaluation helpers and the complete archive.

## v0.37.0 release milestone

[Replay an interactive application across WasmGC hosts](https://github.com/dialect-x/dx/milestone/46).
[Play Dusk Ferry](../../releases/v0.37.0.md) and try the installed commands.
Steer a ferry in an offline page, exchange recordings with Wasmtime and change the pilot without changing the simulation.

- Keep the voyage state and controls in dX and verify both wins and missed deadlines.
  Reach a given tick independently of the display rate and confirm that drawing a frame leaves the state intact.
- Give two interchangeable pilots the same generated WIT contract.
  Reject an invalid decision before publishing a recording and stop a looping pilot under a budget.
- Run the same ferry module in the browser and Wasmtime and compare every tick of both recordings.
  Exercise pause, manual takeover, save, import and rejection of a corrupted recording.
- Build the [standalone applications](https://github.com/dialect-x/app) with an installed compiler and build dX without downloading those applications.
- Open a terminal session with `dx`, keep piped input explicit and provide readable help, installation diagnostics and [agent skill setup](../guide/installation.md#install-the-dx-skill).
- Ship an [editable application](../guide/installation.md#play-dusk-ferry) with its browser host, source dependencies and WIT files.
  Build the offline page and replay a recording without Node or Git after an upgrade from v0.36.0 on all three native platforms.

The [candidate](https://github.com/dialect-x/dx/actions/runs/52770322014) at `159379fdc` passed on Linux amd64, Linux ARM64 and Apple Silicon macOS.
The two pilots finished on ticks 625 and 629 in both hosts.
The [release](https://github.com/dialect-x/dx/actions/runs/52772966714) reused the native checks after matching the revision and all four files.
The public compiler reproduced the command, adapter, 70 evaluator helpers and archive.

## v0.38.0 release milestone

[Build, revise and share a command from a fresh installation](https://github.com/dialect-x/dx/milestone/47).
Start with an editable command, check an argument change before saving it and give someone a portable program that only needs Wasmtime.

- Copy a project with typed arguments, help and tests into a new directory using the installed tools offline.
  Keep an existing project intact when the destination is occupied.
- Use `dx check .`, `dx run .` and `dx build .` for a single command.
  List ambiguous commands and preserve workspace limits, explicit target selection and existing output on failure.
- Catch a regression with the project's tests before writing an edit.
  Check that a valid change updates help, completion and execution together.
- Compare source execution with a portable Wasm command in a separate directory.
  Check arguments, output, error status and completion without the original project or compiler.
- Measure repeated checks and builds on a real application and compare default and named targets after edits.
  Repeat the installed walkthrough after upgrading from v0.37.0 on both native Linux architectures and Apple Silicon macOS without Git, Node or a native SDK.

The [candidate](https://github.com/dialect-x/dx/actions/runs/52810055458) at `d01f9b715` passed on Linux amd64, Linux ARM64 and Apple Silicon macOS.
The [release](https://github.com/dialect-x/dx/actions/runs/52814810095) matched the revision and all four files.
The public compiler reproduced the command, adapter, 70 evaluator helpers and archive.
The [installed example](../../releases/v0.38.0.md) passed the original and revised tests and ran in a separate directory with Wasmtime alone.

## v0.39.0 release milestone

[Navigate, test and build a project from an editor](https://github.com/dialect-x/dx/milestone/48).
Open a project on desktop or the web, trace a call, fix a failing test and share a verified Wasm build.
Other editors can use the same language server over stdio.

- Install the VS Code extension and a standalone language server from checksummed downloads.
  Compare native Linux amd64 and ARM64 builds and open a fresh project without any global dX installation.
- Follow an imported function to its definition and find its callers in open and closed files.
  Exercise aliases, same-name exports, unsaved edits, standard-library sources and external file changes.
  Measure first and repeated searches on a real project and check the exact locations.
- Show a failing test at its source and rerun the corrected test from the editor.
  Require an explicit request to run project code and keep project execution disabled in untrusted folders.
- Compare the editor's Wasm output with the same project built by the matching CLI release.
  Check offline reuse, refusal of an invalid compiler download and recovery after an interrupted update.

The [second candidate](https://github.com/dialect-x/dx/actions/runs/52881976333) passed on native Linux amd64, Linux ARM64 and Apple Silicon macOS.
The [release](https://github.com/dialect-x/dx/actions/runs/52884431442) reproduced all eight files at `ead5f7160`.
The versioned and latest downloads matched the local builds.
The [editor walkthrough](../../releases/v0.39.0.md) produced identical Wasm from the CLI, desktop and web.
The public compiler rebuilt the command, adapter, 70 evaluation helpers and toolchain archive.

## v0.40.0 release milestone

[Check and rename a project API across its callers](https://github.com/dialect-x/dx/milestone/49).
Preview an unsaved change, find the affected callers and rename the function from the editor.
Use the same project for the terminal preview, the editor and the final build.

- Check unopened commands and tests against unsaved entries and imports without executing them.
  Compare diagnostics with independent checks, report errors once at their source and identify skipped entries.
- Recheck affected callers after an edit, creation, deletion or change to a manifest or lock.
  Compare repeated checks with fresh results, including closing an unsaved file.
- Include declarations, separate exports, imported calls, function values and tests in a rename.
  Preserve import aliases, shadows, comments, strings and quoted host names.
  Flag changes to automatic Wasm export names.
- Reject incomplete checks, edits outside the workspace and changes that redirect a reference even if the caller still type-checks.
  Check shared files from all import roots.
- Check cancellation, concurrent edits and workspace trust on desktop, the web and a standalone language server.
  Compare the terminal preview with the editor edits, run the tests and compare all four command builds before and after the rename.

[Try an unsaved edit](../guide/cli.md#check-all-callers-before-saving) with `dx check --all` or [check the workspace](../../plugins/vscode/README.md#check-a-project-before-saving) in VS Code.
The [project rename](../guide/cli.md#preview-the-rename-across-callers) updates four uses including the declaration.
The [compiler benchmark](../../bench/editor.md#renaming-an-exported-function) compares the same 140 edits across 31 files.

The [candidate](https://github.com/dialect-x/dx/actions/runs/52963387959) passed on native Linux amd64, Linux ARM64 and Apple Silicon macOS.
The [release](https://github.com/dialect-x/dx/actions/runs/52966915260) reproduced all eight files at `b0d20306c`.
The public compiler rebuilt both compiler interfaces, 70 evaluation helpers and the toolchain archive.
The [walkthrough](../../releases/v0.40.0.md) covers the CLI preview and the project rename in [dialect-X 0.2.0](https://github.com/dialect-x/dx/actions/runs/52967545908).

## v0.41.0 release milestone

[Apply a reviewed project rename from the terminal](https://github.com/dialect-x/dx/milestone/50).
Let a user or coding agent inspect a proposed rename, apply the reviewed changes together and verify the resulting project without an editor.

- [Find the references](../../.claude/skills/dx/references/commands/types.md#find-project-references) to an exported function before choosing its new name.
  Compare every source digest and span with the preview on a [151-file project](../../bench/editor.md#renaming-an-exported-function).
- Keep the default preview read-only and separate review from writing.
  Show the changed lines and any automatic Wasm export warning when [reviewing a saved preview](../guide/cli.md#apply-a-reviewed-rename).
  Verify the proposed edits against a fresh check of the saved project before changing any file.
- Reject a changed source, redirected call, extra caller or modified proposal.
  Check workspace boundaries, links, non-ASCII identifiers and paths with spaces.
- Preserve unrelated bytes and file permissions.
  Exercise failures during staging and replacement, check recovery and keep a concurrent edit intact.
- Use a packaged CLI outside the checkout to rename a function shared by a command and its tests.
  Compare the saved result with the editor and verify the same test results, command behavior and explicit Wasm names.

The [candidate](https://github.com/dialect-x/dx/actions/runs/52993391489) passed on native Linux amd64, Linux ARM64 and Apple Silicon macOS.
The [release](https://github.com/dialect-x/dx/actions/runs/52995846852) reproduced all eight files at `76228b7d9`.
The published compiler rebuilt both compiler interfaces, 70 evaluation helpers and the extracted toolchain.
Try the [installed rename walkthrough](../../releases/v0.41.0.md) and compare it with **F2** in [dialect-X 0.2.1](https://github.com/dialect-x/dx/actions/runs/52996439322).

## v0.42.0 release milestone

[Run the tests affected by a project change](https://github.com/dialect-x/dx/milestone/51).
Find and run the tests for a saved or unsaved edit from the terminal and VS Code.
Let a developer verify a change without guessing which test files depend on it.

Try the [terminal preview](../guide/cli.md#test-a-change) and [Test Explorer](../../plugins/vscode/README.md#run-affected-tests) with dX v0.42.0 and dialect-X 0.3.0.
The [package comparison](../../bench/tests.md#previewing-tests-after-a-change) follows a change to a shared list box through GUI and terminal callers.

- Preview the selected tests, then run those same cases from an installed CLI outside any Git checkout.
  Match direct and transitive dependencies across loose files, libraries and pinned packages.
- Explain which input selected each suite.
  Combine several inputs with a test name filter and preserve discovery order and exit status.
  Accept NUL-terminated changed paths from build jobs independently of the suite list.
  Check an empty change set, a truncated final path and input larger than the system argument limit.
- Use the same dependency information on a first run and a repeat.
  Check edits, newly present manifests, missing inputs, lock changes, moved imports and a damaged cache.
  Keep a full test run independent of every partial run.
- Use one [draft import](tests.md#selecting-tests-before-saving) for discovery and execution in the terminal.
  Test a revision that repairs a broken or missing module and verify that saved listings and suite tables stay unchanged.
- Select affected suites in VS Code, including closed callers of open files.
  Cover unsaved changes, cancellation and a stale selection in both desktop and web extension hosts.
  Compare the test ranges and results of marked examples under CRLF with the terminal.
- Compare the names with unfiltered discovery on a real collection.
  Measure first and repeated requests and publish the commands for reproducing the comparison.

The [candidate](https://github.com/dialect-x/dx/actions/runs/53015294293) passed on native Linux amd64, Linux ARM64 and Apple Silicon macOS.
The [release](https://github.com/dialect-x/dx/actions/runs/53018681767) reproduced all eight files at `90865fa75`.
The public compiler rebuilt both compiler interfaces, 70 evaluation helpers and the extracted toolchain.
Try the [affected test walkthrough](../../releases/v0.42.0.md) with [dialect-X 0.3.0](https://github.com/dialect-x/dx/actions/runs/53019288534).

## v0.43.0 release milestone

[Run one typed service from scripts, agent tools and loopback clients](https://github.com/dialect-x/dx/milestone/52).
Expose the same dX functions as a command, JSON-RPC methods, MCP tools and local HTTP or WebSocket requests.
Keep the catalog reusable outside the dX launcher.

- Start with an installed offline example and run its tests.
  Check a standalone file, a multi-module project, a workspace and a locked dependency from an independent client.
  Preserve application sources and pass command arguments through unchanged.
- Show the method names, required fields and help before invocation.
  Diagnose a missing export or mismatched handler at its source before accepting a connection.
  Keep argument validation and result encoding consistent across transports.
- Negotiate MCP initialization before exposing tools.
  Check notifications, useful protocol errors and recovery with a real client.
- Limit listeners to the requested loopback port, connection count and timeout.
  Test HTTP framing, fragmented WebSocket messages and raw TCP with clients that wait for a reply before continuing.
- Exercise a second service outside the compiler checkout with the published package API.
  Verify the packaged CLI and its examples on Linux amd64, Linux ARM64 and Apple Silicon without a network fetch at launch.

The [greeting service](../guide/service.md) now runs from an offline copy with the [pinned service library](https://github.com/dialect-x/pkg/tree/2ee3befee147570cde603cbedabe6046fc2063c423ab14933c1e199737739eef/incubator/protocol/service).
The first command checks passed on [Linux ARM64](https://github.com/dialect-x/dx/actions/runs/53021180035) and [Apple Silicon](https://github.com/dialect-x/dx/actions/runs/53021184145).
[Outline](https://github.com/dialect-x/app/blob/7e9c989cc44df70a9dcd16eeba7eb9bcb762f9cf07580e1e247b731ff86d4cfb/app/README.md#outline-as-a-service) passed the same requests with local workspace dependencies and [locked Git sources](../guide/service.md#use-a-git-dependency).
The Python MCP client 1.30.0 received structured results and matching JSON text.
An independent comparison over 200 modules checked 353 results and 447 expected errors.
The installed [service checks](../../tests/commands/service.sh) also cover a single file and a disconnected Git pin.
The checkout suite passed on [Linux ARM64](https://github.com/dialect-x/dx/actions/runs/53024921185) and [Apple Silicon](https://github.com/dialect-x/dx/actions/runs/53024917803) after the standalone launch fix.
The registry now follows [explicit nested dependencies](dependencies.md#selecting-affected-packages) in the copied project.
For [nested services](../guide/service.md#write-a-service), the workspace check selects the requested module even if another file has the same name under the library's source root.

The [native candidate](https://github.com/dialect-x/dx/actions/runs/53029566504) passed on all three hosts.
The [release build](https://github.com/dialect-x/dx/actions/runs/53031942538) reproduced the four downloads and their checksums.
Try the [service walkthrough](../../releases/v0.43.0.md) with [dialect-X 0.3.1](https://github.com/dialect-x/dx/actions/runs/53032477421).

## v0.44.0 release milestone

[Repeat local commands and test the changes in a working tree](https://github.com/dialect-x/dx/milestone/53).
Keep the time from an edit to a useful result short for scripts, services and projects with multiple suites.

- Reuse a verified command across service calls while preserving each invocation's input, arguments and grants.
  Measure first and repeated calls and exercise dependency changes and failed builds.
- Preview and run tests for changes in a Git working tree, including staged edits, untracked files, moves and deletions.
  Compare with a chosen commit and explain the selection.
  Keep explicit file selection available without Git.
- Follow edits through a failing test and a successful repair without restarting the test command.
  Include changes to helpers, test files and library manifests.
  Check interruption and cleanup, new tests and removal of obsolete results.
- Compare the selected tests with independent fresh runs in a multi-library workspace.
  Verify the installed commands on Linux amd64, Linux ARM64 and Apple Silicon.

The [second candidate](https://github.com/dialect-x/dx/actions/runs/53047594396) passed on all three native hosts.
The [release workflow](https://github.com/dialect-x/dx/actions/runs/53049824296) matched the same revision and files.
Both public download routes matched all eight files and the published compiler reproduced the toolchain.
Try the [Git and watch examples](../../releases/v0.44.0.md) or [rerun tests on save](../../plugins/vscode/README.md#rerun-after-a-save) in dialect-X 0.4.0.

## v0.45.0 release milestone

[Find commands and choose project targets from the terminal](https://github.com/dialect-x/dx/milestone/54).
Give people and tools the same command names, options and usage examples in the checkout and after installation.

- Look up a command by name, purpose or option with `dx help --commands`.
  Match literal text and offer structured output for tools.
  Compare every entry with the command's help page.
- List command and component targets from a local project and show how to use each one.
  Reuse the same target information for interactive completion without building an entry or fetching dependencies.
- Set up Tab completion for Bash, Zsh and Fish from the installed launcher.
  Offer commands, flags, values, packaged examples, standard modules, their members and matching project targets.
  Leave application arguments and ordinary file completion to the right handler.
- Diagnose launcher conflicts and missing prerequisites with `dx doctor`.
  Check a small function with the selected compiler and Wasmtime without loading a project.
- Check the documented steps on real projects and compare the results with direct invocations.
  Measure first and repeated requests and check the packaged workflow without Node on Linux amd64, Linux ARM64 and Apple Silicon.

The [candidate](https://github.com/dialect-x/dx/actions/runs/53062095876) passed on all three native hosts.
The [final build](https://github.com/dialect-x/dx/actions/runs/53064585119) matched the candidate revision and files.
All eight public downloads matched the local package on both routes.
The public compiler reproduced both compiler interfaces, all 70 evaluation helpers and the complete tool archive.
Try the [project and completion examples](../../releases/v0.45.0.md) or follow a call in runnable documentation with [dialect-X 0.5.0](../../plugins/vscode/README.md#rename-an-exported-function).

## v0.46.0 release milestone

[Explore library calls at the prompt and in the editor](https://github.com/dialect-x/dx/milestone/55).
Find a function, inspect its parameters while writing a call and try it in a single interactive session.

- Start with `dx`, find a function by keyword and read its installed documentation at the prompt.
  Keep ordinary command help and the terminal instructions in sync.
- Import a standard module, inspect the active list and restore the starting imports.
  A failed addition must leave the current list usable.
- Check one expression with `:type` without running it, even after evaluating identical source.
  Keep multiline editing, cancellation and execution deadlines working.
- Inspect a bounded prefix of an iterator with `:take`.
  Check its original source positions and prove that the next element is never requested.
- Exercise the installed portable and native prompts with Node blocked.
  Keep piped input and JSON streams compatible and verify the workflow on Linux amd64, Linux ARM64 and Apple Silicon.
- Show the [active parameter](../../plugins/vscode/README.md#check-a-call-as-you-type) in unfinished calls and pipelines.
  Offer labels that fit the arguments on both sides of the cursor and follow changes to unsaved imports.
  Test the standalone language server and both VS Code hosts with the shared [LSP library](../../support/vendor/lsp).

The [third candidate](https://github.com/dialect-x/dx/actions/runs/53079494409) passed on native Linux amd64, Linux ARM64 and Apple Silicon after fixing watch scans during saves.
The [release](https://github.com/dialect-x/dx/actions/runs/53081341859) reproduced all eight files.
Try the [prompt session and editor walkthrough](../../releases/v0.46.0.md).

## v0.47.0 release milestone

[Find and fix unread names before saving](https://github.com/dialect-x/dx/milestone/56).
Check the same edit at the command line and in a language client without saving or executing the program.

- Read one unsaved entry at its project path with `dx lint --stdin-file`.
  Keep the normal imports, rules, exit statuses and source ranges for that revision.
- Distinguish parameters, direct local bindings and pattern names in checked snapshots.
  Keep the default report readable by existing clients and share the analysis through `dialect-x/pkg`.
- Make unread name warnings opt-in for live buffers and workspace checks, including closed files.
  Cancel stale work when the source, a dependency or the setting changes.
- Preview a checked change in the terminal and offer a versioned quick fix in the editor.
  Preserve initializers, labels, type annotations, captured values and patterns.
  Reject invalid proposals before printing source or sending edits.
- Compare the packaged CLI and server on the same project with unsaved edits, shadowing and non-ASCII names.
  Exercise the desktop and web extension hosts and check the installed workflow on Linux amd64, Linux ARM64 and Apple Silicon.

The [second candidate](https://github.com/dialect-x/dx/actions/runs/53121535898) passed on native Linux amd64, Linux ARM64 and Apple Silicon.
The [release](https://github.com/dialect-x/dx/actions/runs/53123517993) used the same revision and reproduced all eight files.
Try the [station example](../../releases/v0.47.0.md) and compare the two calls before and after the fix.

## v0.48.0 release milestone

[Trace unit mismatches and repeated encodings across calls](https://github.com/dialect-x/dx/milestone/57).
Compare the same annotated calls in a terminal and an editor, then follow each warning to the code that produced the value.

- Use one checked view of calls and their bindings for unit and encoding checks.
  Share the rules and annotation locations through `dialect-x/pkg`.
  Keep the default reports compatible with existing clients.
- Let language clients opt into these warnings independently of unread names.
  Link each warning to its inputs and call sites, including unsaved files and imported functions.
  Point to invalid annotations at their definitions.
- Retire stale warnings after an edit or a settings change.
  Keep incomplete traces quiet and explain the missing evidence on request in the terminal.
  Preserve checked fixes for unrelated unread names.
- Reduce the cost of checking many files in a directory.
  Compare diagnostics, output order and failures with single-file checks and measure the change on real projects.
- Walk through an example with the packaged CLI, an external language client and both VS Code hosts.
  Verify the installed workflow on Linux amd64, Linux ARM64 and Apple Silicon.

The [candidate](https://github.com/dialect-x/dx/actions/runs/53150039353) passed on Linux amd64, Linux ARM64 and Apple Silicon.
The [final tag](https://github.com/dialect-x/dx/actions/runs/53152543177) reproduced the candidate files and both public download routes served the same bytes.
Try the [job URL example](../../releases/v0.48.0.md) in the terminal or with dialect-X 0.8.0.

## v0.49.0 release milestone

[Explore project APIs in a running prompt](https://github.com/dialect-x/dx/milestone/58).
Try a function from a project, inspect its public API and see how a change affects the next call without restarting the session.

- Let `dx eval` read modules from an explicit workspace in the terminal, in one-shot queries and over a pipe.
  Support loose sources, library source roots and locked dependencies with the same visibility rules as a caller.
- Choose a nested project inside the grant when a dependency lives beside it.
  Keep standard imports separate and leave expressions without host access.
- Find a public definition in the active imports and read its signature and documentation at the prompt.
  Try a result with `:type` or collect a few iterator items with `:take`.
- Recheck changed sources, manifests and locks between requests.
  Preserve the active imports after an error and recover after a repair.
  Measure repeated calls and edits on a real project.
- Try the same public call before saving in VS Code on desktop and the web.
  Check unsaved imports, cancellation and recovery with the bundled Wasm compiler.
  Follow a standard definition back to its callers in a second language client.
- Run the walkthrough with an installed compiler offline, with Node blocked, on Linux amd64, Linux ARM64 and Apple Silicon.

The [candidate](https://github.com/dialect-x/dx/actions/runs/53165413737) passed on Linux amd64, Linux ARM64 and Apple Silicon.
The [final tag](https://github.com/dialect-x/dx/actions/runs/53167961465) reproduced all eight files and both public download routes served the same bytes.
Try the [offer example](../../releases/v0.49.0.md) with a saved edit at the terminal or an unsaved edit in dialect-X 0.9.0.

## v0.50.0 release milestone

[Start a project and try its first packages before accepting them](https://github.com/dialect-x/dx/milestone/59).
Start with an empty directory, build a command and try a dependency change against it while the saved project still works.

- Create a named command or library with a small module and a runnable test.
  Show the command in help and shell completion and leave existing directories untouched.
- Create the same project in VS Code on desktop and the web.
  Run a command with literal arguments, follow unsaved edits and verify the status and both text streams.
- Add a local dependency and a Git package to an offline proposal without editing the manifest by hand.
  Support nested package directories and updates to existing pins in the same proposal.
  Keep comments and reject conflicting aliases before publishing the draft.
- Explore the proposed modules at the prompt and in scripts before acceptance.
  Keep resolution relative to the live project, distinguish a missing draft lock from the saved lock and detect changes between calls.
- Compare the plan, resolve the proposed dependencies, test a caller and accept the reviewed inputs offline.
  Reproduce the result from a fresh installation with Git unavailable after transfer.
- Exercise an independent package collection and the public dX registry with the same commands.
  Run the installed walkthrough with Node blocked on Linux amd64, Linux ARM64 and Apple Silicon.

The [candidate](https://github.com/dialect-x/dx/actions/runs/53185712830) passed on Linux amd64, Linux ARM64 and Apple Silicon.
The [final tag](https://github.com/dialect-x/dx/actions/runs/53189931634) reproduced all eight files and both public download routes served the same bytes.
[Create two projects](../../releases/v0.50.0.md) and try a local dependency or [build an HTML greeting](../guide/first-package.md) with a Git package and take it offline.

## v0.51.0 release milestone

[Inspect and refactor function arguments across a project](https://github.com/dialect-x/dx/milestone/60).
See which parameter receives a value, add a label to make a call clearer and rename the parameter without changing the values passed by callers.

- Resolve a label to its parameter and show the input type expected at this call.
  Cover reordered arguments, generic specializations, optional inputs, default values, pipelines and early exits.
- Show optional parameter hints at positional arguments in the editor.
  Use the checked argument order to insert an explicit label where the language permits one.
  Skip implicit receivers, omitted inputs and arguments that are already named.
- Find references from a declaration, a body read or a caller.
  Distinguish another function's labels, record fields and a local argument with the same name.
- Preview, review and apply a parameter rename across the project.
  Preserve positional inputs, omitted arguments, host export names, unrelated prose and the colon before each label.
  Include marked examples and parameter documentation and reject collisions, capture and stale plans.
- Use the same checked locations and edits in VS Code on desktop and the web and in a standalone language server.
  Exercise unsaved imports, changing declarations and versioned edits in a real editor.
- Run the revised callers and compare their results with the originals.
  Exercise an installed toolchain, a real multi-file project and the rejection cases on the native release runners.

The [second candidate](https://github.com/dialect-x/dx/actions/runs/53205090237) passed on Linux amd64, Linux ARM64 and Apple Silicon.
The [final tag](https://github.com/dialect-x/dx/actions/runs/53207685440) reproduced all eight files and both public download routes served the same bytes.
[Rename a parameter](../../releases/v0.51.0.md) across declarations, documentation and calls or [insert argument labels](../../plugins/vscode/README.md#insert-an-argument-label) in VS Code.

## v0.52.0 release milestone

[Find an exported function and add its import](https://github.com/dialect-x/dx/milestone/61).
Start with a qualified call, find a module that provides it and check the import before editing the file.

- Find public functions in the standard library and in local source.
  Show the module path, signature and documentation and keep private functions out of the results.
- Preview a single import from the command line and apply it only after the revised entry passes type checking.
  Support an explicit alias, a library workspace and an unsaved buffer with its own file name.
- Offer a Quick Fix for a missing import in the editor.
  Complete a qualified name with its import in one edit and show which module supplies each choice.
  Keep distinct choices for a local module and a standard module with the same name.
- Share the insertion rules across the terminal, VS Code on desktop and the web and a standalone language server.
  Preserve script headers, documentation, comments and line endings.
  Check unsaved revisions and refuse conflicting names, stale edits and duplicate imports.
- Exercise a small project from an installed toolchain.
  Follow the imported call to its definition and run it without fetching a dependency or changing a manifest.

The [second candidate](https://github.com/dialect-x/dx/actions/runs/53218998849) passed on Linux amd64, Linux ARM64 and Apple Silicon.
The [final tag](https://github.com/dialect-x/dx/actions/runs/53222007135) reproduced all eight files and the versioned and latest downloads matched the local build.
[Compare two providers](../../releases/v0.52.0.md) in the terminal or [add a missing import](../../plugins/vscode/README.md#add-a-missing-import) in the editor.

## v0.53.0 release milestone

[Build and run project tasks with a pinned toolchain](https://github.com/dialect-x/dx/milestone/62).
Run a task in a project with its own copy of dX and pass data between the programs it starts.

- Install and upgrade a pinned release in a project directory, including one with spaces.
  Check the selected copy from outside the project and leave the user's home installation untouched.
- Connect granted executables with operating system pipes and pass the chosen working directory and environment to each stage.
  Report exits and signals in stage order, handle an early reader exit and clean up after a failed launch.
- Return the full Unix status byte from a native command and document the portable runtime's limit.
- Reuse verified work when a project supplies its own compiler.
  Compare repeated runs with a fresh build and change the compiler and project inputs separately to check invalidation.
- Select the project release in VS Code and run tests without changing the default compiler.
  Check offline reuse and reject a damaged copy before it can run.
- Exercise the workflow with a small task runner on the installed toolchain.
  Stream more than a pipe buffer, check a failed task and repeat a successful task offline.

## v0.54.0 release milestone

[Bring a complete dX toolchain to an offline project](https://github.com/dialect-x/dx/milestone/63).
Start a project on a machine without Wasmtime and take the same tools to a machine without a network connection.

- Use an existing Wasmtime or install a private, verified copy with dX.
  Keep the shell and the search path granted to programs unchanged.
- Offer a native setup with the matching validator, Wasmtime C API and script runner.
  Build a standalone command with the installed tools and a local C compiler.
- Save a release with the host archives for Linux amd64, Linux ARM64 or Apple Silicon macOS.
  Let the source machine prepare the files for a different host without executing its tools.
  Copy the installed release offline even after switching back to an earlier launcher.
- Install the saved release offline, run a project task and test it in a directory with spaces.
  Reject incomplete downloads, wrong platforms and changed files before switching the launcher.
- Reuse verified downloads and unchanged tools during upgrades.
  Use `dx doctor` to identify damaged tools and check repairs, switching back to system tools and recovery after a failed upgrade.
- Select the saved compiler in a fresh VS Code workspace without contacting GitHub.
  Compare desktop and web builds with the command line and repair a damaged selection offline.

## v0.55.0 release milestone

[Find and try a package from a pinned Git registry](https://github.com/dialect-x/dx/milestone/64).
Choose a dependency by its declared API, try it in a project and review the exact changes before accepting it.

- Find a package by name, exposed namespace and subject in an ordinary checkout or at a full Git commit.
  Use the same report format and directory rules for any repository layout.
- Turn one unambiguous result into a proposed dependency and inspect the proposed manifest before resolving it.
  Show matching directories when names repeat and leave the project untouched on an empty or ambiguous search.
- Check imports, run a test and compare the lock against the accepted project.
  Keep changes in the proposal until explicit acceptance and show the offline path to repeat the build.
- Exercise a registry with thousands of packages and compare local results with the committed tree.
  Verify both Git object formats, a repository with spaces, nested fixtures and unrelated broken source files.
- Link a client through an exported WIT interface that uses nested package types.
  Keep unrelated provider functions private and check both the callable component and its printed WIT.
- Open the correct package from a multi-root workspace in VS Code and another language client.
  Include unsaved declarations, skip nested fixtures and compare the directory list with the terminal.
- Build and preview finite generic records that repeat a parameter inside and beside a wrapper.
  Keep rejection tests for cycles that wrap a parameter on every trip.

[Try the package workflow](../../releases/v0.55.0.md) from an empty directory.

## v0.56.0 release milestone

[Trace a dependency and review its removal offline](https://github.com/dialect-x/dx/milestone/65).
Explain how a package reaches a project and check what would break before removing a direct dependency.

- Show the chains of nicknames that keep a library reachable in the current or proposed project.
  Keep aliases distinct and support text and JSON for editable paths and Git pins.
- Remove one or more direct dependencies from a proposed manifest without rewriting unrelated declarations.
  Combine removals with other edits and reject conflicting requests before publishing the proposal.
- Resolve the remaining graph from the accepted lock and installed snapshots with Git blocked.
  Keep shared libraries, check repository permissions and remove the last lock only when no Git pins remain.
- Compare the locks, catch a remaining import and run the repaired project’s tests as a directory before acceptance.
  Skip nested libraries during test discovery and prove that stale inputs or damaged snapshots leave the installation untouched.
- Let the test and dependency review commands accept common option orders.
  Keep command help and completion in step and preserve the boundary between options and user data.
- Check all sources against a proposed manifest or lock, including an in-memory revision.
  Keep generated files and nested libraries out of the check.
- Follow a local dependency nickname or path to its provider and find the direct consumers of a package in VS Code and the standalone language server.
  Distinguish duplicate names by path, honor unsaved buffers and stop when the workspace changes.

[Try the offline removal workflow](../../releases/v0.56.0.md) from an empty directory.

## v0.57.0 release milestone

[Run a pipeline from an editable prompt](https://github.com/dialect-x/dx/milestone/66).
Build a dX command that works with piped input or an explicitly granted terminal.

- Give each stage of a literal argv pipeline its own environment edits and ordered standard stream actions.
  Preserve directory and program grants, report the failing stage and clean up after a partial launch.
- Read bounded lines from a controlling terminal, distinguish cancellation from EOF and preserve completed multiline entries in memory.
  Check Unicode edits and repeated interrupts under a pseudo-terminal and restore the original terminal settings.
- Replace a UTF-16 range by absolute offsets without splitting a surrogate pair or a CRLF line ending.
  Keep unrelated source units intact during incremental editing in the library and language server.
- Exercise the command from source and as a native executable.
  Demonstrate file redirection in the project tasks example and keep the existing batch path independent of a terminal.

## v0.58.0 release milestone

[Launch a project command and manage its jobs](https://github.com/dialect-x/dx/milestone/67).
Run a selected command from another project while keeping control of the current terminal.

- Let a caller select the project and command target explicitly.
  Preserve the invoking directory, stdin, program and directory grants, arguments and exit status even inside a different project.
- Read a bounded record from stdin and let the next stage consume the remaining bytes.
  Check a pipe with the writer still open and a file larger than the runtime’s input buffer.
- Capture a bounded result from a typed pipeline under the same grants and keep every status in launch order.
  Check stream action order, exact limits and cleanup after overflow.
- Start a pipeline as a job in an invocation-local scope.
  Hand the terminal to a foreground group, observe stops and per-stage outcomes and resume a job in the foreground or background.
- Capture a foreground pipeline under the same limit and return the terminal on an interrupt or stop.
  Discard partial output without changing other jobs in the scope.
- Preserve terminal settings across stops, collect children during input waits and clean up failed launches and unfinished jobs on scope exit.
  Check these transitions with a controlling pseudo-terminal.
- Demonstrate the workflow with an ordinary dX command.
  Keep command parsing and job selection in dX and leave expression evaluation unchanged.
  In the [tasks walkthrough](../guide/scripts.md#read-a-report-and-its-names-from-one-pipe), start a command from a separate directory, pipe a header and names into `stream` and use `jobs` to save a background report while the foreground one is stopped.

## v0.59.0 release milestone

[Process a batch of files with bounded pipelines](https://github.com/dialect-x/dx/milestone/68).
Run a project command over several input files and produce one output without reopening it for each report.

- Open grant-relative streams once for a callback and its children.
  Let a command consume a header before a stage reads the rest.
  Restore the enclosing descriptors after failure, interruption or a nested call.
- Supply bytes to any stage or a shared callback without a directory grant.
  Preserve binary data, apply actions in order and leave the caller’s input available.
- Run a typed pipeline with one monotonic time budget across all stages.
  Bound captured output separately, retain ordered statuses on success and stop unfinished groups on timeout or overflow.
- [Capture one callback’s stdout](../../.claude/skills/dx/references/commands/processes.md#capturing-a-whole-callback) across dX writes and several synchronous pipelines.
  Keep the callback result, reject overflow without partial output and restore the enclosing streams.
- [Select several report files](../guide/scripts.md#combine-several-report-files) and set a time budget on the command line.
  Make errors identify the failing input, distinguish invalid data from a timeout and avoid writing a partial captured report.
- Verify the workflow with a copied project, a native executable and an offline installation.
  Exercise missing grants, ordered redirection, a busy writer and a child that outlives its parent on Linux and Apple Silicon.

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
The [analysis rules](https://github.com/dialect-x/pkg/blob/1b355beef9e670dfdec206e2613199f59b961fef37a57924f7d0c952ed1b1e86/incubator/tooling/analysis/README.md) use the compiler for resolved names, calls and source locations.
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
| [Organization and website](../../spec.md#organization-and-website) | [v0.11.0 toolchain rebuilds](#v0110-release-milestone) | Rebuild the toolchain from a fresh `dialect-x/dx` checkout, pass offline integration checks with pinned packages and no application checkout and serve tested examples over HTTPS at `dialect-x.com`. |
| [Row-polymorphic host effects](../../spec.md#row-polymorphic-host-effects) | [v0.8.0 callback composition](#v080-release-milestone) and [v0.12.0 generic factories](#v0120-release-milestone) | Infer a shared row for a helper and its callback and [specialize it independently at each call across a library boundary](../../verify/helper-rows.md#independent-calls-across-a-library-boundary). |
| Performance and verification | [v0.7.0 reader heaps](#v070-release-milestone) | Track compiler time, binary size and runtime against the [WasmGC baseline](../../bench/README.md) and verify [integer widening](../../verify/arithmetic.md#integer-widening-proof) and [list constructor laws](../../verify/laws.md#list-constructor-laws). |

Track each feature with its dX spelling, validation rules and executable tests.
Exercise optional WebAssembly proposals with a runtime or validator that supports them.

# Reproducing the command and adapter

[Specification](../../spec.md) · [Bootstrap and distribution](index.md#bootstrap-and-distribution) · [Glossary](../glossary.md)

A fresh checkout needs one compatible WasmGC seed for its [first build](../guide/compiler.md#bootstrap-the-standalone-compiler).
Subsequent builds can use the local compiler.
Use the pinned release for the launcher and CI so a later release cannot change the result of checking out an older commit.
Run [the vendor checks](../../tests/commands/vendor.sh) with `tests/commands.sh vendor` to verify the [offline package copies](../../support/README.md#offline-packages) and test a fresh export from a local Git repository.
The shell bootstrap defaults to the checkout pin.
Keep local seeds usable offline.
Keep repeated builds and byte comparisons in verification.
Run `tests/commands.sh --compiler FILE.wasm --timings` to exercise the portable commands and mapped traps with the rebuilt command.
Select `launcher build-session search cold-tools search-reuse search-cache fix select-directory select-output select-source select-typed select span-pages span-corpus git-graph git-libraries source-map arithmetic-map` to check the standalone tools without rebuilding the compiler.
Select `libraries` for sibling workspace grants, local dependency edits and diamond imports.
Use `tests/commands.sh tree-tools` for [directory and manifest selection](../../tests/commands/tree-tools.sh) without Node.
Select `tree-query dependency-graph test-report completion format-errors` for tagged trees, dependency inspection and scripting tools.
Run `tests/commands.sh format-errors` for [formatter diagnostics and batch writes](../../tests/format-errors.sh) without Node.
A malformed file must leave earlier and later files untouched, including Markdown fences and CRLF separators.
Run `bash tests/test-report.sh` to [check the report CLI](../../tests/test-report.sh) with Node blocked.
The [dX verifier](../../verify/test-report.dx) checks the selected protocol names, CSV quoting, NUL-terminated completions and diagnostics.
The `test-report` command group compares the dX catalog with both [Wasm inventories](../../tests/wasm-groups.txt) without Node.
The `command-runner` group compares the names and order with the [mixed runner](../../tests/focused.mjs).
Select `remapped-references` to execute compacted commands with callbacks, tables, global aliases and host imports.

Select `command-exports deps type-query` for standalone export, dependency and editor checks.
Select `check-edits` for cache reuse, suggestions, propagation, annotations, specialization growth, associated types and derived traits.
Select `callback-edits` for local functions, constructors, bindings, exits and private results or `pattern-edits` for pattern changes.
Select `project-edits` for dependency changes, default arguments, recovery after invalid imports and the final request at end of input.
Use `--jobs 1` for a serial command run or `--list` to see the available groups.

On Linux x86-64, add `--native` to the `--compiler` run to exercise embedded commands, process execution and capability grants.
On Linux ARM64 and Apple Silicon, run `tests/commands.sh --native --compiler FILE.wasm clock process-host` with the [native build tools](../guide/scripts.md#native-build-tools).
The Linux ARM64 job and the manual Apple Silicon rehearsal run both groups after installing the SDK.
Use `tests/commands.sh --native --compiler FILE.wasm tcp listener` to check [loopback grants, framing and peer recovery](network.md#loopback-tcp).
Both ARM64 jobs also run `clock` and `process-host` on candidates to check the [child deadline](launcher.md#timed-process-capture) when a peer holds a pipe or closes both streams early.
The release workflow builds the script runners and runs these groups on ARM64 as well as Linux amd64.
Run `tests/run-wasm.sh --compiler FILE.wasm` for the complete standalone Wasm suite, including file imports, diagnostics and recovery.

Run `node tests/bootstrap.mjs SEED.wasm --native` to exercise the Wasm and command suites with a clean rebuild.
For a release built from an older seed, add `--save-command FILE.wasm` and pass that verified command to `tools/release.sh`.
The first build can still reflect the older compiler's code generation.

The primary CI job uses the same pinned command as a fresh checkout.
Change the version and digest together after verifying a milestone release against a clean local build.

Migrate pure behavior tests to named dX suites and retain host tests for independent oracles, wire formats, interop and process behavior.

Track the compiler build and the default toolchain separately.
Verify the build from a clean source tree with a trusted Wasm seed.
Run `./dx test --compiler dx.wasm compiler` and compile every example with that build.
Exercise the ordinary launcher from a fresh checkout without cached artifacts.
Cover build, run, test discovery, checking, type and definition queries, dependencies and source tools.
Check the full conformance suite including failing programs, diagnostic locations and host behavior.

## Release checks

Reserve version tags for deliberate milestones such as a working compiler transition or a substantial improvement to scripting.
Use the [release checklist](organization.md#publishing-a-milestone) to match the version to its GitHub milestone, acceptance checks and notes.
Run `gh workflow run compiler-release.yml --ref main` to rehearse an unversioned build on Linux amd64, Linux ARM64 and Apple Silicon macOS.
This manual check verifies the published roadmap, builds the package twice and tests the same archive on all three runners.
It also [times the installed test workers](../../bench/tests.md#installed-test-workers) with the same inputs on each machine.
The timings have no pass threshold and tagged releases skip this benchmark.

Run `gh workflow run compiler-release.yml --ref main -f linux_arm64_only=true` for a focused Linux ARM64 check.
The Linux amd64 verification job still builds and verifies the archive.
Only the native [Ubuntu ARM64 runner](https://docs.github.com/en/actions/reference/runners/github-hosted-runners#standard-github-hosted-runners-for-public-repositories) downloads it for testing.
The job checks the runner architecture, runs the [portable checkout](../../tests/checkout-portable.sh) without Node and compares one-shot and resident builds.
The Linux ARM64 job and the manual macOS rehearsal exercise the same six portable checkout groups.
They cover stdin, saved suites, library workspaces, batches, [cached Markdown examples](../../tests/commands/checkout-markdown.sh) and edits in a live session.
The Linux ARM64 job also reproduces the package, upgrades from the pinned seed and checks native executables, directory grants and [child processes](../../tests/process-host.sh) with the ARM64 Wasmtime SDK.
Manual rehearsals and numbered candidates run this job.
The [final tag](#checking-the-final-tag) can reuse these results when the tested files and commit match.

The [packaged terminal check](../../tests/terminal.py) on Apple Silicon starts bare `dx`, evaluates an expression and exits with Ctrl-D.
On all three release hosts the [prompt check](../../tests/commands/eval-prompt.sh) also replays the documented session through the same Python pseudoterminal and compares every reply.
On macOS the rehearsal runs [command fixtures](../../tests/command-groups.txt) that exercise physical paths, closed pipes, long substitutions and empty argument lists under Bash 3.2.
It also [filters saved tests and checks unsaved buffers](tests.md#unsaved-native-tests) with an explicit compiler.
With `sha256sum` and `wasm-tools`, the [portable checkout checks](tests.md#portable-test-execution) exercise stdin, saved suites, workspaces, batches, Markdown and live sessions.
The [saved suite check](../../tests/commands/checkout-suite.sh) edits a dependency and refreshes one range of a parallel listing.
It checks the [method models](../../verify/helper-rows.md) in the full inventory and compares the compiler's predictions with both sets of Wasm executions.
The downloaded compiler exercises [file inputs for wasm-tools](../../tests/fixture.mjs) and [fixed heap limits for JSON](../../tests/wasm/json/run.sh) on the same Mac.
The same runner uses the [checksum-verified SDK](../../.github/wasmtime-c-api.sh) to check [Apple Silicon executables and directory grants](../guide/scripts.md#native-build-tools).
The file checks exercise both the shared library and the static archive under a path containing a space.
The [label](../../tests/commands/component-string.sh), [viewport](../../tests/component-host.mjs) and [extension](../../tests/commands/extension.sh) checks link their C hosts against the same SDK.
The extension rejects malformed UTF-8 on both input and output.
The rehearsal accepts only `main` with `unreleased` in [tools/version.txt](../../tools/version.txt).
Only a pushed release tag can run the publication job.

Rehearse on the release runners with a numbered candidate such as `v0.6.0-rc.1`.
These tags run the full checks and skip the publication job.
Pushing a `vMAJOR.MINOR.PATCH` tag starts the [release workflow](../../.github/workflows/compiler-release.yml) to build, verify and publish the candidate.
The verification job builds from the pinned seed and compares two independently packaged copies of the same candidate.
It runs the [roadmap checker](../../tools/check-milestones.sh) with standalone Wasmtime before any native host SDK is available.
The candidate tag must match the single version in [tools/version.txt](../../tools/version.txt).
Between milestones the file contains `unreleased` and the [version command](../guide/installation.md#identify-the-compiler) prints the digest alone in a locally built archive.
The installer checks reject such an archive for a named release and give a private test copy a version to exercise tagged upgrades.
The default installer and project checks keep using the original package.
Run `tools/check-docs.sh --links --release vX.Y.Z` in the candidate checkout before publishing its notes.
The GitHub release page needs full URLs for repository files.
The [link checker](../../support/check-links.dx) verifies this tag's GitHub file, directory and raw content links against the checkout, including Markdown headings and source line numbers.
It skips other external URLs and examples inside code spans or fences.
The [download tests](../../tests/release-downloads.sh) exercise the same command with a local GitHub fixture and check that only the selected candidate may have an unpublished tag.

The candidate discovers and executes every suite, including compiler internals and features in `tests/standalone/` that the reference cannot parse.
Publication requires the Linux amd64 Wasm and command suites, Linux ARM64 checks and Apple Silicon installation and execution checks.
For a cancellation before the first step, [check runner availability](../../bench/tests.md#runner-availability) before retrying.
Both [ARM64 jobs](../../.github/workflows/compiler-release.yml) run `tests/checkout-portable.sh --test --jobs 3` as a separate step.
This blocks Node, npm and npx for discovery, compilation and execution of the full checkout suite.
Compare the duration of this step with time spent waiting for a runner.
The [clock checks](../../tests/commands/clock.sh) run a timed command with and without its grant and verify the source location of a trap after a clock read.
The [streaming checks](../../tests/stdio-session.sh) read replies while the input pipe is open and reject trailing output.
The [runner check](../../tests/script-runner.sh) requires a malformed script to fail even when its cleanup succeeds.
Run `./dx deps --json --wit tests/fixtures/component/viewport` from a clean checkout under Apple's Bash.
Without the Linux tool cache, the checkout builds the [manifest reader](../../compiler/dependency-report.dx), [component input reader](../../tools/component-input.dx) and [WIT reporter](../../tools/component-report.dx) in private directories.
The [component checks](../../tests/commands/component.sh) compare both transitive WIT and component target reports with a restricted tool path.
The [checkout check](../../tests/checkout-portable.sh) blocks Node and compares a component target report from the automatically rebuilt compiler with one from an explicit compiler.
The Apple Silicon job also [builds a component and checks retained imports](../../tests/commands/component-boolean.sh) and [runs the WASI tutorial](../../tests/commands/component-guide.sh).
The Linux amd64 bootstrap jobs run in parallel on the same downloaded candidate.
The Wasm job reproduces the compiler byte for byte and runs the standalone checks.
It keeps the verified command and adapter to run every [shared module fixture](../../tests/wasm-groups.txt) through the adapter.
This catches missing inputs that the standalone compiler can find on disk.
The package job checks the installer and an external project with Node blocked and runs the [Node reference checks](../../tests/release-node.sh) separately.
The [command planner](../../tools/release-group.dx) assigns session checks, integration checks and the remaining commands to three isolated checkouts.
Before scheduling them, the workflow compares the combined names with `tests/commands.sh --native --list` and rejects duplicates and omissions.
New groups join the general command job by default.
All emission checks stay together so the runner compares the standalone compiler with the adapter.
The native checks use the [pinned Wasmtime C API SDK](../../.github/wasmtime-c-api.sh).
The download retries failed transfers up to three times, including connection resets.
A checksum mismatch stops the job before extraction.
A separate job downloads the seed and the toolchain archive and verifies both checksums in a fresh checkout.

### Editor downloads

Starting with v0.39.0, the release directory includes `dx.vsix`, `dx-lsp.tar.gz` and a matching `.sha256` file for each.
The compiler and CLI archive still build independently.
With Node.js 26 on Linux, run these commands from a clean checkout after [building the CLI package](../../.claude/skills/dx-compiler/references/migration/bootstrap.md).

```sh
npm ci --prefix plugins/vscode --ignore-scripts --no-fund --no-audit
bash plugins/vscode/release.sh release
tools/check-release.sh --with-editor --local release
```

The [packaging script](../../plugins/vscode/release.sh) tests the editor and the extracted server before adding files.
It refuses to overwrite an earlier build.
Run `bash plugins/vscode/release.sh --check release` on the second machine to compare the complete downloads and checksums.
The verification job builds on Linux amd64 and the Linux ARM64 job repeats the build.
The latter also [runs VS Code](../../.github/test-vscode.sh) in desktop and web extension hosts.
Tagged builds exercise Test Explorer with the candidate's own tool archive.
Each host [pins the default compiler](../../plugins/vscode/README.md#select-a-workspace-compiler) in a temporary workspace.
It clears both copies and selects the archive offline before any builds or test runs.
The [host checks](../../plugins/vscode/tests/editor.sh) use that archive to copy the greeting project and compare the saved editor output byte for byte with the CLI build.
In a fresh trusted workspace, [select a saved compiler](../../plugins/vscode/README.md#install-a-compiler-offline) with all release requests blocked.
Check the size before reading, reject mismatched versions and digests and build a module with the accepted copy.
Damage and restore the workspace copy without changing the default compiler.
Both hosts [check the same caller locations](../../bench/editor.md#finding-callers), repair a failing test in memory and run the resulting Wasm command.
A [manual editor preview](../../.github/workflows/vscode.yml) exercises the same hosts without running the compiler release suites.

### Visual Studio Marketplace

Group extension changes with [release milestones](organization.md#publishing-a-milestone).
Advance the extension version in the manifest and lockfile together when shipping a changed extension.
The extension and compiler have independent version numbers.
Preview runs and compiler tags never publish to Marketplace.

1. Run [VS Code and LSP](../../.github/workflows/vscode.yml) on `main` at the reviewed commit.
   Compare its `dx.vsix` and `dx-lsp.tar.gz` with the local [editor downloads](#editor-downloads).
2. Run [Publish VS Code extension](../../.github/workflows/publish-vscode.yml) on `main` with that run ID and extension version.
   Leave `publish_sha256` empty to [verify the source run, digest and packaged manifest](../../.github/checked-vsix.sh).
3. To publish, repeat the dispatch with the SHA-256 of the reviewed `dx.vsix`.
   The `vscode-marketplace` environment limits [Trusted Publishing](https://code.visualstudio.com/api/working-with-extensions/publishing-extension#_publish-with-github-actions-and-trusted-publishing) to the publishing job on `main`.
   It downloads the same artifact by ID, checks the digest again and sends the file to Marketplace.
4. Install `dialect-x.dialect-x` by ID in a fresh VS Code profile and [check navigation](../../plugins/vscode/README.md#install).

### Checking the final tag

The final tag rebuilds the compiler, checks the roadmap and packages the tools twice.
The [candidate check](../../.github/checked-candidate.sh) looks for the most recent numbered candidate of the same version on the same commit.
It checks the repository and workflow, resolves the candidate tag and verifies every required [GitHub job](https://docs.github.com/en/rest/actions/workflow-jobs#list-jobs-for-a-workflow-run).
The candidate must have completed its native suites successfully and skipped publication.

The check downloads the candidate's [compiler archive](https://docs.github.com/en/rest/actions/artifacts#list-workflow-run-artifacts) by ID.
It verifies the ZIP digest, requires exactly eight names and compares each file byte for byte with the final build.
On a match, the verification summary links to the candidate run.
The native jobs then appear as skipped on the final tag and the publisher uses the newly built files.

If no matching successful run or usable artifact is available, the workflow schedules fresh checks on all three hosts.
A moved candidate tag, an incomplete set of jobs or a file mismatch stops the workflow.
A [local fixture](../../.github/test-checked-candidate.sh) exercises these decisions without a token.
Numbered candidates and manual rehearsals always schedule their own native checks.

### Checking the installed archive

Run `tests/release.sh release` in a checkout of the release tag with the four CLI downloads in `release/`.
The test accepts the additional editor downloads and runs without an editor installation.
The [archive test](../../tests/release.sh) blocks Node, npm and npx throughout the rehearsal on both Linux architectures with Bash 5 and Apple Silicon macOS with Apple's Bash.
It checks both published digests and the release channel before running two independent checks.
The [installer check](../../tests/install.sh) exercises upgrades and failed downloads while the [project check](../../tests/release-project.sh) compares the bundled compiler with the seed and exercises a separate project through `PATH`.
The project check [reproduces the extracted toolchain](../guide/compiler.md#reproduce-a-downloaded-toolchain) before the first installed command can change it.
The [fresh checkout](../../tests/checkout-portable.sh), archive and upgraded launcher exercise the same [shipment program](../guide/installation.md#test-the-unpacked-archive) and [imported value](../guide/installation.md#repeat-commands-after-an-edit).
The checks preserve the edited import's size and timestamp, require both cases to fail and compare both output streams after restoring the file.

The checkout and extracted archive each replay the [shipping example](../guide/package-updates.md) in a fresh project.
For the managed installation the pinned release fetches both revisions and saves the accepted lock and graph before the upgrade.
The upgraded toolchain runs `dx fetch --locked` in a fresh project.
With Git blocked it [exports only the selected snapshots](dependencies.md#exporting-reviewed-snapshots) from the original cache and restores them in a third project.
The fresh fetch and the restored project must reproduce the saved lock and graph and build identical Wasm with the same compiler.
The restored project then loses access to both sources and applies the [consumer waiting period](dependencies.md#checking-the-age-of-git-pins) to a backdated change.
The built command must give the same answer as `dx run`.
Stale declarations, a missing snapshot and a same-size edit with the original timestamp must all fail without rewriting the lock.
A separate draft demonstrates a new repository grant and editable dependency visible in `dx fetch --plan` despite an unchanged lock.

All three runners use `tests/release.sh --from-seed release` to exercise an upgrade from the [pinned release](../../tools/seed.txt).
Put `--jobs 1` or `--jobs 2` before `--from-seed` to select the worker count.
The installer checks the downloaded archive against the [recorded digest](../../releases/downloads.txt) before installing it in a temporary home.
The installed updater reads the new package from a local copy of the download route.
The shipment and import examples run before and after the switch with Node blocked.
The installed command [finds a missing import](../guide/inspection.md#find-a-missing-import), resolves the call in the checked preview and runs the revised caller.
The preview leaves the file untouched and the installed example keeps its original manifest without fetching dependencies.
The installed command follows the [named parameter walkthrough](../guide/inspection.md#rename-a-named-parameter).
Review and application must reject a caller changed after preview even when its size and timestamp stay the same.
A fresh rename must preserve the variable at the call site, the positional test and the program's output.
Both the unpacked archive and the upgraded launcher [copy the extension project](../guide/installation.md#copy-an-example-to-edit), run its tests and build its Wasm.
All three release hosts pass `--native` to compile the copied host and verify a successful edit after invalid input.
The [project check](../../tests/release-loop.sh) starts a native HTTP server and waits for that process to report its bound loopback port.
The installed client needs a matching connect grant for both requests.
The check also reuses that port and waits for the idle listener to time out.
The [change feed](../guide/rpc.md#relay-file-changes-to-local-workers) then receives 28 requests from script and native clients.
A slow subscriber blocks both queues until its delivery is cancelled.
An earlier identifier cannot affect a later delivery with the same label.
The [worker](../guide/rpc.md#run-a-check-before-acknowledging) tries a denied program, a timed-out child and a failing suite.
The same suite passes after an edit and the separate lint worker confirms its own copy.
The managed upgrade runs the copied tests and compares a JSON-RPC reply over standard streams.
Before the switch the installed compiler builds a client against a handwritten WIT interface and generates a separate provider from dX.
The upgraded compiler must build that provider without changing its WIT and link it to the earlier client.
Run both sides of the interval boundary and check that refreshing the WIT produces an identical component.
Afterwards the [library check](../../tests/commands/component-contract.sh) links that binary to both implementations of the [generated interface](../guide/library.md).
The older client exports `outside` and the new locked client exports `allowed`, so swapping the binaries fails the check.

The [upgrade check](../../tests/release-loop.sh) also stages two updates to the same library before the switch.
After the switch it compares the [dX declarations](dependencies.md#comparing-public-dx-declarations) and the [selected WIT world](components.md#comparing-a-wit-world) with Git blocked.
The first update exposes `span/empty` to dX and leaves the component unchanged.
The second [adds the WIT function](../guide/library.md#expose-the-operation-to-wasm) and leaves the exposed dX module unchanged.
Check that the old provider fails the second contract and that the old client runs with the extended provider.
Both reports and the saved source test must match before and after accepting each proposal.

The [record exchange](../../tests/release-loop.sh) starts with a pinned handwritten contract and a client built by the previous release.
Check that it returns `1` with the original provider.
After the upgrade, generate the contract from dX and add a second interface with its own `point`.
The earlier provider must fail the extended world and the [client's own world](components.md#previewing-a-clients-wit-dependencies) must stay unchanged.
Check its existing components and adapters with Git blocked, compare all four reports across acceptance and link the original client to the new dX provider.
Expect `3` from that pair and `1` from the rebuilt client with the original provider.

The [shipping client](../guide/typed-errors.md) starts with WIT from a Git pin and a WebAssembly provider.
After the upgrade, a proposed update widens one case of a variant without changing the storage required for the largest payload.
Check that the [offline review](components.md#previewing-a-clients-wit-dependencies) names the changed type, the generated bindings are stale and the old client rejects the changed component.
Restore the original pin and run the same binary with the dX provider, keeping the original lock unchanged.

The [market review](../guide/shared-types.md#review-a-change-to-the-price) starts with a component built by the installed seed.
Build the previous provider and save its WIT and API report before upgrading.
Run one client against both providers and check each component against the other version’s contract.
Sharing `Price` and `Problem` with the dX library must preserve the WIT and API report byte for byte.
Then change a shared price from `s64` to `u64` in the transitive WIT package.
[Send the proposed manifest and lock](dependencies.md#sending-a-manifest-with-its-lock) with just the changed snapshot and verify both clients export the same WIT.
The existing adapters still match because the storage is identical.
Check that the component fails at `amount` and both clients keep their original manifests, locks and component.
Run the ordinary component check on both machines without restoring any files.

The [shared source check](dependencies.md#reviewing-new-files-at-the-same-commit) pins a package whose C header includes a header from a sibling library.
If the installed seed omitted the header, review the new digest at the same commit and require a fresh observation before acceptance.
A second revision edits only the header.
With Git blocked, check the file comparison at the age threshold, test the original dX caller and [unpack the proposal](dependencies.md#sending-a-manifest-with-its-lock) without replacing the accepted manifest or lock.
Compare the dependency graph and compiled header generator before and after acceptance.
With a C compiler available, check that the same caller rejects the old total and accepts the proposed one.
Native mode requires this check.
After acceptance, restore the snapshots in another project and compare its complete tree with the preview.
Check that the restored dX library still generates the original base fee header.

The [package update example](../guide/package-updates.md) changes a price without changing either package's declarations.
Generate a component for the original fee with the previous installation.
After the upgrade, [select the new shipping revision](dependencies.md#accepting-a-manifest-and-lock-together) through just one alias and reproduce both files prepared by the earlier version.
Transfer only the changed rates snapshot with the proposal and block Git.
A saved price assertion must pass before and after failing against the proposal.
On the receiver, run the [command and component previews](commands.md#building-a-caller-before-accepting-a-lock) at seven while the live builds still quote five.
Reject acceptance one nanosecond before the end of the waiting period and preserve the live pair.
At 48 hours, accept both files offline and reproduce both previews byte for byte.
Compare the command with a clean Git build and run the original sender again.
A missing baseline snapshot must fail without printing a partial comparison.

The [deployment check](../../tests/deployment.sh) publishes four pinned components and verifies the original plan before the upgrade.
After the upgrade it [transfers the builds](providers.md#exporting-a-published-provider) with Git blocked and checks that only local paths change.
The receiving project rejects mismatched builds and the original plan, then reproduces the exact component using its own plan after the first project moves outside the workspace.
Both callers share a counter, so the two reads return 41 and 42 and the guest adds one to each for a total of 85.
For the [widget walkthrough](../guide/deployment.md), check the five path changes after transfer and both digest changes after editing the guest.
The original and edited guests agree at 50 pixels and differ at 400.
Check the [generic order module](../guide/method-effects.md) at the same path with the same cache on both sides of the upgrade.
Run the [shipping example](../guide/package-updates.md) before upgrading and check that the fee changes from `5 CHF` to `7 CHF`.
Before accepting the new lock, [check the caller](commands.md#checking-a-caller-before-accepting-a-lock) and inspect the catalog through both import names with Git blocked.
Verify the accepted lock, the offline transfer and the fresh build after the upgrade.
In the [component example](../guide/library.md#review-a-proposed-update), compare the documented WIT files and the diagnostic for an invalid call before and after acceptance.
The [installed project check](../../tests/release-project.sh) compares the [v0.25.0 source converter’s](../../releases/v0.26.0.md#upgrading-from-v0250) output with the release example and checks that only the intended entry can be imported.
The [outbox example](../../releases/v0.15.0.md) checks an unsaved change to the effect report and calls the original module with a local host that records saves and deliveries.
Omit `--from-seed` to use only local packages and fixtures.

The [offline check](../../tests/offline-help.sh) runs `dx --version` with only Bash and a checksum reader on the search path.
Compare the selected digest with the compiler bytes and reject an unavailable override.
Run `dx skill show` without Wasmtime, check its output against the bundled Markdown and verify that a customized project copy stays untouched.
In a portable rehearsal, the help verifier reads the captured pages through a Wasmtime directory grant without the C SDK.
Use `tests/release.sh release --native` on Linux amd64 to check the same pages through the embedded host.
The [Node comparisons](../../tests/release-node.sh) run separately in the release workflow.
They retain the bootstrap option diagnostics, the Apple checkout's roadmap check and the native build session comparison with the JavaScript host.
The installer check runs the [shipment example](../../releases/v0.9.0.md) after an upgrade and again in an unmodified copy of the installation.
The [inventory check](../../tests/release-downloads.sh) compares the complete member list and the copied sources, including the installer and launcher.
The only JavaScript files are the two browser modules for [Dusk Ferry](../guide/installation.md#play-dusk-ferry).
The check rejects other JavaScript paths, inline Node evaluation in shell scripts and links in place of regular files.
The [upgrade test](../../tests/release-loop.sh) builds the page offline and replays both recordings without Git or Node.
Check both named tests before and after the edit, the changed command output, a locked Git dependency and a component target with providers.
Keep the unmodified installation for the remaining upgrade checks.
Run the [source map](../../tests/commands/source-map.sh) and [arithmetic trap](../../tests/commands/arithmetic-map.sh) groups against the extracted tools.
Check the completion messages on both shells.
Use the [calibration example](../../releases/v0.10.0.md) to compare a workspace trap with its saved map and the same trap through a loose import.
Shift the division down one line and verify that both the trace and the map change.
Verify that a wrong checksum and a failed sample program leave the existing launcher working and preserve the caller's directories.
The [installer checks](../../tests/install.sh) select a named release with a saved archive digest and exercise both a fresh installation and an unchanged download.
Reject malformed selectors before contacting GitHub, a mismatched version in the archive and an incorrect digest on a repeated installation.
Keep one checker running across a failed download, a saved checksum mismatch and a failed sample build.
Alternate valid and invalid edits in an imported file to verify that the session still reads its dependencies.
Check that the next upgrade uses the latest release route.
Run [the private tools check](../../tests/install-tools.sh) with the release directory and the [pinned host archives](../../tools/host-downloads.txt) for each native runner.
Start with no Wasmtime on the search path, upgrade to native tools offline and check that a script sees only the caller's path.
[Save an offline installer](../guide/installation.md#save-dx-for-an-offline-machine) without creating a home installation, check its digest and move the unpacked directory.
Verify that a wrong platform and a changed host archive are rejected even when the installed dX version matches.
Check that saving from a local archive can reuse the prefix cache without adding or replacing any files.
Install two byte-distinct archives of the same version and roll back the launcher.
Verify that `dx upgrade --save FILE --installed` copies the exact active archive and selected host tools without a download.
Remove or replace the retained archive and require a failed copy followed by a successful pinned repair.
Verify that a bad archive leaves the existing installation active, a second release shares identical binaries and missing tools can be restored.
Replace one executable with a program that would leave a marker if invoked.
Confirm that `dx doctor` reports the change and `dx upgrade` restores a working installation without invoking the replacement.
The external project builds the [component example](../../releases/v0.6.0.md) from its published WIT and dX sources with wasm-tools on all three runners.
Run the generated component with Wasmtime and check both nonempty and empty results.
The [installed tools](../../tests/release-loop.sh) also build the [Wasm reader example](../../releases/v0.7.0.md) in a fresh installation and after an upgrade.
Check the exported name, the section size and the diagnostic for truncated input.
The [release reader](../../tools/release-example.dx) extracts each manifest and source file from a closed Markdown fence.
Use the [clock example](../../releases/v0.8.0.md) to check that only the deadline requires a host call.
Check the complete diagnostic for a missing permission and run the native program with and without the clock grant.
The [order example](../../releases/v0.12.0.md) uses an imported factory at two intermediate types.
Compare the complete effect report and output, then forbid printing and check the path to the host operation.
Use `tests/release.sh --jobs 1 release --native` to reproduce the checks serially or `--jobs 2` to run the installer and project checks in separate temporary homes with independent caches.
Linux amd64 uses two jobs by default when multiple CPUs are available.
With two jobs, the installer worker unpacks a fresh archive after the upgrade checks to test [cache reuse](../../tests/portable-cache.sh), [suite discovery](../../tests/portable-suite.sh) and the [test runner](../../tests/portable-test.sh).
The project worker can then exercise the installed tools and reset its cache without sharing files with those tests.
Running `bash tests/release-project.sh release` directly keeps all three tests in the project check.
Run `tests/release-node.sh release --native` to include the reference comparisons on Linux amd64 with the Wasmtime C API installed.
The project check covers source tools, resident editor queries, repeated module builds, Wasm output, cache removal and a native build that runs without tools on the search path.
The workflow publishes `dx-tools.tar.gz`, `dx.wasm`, `dx.vsix`, `dx-lsp.tar.gz` and their SHA-256 files.
The [download check](../../tools/check-release.sh) compares all eight public files with the tested package on both the tagged and latest routes.
If publication succeeded and download verification failed, retry the failed job to check the existing release.
Downloads from the latest release channel check `dx.wasm.sha256` before execution.
The [bootstrap test](../../tests/bootstrap.mjs) requires that candidate to reproduce its own bytes.
It then builds every example in the clean checkout, runs a mapped greeting and executes the source and documentation suites.
The published `dx.wasm` is the tested standalone compiler command.
The [single-output checks](../../tests/bootstrap-command.sh) build the WASI command and import-free adapter with `tools/bootstrap.sh --command` and `tools/bootstrap.sh --module` in an environment without Node.
Both results must match the independently built compilers byte for byte.
The directory bootstrap retains the [dX driver](../../tools/bootstrap.dx) as `bootstrap.wasm` after using it to verify both artifacts.
With `--from-adapter ADAPTER.wasm DRIVER.wasm`, the same checks run in a checkout without a command seed.
The driver must report a broken source at its original location and reproduce the module after repair.
Only a validated result with the expected interface can be linked into a new destination.
The [clean rebuild](../../tests/bootstrap.mjs) also accepts a trusted in-memory compiler with the current adapter interface and no host imports.
Its independent comparison uses the in-memory API directly and checks that failed edits leave no output.
Command seeds run through the shell bootstrap in both portable and native checks.
Without wasm-tools, a trusted command builds the [interface reader](../../tools/bootstrap-interface.dx).
The reader gets the candidate bytes on standard input without directory grants.
It checks function exports and rejects imports on an adapter.
Wasmtime compiles the candidate in temporary storage to validate function bodies before the launcher publishes the original Wasm bytes.
The launcher uses the command format at `lib/dx.wasm`.

Run `tests/commands.sh --compiler FILE.wasm script` to check external scripts with the selected command.
The [script checks](../../tests/commands/script.sh) exercise host access, effect bounds and imported diagnostics without Node.
Run `tests/commands.sh expression-depth constructor-depth` for the [deep inputs generated in dX](../../tests/fixtures/script-depth.dx).
Run `tests/commands.sh local-inference` for mapped traps and source positions.

The [bootstrap test](../../tests/bootstrap.mjs) starts from a trusted command such as `lib/dx.wasm`.
The first build can differ from later builds when the seed predates a change to the emitter.
The second and third commands must match byte for byte.
On Linux amd64, `--native` and `--native-wasm` use the verified outputs from one [directory bootstrap](../../tools/bootstrap.sh) for the clean checkout.
An in-memory seed needs an initial command from the JavaScript host before the shell can take over.
With `--candidate`, the verified command must also match the supplied file.
The launcher builds a separate adapter and the in-memory host independently reproduces both compiler artifacts with an empty search path.
The portable run retains the smaller tool set and does not require wasm-tools.

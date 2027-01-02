# Checking a release

## Marketplace verification

Check the [editor build inputs](../../../../plugins/vscode/build.sh) before deciding that the last extension version still applies.
The build also packages the shared Copilot skill, standard library and compiler modules from outside the extension directory.
Keep the [extension README](../../../../plugins/vscode/README.md) unchanged throughout `npm run package`.
The server archive includes it before the tests run and the VSIX reads it again afterward.
If one archive differs across hosts, compare the unpacked entries and rebuild both from the reviewed revision.
Compare the VSIX and language server with the previous downloads and advance the manifest and lockfile versions together when their contents change.
Use the [editor workflow](../../../../.github/workflows/vscode.yml) for VSIX changes and follow the [publication checks](../../../../docs/spec/self-checks.md#visual-studio-marketplace) at a milestone.
An absent listing under one publisher does not establish that the extension name is available.
After a successful upload, allow time for Marketplace validation before diagnosing an installation failure.
Check the public listing and install by ID with fresh `--user-data-dir` and `--extensions-dir` directories.
Verify the installed version and [follow a definition](sessions.md#installed-editor-clients) before reporting availability.
Compare the install directory with the VSIX's `extension/` tree, ignoring only generated package metadata.
If the installation includes `.vsixmanifest`, compare it separately with `extension.vsixmanifest` at the archive root.
If an unversioned install selects the previous version, try the exact ID with `@VERSION` in a second fresh profile.
The public package URL can serve the new VSIX while an unversioned installation still selects the previous release.
Allow for the gallery's advertised cache lifetime after validation and verify the unversioned command again before announcing it.

## Milestone and version

Review a [planned release](../../../../docs/spec/organization.md#publishing-a-milestone) against a complete user workflow.
Group its related changes in one milestone and keep later prototypes unversioned.

For a [walkthrough](../../dx/references/commands/markdown.md#read-complete-shell-examples), use `./dx select --forms '(nth (form fence "sh") 3)' FILE.md` and check the number and order of the scripts before replaying them.
A here-document can quote a complete `@example` fence before the end of the shell script.
Before adding or moving a fenced example, check the [installer walkthroughs](../../../../tests/release-loop.sh) for consumers of the page.
Pass a unique heading as the fourth argument to `release_example` to count within one section.
Give independent examples their own headings so a new Git example cannot displace a check outside a repository.
A `dx` fence with a top-level test must run on its own during Markdown discovery.
For dependent fragments, use `lisp` fences and replay them in the documented files with [the guide checks](../../../../tests/commands/guide-examples.sh).
Verify both the discovered names and the pass count.
For the [first command project](../../../../docs/guide/cli.md#start-a-command-project), run `tests/commands.sh guide-examples` before the installer rehearsal.
Replay the affected walkthrough with the extracted CLI on `PATH` before running the full upgrade check.

For a change to a shipped example, find its callers in both installer scripts and the command checks.
Reuse the [project assertions](../../../../tests/project-tasks.sh) when the same example runs under several installations.
The [private installer check](../../../../tests/install-tools.sh) runs separately from `tests/release.sh`.
Run `bash tests/install-tools.sh RELEASE ARCHIVES` with the packaged release and the host archives saved by the [runner setup](../../../../.github/wasmtime-c-api.sh).

Check the [package marker](../../../../tools/version.txt) separately from the [seed](../../../../tools/seed.txt).
After code generation changes, package the reproduced command saved by `node tests/bootstrap.mjs SEED.wasm --save-command COMMAND.wasm`.
If a focused `tools/bootstrap.sh --command FIRST.wasm SEED.wasm` differs from that command, build once more with `FIRST.wasm` as the seed.
Compare the second output with `COMMAND.wasm` before repeating integration because the first build can still use the previous emitter.
An archive can have valid checksums yet omit the version when the supplied compiler fails to reproduce itself from the checkout.
Check the extracted `dx --version` against both the marker and the compiler digest.
Between milestones, verify that a development archive reports only the compiler digest even if its compiler matches the last release.

Before tagging, check every exit condition in the [roadmap](../../../../docs/spec/milestones.md#release-roadmap).
Match the tag to the tested commit and compare the public downloads with the local package.
Run `tools/check-docs.sh --links --release "${TAG%-rc.*}"` in that checkout with `TAG` set to the full tag name.
The [release workflow](../../../../.github/workflows/compiler-release.yml) checks a candidate against the final version’s notes because candidates share that file.

If a [timed command run](../../../../tests/commands.mjs) finishes with failures, check its group timings and failure lines against `tests/commands.sh --native --list`.
When only one test fixture changes and every other group passed, use `node tests/bootstrap.mjs COMMAND.wasm --commands-only GROUP` with the same compiler for the affected checks.
That runner requests native checks even when the group also has a portable path.
For the portable path, run `tests/commands.sh --compiler COMMAND.wasm GROUP` without the SDK and compare results.
Confirm which groups use that fixture and compare the packaged bytes before reusing the earlier results.
An incomplete log or a changed compiler needs wider checks.

## Packaging and public downloads

For a historical archive, read the tools and compiler digests from columns three and five of [the download inventory](../../../../releases/downloads.txt).
Check the archive before extracting it and the compiler before running it.

When adding an example, list its fixed files in the [release inventory](../../../../tests/release-files.txt).
The [download check](../../../../tests/release-downloads.sh) derives the parent directories from the expected files.
Run `bash tests/release-downloads.sh PACKAGE --checkout` against the staged archive before starting the full integration.
After changing [example files](../../../../tools/examples.txt), run `node tests/bootstrap.mjs COMMAND.wasm --commands-only packaging` with the verified command.
This rebuilds the package from the native test checkout, which can omit assets that were present when building the original archive.
If a [command](../../../../tests/commands/service.sh) accepts a loose file and a project, exercise both with the extracted launcher.
A checkout helper used only for the loose file may be absent from the archive.
Before reusing an unpacked toolchain for a walkthrough, compare `cmp dx BUNDLE/dx` and check `BUNDLE/dx example --list` because different launchers and examples can share a compiler digest.
When editing that comparison, remove one directory entry while keeping all its files, then try duplicating the entry.
Check that both archives fail and name the directory.

For [concurrent packaging](../../../../tools/distribute.sh), pause one build until the other finishes and check that the destination is still absent.
Let each build fail in turn and verify cleanup waits for the other one.

In [portable checkout checks](../../../../tests/checkout-portable.sh), exercise a fresh compiler cache before installing the macOS Wasmtime wrapper that rejects compiler rebuilds.
Repeat the same command under the wrapper with that cache to check reuse.

Run [archive checks](../../../../tests/release.sh) from a clean copy of the artifact's revision when editing package tests.
The runner loads child scripts as it goes and a newer test can call a helper missing from the archive.
Check the latest installer route separately because a historical release can intentionally stay off that channel.

When rescheduling archive checks, compare the names and invocation counts with `--jobs 1`, `--jobs 2` and a direct project run.
Fail each worker in turn and check its status, the Node blocker log and scratch cleanup after both workers finish.

Rehearse the first [verification job](../../../../.github/workflows/compiler-release.yml) with `WASMTIME_C_API` unset and an empty `XDG_DATA_HOME`.
Extract a fresh archive before each portable installation trial because an earlier directory grant can leave a working native host in the unpacked copy.

For [fixtures that create files](../../../../tests/deployment.sh) without the C SDK, build a command and grant just the fixture directory with `wasmtime run --dir`.
The [roadmap check](../../../../tests/release-downloads.sh) must run before the Linux bootstrap jobs install the SDK.

## Upgrades and portability

For [task pipelines](../../../../tests/project-tasks.sh) that pass through a system tool’s failure, compare its exit status and standard error with a direct invocation.
Match the executable, arguments, working directory and granted environment.
BSD and GNU tools can report the same failure with different text.

When assigning a check of [installed runners](../../../../tools/compile-host.sh), send the final paths and verify the files in a fresh installation.
On ARM64, the temporary `script-host` gives each runner a hard link before it disappears.
For a [file inventory](../../../../tools/host-inventory.sh), force a listing or sort failure and verify that the check fails.
A loop reading process substitution can otherwise accept an incomplete list.

When the launcher supplies private tools, try a second [installation](../../../../install.sh) from a guest with `PATH` granted.
Remove the system runtime and request system tools for the second installation.
Check that it refuses to publish even if the parent can start Wasmtime.
A successful smoke test under the parent can hide a missing runtime in the caller’s shell.

When adding a suite in a new library, run `./dx test FILE` with the default grants and check its name in [portable discovery](../../../../tests/checkout-portable.sh) before tagging.
An explicit workspace can hide a dependency outside the library and the clean bootstrap copies only selected directories.
Run `tests/checkout-portable.sh --test --jobs 3` in a clean tree and verify the new names as well as the final summary.

When a release adds fields to [registry listings](../../../../docs/spec/dependencies.md#discovering-packages), check each new field against its declaration.
Then omit only those fields and compare the remaining records in order with the previous toolchain on the same collection.

For [package upgrades](../../../../tests/release-loop.sh), save the lock and dependency report with the old toolchain before switching.
Use the upgraded toolchain to compare a fresh fetch with offline reuse of the old cache, including the built programs.

Before running the installer after a change to a [package review](../../../../docs/guide/package-updates.md), run the affected preparation and check in one temporary directory.
For a proposal, test the ordinary caller immediately after the preview and before copying either file.
Compare the accepted binary with the preview and a fresh build.
The transfer phase also checks failures that reuse earlier paths.
Set `OLD` and `NEW` to the absolute directories containing each unpacked `dx` and run this from the checkout in Bash.

```bash
(
  set -euCo pipefail
  [[ $OLD = /* && -x $OLD/dx && $NEW = /* && -x $NEW/dx ]]
  repo=$PWD
  source "$repo/tests/release-loop.sh"
  work=$(mktemp -d "${TMPDIR:-/tmp}/dx-package-review-XXXXXXXX")
  work=$(cd -P -- "$work" && pwd)
  trap 'rm -rf -- "$work"' EXIT
  unset DX_COMPILER
  export DX_CACHE_DIR="$work/cache" TMPDIR="$work"
  PATH="$OLD:$PATH" prepare_package_review
  PATH="$NEW:$PATH" check_package_transfer
)
```

For client WIT, substitute `prepare_market_review` and `check_market_review`.
For generated adapters, also run `prepare_shipping_client` with the pinned release and `check_shipping_client` with the new archive.
The shipping client imports a provider and exports `wasi:cli/run`, so it exercises empty result payloads that the market check misses.
If generated text changes, verify the precise source migration and run the original binary against the replacement provider with the accepted lock.
For native package files, use `prepare_shared_source` and `check_shared_source --native` with a C compiler.

For an [installer change](../../../../tests/install.sh), force both checksum and sample program failures and check the old launcher and the caller's directories.
Keep one checker open across those failures and verify that it sees a dependency error and its repair.

For a portable [release rehearsal](../../../../tests/release.sh), block Node before the download checks and check the log after the installers exit.
Run `tests/release.sh --from-seed DIRECTORY` to exercise the published updater before changing the seed.
When tracing temporary files, compare the same archive with and without `--from-seed`.
Trace `dx upgrade --check` and `dx upgrade` separately because the installed version runs both until the launcher switches.

As a negative control, give [the installer test](../../../../tests/install.sh) a different archive with `--previous FILE DIRECTORY` and require a checksum failure before the switch.
Exercise the checkout and installed launcher separately because Apple's Bash can select a different host for the same build.

For [portable builds](../../../../docs/guide/installation.md#supply-a-host-function-at-run-time), link a custom import after saving both Wasm and WAT.
Change the provider without rebuilding the command and check that `dx run` still diagnoses the unavailable import.

## Hosted jobs and runner availability

When one portable command group fails on ARM64, use [the focused workflow](../../../../bench/tests.md#focused-arm64-checks) to reproduce it with the system Bash.
Keep the package and platform checks for integration.

When dividing [command checks](../../../../tools/release-group.dx) across runners, compare the combined names with `tests/commands.sh --native --list` on the platform that assigns the groups.
Keep all emission groups in one job.
Check the logs for a self-build comparison in every emission group because a partial run can pass with that comparison skipped.

When comparing a candidate and final tag, confirm that both runs used the same commit.
Verify each `compiler` artifact against its own digest, then compare every member with the local package.
Expect four files through v0.38.0 and eight from v0.39.0 with the [editor downloads](../../../../docs/spec/self-checks.md#editor-downloads).
GitHub's ZIP timestamps can differ across runs even when all release files match.

When changing a group's [platform selection](../../../../tests/command-groups.txt), compare the Bash and Node lists on both a supported and an excluded host.
Run a supported group with `--native --jobs 2` on both because the runner forwards the worker count after filtering its groups.

On a [final release tag](../../../../docs/spec/self-checks.md#checking-the-final-tag), inspect the verification summary before classifying skipped jobs.
For reused results, match its run ID to the numbered candidate, check all native jobs on that run and compare both archives against the local package.
A skipped matrix can appear as one unexpanded job, so count the individual suites on the candidate run.
When changing the [GitHub check](../../../../.github/checked-candidate.sh), run the [offline fixture](../../../../.github/test-checked-candidate.sh) with the workflow matrix.
Reject a changed download even when its archive has a valid digest.
For changes to the file list, exercise both sides of the version boundary and check the [saved digest columns](../../../../docs/spec/organization.md#publishing-a-milestone) used for installed upgrades.
Read the recorded pairs in installer archive, compiler, language server and extension order, with each checksum file immediately after its asset.
Sorting filenames produces a different order.

For a cancelled job, [check the runner assignment and steps](../../../../bench/tests.md#runner-availability) before attributing a delay to the tests.
The general macOS capacity warning can appear on successful jobs too.
Verify operating system and shell behavior on the target platform with a cold cache.

Use the completed job's timestamps to report runner wait and execution time separately.
A queued job can show its creation time in `started_at` until a runner takes it.

If a [release retry](../../../../bench/tests.md#runner-availability) lists a job created after it finished, match its start and finish to the earlier attempt and count that execution once.

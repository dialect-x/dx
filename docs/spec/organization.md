# Organization and website

[Specification](../../spec.md) · [Direction and open work](index.md#direction-and-open-work) · [Glossary](../glossary.md)

[dialect-x/dx](https://github.com/dialect-x/dx) is the authoritative repository for compiler development and releases.
Keep a single authoritative branch for each project and publish releases only at milestones.
The [pinned seed](../../tools/seed.sh) and latest toolchain downloads come from this repository.
The bootstrap package identifier is independent of the repository URL.

## Publishing a milestone

Group related features, portability fixes and documentation around one result that a user can try from start to finish.
Push completed changes to `main` as they pass review.
Tag a release when the whole workflow passes its exit checks.
Keep the [release roadmap](milestones.md#release-roadmap) focused on the next few milestones and describe later experiments by topic.
Reserve patch releases for fixes that users need before the next milestone.

While the version is `unreleased`, use `gh workflow run compiler-release.yml --ref main` to [check development builds on all three runners](self-checks.md#release-checks).
This manual run creates a temporary build artifact and leaves tags, releases and the latest installer unchanged.

1. Open a [GitHub milestone](https://github.com/dialect-x/dx/milestones) named after the intended version, such as `v0.6.0`.
   Link it from the [roadmap](milestones.md#release-roadmap) and describe the observable exit conditions under the matching release heading.
   Keep `tools/version.txt` at `unreleased` while implementing the milestone.
2. Write the user-facing changes, runnable examples and migration guidance in `releases/vX.Y.Z.md` under the title `# dX vX.Y.Z`.
   Set [the toolchain version](../../tools/version.txt) to `vX.Y.Z` and compare the packaged `dx --version` with the compiler download.
   A numbered candidate uses the target version so the same commit and package can pass the final gate.
   Check the examples against the packaged CLI outside the checkout.
   Use the GitHub CLI with read access to run `tools/check-milestones.sh --candidate vX.Y.Z`.
   This allows one pending release and reports older version tags without public files.
3. Rehearse [packaging and clean bootstrap](../../.claude/skills/dx-compiler/references/migration/bootstrap.md) locally and keep the verified package for comparison.
   For v0.39.0 and later, [add the editor downloads](self-checks.md#editor-downloads) to the release directory.
   Check an upgrade from the previous published toolchain with `tests/release.sh --from-seed DIRECTORY` while that release is still pinned.
   Fetch the destination, review the final commit and push an annotated `vX.Y.Z-rc.N` tag pointing at that exact revision.
4. Follow the [compiler milestone](../../.github/workflows/compiler-release.yml) and [Tree-sitter](../../.github/workflows/tree-sitter.yml) workflows.
   A numbered candidate runs both workflows and skips publication.
   The compiler workflow checks the milestone, builds the package twice and [tests it on Linux amd64, Linux ARM64 and Apple Silicon macOS](self-checks.md#release-checks).
   If GitHub reports that a runner never acquired the job and no steps ran, retry the failed jobs on the same revision.
   If a job fails, preserve the tag and give any code fix a new candidate number.
   After both workflows pass, push an annotated `vX.Y.Z` tag at the verified candidate commit.
   The final workflow rebuilds the package and [checks it against the candidate](self-checks.md#checking-the-final-tag).
   Check the linked candidate run in the job summary or follow all three native checks on the final tag.
   If a final tag fails, keep it fixed and track code changes in a new release milestone.
5. Compare the public files with the local package using `tools/check-release.sh --with-editor --latest vX.Y.Z DIRECTORY`.
   The [download check](../../tools/check-release.sh) compares every file with the versioned and latest routes.
   Omit `--with-editor` for releases through v0.38.0.
   Omit `--latest` to verify a historical version or a prerelease.
   After the comparison succeeds, run `tools/check-milestones.sh --record vX.Y.Z >> releases/downloads.txt` once.
   Check the new row against the tag and the SHA-256 sums of all local release files.
   If the milestone changes the extension, follow the [Marketplace checks](self-checks.md#visual-studio-marketplace) with the same VSIX digest.
   Skip that upload when the files already match the published extension.
6. Close the GitHub milestone after verifying publication.
   Link the download from the roadmap as `Released`, `Historical release` or `Prerelease`.
   If the release becomes the default download, label the latest release link in the [README](../../README.md) with its tag and add a link to its release notes.
   Run `tools/check-milestones.sh` without a candidate to check both pages against GitHub.
   Verify a clean rebuild from the public compiler before changing the [seed version and digest](../../tools/seed.txt) together.
   Return `tools/version.txt` to `unreleased` for development and check that a newly packaged launcher prints only the compiler digest.

The [download records](../../releases/downloads.txt) list the version, full commit ID and SHA-256 digests of the published files.
The first four digest columns always cover `dx-tools.tar.gz`, `dx-tools.tar.gz.sha256`, `dx.wasm` and `dx.wasm.sha256`.
Starting with v0.39.0, append the digests of `dx-lsp.tar.gz`, `dx-lsp.tar.gz.sha256`, `dx.vsix` and `dx.vsix.sha256`.
This preserves the columns used to check upgrades from the installed toolchain.
The milestone check compares the saved values with GitHub's tag targets and upload metadata on every run.
If a record changes, compare the public files and the original local package before updating the roadmap.

## Repository and website

When changing download locations, verify the original tag object and all release files, including the checksum files.
Exercise [release tests](../../tests/release.sh) and rebuild a fresh checkout from the public download before retiring the old location.

[dialect-x/pkg](https://github.com/dialect-x/pkg) maintains the reusable packages previously developed under `pkg/`.
The [checkout tools](../../support/README.md) and shipped examples use [pinned packages](../../support/pins/lib.dx) for offline builds.
Change a package in its repository, then [verify the new inputs](../../support/README.md#updating-offline-packages) before updating the compiler checkout.
The same [Git dependency convention](dependencies.md#resolving-dependencies) works for any repository and directory.

[dialect-x/app](https://github.com/dialect-x/app) maintains the standalone applications, their shared WASI declarations and the checks that exercise them.
Run `bash tests/check.sh` in that repository with an installed compiler.
[Transfer the drawing package](https://github.com/dialect-x/app#use-frame-from-a-git-pin) to rebuild the chart in a second workspace offline.

Keep [built-in commands and editable templates](../../examples/README.md), runtime hosts, compiler fixtures and [their interfaces](../../wit/README.md) in this checkout.
Test and package dX without downloading the application repository.
Use [package dependencies](../../support/README.md#offline-packages) for code shared by both projects.
Run the [installed examples](../guide/installation.md#copy-an-example-to-edit) without either checkout.

## Website

[dialect-x/dialect-x.github.io](https://github.com/dialect-x/dialect-x.github.io) maintains the static site for `dialect-x.com`.
The browser examples run the compiler adapter from the same [pinned release](https://github.com/dialect-x/dialect-x.github.io/blob/main/tools/release.txt) as the searchable standard library.
The [dX documentation renderer](../../support/README.md#generating-an-api-page) produces the module pages.
The [organization overview](https://github.com/dialect-x/.github/blob/main/profile/README.md) and repository guides use the [shared artwork](https://github.com/dialect-x/dialect-x.github.io#brand-assets).

When updating the pin, [preview the site](https://github.com/dialect-x/dialect-x.github.io#preview) and check the example results and declaration links.
GitHub Pages publishes the checked output from the website repository's `main` branch.
Follow the [DNS and HTTPS guide](https://github.com/dialect-x/dialect-x.github.io/blob/main/ops/README.md) to verify the organization domain, attach it to Pages and check redirects from `www`.

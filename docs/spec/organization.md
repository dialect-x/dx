# Organization and website

[Specification](../../spec.md) · [Direction and open work](index.md#direction-and-open-work) · [Glossary](../glossary.md)

[dialect-x/dx](https://github.com/dialect-x/dx) is the authoritative repository for compiler development and releases.
Keep a single authoritative branch for each project and publish releases only at milestones.
The [pinned seed](../../tools/seed.sh) and latest toolchain downloads come from this repository.
The bootstrap package identifier is independent of the repository URL.

Write the user-facing changes, runnable examples and migration guidance in `releases/vX.Y.Z.md`.
Check the examples against the packaged CLI outside the checkout.
The publish job requires the matching file from the tag.
Rehearse [packaging and clean bootstrap](../../.claude/skills/dx-compiler/references/migration/bootstrap.md) locally before tagging.
Push an annotated `vMAJOR.MINOR.PATCH-rc.N` tag to run the [compiler milestone](../../.github/workflows/compiler-release.yml) and [Tree-sitter](../../.github/workflows/tree-sitter.yml) checks without publishing.
If a check needs code changes, keep the original tag and increment the candidate number.
When both workflows pass, tag the same revision as `vMAJOR.MINOR.PATCH` to rerun the checks and publish the verified package.
Compare both public download routes with the local package using `tools/check-release.sh --latest vMAJOR.MINOR.PATCH DIRECTORY`.
When changing download locations, verify the original tag object and all release files, including both checksums.
Exercise [release tests](../../tests/release.sh) and rebuild a fresh checkout from the public download before retiring the old location.

1. Extract `pkg/` and `app/` into `dialect-x/pkg` and `dialect-x/app` once core CI runs independently.
   Keep minimal compiler fixtures in the toolchain repository.
   Use sibling checkouts named `dx`, `pkg` and `app` for development and pin revisions for integration CI.
   Run the package tests, replay and outline commands, both benchmarks and all three component builds from a fresh workspace.
   Keep WIT in `dx/wit` and grant the shared workspace explicitly.
   Update cross-repository links, manifest paths, license files and release checks before removing the original trees.
2. Build a static site for `dialect-x.com` with the [dX documentation renderer](../../pkg/README.md#generating-an-api-page).
   Start with a language overview, installation, runnable examples and a searchable standard library index.
   Check links and examples in a preview and test the Pages deployment at its default URL before the DNS switch.
   [Verify the domain for the organization](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/verifying-your-custom-domain-for-github-pages) and [configure it on the Pages site](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site) before pointing web traffic there.
   Check HTTPS, the canonical URL and redirects once DNS resolves.

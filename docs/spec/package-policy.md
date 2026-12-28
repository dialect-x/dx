# Package selection, reuse and native files

[Specification](index.md) · [Registry discovery](dependencies.md#discovering-packages) · [Git dependencies](dependencies.md#resolving-dependencies) · [Host providers](providers.md)

A registry is a collection of independent libraries.
An application chooses which libraries and revisions to accept.
This note compares package managers and proposes how dX could support that choice.
Only the commands in [current behavior](#current-behavior) and the linked command references describe implemented features.

## Current behavior

| Task | Command | Inputs and effects |
| --- | --- | --- |
| Browse a checkout | `dx deps --json --registry DIR` | Lists declarations without following their dependencies. |
| Preview a fetch | `dx fetch --plan DIR` | Reads direct requests from the root declaration. |
| Select a graph | `dx fetch DIR` | Acquires Git snapshots, verifies the graph and writes the root lock. |
| Populate another checkout | `dx fetch --locked DIR` | Can contact Git and write the project cache while preserving the lock. |
| Verify the graph offline | `dx deps --json DIR` | Checks pinned inputs and reports resolved edges, including transitive dependencies. |
| [Review a lock change](dependencies.md#comparing-git-locks) | `dx deps --json --compare-lock FILE [DIR]` | Compares the verified current graph with an explicit baseline offline. |
| Inspect component providers | `dx deps --json --package-index DIR` | Requires checked WIT packages and reports the contracts and provider declarations. |

[Git libraries](../../.claude/skills/dx/references/commands/dependencies.md#fetching-pinned-git-libraries) use full commits and optional package directories.
Each pinned library has a file inventory and a digest in the root `dx.lock`.
The declaring project controls which additional repositories a transitive dependency may request.
Local path dependencies remain editable.
Pinning an application’s dependencies does not freeze the application or its editable neighbors.

For a reproducible build, review the manifest and lock together.
Populate snapshots with `dx fetch --locked`, then check and build with the reviewed inputs and no network access.
[Cargo's fetch options](https://doc.rust-lang.org/cargo/commands/cargo-fetch.html) distinguish preserving a lock from going offline and combine the two under `--frozen`.
[pnpm fetch](https://pnpm.io/cli/fetch) likewise separates acquiring files from an offline install.

## When is a new dependency old enough?

[pnpm's minimum release age](https://pnpm.io/settings/dependency-resolution#minimumreleaseage) covers direct and transitive dependencies and allows specific exceptions.
It [warns and skips missing registry times by default](https://pnpm.io/settings/dependency-resolution#minimumreleaseageignoremissingtime).
[Cargo](https://doc.rust-lang.org/cargo/reference/config.html#resolverincompatible-publish-age) can reject recent versions using a registry's publication time while preserving versions already locked.
Its [registry setting](https://doc.rust-lang.org/cargo/reference/config.html#registriesnamemin-publish-age) depends on registry support.
[uv](https://docs.astral.sh/uv/reference/cli/#uv-lock--exclude-newer) checks the upload time of each distribution file.
A new binary can arrive weeks after the source release.

Git lets a writer set both [commit timestamps](https://git-scm.com/docs/git-commit-tree#_date_formats) and the [tag timestamp](https://git-scm.com/docs/git-tag#_on_backdating_tags).
Even a correctly signed object can describe an earlier date.
The Git timestamp in a [Go pseudo-version](https://go.dev/ref/mod#pseudo-versions) identifies a revision but gives no lower bound on the time it has been public.
A timestamp checked into a package's own repository has the same problem.

### Proposed opt-in waiting period

Start with an [offline comparison](dependencies.md#comparing-git-locks) between a trusted baseline lock and the candidate graph.
A contributor may change both the manifest and the proposed lock in one patch.
Treating every entry in that patch as previously accepted would bypass the waiting period.
Evaluate changes to direct and transitive pins before accepting a new lock.
Report changed nicknames, dependency paths, new repository grants and changed files even when the public package name stays the same.

Use one of two explicitly chosen sources of time.

| Evidence | Meaning | Who controls it |
| --- | --- | --- |
| Independently recorded publication | The exact source or artifact was available through the registry by that time. | A publication service or witness trusted by the consumer. |
| First observation | This consumer has known the exact input for at least that long. | A protected local store or shared CI service outside the proposed checkout. |

Bind each observation to the repository identity, full revision, normalized package directory and verified inventory digest.
Record binary observations separately by target and file digest.
Do not reuse a source timestamp for a new binary or inherit an observation solely from a package name.
A local observation reveals nothing about earlier public availability.
Losing the local record restarts the wait unless an independent record can be verified.

For example, with a two-day local wait, a commit dated ten years ago and first fetched on Monday at noon becomes eligible on Wednesday at noon.
A replacement binary observed on Tuesday at noon waits until Thursday at noon.
Use the consumer's clock and keep volatile times out of the lockfile.
If strict policy lacks a trusted time or receives a future date, report the affected pin, evidence and next action.
An urgent fix can use a reviewed exception limited to an exact digest with a reason and expiration.
A waiting period allows time to notice problems and can also delay fixes.
Keep it optional.

Replay an already reviewed lock offline without consulting the clock.
Keep later withdrawal notices and explicit revocation policies separate from the age decision.
A registry with mutable metadata should consider [The Update Framework](https://theupdateframework.github.io/specification/latest/) for trusted updates, rollback checks and expiration.
A decentralized Git checkout needs no mandatory publication service.

## Three kinds of deduplication

1. **Version selection** decides which code a graph can use.
   [Cargo](https://doc.rust-lang.org/cargo/reference/resolver.html#version-incompatibility-hazards) tries to reuse compatible versions and can retain incompatible ones with distinct types.
   [Go](https://go.dev/ref/mod#minimal-version-selection) selects the highest required version for each module path.
   In dX, the [root can pin independent directories separately](dependencies.md#resolving-dependencies).
   Requests for one package must agree on a commit and conflicts report both paths.
   Sibling path dependencies move together.
   An update review should distinguish a changed commit from changed package contents.
2. **Library identity** determines whether types and definitions are shared.
   In dX, two nicknames for the same repository, commit and normalized directory share one library.
   Sibling directories can declare different libraries.
   Moving a package changes its pinned identity and inventory digest even when all files are identical.
   A registry listing may contain multiple packages with the same display name.
   Choosing a directory makes the selection explicit.
3. **File storage** determines how many copies of the bytes occupy disk.
   [pnpm](https://pnpm.io/motivation) stores identical files once and [can clone them on write](https://pnpm.io/settings/node-modules#packageimportmethod).
   [Go's module cache and verification](https://go.dev/ref/mod#module-cache) separate local reuse from checks against recorded hashes.
   The [Go checksum database](https://go.dev/ref/mod#checksum-database) helps detect inconsistent public downloads.
   It does not attest when a specific build was published.

### Proposed storage policy

dX already reuses [Git metadata across consecutive siblings](../../bench/builds.md#packages-in-one-git-repository) and checks each package's own inventory.
Measure repeated file bytes across projects and versions before adding a shared store.
Keep the project's verified snapshots sufficient for offline use when the shared store is absent.

A shared store could use immutable file contents keyed by digest.
Verify the selected bytes before use and stage each complete snapshot beside its destination.
Prefer a copy-on-write clone with a copy fallback for files visible to ordinary editors.
A writable hard link can let an edit in one project change the store and other consumers.
Give the store explicit size and pruning controls and keep private packages out of public lookups.
Never merge nominal identities solely because two files have matching contents.

## Native assets and cross-compilation

[pnpm](https://pnpm.io/settings/dependency-resolution#supportedarchitectures) lets users request optional packages for several operating systems, processors and C libraries.
[Go build constraints](https://pkg.go.dev/cmd/go#hdr-Build_constraints) can select source files by target.
[Cargo build scripts](https://doc.rust-lang.org/cargo/reference/build-scripts.html#inputs-to-the-build-script) distinguish the machine running the builder from the target.
Cargo's [links field](https://doc.rust-lang.org/cargo/reference/build-scripts.html#the-links-manifest-key) also prevents competing providers of the same linked native library.
[Python's platform tags](https://packaging.python.org/en/latest/specifications/platform-compatibility-tags/) distinguish glibc and musl and specify minimum compatible versions.

dX already separates [runtime requirements and grants](providers.md) from the [artifact triple and profile](providers.md#locating-published-artifacts).
A Linux process can request a Wasm component for a different runtime.
The [pinned provider flow](providers.md#publishing-artifacts-for-a-pinned-dependency) records the selected Git identity and checks file digests.
Reuse these contracts for native downloads before introducing another package format.

### Proposed target selection

- Keep the build host, runtime platform and output target explicit.
  A tool executed during a build needs a host binary.
  A library linked into the result needs a target binary.
  Cross-compilation must never execute the target file to discover its capabilities.
- Describe each variant with its owning pin, provider, target triple, ABI, profile, required CPU features, minimum OS or libc version, size and digest.
  Record the selected files for each requested target separately from the portable source inventory.
  Keep those selections reviewable without rewriting the lock when switching hosts.
- Resolve from metadata before downloading.
  Acquire files for requested targets only and allow explicit prefetch of a deployment matrix.
  Reject a missing or ambiguous match with the incompatible fields.
  Require an explicit choice for competing providers and an explicit command to run a [builder](components.md#running-a-provider-builder).
- Verify sizes and digests before publishing or running anything.
  Give each replacement file its own age decision.
  Keep execution grants separate from fetch permission.

## Acceptance checks for future changes

| Case | Required observation |
| --- | --- |
| An old-looking commit appears in a proposed lock | The trusted baseline reveals the addition and missing evidence cannot satisfy strict age policy. |
| A transitive pin changes with the same nickname | The review identifies the dependency path and both inventories. |
| A private repository has no publication service | Local observation works without contacting a third party. |
| An approved lock is replayed with the network and clock unavailable | The verified snapshots suffice and the lock stays byte-identical. |
| One dependency is reached through a diamond | Types agree and the provider is acquired once. |
| Two projects reuse identical file contents | Editing or removing either snapshot leaves the other project intact. |
| A registry moves a library to a new directory | The review shows the path change even if all file bytes match. |
| Linux x86-64 GNU, Linux x86-64 musl, Linux ARM64 and Apple Silicon macOS request the same library | Each gets only compatible assets or an explicit diagnostic. |
| An ARM64 host builds an x86-64 target | The host tool runs and the target file stays unexecuted. |
| A new native file appears under an old source pin | The old inventory cannot authorize the new file or transfer its age. |

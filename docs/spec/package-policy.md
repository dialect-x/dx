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
| [Select affected packages](dependencies.md#selecting-affected-packages) | `dx deps --registry --affected PACKAGE DIR` | Lists a changed package and its consumers through declared local paths. |
| [Find packages to pin together](dependencies.md#finding-packages-to-pin-together) | `dx deps --registry --pin-group PACKAGE DIR` | Follows local paths in both directions to identify libraries that share a Git revision when pinned together. |
| Preview a fetch | `dx fetch --plan DIR` | Reads direct requests from the root declaration. |
| [Review direct declarations](dependencies.md#comparing-root-fetch-plans) | `dx fetch --plan --compare FILE [DIR]` | Compares direct Git pins, editable paths and repository grants offline. |
| Select a graph | `dx fetch DIR` | Acquires Git snapshots, verifies the graph and writes the root lock. |
| [Select a revision](dependencies.md#accepting-a-manifest-and-lock-together) | `dx fetch --prepare-update DIR --pin NAME COMMIT` | Saves the original files and updates aliases of one direct package in a separate proposal. |
| Resolve a proposal | `dx fetch --resolve-update DIR` | Fetches the approved graph and updates only the proposed lock. |
| [Compare with the live pins](dependencies.md#comparing-git-locks) | `dx deps --compare-lock --candidate DIR --files` | Reports changed pins and their files without installing the proposal. |
| [Accept both files](dependencies.md#accepting-a-manifest-and-lock-together) | `dx fetch --accept-update DIR` | Checks the baseline, the new graph and any requested waiting period offline. |
| [Propose a new lock](dependencies.md#preparing-a-candidate-lock) | `dx fetch --print-lock DIR` | Installs verified snapshots and prints the proposed lock while keeping the project lock intact. |
| [Accept a reviewed lock](dependencies.md#accepting-a-reviewed-lock) | `dx fetch --accept-lock FILE [DIR]` | Rechecks local snapshots offline and installs the reviewed bytes. |
| Populate another checkout | `dx fetch --locked DIR` | Can contact Git and write the project cache while preserving the lock. |
| [Unpack one package](dependencies.md#unpacking-one-dependency) | `dx fetch --locked --unpack NICKNAME DEST DIR` | Copies one direct Git dependency after verifying the graph offline. |
| [Restore sibling paths](dependencies.md#unpacking-a-package-with-its-siblings) | `dx fetch --locked --unpack-tree NICKNAME DEST DIR` | Restores a direct package and its dependencies at the same repository revision. |
| [Try a proposed package](dependencies.md#unpacking-a-proposed-lock) | `dx fetch --locked --unpack-tree NICKNAME DEST --candidate FILE DIR` | Copies verified proposed sources offline before acceptance. |
| [Export reviewed packages](dependencies.md#exporting-reviewed-snapshots) | `dx fetch --locked --export SNAPSHOTS DIR` | Writes a new directory containing just the locked inventories. |
| [Restore offline](dependencies.md#restoring-snapshots-without-git) | `dx fetch --locked --from SNAPSHOTS DIR` | Copies missing verified snapshots without Git or a lock change. |
| Verify the graph offline | `dx deps --json DIR` | Checks pinned inputs and reports resolved edges, including transitive dependencies. |
| [Review a lock change](dependencies.md#comparing-git-locks) | `dx deps --json --compare-lock FILE [DIR]` | Compares the verified current graph with an explicit baseline offline. |
| [Find file edits](dependencies.md#finding-modified-files) | `dx deps --json --compare-lock FILE --files [DIR]` | Compares verified snapshots and separates edits from additions and removals. |
| [Check a waiting period](dependencies.md#checking-the-age-of-git-pins) | `dx deps --compare-lock FILE --min-age 48h --as-of TIME --observations HISTORY` | Checks each new or changed source against the consumer’s history. |
| Inspect component providers | `dx deps --json --package-index DIR` | Requires checked WIT packages and reports the contracts and provider declarations. |

[Git libraries](../../.claude/skills/dx/references/commands/dependencies.md#fetching-pinned-git-libraries) use full commits and optional package directories.
Each pinned library has a file inventory and a digest in the root `dx.lock`.
The declaring project controls which additional repositories a transitive dependency may request.
Local path dependencies remain editable.
Pinning an application’s dependencies does not freeze the application or its editable neighbors.

In the development checkout, [try the new shipping fee](../guide/package-updates.md) in a command and a component while the live builds still use the original pins.
Use `--prepare-update`, `--resolve-update` and `--accept-update` with the same proposal directory.
Pause access to the project while installing the two files.

For a reproducible build, review the manifest and lock together.
Use `dx deps --compare-lock ACCEPTED --candidate PROPOSED` to verify the proposed graph offline before installing its lock.
Use `dx fetch --locked` with access to Git or [restore from another project](../guide/package-updates.md#restore-from-another-project) with `--locked --from SNAPSHOTS`.
Use `dx fetch --locked --export SNAPSHOTS` to transfer a reviewed set without exposing other revisions cached by the source project.
With dX v0.21.0 or later, add [`--since-lock FILE`](dependencies.md#skipping-snapshots-the-receiver-already-has) when the receiving project already holds the packages in an earlier lock.
Once populated, the project can check and build offline without retaining access to the source.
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

### Opt-in waiting period

Try the [shipping example](../guide/package-updates.md#try-a-consumer-waiting-period) with a backdated commit and a [48-hour check](dependencies.md#checking-the-age-of-git-pins).
Use `dx deps --compare-lock` with `--observe-at` to record an observation and with `--min-age` to require enough history.
The consumer supplies both times and the history.
The commands make no claim about publication dates.
Ordinary fetches and comparisons have no waiting period.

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

### Snapshot reuse across revisions

One client on Linux amd64 fetched all eight libraries from four revisions of [a package repository](https://github.com/dialect-x/pkg) in order with dX v0.16.0.
Each step used the package directories from `dx deps --json --registry` on that revision and kept the previous snapshots.
To repeat the measurement, point each pin at the same local clone, run `dx fetch` after each change and sum the file sizes under `_build/dx-deps`.
Group those files by content to count distinct bytes.
The totals include tests and exclude filesystem metadata, Git objects and compiler caches.

| Revision | Change | Current bytes | New snapshots | New file bytes |
| --- | --- | ---: | ---: | ---: |
| [5028b438](https://github.com/dialect-x/pkg/commit/1b355beef9e670dfdec206e2613199f59b961fef37a57924f7d0c952ed1b1e86) | Initial selection | 239,327 | 8 | 239,327 |
| [a8cb7a26](https://github.com/dialect-x/pkg/commit/a8cb7a260794f4b4ff5f73a49b34f88fa9ff0df469868c7f29ce4dfb05c9b04c) | Move Layout to stable | 239,327 | 1 | 11,905 |
| [328b60cc](https://github.com/dialect-x/pkg/commit/328b60cc465d39d37f05e96f9fb581b732e89dbc4653fc502decbebd2b564349) | Edit only the guide | 239,327 | 0 | 0 |
| [d39f3085](https://github.com/dialect-x/pkg/commit/d39f30857b2476bcd6c2e4a7d409b6a555d2697cfd126ff0fa9eb5506faad2a3) | Add a Frame test | 240,876 | 1 | 7,617 |

Four complete copies would contain 958,857 bytes.
Reusing whole snapshots left 258,849 bytes in the project.
Storing each distinct file once could save another 17,973 bytes, about 7% of that total.
All 56 files in the final selection had distinct contents.
A second project fetching the same lock needed its own 240,876 bytes.
Its graph stayed valid offline after an edit to the first project's cache caused verification to fail there.
This small sample suggests measuring reuse across projects separately from duplication within one graph.

The [overlapping project benchmark](../../bench/builds.md#restoring-an-accepted-graph) gives a separate estimate for a second consumer.
The four generated projects selected 137 package snapshots in total with 96 distinct inventory digests.
Those snapshots occupied 7,672 bytes of file contents before sharing and would take 5,376 bytes with one copy per digest.
The identical example modules reduce the per-file minimum to 3,191 bytes.
All 274 files together used 1,122,304 bytes of allocated file blocks on ext4.
File sizes alone say little about disk usage for many tiny packages.

For the two projects using real libraries, the common Analysis package accounts for all 112,767 repeated bytes.
Storing each distinct snapshot once would remove that duplication.
Sharing by file would save no further bytes.
The [installed fetch command](../../bench/builds.md#restoring-an-accepted-graph) restored all eight packages and reported the verified graph in a median 38.0 ms over 12 trials.
Exporting to a separate directory first brought the total to 59.3 ms.
A locked local Git fetch with the same graph report took 91.9 ms.
With all eight snapshots already in place the restore and report still spent 31.1 ms checking them twice.

Four example projects used [the same registry revision](https://github.com/dialect-x/pkg/tree/d15850ba20ad283bb046ea4fee4ffa1ed793a09848ee91a49ae0b6fad54fa69e).
The following direct selections also brought in their local dependencies.

| Project | Direct selections | Pins | Files | Bytes |
|---|---|---:|---:|---:|
| Tools | analysis, documentation, frame, html, physics, stream and technical-analysis | 7 | 53 | 228,971 |
| Peer | acp, line-reader, markdown, mcp and terminal | 5 | 36 | 119,444 |
| Editor | gui, svg, terminal, yaml, line-reader, sqlite and markdown | 14 | 105 | 379,753 |
| Report | svg, scene, line-reader, mapped-file, sqlite, html and analysis | 10 | 56 | 246,346 |

The [combined plan](dependencies.md#planning-a-snapshot-transfer) counted 36 requests for 250 files and 974,514 bytes.
The export matched its prediction of 23 snapshots, 178 files and 710,589 bytes.
Copying each snapshot once saved 263,925 bytes (27.1%).
Sharing individual files would have saved no additional bytes in this selection.

### Updating connected packages

A second trial pinned all 21 libraries in [one registry revision](https://github.com/dialect-x/pkg/tree/0e65e075ddc9de57c112111abebc434df0d56a169cc7bed1dbfe014aa8dec330).
Each dependency named its own package directory.
To reproduce the comparison, use one local clone as the repository for every pin and keep both sets of sources in the project cache.
Move the pins to [the later revision](https://github.com/dialect-x/pkg/tree/964615de38f83777ef8e0974be24c438a9a91bc78accdd2a66936d79e3976690) and run the [file comparison](dependencies.md#finding-modified-files) before accepting the new lock.

Four packages had different files.
Moving just those pins caused conflicting requests for Scene.
From the root of either revision, find the [connected packages](dependencies.md#finding-packages-to-pin-together) with this command.

```sh
dx deps --registry --pin-group incubator/protocol/acp --pin-group incubator/protocol/mcp \
  --pin-group stable/ui/components --pin-group stable/ui/gui .
```

Both listings contained the same eleven directories.
Updating those eleven pins kept ten at their original revision.
Omitting any of the other seven from the update still produced a conflict.
A local path from GUI led to Scene and then Frame.
SVG also depended on Frame, so SVG and its Color dependency had to move with it.
All eleven changed pins needed new observations under the consumer's waiting period.
Only the four edited libraries needed new snapshots.

| Project | Snapshots | Files | Content bytes |
| --- | ---: | ---: | ---: |
| Reviewer retaining both revisions | 25 | 197 | 757,584 |
| Second project restored from the reviewed lock | 21 | 156 | 581,189 |

The second project restored every snapshot offline.
Editing one file in the reviewer's cache failed verification there and left the second project's tests passing.
Together the two caches held 1,338,773 bytes.
Keeping one copy per snapshot would require 757,584 bytes.
Keeping each distinct file once would require 636,213 bytes.
These counts exclude directory entries, filesystem allocation and metadata.

For a repeat transfer, start the second project at the earlier revision and retain its cache.
Export the new graph with `--since-lock` and the first project's earlier lock.
The four new snapshots contained 50 files and 212,518 content bytes.
Reusing the other 17 saved 368,671 bytes, about 63% of a full transfer.
The receiver reproduced the complete export byte for byte.
An empty receiver and one missing a reused snapshot both rejected the transfer before installing any of the four new snapshots.

### Proposed storage policy

dX already reuses [Git metadata across consecutive siblings](../../bench/builds.md#packages-in-one-git-repository) and checks each package's own inventory.
The [offline reader](dependencies.md#restoring-snapshots-without-git) reuses complete snapshots across revisions and projects by digest.
Each project owns independent files so writes cannot propagate through hard links.
Measure the hit rate across projects before adding a shared store.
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

With dX v0.31.0 or later, [`share/`](dependencies.md#sharing-source-files-with-other-tools) lets a single source pin supply a generator, its C headers and its portable C implementation.
[Unpack the package](dependencies.md#unpacking-one-dependency) before explicitly invoking the generator or compiling a host.
The snapshot holds the same source bytes across platforms.
A compiled library still needs a target-specific selection.

dX already separates [runtime requirements and grants](providers.md) from the [artifact triple and profile](providers.md#locating-published-artifacts).
A Linux process can request a Wasm component for a different runtime.
The [pinned provider flow](providers.md#publishing-artifacts-for-a-pinned-dependency) records the selected Git identity and checks file digests.
The consumer can already keep several builds of the same pin under different triples and profiles without changing `dx.lock`.
Use [`--export-pinned-provider`](providers.md#exporting-a-published-provider) to transfer a single inventory and its verified files independently of the sources.
With dX v0.21.0 or later, [export just the inventories](../guide/provider-builds.md) with `--inventory-only` and [compare them](providers.md#choosing-a-provider-build) before acquiring the files.
Request an exact triple and profile for each build you need.
The command reports all missing and ambiguous builds together.
Use [`--import-pinned-provider`](providers.md#importing-a-published-provider) to copy a reviewed variant to a consumer that has already verified the same pin.
Add `--verify-inventory REVIEWED` on both export and import to detect a changed publication or delivery even when the replacement files match the new digests.
For example, asking for `aarch64-unknown-linux-musl` with only an `aarch64-unknown-linux-gnu` build available reports a missing inventory.
The triple is an explicit lookup key.
Checking the inventory and file digests alone cannot establish that a native binary runs on the requested machine.
Reuse these contracts for native downloads before introducing another package format.

### Proposed target selection

- Keep the build host, runtime platform and output target explicit.
  A tool executed during a build needs a host binary.
  A library linked into the result needs a target binary.
  Cross-compilation must never execute the target file to discover its capabilities.
- Describe each variant with its owning pin, provider, target triple, ABI, profile, required CPU features, minimum OS or libc version, size and digest.
  Record the selected files for each requested target separately from the portable source inventory.
  Keep those selections reviewable without rewriting the lock when switching hosts.
- Extend the [offline inventory selection](providers.md#choosing-a-provider-build) to remote downloads.
  Acquire files for requested targets only and allow explicit prefetch of a deployment matrix.
  Resolve the full request before downloading and report every missing or ambiguous match.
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

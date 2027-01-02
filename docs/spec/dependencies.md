# Libraries, names and dependency resolution

[Specification](../../spec.md) · [Bootstrap and distribution](index.md#bootstrap-and-distribution) · [Glossary](../glossary.md)

An [inline namespace](../../.claude/skills/dx/references/language/namespaces.md) and an imported file share a resolver.
A top-level `(namespace math ...)` can move to `math.dx` with `(import math)` at its old location.
A quoted import resolves [JSON settings](data-imports.md) or [CSV columns](csv-imports.md) under the same source root.

[Local libraries](../../.claude/skills/dx/references/language/namespaces.md#local-libraries) support direct and transitive path dependencies between separate checkouts.
A shared provider has one nominal identity across callers.
Library cycles and conflicting identities report the dependency chains.
The compiler reads a data-only `lib.dx` beside the entry file, enforces exposed namespaces and resolves each provider’s internal imports under its own source root.
Run `tests/commands.sh libraries` to check cross-library edits, including manifest changes that preserve source order.

## Checking a library declaration

Use `dx check lib.dx` to validate a proposed library declaration before creating its targets or fetching dependencies.
When the first form in a file named `lib.dx` starts with `library`, the compiler requires exactly one data-only declaration.
The checker validates the same fields as the dependency resolver and keeps the original syntax for editor requests.
It rejects extra forms and attempts to import the declaration or build it as a Wasm module.
A file named `lib.dx` that starts with an ordinary function or import still behaves as a source module.

When upgrading, rename each `dx.lib` to `lib.dx` and update any scripts that refer to the old path.
For Git dependencies, migrate providers first and pin commits containing the new manifest.
Run `dx fetch` to regenerate `dx.lock` because inventory digests include the file names.
Use `dx deps --json` to check the paths and dependencies before committing the new lockfile.

## Discovering packages

Run `dx deps --registry [DIR]` to browse an unpacked collection of libraries.
Add `--json` for a machine-readable report.
The [scanner](../../compiler/registry.dx) uses the same `lib.dx` declarations as the compiler.
The directory defaults to the current working directory.
Pass a subdirectory to limit the scan and make paths relative to that subtree.

An author can group packages by topic, maturity, organization or any other directory convention.
The registry needs no root manifest, generated index or reserved channel names.
For example, these commands list the [offline copies](../../support/README.md#offline-packages) in the compiler checkout and then inspect a single package.

```sh
./dx deps --registry support/vendor
./dx deps --json --registry support/vendor/frame
```

The second command reports the following package.

```json
{"format":"dx-registry-v1","packages":[{"name":"frame","directory":".","source":".","expose":["batch","canvas","rectangle"],"targets":[]}]}
```

- The `packages` array is sorted by relative directory.
  The selected directory itself appears as `.` if it declares a library.
  A name can appear at several paths.
- Each `source` is relative to that library's directory.
  The `expose` and `targets` arrays list public namespaces and declared target names in sorted order.
- A library declaration ends discovery of packages in that subtree, including any nested fixtures.
  A plain source module named `lib.dx` permits traversal.
  The scan skips symlink entries, hidden subdirectories, `_build` and `node_modules`.
- The command reads directory entries and regular `lib.dx` files.
  A listing, read, parse or declaration error fails the command before printing any packages.
  Discovery leaves dependencies, lockfiles, source modules and builders alone.

To use a result, [pin its directory](../../.claude/skills/dx/references/commands/dependencies.md#fetching-pinned-git-libraries) relative to the repository root at the chosen commit.
A subtree scan omits its own prefix, so restore that prefix when writing the pin.
Treat a listing as a view of the local checkout.
Use `dx fetch` and `dx deps --json` on the consuming application to verify the selected graph.
The [package management study](package-policy.md) discusses publication times, reuse and native files.

Run `./dx test compiler/registry.test.dx compiler/git-tree.test.dx compiler/fetch.test.dx` and `tests/commands.sh deps git-libraries` to check declaration boundaries, repeated names, workspace limits and diagnostics.

In VS Code, [find a workspace package](../../plugins/vscode/README.md#find-a-workspace-package) to inspect the same declarations with unsaved changes.
The language server uses the same scanner as a committed tree, with file access supplied by the editor.

### Following editable dependencies in an editor

The [language server](../../plugins/vscode/README.md#follow-a-local-dependency) resolves a local `depend` nickname or `path` literal relative to the declaring package.
Go to Definition reads the target `lib.dx` directly and selects its quoted library name.
Find All References on the name, nickname or path lists one nickname for each direct dependency on that file.
Both requests prefer open buffers in the same trusted workspace folder and never fetch Git pins.

The reference search follows the registry discovery rules above.
A malformed manifest makes its subtree unavailable while other packages remain searchable.
Use [`dx deps --why NAME`](#explaining-a-dependency) for a project's transitive graph, including Git pins.

### Searching a registry at a Git commit

Use `dx fetch --registry REPOSITORY COMMIT [--name NAME] [--exposes NAMESPACE] [--subject NAME] [--json | --propose NICKNAME DIR [--directory PATH] [--with-lock]] [DIR]` before adding a dependency.
Supply a public HTTPS URL or a Git path relative to `DIR`, which defaults to the current directory.
Use the full lowercase commit ID from a trusted source.
Branches, tags and shortened IDs are rejected before contacting Git.

For example, this search reads a sibling repository at its committed revision, including when its working tree has changed.

```sh
commit=$(git -C ../collection rev-parse HEAD)
dx fetch --registry ../collection "$commit" --exposes shape --name vector --json
```

The report uses the same [paths and fields](#discovering-packages) as a scan of the repository root.
Use the exact repository, commit and selected `directory` to [prepare a Git dependency](#adding-dependencies-without-fetching).
Review every match because several packages can expose the same namespace.
An empty result succeeds.
A malformed reachable declaration fails the whole search even if the filters would exclude it.

Git fetches one revision in a temporary bare repository and may transfer its entire tree.
The reader requests regular `lib.dx` files in batches and skips descendants of an identified package.
The search never checks out files, runs package code or follows dependency declarations.
It needs no project manifest and writes no project lock or snapshot.
Use `dx deps --registry` on a checkout for offline discovery, NUL-separated directories and dependency queries.

To turn one matching package into a [proposed dependency](#accepting-a-manifest-and-lock-together), replace `--json` with `--propose NICKNAME DIR`.
For example, run these commands from a project with a `lib.dx` file and a sibling repository named `collection`.

```sh
commit=$(git -C ../collection rev-parse HEAD)
dx fetch --registry ../collection "$commit" --exposes shape --name vector --propose geometry review
dx fetch --plan --summary --candidate review
```

An empty selection or more than one result leaves the proposal directory absent.
To pick between matches, add `--directory PATH` after `--propose geometry review`.
Use a repository-relative directory from the listing, including `.` for the root.
The package at that path must meet all the search conditions.
An ambiguous search prints up to five matching directories.
Use the JSON listing for the full set.

A proposal saves the selected Git dependency in `review/lib.dx` with the original files in `review/base`.
The lookup needs Git and can contact the specified repository.
By default the lookup leaves the project's `lib.dx`, `dx.lock` and package cache alone.
Review the plan before running `dx fetch --resolve-update review` to fetch the selected sources and resolve their dependencies.
[Try the proposed graph](../../.claude/skills/dx/references/commands/evaluate.md#try-a-proposed-dependency) before using `dx fetch --accept-update review`.
If you already have the directory, [prepare the same pin offline](#adding-dependencies-without-fetching) with `--prepare-update` and `--add-git`.

#### Resolving the proposal during the search

If you are ready to fetch the proposed dependencies, add `--with-lock` after the proposal directory.

```sh
dx fetch --registry ../collection "$commit" --exposes shape --name vector --propose geometry review --with-lock
dx deps --compare-lock --candidate review
```

This is an alternative to the separate proposal and resolution steps above.
The resolver reuses the Git data from the search for packages in that same repository at that same commit.
It may contact other repositories allowed by the proposed manifest.
For a preview of that access before resolution, omit `--with-lock` and inspect the plan first.

The command publishes `review` only after the graph passes the usual update checks.
As with `--resolve-update`, verified snapshots can remain in the project cache even if a later dependency fails.
The private Git repository lasts only for this command.
The project's manifest and lock stay unchanged until you accept the proposal.

### Finding a package by name or namespace

Use `dx deps --registry --name vector collection` to match the name in a `library` declaration.
Use `dx deps --registry --exposes shape collection` to find packages that list `shape` in `expose`.
For a nested namespace such as `image/pixel`, supply the whole path.
Both filters match exactly and preserve case.
The directory can have any name.

Combine `--name`, `--exposes` and [`--subject`](#finding-a-package-by-subject) in any order to require every condition.
For example, `dx deps --registry --subject format --exposes shape --name vector collection` finds the package below.
Each filter can appear once.
Use these filters separately from `--affected` and `--pin-group`.

The report includes all matching directories even when multiple libraries have the same name.
A search still checks every declaration and prints nothing on error.

### Finding a package by subject

Use `dx deps --registry --subject NAME DIR` to find libraries under a directory name anywhere in a collection.
For example, `--subject ui` finds both `stable/ui/gui` and `proposals/ui/input`.
A library can also name subjects outside its directory in the [module header](../../.claude/skills/dx/references/language/syntax.md#documentation-comments) of its `lib.dx`.
For a vector library in `stable/format/vector`, add `ui` as an extra subject.

```dx
; @module
; Describes vector shapes for rendering and interchange.
; @subject ui

(library "vector" (expose shape))
```

Run both searches from the parent of the collection.

```sh
dx deps --registry --subject format collection
dx deps --json --registry --subject ui collection
```

Both searches report `stable/format/vector`.
Use that directory in every Git dependency on this package.
The same repository, revision and directory give both callers the same nominal types and a [shared snapshot](../../.claude/skills/dx/references/commands/dependencies.md#sharing-a-pin-with-an-editable-library).
Adding a label edits the manifest file, so commit it and review the new pin before fetching the updated package.

- Match complete parent directory names below the scan root, with the same spelling and case.
  Neither the scan root nor the package's own directory name counts as a parent.
  A scan starting at `collection/stable/ui` cannot see packages in `collection/stable/format`.
- Put one `@subject NAME` per line in the initial `; @module` block and leave an empty source line before the library form.
  Use a nonempty name without a slash, a leading dash or surrounding whitespace.
  The names `.` and `..` are reserved.
  Spaces inside a label are allowed.
  The scanner ignores fenced examples and ordinary comments outside the header.
- The optional `subjects` field lists only the labels from the header in sorted order, without repeats.
  A directory appears once even if it matches both its location and a label.
  The filter still checks every library declaration in the selected tree.
  It never follows a link or turns a subject into a fetch path.

### Selecting affected packages

Use `dx deps --registry --affected PACKAGE DIR` to list a changed library and its direct and indirect consumers in the same collection.
Give the directory printed by the registry, relative to `DIR`.
Repeat `--affected` for multiple changes.
The result lists each matching directory once in registry order.

For example, suppose `stable/ui/plot` declares a path dependency on `stable/format/vector` and `incubator/demo` depends on Plot.
A change to Vector calls for testing all three libraries, even when they have different subjects.

```sh
dx deps --json --registry --affected stable/format/vector .
dx deps --registry --affected stable/format/vector --print0 . | dx test --workspace . --files0-from -
```

A change to Plot alone selects Plot and the demo.
The command follows declarations in `lib.dx`, so it includes consumers even if no source file currently imports the changed library.
It resolves each `path` relative to its declaring library.
Two packages with the same name remain distinct.
A Git pin refers to the selected commit, so it creates no edge to a working directory.

A package can keep private libraries below its own directory.
For `--affected` and `--pin-group`, dX follows the paths explicitly named by manifests, including paths under a hidden directory.
It checks each directory and the final `lib.dx` without following symbolic links.
The scan leaves unrelated fixtures alone.
If a nested library depends on another package, the containing package inherits that dependency.
A separate consumer of the nested library also depends on its containing package.

Use the directory from the ordinary registry listing as the starting point.
For example, the [greeting service](../guide/service.md) keeps two libraries under `.deps` and the [launcher](../../tools/service/lib.dx) uses one of them.
Both queries below list `examples/catalog` and `tools/service` from this checkout.

```sh
./dx deps --registry --affected examples/catalog .
./dx deps --registry --pin-group tools/service .
```

The nested directories remain internal.
Pass an individual module to [`dx test --affected`](tests.md#selecting-tests-by-input) for a file-level selection.

Scan the whole collection to include callers outside a subject.
The command checks every declaration and rejects a missing local dependency or an unknown changed directory before writing any output.
If a local dependency falls outside a subtree scan, start higher and give the changed directory relative to that root.
Choose one filter per listing from `--subject`, `--affected` and `--pin-group`.
Use [`dx deps --json DIR`](#resolving-dependencies) on a consumer to check the graph for conflicts or cycles.

### Finding packages to pin together

Use `dx deps --registry --pin-group PACKAGE DIR` to see which packages are connected to a directory by local `path` declarations.
When a Git library uses a sibling path, dX reads both libraries at the same commit.
If you pin both directly, moving one pin can require moving the other even when its files have stayed the same.

In the example above, a change in the demo only affects its own tests.
Its [Git pin](#resolving-dependencies) still needs the matching Plot and Vector revisions.
If another package depends on Vector, the group includes that package and follows its local dependencies too.

```sh
dx deps --registry --pin-group incubator/demo .
```

The scan follows each local path in both directions.
It groups [nested libraries](#selecting-affected-packages) with the package containing them, ignores Git edges and visits cycles once.
Repeat `--pin-group` for several starting directories.
The result lists each directory once in registry order.
A missing local library or unknown starting directory fails the whole listing.

Review the group in the context of your project.
The listing includes packages you might never use.
It reads one checkout and leaves the manifest and lock alone.
If paths have changed, compare both revisions and check the proposed pins with [`dx fetch --print-lock`](#preparing-a-candidate-lock).

### Passing package directories to another command

Use `dx deps --registry --print0 DIR` to get only the relative directories, in the same order as the [JSON report](#discovering-packages).
Each directory ends with a NUL byte, including the last one.
No matches produce zero bytes.
Choose either `--print0` or `--json`.
Both accept the same subject, affected package or pin group filter and check the whole tree before writing any output.

For example, [test the matching directories](tests.md#reading-test-paths) from the collection root.

```sh
dx deps --registry --subject ui --print0 . | dx test --workspace . --files0-from -
```

The pipe preserves spaces and newlines and avoids putting every path on one command line.
If no package matches, the test command reports `No tests found` and exits with status 1.
To skip an empty selection or reuse the same paths, save the list first.

```bash
(
  set -eu
  paths=$(mktemp)
  trap 'rm -f -- "$paths"' EXIT
  dx deps --registry --subject ui --print0 . > "$paths"
  if [[ -s $paths ]]; then
    dx test --workspace . --list --files0-from "$paths"
    dx test --workspace . --files0-from "$paths"
  fi
)
```

Use [valid module paths](../../compiler/module.dx) within a shared workspace.
For example, the registry can list a directory containing a colon or backslash, but the compiler rejects it in a workspace-relative source path.
If you scan a subtree such as `stable`, prefix each path with `stable/` before using it at the collection root.
The scan stops at each library, while the test runner descends into the selected directories.

## Resolving dependencies

[`dx deps`](../../.claude/skills/dx/references/commands/dependencies.md) uses the compiler resolver and presents the graph as an S-expression or JSON.
It reads manifests and verifies pinned inputs without compiling source files.
A trailing slash on a directory preserves its identity.

On Linux the [launcher](../../dx) can reuse a checkout compiler verified against its seed and all source inputs for `dx deps`.
Each invocation still reads the requested graph.
The default launcher can use the smaller [dependency reporter](../../compiler/dependency-report.dx), [fetch command](../../compiler/fetch.dx) and [target reader](../../compiler/target-entry.dx).
An explicit compiler handles its own fetch requests.
One [dX process](../../compiler/fetch.dx) drives the whole fetch through a [Bash adapter](../../tools/fetch.sh) that runs Git and manages temporary directories.
The [graph traversal](../../compiler/fetch-graph.dx) visits dependencies breadth first in nickname order.
It checks each repository against the root grants and each locked edge against its previous binding before requesting any new objects.
The host fetches each repository and commit pair once.
A revision conflict reports both dependency paths and the requested commits.
Only the final validated graph can replace the lockfile.

[Version 2 locks](../../compiler/lock.dx) allow exactly `version`, `roots` and `libraries` at the top level.
A library entry requires `repository`, `commit`, `digest`, `files` and `dependencies`.
It may also include `directory`.
Resolution, fetch, comparison and [vendor checks](../../support/README.md#offline-packages) reject extra or repeated fields before reading any of the lock’s snapshots.
If the existing lock has extra or repeated fields, `dx fetch` leaves it in place and makes no Git requests.

An [editable library](../../.claude/skills/dx/references/commands/dependencies.md#sharing-a-pin-with-an-editable-library) can declare a Git dependency that matches a direct root pin.
[The resolver](../../compiler/lock.dx) compares the repository, exact commit and normalized package directory.
Local repositories are compared after resolving each path against its declaring library directory in the workspace.
An HTTPS repository uses its normalized URL.
The editable library can use a different nickname for the same verified snapshot.
A transitive pin or a repository grant alone cannot authorize this edge.
Only the root can declare `allow-git`.
The editable manifest contributes no fetch requests or lock entries and its own lockfile is ignored.
The resolver checks every such edge when loading the graph, including on a locked fetch.

`dx fetch --plan [DIR]` reads only the selected `lib.dx` and prints the compiler's direct dependency plan as JSON.
The `git` object maps nicknames to repositories, commits and any selected subdirectories, `allowed` lists additional repositories and each entry in `paths` pairs a nickname with its normalized relative directory.
The root plan includes the library `name` and an empty `dataFiles` array because only staged providers require data discovery.
The command ignores standard input and leaves the lockfile and dependency cache untouched.

With dX v0.50.0 or later, use `dx fetch --plan --summary [DIR]` to see direct dependencies by nickname and Git access by repository.
The summary quotes paths, shows each selected package directory and prints full commit IDs.
The Git section lists the distinct revisions available to transitive dependencies.
A repository listed only by `allow-git` has no direct pin, so its first transitive request selects the revision.

[`dx fetch`](../../.claude/skills/dx/references/commands/dependencies.md#fetching-pinned-git-libraries) installs direct and transitive Git dependencies pinned to exact commits.
Use `(git REPOSITORY COMMIT DIRECTORY)` to select a package below the repository root.
Directory names are normalized inside the Git tree and the selected directory must contain a `lib.dx`.
Inventory errors name paths from the repository root, even though the snapshot stores paths relative to the selected package.
Path dependencies declared by a pinned package select sibling packages from that same repository and commit.
The resolver rejects a path that leaves the pinned tree.
Only the root authorizes repositories.
Aliases of one repository, commit and normalized package directory share the same nominal types.
The root may select different commits for different package directories in one repository.
Every request for a given repository and normalized directory must agree on one commit.
If the root pins a repository directly, transitive dependencies can use only its explicitly selected revisions.
When the root grants access only through `allow-git`, the first request fixes a single revision for the repository.
[Fetching](../../compiler/fetch-graph.dx) and [offline verification](../../compiler/lock.dx) enforce the same constraints.
`dx fetch --locked` contacts Git to reproduce the complete version 2 lock without rewriting it.
Use [`dx fetch --locked --plan`](#planning-a-snapshot-transfer) to verify snapshots already on disk without contacting Git.
The root `dx.lock` and local snapshots let ordinary commands run offline.
When offline verification cannot read a listed file or reproduce the inventory digest, the error identifies the cache path and the library key from `dx.lock`.
The key is quoted as JSON and stays the same across dependency nicknames.
Each snapshot contains the provider's `lib.dx`, its dX sources, its declared WIT files, its provider manifests, [shared text files](#sharing-source-files-with-other-tools) and the private data files imported from exposed namespaces or their local dependencies.
The compiler reads the [NUL-delimited Git tree](../../compiler/git-tree.dx) and selects all `.dx` files, shared files, direct `.wit` children of `wit/` and files at `host/<id>/provider.json` before requesting their blobs.
Consecutive packages from the same fetch job share a parsed listing, including the second pass for data and WIT files.
The fetcher retains only the most recent listing.
When paths are ordered by dX text comparison, binary search narrows the selection to the requested directory.
If Git's byte order differs, the fetcher scans the original rows in order.
The [registry benchmark](../../bench/builds.md#packages-in-one-git-repository) compares one package with many siblings.
After reading the provider's manifest, it adds direct `.wit` children of in-package directories selected by the provider's own component targets.
Package-relative WIT paths stay inside the pinned tree and the lock records their full path so different directories can use the same filename.
The WIT selection is independent of the dX source directory and includes interfaces even when the consumer imports only dX code.
For a lock created before declared WIT directory support, generate and review the new lock in a clean copy without the old lock.
Fetching preserves the WIT bytes and leaves world validation to the [component build](components.md).
The [provider index](providers.md#indexing-a-dependency) checks locked provider manifests against the versioned WIT declarations.
Provider builders and published build outputs stay outside provider discovery during fetching.
It checks each selected path, regular file mode and full object ID against the repository format.
The second pass checks the additional WIT files and the data files requested by the provider plan.
The [batch reader](../../compiler/git-blob.dx) checks every Git response against the requested object ID, byte count, terminating newline and UTF-8 encoding.
The compiler retains up to 256 KiB of checked batch responses per package and reads their files directly from memory.
It stages each batch that exceeds the remaining space in a private directory and reads those files from disk.
Both paths preserve the original bytes and use exclusive file creation when [staging files](../../.claude/skills/dx/references/commands/directories.md#creating-directories).
The fetch plan follows names in source order and records each data file once, including files imported through an inline namespace.
The compiler sorts the selected paths and computes the version 2 inventory digest using the same [file checks](../../compiler/lock.dx) as offline verification.
For a package below the repository root, the lock records its `directory` and the inventory digest includes that directory.
Verification requires the recorded order and retains the verified source text for compilation.
If the digest directory is missing, the driver writes any buffered files to the private snapshot.
The driver publishes the staged directory with an [exact destination rename](../../.claude/skills/dx/references/commands/directories.md#renaming-files-and-directories).
An existing snapshot avoids writing the buffered files and still undergoes final verification.
When two fetches install the same digest, both use the winning directory and verify its contents during final resolution.
The compiler checks the complete proposed graph before publishing `dx.lock` by sibling rename.
It creates `dx.lock.dx-stage` exclusively and leaves an occupied staging path untouched.
A locked fetch skips publication and needs write access only to the dependency cache inside the project.

### Explaining a dependency

When `dx deps --help` lists `--why NAME`, choose a library name from the graph to see how the project reaches it.
For example, the [local library example](#adding-dependencies-without-fetching) names its provider `labels` and imports it as `words`.
Run these commands from the parent directory before accepting the addition.

```sh
dx deps --workspace . --candidate review --why labels hello
dx deps --why labels --json --workspace . --candidate review hello
```

```lisp
(why "labels" (root "hello")
  (library "hello" (manifest "lib.dx")
    (depend "words" "labels"))
  (library "labels" (manifest "../labels/lib.dx")))
```

Omit `--candidate review` to inspect the installed project.
A candidate can also be a lockfile or `-` for standard input.
The command verifies the entire selected graph before filtering it, including snapshots outside the requested chains.
The root and an unknown name both fail with a diagnostic.
Only a declared name identifies a library across parents.
To [remove a dependency](#removing-direct-dependencies), use a nickname from the root's `depend` entries.

The report lists the root first and the remaining libraries in name order.
Each parent lists the nicknames that lead to the requested library, directly or through another parent.
Read each `depend` pair as the local nickname followed by the declared name of the next library.
The report keeps aliases distinct, lists a shared suffix once and stops at the requested library.
An editable library shows its relative manifest path.
A `pin` lists the repository, full commit and optional package directory.

JSON has `root`, `why` and a `libraries` array.
Each library has its `name`, relative `manifest` and a `dependencies` object mapping nicknames to library names.
A pin adds the same `git` object as the full graph, including its digest.
These reports describe manifest declarations even if no source file imports them.
[Check all project sources](commands.md#checking-a-proposed-project) to find remaining imports before you [run the tests](tests.md#testing-a-proposed-lock).

### Sharing source files with other tools

With dX v0.31.0 or later, put portable UTF-8 files such as C headers, runtime sources or templates in `share/` next to the package's `lib.dx`.
This works with a package at the root of a repository or in any [package directory](../../.claude/skills/dx/references/commands/dependencies.md#fetching-pinned-git-libraries).
For example, a package in `tools/binding` can ship `tools/binding/share/include/types.h` even when its dX sources live under `tools/binding/src`.
The lock records `share/include/types.h`.

Fetch includes regular files recursively and keeps their paths and bytes.
It rejects links and invalid UTF-8.
A shared JSON or CSV file imported by an exposed module appears once.
Files ending in `.wit` still require a declared WIT directory.
Putting a file in `share/` neither exposes a dX namespace nor runs a build step.
Keep [target-specific builds](providers.md#publishing-artifacts-for-a-pinned-dependency) separate.

Use [`--compare-lock FILE --files`](#finding-modified-files) to review a changed header and [`--locked --unpack`](#unpacking-one-dependency) to give another tool a copy.

#### Reviewing new files at the same commit

A lock from dX v0.30.0 or earlier can omit files that were already under `share/` when you pinned the package.
The original project keeps working offline with its original snapshots.
Both `dx fetch` and `dx fetch --locked` refuse the changed inventory.
Use a new file for the proposal and keep your existing `dx.lock` in place.

```sh
dx fetch --print-lock > ../proposed.lock
dx deps --compare-lock dx.lock --candidate ../proposed.lock --files
```

At an unchanged pin, the proposal may add files selected solely by the `share/` convention.
The compiler checks the package name, reconstructs the previous inventory from the fetched tree and verifies its digest.
Every previously required path must match in order, including dX sources, declared WIT files and imported JSON and CSV files in `share/`.
A missing entry or changed byte fails the check.
The [file comparison](#finding-modified-files) uses both snapshots.
If you lack the old snapshot, compare the inventory lists with `--files` omitted.

Review the added paths and the new digest before [accepting the proposal](#accepting-a-reviewed-lock).
A [minimum age](#checking-the-age-of-git-pins) applies to the new digest even though the commit stayed the same.

### Preparing a candidate lock

#### Keeping the current project usable

With dX v0.35.0 or later, [prepare an update](#accepting-a-manifest-and-lock-together) to save a baseline and select revisions by nickname.

With dX v0.33.0 or later, you can also make a directory for the proposal and put the proposed root declaration in its `lib.dx`.
Leave the project's `lib.dx` and `dx.lock` together so ordinary commands can still build and test the accepted graph.

```sh
mkdir ../proposal
cp lib.dx ../proposal/lib.dx
# Edit ../proposal/lib.dx and review the entire file.
dx fetch --plan --candidate ../proposal
```

The [offline comparison](#comparing-root-fetch-plans) uses the live manifest as the baseline.
It resolves both declarations in the project directory, including when using `--workspace`.
Review new repositories and revisions before granting access.
The comparison covers direct dependencies and Git permissions, so also inspect changes to targets, source paths and other settings.

After reviewing the file, fetch from its approved repositories and save the output in a new file.

```sh
(set -C && dx fetch --print-lock --candidate ../proposal > ../proposal/dx.lock)
```

Both commands take a directory relative to the caller and read only its regular, unlinked `lib.dx`.
The fetch uses the project's existing lock to check previously pinned content and verifies the result against the proposed manifest.
It may add verified snapshots to the project cache.
Neither operation replaces a project file.
An unsuccessful redirection can leave an empty output, so check the exit status before using the proposal.

#### Checking the proposal offline

Use `--candidate DIR` for a proposal that changes the manifest.
Supply a lock in that directory when the proposed root pins Git packages.
Omit the lock for a project with only editable dependencies, including a proposal that removes the final Git pin.
A missing lock never falls back to the project's copy.

Use `dx deps --candidate DIR` to see all proposed libraries, including editable paths that a Git lock comparison cannot show.
Add `--json` before `--candidate` for the same [graph format](#resolving-dependencies) as an ordinary request.
Pass a lock file or `-` in place of the directory to keep the current manifest and preview only the new pins.

With dX v0.50.0 or later, use [`dx eval --workspace . --candidate ../proposal`](evaluator.md#trying-a-proposed-package) to browse proposed modules with `:modules` and try them with `:import`.
To use a nested project, run `dx eval --workspace . --project shop --candidate review`.
The evaluator accepts a directory so the input stream stays available for expressions.

For example, review the direct dependency named `billing` and the caller under the proposed graph.

```sh
dx deps --json --candidate ../proposal
dx deps --compare-lock dx.lock --candidate ../proposal --api
dx help --library . --dependency billing --candidate ../proposal
dx check --candidate ../proposal main.dx
dx test --candidate ../proposal quote.test.dx
```

Use the same directory with [pin age checks](#checking-the-age-of-git-pins) or [WIT inspection](components.md#previewing-a-clients-wit-dependencies).
The client, local dependencies, WIT packages and cache retain their original locations.
[Build a separate command](commands.md#building-a-caller-before-accepting-a-lock) with `dx build --candidate ../proposal main.dx -o preview.wasm`.
With dX v0.35.0 or later, [preview a named component](components.md#previewing-a-clients-wit-dependencies) with `dx build --candidate ../proposal --target viewer -o viewer.wasm`.
The ordinary `dx run main.dx` and `dx build --target viewer` still use the accepted pair.

#### Preparing a lock with the current manifest

With dX v0.20.0 or later, use `dx fetch --print-lock [DIR]` to resolve and verify a proposed graph before replacing the project lock.
Like an ordinary fetch, it contacts Git, reads any existing lock and installs verified snapshots under `_build/dx-deps`.
On success it prints a complete version 2 lock, including the final newline.
It can also propose [new shared files at the same commit](#reviewing-new-files-at-the-same-commit), which require explicit acceptance.
It leaves a missing lock absent and an existing lock untouched.
Failed resolution can leave complete verified snapshots in the cache for reuse.

Save the output in a new file.
Redirecting output to `dx.lock` would truncate it before dX starts.
For example, with a trusted baseline in `../review/accepted.lock`, run these commands from the proposed project.

```sh
dx fetch --print-lock > ../review/candidate.lock &&
  dx deps --json --compare-lock ../review/accepted.lock --candidate ../review/candidate.lock
```

The [comparison](#comparing-git-locks) checks the proposed graph offline.
You can require an [observation period](#checking-the-age-of-git-pins) for the same file.
Keep the accepted and proposed files separate until you finish the review.

To [inspect a direct dependency](../guide/library.md#review-a-proposed-update), pass the proposed file immediately after its nickname.

```sh
dx help --library . --dependency limits --candidate ../review/candidate.lock
dx deps --wit --dependency limits --candidate ../review/candidate.lock --target provider
```

Both commands resolve the current manifest and workspace against the proposed lock without reading the project's `dx.lock`.
Relative paths start in the calling directory.
Use `-` for standard input.
A missing snapshot, a changed file or a stale pin stops the request.
The same option applies to [exporting the WIT package](components.md#exporting-a-wit-package) and [checking a replacement](components.md#checking-a-replacement-component).
With dX v0.29.0 or later, omit `--dependency limits` and place `--candidate FILE` directly after `--wit` to [check the client's own world](components.md#previewing-a-clients-wit-dependencies).
This also checks the selected target's adapters with `--check-adapters MODULE` and its compiled component with `--check-component FILE`.
[Check an existing caller](commands.md#checking-a-caller-before-accepting-a-lock) with `dx check --candidate ../review/candidate.lock main.dx` to catch a changed name or signature before installation.
[Run a saved suite](tests.md#testing-a-proposed-lock) with `dx test --candidate ../review/candidate.lock quote.test.dx` to catch a change in behavior even when the types still match.

After approval, [install the reviewed bytes](#accepting-a-reviewed-lock) and commit `dx.lock` with `lib.dx`.
To reject the proposal, restore the accepted manifest.
See the [shipping example](../guide/package-updates.md#see-the-effect-of-one-edit) for both the review and the first build with the accepted lock.

### Accepting a manifest and lock together

With dX v0.35.0 or later, use `dx fetch --prepare-update DIR [PROJECT]` to start an update without contacting Git.
Choose a new directory outside the project.
The command copies `lib.dx` and any `dx.lock` into both `DIR` and `DIR/base`.
Edit the copies in `DIR` and keep `base` unchanged.

#### Adding dependencies without fetching

With dX v0.50.0 or later, repeat `--add-path NAME PATH` or `--add-git NAME REPOSITORY COMMIT` after `--prepare-update DIR`.
A path or relative Git repository starts at the live project's directory.
Use the same spelling you would put in `lib.dx`, even when the proposal lives elsewhere.
For a package below a repository root, put `--directory DIR` immediately after its full commit ID.
The directory starts at the root of the Git tree.

Follow [the first package walkthrough](../guide/first-package.md) to try both kinds of dependencies and reproduce a proposed build on another machine.
For a shorter example, create a command, a local library and a proposal from a common parent directory.
Choose three unused names.

```sh
dx new hello
dx new --lib labels
dx fetch --workspace . --prepare-update review --add-path words ../labels hello
dx deps --workspace . --candidate review hello
dx fetch --workspace . --accept-update review hello
dx eval --workspace . --project hello --import words/greeting '(greeting/message "Ada")'
```

The command prints `"Hello, Ada!" : text/T`.
The dependency nickname selects the library and the final component of the import names the module at the prompt.
A path dependency can be checked and accepted without a Git lock.

To propose a Git package, choose a checkout with a [package directory](#discovering-packages) and read its full commit ID.
For a repository named `registry` beside `hello`, use the following commands from their parent.

```sh
revision=$(git -C registry rev-parse HEAD)
dx fetch --workspace . --prepare-update packages \
  --add-git ui ../registry "$revision" --directory stable/graphics/layout hello
dx fetch --workspace . --plan --candidate packages hello
```

Only the first line runs Git.
Review the plan before `dx fetch --workspace . --resolve-update packages hello`.
The [editor](../../compiler/pin-edit.dx) appends new declarations in argument order and preserves the comments, line endings and spelling of existing fields.
You can mix additions with `--pin` for existing dependencies in any order.
Every new nickname must be unused and each new Git alias must request the final revision of that repository and package directory.
A conflicting commit, repeated nickname or invalid field rejects the entire proposal.

#### Removing direct dependencies

When `dx fetch --help` lists `--remove`, use a direct nickname from the [root plan](#comparing-root-fetch-plans).
For example, try removing `words` after the local library example above.

```sh
dx fetch --workspace . --prepare-update without --remove words hello
dx fetch --workspace . --plan --summary --candidate without hello
dx deps --workspace . --candidate without hello
dx test --workspace . --candidate without hello
```

Only the proposal loses the declaration.
If an import still needs `words`, fix the caller and test again before [accepting the update](#accepting-a-manifest-and-lock-together).
Checking the graph with `dx deps` alone does not check source imports.

Repeat `--remove` to drop several dependencies or combine it with edits for other nicknames.
Removing one alias leaves the other aliases in place.
An unknown or repeated nickname, two edits to the same nickname or a WIT binding that still needs the declaration rejects the entire proposal.
The editor preserves comments outside removed fields and leaves explicit `allow-git` declarations alone.
When the project has a lock, review the plan and resolve the proposal before checking it.

#### Resolving a proposal without Git

When `dx fetch --help` lists `--offline` under `--resolve-update`, try a removal against the packages already installed in the project.

```sh
dx fetch --prepare-update ../review --remove factory
dx fetch --plan --summary --candidate ../review
dx fetch --resolve-update ../review --offline
dx deps --compare-lock --candidate ../review
dx check --all --candidate ../review .
dx test --candidate ../review .
```

Review the proposed changes before [running the project tests](tests.md#testing-a-proposed-lock).
The resolver reads the accepted lock, even if someone has replaced the proposed lock with a different one.
Each remaining Git pin must match a repository, normalized package directory and full commit in the accepted lock.
You can give a package another nickname or make a transitive dependency direct at its existing revision.
A different revision requires [connected resolution](#updating-existing-pins).

Only packages reachable from the proposed roots stay in the lock.
If both `factory` and `view` depend on the same library, removing `factory` leaves the shared library reachable through `view`.
The resolver still checks the proposed repository grants, bindings from [editable libraries](#resolving-dependencies) and contents of the retained snapshots.
Losing the last grant for a repository or the direct pin an editable library needs fails the proposal.
A missing or damaged snapshot fails without trying Git.
A failure leaves the draft lock and both installed files untouched.

If no Git pin remains, resolution removes only the draft lock.
It keeps the snapshot cache.
[Acceptance](#accepting-a-manifest-and-lock-together) rechecks the baseline and installs the reviewed files offline.

#### Updating existing pins

To change an existing direct Git dependency, pass its nickname and the new full commit ID after the destination.

```sh
dx fetch --prepare-update ../revisions --pin rates "$rates_commit" --pin tax "$tax_commit"
dx fetch --plan --candidate ../revisions
```

Each selection updates all aliases of the same repository and normalized package directory.
Other directories at the same commit stay pinned.
Use [`--pin-group`](#finding-packages-to-pin-together) to find siblings that need to move together and repeat `--pin` for their direct dependencies.
The [editor](../../compiler/pin-edit.dx) replaces only the selected commit literals.
It preserves the paths, comments and formatting, including the spelling of unchanged commit IDs.
Unknown nicknames, editable dependencies, repeated names, conflicting selections and abbreviated commits fail before creating the destination.
The proposed lock remains a copy of the original until resolution.
Review the manifest and the plan before granting access to any repository.

Use the project directory as the root for resolving dependencies, including when you pass `--workspace`.

To change a dependency path by hand instead, start in a project that already has Git dependencies.

```sh
dx fetch --prepare-update ../update
# Edit ../update/lib.dx and review the whole file.
dx fetch --plan --candidate ../update
```

After approving the repositories and commits, resolve the proposal and check the caller.

```sh
dx fetch --resolve-update ../update
dx deps --compare-lock --candidate ../update --api
dx test --candidate ../update quote.test.dx
```

Stop if any command fails.
The comparison starts with an empty graph for the first Git pin.
Use `dx deps --candidate ../update` to inspect editable dependencies too.
When removing the last Git pin, `--resolve-update` checks the editable graph and removes the draft lock without contacting Git.

Only `--resolve-update` can fetch from the repositories in the proposed manifest.
It uses the original lock to check previously pinned content and can add verified snapshots to the project cache.
It rechecks both the draft and the project after resolution.
An invalid graph, a changed input or a failed fetch leaves the proposal's previous lock intact.
The live files and both baseline copies stay unchanged.
For a [transferred proposal](#sending-a-manifest-with-its-lock), skip this step and use the reviewed bytes and restored snapshots directly.

After review, keep the update directory in trusted storage and pause readers and writers of the project.

```sh
dx fetch --accept-update ../update
```

The [compiler](../../compiler/update.dx) compares the live files with the baseline, including whitespace and the presence of the lock.
It checks the proposed graph against editable dependencies and cached snapshots without contacting Git.
It checks the baseline again after staging the changes.
A stale baseline, an invalid graph or an occupied `.dx-update` directory stops the update before publication.
All three commands require regular files without symbolic or hard links.
Review the exact contents before acceptance.

To enforce a [waiting period](#checking-the-age-of-git-pins), record the changed pins when you first see them.
Use an observation file you control and supply both timestamps from the consumer's clock.

```sh
dx deps --compare-lock --candidate ../update --observe-at "$seen" >> ../observations
# After at least 48 hours, use this form to accept the update.
dx fetch --accept-update ../update --min-age 48h --as-of "$now" --observations ../observations
```

This checks the exact pins being installed against the original lock before writing either project file.
A missing observation or a short wait blocks installation.
An unchanged pin, a nickname change or the removal of a pin requires no new observation.
Omitting `--min-age` skips the waiting period.

The command replaces only changed files, using new file permissions.
It installs the manifest first and then installs or removes the lock.
If the second step fails it restores the previous manifest and reports any failure to restore it.
On success the command prints nothing and retains the update directory.

The two changes use separate filesystem operations.
After an interruption, keep other commands paused and compare both project files with the update and its `base`.
Restore both from `base` if the pair is incomplete, including removing `dx.lock` if the original had none.
Inspect and clear any leftover `.dx-update` before retrying.
The [update checks](../../tests/commands/git-update.sh) exercise both lock transitions and compare the preview and installed binaries.

### Accepting a reviewed lock

With dX v0.20.0 or later, use `dx fetch --accept-lock FILE [DIR]` to install a reviewed version 2 lock offline.
Relative paths start in the calling directory.
Use `-` for standard input.
For example, from the shop directory, run the following command after reviewing the proposal.

```sh
dx fetch --accept-lock ../review/candidate.lock
```

The compiler checks the supplied lock against the current manifest, editable dependencies and local snapshots.
It never contacts Git or fills a missing snapshot.
On success it installs the supplied bytes as `DIR/dx.lock`, including whitespace, and prints nothing.
The candidate file stays in place.
A read error, a failed verification or an occupied sibling `dx.lock.dx-stage` leaves the previous lock in place.
A project without a lock can accept its first one the same way.

Acceptance replaces the current lock without comparing it with your baseline or applying a waiting period.
Keep the candidate in trusted storage and exclude concurrent writers during review and acceptance.
Check the baseline and any [age requirement](#checking-the-age-of-git-pins) against the exact bytes you intend to install.

### Planning a snapshot transfer

In a current checkout, run `dx fetch --locked --plan [--since-lock FILE] [DIR ...]` to check the selected projects offline.
Omitting the directories selects the current project.
This requires a complete locked cache in every project.
Use [`dx fetch --plan`](#comparing-root-fetch-plans) for a manifest before fetching its dependencies.

The [JSON report](../../compiler/transfer.dx) has format `dx-snapshot-plan-v1`.
Its `projects` array follows the argument order, including repeated projects.
Each project shows the supplied path, root library name and Git pins in library name order.
Each pin records the library name, repository, package directory, commit and digest.
The per-project and combined `requested` totals count snapshots, files and UTF-8 bytes for every pin.

The `snapshots` array lists each distinct digest once, in order of first use.
Each entry gives its file count, original byte count and whether the export includes it.
The `transfer` totals count only included snapshots.
An [earlier lock](#skipping-snapshots-the-receiver-already-has) can reduce these totals to zero.
Counts exclude directory metadata and the projects' own files.

### Transferring a proposed lock

#### Sending a manifest with its lock

With dX v0.33.0 or later, pass a [proposal directory](#checking-the-proposal-offline) to `--candidate` for a single project.
The locked transfer and unpack commands need both `lib.dx` and `dx.lock` in that directory.
The commands read both files before resolving the graph in the project.
Neither the sender nor the receiver needs to edit the accepted pair.

For example, prepare `proposal/lib.dx` and `proposal/dx.lock` beside `app` on the sender.
When the receiver already has the accepted snapshots, include only the changes.

```sh
dx fetch --locked --plan --candidate proposal --since-lock app/dx.lock app
dx fetch --locked --export proposal/snapshots --candidate proposal --since-lock app/dx.lock app
```

Send the whole `proposal` directory.
On the receiver, check the proposed Git access and restore the changed snapshots into the cache.
Use the nickname from the proposed manifest to inspect one package and its siblings offline.

```sh
dx fetch --plan --candidate proposal app
dx fetch --locked --from proposal/snapshots --candidate proposal app
dx fetch --locked --unpack-tree billing preview --candidate proposal app
```

The receiver still needs its own application sources and any editable dependencies.
Repeat `--from` with an earlier export if the receiver lacks the original snapshots.
To reject the proposal, keep using the current project.

With dX v0.35.0 or later, send the `base` directory created by [`--prepare-update`](#accepting-a-manifest-and-lock-together) with both proposed files.
The receiver can [compare its builds](../guide/package-updates.md#send-only-new-snapshots) and use `dx fetch --accept-update proposal app` when both live files still match that baseline.
Use the receiver's own trusted observations for a waiting period.

#### Sending a lock alone

With dX v0.32.0 or later, add `--candidate FILE` to plan, export or restore a single project's [proposed lock](#preparing-a-candidate-lock).
The command checks the current manifest against that file without reading or replacing the project's `dx.lock`.
The sender needs the proposed snapshots in its cache.
The receiver needs the matching manifest and any editable sources, including its local WIT files.

For example, suppose `app/dx.lock` still matches the receiver's accepted lock.
Save the earlier snapshots as `base` before editing the manifest or use the receiver's intact cache.
After editing `app/lib.dx`, run these commands on the sender.

```sh
dx fetch --print-lock app > proposed.lock
dx fetch --locked --plan --candidate proposed.lock --since-lock app/dx.lock app
dx fetch --locked --export changes --candidate proposed.lock --since-lock app/dx.lock app
```

Send `changes`, the updated manifest and `proposed.lock` to the reviewer.
Keep the proposal separate from the receiver's accepted lock.
With the earlier snapshots in `base`, review the [client's WIT](components.md#previewing-a-clients-wit-dependencies) offline.

```sh
dx fetch --locked --from changes --from base --candidate proposed.lock app
dx deps --wit --candidate proposed.lock --export preview app
```

Omit `--from base` if the earlier snapshots are still in the receiver's cache.
To include every snapshot in `changes`, omit `--since-lock` from both sender commands.
The two flags may appear in either order before the project path.
Use `-` for one input on stdin.
After the last `--from` directory, only `--candidate` applies.

The [transfer checks](../../tests/commands/git-transfer.sh) cover a stale proposal, a missing snapshot and a receiver without an installed lock.
An offline restore can populate the cache but only [explicit acceptance](#accepting-a-reviewed-lock) installs the proposed lock.

### Unpacking one dependency

With dX v0.31.0 or later, run `dx fetch --locked --unpack NICKNAME DEST [DIR]` to copy one direct Git dependency into a new directory.
Use its nickname in the root `lib.dx`, even if the library has a different name.
The project needs verified snapshots and either an accepted lock or a [proposed lock](#unpacking-a-proposed-lock).
The command works offline and prints the selected library's name and commit after publication.

For example, if `client/lib.dx` pins a package as `bindings`, extract its [shared files](#sharing-source-files-with-other-tools) and its generator together.

```sh
dx fetch --locked --unpack bindings ./tool client
ls tool/lib.dx tool/share
```

The destination is relative to your working directory unless it is absolute.
Choose a new name under an existing parent.
The command checks the entire graph, including the root's grants, before writing the selected package to a staging directory beside the destination.
It copies only the inventory recorded by the lock and preserves each package-relative path.
It leaves an existing file, directory or symbolic link untouched.
Editing the result leaves the original snapshot and lock unchanged.

An editable path, a transitive dependency or a library name without a matching direct Git nickname cannot select a package.
The extracted `lib.dx` retains its original dependency declarations.
For a package with dependencies, the copy alone may be insufficient for a build.
Use [snapshot export](#exporting-reviewed-snapshots) and [offline restore](#restoring-snapshots-without-git) to transfer a complete project's dependencies.

### Unpacking a package with its siblings

Use `dx fetch --locked --unpack-tree NICKNAME DEST [DIR]` when the selected library needs other packages in its repository.
This keeps paths relative to the repository root.
For example, suppose `app/lib.dx` calls its dependency `caller` and selects `pkg/client`.
That client imports `pkg/events` through `(depend data (path "../events"))`.

```sh
dx fetch --locked --unpack-tree caller source app
dx check --workspace source source/pkg/client/api.dx
```

The new directory contains `source/pkg/client/lib.dx` and `source/pkg/events/lib.dx` with their locked files.
The relative path in the client still works.
[Unpacking just one](#unpacking-one-dependency) with `--unpack caller source` would put the client's manifest at `source/lib.dx` and leave out the events package.

Both forms verify the entire project offline before copying.
The tree starts at one direct Git dependency and follows dependency edges as long as the repository and commit match the starting pin.
It visits a shared package once and leaves out unrelated packages even at that revision.
It reports each included library name and commit in name order.
When two inventories list the same path, dX writes identical contents once and rejects conflicting contents before publishing the destination.

The tree contains only listed files.
It has no Git metadata, project lock or compiled dependencies.
A Git edge to another repository or commit still needs a separate resolution.
Use a [snapshot transfer](#exporting-reviewed-snapshots) to reproduce the complete locked project.
To keep a browsable copy of all locked packages and later regenerate the transfer, use the checkout’s [vendor helper with `--repository-paths`](../../support/README.md#keeping-relative-imports-in-a-vendor-tree).
[Build a guest and native host](../guide/native-host.md) to try both steps with four packages from one pin.

### Unpacking a proposed lock

Add `--candidate FILE` immediately after the destination of `--unpack` or `--unpack-tree` to [review a proposed lock](#preparing-a-candidate-lock) before accepting it.
To select a different manifest too, use [`--candidate DIR`](#sending-a-manifest-with-its-lock).
Use `-` for standard input.
For example, after updating a pin in `app/lib.dx`, try the new package with its siblings.

```sh
dx fetch --print-lock app > proposed.lock
dx fetch --locked --unpack-tree caller preview --candidate proposed.lock app
dx check --workspace preview preview/pkg/client/api.dx
```

Only the first step needs Git.
The unpack step verifies the proposed graph against the current manifest and cached snapshots.
It leaves `app/dx.lock` alone and works on a first install without one.
A missing file, empty input or stale proposal fails without publishing the destination or falling back to the accepted lock.

Review the extracted sources before compiling or running them.
After the checks pass, run `dx fetch --accept-lock proposed.lock app` to verify the proposal again and install it.
Edits under `preview/` never change the package being accepted.

### Exporting reviewed snapshots

Use `dx fetch --locked --export SNAPSHOTS [--since-lock FILE] [DIR ...]` to [move selected packages to another project](../guide/package-updates.md#restore-from-another-project) offline.
Each project must have its reviewed manifest, lock and complete local snapshots.
In a current checkout, [select several projects](../guide/package-updates.md#share-one-copy-across-projects) to copy each distinct snapshot once.
The command still reports every project's pins in order.
Each project has its own directory grant unless you specify a common `--workspace DIR`.
A damaged duplicate or a missing repository grant in any project stops the entire export.
Name a new directory under an existing parent, relative to the caller’s working directory or by absolute path.
An existing directory, file or link at that name prevents publication.

The [compiler](../../compiler/fetch.dx) checks the entire dependency graph and its repository grants before writing any packages.
The exported directory has one subdirectory per selected digest.
It includes the locked sources, shared files, imported data, WIT files and provider manifests.
It omits unrelated revisions, unlisted files, editable libraries, build products and the project’s own files.
The receiving project supplies its own reviewed `lib.dx` and `dx.lock`.

The [launcher](../../tools/fetch.sh) stages independent files next to the requested destination and reserves its name before renaming the complete directory into place.
This also works when the project and destination use different filesystems.
The command prints the same names and commits as a locked fetch after publication.
It leaves the project’s lock and snapshots unchanged.

#### Skipping snapshots the receiver already has

With dX v0.21.0 or later, add `--since-lock FILE` after the export destination to [send just the new snapshots](../guide/package-updates.md#send-only-new-snapshots).
Pass the receiver's earlier `dx.lock` relative to the calling directory or use `-` to read it from stdin.
The [baseline reader](../../compiler/lock-change.dx) checks the earlier document, inventories and dependency graph as it would for a lock comparison.
It does not read the earlier snapshots.

The sender still verifies every current snapshot, including those it will omit.
Only a matching digest allows an omission.
A changed commit can reuse a snapshot and a changed digest requires a new copy even when the file names match.
The command reports the full current pin list and creates an empty destination if the receiver already has every digest.

The earlier lock is a claim about available files.
It cannot authorize a repository, establish the age of a pin or replace the receiving project's own checks.
Use `--from` with the new manifest and lock or [review the proposal](#transferring-a-proposed-lock) without installing it.
If an omitted snapshot is absent, request a full export.
An existing damaged snapshot still fails verification and must be repaired before retrying.

### Restoring snapshots without Git

By default, `dx fetch --locked --from SNAPSHOTS [--from SNAPSHOTS ...] [DIR]` uses the receiving project's `lib.dx` and `dx.lock` as the authority.
`SNAPSHOTS` names an [export](#exporting-reviewed-snapshots) or another project's `_build/dx-deps` directory.
All paths start in the caller’s working directory.
The [launcher](../../tools/fetch.sh) grants each source separately from the project workspace.
Every named source must be an accessible directory even when the project cache is complete.
The command leaves the lock unchanged and never contacts a repository.

The [reader](../../compiler/restore.dx) uses an existing project snapshot when its digest directory exists.
With a current checkout, repeat `--from` to [restore from an earlier export and later updates](../guide/package-updates.md#start-a-new-project-from-both-transfers).
For each missing snapshot the reader tries those sources in order.
Only an absent digest directory allows the search to continue.
A file or link in place of the directory, an unreadable entry or a partial or altered snapshot fails verification even if a complete copy is available later.
The reader never combines files from different copies of one snapshot.
The reader checks directories and regular files inside each grant without following links.
It reads only the files listed in the lock.
Editable sources and manifests come from the project workspace.

The compiler checks the complete graph, including transitive pins and repository grants, before staging any new snapshots.
It writes the verified contents to independent files in a private directory under the destination cache.
Each rename publishes one complete snapshot.
An interruption can leave completed snapshots for the next attempt.
After installation the compiler verifies the resulting project without using the source, including any concurrent winner.
A successful restore prints the same library names and commits as a locked fetch.

Run [`tests/commands.sh git-transfer`](../../tests/commands/git-transfer.sh) to check overlapping projects, incremental exports and source priority during restore.
Run [`tests/commands.sh git-graph`](../../tests/commands/git-graph.sh) without Node to check shared dependency identity, offline builds and changes to imported data.
Run [`tests/commands.sh git-libraries`](../../tests/commands/git-libraries.sh) to exercise both Git object formats, failed updates, cache corruption and builds with the original repository absent.

## Comparing root fetch plans

With dX v0.20.0 or later, use `dx fetch --plan --compare FILE [DIR]` to review changes to direct requests and repository grants before contacting Git.
Give it the accepted root `lib.dx` or use `-` for standard input.
The launcher opens `FILE` relative to the caller and passes only its bytes to the compiler.
The compiler reads both manifests as if they occupied the current root, so moving the baseline outside the workspace leaves relative paths unchanged.
Neither the lockfile nor any dependency needs to exist.

At the project root, compare a proposed manifest with the accepted revision on the current branch.

```sh
git show HEAD:lib.dx | dx fetch --plan --compare -
```

The [report](../../compiler/fetch-change.dx) uses `format` equal to `dx-fetch-plan-changes-v1`.
The top-level `before` and `after` give the library names.
Each array lists just the changed entries in dX text order by key.
For each change, a missing side is `null`.

* `dependencies` uses the `nickname` as its key.
  Each side gives a `kind` of `path` or `git` and a normalized `directory`.
  Git entries include the `repository` and full `commit`.
  A Git directory of `.` selects the root.
* `repositories` uses the normalized `repository` as its key.
  Each side records an explicit `allow-git` as `allowGit` and the sorted distinct direct revisions as `commits`.
  With direct pins, transitive requests must use one of those revisions even if `allowGit` is true.
  Removing the last direct pin while keeping the grant lets the first transitive request choose the revision.

For a readable comparison with dX v0.50.0 or later, put `--summary` immediately after `--plan`.
Use `dx fetch --plan --summary --candidate review` for a draft or `dx fetch --plan --summary --compare old.dx` for changes since an earlier manifest.
A minus sign marks the earlier value and a plus sign marks its replacement.
Unchanged sections say so explicitly.
Review **Git access** even when removing a dependency.
If an explicit `allow-git` outlives the last pin, a transitive request can select a different revision.
The summary and JSON compare the same normalized declarations without opening a lock, dependency or repository.

The [shipping example](../guide/package-updates.md#check-what-a-lock-leaves-out) shows changes that leave the lock unchanged.
Review other manifest fields and source edits separately.
A valid plan can still contain requests that conflict during resolution.
Use the [lock comparison](#comparing-git-locks) after fetching to review the verified graph, including transitive packages.
An invalid manifest fails without printing a report.

## Comparing Git locks

Use `dx deps --compare-lock FILE [DIR]` to review a proposed dependency update against an earlier version 2 lock.
Select a baseline you trust independently of the proposed change.
The [shipping example](../guide/package-updates.md) follows a price change through two packages in the same registry.
The launcher reads `FILE` relative to the caller or reads standard input for `-`.
It passes the bytes to the reporter without granting the file’s parent directory.
Use the same project root for both revisions so that relative repository names have the same meaning.

With dX v0.35.0 or later, use `dx deps --compare-lock --candidate DIR` to compare the project lock with a proposal directly.
Omitting the baseline requires `--candidate`.
When `dx deps --help` lists `--why`, `dx deps --candidate DIR --compare-lock PROJECT` also compares against the project lock.
To choose another baseline, write `--compare-lock FILE` before `--candidate`.
The `--json`, `--workspace`, `--api` and `--files` options can appear on either side of `--candidate` in a lock comparison.
Choose at most one of `--api` and `--files` and put any age checks after the graph options.
An absent project lock means the baseline has no pins.
An empty or invalid lock still fails.
The candidate may also be a lock file or `-` on stdin.

Add `--candidate FILE` immediately after the baseline to use a [proposed lock](#preparing-a-candidate-lock) in place of the project’s `dx.lock`.
The compiler resolves the project against those bytes and compares the same bytes with the baseline.
With dX v0.33.0 or later, use [`--candidate DIR`](#checking-the-proposal-offline) to compare the baseline against the proposed manifest and lock together.
The directory leaves stdin available for the baseline or the observation history.
A missing or unreadable candidate, a stale declaration or a damaged snapshot fails the comparison.
The project lock can remain at the accepted revision during the review.

For example, start at the root of a Git checkout with a reviewed `dx.lock` in `HEAD`.
After editing the pins in `lib.dx`, fetch the new graph and inspect the changes.

```sh
dx fetch
git show HEAD:dx.lock | dx deps --compare-lock -
git diff -- lib.dx dx.lock
```

Only the fetch step needs the dependency repositories.
For a proposed lock already in the working tree, use `dx fetch --locked` to populate missing snapshots without rewriting that lock.
The comparison itself runs offline and leaves the project files and snapshots unchanged.
It runs [ordinary dependency resolution](#resolving-dependencies) on the current project, including the contents of each locked snapshot.
It uses the same lock bytes for resolution and comparison.
The default comparison needs no old snapshots.
The [comparison](../../compiler/lock-change.dx) checks its structure, identities, file lists and dependency graph but cannot verify the old contents.

For a first review, supply an explicit empty baseline.

```sh
printf '%s\n' '{"version":2,"roots":{},"libraries":{}}' | dx deps --json --compare-lock -
```

After removing the last Git dependency, remove the stale current lock to compare against an empty graph.
A successful comparison exits with status zero whether or not the pins changed.
Equal graphs produce `(lock-changes)` or `{"format":"dx-lock-changes-v1","packages":[],"bindings":[]}`.
A malformed baseline, missing current snapshot or other resolution failure produces a diagnostic and no report.

The JSON report has two independent lists.

- `packages` compares Git libraries by declared name, sorted by name.
  Each changed package has a `name`, a `before` and an `after` pin and the sorted sets of `added` and `removed` file names.
  A missing pin is `null`.
  Each pin gives the `repository`, normalized `directory`, full `commit`, inventory `digest` and a `path` of dependency nicknames starting at the root.
  The shortest path wins, with ties broken by nickname order.
  A shared library appears once, even when several callers reach it.
  A different commit still appears when its inventory is identical.
  A rename appears as a removal and an addition.
- `bindings` compares all root and transitive nickname bindings.
  Each change has the declaring library’s `owner` name or `null` for the root, the `nickname` and the `before` and `after` library names.
  A missing binding is `null`.
  Root bindings come first, followed by library name and then nickname.
  A changed path alone leaves the package list unchanged.

A digest can change without any file names changing.
The lock stores a digest of the complete inventory.
To [find edits within the same file names](#finding-modified-files), compare the two cached snapshots with `--files`.
Review the source diff and check the root declaration for changes to `allow-git` and editable paths.
The lock records neither unused grants nor publication times.
See [package selection](package-policy.md#when-is-a-new-dependency-old-enough) before using a comparison to decide when to accept new pins.

Run `./dx test compiler/lock-change.test.dx` and `tests/commands.sh deps git-graph` for the report, offline checks and shared dependency paths.

### Finding modified files

Use `--files` when you want to know which existing files changed.
Place it after the baseline and optional candidate.
Run it from the project that cached both versions.

```sh
dx deps --compare-lock ../review/dx.lock --candidate ../review/candidate.lock --files
```

The [shipping example](../guide/package-updates.md#see-the-effect-of-one-edit) reports `(modified "table.dx")` for the rates library.
The shipping library points to a new commit but has no file edits.
A directory move can change the digest without changing any package files.

The JSON format is `dx-lock-file-changes-v1`.
It keeps the package and binding fields of the [lock comparison](#comparing-git-locks) and adds a sorted `modified` array to each package.
This array lists paths present in both inventories whose verified UTF-8 contents differ, including differences in whitespace or line endings.
Added and removed files stay in their own lists.
A package present on only one side has an empty `modified` list.
The text report starts with `lock-file-changes` and omits empty groups.

The compiler reuses the current graph’s verified files.
For each changed package present on both sides, it verifies the baseline files under the project’s `_build/dx-deps` before comparing their contents.
An identical directory, digest and file list let it use the current snapshot for both versions.
If a required old snapshot is missing or damaged, the command fails without printing a report.
Omit both `--files` and `--api` to compare the locks without old snapshots.
No comparison fetches files or changes the cache.

Use `--files` before `--min-age` to include file details after the [waiting period](#checking-the-age-of-git-pins).
The `--observe-at` command only records observations and does not accept `--files` or `--api`.

### Comparing public dX declarations

Use `--api` after the optional candidate to [review a library update](../guide/library.md#review-a-proposed-update) offline.
It includes the [file changes](#finding-modified-files) and compares the dX modules in each package’s `expose` list.

```sh
dx deps --json --compare-lock dx.lock --candidate ../review/candidate.lock --api
```

In the [interval example](../guide/library.md#review-a-proposed-update), the new function appears under `span/empty` in the `limits` package.
Its `before` array is empty and its `after` array contains `(fn empty [(span Range)] bool/T)`.
Changing just the function body or a documentation comment leaves that member out of the comparison.

The `dx-lock-api-changes-v1` JSON report adds an `api` object to every changed package.

| Field | Meaning |
| --- | --- |
| `exposed` | Module names added to the public surface, including empty modules. |
| `hidden` | Module names removed from the public surface. |
| `members` | Changed names qualified by module, each with the sorted signatures `before` and `after` the update. |

Names are sorted within each list.
A type and a value can share a name, so each side keeps all signatures for that name.
The text report starts with `lock-api-changes` and groups declarations under `(api ...)` in each package.
An empty `(api)` means that the visible declarations stayed the same.

The comparison uses the [public signatures](documentation.md#reading-declarations) shown by library help.
It ignores private names, opaque layouts, comments, formatting and declaration order.
It preserves written type names and parameter names.
A new or removed package is compared with an empty set of modules.
The command needs the old snapshot even for a removed package.
Missing exposed files, reader errors or invalid source exports stop the comparison before it prints a report.

This review does not resolve imported types, check callers or compare a [component world](components.md#checking-a-replacement-component).
[Check the caller](commands.md#checking-a-caller-before-accepting-a-lock) and [run its tests](tests.md#testing-a-proposed-lock) even if every `api` group is empty.
Use `--api` in place of `--files` before an optional `--min-age` check.

### Checking the age of Git pins

Use a trusted toolchain and an accepted lock from outside the proposed checkout.
The [shipping walkthrough](../guide/package-updates.md#try-a-consumer-waiting-period) shows the complete review.
Supply times from the consumer’s clock as RFC 3339 timestamps with an offset and up to nine fractional digits.

```sh
dx deps --compare-lock ../review/dx.lock --observe-at "$seen" >> ../review/observations
dx deps --json --compare-lock ../review/dx.lock --min-age 48h \
  --as-of "$now" --observations ../review/observations
```

Both commands check the current project and every installed snapshot before comparing the locks.
The baseline, optional candidate and observation file can live outside the workspace.
Use `-` for at most one file to read it from stdin.
The commands leave the project, its lock and the supplied files unchanged.
Shell redirection controls where the observation goes.

`--observe-at TIME` writes one compact JSON object followed by a newline.
The object has format `dx-pin-observation-v1`, an `observedAt` timestamp in UTC and a `pins` array in comparison order.
Each entry contains exactly the `repository`, normalized `directory`, full `commit` and inventory `digest` from the new side of a changed package.
An observation covers direct and transitive pins.
Removals and changes to nickname bindings alone contribute no pins.
The command can record an empty array.

`--min-age AGE --as-of TIME --observations FILE` reads one observation per line.
Use a positive decimal integer up to 2147483647 followed by `s`, `m`, `h` or `d`.
A day means 86,400 seconds.
The launcher stages the inputs in a private temporary file and checks that every read succeeded.
The [reader](../../compiler/pin-observation.dx) checks every record but keeps timestamps only for the pins under review.
See the [history benchmark](../../bench/heap.md#reviewing-a-long-observation-history) for the cost of a long review.
It rejects future observations, invalid times, malformed pins and extra or repeated fields.
An empty file supplies no evidence.

All four fields must match.
A new revision needs its own observation even if the bytes and directory are unchanged.
The oldest matching timestamp wins regardless of record order.
At the exact cutoff the command returns the ordinary comparison, including its usual JSON format with `--json`.
Missing or recent observations give status 1, no comparison on stdout and a diagnostic for each waiting pin on stderr.
An invalid history also gives status 1.
Use the command’s exit status before acting on its output.

Keep each history under the consumer’s control and within one project where relative repository paths have a consistent meaning.
The check cannot authenticate the clock, history or baseline supplied by the caller.
It establishes how long this consumer has known a source.
Review permissions, editable paths and binary builds separately.
Plain comparisons, fetches and offline replays have no age requirement.

Run `./dx test compiler/pin-observation.test.dx compiler/lock-change.test.dx` and `tests/commands.sh deps git-graph` for the boundary, errors and installed graph.

## Indexing packages offline

Run `dx deps --json --package-index [DIR]` with wasm-tools on `PATH` to combine the library graph, versioned WIT contracts and checked provider declarations.
Use `--workspace DIR` before `--json` to allow editable dependencies elsewhere in the same workspace.
Run `dx fetch` first if the graph has Git dependencies without a verified lock and snapshots.

The `format` field is `dx-package-index-v1`.
The `graph` field is the output of `dx deps --json`, including the root library name, edges from nicknames to library names and Git pin identities.
The `packages` object is keyed by those library names and includes the root and every reachable dependency once.
Every indexed library needs a versioned root package in `wit/`.
Library-level `witDependencies` lists the declared dependency nicknames in order.
Each package is checked with the transitive closure of its [declared WIT dependencies](components.md#declaring-wit-dependencies).
Each entry lists the WIT package name, interfaces, worlds and full provider declarations in provider ID order.
A library with no implementations has an empty `providers` array.
Provider IDs are local to their library.

An entry with component targets also has a `targets` object keyed by target name.
Each target lists its selected `world` and a `contract` with the WIT package name, interfaces and worlds in the selected root directory.
Contract resolution includes the target's declared WIT dependencies and requires the selected world to belong to its root WIT package.
The target entries use fully qualified contract names and work with the same manifests and WIT files in editable and locked dependencies.
Command targets still appear in the library graph.

The index reads editable inputs from disk and checks pinned inputs against the same lock used by the compiler.
It finds each provider's exact interface and version in the root package of the library or one of its component targets.
The declaration must match the function signatures in every indexed contract that defines that interface.
Provider declarations appear once, even when several targets share their contract.
An invalid input fails the command before it prints any report.
The command runs offline and leaves builders, published artifacts and lockfiles untouched.
Use [provider resolution](providers.md#checking-an-application) to choose an implementation for a particular guest.

## Namespace aliases and binders

The [resolver](../../compiler/symbol.dx) checks the complete suffix after the first slash before resolving an imported member.
An alias suggestion also recognizes the namespace as written in a direct import, including a library dependency nickname.
For example, after `(import scale/size :as measure)`, a call to `scale/size/width` can suggest `measure/width` when `width` is public and the choice is unique.
The [tests](../../compiler/symbol.test.dx) cover slash operators, nested spellings and aliases that name ordinary modules.

An import alias for `std/array`, `std/byte-array` or `std/text` qualifies the type, built-in operations and library functions together.
Argument and arity errors use the operation name written in the call.
Text indexing, slicing and conversion respect early exits while checking the types of later operands.

Generic declarations share the [type parameter naming rules](../../.claude/skills/dx/references/types/generic.md) used for receivers.
The checker rejects qualified or reserved parameters at the binder, including in unused declarations and imported aliases.
Private helpers can infer results internally, but both `export` and `export/values` require a complete written result.
The editor can still show an inferred type to help fill the missing annotation.

Extracting an aliased inline namespace into its own file preserves the Wasm bytes for both commands and libraries.
The [editor checks](../../tests/check-session.mjs) keep the caller in place while the definition moves between files and changes lines.
Returning to the inline form drops diagnostics from the unused file.

# Inspecting dependencies and fetching pinned libraries

[Documentation](../../../../../docs/index.md) · [Commands and scripts](../commands.md) · [Glossary](../../../../../docs/glossary.md)

Use `./dx deps --registry DIR` to [list independent packages](../../../../../docs/spec/dependencies.md#discovering-packages) in any checkout before selecting one.
Add `--json` to read the `dx-registry-v1` report.
Combine [`--name NAME` and `--exposes NAMESPACE`](../../../../../docs/spec/dependencies.md#finding-a-package-by-name-or-namespace) with `--subject` to match declarations exactly.
Check all matching directories before choosing one because a library name can repeat.
Pass the [NUL-terminated listing](../../../../../docs/spec/dependencies.md#passing-package-directories-to-another-command) from `--print0` to `dx test --workspace . --files0-from -` at the collection root.
Use [`--registry --subject NAME DIR`](../../../../../docs/spec/dependencies.md#finding-a-package-by-subject) to match a parent directory or an extra `@subject` in a library header.
Leave an empty line between the `; @module` block and the library form so dX recognizes the header.
Start at the collection root and pin the reported directory even when several subjects lead to it.
Paths start at the directory you scan.
The command stops at each library declaration and skips symlinks, hidden subdirectories, `_build` and `node_modules`.
Run it from the registry root to get the directory for a [Git pin](#fetching-pinned-git-libraries).
Discovery needs no network access.

When `dx fetch --help` lists `--registry`, [search a Git commit](../../../../../docs/spec/dependencies.md#searching-a-registry-at-a-git-commit) with `dx fetch --registry REPOSITORY COMMIT --json`.
Use a public HTTPS URL or a relative Git path and a full lowercase commit ID.
Narrow the list with `--name`, `--exposes` and `--subject`.
The search reads committed manifests in temporary storage and leaves the project alone.
Replace `--json` with `--propose NICKNAME DIR` to stage a matching Git dependency for review.
If the search has several matches, add `--directory PATH` after the proposal to select one reported `directory`.
Inspect `dx fetch --plan --summary --candidate DIR` before resolving the proposed lock.
If you have already approved Git access for the proposed graph, add `--with-lock` after `--propose NICKNAME DIR` to resolve it during the search and reuse the registry download.
Review `dx deps --compare-lock --candidate DIR` before acceptance.
With a known path, `--prepare-update DIR --add-git NAME REPOSITORY COMMIT --directory PATH` prepares the same dependency offline.

Use [`--registry --affected PACKAGE DIR`](../../../../../docs/spec/dependencies.md#selecting-affected-packages) to include the changed package and every library that depends on it through local paths.
Repeat `--affected` with another directory to select both sets of consumers.
Scan from a common root that includes all their local dependencies.
For nested dependencies use the enclosing package from the ordinary registry listing as the starting directory.
The query follows explicit paths inside that package and leaves unrelated fixtures alone.
The command leaves Git pins alone.

Before revising several Git pins, use [`--registry --pin-group PACKAGE DIR`](../../../../../docs/spec/dependencies.md#finding-packages-to-pin-together) to follow local paths in both directions.
Repeat `--pin-group` for several starting directories.
Check which of the listed libraries your project uses and verify the proposed revisions with `dx fetch --print-lock`.

Run `./dx deps [--json] [DIR]` to inspect the [local libraries](../language/namespaces.md#local-libraries) declared by `DIR/lib.dx`.
The directory defaults to the caller's current directory.
The default graph report reads only manifests for editable libraries.
It also verifies any [pinned snapshots](#fetching-pinned-git-libraries) against the project lockfile.
It includes unused dependencies and does not require an entry program or check that exposed source files exist.
Use `./dx check FILE` to check a program.

If `dx deps --help` lists `--why NAME`, run `dx deps --why NAME [DIR]` to [trace the package](../../../../../docs/spec/dependencies.md#explaining-a-dependency) through all its parents.
Use the declared library name here and the local nickname from the root's `depend` pair for `dx fetch --prepare-update review --remove NICKNAME [DIR]`.
Add `--candidate review` to inspect the proposed graph and `--json` for the snapshot digests.
A shared dependency can remain reachable through other nicknames after a removal.

With a standalone compiler, `./dx deps --compiler dx.wasm [--workspace DIR] [--json] [DIR]` inspects the dependency graph.
It grants access to `DIR` by default.
If the calculator and its dependencies are siblings under the current directory, use the following command.

```sh
./dx deps --compiler dx.wasm --workspace . --json calculator
```

Choose the smallest shared workspace containing the root library and all of its dependencies.
Paths in the report stay relative to the root library.
The compiler verifies pinned libraries against the root lockfile.

Standalone `check`, `build`, `run`, `type`, `definition` and `test` discover `lib.dx` in the entry file’s directory.
For tests, each source file or Markdown document is its own entry.
Pass `--workspace DIR` immediately after `--compiler FILE.wasm` to include sibling libraries.
The workspace controls compiler access only.
Give the script its own `--read-dir` grant if it needs to open files at runtime.

```sh
./dx check --compiler dx.wasm --workspace . calculator/main.dx
./dx run --compiler dx.wasm --workspace . calculator/main.dx
./dx test --compiler dx.wasm --workspace . calculator
```

For the calculator example, `./dx deps calculator` prints one S-expression.

```lisp
(dependencies "calculator"
  (library "calculator"
    (manifest "lib.dx")
    (source ".")
    (depend "numbers" "numbers"))
  (library "numbers"
    (manifest "../numbers/lib.dx")
    (source "../numbers/src")
    (expose "math")))
```

The first string names the root library.
Each `depend` pair maps a local nickname to a provider's declared name.
A shared provider appears once.
Paths are relative to the requested directory.
Libraries, exposed namespaces, command targets and nicknames are sorted lexically.
With the self-hosted compiler, each library lists its own declared commands as `(target "outline" (command "main.dx"))`.
Component entries include the selected world and WIT path.
Additional WIT paths retain declaration order inside `world` or in the optional `witDependencies` array in JSON.
For a [named WIT dependency](targets.md#named-components), both formats show the resolved path relative to the root library.
For a Git pin, keep the nickname in the manifest because the reported cache directory changes with the snapshot digest.
Entry and WIT paths are relative to the requested directory even when the provider declares a separate source root.
Discovery works before the command file exists.
Use `dx check --target NAME` from the declaring directory to verify the command.
Strings use dX escaping, so the result can be read as data.

`./dx deps --json calculator` produces an object with `root` and a `libraries` array.
Each entry has `name`, `manifest`, `source`, an `expose` array and a `dependencies` object keyed by nickname.
A library declaring targets also has a `targets` array.
Command entries contain `name` and `command`.
Component entries contain `name`, `component`, `world` and `path`.
For example, list every dependency edge with jq.

```sh
./dx deps --json calculator | jq -r '
  .libraries[] | .name as $from | .dependencies | to_entries[]
  | [$from, .key, .value] | @tsv'
```

A missing manifest, a dependency cycle or a name conflict fails with a diagnostic on standard error and no graph on standard output.

## Reviewing a changed lock

Use `dx deps --compare-lock FILE [DIR]` to [compare Git pins and nickname bindings](../../../../../docs/spec/dependencies.md#comparing-git-locks) offline.
Pass `-` to read a baseline from standard input.
For example, run `git show HEAD:dx.lock | dx deps --json --compare-lock -` at the project root after fetching the proposed dependencies.
The `dx-lock-changes-v1` report lists each changed package once with its shortest path on either side.
A renamed nickname can change only the bindings.
The default comparison verifies current snapshots and requires no old cache.
Review the root manifest separately for repository grants and editable dependencies.

To [leave ordinary builds on the accepted graph](../../../../../docs/spec/dependencies.md#keeping-the-current-project-usable), put the new `lib.dx` in a separate directory.
Compare requests and Git access offline with `dx fetch --plan --candidate DIR`.
With dX v0.50.0 or later, put `--summary` after `--plan` to see one change per line and full commit IDs.
Check whether removing a direct pin leaves `allow-git` without a fixed revision.
After reviewing the manifest, use `dx fetch --print-lock --candidate DIR` to resolve its requests relative to the project and redirect the output to a new `DIR/dx.lock`.

For an [offline review](../../../../../docs/spec/dependencies.md#checking-the-proposal-offline), pass that directory after `--candidate` in the lock comparison, library help, WIT inspection, source check and test commands.
Use the live project as the command's root.
Compare `dx deps --json` with `dx deps --json --candidate DIR` to see editable edges as well as pinned dependencies.
A proposed library with no Git pins has no lock file.

With dX v0.50.0 or later, [browse the proposal](evaluate.md#try-a-proposed-dependency) with `dx eval --workspace . --project shop --candidate review`.
To [change the caller at the same time](../../../../../docs/spec/commands.md#trying-an-unsaved-caller-with-a-proposal), use `dx check --workspace . --candidate review --stdin-file shop/main.dx < next.dx`.
Use the same arguments with `dx build` for a Wasm preview or `dx test` for a revised suite.
Keep the proposed manifest and lock together in a directory so stdin can supply the source.

To keep the project lock unchanged, use [`dx fetch --print-lock`](../../../../../docs/spec/dependencies.md#preparing-a-candidate-lock) and redirect it to a new file.
After a successful fetch, pass this file as `--candidate FILE` immediately after `--compare-lock BASELINE`.
Use the same candidate when recording or checking observations and take at most one of the inputs from stdin.
To [review both interfaces](../../../../../docs/guide/library.md#review-a-proposed-update), pass `--candidate FILE` after `--dependency NAME` in `dx help --library DIR` and `dx deps --wit`.
The WIT index, exported package and component check all use the proposed lock offline.
With dX v0.30.0 or later, `dx deps --wit` accepts `--candidate`, `--target` and `--dependency` once each in any order before the operation.
To [check the client's own world](../../../../../docs/spec/components.md#previewing-a-clients-wit-dependencies), use `dx deps --wit --candidate FILE --target NAME` with `--compare-api BASELINE`, `--check-adapters MODULE` or `--check-component FILE`.
Use the same client directory and keep its old lock until the checks pass.
Use `-` for stdin.
[Check the caller](../../../../../docs/spec/commands.md#checking-a-caller-before-accepting-a-lock) with `dx check --candidate LOCK FILE.dx` before installing the lock.
Use `--find-library` before `--candidate` for a nested file or `--as-module` to check it under its import name.
[Run one saved suite](../../../../../docs/spec/tests.md#testing-a-proposed-lock) with `dx test --candidate LOCK SUITE.dx` or `dx test --candidate LOCK README.md` to catch behavior changes that preserve the API.

Add [`--files`](../../../../../docs/spec/dependencies.md#finding-modified-files) after the optional candidate to compare retained files in the two verified snapshots.
Use the original project because a fresh locked fetch normally lacks the old files.
Check `modified` alongside `added` and `removed` in the `dx-lock-file-changes-v1` report.

Use [`--api`](../../../../../docs/spec/dependencies.md#comparing-public-dx-declarations) in place of `--files` to see which public dX signatures changed.
In `dx-lock-api-changes-v1`, check each package’s `api.exposed`, `api.hidden` and `api.members` alongside the file changes.
Keep both snapshots even when the proposal removes the last dependency.
Check callers separately because a written signature can keep the same name after an imported type changes.

For an [optional waiting period](../../../../../docs/spec/dependencies.md#checking-the-age-of-git-pins), use `--compare-lock FILE --observe-at TIME` to record one verified observation.
Use `--compare-lock FILE --min-age 48h --as-of TIME --observations HISTORY` to require a matching observation before printing the comparison.
Supply the accepted lock, observation history and RFC 3339 times from trusted sources outside the proposed checkout.
Check the status before using the output.

With dX v0.35.0 or later, start a [paired update](../../../../../docs/spec/dependencies.md#accepting-a-manifest-and-lock-together) with `dx fetch --prepare-update DIR`.
Repeat `--pin NICKNAME COMMIT` after the directory to update one or more direct Git dependencies.
The command changes every alias of each selected package and preserves unrelated packages at the same revision.
When `dx fetch --help` lists [`--add-path`](../../../../../docs/spec/dependencies.md#adding-dependencies-without-fetching), add a local library with `--add-path NAME PATH` or a Git package with `--add-git NAME REPOSITORY COMMIT`.
Write relative paths from the live project's directory.
Put `--directory DIR` after the commit for a package inside the repository.
When the help lists [`--remove`](../../../../../docs/spec/dependencies.md#removing-direct-dependencies), use `--remove NICKNAME` for each direct dependency to drop.
Use only one edit per nickname and check remaining imports with [`dx test --candidate DIR PROJECT`](../../../../../docs/spec/tests.md#testing-a-proposed-lock) before acceptance.
For other edits, change `DIR/lib.dx` and keep `DIR/base` intact.
Review the Git requests with `dx fetch --plan --candidate DIR`.
Run `dx fetch --resolve-update DIR` after approval to replace only the draft lock.
For removals and existing revisions, use [`dx fetch --resolve-update DIR --offline`](../../../../../docs/spec/dependencies.md#resolving-a-proposal-without-git) when the installed command lists it.
Check that the remaining direct pins still authorize every repository and editable import.
It removes that lock when the approved graph has no Git pins.
Check the proposal with `--candidate DIR` and pause readers and writers before installing it with `dx fetch --accept-update DIR`.
This verifies both baseline files and the proposed graph offline.
It can add the first lock or remove the last one.
Use `dx deps --compare-lock --candidate DIR --observe-at TIME` to record changed pins against the active project even before its first lock.
Pass `--min-age AGE --as-of TIME --observations FILE` after `--accept-update DIR` to enforce the wait on those exact pins during installation.

For a lock alone, use [`dx fetch --accept-lock FILE [DIR]`](../../../../../docs/spec/dependencies.md#accepting-a-reviewed-lock) with the exact file you reviewed or `-` for stdin.
It verifies the current graph offline and installs the supplied bytes.
Check your baseline and waiting period separately before acceptance.

## Offline package index

Use [`dx deps --json --package-index`](../../../../../docs/spec/dependencies.md#indexing-packages-offline) to check every package in a library graph.
The report joins the dependency graph with versioned WIT contracts and full checked provider declarations for editable and pinned packages.
Use [`(wit (depend NAME))`](../../../../../docs/spec/components.md#declaring-wit-dependencies) in `lib.dx` to let the root WIT package reference another library's package.

## WIT package index

For an index, export or component check from a client, add `--dependency NICKNAME` after `--wit` to use the direct dependency's targets with the client's lock.

Run `dx deps --wit [DIR]` to list the package in `DIR/wit/`.
This form needs only the WIT files and wasm-tools.
Add `--target NAME` to use a [component target](targets.md#named-components) from `DIR/lib.dx` and its declared WIT dependencies.
Use `--wit --api` to [inspect all root interfaces and worlds](../../../../../docs/spec/components.md#comparing-a-wit-package), including packages without a target or world.
Use `--target NAME --api` to [inspect just one world](../../../../../docs/spec/components.md#comparing-a-wit-world), including public types and empty interfaces.
Save either report with `--json` before `--wit` and pass it to `--compare-api FILE` in place of `--api` on the next revision.
Keep the same scope when comparing a proposed dependency lock.
Check the actual replacement with `--check-component FILE` after reviewing the differences.

Add `--export DEST` to [copy the selected WIT package](../../../../../docs/spec/components.md#exporting-a-wit-package) and its declared dependencies into a new directory for other WIT tools.
For [a proposed client package](../../../../../docs/spec/components.md#previewing-a-clients-wit-dependencies), put `--candidate FILE` before `--export` and omit `--dependency`.
Check the root and a named target separately because a target can use another package.
For a generated target, `--export DEST --docs` checks the local contract against `wasm.dx` and adds summaries for functions and named types to the exported copy.
Use `--wit --target NAME --check-component FILE` to [check a built replacement](../../../../../docs/spec/components.md#checking-a-replacement-component) without executing it.
Use [`dx compose CLIENT.wasm --with PROVIDER.wasm -o linked.wasm`](../../../../../docs/spec/components.md#linking-component-files) to link it to a compiled client.
When the library owns the WIT package, [preview its contract](../../../../../docs/spec/components.md#generating-wit-from-dx) with `dx deps --wit --target NAME --print-contract`.
Add `--docs` to `--print-contract` to [share a WIT file with summaries](../../../../../docs/spec/components.md#sharing-wit-with-an-implementer) and no generation marker.
Use `--write-contract` to generate `wit/lib.wit` from `wasm.dx` or `--check-contract` to verify the file without writing.
Add `--adapters` to either operation to include all bindings for the adjacent `wasm.dx` in the same pass.
With a proposal, preview the contract with `--print-contract` or verify the active files with `--check-contract --adapters`.
Define [records](../../../../../docs/spec/components.md#generating-records) with `export/struct INTERFACE--NAME` in the same `wasm.dx` as their functions.
Use `export/type INTERFACE--NAME` to [name a portable value](../../../../../docs/spec/components.md#generating-type-aliases) or [select an existing public type](../../../../../docs/spec/components.md#selecting-a-type-from-another-module) from a module in the library.
Give every referenced type its own name and check the contract after changing any of those modules.
Use `export/enum INTERFACE--NAME` with `case-NAME` or ASCII PascalCase constructors to [generate an enum or a variant](../../../../../docs/spec/components.md#generating-enums-and-variants).
After renaming a constructor, check the adapters even when the WIT spelling stayed the same.
Keep the cases in wire order and use a record for a payload that needs several fields.
To [share a type between generated interfaces](../../../../../docs/spec/components.md#sharing-a-type-between-generated-interfaces), write its full `INTERFACE--NAME` in each signature and avoid cycles between owners.
For [several local worlds](../../../../../docs/spec/components.md#several-worlds-in-one-library), use separate entry directories and check each `wit/world-NAME.wit` with its own target.
Component checks and builds verify the generated world when the target imports the adjacent `wasm.dx`.
Combine `--check-adapters MODULE --check-component FILE` to verify generated files and a component against the same staged WIT package in one command.
Use `--write-adapters MODULE` after `--wit --target NAME` to [write all generated modules](../../../../../docs/spec/components.md#generating-all-adapter-modules) beside the target entry and `--check-adapters MODULE` to verify them without writing.
Resolve `MODULE` from the library source root, so `src/server/wasm.dx` under `(source "src")` uses `server/wasm`.
Add `--import-declarations` after `--wit --target NAME` to [generate dX imports](../../../../../docs/spec/components.md#generating-import-declarations) from that world.
Use `--export-stubs` to [print an editable implementation](../../../../../docs/spec/components.md#starting-from-an-existing-wit-world) and replace each trap while keeping the original WIT.
Use `--export-adapters MODULE` in the same position to [generate exports](../../../../../docs/spec/components.md#generating-export-adapters) backed by a dX implementation.
Use `--type-declarations` to [generate the shared companion module](../../../../../docs/spec/components.md#sharing-nominal-types-between-adapters) when the world uses records, enums or flags in function signatures.
The guest source can be absent.
Repeat [`--provider FILE`](../../../../../docs/spec/providers.md#checking-a-provider) after the optional target to check complete manifests against the indexed interfaces.
Use [`--discover-providers`](../../../../../docs/spec/providers.md#discovering-implementations) in place of explicit files to check every `DIR/host/<id>/provider.json`.
Both checks add the sorted provider IDs to the index.
Use [`--json --wit --provider-dependency NAME`](../../../../../docs/spec/providers.md#indexing-a-dependency) to index providers owned by a direct editable or pinned Git dependency.
Use `--json --wit --target NAME --plan-providers TRIPLE PROFILE` to discover implementations and report package-relative destinations without building them.
Use `--plan-provider-build TRIPLE PROFILE ID` to read a specific implementation's [builder declaration](../../../../../docs/spec/components.md#planning-a-provider-builder).
Use `--check-provider-artifacts TRIPLE PROFILE ID FILE` in place of `--plan-providers` to check a candidate inventory and the staged files for a planned implementation.
See the [output directory convention](../../../../../docs/spec/components.md#component-output-directories).
The index checks that the selected world belongs to the root package and excludes declarations owned by other packages.

```sh
./dx deps --workspace . --json --wit --target widget tests/fixtures/component/viewport
```

```json
{
  "package": "dx:viewport@0.1.0",
  "interfaces": ["dx:viewport/metrics@0.1.0"],
  "worlds": ["dx:viewport/widget@0.1.0"]
}
```

Both lists contain sorted, fully qualified names with exact versions.
Omit `--json` for an S-expression with the same fields.
To inspect retained host functions or select a provider, omit `--wit`.

## Component host functions

Use `dx deps --target NAME [DIR]` to inspect a [named component](targets.md#named-components).
This form compiles the sources and validates the WIT world with wasm-tools.
It writes a report without publishing any Wasm.

```sh
./dx deps --workspace . --target widget tests/fixtures/component/viewport
./dx deps --workspace . --json --target widget tests/fixtures/component/viewport
```

The JSON object has a `target`, a versioned `world`, an `entry` and an `imports` array.
Paths in this report are relative to the granted workspace.
Each record identifies the core import by `module` and `name` and its dX declaration by `path`, `line` and `column`.
Lines and Unicode scalar columns start at one and point to the local binding name.
The viewport example reports `width` from `dx:viewport/metrics@0.1.0`.

Select records with `retained` set to `true` to see which functions need a host.
Other records describe declarations in loaded source files that the core module omitted.
A pure component can have an empty list.
This report covers function imports, including `$root` functions and imports in dependencies.
It does not enumerate type declarations or grant permissions.

Add [`--resolve PLATFORM ABI`](../../../../../docs/spec/providers.md) after `--target NAME` to check local providers.
Use [`--composition-plan`](../../../../../docs/spec/providers.md#inspecting-a-composition-plan) with `--json`, the component ABI and `--artifacts TRIPLE PROFILE` to inspect all verified component bindings.
Pass `--discover-providers` to check the implementations under `DIR/host` without repeating their manifest paths.
Use the provider's deployment platform for `PLATFORM` even when you run dX on a different architecture.
Use [`dx deps --json --provider-variants NAME TARGET ID FILE ...`](../../../../../docs/spec/providers.md#choosing-a-provider-build) to list builds for a locked provider without reading the artifacts.
Give `--select TRIPLE PROFILE` once per required build before the files.
The report follows the requested order and fails as a whole for a missing, ambiguous or repeated selection.
Use [`dx deps --compare-plan BEFORE AFTER`](../../../../../docs/spec/providers.md#comparing-composition-plans) to compare two saved reports offline.
Add `--json` before `--compare-plan` for a change list with JSON Pointers and separate kinds for local paths and other values.
Repeat [`--provider-dependency NAME`](../../../../../docs/spec/providers.md#resolving-providers-from-dependencies) to include direct editable and pinned dependencies and select their providers as `NAME/ID`.
With `--json`, add [`--artifacts TRIPLE PROFILE`](../../../../../docs/spec/providers.md#locating-published-artifacts) to include the verified published files of each selected provider.
Use local discovery for package-owned providers and `--provider-target NAME TARGET` to identify the build output in a selected dependency.
Pass each `--feature NAME`, `--provider FILE` and `--grant NAME` before the library directory.
When multiple implementations match, [choose one by ID](../../../../../docs/spec/providers.md#choosing-an-implementation) with `--select-provider ID`.
Repeat the flag for different interfaces.
The check still writes a report if a requirement cannot be met.
Only the host can grant access at runtime.

## Fetching pinned Git libraries

Run `./dx fetch --plan [DIR]` to inspect the [direct dependencies](../../../../../docs/spec/dependencies.md) as JSON before downloading anything.
For a nested library use `./dx fetch --workspace . --plan calculator`.
Use a current compiler for local directory names in `paths`.
The preview needs neither Git nor installed providers and does not check the lockfile.

To [compare the direct declarations](../../../../../docs/spec/dependencies.md#comparing-root-fetch-plans) with an accepted root manifest, run `./dx fetch --plan --compare FILE [DIR]`.
Pass `-` to read the baseline from standard input.
Inspect both `dependencies` and `repositories` before fetching.
The same lock can accompany a new editable dependency or an extra `allow-git` grant.

Use `./dx fetch [--locked] [DIR]` to install the graph of exact commits declared by the root `lib.dx` and its Git dependencies.
The directory defaults to the current directory.
Both forms contact Git unless you select an offline operation.
Use `./dx fetch --compiler dx.wasm [--workspace DIR]` before the remaining options to choose a compiler.
With dX v0.31.0 or later, [unpack one pin](../../../../../docs/spec/dependencies.md#unpacking-one-dependency) with `./dx fetch --locked --unpack NICKNAME DEST [DIR]`.
Select its direct Git nickname to copy all its locked files, including `share/`, without its dependencies or a digest directory.
Use [`--locked --unpack-tree NICKNAME DEST`](../../../../../docs/spec/dependencies.md#unpacking-a-package-with-its-siblings) to keep the original repository paths and include reachable siblings at the selected revision.
For all pinned packages in a checkout, use [`--repository-paths`](../../../../../support/README.md#keeping-relative-imports-in-a-vendor-tree) consistently when staging, checking and exporting the vendor tree.
Add [`--candidate FILE`](../../../../../docs/spec/dependencies.md#unpacking-a-proposed-lock) after either destination to check the proposed sources without replacing `dx.lock`.
[Preview](../../../../../docs/spec/dependencies.md#planning-a-snapshot-transfer) with `./dx fetch --locked --plan [DIR ...]` and [export](../../../../../docs/spec/dependencies.md#exporting-reviewed-snapshots) with `./dx fetch --locked --export SNAPSHOTS [DIR ...]`.
A current checkout verifies every selected project separately and copies shared snapshots once.
For one project, [transfer a proposal](../../../../../docs/spec/dependencies.md#transferring-a-proposed-lock) by adding `--candidate FILE` after `--plan`, the export path or the last restore source.
Use `--since-lock` on the sender to omit snapshots the receiver already has.
Keep the old lock until the reviewer accepts the proposal.
For an update that changes `lib.dx`, [send the proposal directory](../../../../../docs/spec/dependencies.md#sending-a-manifest-with-its-lock) with both files and an export of missing snapshots.
Use `--candidate DIR` in the same position and after either unpack destination to keep both projects on the accepted graph.
Use a current compiler to read the manifests, calculate snapshot inventories and validate the proposed lockfile.
If a receiver still holds its earlier snapshots, [export only the missing digests](../../../../../docs/guide/package-updates.md#send-only-new-snapshots) with `--locked --export DIR --since-lock OLD`.
Use the receiver's earlier lock for `OLD` or pass `-` for stdin.
Check the full pin report and restore with `--locked --from DIR` against the new manifest and lock.
For a clean project on a current checkout, supply both transfers with `--locked --from ORIGINAL --from UPDATE`.
The first directory found for each digest must contain the complete snapshot.
Request a full export if an omitted snapshot is missing from every source.
The installed launcher uses Git and a private reply pipe created with `mkfifo` to install snapshots without Node.
If the project also includes editable siblings, pass their shared parent as the compiler workspace.
For the [calculator example](../language/namespaces.md#local-libraries), commit the provider's `lib.dx` and `src/math.dx` in the numbers repository.
Replace the path dependency in the calculator manifest with a Git dependency, substituting the output of `git -C numbers rev-parse HEAD` for the example commit.

```lisp
(library "calculator"
  (depend numbers
    (git "../numbers" "0123456789abcdef0123456789abcdef01234567")))
```

```sh
./dx fetch calculator
./dx deps calculator
./dx test calculator/math.test.dx
```

A repository can be a relative path from the manifest directory or a public HTTPS URL.
Use a full lowercase commit ID.
Branches and tags are unsupported.
Local working tree changes have no effect.
Fetch reads Git objects in a temporary bare repository without checking out a worktree or running dependency scripts.
Each selected package must have its own `lib.dx`.
The two-argument Git form selects the repository root.
To select a different package, add a repository-relative directory as the third argument.

```lisp
(library "calculator"
  (depend numbers
    (git "../packages" "0123456789abcdef0123456789abcdef01234567" "pkg/numbers")))
```

The snapshot includes that manifest, the package's committed `.dx` files, its declared WIT files, its `host/<id>/provider.json` manifests, [shared text](../../../../../docs/spec/dependencies.md#sharing-source-files-with-other-tools) and data files imported by exposed namespaces or their local dependencies.
All selected files must be regular UTF-8 files.
With dX v0.31.0 or later, place portable sources for other tools under `share/` beside `lib.dx`.
The snapshot includes these files recursively while `.wit` files still follow their declared directories.
Each provider’s [JSON settings](../../../../../docs/spec/data-imports.md) and [CSV tables](../../../../../docs/spec/csv-imports.md) are private and use its own source directory.
Other files stay out of the snapshot.

If an earlier lock omitted files selected only by `share/` at the same commit, [review the additions](../../../../../docs/spec/dependencies.md#reviewing-new-files-at-the-same-commit) with `dx fetch --print-lock` and keep the original lock in place.
The compiler must reproduce the earlier digest from the fetched bytes before it can propose the additional paths.

If an older lock omitted `wit/*.wit` files, fetching that same commit now reports a different digest.
Keep the old lock for comparison and regenerate `dx.lock` with `dx fetch` in a clean copy without the old lock.
Check that the repositories, commits and dependency bindings agree and that only the expected inventories and digests changed.
Use the reviewed lock and run `dx fetch --locked` to install the snapshots.

A pinned library may request other exact Git commits.
A relative repository path starts at the declaring repository directory.
For example, if `../repos/factory` and `../repos/query` both refer to `../common`, add this field to the root library.

```lisp
(allow-git "../repos/common")
```

The root permits its direct Git repositories and each additional repository listed by `allow-git`.
This is an exact location after lexical normalization.
A relative reference from an HTTPS repository stays on the same host.
Path dependencies in pinned libraries resolve relative to the declaring package within the same Git revision.
Paths that leave the pinned tree and repository grants in a pinned library fail verification.
Review the root manifest before fetching.

Providers sharing a repository, commit and normalized directory use one snapshot and one nominal type identity even when their local dependency names differ.
Each distinct package has a unique declared library name and one selected revision.
To update independent directories separately, pin the desired commit of each directory in the root `lib.dx`.
All direct and transitive requests for one directory must agree.
For example, if `client` depends on `../events` by path, update both together.
For a repository pinned by the root, transitive Git requests must use one of the root's selected commits.
With only an `allow-git` grant, all packages from that repository must share a single revision.

Commit `lib.dx` and `dx.lock` together.
Ignore `_build/`.
The version 2 JSON lock maps direct nicknames to declared library names in `roots`.
Each entry in `libraries` records its repository, commit, dependency nickname map, sorted source inventory and SHA-256 digest.
Entries below the repository root include the normalized `directory` in both the lock and the input to the digest.
The digest covers the UTF-8 sequence of lowercase file hashes, two spaces, relative file names and one LF per entry.
Review changes to both manifest and lockfile.
The lockfile is the trusted record for offline checks.
Keep notes and other metadata outside `dx.lock`.
If [extra or repeated fields](../../../../../docs/spec/dependencies.md#resolving-dependencies) prevent a fetch, compare the file with the last reviewed lock and restore the intended fields before retrying.

- On a new checkout run `dx fetch --locked` to populate `_build/dx-deps/`.
  This requires the entire graph to match and leaves the lock unchanged.
  For a project with a version 1 lock, review the manifest pins, move the old lock aside and run `dx fetch` to generate version 2.
  If an older lock omitted an imported settings file, review the pins and move the lock aside before fetching again.
  A failed fetch leaves the previous lockfile intact.
  The compiler stages a replacement as `dx.lock.dx-stage` beside the lockfile.
  If that path already exists, inspect it and check for concurrent fetches before moving it aside.
- Run `dx fetch --locked --export ../snapshots` to write just the verified inventories to a new directory.
  Keep the application, its editable dependencies, manifest and lock separate from the export.
- To populate a second project offline, run `dx fetch --locked --from ../snapshots` in the new project.
  You can also supply another project’s `_build/dx-deps` directory directly.
  The [shipping example](../../../../../docs/guide/package-updates.md#restore-from-another-project) compares the resulting builds.
  Keep the receiving project's reviewed manifest and lock together.
  dX checks the whole graph and copies only missing snapshots into independent files.
  Move a damaged local digest directory aside before trying again.
- To update a provider, change the commit in `lib.dx` and fetch again.
  Remove `dx.lock` if the last Git dependency is removed.
- Ordinary commands never fetch dX dependencies.
  They check the snapshot contents, including unimported files, and refuse missing, changed or unlisted source inputs.
  For a missing file or changed digest, look up the quoted library name in `dx.lock` under `libraries`.
  To repair a damaged snapshot, move its digest directory aside and fetch again.
- `dx deps` includes a `git` form with repository, commit and digest.
  JSON output includes those fields in a `git` object on the provider.

### Sharing a pin with an editable library

Suppose `calculator`, `discount` and the Git repository `numbers` are siblings.
Keep `discount` editable and declare the same commit of `numbers` in both manifests.
Use the actual output of `git -C numbers rev-parse HEAD` in place of the example ID.

`calculator/lib.dx` gives the root a direct pin.

```lisp
(library "calculator"
  (depend discount (path "../discount"))
  (depend numbers (git "../numbers" "0123456789abcdef0123456789abcdef01234567")))
```

`discount/lib.dx` can use a different nickname.

```lisp
(library "discount"
  (expose price)
  (depend units (git "../numbers" "0123456789abcdef0123456789abcdef01234567")))
```

Fetch from the common workspace and inspect the resolved graph.

```sh
./dx fetch --workspace . calculator
./dx fetch --workspace . --locked calculator
./dx deps --workspace . calculator
```

Both nicknames refer to one verified snapshot in `calculator/_build/dx-deps`.
Only `calculator/dx.lock` applies when checking a caller in `calculator`.
If you run `discount` as a separate root, run `./dx fetch --workspace . discount` for its own lock.
The relative repository path starts at each declaring manifest.
The resolved repository, commit and package directory must match a direct Git dependency of the root.
A transitive dependency or an `allow-git` grant alone cannot supply the pin.

# Local host providers

[Specification](../../spec.md) · [Named components](components.md) · [Hosts](../../host/README.md) · [Glossary](../glossary.md)

Use `dx deps --target NAME --resolve PLATFORM ABI` to compare required host functions with an explicit set of local providers.
The [resolver](../../tools/provider.dx) runs in dX without access to the filesystem or the proposed providers.
It checks the operator's description of the target and produces a plan.
It never runs the component, probes devices, installs a runtime or grants access.

The [component launcher](components.md#named-commands) supports provider selection, composition and bundle verification on Linux amd64, Linux ARM64 and Apple Silicon macOS.
On ARM64, use v0.15.0 or a current checkout.
The `PLATFORM` argument identifies the deployment platform declared by the provider.
For example, the [viewport providers](../../host/README.md#viewport) use `linux-x86-64` on all three development hosts.

## Checking a provider

Use `dx deps --wit --provider FILE` to check a manifest before writing a guest.
Each implementation has a distinct ID even if it shares an interface, target and build language with another implementation.

```sh
./dx deps --workspace . --json --wit --target widget \
  --provider host/viewport-native.json --provider host/viewport-browser.json tests/fixtures/component/viewport
```

Each manifest must name an exact versioned interface in the [root WIT package](components.md#indexing-a-wit-package).
Its functions must match the complete interface by name and signature in any order.
The checker reads signatures only for the named interfaces.
An invalid manifest fails the whole command with no partial index.
On success the index includes a `providers` list of IDs in sorted order.
Omitting all provider files leaves that field out.

This check reads declarations without building or running an implementation.
Use `--resolve` to choose a provider for the functions a particular guest retains and check the proposed grants.
[Provider artifact checks](components.md#component-output-directories) also verify the exported interface of each component before publication.

## Discovering implementations

Run `dx deps --json --wit --discover-providers DIR` to check all implementations in one package.
Give each implementation a stable local name that matches its manifest's `id`.
For example, two Rust implementations and a Zig implementation can share one WIT contract and target.

```text
wit/
  metrics.wit
  widget.wit
host/
  full/
    provider.json
    Cargo.toml
  minimal/
    provider.json
    Cargo.toml
  portable/
    provider.json
    build.zig
```

Discovery reads only the manifests.
The build files illustrate how sources can coexist in the package.
Add `build.json` beside a manifest to declare build commands for that implementation.
See [planning a provider builder](components.md#planning-a-provider-builder).

Every immediate directory under `DIR/host` must have a regular `provider.json`.
Ordinary files beside the directories are ignored.
Missing or empty host trees, symbolic links at the host, implementation or manifest boundary and mismatched IDs fail the check.
Use explicit `--provider FILE` arguments instead when checking a subset.
The two modes are mutually exclusive.

With `--target NAME`, discovery still starts at `DIR/host` when the selected WIT package comes from a dependency.
Plain `--wit` leaves the host tree untouched.
Neither form selects an implementation or grants runtime permissions.

## Indexing a dependency

Use the [offline package index](dependencies.md#indexing-packages-offline) to list full provider declarations for every library in one report.

From the caller's package directory, use `dx deps --json --wit --provider-dependency NAME` to index the providers owned by a direct path or pinned Git dependency.
`NAME` is the dependency nickname from the caller's `lib.dx`.
Use `--workspace DIR` before `--json` when the dependency is a sibling inside the granted workspace.

For an editable dependency, the launcher reads its root WIT, named component target contracts and `host/<id>/provider.json` files.
The response includes the dependency's `nickname`, declared `library` name and workspace-relative `directory` alongside the WIT package and sorted provider IDs.
The `targets` object maps component target names to their selected world and WIT contract.
Each provider must match its exact interface and version in the root WIT or a target contract.
When several contracts define that interface, their function signatures must all match the declaration.
Each ID belongs to its declaring package, so separate dependencies can both declare an implementation called `default`.
For a pinned dependency, the compiler checks the lock before indexing the selected manifest bytes and WIT files from its verified snapshot.
The report adds a `git` object with the repository, full commit and inventory digest.
Refresh older locks with `dx fetch` if their inventories predate provider manifests.
The index also stages the dependency's [declared WIT dependencies](components.md#declaring-wit-dependencies).
Indexing leaves builders and artifacts untouched.

## Checking an application

Run from the checkout root with wasm-tools on `PATH`.

```sh
./dx deps --workspace . --target widget --resolve browser core \
  --feature function-references --provider host/viewport-browser.json \
  --grant width tests/fixtures/component/viewport
```

Omit `--grant width` to see an available provider with a missing permission.
Change the ABI to `component` to see why the same browser adapter is incompatible.
Supply each feature, provider file and grant separately.

Pass `--discover-providers` after `--resolve PLATFORM ABI` to consider the manifests in the package's `host/` directory.
For example, the widget can choose a package-local provider explicitly.

```sh
./dx deps --target widget --resolve linux-x86-64 component --discover-providers \
  --feature wasmtime-48 --feature component-model --grant width --select-provider compact tests/fixtures/component/viewport
```

Use discovery or explicit `--provider FILE` arguments in the same request.
Discovery checks that each directory matches its manifest ID.
Resolution compares the discovered candidates with the guest's retained requirements, including exact interface versions.
Use `--wit --discover-providers` separately to check complete manifests against the WIT package.
Resolution does not build or load a provider.
Provider files are explicit inputs relative to the caller's directory.
The launcher accepts regular files and rejects symbolic links at the leaf.

Use `--json` before `--target` for a machine-readable report.

```sh
./dx deps --workspace . --json --target widget --resolve linux-x86-64 component \
  --feature wasmtime-48 --feature component-model \
  --provider host/viewport-native.json --provider host/viewport-browser.json \
  --grant width tests/fixtures/component/viewport
```

The [component report](../../.claude/skills/dx/references/commands/dependencies.md#component-host-functions) still lists each declared import with its location and retention flag.
The additional `resolution` object contains the requested `target`, a `ready` flag and a list of `bindings`.
Match a binding's `module` and function `name` to the retained imports to find the originating files.

| Status | Meaning |
| --- | --- |
| `unsupported` | The function does not belong to a versioned interface that a manifest can describe. |
| `missing` | No listed provider offers the requested interface path. |
| `incompatible` | The chosen provider or all available candidates fail a version, signature, platform, ABI or feature check. |
| `ambiguous` | More than one candidate matches and no implementation was chosen. |
| `ungranted` | The selected provider needs a permission absent from the request. |
| `ready` | The selected provider matches and all required permissions appear in the request. |

Each binding includes the required signatures, the selected provider ID or null and all candidates in ID order.
Each candidate lists incompatibilities, required grants and missing grants.
A complete plan exits with status 0 if all bindings are ready, including when there are no imports.
A plan with unresolved bindings goes to stdout with status 1.
Invalid input produces a diagnostic on stderr and no partial report.

## Resolving providers from dependencies

Repeat `--provider-dependency NAME` after `--resolve PLATFORM ABI` to include providers from named direct editable or pinned Git dependencies.
Combine the dependency flags with `--discover-providers` to also consider local manifests, or pass specific local manifests with `--provider FILE`.
A dependency provider's candidate ID is `NAME/ID`, while a local provider keeps its unqualified ID.
For example, `--select-provider display/default` selects provider `default` from dependency `display`.
Exact interface versions, signatures, runtime features and grants are checked as for local providers.
The command reads editable declarations and uses verified manifest bytes from the lock for pinned dependencies.
When several pinned dependencies are requested, provider discovery checks their shared lock once.
Use artifact lookup or composition after resolution to work with published builds.
Use [the dependency index](#indexing-a-dependency) first to see the IDs owned by one dependency.
Use [published artifact lookup](#locating-published-artifacts) to inspect builds owned by the dependency.
Use [composition](#composing-a-guest) to link and run the selected builds.

## Locating published artifacts

Add `--artifacts TRIPLE PROFILE` to a `--json --resolve ... --discover-providers` request to locate the selected providers' published builds.
The triple selects the build directory and can differ from the runtime platform used for resolution.
Build the implementation with [`dx build --build-provider`](components.md#running-a-provider-builder) before requesting its artifacts.

```sh
./dx deps --json --target widget --resolve linux-x86-64 component --discover-providers \
  --feature wasmtime-48 --feature component-model --grant width --select-provider compact \
  --artifacts wasm32-unknown-unknown release tests/fixtures/component/viewport
```

A ready report adds an `artifacts` array with one entry for each selected implementation.
Each entry contains its `id`, its package-relative `inventory` path and its `files` with package-relative paths and roles.
The report uses the paths in the inventory it opened and checks its identity, the listed files and the exports of each Wasm component against the resolved provider.
Missing or mismatched artifacts produce a diagnostic before any artifact report is printed.
An unresolved request keeps its normal resolution report and leaves the output directories untouched.
The command never invokes builders or guests.

For a selected dependency provider, pass `--provider-target NAME TARGET` alongside `--provider-dependency NAME` to name its build target.
Repeat the target option for each dependency whose providers are selected.
Pass `--discover-providers` if the request should also consider providers owned by the guest package.

```sh
dx deps --workspace . --json --target widget --resolve linux-x86-64 component \
  --provider-dependency display --provider-target display metrics \
  --feature wasmtime-48 --feature component-model --grant width --select-provider display/compact \
  --artifacts wasm32-unknown-unknown release app/consumer
```

The dependency entry retains the qualified `id` and adds `dependency` with the nickname and workspace-relative directory.
Its `build` records the checked inventory identity, including the owning target, triple, profile and unqualified ID.
Resolve the `inventory` and file paths relative to the dependency directory.
A pinned dependency entry instead carries its `git` identity, uses paths relative to the consumer package and includes each file's `sha256` digest.

## Publishing artifacts for a pinned dependency

Run `dx build --publish-pinned-provider NAME TARGET TRIPLE PROFILE ID FILE` from the consuming package to publish an externally built stage for a direct Git dependency.
`NAME` is the consumer's dependency nickname, `ID` is the provider's unqualified ID and `TARGET` must match the target recorded in the [stage inventory](components.md#publishing-a-provider-build).

```sh
dx build --workspace ../.. --publish-pinned-provider display metrics wasm32-unknown-unknown release compact ../stage/artifacts.json
```

The launcher verifies the lock, the provider's declarations against the locked WIT and the copied file contents before switching the published inventory.
The inventory records the repository, commit and snapshot digest alongside the build target, triple, profile and provider ID.
Each file entry records the SHA-256 digest of the verified published bytes, including files with roles other than `core` and `component`.
The store is `_build/dx-provider-artifacts/KEY/out/TARGET/TRIPLE/PROFILE/ID` under the consuming package.
`KEY` is the SHA-256 digest of the repository, commit and inventory digest joined by NUL bytes.
The command leaves the dependency snapshot and the stage untouched.
Publishing another triple or profile for the same pin keeps the previous inventory available and leaves `dx.lock` unchanged.
Lookup requires the requested triple and profile and verifies the selected files.
The [provider tests](../../tests/commands/provider.sh) check that a missing musl build cannot use a glibc build and that corrupt metadata in one variant leaves the others usable.
The published files can then be inspected with `--artifacts` or used for composition.
If the requested build target is a declared component target in the pinned package, publication checks the selected implementation against that target's world and WIT directories.
An external build label selects the package's root `wit/` contract.
Artifact checks compare a type-only provider's exported types with the selected WIT interface.
Named type identity, referenced types and ordered fields and cases must match.
Artifacts may export other interfaces and functions.
The launcher reads the target declaration and all pinned WIT inputs from the verified lock snapshot.
Both workflows verify the digests on the copies they inspect or compose.
Republish a stage to replace a pinned inventory created before file digests were recorded.

## Exporting a published provider

Provider export and [plan comparison](#comparing-composition-plans) require dX v0.19.0 or later.
Follow the [widget walkthrough](../guide/deployment.md) to check the transfer from publication to the first offline run.

Run `dx build --export-pinned-provider NAME TARGET TRIPLE PROFILE ID DIR` from the package that [published the build](#publishing-artifacts-for-a-pinned-dependency).
Choose a new directory under an existing parent.
For example, export the `compact` implementation of the `display` dependency for a release build.

```sh
dx build --workspace ../.. --export-pinned-provider display metrics wasm32-unknown-unknown release compact ../delivery
```

The command selects one build using the project's verified Git pin and the exact target, triple, profile and provider ID.
It copies the current `artifacts.json` and only the files listed there, preserving their paths under `builds/NAME/`.
Older generations, other variants and unlisted files stay behind.
The launcher checks the inventory, component exports and copied file digests before publishing the directory.
A failed export leaves an existing destination untouched.
The command runs no builder or guest and leaves the lock and the published build unchanged.

With dX v0.21.0 or later, append `--inventory-only` to export just `artifacts.json` into a new directory.

```sh
dx build --workspace ../.. --export-pinned-provider display metrics aarch64-unknown-linux-gnu release compact \
  ../offers/arm --inventory-only
```

The sender verifies the published files in place, including their digests and the component contract.
A missing or changed file stops the export without leaving a partial directory.
You can send [several inventories](../guide/provider-builds.md) and wait for the recipient to choose before copying any build files.

To send a reviewed build, run the export again with a fresh output directory and `--verify-inventory REVIEWED` in place of `--inventory-only`.
Keep the previously exported inventory as a separate file.
The sender compares the current inventory against the [reviewed bytes](#importing-a-published-provider) before copying any build files.
If the publication changed, request a new review.
The two export options are mutually exclusive.

Move the whole exported directory to the other project.
Transfer the [source snapshots](../guide/package-updates.md#restore-from-another-project) separately.
A copy of the build on disk gives the recipient no permission to run it.

## Choosing a provider build

With dX v0.21.0 or later, you can review several exported inventories before you transfer the build files.
Start in the receiving package with its [locked sources](../guide/package-updates.md#restore-from-another-project) restored.
You can keep the inventories in separate directories or give the copies different names.

```sh
dx deps --workspace ../.. --json --provider-variants display metrics compact ../offers/*/artifacts.json
dx deps --workspace ../.. --json --provider-variants display metrics compact \
  --select aarch64-unknown-linux-gnu release ../offers/*/artifacts.json
dx deps --workspace ../.. --json --provider-variants display metrics compact \
  --select wasm32-unknown-unknown release --select aarch64-unknown-linux-gnu release \
  ../offers/*/artifacts.json
```

The first command lists all offers for the `compact` provider of the `metrics` target in the direct Git dependency `display`.
The second command requires exactly one inventory for the specified triple and profile.
The third command checks the portable and ARM64 builds in one pass.
It returns the portable build first, regardless of the order of the input files.
Request each triple and profile pair only once.
For a valid set of requests, the command lists every missing and ambiguous match on standard error in request order.
It leaves standard output empty on failure.
Two matches are ambiguous even if they declare identical files.
There is no fallback across operating systems, architectures, C libraries or profiles.
The [deployment platform](#resolving-providers-from-dependencies) is a separate choice.

The `dx-provider-variants-v1` JSON report includes the verified `git` pin, `target`, provider `id` and a `variants` array.
The array follows the order of the selections or the order of the input files when listing every build.
Each entry gives the supplied `inventory` path, `triple`, `profile` and the declared `files` with their roles, relative paths and SHA-256 digests.
The command checks the provider declaration against the locked WIT contract and checks every inventory against the pin, target and ID.
An invalid inventory stops the report even if another file matches the requested build.

This review reads metadata only.
The triple and digests are claims from the publisher.
Verify the source of the inventory, then obtain the chosen directory and [import the build](#importing-a-published-provider) to check the files.
The report grants no permission to run a program.

## Importing a published provider

Use `dx build --import-pinned-provider NAME TARGET TRIPLE PROFILE ID FILE` from the receiving package to copy one reviewed build for a direct Git dependency.
First [restore the locked sources](../guide/package-updates.md#restore-from-another-project).
The source snapshots include the provider declaration and WIT.
The build travels separately.

Use the inventory in the [exported directory](#exporting-a-published-provider).
If the original project is accessible, you can also use the `inventory` path from its [artifact report](#locating-published-artifacts) directly.
For example, with the reviewed inventory in `../delivery` and a dependency named `display`, run the following from the receiving package.

```sh
dx build --workspace ../.. --import-pinned-provider display metrics wasm32-unknown-unknown release compact ../delivery/artifacts.json
```

The receiver matches the repository, commit and source digest against its own verified lock.
The target, triple, profile and provider ID must agree with the request.
The input must be a `dx-pinned-artifacts-v1` inventory with file digests and one `builds/NAME/` directory.
dX checks the copied bytes, including metadata, and the component exports before replacing the destination inventory.
Each import replaces the sender’s build directory name and preserves the paths beneath it.
A failed check leaves the previous publication usable.

With dX v0.21.0 or later, add `--verify-inventory REVIEWED` to compare the delivery with a separate copy of the [inventory you selected](#choosing-a-provider-build).
For example, keep `../offers/arm/artifacts.json` from the review and transfer the full build to `../delivery`.

```sh
dx build --workspace ../.. --import-pinned-provider display metrics aarch64-unknown-linux-gnu release compact \
  ../delivery/artifacts.json --verify-inventory ../offers/arm/artifacts.json
```

The delivered inventory must match the reviewed bytes exactly, including whitespace and generation paths.
A rebuild with new paths needs another review even if the files have identical digests.
The importer checks this before copying any artifacts and still checks every copied file against its recorded digest.
Use a separate copy outside the delivery directory so a transfer cannot replace it.
The importer rejects the delivery file itself and hard links to it.
You still need to establish the provenance of the review copy.

If you use [`--verify-plan`](#verifying-a-recorded-composition-plan), record and review a fresh plan in the receiving package.
A change to the build directory alone changes the artifact paths in the plan even when every component digest stays the same.

Review the inventory itself through a trusted channel.
Its digests bind the files to that inventory and cannot establish who built them.
Importing a build leaves `dx.lock` and other variants unchanged, runs no builder or guest and grants no permission to use the provider.
Use [provider resolution](#resolving-providers-from-dependencies) to check the selection and grants in the receiving project.

## Composing a guest

Use `dx build --compose-providers` to assemble a guest with the published components from a ready selection.
For individual component files, [link the binaries directly](components.md#linking-component-files) with `dx compose`.
The runtime platform and build triple are separate arguments.
This command uses the component ABI and discovers local providers by default.

```sh
dx build --target widget --compose-providers linux-x86-64 wasm32-unknown-unknown release \
  --feature component-model --feature wasmtime-48 --grant width --select-provider compact -o widget.wasm
```

Repeat `--provider-dependency NAME` to use providers from editable dependencies.
Pass `--provider-target NAME TARGET` for each selected dependency to identify the published build.
Add `--discover-providers` to include local implementations alongside dependency implementations.
Publish a pinned provider's artifacts from the consumer before selecting it for composition.

```sh
dx build --workspace ../.. --target widget --compose-providers linux-x86-64 wasm32-unknown-unknown release \
  --provider-dependency display --provider-target display metrics \
  --feature component-model --feature wasmtime-48 --grant width --select-provider display/compact -o widget.wasm
```

Each selected implementation must have exactly one published artifact with the `component` role.
The launcher copies and verifies the published bytes, then checks the staged component's imported instances and WIT function signatures.
A selected provider may import another versioned interface for its types, its functions or both.
Supply candidates for those interfaces through the same discovery or dependency flags and use `--select-provider` to resolve any ambiguity.
The same signature, platform, ABI, feature and grant checks apply to direct and transitive imports.
Selections naming an unused provider are rejected after dependency discovery.
Each exact interface has one selected provider instance, shared by every component that imports it.
An interface imported only for its types requires no function grant.
The validated wrapper links those imports to the same type definitions for every consumer.

The [dX writer](../../tools/component-compose.dx) instantiates providers in dependency order, binds instances by exact import names and re-exports the guest's original external names.
World-level `use` aliases bind to the named type exported by that exact versioned instance.
A world-level function that exposes an imported type receives a public alias in the composed component so its parameters and result use the same type.
For an imported record, the wrapper also exposes its named field types before re-exporting the record.

When an exported interface uses a provider type that contains another named type, the wrapper exports a type-only interface first.
For example, if `outer` uses a `box` from `types` and the box contains a `point`, the linked world exports `types` with `point` then `box` before `outer`.
The wrapper uses the selected provider's type aliases and leaves out its functions and unrelated types.
When a field comes through several interfaces, the wrapper groups the connected declarations under the dependent interface's name so all fields are in scope.
A repeated name keeps the spelling nearest the guest and an earlier distinct type receives a fresh label.
A flat record needs no extra interface.
Check the public surface with `wasm-tools component wit linked.wasm` and parse that WIT again to check that each nested name is in scope.

Cycles and imports without a corresponding selected instance or type fail composition.
The launcher validates the wrapper and checks that it has no remaining imports before publishing it or passing it to Wasmtime.
The command leaves the selected provider builds untouched.
An unresolved selection prints its resolution report and exits with status 1.
A failed composition leaves the existing output file in place.

### Publishing a composed bundle

Use `--out-dir DIR` in place of `-o OUTPUT` to publish the composed component together with its composition plan.

```sh
dx build --target widget --compose-providers linux-x86-64 wasm32-unknown-unknown release \
  --feature component-model --feature wasmtime-48 --grant width --select-provider compact \
  --out-dir dist/widget
```

Read `artifacts.json` once and use the two paths from its `dx-artifacts-v1` inventory.
The `component` role names the composed Wasm file and the `composition-plan` role names the JSON plan.
Both filenames include the SHA-256 digest of their contents.
The plan describes the exact guest and provider bytes used to compose the component.
Pass `--verify-plan FILE` to require a recorded plan before publishing.
If verification succeeds, the bundle records the plan from the current staged inputs.
The publisher replaces the inventory after both artifacts are available and keeps earlier files available to readers of the previous inventory.
A failed composition or verification leaves the previous inventory and its files usable.

### Inspecting a published bundle

Use `dx deps --bundle DIR --json` to verify a published bundle and print the captured plan.

```sh
dx deps --bundle dist/widget --json
```

Inspection checks both artifact digests, verifies that the plan describes the captured component and validates the component with wasm-tools.
The original guest and provider sources and builds can be absent.
Paths in the report describe the inputs at composition time.
Invalid artifacts produce a diagnostic and no JSON output.

Use `--wit` to see the interfaces and functions exported by the verified component.

```sh
dx deps --bundle dist/widget --wit
dx deps --bundle dist/widget --wit --json
```

The text view shows the WIT reconstructed from the captured component.
Add `--json` for the wasm-tools WIT graph, including the world, interface and function types.
Both views verify the bundle before reading the captured component.
Current wasm-tools releases cannot reconstruct WIT for a component with world-level type exports.
For such bundles, use the JSON plan to inspect type bindings and `wasm-tools print` on the component artifact to inspect its exports.

## Inspecting a composition plan

Add `--composition-plan` to a `dx deps --json --target NAME --resolve PLATFORM component --artifacts TRIPLE PROFILE` request.
Include the same provider candidates, build targets and grants you would pass to the compose command.
For example, inspect a published viewport provider before building or invoking the guest.

```sh
dx deps --json --target widget --resolve linux-x86-64 component \
  --artifacts wasm32-unknown-unknown release --composition-plan --discover-providers \
  --feature component-model --feature wasmtime-48 --grant width --select-provider compact tests/fixtures/component/viewport
```

The report includes the guest entry, the resolution for every required interface and the inventories and files of all selected providers.
It adds a `composition` object with format `dx-composition-plan-v3`, an `instantiationOrder` array of provider IDs and an `edges` array.
The plan also records `guestSha256` and a `providerSha256` object keyed by provider ID.
These are SHA-256 digests of the exact guest and provider components passed to the linker, including editable artifacts.
The `composedSha256` field records the digest of the composed component.
Each edge records its `consumer` as a provider ID or null for the guest, the exact `interface`, the selected `provider` ID and the component `artifact` path.
Resolve an artifact path in its provider's reported inventory using the same path rules as [artifact lookup](#locating-published-artifacts).
An instance shared by two consumers has two edges and appears once in the instantiation order.
If composition binds world-level type imports, the plan also includes a `typeBindings` array.
Each entry records the `consumer`, world import `alias`, exact versioned `interface`, provider export `typeName`, selected `provider` and component `artifact` path.

The command compiles the guest, verifies the published artifacts and validates a temporary composed component.
It does not run the component or publish output.
A plan with unresolved bindings prints the resolution report without a `composition` object and exits with status 1.
Invalid artifacts or components produce a diagnostic without a plan.

## Comparing composition plans

Save the [original plan](#inspecting-a-composition-plan) before exporting the selected providers.
After [importing each build](#importing-a-published-provider), use the same target, features, grants and provider choices to save a fresh plan in the receiving project.
Copy the two reports to one directory and review them there.

```sh
dx deps --compare-plan original.json received.json
dx deps --json --compare-plan original.json received.json
```

The command reads two regular files containing `dx-composition-plan-v3` reports with ready resolutions.
It needs neither project, Git nor `wasm-tools`.
It does not open paths from the plans, run a builder or invoke the guest.
Malformed JSON, duplicate fields, excessive nesting and unsupported plan versions fail the comparison.
The command checks the report structure and the spelling of the composition digests.
It cannot confirm the contents of a file named in either report.

With `--json`, the result has format `dx-composition-diff-v1` and a `changes` array.
Each change has a `kind`, a JSON Pointer in `pointer` and the corresponding `before` and `after` values.
A missing side has no field, so an explicit `null` remains visible.
The comparison visits object keys in sorted order and array positions in order, preserving number spellings.
It reports an added or removed subtree once at its root.
For example, changing the recorded digest for provider `p/metrics` appears under `/composition/providerSha256/p~1metrics`.

- A `path` change replaces one local path string with another.
  This covers the guest entry, import locations, inventories, published files and the artifacts in interface edges and type bindings.
  Republishing identical bytes can give the build a different directory name.
- A `value` change covers everything else, including a Git repository, pin, target variant, grant, provider choice, role, instance order or content digest.
  Review additions and removals in this group as well.

Both identical and different plans exit successfully.
An empty `changes` array means the reports agree.
Review each difference before using the [receiving plan for verification](#verifying-a-recorded-composition-plan).
Even a path change prevents the original plan from authorizing a build in the new location.

## Verifying a recorded composition plan

Save the JSON from [composition planning](#inspecting-a-composition-plan).
Regenerate earlier plans or rebuild existing bundles to record the composed component digest in the current format.
Pass `--verify-plan FILE` to `dx build --compose-providers` or `dx run --compose-providers` with the same workspace, target and provider options.
For example, build the viewport against a plan saved as `widget-plan.json`.

```sh
dx build --target widget --compose-providers linux-x86-64 wasm32-unknown-unknown release \
  --feature component-model --feature wasmtime-48 --grant width --select-provider compact \
  --verify-plan widget-plan.json -o widget.wasm
```

The command reads the plan before staging the guest and compares it with the resolution, artifact information and digests derived from the current staged copies.
JSON whitespace and object member order can differ.
Array order is part of the report.
A mismatch fails before the command writes or runs a guest.
When the change is intentional, record a fresh plan before retrying.

## Running a composed guest

Use `dx run --compose-providers` with `--invoke CALL` to compose the same selection and invoke a component export.
The dependency selection and build target options are the same as for `dx build --compose-providers`.
The call is a Wasmtime WAVE expression and its argument values are checked against the export's component types.
For example, `center(50)` calls `center` with an integer.

```sh
dx run --target widget --compose-providers linux-x86-64 wasm32-unknown-unknown release \
  --feature component-model --feature wasmtime-48 --grant width --select-provider compact --invoke 'center(50)'
```

The launcher uses a temporary composed component and returns Wasmtime's output and exit status.
An unresolved selection prints its report to stderr with a provider resolution diagnostic.
An invalid call or guest trap reports an invocation failure.
Publish the selected providers' builds before invoking the guest, including builds used only by another provider.

### Running a published bundle

Pass the directory from [bundle publication](#publishing-a-composed-bundle) and a WAVE call.

```sh
dx run --bundle dist/widget --invoke 'center(50)'
```

Only the bundle directory and the installed Wasmtime and wasm-tools are needed.
The launcher reads the inventory once, checks both files against the SHA-256 digests in their filenames and compares the captured component with the plan's `composedSha256`.
It validates that the captured component is valid Wasm with no imports before invoking it.
An artifact or plan mismatch fails before guest execution.

## Choosing an implementation

Several providers can implement the same WIT interface on the same target, even in the same language.
Give each a distinct ID and pass all their manifests with `--provider FILE`.
A unique compatible provider is selected automatically.
When several match, use `--select-provider ID` to choose one without removing the other candidates from the report.
The following example copies the browser manifest under a second ID to demonstrate selection without installing another host.

```sh
(
  work=$(mktemp -d) || exit 1
  trap 'rm -r -- "$work"' EXIT
  export DX_CACHE_DIR="$work/cache"
  sed 's/viewport-browser/compact/' host/viewport-browser.json >"$work/compact.json"
  ./dx deps --workspace . --target widget --resolve browser core \
    --feature function-references --provider host/viewport-browser.json \
    --provider "$work/compact.json" --select-provider compact --grant width tests/fixtures/component/viewport
)
```

Each ID identifies one exact versioned interface through its manifest.
Repeat the flag to choose providers for different interfaces.
The resolver rejects unknown IDs, choices for unused interfaces and conflicting choices for the same interface.
Repeating the same ID has no effect.
A choice cannot override a signature, platform, feature or grant requirement.
If the chosen provider fails a check, the plan stays unresolved even when another provider would work.
JSON reports record explicit IDs in `resolution.target.choices` and the binding decision in `selected`.

## Provider files

A provider file describes one implementation of a versioned interface.
The [browser manifest](../../host/viewport-browser.json) advertises the core Wasm adapter.
The [native manifest](../../host/viewport-native.json) advertises the Wasmtime component host.
The [support matrix](../../host/README.md#provider-support-matrix) reads these files with the same validator as the resolver.
It shows all advertised functions, including those unused by a given component.

| Field | Meaning |
| --- | --- |
| `id` | A unique lowercase identifier for this provider. |
| `platform` | The exact deployment platform such as `browser` or `linux-x86-64`. |
| `abi` | Either `component` for canonical component linking or `core` for a core Wasm adapter. |
| `features` | Runtime features and services required on that platform. |
| `module` | A fully qualified [WIT identifier](../../std/wit-id.dx) with an exact version. |
| `functions` | A list of functions with unique names, empty only for a component provider with no callable exports on the declared interface. |

Each function declares a `name`, an exact `signature` and a required `grant`.
Provider IDs and grants use lowercase hyphenated identifiers.
Function names use the same form or a resource name such as `[constructor]file`, `[method]file.read` or `[static]file.open`.
The [signature reader](../../tools/wit.dx) uses the public WIT of the validated component.
It follows type references through aliases, lists and variants, retaining parameter names, signedness and case order.
Component resolution also records exact imported instances with no callable functions.
Unsupported required types cause a diagnostic.
Unversioned functions such as `$root` imports report `unsupported`.
The resolver requires a direct correspondence between each retained core import and a public WIT function.
A remapped name or a version substitution produces a diagnostic.
A component can drop a resource when one of its imported functions uses that resource in its signature.
It can also create, inspect and drop resources that it exports itself.
Any other retained resource operation produces a diagnostic.

One provider must cover every required function of an interface.
Only retained functions require grants.
A declaration that was removed during compilation imposes no runtime requirement.
A retained import is mandatory even if a particular run might avoid calling it.
For optional functionality, provide a separate target that omits the import or explicitly select an alternative implementation and rerun the check.
There is no implicit fallback, registry search or preference by file order.

## Runtime checks

The [viewport hosts](../../host/README.md#viewport) require an actual width grant at instantiation.
The [solver provider](../../host/solver/provider.json) needs the listed Wasmtime features and an external Z3 executable.

```sh
./dx deps --workspace . --target verify --resolve linux-x86-64 component \
  --provider host/solver/provider.json --feature wasmtime-48 --feature component-model \
  --feature gc --feature function-references --feature tail-call --feature z3 \
  --grant solver verify/integer
```

A ready plan covers the imported functions and the stated target facts.
It does not establish that a provider binary is installed or that a host can invoke the application's exports.
The runtime must still validate the artifact, enforce permissions and check its entry points and resource limits.
Use the [host tests](../../tests/component-host.mjs) and [integer verification](../../verify/arithmetic.md) to exercise real implementations.

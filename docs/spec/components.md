# Component worlds and named targets

[Specification](../../spec.md) · [Bootstrap and distribution](index.md#bootstrap-and-distribution) · [Glossary](../glossary.md)

Use lowercase [WIT identifiers](../../.claude/skills/dx/references/standard-library/identity.md#wit-identifiers) for the namespace, package, world and interface of a dX target.
A name starts with a letter and later fragments can begin with digits, as in `demo-1:grid-3d/step-2d@1.0.0`.
A [member label](https://github.com/WebAssembly/component-model/blob/main/design/mvp/Text.md#import-and-export-definitions) such as `read-512` or `HTTP-2` keeps its spelling through generation, component validation and API comparison.

Component targets accept `bool/T` for WIT Boolean parameters and results.
Use `export/values` when the WIT function returns no values.
The [component checks](../../tests/commands/component-boolean.sh) exercise both Boolean inputs and call through a typed dX reference.
A component retains host functions reached through its exports and initializers.
An unused function import in a dependency adds no provider requirement.
`dx build --module --target NAME` validates the component and writes the adapted core module as `ENTRY.core.wasm` for a matching host adapter.
A plain `dx build --module ENTRY.dx` preserves the declared imports for raw Wasm consumers.
Component checks and builds reuse the same adapted core module while the compiler and dX inputs remain unchanged.
Each invocation still resolves the target and validates the current WIT packages before publishing any output.
Inside `world`, use `(depend NAME)` for the `wit/` directory of a direct library dependency or `(depend (path "..."))` for an explicit directory.
The compiler resolves nicknames against the declaring library’s direct path and Git dependencies after reading all fields.
Each nickname selects `wit/` beside the dependency’s `lib.dx` regardless of its dX source root.
The same normalized directory cannot appear twice, including through a mix of names and paths.
For a [pinned Git library](dependencies.md), checking the manifest alone needs no lockfile.
Target resolution verifies the locked snapshot and names each WIT file with its digest.
The launcher copies only these files and checks the copies before giving them to wasm-tools.
An empty WIT inventory fails even if the cache contains extra files.
The [component checks](../../tests/commands/component.sh) revisit a transitive include after edits even on a core cache hit.

## Declaring WIT dependencies

Use a `wit` field in `lib.dx` when the package's root `wit/` refers to another library's WIT package.

```dx
(library "viewport"
  (wit (depend geometry))
  (depend geometry (path "../geometry"))
  (target widget (component "widget.dx") (world "example:viewport/widget@1.0.0")))
```

Each `(depend NAME)` inside `wit` names an existing direct path or Git dependency of that library.
Declare each nickname once.
Targets that select the library's root `wit/` inherit these edges, including when a target uses `(from NAME)` to select another library's root.
A target can still supply extra WIT directories in its world declaration.
Paths that do not select a library's root WIT directory use only the dependencies listed for that target.

The launcher stages the selected packages and follows their declared WIT edges transitively.
It stages a shared dependency once per build or index and reports conflicting definitions of the same WIT package.
Use a [workspace grant](dependencies.md#resolving-dependencies) to include editable libraries outside the current package and a verified lock to include Git snapshots.
Only the files listed in the lock can contribute WIT definitions from a pinned library.

## Indexing a WIT package

From a client, add `--dependency NICKNAME` after `--wit` to select a direct dependency by its local name.
The index, [API reports](#comparing-a-wit-world), `--export` and `--check-component` then use the dependency's targets, WIT packages and declared WIT dependencies.
The client's workspace and lock still apply.
To [review a proposed update](../guide/library.md#review-a-proposed-update), add `--candidate FILE` after the nickname.
The index, API reports, documented export and component check then use that [proposed lock](dependencies.md#preparing-a-candidate-lock) offline.
For a generated contract, `--export DEST --docs` reads the matching `wasm.dx` from the same resolved package, including a verified Git snapshot.
This does not expose that module to dX imports.
The command refuses requests to update a dependency's contract or adapters.

### Previewing a client's WIT dependencies

With dX v0.29.0 or later, use `dx deps --wit --candidate FILE --target NAME` to inspect the client's own world with a [proposed lock](dependencies.md#preparing-a-candidate-lock).
Use `-` for a lock on stdin.
The client can select its own WIT or use `(from NAME)` to select a dependency's WIT.
The proposal applies to every package reached through those declarations and the command leaves `dx.lock` untouched.
Omit `--target NAME` for the root package and its declared WIT dependencies.

With dX v0.33.0 or later, [a proposal directory](dependencies.md#checking-the-proposal-offline) can supply a different client manifest and lock.
For example, `dx deps --wit --candidate ../proposal --target preview --check-adapters view/logic --check-component client.wasm` can check a target declared only in the proposal.
The resolver and adapter generator use the same proposed declaration.
All source paths still start in the original project.
This also works with `--dependency NAME` to select a package by its proposed nickname.

With dX v0.35.0 or later, [build the proposed component](commands.md#building-a-caller-before-accepting-a-lock) with `dx build --candidate ../proposal --target preview -o proposed.wasm`.
Use `--module` before `--candidate` for the core of the same validated component.
Both forms leave the live component cache untouched.
If the proposed world needs new bindings, inspect the adapter declarations before building.

With dX v0.30.0 or later, the selectors `--dependency`, `--target` and `--candidate` can appear in any order after `--wit` and before the operation.
For example, add `--candidate proposed.lock` to `dx deps --wit --dependency shipping --target carrier` before `--check-component provider.wasm`.
Use each selector at most once.

Use the index, `--api` or `--compare-api FILE` to [compare signatures](../guide/library.md#review-a-proposed-update).
On a named target, use `--check-component FILE` to test an existing component and `--check-adapters MODULE` to check the generated dX files.
With dX v0.32.0 or later, combine the checks in either order to use one staged package and read the proposed lock once.
For example, `dx deps --wit --candidate proposed.lock --target check --check-adapters logic --check-component client.wasm basket` verifies the [basket](../guide/shared-types.md#review-a-change-to-the-price).
dX checks the generated files first and stops on stale bindings.
This combination applies to the client's own target and never writes adapters.
Preview the source with `--type-declarations`, `--import-declarations`, `--export-adapters MODULE` or `--export-stubs`.
For a [generated provider](#generating-wit-from-dx), dX v0.34.0 or later also accepts `--print-contract`, `--print-contract --docs`, `--check-contract` and `--check-contract --adapters`.
[Accept the lock](dependencies.md#preparing-a-candidate-lock) before writing adapters or a new contract.

With dX v0.32.0 or later, [export the proposed package](#exporting-a-wit-package) to a new directory for another tool.
For example, `dx deps --wit --candidate proposed.lock --export preview app` copies the root WIT and its declared dependencies.
Add `--target viewer` before `--export` to use that world's package instead.
A target with `(from rules)` selects the package supplied by `rules`.
For a local generated world, add `--docs` after the directory name to check the local `wasm.dx` and include its summaries.
The exported dependencies still come from the verified proposal.
The [offline check](../../tests/commands/component-review.sh) compares the exported files before and after acceptance.

The [WIT index](../../.claude/skills/dx/references/commands/dependencies.md#wit-package-index) reads regular `.wit` files in `DIR/wit/` with `dx deps --wit [DIR]`.
For a directory with a library declaration, it also stages the root package's declared WIT dependencies.
With `--target NAME`, it uses the selected world’s package and declared dependencies, including pinned snapshots.
Both forms stage the WIT files once and invoke wasm-tools on that copy without compiling the guest or executing package code.
The [index reader](../../tools/wit.dx) matches the exact package name in the canonical WIT header against the resolution graph.
It follows only that package’s named interface and world maps and checks each member’s owner and spelling.
The package must have a [versioned identifier](../../std/wit-id.dx).
A package with no named interfaces or worlds has two empty lists.
The target form additionally requires the selected world to occur in the root list.

Repeat [`--provider FILE`](providers.md#checking-a-provider) to check complete implementations against the indexed interfaces.

## Comparing a WIT package

Use `dx deps --wit --api [DIR]` to review the public interfaces and worlds of the root WIT package.
The package can span multiple files and have no worlds or component targets.
For example, a library may publish a set of records or a native host interface.

```sh
dx deps --json --wit --dependency catalog --api client > catalog.json
dx deps --wit --dependency catalog --candidate proposed.lock --compare-api catalog.json client
```

The commands resolve the root's [declared dependencies](#declaring-wit-dependencies).
When a target supplies extra WIT paths, select that [world](#comparing-a-wit-world) to include its paths.
Use the same scope for both commands.
A package comparison rejects a world report and a world comparison rejects a package report.

The `dx-wit-package-api-v1` report stores the versioned `package` and two objects keyed by versioned names.

- `interfaces` contains each root interface's `types` and `functions` once, even if no world mentions it.
- `worlds` contains each world's `imports` and `exports`.
  A `null` value refers to a definition in `interfaces`.
  Other entries contain the types and functions of inline or external interfaces or of the world's own `$root` declarations.

The comparison prints `(wit-package-api-changes)` when the reports agree.
With `--json`, `dx-wit-package-api-changes-v1` gives the package names `before` and `after` and sorted lists of changes in `interfaces` and `worlds`.
Each changed world has a `name`, a `status` and separate lists of changed `imports` and `exports`.
A change to a shared interface appears once under `interfaces`.
Moving its name from imports to exports appears under the affected world.
The [library guide](../guide/library.md#expose-the-operation-to-wasm) shows how the two views catch different changes.

## Comparing a WIT world

Use `--api` after `--target NAME` to list the imports, exports and public types of the selected world.
Add `--json` before `--wit` to save this report for a later comparison.
You can review a different checkout, another implementation or a [proposed lock](../guide/library.md#review-a-proposed-update).

For example, the calibration scene and Dusk Ferry in the compiler checkout implement the same world.

```sh
dx deps --workspace . --json --wit --target calibration --api support/vendor/frame > frame.json
dx deps --workspace . --wit --target dusk --compare-api frame.json examples/dusk
```

The second command prints `(wit-api-changes)`.
The report ignores documentation, declaration order, internal graph indices and edits confined to another world.
It preserves the order of parameters, record fields, variant cases, flags and tuple elements.
An interface with no functions still contributes its name and public types.
For example, changing a field of an exported record from `u32` to `string` changes the report even if no function uses the record.

The `dx-wit-api-v1` JSON report records the versioned `world` and separate `imports` and `exports` objects.
Each side maps an interface name to its `types` and `functions` by name.
Inline interfaces use the name from the world and declarations directly in the world use `$root`.
The [reader](../../tools/wit.dx) lists a type definition once and references it by name in other signatures.
A reference to another interface includes the interface name and a `#` before the type name.

Give `--compare-api FILE` a saved JSON report in a readable regular file relative to the calling directory.
A symbolic link, invalid report or duplicate key stops the comparison.
For both saved report formats, JSON object order and spacing can change.
Unknown fields, malformed member names and dangling local references fail before the command prints any comparison.
Add `--json` to get a `dx-wit-api-changes-v1` report.

| Field | Meaning |
| --- | --- |
| `before` and `after` | Previous and current world names including versions. |
| `imports` and `exports` | Changed interfaces in name order, each with a `name`, `status`, `types` and `functions`. |
| `status` | `added`, `removed` or `changed`, including additions or removals of empty interfaces. |
| `types` and `functions` | Changed names and their signatures `before` and `after`, with `null` on the missing side. |

Both commands read the staged WIT without executing the implementation.
They report differences without deciding whether a client can use the new component.
[Check the actual component](#checking-a-replacement-component) against the required world and exercise the client.
For the library's dX exports use the separate [source comparison](dependencies.md#comparing-public-dx-declarations).

## Exporting a WIT package

Run `dx deps --wit [--target NAME] --export DEST [DIR]` to give another tool the WIT package selected by the [index](#indexing-a-wit-package).
The command validates the package and the selected world without compiling or running the implementation.
It copies the checked files into a new directory and prints nothing on success.

For example, from the root of [dialect-x/app](https://github.com/dialect-x/app), export the [WASI 0.3 line counter](https://github.com/dialect-x/app/blob/main/app/line-count-p3/lib.dx) with its CLI and filesystem dependencies.

```sh
dx deps --workspace . --wit --target command --export counter-wit app/line-count-p3
wasm-tools component wit counter-wit
```

The root contains the original `.wit` files, including comments, generation markers and any other worlds in the same package.
The declared dependencies go under `deps/0`, `deps/1` and so on in resolution order.
Only the staged WIT files travel.
A receiver can [generate bindings in another language](../guide/library.md#try-an-implementation-in-c) with just this directory and the world name.
Keep the original dX dependencies for a dX project because dX resolves imported packages through `lib.dx`.

Use an existing parent directory and a new name outside the input WIT directories and the project's dependency cache.
Relative destinations start at the caller’s working directory.
A failed check leaves the destination absent and an existing path stays untouched.
For a locked Git package, the export uses the verified snapshots even if the original checkout is unavailable.

The plain export copies the WIT on disk.
For a generated package run [`--check-contract`](#generating-wit-from-dx) first to compare it with `wasm.dx`.

To share [declaration summaries](#sharing-wit-with-an-implementer) with the package, use `dx deps --wit --target NAME --export DEST --docs [DIR]`.
This requires a generated contract in the library’s own `wit/` directory.
It checks the selected file byte for byte against `wasm.dx` before adding summaries to the exported copy and removing its generation marker.
Sibling files and dependencies retain their original bytes.
A missing or stale contract leaves the destination absent.
Use [`--print-contract --docs`](#sharing-wit-with-an-implementer) to share a single generated world with summaries.

## Checking a replacement component

Run `dx deps --wit --target NAME --check-component FILE [DIR]` to check a built component against the target's WIT world.
For example, [try two implementations](../guide/library.md#try-both-implementations) of the same bounds check.
Use the same command for a component built in another language.

The launcher resolves `FILE` from the caller's working directory.
It accepts a readable regular file and rejects a symbolic link.
It resolves the world and its declared dependencies from `DIR` as for the [WIT index](#indexing-a-wit-package), including workspace grants and locked Git packages.
It verifies that the selected world belongs to the root package and passes the staged WIT and candidate bytes to `wasm-tools component targets`.
The check uses the WIT on disk without regenerating bindings, compiling the project's dX sources or running the candidate.
It writes nothing to standard output on success and reports a mismatch on standard error.

The component must provide the required exports and can offer more.
It may use fewer imports than the world allows.
An additional required import, a missing export or an incompatible type fails the check.
A function that returns `s32` cannot replace one that returns `bool` even though both results use a core `i32`.
Run the same behavioral tests against both implementations after checking the types.

## Linking component files

Use `dx compose` when you already have a client and its provider binaries.
The [library walkthrough](../guide/library.md#try-both-implementations) links the same client with two implementations.

```sh
dx compose client.wasm --with limits.wasm -o linked.wasm
dx compose client.wasm --with other.wasm -o alternate.wasm
```

Repeat `--with FILE` to supply several components, including providers of other providers.
Each import must match a single exported function or interface by exact name and kind, including the version in an interface name.
The [writer](../../tools/component-compose.dx) binds imported type aliases to the selected interfaces.
It instantiates providers in dependency order and shares one instance across all exports of a provider.
A provider can have unused exports.
An unused provider file, a cycle, conflicting matches or an unresolved import fails the command.
The linked component exposes the client's exports and has no remaining imports.

Supply readable regular files without symbolic links.
The command reads the files into a temporary directory and uses `wasm-tools` to inspect the WIT and validate the assembled binary.
It runs no component code and uses no project, registry or network access.
The output must be separate from the inputs.
Validation finishes before the command replaces the destination or writes bytes to standard output with `-o -`.
A failed link leaves an existing output file in place.

To enforce a project's provider selection, grants and pinned build identities, use [`dx build --compose-providers`](providers.md#composing-a-guest).
That route also supports a [recorded composition plan](providers.md#verifying-a-recorded-composition-plan).

## Generating WIT from dX

Use this route when a dX project owns the component contract.
Follow [one library with two public interfaces](../guide/library.md) for an executable example.
A source library can use `(expose ...)` without offering a component.
A component target needs a WIT world whether its contract is generated or handwritten.

Set the target entry to a generated module such as `adapter.dx` and select a versioned world in the library's own `wit/` directory.
Put `wasm.dx` beside that entry and use the [implementation names](#generating-export-adapters) expected by the binding generator.
Each public `fn` in this module declares one component function.
Each public `struct` declares a [record](#generating-records) in a named interface.
Each public `enum` declares an [enum or variant](#generating-enums-and-variants) in a named interface.
Use `export/type` to [name a portable value](#generating-type-aliases) or [select a declaration](#selecting-a-type-from-another-module) from another local module.
Use `INTERFACE--NAME` to group functions in a named interface or `root--NAME` to export a world-level function.
Other dX modules contribute only the explicitly selected types.
Private helpers and tests stay outside the WIT contract.
The [generator](../../tools/wit-contract.dx) sorts groups and members so a source reordering preserves the generated bytes.

```sh
dx deps --wit --target provider --print-contract
dx deps --wit --target provider --write-contract
dx deps --wit --target provider --write-adapters wasm
```

Each command accepts a final library directory and supports `--workspace DIR` before `--wit`.
Preview and write read the signatures without executing package code.
They stage the proposed file with all sibling WIT files and the target's declared dependencies.
They check the package with wasm-tools and verify that dX can generate bindings for the selected world.
Only `--write-contract` changes WIT files.
It creates the directory when needed, prints the path of a changed file and leaves an identical file untouched.
It refuses to replace a symlink or a file without the generated marker.

With dX v0.34.0 or later, add `--adapters` to write or check the WIT and all required adapter modules together.

```sh
dx deps --wit --target provider --write-contract --adapters
dx deps --wit --target provider --check-contract --adapters
```

The command finds `wasm.dx` beside the target entry, including under a nested source directory.
It reads the selected declarations once for the contract and the constructor names in the bindings.
It checks every destination before replacing any file, so a handwritten adapter protects the WIT and a handwritten WIT file protects the adapters.
The writer prints the changed paths in order, starting with the contract when it changed.
It stages each replacement beside its destination.
Pause other writers during generation because the command replaces each file separately.
The check leaves project files untouched and also works with a [proposed manifest or lock](#previewing-a-clients-wit-dependencies).

The marker follows the package declaration so each generated file can declare the package without adding package documentation.
The v0.24.0 generator wrote its marker on the first line.
An ordinary check or build accepts that placement when the rest of the contract still matches exactly.
The explicit `--check-contract` command compares the current generator's output byte for byte.
Run `--write-contract` once with the new tools to refresh the marker before committing the updated file.

### Sharing WIT with an implementer

With dX v0.26.0 or later, add `--docs` to `--print-contract` to publish the selected world with a summary above each documented declaration.
For [the Limits example](../guide/library.md#replace-the-implementation), run this command from the directory that contains `limits`.

```sh
(set -C && dx deps --wit --target provider --print-contract --docs limits > bounds.wit)
```

The result contains the selected world's interface declarations and root functions.
It omits the local generation marker, so `--write-contract` will treat a copy placed in another project as handwritten WIT.
The command checks the same package and bindings as the normal preview and leaves the project's generated file unchanged.
Keep using `--check-contract` to verify the local file byte for byte.

The [summary reader](../../tools/wit-doc.dx) takes the first line of the [documentation comment](../../.claude/skills/dx/references/language/syntax.md#documentation-comments) or a short comment after the declaration.
It skips lines starting with a documentation tag or a code fence.
The implementation, private helpers and longer remarks stay in dX.
Review the summaries before distribution and spell out choices that a signature cannot convey, such as whether a bound is inclusive.

### Several worlds in one library

When targets in `lib.dx` select one distinct world from the local `wit/` directory, the generator uses `wit/lib.wit`.
When they select several, it writes `wit/world-NAME.wit` for the selected world.
For example, a target named `server` that selects `example:app/send@1.0.0` writes `wit/world-send.wit`.
Commands, other directories and worlds supplied by dependencies do not affect the name.
Two targets selecting the same world share a contract.
All worlds in the directory must use the same package and version.

Give each generated world a separate entry directory with its own `wasm.dx` and bindings.
Generate the worlds in either order and keep handwritten worlds or shared definitions in sibling files.
If you add a second local world, move the original generated `wit/lib.wit` to `wit/world-NAME.wit` for its existing world before regenerating.
When returning to one local world, move that world's generated file back to `wit/lib.wit`.
Leave handwritten files in place and resolve any name collision before generating.
When changing the package version, move the generated files out of `wit/`, update the manifest and handwritten declarations together and regenerate each world.
The generator never renames or deletes sibling files.
To use a separately maintained contract or a world from a dependency, start with the [binding generator](#generating-all-adapter-modules).

### Portable signatures

Use explicit parameter names and types.
The default mapping uses signed integers and reserves the spelling of each standard type for its standard module.
An import alias such as `(import std/array :as items)` gives `(items/T i32/T)` the same WIT type as `(array/T i32/T)`.
A module with the same last path segment, such as `model/array`, cannot supply a portable type.

| dX signature | WIT |
| --- | --- |
| `i32/T`, `i64/T` | `s32`, `s64` |
| `bool/T`, `f32/T`, `f64/T` | `bool`, `f32`, `f64` |
| `text/T`, `byte-array/T` | `string`, `list<u8>` |
| `(array/T A)`, `(option/T A)` | `list<A>`, `option<A>` |
| `(pair/T A B)`, `(result/T A B)` | `tuple<A, B>`, `result<A, B>` |
| `(result/T A unit/T)` | `result<A>` |
| `(result/T unit/T B)` | `result<_, B>` |
| `(result/T unit/T unit/T)` | `result` |
| `unit/T` as the return type | No result |

A result always distinguishes success from failure, even when neither carries a value.
Only a return type or a result payload can be `unit/T`.
The generator rejects a generic function, a default argument or an unsupported type at the source location.
Use handwritten WIT for imports, resources, unsigned integers and types from another package.
The binding generator supports [nominal types](#sharing-nominal-types-between-adapters) in those contracts.

Run `dx deps --wit --target provider --check-contract` to detect a missing or stale generated file without changing it.
Follow it with `dx deps --wit --target provider --check-adapters wasm` and `dx check --target provider` to check bindings and implementation bodies.
A component check or build also compares the signatures when it uses the adjacent `wasm.dx` and selects the world declared in the library's own generated file.
The check runs on cached builds and leaves any existing output intact on failure.
It ignores handwritten worlds in sibling files and bindings that use a different implementation.
To take over a generated contract by hand, remove the `// Generated by dX from wasm.dx.` marker and maintain the WIT types and exports yourself.

The [command test](../../tests/commands/component-contract.sh) swaps two implementations under one compiled client and checks that a different result type fails to link.

### Generating type aliases

With dX v0.34.0 or later, name a portable value with `export/type` in `wasm.dx`.
The following example names each stop once and uses it in a route and a function result.

```dx
(import std/array)
(import std/option)

; Returns the first stop when a route is nonempty.
(export/fn route--first [(path route--path)] (option/T types--stop)
  (array/maybe-get path 0))

; Lists stops in travel order.
(export/type route--path (array/T types--stop))

; Identifies a stop by its published number.
(export/type types--stop i64/T)

(test "an empty route has no first stop"
  (option/is-none (route--first (array/literal types--stop))))
```

The [generated contract](../../tests/commands/component-sharing.sh) keeps the names and the defining interface.

```wit
interface route {
  use types.{stop};
  first: func(path: path) -> option<stop>;
  type path = list<stop>;
}

interface types {
  type stop = s64;
}
```

A dX caller can still use an array of signed 64-bit numbers directly.
The WIT alias adds no wrapper to the value.
Use a non-generic alias with a single [portable type](#portable-signatures) as its target.
The target can name a public record declared later in the file.
Use the alias inside a named interface because functions at the root cannot refer to interface types.

### Selecting a type from another module

An explicit alias in `wasm.dx` can [reuse a public record](../guide/library.md#pass-an-existing-dx-record-to-wasm) from another module in the same library.
For example, `(export/type bounds--range span/Range)` selects the public `Range` from `(import span)`.
WIT gets a record named `range` in `bounds`.
The provider uses the original dX type and a separate client can generate its own bindings from WIT.
The documentation export uses the summary on the alias.

The [source reader](../../compiler/contract-source.dx) resolves module paths from the library's declared source directory.
Use a direct module import, optionally with `:as`, and give each selected declaration one name in `wasm.dx`.
The module can be internal to the package.
Its selected type must be public within the module, non-generic and transparent.
The usual [field](#generating-records), [case](#generating-enums-and-variants) and [alias](#generating-type-aliases) rules apply.
Private declarations and opaque representations cannot cross this boundary.

Select each referenced declaration explicitly too.
For example, if a selected `Box` contains two `Point` fields, give `Point` a name of its own in `wasm.dx`.
References inside `Box` use the imports of the module declaring `Box`.
A reference to a type in another interface adds a [WIT use declaration](#sharing-a-type-between-generated-interfaces).
An [executable example](../../tests/commands/component-model.sh) changes just one import between two records with identical fields and checks that the WIT names the new owner.

After editing the original type, run `--check-contract` even if `wasm.dx` is unchanged.
A build checks the selected declarations again before publishing the component.
For a [locked package](../guide/library.md#try-a-locked-copy), an export with `--docs` reads those declarations from the same verified snapshot as the rest of the package.

### Generating records

Use a public struct in `wasm.dx` to declare a record in a named WIT interface.
For example, a library can keep its richer dX interval type in `span.dx` and choose these two fields for the component.

```dx
; Holds the two endpoints of an interval.
(export/struct bounds--range [(lower i32/T) (upper i32/T)])

; Shifts both endpoints by the same amount.
(export/fn bounds--move [(value bounds--range) (by i32/T)] bounds--range
  (new bounds--range (+ (get value lower) by) (+ (get value upper) by)))
```

The generated interface contains both declarations.

```wit
interface bounds {
  move: func(value: range, by: s32) -> range;
  record range { lower: s32, upper: s32 }
}
```

Write at least one field and give each immutable field a name and a [portable type](#portable-signatures).
The order of fields determines their layout.
Functions and records can refer to a record declared later, including through lists, options, tuples and results.
A derived dX trait adds no WIT member.
The world still needs at least one public function.

The generator rejects references to private or unselected records and references from `root--` functions.
It also rejects fields that differ only in letter case, such as `url` and `URL`, and a type that contains itself, even through a list or an option.
A [shared type](#sharing-a-type-between-generated-interfaces) can appear in several named interfaces in the same generated world.

Run `--write-contract` before `--write-adapters wasm` after changing a record.
For the checked generated world, `wit-type/record--range` aliases `wasm/bounds--range` so the adapter can call the implementation directly.
Declare the struct in `wasm.dx` without importing `wit-type` back into it.
With a different implementation module or a WIT package shared using `--export DEST --docs`, the generator creates independent [record types](#record-parameters).

The [record exchange example](../guide/record-exchange.md) builds one [client](../../examples/distance/logic.dx) and links it to [dX](../../examples/shapes/src/server/wasm.dx), [Rust](../../examples/rust-shapes/src/lib.rs) and [WebAssembly text](../../examples/shapes/other.wat) implementations.
The [command check](../../tests/commands/component-records.sh) exercises nested fields with different alignments across two calls.
Run `bash tests/commands/component-records.sh "$PWD/dx" --rust` to include the Rust provider.

### Sharing a type between generated interfaces

With dX v0.32.0 or later, give a record, enum or variant one owner in `wasm.dx`.
Refer to that declaration by its full dX name in the other interfaces.
The owner can contain just types.

```dx
; Stores the price in cents.
(export/struct types--price [(amount i64/T)])

; Returns the listed price.
(export/fn read--get [] types--price
  (new types--price (i64/literal "4294967338")))

; Reads a price without changing it.
(export/fn sale--price [(value types--price)] i64/T
  (get value amount))
```

The [generator](../../tools/wit-contract.dx) writes a WIT [`use` declaration](https://github.com/WebAssembly/component-model/blob/main/design/mvp/WIT.md#interfaces-worlds-and-use) in each interface that refers to the record.
Here `sale` already has a function named `price`, so its type needs a local alias.

```wit
interface read {
  use types.{price};
  get: func() -> price;
}

interface sale {
  use types.{price as types-price};
  price: func(value: types-price) -> s64;
}

interface types {
  record price { amount: s64 }
}
```

The world exports all three interfaces.
The [generated adapters](#sharing-nominal-types-between-adapters) use the same dX type for both functions.
Clients can pass the result of `read--get` to `sale--price` without rebuilding the record.

The generator reserves each local member and each unambiguous imported name.
When two owners supply the same name or a local member already has that name, the alias combines the owner and member with a hyphen.
It tries suffixes `-2`, `-3` and so on for remaining collisions, processing imports in owner and member order.
WIT names ignore letter case, so a function named `url` also collides with an imported type named `URL`.
The generator rejects two types in one interface whose names differ only in letter case because wasm-tools cannot build a component that uses both.
Repeated references to one type in the same interface use one declaration.

Keep the dependencies between interfaces acyclic.
If two interfaces need each other's types, move those types to a third interface and reference it from both.
The generator reports a cycle at the offending dX reference and leaves the previous contract intact.
A `root--` function cannot use a named interface type because a world-level `use` would add a host import.
Use handwritten WIT for that case.

Run [`dx example market demo`](../guide/shared-types.md) to compare the native dX interface with two interchangeable providers.
The [command check](../../tests/commands/component-sharing.sh) sends a price between interfaces and reads it again inside a variant on failure.
It also builds a fresh provider from [generated stubs](#starting-from-an-existing-wit-world) and checks that the original provider and the linked client have no imports.
With a Rust toolchain for `wasm32-unknown-unknown`, run `bash tests/commands/component-sharing.sh "$PWD/dx" --rust` from the checkout to test the same client against a [Rust implementation](../../examples/rust-market/src/lib.rs).

### Generating enums and variants

With dX v0.30.0 or later, declare a public `enum` in [`wasm.dx`](../../examples/shipping/wasm.dx) for a choice that crosses the component boundary.
Use `case-NAME` to spell each WIT case explicitly.
The [WIT client](#sharing-nominal-types-between-adapters) uses this form for its own constructors.

```dx
(import std/result)

; Chooses how a parcel travels.
(export/enum rate--service (case-ground) (case-priority) (case-pickup))

; Gives the reason why the requested service is unavailable.
(export/enum rate--problem (case-empty) (case-count i32/T))

; Selects pickup when a request fits in a single batch.
(export/fn rate--select [(pieces i32/T)] (result/T rate--service rate--problem)
  (if (<= pieces 0) (raise (variant _ case-empty))
    (if (> pieces 100) (raise (variant _ case-count pieces))
      (variant _ Ok (variant _ case-pickup)))))
```

Cases without payloads produce a WIT `enum`.
A payload on any case produces a `variant`, where each case carries zero or one value.

```wit
interface rate {
  enum service { ground, priority, pickup }
  select: func(pieces: s32) -> result<service, problem>;
  variant problem { empty, count(s32) }
}
```

With dX v0.34.0 or later, a provider can also use its existing ASCII PascalCase constructors.
This works for a declaration in `wasm.dx` and for an [enum selected from another module](#selecting-a-type-from-another-module).
For example, `Pixels`, `HTTPError` and `BadUTF8` become `pixels`, `http-error` and `bad-utf8`.
A capital starts a word after a lowercase letter or digit and the final capital in a run starts a word when followed by a lowercase letter.
Two constructors in one type must have distinct WIT names, so `HttpError` and `case-http-error` cannot appear together.

The provider adapter uses the original constructors of each type.
Changing `HTTPError` to `HttpError` leaves the WIT and the client unchanged.
Run `--check-adapters wasm` after the rename and regenerate the affected bindings with `--write-adapters wasm`.

Use a [record](#generating-records) or a pair when a case needs several fields.
[Share named types](#sharing-a-type-between-generated-interfaces) across interfaces by using their full dX names, including in a list, record, option or result.
Private types and generic enums cannot appear in the generated contract.
A native dX module exposed through `lib.dx` can still use its own names, methods and types.

Case order assigns the numeric values exchanged by the two components.
After a change, run `--write-contract` before `--write-adapters wasm`.
The provider uses aliases of the original declarations and needs no derived traits.
The [client](../../examples/checkout/report.dx) gets its own bindings from WIT.
Use `dx example shipping demo` to [run the same client with a native C provider](../guide/typed-errors.md#serve-the-same-client-from-c).
The [exchange check](../../tests/commands/component-choices.sh) calls both dX and [WebAssembly text](../../examples/shipping/other.wat) implementations and rejects a provider with two cases reversed.

## Generating all adapter modules

Follow the [WASI component guide](../guide/component.md) for a complete example.
Run `dx deps --wit --target NAME --write-adapters MODULE [DIR]` to write every generated module for a component target.
`MODULE` names the dX module that implements the exports relative to the library's source root.
For `src/server/wasm.dx` with `(source "src")`, pass `server/wasm`.
If the entry is `src/server/adapter.dx`, the printed and written bindings import shared types as `server/wit-type`.
Use `server/incoming` to call the generated imports from your implementation.

```sh
dx deps --wit --target guest --write-adapters logic
```

The command writes the target's entry file and places two modules beside it.
It writes `wit-type.dx` when the adapters need shared types and `incoming.dx` when the world imports functions.
It prints the path of each file it changes and leaves current files untouched.
The implementation and the entry must each occupy a different path from every other generated module.
A module in a different directory may share the same file name.

The v0.47.0 preview emits `_` for a result payload that takes no ABI slots and for the unused arguments of an asynchronous callback.
For example, a WASI command can select a status with `((Ok _) 0)` and `((Err _) 1)`.
These names affect [unread name warnings](bindings.md) in generated source.
The WIT contract and the callback's three integer parameters stay the same.
After upgrading from v0.46.0 or earlier, rerun `--write-adapters MODULE` on affected targets before using `--check-adapters MODULE`.
Use the [same generator version](#wasi-command) in development and CI because this check compares the generated text.

Before writing, the command checks every destination.
If one is a symbolic link or a file that dX did not generate, it reports the path and changes nothing.
Files generated for another world or version are replaced.
The command does not delete a module that the world no longer needs.

Use `--check-adapters MODULE` in the same position to verify checked-in files, for example in a test.
It reports each missing or outdated file, exits with status 1 and writes nothing.

The next sections describe the individual modules and the options that print them.

## Generating import declarations

Run `dx deps --wit --target NAME --import-declarations [DIR]` to print a dX module for the selected world's function imports.
The command reads the target contract and its WIT dependencies before the guest source is needed.

```sh
dx deps --wit --target guest --import-declarations > host-import.dx
```

Import the generated module from the guest.
Named and inline interfaces use `INTERFACE--FUNCTION` for local declarations and world-level imports use `root--FUNCTION`.
Collisions receive numeric suffixes in canonical module order, and each declaration keeps its exact core module and function name.
The generator follows scalar aliases through WIT dependencies.
Integers up to 32 bits and characters use `i32/T`, 64-bit integers use `i64/T` and floats and Boolean values use their corresponding dX types.
A function without a result uses `unit/T`.
An unsupported function or type fails the command before it writes declarations.

## Starting from an existing WIT world

Run `dx deps --wit --target NAME --export-stubs [DIR]` to print the functions a dX implementation needs to provide.
The command reads the selected world without requiring an entry or an implementation.
It prints source to stdout and leaves the library unchanged.
For a new implementation at the source root, start with an unused file name.

```sh
(set -C && dx deps --wit --target provider --export-stubs > wasm.dx)
dx deps --wit --target provider --write-adapters wasm
```

Replace each `(trap)` with the implementation and run `dx check --target provider`.
With dX v0.26.0 or later, the stubs use the [first line of WIT documentation](#sharing-wit-with-an-implementer) as the dX function summary when available.
Otherwise the comment identifies the original WIT export.
An exported function such as `read: func(value: option<u32>) -> u32` in the `store` interface starts as follows.

```lisp
(import std/option)

; Implements the WIT export `example:bridge/store@1.0.0#read`.
(export/fn store--read [(value (option/T i32/T))] i32/T
  (trap))
```

The functions use the same names and dX types as the [export adapters](#generating-export-adapters).
A WIT parameter that dX reads as a literal such as `true` becomes `argument-0` at position zero.
Imports have no stubs.
Use the [import bindings](#generating-import-declarations) to call them.
For each [resource the component implements](#exported-resources), define its state in `wit-state.dx` beside the entry.
The destructor takes that state while methods take the resource handle.

Keep the original WIT when implementing another project's interface.
For example, WIT `u32` and `s32` both use `i32/T`.
[Generating a new contract](#generating-wit-from-dx) from the dX signature would select `s32` and break a client expecting `u32`.

## Generating export adapters

Run `dx deps --wit --target NAME --export-adapters MODULE [DIR]` to print a component entry backed by an implementation module.
Use a dX module path for `MODULE`.
Set the component target's entry to the generated file.

```sh
dx deps --wit --target guest --export-adapters impl/logic > adapter.dx
```

Define public functions in `impl/logic.dx` using the same local naming rules as the [import generator](#generating-import-declarations).
For example, implement a world-level `answer` as `root--answer` and an interface's `read` function as `metrics--read` when the interface is named `metrics`.
The generated entry exports each function under its canonical Wasm name and checks that the implementation has the dX parameter and result types for the WIT contract.
It uses `export/values` for functions with no result.
The command reads the selected WIT contract before either source module is needed.

## Sharing nominal types between adapters

Generate the companion module when generated adapters use WIT records, tuples, variants, enums, flags, resources, strings, lists, streams or futures.

```sh
dx deps --wit --target guest --type-declarations > wit-type.dx
```

Both adapter generators import `wit-type.dx` for functions that use these types.
Import it in the implementation when defining or calling those functions.

The generator resolves names across the imports and exports of the selected world.
If two definitions of the same kind have the same name, both gain a numeric suffix based on their positions among that world's types.
For example, a [client](../../examples/distance/logic.dx) importing only `bounds` keeps `record--point` when another interface adds its own `point`.
A world using both records gets a distinct name for each.
Adding unrelated worlds leaves [the generated modules](../../tests/commands/component-records.sh) unchanged.
After upgrading from v0.28.0, regenerate adapters and check references to any names that previously depended on the whole package.

### Enums

For an independent client, a WIT enum named `state` becomes `wit-type/enum--state` and its `idle` case becomes `case-idle`.
A [generated provider](#generating-enums-and-variants) can use its own constructor names.
Aliases share the type of the original declaration.
The wrappers lower and lift ordinals in WIT case order and trap if a core caller or provider supplies an invalid ordinal.
Independent enum declarations derive `equal/Eq` and `hash/Hash`, so programs can compare cases with `equal/same` and use them as map keys.
When a world-level function uses an enum imported through `use`, [composition](providers.md#composing-a-guest) preserves the alias in the public signature.

### Flags

A WIT declaration `flags access { read, write, audit }` maps to the opaque flag set `wit-type/flags--access` and the individual flag type `wit-type/flag--access`.
Create sets with `empty--access` and `singleton--access`, combine them with `union--access` and test membership with `has--access`.

```lisp
(import wit-type)

(fn read-write [] wit-type/flags--access
  (wit-type/union--access
    (wit-type/singleton--access (variant _ flag-read))
    (wit-type/singleton--access (variant _ flag-write))))
```

The adapters transport one `i32` mask in WIT declaration order, beginning at bit zero.
The wrappers trap when a core value sets an undeclared bit and preserve bit 31 in a 32-flag declaration.
Use `bits--access` and `of-bits--access` when you need an explicit conversion to or from a mask.
Aliases share the original flag set type.

### Record parameters

If the WIT declaration is `record packet { sequence: u64, active: bool }`, a parameter of type `packet` uses `wit-type/record--packet` in dX.
Construct it with `(new wit-type/record--packet sequence active)` or use named fields.
Aliases share the dX type of the defining WIT record.

Record fields can use the supported scalars, enums, flags and other records.
The import wrapper passes every field in WIT declaration order and the export wrapper reconstructs the nested dX values in that order.
The adapters pass up to 16 flat parameter slots directly, counting fields in nested records and parameters outside records.
When the function exceeds that limit, they pass an address to a canonical aligned parameter block in linear memory.
The generated export entry provides `cabi_realloc` for that block and releases it after the core call receives its address, before invoking the dX implementation.
On the import side, the calling component owns the parameter block and any indirect return area for the duration of the call.

### Record results

Both adapters refer to the same dX record type.
A single flattened field travels directly, including when that field is nested inside another record.
An export with more than one flat result field writes each field at its canonical aligned offset in linear memory and returns the address.
The component calls the generated post-return hook after reading the result so the adapter can reuse its memory on the next call.
An indirect import instead passes a return area owned by the calling component and reads the fields from that area after the call.
The generated adapters share `wit-type/abi-memory` and keep indirect parameter and import result areas separate from an outstanding export result.
The generated export entry publishes this memory as `memory`, including when only its imports require it.
If you write the entry yourself and call an indirect import, import `wit-type` and add `(export "memory" (memory wit-type/abi-memory))`.
The record can contain supported scalars, enums, flags and nested records.

### Strings

A WIT `string` maps to `text/T` in generated import and export adapters.
Strings can appear on their own or as fields in records, including records passed through an indirect parameter block.
The export adapter decodes incoming UTF-8 and returns its own UTF-8 bytes in a canonical pointer and byte-length descriptor.
Exported result bytes remain available to the caller until canonical post-return.

The import adapter encodes its arguments in caller-owned memory and decodes the returned UTF-8 into dX text before returning to the implementation.
The generated component entry uses its canonical allocator for both incoming export arguments and results reaching it from imports.
Each import frame releases its temporary allocations after the call.
The adapters trap on invalid UTF-8 and on dX text that cannot be encoded as UTF-8.

Both adapters check the entire byte range before reading it, even for an empty string.
They copy ASCII directly into dX text and can decode just the suffix after a long ASCII prefix.
The resulting text owns its storage and preserves embedded zero bytes and a leading byte order mark.
See the [string benchmark](../../bench/workloads.md#wit-strings) to measure these paths.

### Lists

A WIT `list<u8>` maps to `byte-array/T` in generated import and export adapters.
Every other list maps to `array/T` of the dX type for its elements.
Elements can use any supported type, including strings, records, tuples, enums, flags, options, results, variants and other lists.
For example, `list<string>` becomes `(array/T text/T)` and `list<list<u8>>` becomes `(array/T byte-array/T)`.
Lists can appear on their own or inside other supported types.

A canonical descriptor holds a pointer and an element count, including zero for an empty list.
Elements use their canonical alignment and stride.
Adapters check the alignment, byte limit and memory range of each list before lifting it, including nested lists.
Lifted arrays own their contents, so subsequent calls and canonical post-return can reuse temporary memory without changing earlier arrays.

Scalar elements use `bool/T`, `f32/T`, `f64/T`, `i64/T` for 64-bit integers and `i32/T` for the remaining integers and Unicode scalar values.
Unsigned integers that fill the dX width preserve their bits.
Lists of characters trap on invalid Unicode scalar values, and lists of floating-point numbers use the canonical NaN representation.

### Resources

A WIT resource named `file` in an imported interface maps to the opaque type `wit-type/resource--file`.
Both `own<file>` and `borrow<file>` use this type, and each value records whether it owns its handle.
The import generator names the constructor `files--file--constructor` and names methods and static functions after their WIT member, such as `files--file--read`.
Methods take the resource as their first argument.

```lisp
(import incoming)
(import wit-type)

(fn first-id [] i32/T
  (let/* [
    (file (incoming/files--file--constructor 1))
    (id (incoming/files--file--id file))]
    (do
      (wit-type/drop--file file)
      id)))
```

Call `wit-type/drop--file` when you finish with an owned resource.
dX does not drop handles automatically.
Passing a resource to an `own` parameter or returning it from an export transfers the handle.
Every copy of the dX value refers to the same handle, so using any copy after a drop or transfer traps.

An exported function can lend a resource to dX through a `borrow` parameter, including inside a list or record.
The export adapter drops lent handles when the implementation returns, and later use of a saved value traps.
Dropping or transferring a lent handle also traps.

### Exported resources

To implement a resource, declare its dX state in `wit-state.dx` beside the generated `wit-type.dx`.
For example, when the entry is `src/engine/adapter.dx` under `(source "src")`, both the stubs and the generated types import `engine/wit-state`.
Use a struct with the resource's name, such as `file` for `resource file`.
The state module can import `wit-type` to hold other resources, since dX imports may be cyclic.

```lisp
; wit-state.dx
(export/struct file [(mut name text/T)])
```

Create a resource with `wit-type/new--file` and read its state with `wit-type/state--file`.
The implementation receives the resource as the first argument of each method.
It also provides a destructor that receives the state once, when the last owner drops the resource.

```lisp
(import wit-state)
(import wit-type)

(export/fn files--file--constructor [(name text/T)] wit-type/resource--file
  (wit-type/new--file (new wit-state/file name)))

(export/fn files--file--name [(self wit-type/resource--file)] text/T
  (get (wit-type/state--file self) name))

(export/fn files--file--destructor [(state wit-state/file)] unit/T
  ())
```

Drop any owned resources stored in the state from the destructor.
Ownership follows the same rules as for imported resources, so a borrowed `self` expires when the method returns.

### Interfaces on both sides of a world

A component can import and export the same interface, for example to add logging around another implementation.
Each side has its own resource type, so a handle from one side is not valid on the other.
The generated name of the exported type starts with `export--`.

| WIT type | Imported | Exported |
| --- | --- | --- |
| `resource file` | `resource--file` | `resource--export--file` |
| `record entry { item: file }` | `record--entry` | `record--export--entry` |
| `record label { text: string }` | `record--label` | `record--label` |

A record or variant has two versions only if it contains such a resource.
Other types are shared, so the component can pass their values through unchanged.
Functions exported directly by the world use the imported type.

Declare the state as `export--file` in `wit-state.dx` and keep the imported resource in it.

```lisp
(export/struct export--file [(mut inner (option/T wit-type/resource--file))])
```

To give an imported resource back to its owner, move it out of the state before dropping the exported resource.
Otherwise the destructor drops it.

### Asynchronous functions

A WIT `async func` has the same generated declaration as a synchronous function.
Call an import and wait for its result as usual, or return the result of an export directly.

```wit
interface wire {
  double: async func(values: list<u32>) -> list<u32>;
}
```

Each adapter waits inside the call, so a component runs one asynchronous call at a time.
While an import waits, the host can run other components but this one does not continue.

Only an asynchronous export can wait for an asynchronous import.
Wasmtime traps with `cannot block a synchronous task before returning` if a synchronous export calls one.
Declare each export that reaches an asynchronous import as `async func`.

A signature in a provider manifest starts with `async`, such as `async (values: list<u32>) -> list<u32>`.
A provider with a synchronous function does not satisfy an asynchronous contract, and the reverse is also an error.

### Continuing after an export returns

Pass an action to `wit-type/after-return` to run it once the caller has the result of the current asynchronous export.
This export returns a stream and then fills it.

```lisp
(export/fn wire--produce [(bytes byte-array/T)] wit-type/stream--u8
  (let [writer reader] (wit-type/create--stream--u8)
    (do
      (wit-type/after-return (lambda []
        (do
          (wit-type/write--stream--u8 writer bytes)
          (wit-type/close--stream--u8 writer))))
      reader)))
```

Several actions run in the order they were added.
An action can add more actions, and it can wait like the export itself.
Resources lent to the export are no longer available because its arguments are released first.
Other asynchronous calls to the component queue until all actions finish.
Calling `after-return` outside an asynchronous export traps.

### Starting a call without waiting

Add `--start` to the name of an asynchronous import to start it and continue.
It returns a `wit-type/call` with the type of the result, which `wit-type/await-call` waits for.

```lisp
(fn measured [(bytes byte-array/T)] i32/T
  (let/* [
    ([writer reader] (wit-type/create--stream--u8))
    (call (incoming/wire--measure--start reader))
    (_ (wit-type/write--stream--u8 writer bytes))
    (_ (wit-type/close--stream--u8 writer))]
    (wit-type/await-call call)))
```

Here `measure` reads the whole [stream](#byte-streams) before it returns, so waiting for it before writing would never finish.
You can start several calls and wait for them in any order.
Await each call once because its arguments and result stay in memory until then, and a second attempt traps.

A dX component runs one call at a time, so further calls to it queue until the current one returns.
Do not wait for a queued call while the current one still needs something from your component, such as the rest of a stream.

Text and lists in a result can arrive while the component is doing something else.
Their memory is reclaimed once every started call with such a result has been awaited, so avoid keeping one of these calls open throughout a long run of others.
Started calls need the same grants as ordinary ones.

### Waiting for any call

Use `wit-type/waitable` to put calls with different result types in the same array.
`wit-type/wait-any` waits until a call returns and gives its zero-based index.
It leaves the results available for `wit-type/await-call`.

```lisp
(fn first [(labels (wit-type/call (array/T text/T))) (count (wit-type/call i32/T))] i32/T
  (wit-type/wait-any (array/literal _ (wit-type/waitable labels) (wit-type/waitable count))))
```

Wait again on the same array to see the same available call until its result is read.
If several calls are already known to have returned, the first one in the array wins.
Repeating a call in the array also selects its first position.
`wait-any` traps for an empty array.
Remove the selected call before waiting for the rest and await every result exactly once.

Use `wit-type/poll-any` with the same array to check for a result without waiting.
It returns `Some` with the zero-based index of an available call or `None` if the array is empty or no call has returned.
A call that started but still needs input is pending.
Both operations trap if the array includes a call whose result has already been read.

Polling lets a component do other work before the next check.
When there is no work left, use `wait-any` so other components can run.

The [composition check](../../tests/fixtures/started-call/bridge.dx) starts one call on each of two providers.
Closing one input stream lets that provider return while the other still waits for data.
Calls to a single dX provider cannot run at the same time.

### Byte streams

A `stream<u8>` that a component receives has the dX type `wit-type/stream--u8`.
It arrives as a parameter of an export or as the result of an import, and it can be inside a record, variant, option, tuple or list.

| Function | Purpose |
| --- | --- |
| `(read--stream--u8 stream limit)` | Waits for the next bytes and returns at most `limit` of them, or `None` after the writer closes the stream |
| `(drop--stream--u8 stream)` | Releases the stream and tells the writer to stop |

```lisp
(fn total [(stream wit-type/stream--u8) (sum i32/T)] i32/T
  (match (wit-type/read--stream--u8 stream 65536)
    ((Some bytes) (total stream (+ sum (byte-array/length bytes))))
    (_ (do (wit-type/drop--stream--u8 stream) sum))))
```

Drop a stream after reading its end or when you no longer need the rest.
You can also pass it to an import or return it from an export, which gives it up even if part of it has been read.
A stream that has reached its end can only be dropped.
Using a released stream traps.

Only an [asynchronous export](#asynchronous-functions) can wait for bytes.
Other element types use [typed streams](#typed-streams).

A component can also create a stream and write to it.

| Function | Purpose |
| --- | --- |
| `(create--stream--u8)` | Returns a pair with a `wit-type/writer--stream--u8` and the stream to pass on |
| `(write--stream--u8 writer bytes)` | Waits until the reader accepts all the bytes, or returns `false` if it drops the stream first |
| `(close--stream--u8 writer)` | Tells the reader that no more bytes follow |

This program writes a line to standard output through WASI 0.3.
It passes the stream on before writing because each write waits for a reader.

```lisp
(export/fn run--run [] (result/T unit/T unit/T)
  (let/* [
    ([writer reader] (wit-type/create--stream--u8))
    (finished (incoming/stdout--write-via-stream reader))
    (line (try/result (utf8/encode "hello\n") :map-error (lambda [_] ())))
    (_ (wit-type/write--stream--u8 writer line))
    (_ (wit-type/close--stream--u8 writer))]
    (result/map-error (wit-type/await--future--result--unit--enum--error-code finished) (lambda [_] ()))))
```

This function returns a future before it reads to the end, so the component can call it and then write.
If a function reads the whole stream before it returns, [start the call without waiting](#starting-a-call-without-waiting).
An export that returns a stream has to [write to it after returning](#continuing-after-an-export-returns).

### Typed streams

For `stream<T>`, the generated reader and writer exchange batches with the same dX type as [`list<T>`](#lists).
A byte stream uses `byte-array/T` and all other supported streams use `array/T` of the element type.
For example, `stream<s16>` uses `array/T i32/T` and `stream<label>` for a record named `label` uses `array/T wit-type/record--label`.

```lisp
(fn sum [(data wit-type/stream--s16) (total i32/T)] i32/T
  (match (wit-type/read--stream--s16 data 64)
    ((Some items) (sum data (array/fold items total (lambda [n item] (+ n item)))))
    (_ (do (wit-type/drop--stream--s16 data) total))))
```

The limit counts elements and must be positive.
The fixed part of a read batch must fit in 268,435,455 bytes of canonical memory.
A read returns a nonempty batch or `None` at the end.
Each batch owns its text and nested arrays, so it remains valid after another read.
A write continues from the first unconsumed element after a partial transfer and returns `false` if the reader stops early.

Stream elements can use scalars, lists, records, tuples and tagged choices.
The generator rejects elements containing resources, futures or other streams.
Transferring handles for a whole batch would give up ownership of values that a reader might never accept.
The [provider](../../tests/fixtures/typed-stream/provider.dx) and [consumer](../../tests/fixtures/typed-stream/bridge.dx) exercise split writes, signed integers and records containing text and lists.

The [WASI 0.3 directory command](https://github.com/dialect-x/app/blob/main/app/list-directory-p3/main.dx) reads `stream<directory-entry>` in batches of up to 32 records.
Each record contains a name and a variant describing the file type.
The command waits for the completion future before sorting and displaying the names, so a failed read cannot print a partial listing.
The [application directory checks](https://github.com/dialect-x/app/blob/main/tests/directory.sh) compare the output with the standalone command on the same directory tree.

### Streams without a payload

A WIT `stream` with no element type counts events.
Use `wit-type/create--stream--unit` to obtain a writer and reader.
The endpoints follow the [same ownership rules](#byte-streams) as byte streams.

- `(wit-type/read--stream--unit reader limit)` returns `Some` with a positive number of events or `None` at the end.
  The limit must be between 1 and 268,435,455 inclusive because the canonical status uses 28 bits for the count.
- `(wit-type/write--stream--unit writer count)` accepts a nonnegative `i32/T` and splits a large write across transfers.
  It returns `false` if the reader closes early.
  A count of zero sends nothing and leaves the writer open.

Neither operation allocates space for individual events.
The [stream test](../../tests/fixtures/typed-stream/bridge.dx) transfers 268,435,465 events under a 128 KiB linear memory limit.

### Futures

A future that a component receives gives one value later.
Its dX type is named after the value, so `future<u32>` becomes `wit-type/future--u32` and a future without a value becomes `wit-type/future--unit`.
The value can have any type that the adapters support, including text, lists, records and resources.

| Function | Purpose |
| --- | --- |
| `(await--future--u32 future)` | Waits for the value, returns it and releases the future |
| `(drop--future--u32 future)` | Releases the future without reading its value |

You can also pass a future to an import or return it from an export.
Using a released future traps.
As with streams, only an [asynchronous export](#asynchronous-functions) can wait.

A component can also create a future and give it a value later.

| Function | Purpose |
| --- | --- |
| `(create--future--u32)` | Returns a pair with a `wit-type/writer--future--u32` and the future to pass on |
| `(write--future--u32 writer value)` | Waits until the reader takes the value, or returns `false` if it drops the future first |

Write each future once because the canonical ABI does not allow a writer to give up without a value.
Pass the future on before writing, and [start the call without waiting](#starting-a-call-without-waiting) if the function needs the value before it returns.
Resources in a value that nobody takes stay open until the component exits.

WASI 0.3 pairs a stream with a future that reports whether the transfer succeeded.
This program copies standard input to standard output and fails if either side does.

```lisp
(export/fn run--run [] (result/T unit/T unit/T)
  (let/* [
    ([stream finished] (incoming/stdin--read-via-stream))
    (written (incoming/stdout--write-via-stream stream))]
    (do
      (try/result (wit-type/await--future--result--unit--enum--error-code written) :map-error (lambda [_] ()))
      (result/map-error (wit-type/await--future--result--unit--enum--error-code finished) (lambda [_] ())))))
```

Wasmtime 48 needs `-S p3` to provide WASI 0.3.

### WASI command

The [WASI 0.2 line counter](https://github.com/dialect-x/app/blob/main/app/line-count/main.dx) uses generated adapters for streams, files and arguments.
Run this command with an installed `dx` at the root of [dialect-x/app](https://github.com/dialect-x/app) to regenerate its adapters after editing the world.

```sh
dx deps --workspace . --wit --target command --write-adapters main app/line-count
```

A stream opened from a file is a child of its descriptor, so drop the stream first.
A `last-operation-failed` error owns a resource, so drop it after reading its message.

The [WASI 0.3 line counter](https://github.com/dialect-x/app/blob/main/app/line-count-p3/main.dx) uses the same target under `app/line-count-p3`.
Run it with `wasmtime run -S p3`.
The asynchronous `open-at` returns a descriptor and `read-via-stream` pairs its byte stream with a completion future.
Drain the stream, drop it and check the future before reporting a count because a read can fail after delivering bytes.
For output, pass the stream to the host before writing and close the writer before waiting for completion.

Both commands use the [same counter](https://github.com/dialect-x/app/blob/main/app/line-counter/counter.dx) to count line feeds in raw bytes and visit all paths after a failure.
The [application check](https://github.com/dialect-x/app/blob/main/tests/line-count.sh) exercises both programs with the same files and standard input and compares the committed adapters with fresh output.
See the [size measurement](../../bench/size.md#generated-wasi-adapters) for the cost of the adapters.

### Chunked streams

WASI 0.2 limits a flushed write to 4,096 bytes and returns input in chunks of any size.
The [`stream/chunk`](https://github.com/dialect-x/app/blob/main/vendor/stream/chunk.dx) library handles both through functions that wrap the generated calls.

```lisp
(chunk/write-all bytes 4096 (lambda [part]
  (result/map-error (incoming/streams--output-stream--blocking-write-and-flush out part) stream-message)))
```

Use `chunk/fold` with a function that returns `None` once the stream closes.
The library contains no WASI types because each component generates its own.

### WASI HTTP service

The [echo service](https://github.com/dialect-x/app/blob/main/app/web-echo/main.dx) exports `wasi:http/incoming-handler` and runs under `wasmtime serve`.
Generate its adapters with `--target service` and `app/web-echo` in the same command.

WIT names can contain uppercase words, such as `DNS-error`, and the generated dX names keep them, as in `case-DNS-error`.
Declare every case of an imported variant because component types must match exactly.
Send the response with `response-outparam.set` before writing more body than the host can buffer.
Drop the body stream before calling `outgoing-body.finish`.
Drop an unfinished body after an error so that the client does not receive a complete response.

The [WASI 0.3 service](https://github.com/dialect-x/app/blob/main/app/web-echo-p3/main.dx) exports `wasi:http/handler`.
Build it with the same target in `app/web-echo-p3` and run it with `wasmtime serve -S p3`.
For `POST /echo`, pass the stream and trailers future from `request.consume-body` directly to `response.new`.
This lets the host stream the upload back while the component handles another request.
Copy the `Trailer` declarations into the response so the HTTP/1.1 host sends those fields to clients that accept trailers.
The handler signals successful handoff through the request completion future and drops the separate transmission future because it needs no delivery receipt.
For fixed replies, write the bytes, close the stream and finish the trailers future in `after-return`.

The [application check](https://github.com/dialect-x/app/blob/main/tests/web-echo.sh) exercises both services against the same routes, a one-megabyte echo and a request that ends early.
On WASI 0.3 it also checks that a client can read a chunk and get a separate greeting before sending the final trailer.

### WASI HTTP client

The [fetch command](https://github.com/dialect-x/app/blob/main/app/web-fetch/main.dx) sends a request through `wasi:http/outgoing-handler`.
The call returns a pending response, and `subscribe` returns a pollable that blocks until the response or an error is ready.
Drop the pollable before the pending response because it is a child resource.
The `get` result nests an option and two results, which the adapters map to `(option/T (result/T (result/T RESPONSE ERROR) unit/T))`.
The outer error means that the response was already taken and the inner error describes the failed request.

The [WASI 0.3 fetch command](https://github.com/dialect-x/app/blob/main/app/web-fetch-p3/main.dx) uses `wasi:http/client` and runs with `wasmtime run -S p3,http=y`.
Start the asynchronous send before writing the empty request trailers so the host can read them.
Pass the response stream to `stdout.write-via-stream` and check its completion future.
The separate trailers future reports HTTP errors such as a truncated response even when stdout accepted all available bytes.

The [application check](https://github.com/dialect-x/app/blob/main/tests/web-fetch.sh) exercises both clients with the same URLs, error statuses, chunked trailers, a truncated body and a refused connection.

### Options and results

WIT `option<T>` maps to `option/T`, and WIT `result<T, E>` maps to `result/T`.
A missing result payload uses `unit/T`.
The adapters accept supported payloads, including records, lists, strings and nested options and results.
For flat parameters, the discriminant is followed by the joined payload slots, with unused slots zeroed.
In memory, a one-byte discriminant precedes the aligned payload area.
Adapters trap on invalid discriminants and copy only the active payload.
The canonical post-return hook releases storage for indirect exported results.

### Tuples

A WIT tuple with two elements maps to `pair/T`.
Other sizes use a generic `wit-type/tuple--N` struct with fields `item-0`, `item-1` and so on.
For example, `tuple<u32, string, bool>` becomes `(wit-type/tuple--3 i32/T text/T bool/T)`.

```lisp
(import std/pair)
(import wit-type)

(fn flatten [(value (pair/T (wit-type/tuple--1 i32/T) bool/T))] (wit-type/tuple--3 i32/T bool/T text/T)
  (new wit-type/tuple--3 (get (get value first) item-0) (get value second) "ready"))
```

Tuples are structural, so aliases and separate declarations with the same element types share one dX type.
Elements can use any supported type, and their layout follows the rules for record fields in the same order.
[Composition](providers.md#composing-a-guest) preserves world-level aliases of tuples, options, results and lists, including the provider types they contain.

### Variants

A WIT declaration `variant event { idle, code(u32), message(string) }` becomes `wit-type/variant--event` with the constructors `case-idle`, `case-code` and `case-message`.
A case without a payload takes no argument.

```lisp
(import wit-type)

(fn describe [(value wit-type/variant--event)] text/T
  (match value
    ((case-idle) "idle")
    ((case-code code) (text/of code))
    ((case-message message) message)))
```

Payloads can use the same types as options and results, including tuples and other variants.
Aliases share the dX type of the defining WIT variant.
Variants share the flat and memory layout rules of options and results.
In memory, the discriminant takes one byte for up to 256 cases and two bytes for larger variants.
[Composition](providers.md#composing-a-guest) preserves a world-level alias of a variant, including the provider types named by its payloads.

## Component output directories

`dx build --target NAME --out-dir DIR` creates a directory for one named component build.
Use this option without `--module` or `-o`.
The launcher validates both outputs from the same build and publishes `DIR/artifacts.json` last by atomic rename.
The JSON object has three fields.

- `format` is `dx-artifacts-v1`.
- `component` holds the target, world, workspace-relative entry and imports from `dx deps --json --target NAME`.
- `files` lists objects with a `role` and a `path` relative to the inventory directory.

The `core` role identifies the adapted module and `component` identifies the encoded component.
Each file name contains its role and the lowercase SHA-256 digest of its bytes.
For side-by-side builds, choose one output directory per target and implementation.
For example, use `out/widget/x86_64-unknown-linux-gnu/debug/display-full/` and `out/widget/x86_64-unknown-linux-gnu/debug/display-half/` for two implementations built with the same toolchain.
The caller chooses these directories and the launcher writes the guest artifacts to the one supplied with `--out-dir`.
For package builds, reserve `out/<target>/<triple>/<profile>/<provider-id>/` for each implementation.
Use the provider ID even for two Rust implementations of the same interface.
The build driver should pass that directory to the selected builder and consume its inventory so a builder can return one or several Wasm files.
Run the planner with an explicit triple and profile.

```sh
dx deps --json --wit --target widget --plan-providers x86_64-unknown-linux-gnu release DIR
```

The planner discovers and validates the manifests under `DIR/host`.
It returns the target, triple and profile with one entry per provider in ID order.
Each entry has an `id`, a package-relative `directory` and a package-relative `inventory` path.
The triple names a build destination and the manifest platform describes a runtime.
The plan includes all discovered implementations so compatibility and selection can be checked separately.
Planning creates no directories and runs no builders.

Provider inventories use the existing `dx-artifacts-v1` format with a `provider` object in place of the `component` object.
The `provider` object has the planned `target`, `triple`, `profile` and `id`.
The `files` array can list one or more artifacts, including several Wasm files with the same role and distinct paths.
A role is a lowercase WIT identifier and a path is relative to the inventory directory.
Path components use lowercase ASCII letters, digits, periods, underscores and hyphens.
Empty components, `.`, `..`, duplicate paths, path prefixes occupied by a file and the reserved root `artifacts.json` are invalid.

```sh
dx deps --json --wit --target widget \
  --check-provider-artifacts x86_64-unknown-linux-gnu release display-full candidate.json DIR
```

The checker takes an explicit candidate file relative to the caller's directory and prints the validated JSON.
The inventory file's parent directory is the stage.
Keep the stage unchanged during the check.
Every listed path must name a readable regular file in the stage.
Symbolic links below the stage and references to the candidate inventory itself are rejected.
Files ending in `.wasm` must be valid binary WebAssembly modules or components.
The `core` and `component` roles require a core module and a component respectively.
Every Wasm component must export an instance for the exact versioned WIT interface advertised by the provider.
Its function names and signatures must match that interface.
An encoded WIT package describes types and cannot supply an instance.
Other files receive the regular-file and readability checks.
The command prints the inventory only after all checks pass.
## Planning a provider builder

Put `build.json` beside `host/<id>/provider.json` when an implementation has a package-provided build recipe.
Keep a provider's WIT contract and runtime platform in `provider.json`.
Each entry in `build.json` names one exact output triple.

```json
{
  "targets": [
    {
      "triple": "x86_64-unknown-linux-gnu",
      "program": "./build-provider.sh",
      "args": ["--features", "small runtime"]
    }
  ]
}
```

The program is a tool name on `PATH` such as `cargo` or `zig` or an explicit `./` path relative to the implementation directory.
The plan preserves each argument as one literal string, including empty strings and strings with spaces.
NUL characters are invalid and every triple in a declaration must be unique.

```sh
dx deps --json --wit --target widget \
  --plan-provider-build x86_64-unknown-linux-gnu release display-full DIR
```

The JSON plan contains the exact `target`, `triple`, `profile` and `id` with a package-relative `cwd` and the selected `program` and `args`.
The `stage-parent` names the parent for a private build stage and `stage-inventory` names the inventory file inside that stage.
The final published inventory path is `inventory`.
The command checks the WIT contract and reads only the selected implementation's build declaration.
Planning requires no installed builder and creates no directories.
Use separate declarations for two implementations even when they use the same tool and triple.

## Publishing a provider build

Run `dx build` in the package directory to publish files from a completed stage.

```sh
dx build --target widget --publish-provider x86_64-unknown-linux-gnu release display-full candidate.json
```

Keep the stage unchanged until the command returns.
Publication checks the selected implementation against the build target's WIT contract.
The launcher copies only listed files into a fresh `builds/<key>/` directory at the planned destination and verifies Wasm using those copies.
The published inventory prefixes each artifact path with that generation directory, preserving relative paths between the files.
The launcher replaces `artifacts.json` by atomic rename after all copies pass.
A failed check leaves the previous inventory available.
Readers that already opened that inventory can continue to use its files after a successful update.
If two publishers succeed concurrently, the inventory from the last rename is current.
The launcher retains all published generations.
Remove earlier generations only after their readers have finished.
## Running a provider builder

Run `dx build` in the package directory to build and publish one explicitly selected implementation.

```sh
dx build --target widget --build-provider x86_64-unknown-linux-gnu release display-full
```

Use this command for packages whose build code you trust.
The launcher runs the declared program in the implementation directory with its literal arguments and the caller's environment.
The builder receives EOF on standard input and its output streams go to the caller.
The program receives these additional environment variables.

| Variable | Value |
| --- | --- |
| `DX_PROVIDER_STAGE` | Absolute path to this invocation's private staging directory |
| `DX_PROVIDER_TARGET` | Named component target |
| `DX_PROVIDER_TRIPLE` | Exact build triple |
| `DX_PROVIDER_PROFILE` | Build profile |
| `DX_PROVIDER_ID` | Local provider implementation ID |

Write files under `DX_PROVIDER_STAGE` and include their relative paths in `DX_PROVIDER_STAGE/artifacts.json`.
A builder's nonzero exit status is returned to the caller.
If the builder succeeds, the launcher validates its inventory and copies and checks the staged files before switching the published inventory.
The launcher's temporary stage is removed when the command exits.
Concurrent invocations receive different stages.
A builder that uses a shared toolchain cache is responsible for managing that cache.

Read the inventory once and use its paths because the directory can also contain files from earlier builds.
An unchanged build reuses identical files and a failed build leaves the previous inventory usable.
The launcher retains earlier files for readers that opened the previous inventory.
Remove a dedicated build directory when its readers have finished to reclaim space.

## Named commands

The self-hosted compiler supports [named commands](../../.claude/skills/dx/references/commands/targets.md#named-commands) in the current directory's `lib.dx`.
Use `--target NAME` in place of the source file for one-shot checks, builds and runs.
With a single command, `dx check .`, `dx run .` and `dx build .` select it even if the same manifest declares component targets.
Use a directory to select the only command from its own `lib.dx`, such as `dx run hello Ada` after [creating a project](commands.md#creating-a-project).
Use `dx run --project DIR --target NAME` to select one of several commands in another project's `lib.dx`.
Place the compiler, workspace and runtime grants before `--project`.
The directory and target name are both required in this form.
Every subsequent argument belongs to the command, even if it looks like a launcher option.
The command inherits the caller's working directory, stdin and output streams and returns its own exit status.
Selecting a project grants no additional file or process access.

The launcher resolves the manifest on every invocation.
The selected project must be inside any explicit `--workspace`.
Relative workspace, grant and output paths still start at the caller's working directory.
The default build output stays beside the entry source.
A project without a command reports the missing target.
If more than one command is available, the diagnostic lists the names in declaration order and requires an explicit choice.
Selection errors leave existing output files intact.
The compiler resolves the name to a regular file relative to the manifest and the launcher resolves imports through the declaring library.
The file may be in a subdirectory and each path component must stay inside the package without following symlinks.
Keep loose scripts and direct file builds working.

The [examples](../../examples/README.md) include loose commands and the [standalone collection](https://github.com/dialect-x/app) contains a [named command](https://github.com/dialect-x/app/blob/main/app/outline/lib.dx) that imports a sibling package.
The self-hosted `dx deps` lists command targets in S-expression and JSON reports without reading editable command sources.
Each library owns its names and command paths are relative to the requested root.

The [motion example](../../wit/README.md#motion) wraps a core dX module in the `dx:motion/simulation@0.1.0` world with wasm-tools.
The standalone component test checks scalar results against the core module and rejects unknown worlds, incorrect versions and mismatched export signatures.

[Named components](../../.claude/skills/dx/references/commands/targets.md#named-components) select one world from a local or pinned WIT package.
The world defaults to the `wit/` directory beside the declaring `lib.dx`.
To select a different package, put `(from NAME)` or `(path "...")` immediately after the world identifier.
The first form selects the `wit/` package of a direct library dependency and the second resolves a directory relative to the manifest.
Use `(from NAME (path "..."))` to select another WIT directory inside a direct dependency.
Use `(depend NAME (path "..."))` for a supporting directory in the same dependency or another one.
A pinned package must declare these nondefault directories on its own targets so `dx fetch` can capture their files.
A named root uses the same resolution and snapshot checks as a named WIT dependency.
Additional packages cannot repeat the root directory.
The package directory can contain several WIT files, as in the [viewport example](../../tests/fixtures/component/viewport/wit).
List additional packages explicitly on the world, including transitive dependencies.
The self-hosted compiler resolves a typed target and reports the entry, world and package directories through `dx deps`.
The launcher snapshots regular WIT files inside the workspace, builds the current core module and validates the component with wasm-tools.

On Linux amd64, Linux ARM64 and Apple Silicon macOS the [component launcher](../../tools/component-command.sh) passes the compiler reply to a [dX decoder](../../tools/component-input.dx).
On macOS a checkout uses the current compiler for `dx deps --json --target NAME` and the seed for `dx deps --json --wit` by default.
With `wasm-tools` and either `sha256sum` or `shasum`, the launcher keeps the seed’s helper builds under `dx-seed-tools` in the cache so the two queries can reuse their own report readers.
It verifies the compiler, inputs and a private copy of the reader before each reuse.
The same launcher supports provider selection, composition plans, pinned providers and component bundles on all three platforms.
Bundle inspection and invocation use the same report reader as component targets.
An installed toolchain uses the readers supplied in its archive.
The decoder separates the host declarations and file digests from the adapted core bytes.
When a world has dependencies, it also checks the canonical root package so a qualified world name cannot select a dependency.
The launcher caches the decoded record under `dx-component-v1` using the compiler and decoder contents, workspace, declaring package, entry and installation path.
It rechecks the record digest, the source digests and any files that were absent during compilation before reuse.
The launcher verifies up to 64 regular files per checksum command and compares the results in input order.
For paths containing a backslash or line break, it sends the file contents through standard input to avoid differences in filename escaping.
A WIT edit needs no new core compilation but always goes through component encoding and validation.
The [report command](../../tools/component-report.dx) reads the declarations, explicit provider manifests and the public WIT graph of the encoded component.
After reading the manifests it joins the remaining lines with [text/join-iter](../../.claude/skills/dx/references/standard-library/text.md) to preserve blank lines in the WIT graph.
It shares [provider checks](../../tools/provider-report.dx) with the portable launcher.
Both installed launchers use the [component command](../../tools/component-command.sh) from the same archive.

For a component containing a compile-time expression, the native build host handles the compiler's scalar requests before returning the complete input report.
The launcher checks output aliases against both dX and WIT inputs and publishes by rename from the destination directory.
A failed check or compile-time trap leaves the previous artifact intact.
The [installed checks](../../tests/release-loop.sh) exercise both failures with Node blocked.

The `component-inputs` query emits standalone core signatures for Boolean imports and forwards marked exports through an adapter shared by aliases.
Typed dX references and ordinary core modules retain their original function identities.
Checks discard the bytes and builds publish only after validation.
Direct commands and plain modules remain independent of component tooling.

A [target dependency report](../../.claude/skills/dx/references/commands/dependencies.md#component-host-functions) checks the same core module and WIT packages.
While ordering the imports, the [emitter](../../compiler/emit.dx) marks each host function by declaration identity.
Two declarations with the same module and field can have different retention flags.
The [component import checks](../../tests/commands/component-imports.sh) exercise this distinction across two library edges and an edit.
They compare the dependency report and [core function imports](../../tests/fixtures/function-imports.dx) with the encoded component's WIT for each choice of patch versions.
Only retained declarations require runtime bindings.
Component encoding preserves each version exactly, even when the world declares a newer compatible patch release.
Before publishing, the launcher compares retained versioned imports with the interfaces in the final component.
A compatible substitute in the world produces a diagnostic at the original declaration.
This check does not restrict the WIT function types available to ordinary builds.
The report does not authorize any host operation.
Use [local host providers](providers.md) to compare the retained functions with a platform, ABI, runtime features and explicit grants.

The [viewport hosts](../../host/README.md#viewport) supply `dx:viewport/metrics@0.1.0` only with an explicit width grant.
The Linux host links the component while the browser adapter instantiates its core Wasm module directly.
The motion component still runs without any grants.
The [integer verifier](../../verify/arithmetic.md) sends one bounded expression per fixture through a [solver interface](../../wit/README.md#bit-vector-solver) and lifts model words from its reply.

The [label component](../../wit/README.md#label) accepts one or two UTF-8 strings through the canonical ABI.
The `measure`, `starts-with` and `initial` exports share a 64 KiB page and reject calls exceeding that combined input limit.
The `initial` export returns the first Unicode scalar as text and retains the page until the component runtime calls its post-return hook.
Both `measure` and `initial` use `utf8/scalar-count` to validate the complete buffer without constructing decoded text.
The `inspect` export accepts arbitrary bytes as `list<u8>` and returns a scalar count or the first malformed byte offset as `result<u32, u32>`.
An error result releases the page through the same post-return hook as a successful count.
The [dX test generator](../../tests/fixtures/label/check.dx) exercises raw core calls with a [memory probe](../../tests/fixtures/label/page.wast) to verify result bytes before and after rejected calls.
The [host test](../../tests/component-string.c) alternates all four exports on one instance and checks each allocation trap in a fresh store.

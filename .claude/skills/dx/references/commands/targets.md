# Running commands and components

[Documentation](../../../../../docs/index.md) · [Commands and scripts](../commands.md) · [Glossary](../../../../../docs/glossary.md)

When `dx help new` succeeds, use [`dx new NAME`](../../../../../docs/guide/cli.md#create-a-named-project) for a new command and `dx new --lib NAME` for a library.
Run `dx test` inside the resulting directory before editing.
Use `dx run . --help` for the command or `dx help --library .` for the public library.

With the self-hosted compiler, start an executable script with `#!/usr/bin/env dx` at byte zero.
Use LF, put the launcher on `PATH` and run `chmod +x FILE` once.
Run `./FILE` to pass the remaining arguments to the program or `dx run FILE` to run it without changing permissions.
An extensionless entry requires the shebang.
Imports still resolve to `.dx` files beside the script.
Use `dx run --read-dir DIR FILE` for explicit grants.
The reader skips the interpreter line without renumbering source positions.

Write a command as `(fn main [] unit/T ...)`.
Run it with `./dx run FILE [ARG ...]`.
The compiler exports a zero-argument, zero-result Wasm `_start` that calls main after module initialization.
Use [`(start initialize)`](../wasm-interop/globals.md#module-startup) to run a separate initializer once per instance before the host can call `_start`.
If the initializer traps, instantiation fails.
Command programs reserve the Wasm entry point and require a locally defined main.
Commands use [tree shaking](../language/control.md) by default.
A public dX function is available to dX importers.
To call it from the host, declare a Wasm export such as `(export "answer" answer)`.
The standalone builder accepts local functions, functions reached through an import alias and host imports.
Explicitly exporting a private function exposes it to the host while keeping it private to dX imports.
Command export names must be nonempty, unique and distinct from `_start`.
`./dx check FILE` validates a plain module even without a command entry point.
It permits `_start` and empty labels but rejects duplicates across export kinds.
To reuse a public function’s name as an explicit export, add `(module/exports explicit)` to disable implicit function exports.
Use [`export/values`](../wasm-interop/exports.md#native-results) for zero or multiple Wasm results with either compiler.
The compiler accepts `import/values` for host functions that return multiple values.
Use `(export "count" (global count))` to expose a local or imported global to the host.
Use `(export "handlers" (table callbacks))` and `(export "problem" (tag problem))` for local tables and exception tags.
The standalone builder accepts qualified names for both.
The compiler accepts host tables and exception tags through `import/table` and `import/tag`.
Re-exporting a host binding preserves its identity.
The default source checker recognizes a local zero-argument `main` returning `unit/T` as a script when checking export labels.

Import `std/cli` for `cli/args` (an array of text excluding the executable name), the four output functions and `cli/exit`.
Use `cli/print` or `cli/println` for stdout and `cli/eprint` or `cli/eprintln` for stderr.
Each accepts any value implementing `text/Display` and formats it once.
The line functions append one LF.
For example, `(cli/println 42)` writes the digits followed by a newline.
A normal return exits successfully.
Output uses synchronous WASI Preview 1 writes and retries short writes.
If `cli/print` or `cli/println` cannot finish writing, it reports `stdout error N` on stderr with the WASI error number and exits with status 1.
A failed diagnostic also exits with status 1 without attempting another report.
Use [a borrowed stdout writer](streams.md) with `cli/write-chunk` or `cli/write-line` to handle the error yourself.
WASI receives UTF-8 bytes in the library’s exported linear memory.
The runner forwards arguments and the three standard streams, with no directory preopens or inherited environment variables by default.
Command arguments must be valid UTF-8.

Portable commands using one-shot continuations require Wasmtime with `-W stack-switching=y`.
Plain `./dx run` enables it on Linux amd64.
The launcher omits it on ARM64 because Wasmtime 48 rejects the flag even for ordinary commands there.
Some Wasmtime versions cannot execute continuations that use GC allocation.
If Wasmtime reports this limitation, the standalone compiler can still validate a portable build with `wasm-tools` on the search path.
The embedded runner used by native builds and directory grants has no stack-switching runtime in the pinned SDK.

## Named commands

Declare `(target greet (command "hello.dx"))` inside the library form in `lib.dx`.
Use a unique symbol for the target and a regular `.dx` file relative to the manifest, such as `src/hello.dx`.
Imports resolve through the declaring library, including when the entry's directory contains its own manifest.
Every path component must stay inside the package and filesystem symlinks are rejected.
Targets require a self-hosted compiler with the `target` query.
Use [`dx help --targets [DIR]`](../../../../../docs/spec/documentation.md#project-targets) to list command and component targets without a build.
Add `--sexp` before `--targets` for machine-readable names, entry files, worlds and suggested workspaces.
In a checkout, use [`std/manifest`](../../../../../std/manifest.dx) to inspect a declaration without loading its files.
`manifest/read` returns both kinds of targets in their original order.
`manifest/entry-target` selects a name or the sole command with `.`.

Run these commands from the directory containing the manifest.

```sh
dx check --target greet
dx build --target greet -o greet.wasm
dx run --target greet "Hello!"
```

When the project declares exactly one command, `dx check .`, `dx build . -o greet.wasm` and `dx run . "Hello!"` select that command.
Component targets do not count toward the choice.
From a parent, use `dx check demo`, `dx run demo Ada` or `dx build demo -o demo.wasm` for the only command in `demo/lib.dx`.
To run one of several commands from another directory, use `dx run --project demo --target greet Ada`.
The entry imports from `demo` even when the caller has a target with the same name.
Use `dx run --workspace . --read-dir data --project demo --target report` to let a command read the caller's `data` directory.
The workspace limits source resolution and the directory grant controls runtime access.

Place compiler selection, workspace and host options before the project directory, `--project` or `--target`.
Arguments after the name go to the script for `run`.
Build options and default output names follow the resolved file.
Every invocation reads the manifest again.
On Linux amd64 and ARM64 the default launcher can reuse the compiled manifest reader across requests.
On Linux amd64 the [native build host](../../../../../docs/spec/launcher.md#library-commands) can also share verified builds between named and direct invocations of a sibling entry.
Use `dx run --allow-clock --target NAME` for a command that reads the monotonic clock.
Add `--source-map` before `--target` to locate traps.
Use direct file paths for `--stdio` sessions and `--module` builds.
Test named and direct invocations together with `tests/commands.sh --compiler "$(node tools/local-compiler.mjs)" deps`.

## Named components

A [component target](../../../../../tests/fixtures/component/motion/lib.dx) combines a package-relative source file with a versioned WIT world.
Run the [motion example](../../../../../wit/README.md#motion) with the self-hosted compiler and wasm-tools.
Select the workspace containing the application and its interface.
On Linux amd64, Linux ARM64 and Apple Silicon macOS, a checkout can check and build a component and run `dx deps --json --target NAME` with dX and wasm-tools without Node.
For components with `compile` in a checkout, install the [native build host on Linux amd64](../../../../../docs/guide/installation.md#native-sessions-on-linux-amd64).
Put the package’s `.wit` files in `wit/` beside `lib.dx` to select the world by name alone.

```lisp
(library "motion"
  (target motion (component "motion.dx")
    (world "dx:motion/simulation@0.1.0")))
```

To share a WIT package elsewhere in the workspace, give its directory relative to the manifest.

```lisp
(library "motion"
  (target motion (component "motion.dx")
    (world "dx:motion/simulation@0.1.0" (path "../../wit/motion/0.1.0"))))
```

Use lowercase identifiers with hyphen-separated words and an exact semantic version.
When a world imports compatible versions of the same interface, each retained import keeps its declared version.
If the world offers only a different version, update the WIT declaration or the dX import to agree exactly.
Each word starts with a letter and may contain digits.
Keep each package in regular `.wit` files in its own directory.
For a world that includes another package, declare it inside `world` with `(depend NAME)` or `(depend (path "..."))`.
Use `(from NAME (path "..."))` and `(depend NAME (path "..."))` to select a nondefault WIT directory inside a direct dependency.
A pinned dependency declares those directories on its own targets so fetch can capture them.
A nickname selects the `wit/` directory of a direct editable or pinned dependency.
For example, this declaration reads the preview world from `wit/` and its motion package from `../simulation/wit/`.

```lisp
(library "replay"
  (depend motion (path "../simulation"))
  (target preview (component "motion.dx")
    (world "dx:replay/preview@0.1.0"
      (depend motion))))
```

To use a pinned revision instead, change only the library dependency to `(depend motion (git "../simulation" "0123456789abcdef0123456789abcdef01234567"))` with the full commit ID.
Run [`dx fetch`](dependencies.md#fetching-pinned-git-libraries) and leave `(depend motion)` inside the world unchanged.
Subsequent checks and builds use only the WIT files in the verified snapshot and work offline.

If the dependency defines the entire world you want to implement, select it directly with `from`.
This target needs no local WIT file and works with either declaration of `motion` above.

```lisp
(target simulate (component "motion.dx")
  (world "dx:motion/simulation@0.1.0" (from motion)))
```

Use an explicit path for a directory that contains WIT alone.
Include transitive packages in the same list.
See the [shared world example](../../../../../wit/README.md#shared-worlds).
Symlinks, duplicate directories and implicit `deps` directories are rejected.
Commands and components share the same target names within a library.

`dx check --target NAME` validates the component in memory and leaves no output.
`dx build --target NAME` publishes `ENTRY.component.wasm` beside the source or writes to `-o FILE`.
`dx build --module --target NAME` publishes `ENTRY.core.wasm` or writes to `-o FILE` after the same WIT checks.
Use this core module with an adapter that implements the required imports and canonical ABI conventions.
Use `dx build --target NAME --out-dir DIR` to publish both files together.
Use `dx build --target NAME --build-provider TRIPLE PROFILE ID` to [run a declared builder](../../../../../docs/spec/components.md#running-a-provider-builder) and publish its output.
For a completed provider stage, see [publishing a provider build](../../../../../docs/spec/components.md#publishing-a-provider-build).
To [link local binaries](../../../../../docs/spec/components.md#linking-component-files), use `dx compose CLIENT.wasm --with PROVIDER.wasm -o OUTPUT` and repeat `--with` for transitive imports.
Use `dx build --target NAME --compose-providers PLATFORM TRIPLE PROFILE ... -o OUTPUT` to [compose the guest](../../../../../docs/spec/providers.md#composing-a-guest) with selected published components.
Use `--out-dir DIR` in place of `-o OUTPUT` to [publish the composed component and its verified plan](../../../../../docs/spec/providers.md#publishing-a-composed-bundle) together.
Use [`dx deps --bundle DIR --json`](../../../../../docs/spec/providers.md#inspecting-a-published-bundle) to verify both artifacts and read the stored plan.
Use `dx deps --bundle DIR --wit` to see the verified component's exports and add `--json` for the WIT graph.
Pass `--provider-dependency NAME --provider-target NAME TARGET` to compose with a dependency's published build.
Use [`dx build --publish-pinned-provider`](../../../../../docs/spec/providers.md#publishing-artifacts-for-a-pinned-dependency) to publish a stage for a verified Git pin from its consumer.
Use [`dx build --export-pinned-provider`](../../../../../docs/spec/providers.md#exporting-a-published-provider) to put the chosen build and its inventory in a new directory.
Append `--inventory-only` to check the files in place and send [just the inventory](../../../../../docs/guide/provider-builds.md) for review.
Before transferring files, [review the inventories](../../../../../docs/spec/providers.md#choosing-a-provider-build) with `dx deps --json --provider-variants NAME TARGET ID [--select TRIPLE PROFILE]... FILE ...`.
Repeat `--select` to require every build before transferring the first one.
On the receiving side, use [`dx build --import-pinned-provider`](../../../../../docs/spec/providers.md#importing-a-published-provider) with its reviewed inventory and the same target, triple, profile and ID.
Use `--verify-inventory REVIEWED` on the full export and import with separate copies of the selected inventory.
The sender checks for a changed publication before copying files and the recipient checks the delivery before installing anything.
[Compare the saved plans](../../../../../docs/spec/providers.md#comparing-composition-plans) with `dx deps --compare-plan BEFORE AFTER`.
Pass the reviewed receiving plan to `--verify-plan` when building or running, even when only local paths changed.
Use `dx run` with the same provider options and [`--invoke CALL`](../../../../../docs/spec/providers.md#running-a-composed-guest) to invoke an export without keeping the composed file.
Use [`dx run --bundle DIR --invoke CALL`](../../../../../docs/spec/providers.md#running-a-published-bundle) to run a published bundle without the original sources and provider builds.
For example, from `tests/fixtures/component/viewport` run `../../../../dx build --workspace ../../../.. --target widget --out-dir out/widget`.
Read [the inventory](../../../../../docs/spec/components.md#component-output-directories) at `out/widget/artifacts.json` to find the current files by role.
Give each target or host implementation its own directory when you want to keep several builds side by side.
Use [`dx deps --target NAME`](dependencies.md#component-host-functions) to trace host imports to their declarations.
These commands share the adapted core module while the compiler, workspace and dX inputs match.
Each invocation reads all declared WIT packages, embeds the selected world and validates the result before publication.
A failed build preserves an existing output.
Use a component host to invoke the result.
Component targets support one-shot Wasm output without source maps.
Use `bool/T` directly for WIT `bool` parameters and results.
Use `export/values` for a function with no WIT result.
An ordinary `dx build --module ENTRY.dx` retains dX callback markers that the component target adapts at the boundary.

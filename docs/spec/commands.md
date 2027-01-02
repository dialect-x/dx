# Command entry points, builds and imports

[Specification](../../spec.md) · [Bootstrap and distribution](index.md#bootstrap-and-distribution) · [Glossary](../glossary.md)

Standalone commands export a generated `_start` wrapper and honor explicit function exports such as `(export "answer" answer)`.
Multiple host names for one function share its Wasm index.
Both checkers validate explicit exports even without a `main` function.
Export labels share a namespace across functions, memories, globals, tables and tags.
The standalone compiler locates a duplicate explicit export at its quoted label and an unknown target at its written name.
Malformed targets point to the target form and malformed declarations point to the opening parenthesis.
A plain module check includes generated test names and implicitly exported functions in that namespace.
Use `(module/exports explicit)` to suppress implicit function exports.
In plain modules explicit exports retain their declaration order across functions, tables, memories, globals and tags.
Command builds instead reserve `_start` and reject empty export labels.

A standalone module can declare one `(start initialize)` across the local import graph.
Instantiation prepares literal globals and initializes local text cells before calling the start function.
Calling `_start` runs `main` without repeating module initialization.

The standalone compiler reads local imports and standard library sources through separate WASI directory grants.

Standalone runs and builds without source maps share compiled commands in `_build/dx-standalone-v2/`.
The `build-inputs` query returns the executable and the hashes of the source snapshots checked in that compilation.
The launcher verifies the compiler bytes, workspace, command record and every input before reuse.
Library inputs include manifests, the presence and contents of the lockfile and every verified file in pinned dependencies.
Standalone search, selection, bracket repair, source mapping and Wasm inspection reuse compiled tools in `_build/dx-modules-v2/`.
The `emit-inputs` and `module-inputs` queries report the same source hashes for named exports and declared module exports respectively.
The cache distinguishes export order and never stores the files being inspected as tool inputs.
The ordinary `build`, `emit` and `module` queries still emit raw Wasm.
The launcher inspects the emitted imports before choosing a runtime and applies the script’s own grants.

The Linux launcher can record a successful loose-file check in `_build/dx-check-v1/`.
It binds the check to the installation’s standard directory even when the entry has no standard imports.
A hit still verifies the compiler and every input against the recorded hashes.
Compilers without `check-inputs` always perform a fresh check.

For a loose script that needs only WASI Preview 1 functions, the Linux launcher can store a validated command in `_build/dx-run-v1/`.
On Linux amd64 a script that also reads the monotonic clock uses `_build/dx-clock-v1/` and needs `--allow-clock` on every run.
A loose script that adds only [process imports](../../.claude/skills/dx/references/commands/processes.md#capturing-stdout-and-stderr) to WASI uses `_build/dx-process-v1/` and checks the exact executable grant at each call.
A command that uses both process and clock imports has its own `_build/dx-clock-process-v1/` record and checks both grants independently.
A command that uses `dx_tcp_v1` adds `tcp` after any clock and process names in the cache tag.
For example, `dx-tcp-v1` stores a loopback client and `dx-clock-process-tcp-v1` stores one that also uses the clock and child processes.
Port numbers belong to the invocation and never enter these records.
A plain Wasm build can reuse the same validated command as a run.
Loose module builds use a separate `_build/dx-module-v1/` record.
Each build verifies a private copy before writing the requested output.
The index binds the Wasm bytes to the ordered paths and SHA-256 digests of the compiler, entry and imported sources.
With a checkout build the index covers the seed and the compiler’s source graph as well.
Each run verifies a private copy against the index and applies the current environment and directory grants.
After an edit the launcher can ask the dX compiler to return a rebuilt command or module and the digests of the sources it read.
It checks the matching command or module header, validates the private binary with `wasm-tools` and verifies its digest before publishing the binary and its input record.
A missing tool, unsupported compiler or unsupported layout falls back to the ordinary build path.
[Mapped builds](launcher.md) have a separate publication path for the module and its sidecar.
Libraries and commands that need the clock, process or TCP host use their own runners.

Use [`./dx deps --compiler FILE.wasm`](../../.claude/skills/dx/references/commands/dependencies.md) to inspect local libraries as S-expressions or JSON.
The standalone launcher discovers `lib.dx` beside the entry file and resolves local libraries for checking, building, running, testing and position queries.
Pass `--workspace DIR` after the compiler path or directly after the command when using `DX_COMPILER` to include sibling libraries.
The compiler defaults to the entry directory and never passes its workspace grant to the script.
The standalone compiler verifies version 2 Git lockfiles offline using [SHA-256](../../std/sha256.dx).
The fetch adapter uses Git to retrieve committed sources and asks the selected compiler to validate the candidate lockfile before replacing the current one.
Use [offline acceptance](dependencies.md#accepting-a-reviewed-lock) when the reviewed lock and its snapshots are already available.

[Shell completion](../../.claude/skills/dx/references/commands/completion.md) works in Bash, Zsh and Fish.
The adapters pass arguments through the cursor to the same dX parser.
The command exits after writing candidates and skips the handler.

## Creating a project

Use `dx new [--lib] [--name NAME] DIR` to [start a command or library](../guide/cli.md#create-a-named-project) offline.
The parent directory must already exist.
A project name starts with a lowercase ASCII letter and consists of lowercase ASCII letters, digits and single hyphens between words.
The launcher uses the last component of `DIR` unless given `--name`.
Choose another name for `std`, `export`, `true`, `false` or `null` because they have special meanings in modules or declarations.

The [project generator](../../tools/project.dx) writes `lib.dx`, `greeting.dx` and `greeting.test.dx`.
By default it declares a command with the project name and writes `main.dx` with a typed argument parser.
With `--lib` the declaration exposes `greeting` to consumers and omits the command.
The launcher stages the files beside the destination and reserves the directory before publishing.
An existing file, directory or symbolic link blocks creation.
The [project checks](../../tests/commands/new-project.sh) build and run both kinds of project with Node unavailable.

## Checking a project

With v0.40.0 or later, use `dx check --all [DIR]` to check a folder recursively.
Omit `DIR` for the current folder.
Use [`dx check DIR`](components.md#named-commands) to check the only command target in a library and its imports.
For the current project, use `dx check .`.

```sh
dx check --all shop
dx check --workspace . --all shop
dx check --workspace . --all --stdin-file prices/src/rate.dx shop < proposed.dx
```

In the second and third commands, the enclosing workspace grants access to sibling libraries.
Only `shop` supplies the entries to check.
The third command substitutes standard input everywhere the checker reads `prices/src/rate.dx`.
A new file under the selected directory also becomes an entry.
An edit outside that directory must be inside the workspace and used by the scan.
Paths on the command line are relative to the current working directory.

The checker visits regular `.dx` files in sorted path order, including tests.
Discovery skips symbolic links, `.git`, `.local`, `_build`, `node_modules` and `target`.
The nearest enclosing library determines import names for each entry.
The checker validates each manifest, including a lone `lib.dx`.
It resolves dependencies and reads locks offline for source entries, so a folder containing only a manifest can be checked before fetching its packages.
An ordinary module called `lib.dx` counts as a source and can import from an enclosing library.
The CLI gives the files in its own standard library their `std/` names even when checking that directory directly.
A project's own folder named `std` keeps its local identity.
The check never fetches dependencies or runs commands or tests.

A loose command resolves its imports from its own directory.
For example, `main.dx` can import `shared/input`, which itself imports `shared/codec`.
If that graph resolves, a check of the whole folder accepts this module without requiring a second file under `shared/shared/`.
Commands and tests still need their own imports to resolve.
If the second file exists, the checker also reports type errors from the separate module check.

The [CLI](../guide/cli.md#check-all-callers-before-saving) and [language server](../../plugins/vscode/README.md#check-a-project-before-saving) show the first error per entry and merge identical reports.
The summary counts source entries, distinct errors and skipped entries.
An unreadable file contributes both an error and a skip.
A clean CLI check prints the summary on standard output and returns status 0.
An empty directory, a failed check or an unused edit reports the errors and summary on standard error and returns status 1.

### Checking a proposed project

When `dx check --help` lists `--all --candidate`, check every regular dX source in one project against a [proposed manifest and lock](dependencies.md#accepting-a-manifest-and-lock-together).
This includes modules with no tests.
The checker verifies the graph once, type-checks the files and leaves tests and commands unexecuted.

```sh
dx check --all --candidate review shop
dx check --workspace . --candidate review --all shop
dx check --workspace . --all --candidate review --stdin-file shop/src/order.dx shop < revised.dx
```

Choose a project directory containing a regular `lib.dx` or omit it for the current directory.
The candidate directory supplies `lib.dx` and its optional `dx.lock`.
Relative dependencies still start in the project, even if the proposal sits beside a different library.
An absent lock in the proposal replaces the installed lock with no pins for this check.
Give a lock file or `-` instead of a directory to pair a proposed lock with the project's saved manifest.

The scan uses the same project boundary as [testing a proposal](tests.md#testing-a-proposed-lock).
It skips generated files and nested libraries and keeps ordinary source modules named `lib.dx`.
With a proposal directory, add `--stdin-file FILE.dx` to replace or add one source in memory.
Choose a file inside the selected project in an existing directory.
The project declaration, nested libraries and dependencies outside the project keep their reviewed contents.
Use a separate invocation for each proposal.
[Project sessions](#rechecking-a-project) continue to follow the installed graph.

### Rechecking a project

Use `dx check --all --stdio [DIR]` to check successive changes in one process.
Send `check` for the files on disk or `check-entry PATH_JSON SOURCE_JSON` for a single proposed change.
Give two JSON strings on one line.
Use a relative `.dx` path under `DIR` or under the grant when you pass `--workspace` before `--all`.
The parent directory must exist and the file can be new.
Each draft affects all callers for one request.

Try changing the greeting command's parser to return an integer.

```sh
./dx check --all --stdio examples/greet <<'EOF'
check
check
check-entry "greeting.dx" "(export/fn arguments [] i32/T 1)"
check
EOF
```

Read one JSON reply per line.
The second check of this unchanged example returns `{"ok":true,"checked":3,"reused":3,"skipped":0,"errors":[]}`.
The third reports the affected callers and the fourth checks the saved project again.
The `reused` count is part of `checked`.
The `errors` array contains the same distinct messages as an individual project check.
An invalid request returns `ok` set to `false` and a `diagnostic` string.
Read `ok` for each request because the process continues after an error and exits successfully at the end of input.
See [session inputs](sessions.md#project-checks) for the reuse rules.

## Finding the library for a nested entry

On macOS and Linux, use `--find-library` to choose the closest enclosing library for each entry.
The option works with `check`, `test`, [buffered builds](#checking-a-change-to-an-imported-module), [checked patches](selector.md) and the [inspection commands](../../.claude/skills/dx/references/commands/types.md) `type`, `definition`, `references`, `rename`, `effects`, `bindings` and `calls`.
Put `--workspace DIR` first to grant a different search boundary.
Without an explicit workspace, this option uses the working directory as the grant.

```sh
dx check --workspace . --find-library app/src/view.dx
dx check --workspace . --find-library --stdin-file app/src/view.dx < updated-view.dx
dx test --workspace . --find-library --list app other-package
dx test --workspace . --find-library app other-package
```

The search starts at the named file's directory and stops at the workspace root.
It skips a regular module named `lib.dx` and selects the first library declaration it finds.
The selected library provides its source directory and dependency graph for import resolution.
Each test in a batch selects its own context and keeps its original path in the report.
When no enclosing library is found, the entry resolves local imports from its own directory.
For a nested module with a missing direct import, the standalone `dx bindings` and `dx calls` commands with `--find-library` can also use a [loose caller](bindings.md) inside the grant.
Rename and patch previews keep the entry directory even when the workspace has a folder named `std`.
For example, `(import width)` in a project file `std/answer.dx` reads its sibling `std/width.dx` while `(import std/text)` still reads the installed standard library.
Omitting the option keeps the usual entry-directory rule.

The option works with named stdin buffers and saved entry sessions started with `--stdio`.
An unnamed stdin stream has no directory to search.
Changes to a candidate declaration, including the creation of a closer `lib.dx`, invalidate a saved result under this option.

### Checking a file as a library module

Use `dx check --as-module` to check a named source in the namespace assigned by an import.
It finds the closest library within the workspace and removes the source directory and `.dx` suffix to recover the local import path.
For example, with `(library "shop" (source "src") (expose menu/items))` in `app/lib.dx`, the file `app/src/menu/items.dx` belongs to `shop/menu/items`.
It can define `(export/fn select [] i32/T (select 42 0 true))` because the public name is qualified and the call uses the built-in operation.

```sh
dx check --workspace . --as-module app/src/menu/items.dx
dx check --workspace . --as-module --stdin-file app/src/menu/items.dx < updated-items.dx
dx check --workspace . --as-module --stdio app/src/menu/items.dx
dx type --workspace . --as-module app/src/menu/items.dx 1 5
dx effects --workspace . --as-module --stdin-file app/src/menu/items.dx select < updated-items.dx
dx select --check --workspace . --as-module --source '(replace (atom 42) 43 :expect 1)' app/src/menu/items.dx
dx select --check --workspace . --as-module --source '(replace (atom 42) 43 :expect 1)' --stdin-file app/src/menu/items.dx < updated-items.dx
```

The file stays the entry for private declarations, test bodies and diagnostic locations.
Use `dx test --workspace . --as-module app/src/menu/items.dx` to run tests defined in that module.
A [test session](tests.md#resident-test-execution) with `--as-module` keeps that namespace for both the saved suite and draft imports.
The session uses the same module context for `check`, `check-source`, `check-import`, rename previews and structural patches.
A single inspection or `dx select --check` uses that context when given `--as-module`.
Use `--stdin-file FILE.dx` in place of the filename to supply the entry on stdin while resolving its imports from disk.
The parent directory must exist and the command leaves the named file untouched.
Positions, references and edit spans refer to the supplied revision.
An internal module need not appear in `expose`.
The file must belong to the library's source directory and its import path cannot start with `std` or a dependency alias.
Use `--find-library` for an ordinary entry such as a test suite or command that only needs the library's import resolution.

### Checking several named buffers

With dX v0.20.0 or later, start one `dx check --workspace DIR --stdio FILE` session for a library and send `check-entry PATH_JSON SOURCE_JSON` for each complete entry.
Use two JSON strings on one line and read one reply before sending the next request.
Supply nonempty source just as for `--stdin-file`.
Each reply reports success or a diagnostic, so the caller can stop at the first failure.
The session keeps its original file for `check`, `check-source` and inspection queries.

Use a relative `.dx` path within the current import root.
For a library with `--workspace DIR`, the root is `DIR`.
For a loose file the root is the file's directory.
Use `--find-library` to give a session starting on a loose file the workspace root and to discover the closest library for each entry.
With `--as-module`, each entry must have a module name in its own library.

The parent directory must exist and the file can be new.
Use ordinary path components without `.`, `..`, empty segments or line breaks.
The final directory and the named file cannot be symbolic links.
The request keeps the same directory grants and cannot add another query after the source.
The compiler resolves each entry's imports and checks a library declaration only at a `lib.dx` path.
A manifest draft and other source edits apply only to that request.
Later entries see the files on disk.

For example, check two drafts and then the saved program from the checkout.

```sh
./dx check --workspace . --find-library --stdio examples/hello.dx <<'EOF'
check-entry "app/first.dx" "(fn fee [] i32/T 7)"
check-entry "app/second.dx" "(fn currency [] text/T \"CHF\")"
check
EOF
```

### Checking a caller before accepting a lock

Use `dx check --candidate LOCK FILE.dx` with a saved source file in a library.
For example, after [fetching a proposal](dependencies.md#preparing-a-candidate-lock) in the client, check the entry and one nested module.

```sh
dx check --candidate proposed.lock client/main.dx
dx check --workspace client --as-module --candidate - client/src/cart.dx < proposed.lock
```

The lock path is relative to the calling directory.
Use `-` for the lock to read it from standard input.
Put `--workspace` and any `--find-library` or `--as-module` option before `--candidate`.
The normal directory grants still apply.
A loose file or the library declaration itself cannot serve as the caller.

With dX v0.33.0 or later, use `dx check --candidate ../proposal client/main.dx` to check the same caller against a [separate manifest](dependencies.md#keeping-the-current-project-usable).
The proposal directory supplies `lib.dx` and, for Git dependencies, `dx.lock`.
For a project without Git dependencies, leave the lock absent.
The command uses the selected library's original location for relative paths and the verified package cache.
A missing proposed lock never selects the project's lock.

A lock file alone selects the current manifest.
The checker reports errors at the caller's usual source locations.
It does a fresh check without reading or saving a successful check record.
It leaves the project lock untouched, even when the lock is absent.
A missing or stale proposal fails the check even when an ordinary check succeeds.
Use [`dx test --candidate LOCK SUITE.dx` or `dx test --candidate LOCK README.md`](tests.md#testing-a-proposed-lock) to exercise the caller’s behavior against the same proposal.
Review the [two interfaces](../guide/library.md#review-a-proposed-update) and [accept the lock](dependencies.md#accepting-a-reviewed-lock) separately.

### Trying an unsaved caller with a proposal

With dX v0.50.0 or later, put `--candidate DIR` immediately before `--stdin-file FILE.dx` to change the source and its dependencies together.
Use a proposal directory for the manifest and any required lock.
The single input stream carries the revised dX source.
The compiler treats it as the named file for resolving imports and reporting locations.
The file can be new if its parent directory exists.

For example, leave `app/main.dx` alone and put your edits in `next.dx` beside the app.
Include a named test in the revision to use the two test commands.

```sh
dx check --workspace . --candidate review --stdin-file app/main.dx < next.dx
dx test --workspace . --list --candidate review --stdin-file app/main.dx < next.dx
dx test --workspace . --candidate review --stdin-file app/main.dx < next.dx
dx build --workspace . --candidate review --stdin-file app/main.dx -o preview.wasm < next.dx
```

The review reads the proposed graph afresh and leaves the project's ordinary check and [test results](tests.md#testing-a-proposed-lock) alone.
Builds follow the same output rules as [saved candidate builds](#building-a-caller-before-accepting-a-lock).
Use `--module` before `--candidate` to inspect a revised library module instead.

### Inspecting the proposed project

Use `--candidate DIR` with `dx type`, `dx definition`, `dx references`, `dx bindings`, `dx calls` or `dx effects` to inspect a single named entry in a library.
The directory supplies the [proposed manifest and its optional lock](dependencies.md#checking-the-proposal-offline).
Put the option after any `--workspace DIR`, `--find-library` or `--as-module` and before output options such as `--with-definition`.

```sh
dx definition --workspace . --candidate review app/main.dx --select '(atom view/render)'
dx type --workspace . --candidate review --with-definition --stdin-file app/main.dx --select '(atom view/render)' < next.dx
```

The first query inspects the saved file.
The second inspects the proposed revision of the same file.
Both follow the proposed imports through the verified snapshots in the project's cache.
A changed or missing snapshot fails the query even when the accepted dependency still works.
The command reads no source files from the proposal directory and makes no Git requests.
Use `--stdin-file FILE.dx` for unsaved input because `-` has no library identity.
Project-wide references with `--all` and rename operations use the accepted project.

### Building a caller before accepting a lock

With dX v0.33.0 or later, compile a saved client with the same proposal you passed to [the checker](#checking-a-caller-before-accepting-a-lock).
For example, check that the caller produces the expected receipt before changing your project.

```sh
dx build --candidate ../proposal main.dx -o preview.wasm
wasmtime preview.wasm
dx build --module --candidate ../proposal price.dx --format wat
```

Use a directory for a new manifest and its lock or pass a lock file or `-` to keep the current manifest.
The compiler reads the saved source and resolves imports from the original project.
The preview leaves ordinary build and run records alone and uses no previous compiled caller.

Put `--workspace` and `--find-library` before `--module` or the native grants.
A command or module writes Wasm or WAT to standard output unless you select a new file with `-o`.
Existing outputs, `lib.dx` and `dx.lock` are reserved.
Use `--format native -o NEW` for a native command and supply any grants required by the proposed code.
For instance, use `dx build --allow-clock --candidate ../proposal main.dx --format native -o preview` if the new implementation reads the clock.
Previews run once without a source map.

With dX v0.35.0 or later, use a named component target from the project directory to preview a complete component or its validated core.

```sh
dx build --candidate ../proposal --target viewer -o preview.wasm
dx build --module --candidate ../proposal --target viewer -o preview.core.wasm
dx deps --wit --candidate ../proposal --target viewer --check-component preview.wasm
```

The launcher stages the proposed files once for target selection, [WIT validation](components.md#previewing-a-clients-wit-dependencies) and compilation.
The proposal can change the source root, entry, world or dependencies.
Source and WIT paths still refer to the project.
Both forms require a new output file.
Use the ordinary installed project for bundles and provider operations.

### Checking a change to an imported module

Use `dx check --stdin-import MODULE.dx ENTRY` to type-check a saved program against one proposed dependency.
For example, check that the callers of a changed price function still accept its return type.

```sh
dx check --workspace . --find-library --stdin-import shop/src/price.dx shop/tests/order.test.dx < draft.dx
```

The checker resolves the entry and its imports exactly as for a saved check.
It substitutes the supplied text only when the loader requests that project path, including through a transitive import.
The new text can add or remove imports.
The parent directory must exist but the module itself can be new.
The command reports errors in the file that contains each invalid use.

The check fails if the entry does not reach the named module.
A [locked Git dependency](../../.claude/skills/dx/references/commands/dependencies.md) or a standard library import cannot be replaced.
Use [`--stdin-file`](../../.claude/skills/dx/references/commands/scripts.md#named-source-buffers) to supply a revision of the entry itself.
Neither command saves changes to the project.

For repeated edits, keep [a checker session](sessions.md) open on the saved caller.
Send `check-import` with two JSON strings containing the path relative to the import root and the complete replacement text.
The [quantity discount example](../guide/inspection.md#test-a-module-before-saving-it) supplies the project for these requests.

```sh
dx check --workspace . --find-library --stdio shop/tests/order.test.dx <<'EOF'
check-import "shop/src/price.dx" "(export/fn unit-price [(count i32/T)] bool/T false)"
check-import "shop/src/price.dx" "(export/fn unit-price [(count i32/T)] i32/T 8)" type --select (atom cart/total)
check
EOF
```

The first reply points to the multiplication in `cart.dx` that needs an integer price.
The second reports the type of `cart/total` at both calls in the saved tests using the revised price function.
The final request checks the project on disk.

Use `dx build --stdin-import MODULE.dx ENTRY` to [build the saved consumer](../guide/inspection.md#test-a-module-before-saving-it) with the same replacement.
The compiler reads the draft when resolving the import, including for compile-time expressions.
Output follows the [stdin build rules](../../.claude/skills/dx/references/commands/scripts.md#named-source-buffers).
No saved build record can supply the result or change because of the draft.
A file destination must be distinct from both the entry and the proposed import.
A failed build preserves the previous output.
For either kind of build buffer, put `--find-library` after the workspace and before `--module` or any native grants.

For repeated builds, send `build-import` with the same two JSON strings as `check-import`.
For example, try charging 9 per item in the [shop](../guide/inspection.md#test-a-module-before-saving-it).

```sh
dx build --workspace . --stdio shop/quote.dx -o trial.wasm <<'EOF'
build-import "shop/src/price.dx" "(export/fn unit-price [(count i32/T)] i32/T 9)"
EOF
wasmtime trial.wasm
```

The command prints `45` for five items while the price module on disk stays unchanged.
The [build session](../../.claude/skills/dx/references/commands/check.md#build-sessions) also accepts `build-import` with `--module` and either Wasm or WAT output.
Each successful request replaces the output file.
A rejected draft leaves the last successful output intact and the next `build` reads the saved project.

For [structural edits](../../.claude/skills/dx/references/commands/select.md), `--against ENTRY` checks both the edited module and the saved program before showing or applying the patch.
Each `--against` checks one program's import graph without running it.
Use `--against-module FILE.dx` to check a caller under [its own library name](#checking-a-file-as-a-library-module).
These examples use the [shop project](../guide/inspection.md#test-a-module-before-saving-it) before the discount rule changes.

```sh
dx select --check --as-module --against shop/quote.dx --source \
  '(replace (exact (> count 4)) (>= count 5) :expect 1)' shop/src/price.dx
```

Use [`dx test --stdin-import MODULE.dx SUITE.dx`](tests.md#unsaved-native-tests) to run a saved suite against the proposed source first.
Give a [directory in place of the suite](tests.md#selecting-tests-before-saving) to find the tests that use the draft.
In an [open test session](../../.claude/skills/dx/references/commands/tests.md#test-sessions), send the same two JSON strings as `check-import` after `test-import`, `list-import` or `results-import`.
The request takes no trailing inspection query.
For a [write that requires passing tests](../guide/inspection.md#test-a-module-before-saving-it), use `dx select --check --test SUITE.dx --write QUERY MODULE.dx`.
Pass `--test MODULE.dx` to run tests defined in the proposed module, including tests introduced by the patch.
Use `--test-module FILE.dx` for tests defined in a different library module that imports the edited file.
Combine these options to check multiple modules, programs and suites with one staged revision.
The launcher checks the edited source first, then processes these requests in command-line order.
The first failed check, empty suite or failing test stops the edit with status 2.
The launcher prints no preview and leaves the source unchanged on failure.

```sh
dx select --check --as-module --test shop/src/price.dx --test-module shop/src/cart.dx \
  --against shop/quote.dx --test shop/tests/order.test.dx --write \
  '(replace (exact (> count 4)) (>= count 5) :expect 1)' shop/src/price.dx
```

## Namespace checks on exports

Checks and builds validate [source exports](../../.claude/skills/dx/references/language/namespaces.md#source-exports) separately in each declaring namespace.
Use `export/fn` to make a function available to dX callers and `(export "label" name)` to name it for a core Wasm host.
A command can call a private `main`.
A [component target](components.md#generating-wit-from-dx) selects its own WIT world.
Only the entry namespace supplies [host function labels](../../.claude/skills/dx/references/language/functions.md).

## Exporting globals, tables and tags

The compiler accepts `import/global` and `(export "count" (global count))` for numeric cells, text and supported function references.
An exported global and its initializer dependencies stay live even when no function reads the cell.
The compiler supports local table and exception tag exports, including declarations reached through a namespace alias.
An exported table retains its initializer and active element segments even when no function reads it.
Use `import/tag` for a supplied exception tag and `import/table` for a supplied reference table.
The compiler retains these bindings even when no function uses them.

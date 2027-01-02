# Use dX outside the checkout

[Documentation](../index.md#walkthroughs) · [Quick start](../../README.md#quick-start) · [Glossary](../glossary.md)

The [quick installer](../../README.md#quick-install) requires curl, tar and gzip.
See [host tools](#choose-the-host-tools) for Wasmtime and native builds.
It uses sha256sum and flock on Linux and the system shasum and Perl on macOS.
Use Bash 5 and GNU mv on Linux.
On Linux amd64 the installer also validates the compiler with wasm-tools when available.
For releases through v0.13.0 on Linux, keep wasm-tools on amd64 or Node.js 26 on other architectures.
On Apple Silicon the installer runs the packaged compiler with the system Bash, validates a sample build and uses Perl to switch the launcher.
For a system copy of Wasmtime on macOS, run [`brew install wasmtime`](https://formulae.brew.sh/formula/wasmtime) and check `wasmtime --version`.
With v0.54.0 or later, a new installation can download a [private copy](#choose-the-host-tools) if your system has none.
The [checkout prerequisites](../../README.md#quick-start) link to the exact version used for release checks.
Single-file builds [stage each output](../spec/launcher.md#single-file-publication) beside its destination before replacing it.

The installer places a launcher at `~/.local/bin/dx` and refuses to replace an unrelated executable.
If `dx` is already on your search path and selects this launcher, there is nothing to configure.
If the installer reports a missing directory, run `export PATH="$HOME/.local/bin:$PATH"` in Bash or Zsh.
For future terminals, add that line once to your shell’s startup file, such as `~/.zshrc` or `~/.bashrc`.
The installer leaves those files alone.
If another program comes first, [choose which command to run](#keep-another-dx-command).
Unset `DX_COMPILER` to use the bundled compiler.

```sh
dx help run
dx help std
dx help std/array
dx help std/array/maybe-get
dx help --search truncate
dx upgrade
```

With v0.45.0 or later, use [`dx help --commands --watch`](../spec/documentation.md) to find the command that accepts a flag.
Use `dx help test` for its full syntax and examples.

Help reads signatures and Markdown from the installed library without starting the compiler.
In a source checkout, try `./dx help std/array/get` or `./dx help 'std/i64/*'` to see built-in operations that need no import.

By default the installer and updater download the archive and its SHA-256 checksum from the same GitHub release channel.
They check the archive and compile a small example before switching the launcher.
Previously installed toolchains remain under `~/.local/share/dx/toolchains` so running commands can finish.
Source checkouts and manually unpacked bundles are managed separately.
You can [link the launcher](../spec/launcher.md) from either one into a directory on your search path.
Keep its compiler, library and tools together in the original directory.

## Install dX for one project

From the project root, use an absolute prefix to keep this installation separate from the one in your home directory.
The following command creates `.local/bin/dx` under the project and stores its toolchains under `.local/share/dx/toolchains`.

```sh
curl -fsSL https://raw.githubusercontent.com/dialect-x/dx/main/install.sh | bash -s -- --prefix "$PWD/.local"
```

Keep the installation out of version control.
Run the launcher directly without changing `PATH`.

```sh
project_dx="$PWD/.local/bin/dx"
"$project_dx" doctor
"$project_dx" --version
"$project_dx" upgrade --check
```

The launcher remembers the prefix when you change directories.
Run `"$project_dx" upgrade` or `"$project_dx" update` to replace only this installation.
If another `dx` comes first on `PATH`, it stays in place.

For a [specific release](#install-a-specific-release), put `--prefix "$PWD/.local"` before `--release` when running the installer.
[Save dX with its host tools](#save-dx-for-an-offline-machine) for another machine or [install a dX archive offline](#install-from-a-saved-archive).
A [version check](#check-for-a-different-release) accepts the same prefix with `bash install.sh --prefix "$PWD/.local" --check`.
A plain upgrade still selects the latest release.
To try a project with two reports and an offline repeat, [run project tasks](scripts.md#run-project-tasks).

## Choose the host tools

The [v0.54.0 milestone](../spec/milestones.md#v0540-release-milestone) adds private host tools.
For v0.53.0 and earlier, install Wasmtime separately and omit the `--tools` options.

A new online installation uses Wasmtime on your search path if available.
Otherwise it downloads a private copy for Linux amd64, Linux ARM64 or Apple Silicon macOS.
You can choose the tools explicitly before `--release` when installing or upgrading.

| Option | What dX uses |
| --- | --- |
| `--tools system` | Wasmtime on your search path and any [native build tools](scripts.md#native-build-tools) you configured. |
| `--tools runtime` | A private Wasmtime executable for the launcher. |
| `--tools native` | Private Wasmtime, wasm-tools and the matching C API SDK, plus locally built runners. |

For example, run these commands in the [tasks example](scripts.md#run-project-tasks) to switch a project installation to the native tools and run a task.

```sh
.local/bin/dx upgrade --tools native
.local/bin/dx doctor
.local/bin/dx run --read-dir . --allow-run /usr/bin/sort --allow-run /usr/bin/uniq . duplicates
```

Native setup needs a C compiler and `xxd`.
It also builds [resident hosts on Linux amd64](#native-sessions-on-linux-amd64).
The installer needs tar with xz support to extract Wasmtime.
Choose a path without a colon for private tools because a colon separates entries on `PATH`.
Spaces are fine.

The launcher keeps the tools inside this installation.
Granting `--env PATH` to a script passes your original search path.
Use `dx doctor` to check the private tools against the files recorded during installation before trying the runtime.
This check detects accidental changes and uses a local record.
Use the saved release checksum when accepting a new download.
Use `dx upgrade` to keep the choice and repair damaged tools or `dx upgrade --tools system` to switch back.
Use `dx upgrade --check` to compare the dX archive digest only.

The installer checks each downloaded tool against the [SHA-256 pins](../../tools/host-downloads.txt) in the selected dX archive.
It saves verified downloads under `share/dx/archives` in the installation prefix.
Upgrades can share identical files with the previous toolchain in that prefix.
With `--archive`, an installation stays offline and requires either the saved downloads or `--tools-from DIR` after `--tools runtime` or `--tools native`.

## Keep another dx command

Run `type -a dx` to list the aliases, functions and executables visible to your shell.
If another executable comes first, you can start dX directly with `"$HOME/.local/bin/dx"`.
To make the managed launcher the default, put `$HOME/.local/bin` first on `PATH` and check `dx --version` for the dX compiler digest.
A shell alias or function takes precedence over that search path.

If you use [Deno’s optional shortcut](https://docs.deno.com/runtime/reference/cli/x/#installing-the-dx-alias), you can keep using `deno x`.
Deno also supports `deno x --install-alias=denox` if `denox` is free.
That shortcut grants all permissions by default.
Creating it leaves any earlier `dx` shortcut in place.
If another file already occupies `~/.local/bin/dx`, identify its owner and move it to a free name or change its installation directory before retrying.
The installer leaves unrelated files and links untouched.

## Check the installation

With v0.45.0 or later, run `dx doctor` to see which launcher, compiler and Wasmtime executable you are using.
If `dx` starts another program or your shell cannot find it, check the managed installation directly.

```sh
"$HOME/.local/bin/dx" doctor
```

The report compares the launcher with the first `dx` executable on `PATH`.
Use `type -a dx` in your shell to [check for aliases and functions](#keep-another-dx-command) as well.
The last line confirms that Wasmtime checked a small dX function.
The check works offline and leaves your project and shell settings alone.

From a checkout, run `./dx doctor` to test the seed before rebuilding the compiler.
An absolute `DX_COMPILER` path overrides the default.
Use `dx doctor --compiler custom.wasm` to [select a compiler](#identify-the-compiler) for this check only.

## Try the prompt

Run `dx` in a terminal and enter `(+ 20 22)` to see `42 : i32/T`.
Press Ctrl-D at an empty prompt to leave.
Use `dx --help` to see the command list.

With v0.46.0 or later, enter [`:help`](../../.claude/skills/dx/references/commands/evaluate.md#explore-the-prompt) to explore standard library functions.
Try `:import std/text` followed by `:take 2 (text/words "a b c")`.

## Complete commands with Tab

Check `type -a dx` and `dx --version` first.
Completion requires v0.45.0 or later.
Use the line for your shell once in the current terminal.
To keep completion across sessions, add that line to your shell's startup file after setting up `PATH`.

In Bash, load the definitions from your trusted dX installation.

```bash
eval "$(dx completion bash)"
```

In Zsh, use this after `compinit`.
If completion is not set up yet, run `autoload -Uz compinit` and `compinit -D` first.

```zsh
source <(dx completion zsh)
```

In Fish, pipe the definitions into the current shell.

```fish
dx completion fish | source
```

Type `dx test --wa` and press Tab to complete `--watch`.
Try `dx help std/arr` for a module, `dx help std/array/maybe` for a public function or `dx run --example json-p` for a built-in command.
From a project directory, run [`dx help --targets`](../spec/documentation.md#project-targets) to see which commands to run or components to build.
Type `dx check --target ` with a trailing space and press Tab for names from that project's `lib.dx`.

For your own programs, see [shell completion](../../.claude/skills/dx/references/commands/completion.md).

## Run an installed example

The [v0.23.0 release](../../releases/v0.23.0.md) and later versions include four filters with their source files.
Use `./dx` from a checkout or `dx` from an installation.

```bash
dx run --list-examples
printf 'id,name\n7,"Lee, Jo"\n' | dx run --example csv-json
```

The first command lists `csv-columns`, `csv-json`, `json-csv` and `json-patch`.
The second prints `{"id":"7","name":"Lee, Jo"}`.
Use `dx run --example csv-json --help` to read a filter's options.

To share a standalone command, give the build an explicit output path.

```bash
dx build --example json-csv -o report.wasm
printf '%s\n' '{"id":7,"name":"Lee, Jo"}' | wasmtime report.wasm id name
```

This writes a header and the row `7,"Lee, Jo"`.
The generated Wasm uses the same sources as the [checkout examples](../../examples/README.md).

The example receives no access to local files by default.
With the [native build tools](scripts.md#native-build-tools), put a grant before `--example` and filter options after the name.

```bash
reports=$(mktemp -d)
printf 'name,id\nAda,7\n' > "$reports/today.csv"
dx run --write-dir "$reports" --example csv-json -i today.csv -o today.jsonl
cat "$reports/today.jsonl"
```

The [output file](filters.md#save-a-report-after-success) contains `{"name":"Ada","id":"7"}`.
The first `-o` in a `dx build` command names a program.
The `-o` after the name in `dx run --example` names the report.

## Copy an example to edit

With [dX v0.24.0](../../releases/v0.24.0.md) or later, use `dx example` to start from a working project.
The command works offline before selecting a compiler.
Choose a new directory so your edits stay separate from the installed files.
With dX v0.38.0 or later, [start a command project](cli.md#start-a-command-project) to try typed arguments, test an edit and build portable Wasm.

```sh
dx example --list
dx example extension edit
cd edit
dx test extension.test.dx
dx build --module extension.dx -o edit.wasm
```

The list includes the four scripts and the [text extension](wasm.md#embed-a-text-extension).
[dX v0.25.0](../../releases/v0.25.0.md) adds a [library with two implementations](library.md#try-both-implementations).
With v0.26.0 or later you can [inspect the public dX declarations](library.md#try-both-implementations) and [send the component interface to a C author](library.md#try-an-implementation-in-c).
The extension comes with five tests and a C host.
With the [native build tools](scripts.md#native-build-tools), run these commands from `edit`.

```sh
sdk=${WASMTIME_C_API:-${XDG_DATA_HOME:-$HOME/.local/share}/dx/wasmtime-v48.0.11}
cc -O2 -pthread -I"$sdk/include" extension-host.c "-L$sdk/lib" -lwasmtime \
  -Wl,-rpath,"$sdk/lib" -o host
printf 'draft -> review\n' | ./host edit.wasm
printf '5\na->b\n1\n\3775\nc->d\n' | ./host --stdio edit.wasm
```

The first run prints `draft → review`.
The [second run](wasm.md#edit-several-documents) reports invalid UTF-8 in document 2 and still edits document 3.
Change `edit` in `extension.dx`, adjust its tests and rebuild the Wasm to try your own transform with the same host.

Use `dx example limits demo` to copy the library, a client and both implementations.
From `demo`, run `dx run --workspace . viewer/overlap.dx` to try the source API.
The [locked copy](library.md#try-a-locked-copy) uses the same dependency for dX imports and the Wasm contract.

With dX v0.29.0 or later, use `dx example shapes demo` to [pass a rectangle between dX and Rust](record-exchange.md).
You can also run that client with the WebAssembly text implementation without installing Rust.
With dX v0.30.0 or later, `dx example shipping demo` copies a [shipping client, two components and a native C provider](typed-errors.md).

With dX v0.32.0 or later, use `dx example market demo` to [share one price between two interfaces](shared-types.md).

With v0.36.0 or later, use `dx example service relay` to [publish a file change and acknowledge it from a worker](rpc.md#relay-file-changes-to-local-workers).
Run `dx test` in `relay` to check the client, queues and HTTP router without opening a port.

To modify a filter, run `dx example csv-json reports` from the parent directory.
It copies `csv-json.dx` and its two shared modules into `reports`.
Run the edited version with `dx run reports/csv-json.dx`.
The command `dx run --example csv-json` always uses the installed version.

## Play Dusk Ferry

With the current checkout, use `./dx example dusk harbor` to copy the [ferry](../../examples/dusk) into a new directory.
With the corresponding installed tools, run these commands outside the checkout.

```sh
dx example dusk harbor
cd harbor
dx test
```

Use `dx deps --registry --affected examples/navigation .` to see which application needs rebuilding after a pilot change.
Follow [the play guide](../../examples/dusk/play.md) in `examples/dusk/play.md` inside the copy.
It builds `build/index.html` from the included sources, browser host and frame library.
Open that file in a browser with WasmGC to steer the boat, save a voyage or try the two pilots.
Use Wasmtime to replay the same inputs from a file.
Building the page and replaying a recording work offline without Git or Node.

## Check for a different release

Run `dx upgrade` to update the launcher, compiler and standard library together.
Managed installations of dX v0.37.0 or later also accept `dx update` with the same options.
Use `dx upgrade` for older installations.
In a managed installation from v0.13.0 onward, run `dx upgrade --check` to compare the recorded archive digest with the latest release.
Only the checksum is downloaded.
The command leaves the launcher and installed toolchains alone.

```sh
status=0
dx upgrade --check || status=$?
case $status in
  0) echo 'Already on this archive.' ;;
  3) echo 'Review the release before switching.' ;;
  *) echo 'Could not check the release.' >&2 ;;
esac
```

To compare with a specific version, use `dx upgrade --check --release v0.12.0`.
A difference can mean an older or newer target.
Use the same [saved digest and archive](#install-from-a-saved-archive) options for an offline comparison.
An older managed installation can use `bash install.sh --check` from a [recent installer](../../install.sh).

The check compares the installation record with the target archive digest.
Two releases can share the same compiler and ship different libraries or launchers.
Use [`dx --version`](#identify-the-compiler) to check the selected compiler file itself.

## Identify the compiler

From v0.9.0 onward, `dx --version` prints one line with the SHA-256 of the selected Wasm file.
An installed release prints `dX v0.9.0 sha256:HEX` for example, with 64 lowercase hexadecimal digits in place of `HEX`.
A compiler without a matching release record prints `dX sha256:HEX`.
A package built between milestones also prints only the digest, even when it uses the same compiler as a published release.
To find the current public download, follow [Latest](https://github.com/dialect-x/dx/releases/latest).

```sh
dx --version
DX_COMPILER="$PWD/custom.wasm" dx --version
dx --version --compiler custom.wasm
```

An explicit `--compiler` wins over `DX_COMPILER`, which must be an absolute path.
An unreadable selection fails with an error.
The default is the toolchain's `lib/dx.wasm`.
In a source checkout this file is the [bootstrap seed](compiler.md#bootstrap-the-standalone-compiler).
To identify a local rebuild, pass its output file explicitly.
The command uses only Bash and a checksum reader and never starts a build, contacts GitHub or fills a cache.
An argument after a program name still belongs to the program, so `./dx run tests/fixtures/cli/greet.dx --version` prints `greet 1.0`.

## Install a specific release

Starting with v0.13.0, a managed installation can select a release without downloading the installer again.
For example, to repeat a build with the archive your team tested, read its saved checksum and run the following commands.

```sh
read -r digest file < dx-tools.tar.gz.sha256
dx upgrade --release v0.13.0 --sha256 "$digest"
dx --version
```

You can omit `--sha256` to use the checksum published with the selected release.
The installer switches the launcher after the new toolchain runs a sample program.
An open session keeps its original compiler.
If you switch to a version before v0.13.0, its older updater takes over.
Use the current installer to select another three-part release tag for one installation.
For example, a team that tested v0.12.0 can install it again with this command.

```sh
curl -fsSL https://raw.githubusercontent.com/dialect-x/dx/main/install.sh | bash -s -- --release v0.12.0
```

Follow any path hint and run `dx --version` to check the selection.
The installer checks the archive against the checksum published with that tag.
To compare it with the archive your team tested, save the release's `dx-tools.tar.gz.sha256` alongside the version when you accept the build.
Read the saved digest on the next installation.

```sh
read -r digest file < dx-tools.tar.gz.sha256
bash install.sh --release v0.12.0 --sha256 "$digest"
```

Run the second example from a checkout containing the [current installer](../../install.sh).
Supply the 64 lowercase hexadecimal digits for the archive.
The standalone compiler has a separate digest.
The installer checks a supplied digest even when the current installation already has that version.
If the check fails, the existing launcher remains in place.

The selection applies only to this install.
Run `dx upgrade` to return to the latest release.
Earlier versions retain their original runtime requirements and known limitations on the [release roadmap](../spec/milestones.md#release-roadmap).
Use [manual installation](#manual-installation) for the v0.1.0 archive, which predates managed upgrades.

## Save dX for an offline machine

With v0.54.0 or later, use `dx upgrade --save` on the connected machine.
If `dx --version` reports an earlier release, run `dx upgrade` there first.
For example, prepare the native tools for Apple Silicon from a Linux installation.

```sh
dx upgrade --save dx-mac.tar --target darwin-arm64 --tools native
```

The command saves a new tar file and prints its SHA-256.
It leaves the active installation and its cache alone.
Use `linux-amd64`, `linux-arm64` or `darwin-arm64` to choose a destination.
Omit `--target` for the same platform as the connected machine.
The command verifies the host archives without running anything from them.
Use the default `--tools runtime` for plain scripts or `--tools native` for the task below.
Native setup builds the runners on the destination and needs a C compiler and `xxd` there.

If the connected machine has no dX installation, use `bash install.sh --save dx-mac.tar --target darwin-arm64 --tools native` with the [installer](../../install.sh).
Both commands use the latest release by default.
Append `--release vX.Y.Z` to pick a version or [supply a verified local dX archive](#install-from-a-saved-archive) to stay offline.
Local archives require matching host downloads in the installation cache or `--tools-from DIR` after the tool choice.

To copy the active release without a network connection, run this command through its managed launcher.

```sh
dx upgrade --save dx-copy.tar --installed
```

This checks the original compressed dX archive against the digest recorded at installation.
It also checks each required host archive in the same installation's cache.
A private native installation keeps native tools by default.
Add `--tools runtime` before `--installed` for a smaller copy.
A system installation needs the runtime archive in its cache or `--tools runtime --tools-from DIR` before `--installed`.
Use `--target` with the matching host archives to prepare a copy for another platform.
If a required file is missing or changed, the command stops without downloading a replacement.

The v0.54.0 installer keeps one compressed archive per release alongside the installed files.
An upgrade from an earlier installer can leave this copy missing.
To restore it while online, use `dx upgrade --tools runtime --release v0.54.0` for that version or choose the version and tools you need.
Offline, repeat the install from the original verified kit.

The outer archive omits the sender's account names and uses fixed timestamps and file permissions.
Saving the same release, target and tools with the same tar implementation produces the same bytes.
GNU tar and BSD tar encode headers differently, so use the digest of the file you actually send.

Transfer the tar file and keep the printed digest separately.
On the destination, run `shasum -a 256 dx-mac.tar` on macOS or `sha256sum` with the chosen file on Linux.
Compare the result with the saved digest before extracting anything.
Start in an empty project directory with the verified tar file.

```sh
tar -xf dx-mac.tar
bash dx-offline/install.sh --prefix "$PWD/.local"
.local/bin/dx doctor
.local/bin/dx example tasks reports
.local/bin/dx test reports
.local/bin/dx run --read-dir reports --allow-run /usr/bin/sort --allow-run /usr/bin/uniq reports duplicates
```

The last command prints `Ada` and `Lin` on separate lines.

The [agent skill](#copy-the-skill) is in the same archive.
Run `.local/bin/dx skill show` to read it and `.local/bin/dx skill install` to add it to this project offline.

For [VS Code](../../plugins/vscode/README.md#install-a-compiler-offline), keep the line beginning with `--release` from the save command separately.
Paste it into **dX: Select Workspace Compiler...** and choose `dx-offline/dx-tools.tar.gz`.
This line identifies the inner archive so the editor can check it offline.

The saved installer reads the release and host archives beside it without contacting GitHub.
You can move the whole `dx-offline` directory and run the installer from another directory.
Omit `--prefix` to install or upgrade in your home directory.
Run the saved installer again to repeat an offline install.
A plain `dx upgrade` checks the online release channel.

## Install from a saved archive

Starting with v0.13.0, the installer and managed updater can use a local archive without curl.
Save the [installer](../../install.sh), the tool archive and its trusted checksum before going offline.
Install the runtime prerequisites on the destination machine and copy the three files into one directory.
Run these commands there for the v0.13.0 archive.

```sh
read -r digest file < dx-tools.tar.gz.sha256
bash install.sh --release v0.13.0 --sha256 "$digest" --archive dx-tools.tar.gz
```

With a managed launcher from v0.13.0 or later, run `dx upgrade --release v0.13.0 --sha256 "$digest" --archive dx-tools.tar.gz` to switch versions offline.
Keep the installer if you select an older release because that release's updater takes over.
Use the archive digest saved when you accepted the build.
You can also look up the archive digest in the third column of the [download records](../../releases/downloads.txt).
The installer verifies the local bytes even if the same version is already installed.
The next plain `dx upgrade` contacts GitHub again.

## Upgrading from v0.52.0

Rebuild checkout runners with `bash tools/build-host.sh` before [running a pipeline](../../.claude/skills/dx/references/commands/processes.md#streaming-a-pipeline).
Rebuild native commands that forward exit codes above 125.
Hosts for standalone modules using `std/process` must add [`dx_process_v1.pipeline`](../spec/launcher.md#process-pipeline-protocol).
A command that uses only earlier operations still imports only those operations.

## Upgrading from v0.36.0

In a terminal, `dx` alone now starts the [interactive evaluator](../../.claude/skills/dx/references/commands/evaluate.md).
Press Ctrl-D to leave it.
Use `dx --help` to see the command list and `dx help COMMAND` to see complete syntax.
With redirected input or output, bare `dx` prints the command list and exits successfully without reading input.
Use `dx eval` to evaluate piped expressions.
Successful `dx eval --help` output now goes to stdout.

The [standalone applications](https://github.com/dialect-x/app) and their tests now live in their own repository.
Use an installed `dx` in that checkout, for example `dx run app/median.dx 3`.

When updating scripts that use the compiler checkout, change `./dx run app/hello.dx` to `./dx run examples/hello.dx`.
Find built-in commands and editable templates under [examples](../../examples/README.md), compiler fixtures under [tests/fixtures](../../tests/fixtures) and shared compiler interfaces under [wit](../../wit/README.md).
Use `dx example NAME DIR` to work independently of the installation layout.
Existing copies keep their own sources.

## Upgrading from v0.35.0

Update the launcher, compiler and standard library together and restart open sessions.
Rebuild existing checkout runners with `bash tools/build-host.sh` before using [timed capture](../../.claude/skills/dx/references/commands/processes.md#limiting-a-childs-lifetime).
Refresh a native test host with `tools/test-host.sh --refresh` on Linux amd64.
Rebuild native commands that need the new host.
For a standalone module that imports `std/process`, implement [`dx_process_v1.capture-with-timeout`](../spec/launcher.md#timed-process-capture) with five i32 arguments and one i32 result.
Other command builds retain only the operations they use.

Copy [the service example](../../releases/v0.36.0.md) into a new directory before merging local edits.
Keep the port and executable grants explicit.
A listener grant never authorizes a connection.

## Upgrading from v0.34.0

Keep existing manifests, locks, WIT packages and dependency caches.
Upgrade the launcher and compiler together and restart open sessions.
[Try a separate update](../../releases/v0.35.0.md) with `dx fetch --prepare-update DIR` before changing a package revision.
If you have a proposal made by hand, prepare a fresh directory, copy your proposed manifest into it and keep `DIR/base` unchanged.
Review the requests, resolve the draft and [test it offline](package-updates.md#see-the-effect-of-one-edit).
Pause other readers and writers while accepting the pair.
Continue to use `dx fetch --accept-lock FILE` for a lock-only change.

## Upgrading from v0.33.0

Keep your existing manifests, locks and WIT files.
Update the launcher and compiler together and restart any open sessions.
The [market example](../../releases/v0.34.0.md) shares record and error types with the dX library and preserves its original WIT.
When adopting [shared declarations](../spec/components.md#selecting-a-type-from-another-module), run `dx deps --wit --target NAME --check-contract --adapters` even if only a dX constructor changed.
Review the WIT with `--print-contract` and use `--write-contract --adapters` to update the generated files together.
Continue using `--write-adapters MODULE` for a handwritten WIT package.

## Upgrading from v0.32.0

Update the launcher and compiler together and restart open sessions.
Keep existing manifests, locks and package caches.
Use a [separate proposal directory](package-updates.md#see-the-effect-of-one-edit) for an update that changes `lib.dx`.
Commands that take a proposed lock file or `-` still use your project's current manifest.
Try the [release examples](../../releases/v0.33.0.md) to preview a different price and catch a new error case.

## Upgrading from v0.31.0

Keep your existing locks, snapshots and WIT files.
Update the launcher and compiler together and restart any open sessions.
For new [shared interface types](../spec/components.md#sharing-a-type-between-generated-interfaces), regenerate the contract and bindings together.
The [release example](../../releases/v0.32.0.md) shows why a component still needs checking when its dX bindings match.

## Upgrading from v0.30.0

Keep `dx.lock` and the snapshots in `_build/dx-deps`.
If a fresh fetch reports new `share/` files at an existing pin, [review the expanded package](../spec/dependencies.md#reviewing-new-files-at-the-same-commit) before accepting it.
[Unpack the proposed sources](../spec/dependencies.md#unpacking-a-proposed-lock) to check a native build while keeping the accepted lock.
The [local registry example](../../releases/v0.31.0.md) shows how to keep sibling paths intact across two projects.

## Upgrading from v0.26.0

For a managed installation, run `dx upgrade` and restart open sessions.
Keep your existing sources, locks and fetched snapshots.
Try a [proposed update](../../releases/v0.27.0.md) against a client's dX tests and its component contract before accepting the lock.

## Upgrading from v0.25.0

[dX v0.26.0](../../releases/v0.26.0.md) makes declarations private by default.
Use the [one-time source converter](../../releases/v0.26.0.md#upgrading-from-v0250) for projects written with the previous syntax.
Publish each library's source changes before updating the pins of its consumers.
Check any existing WIT worlds and regenerate their dX adapters.
The [checkout upgrade](compiler.md#update-an-existing-checkout) also explains how to keep a copy of the old compiler.

## Upgrading from v0.19.0

Upgrade the launcher and compiler together and restart open sessions.
Keep your existing version 2 locks and installed snapshots.
Try the [box office example](../../releases/v0.20.0.md) to review a new lock before accepting it.

If you used the `app/pin-age.dx` example, keep its tab-separated history separate.
The [built-in waiting period](../spec/dependencies.md#checking-the-age-of-git-pins) reads one JSON record per line.
Start a new history with `--observe-at` when you first review a changed pin.
Use a trusted clock and keep the records outside the proposed checkout.

## Upgrading from v0.18.0

Upgrade the launcher and compiler together and restart open sessions.
Keep your lock and installed snapshots.
For an [offline deployment](../../releases/v0.19.0.md), export the provider build separately from its sources.
Select the target, triple and profile that you reviewed.

A plan includes local paths.
After a move, [compare both plans](../spec/providers.md#comparing-composition-plans), review the new locations and verify the build against the receiving plan.

## Upgrading from v0.17.0

Upgrade the launcher and compiler together and restart open sessions.
Keep the version 2 lock and installed snapshots for unchanged dependencies.
You can [move them to a new project](../../releases/v0.18.0.md) without fetching the packages again.

The lock reader now rejects repeated or unrecognized fields.
If you edited a lock by hand, restore the reviewed copy and keep notes in a separate file.

## Upgrading from v0.16.0

Upgrade the compiler and launcher together and restart any open sessions.
Keep the version 2 lockfile for unchanged dependencies.
You can [review an update](../../releases/v0.17.0.md) against a lockfile saved by v0.16.0 even if the previous snapshots are gone.

If one Wasm module passes a compiled `glob/T` pattern to another, rebuild both with the same toolchain.
The [representation of a compiled pattern](../../verify/abi.md#opaque-records-across-upgrades) changed in v0.17.0.
To upgrade the modules independently, pass the pattern as `text/T` and call `glob/try-compile` in the receiving module.
A program that keeps compiled patterns inside one module needs no source changes.

## Upgrading from v0.15.0

Upgrade the launcher and compiler together and clear any old `DX_COMPILER` override.
Restart checker, test and build sessions before trying the [library editing example](../../releases/v0.16.0.md).
On Linux amd64, run `tools/build-host.sh` and `tools/test-host.sh --refresh` in a checkout to rebuild older native helpers.

If an editable dependency pointed into the compiler checkout’s old `pkg/` directory, update the path or [pin the package from Git](https://github.com/dialect-x/pkg#try-a-package).
The compiler checkout keeps [verified snapshots](../../support/README.md#offline-packages) for its own builds.
Existing Git pins and version 2 lockfiles still work.
Before selecting different commits for packages in one repository, upgrade every toolchain that consumes the lockfile.

## Upgrading from v0.14.0

Keep the compiler, tools and standard library together.
Clear an old `DX_COMPILER` override and check `dx --version` before trying the [outbox example](../../releases/v0.15.0.md).

Rebuild both sides of a Wasm import if they exchange `glob/T` or `semver/T`.
The [record layouts](../../verify/abi.md#opaque-records-across-upgrades) changed in v0.15.0.
For independent upgrades, pass the pattern or version as `text/T` and parse it in the receiving module.
Programs using either type inside a single module need no source changes.

## Upgrading from v0.3.0

The v0.3.0 launcher runs its bundled updater with Node.js 26.
Apple Silicon bundles through v0.8.0 also use Node for upgrades.
Earlier Linux installers can require Node when wasm-tools is missing.
On Linux amd64 with wasm-tools or on Apple Silicon, rerun the [quick installer](../../README.md#quick-install) to upgrade without Node.
It downloads the latest published release.
For releases with native session support, configure the SDK below before installing.

Existing sessions keep their original compiler while the installer switches the launcher.
Restart them when you want them to use the new toolchain.

## Upgrading older libraries

When upgrading from v0.3.0 or v0.4.0 to v0.5.0 or later, rename each library manifest from `dx.lib` to `lib.dx`.
Update pinned Git dependencies to revisions with the new filenames and run `dx fetch` again.
At the workspace root, run `dx deps --workspace . PATH` with the path to each consuming library to check its dependency graph.
The [historical v0.4.0 release](https://github.com/dialect-x/dx/releases/tag/v0.4.0) documents the known limitations of its original launcher and native process host.
The [v0.5.0 prerelease](https://github.com/dialect-x/dx/releases/tag/v0.5.0) also has known issues with Bash 3.2.
Both versions stay off the latest installer channel.

## Native sessions on Linux amd64

Bundles after v0.3.0 include the sources for the native session hosts.
To build them during installation, export `WASMTIME_C_API` with the absolute path to the unpacked Wasmtime v48.0.11 C API SDK before running the quick installer.
Install wasm-tools and a C compiler.
The installer runs `cc` unless you set `CC` to another compiler executable.
If you already installed a bundle with those sources, set the same variables and run `dx upgrade` to add the hosts.

Before switching the launcher, the installer builds the hosts and checks a piped text expression and a test suite.
Keep the SDK configured for future release upgrades.
If setup fails, the old launcher stays active.
An unchanged release with the hosts already installed skips compilation.

## Working without Node

Use Bash 5 and GNU coreutils on Linux amd64 or ARM64 and the system Bash on Apple Silicon macOS.
Keep `sha256sum` available for Linux test discovery.
The [shipment example](../../releases/v0.9.0.md) starts with `dx eval`, makes a checked edit and runs the compiled result.
You can also start a resident session with `dx check --stdio FILE` or `dx build --stdio FILE`.
Keep `mkfifo` available for the private pipes between the launcher and the compiler.
Timed value previews use Perl when the native test host is absent.
On macOS, keep Perl available for publishing build outputs.

With an installed toolchain, try [running a script twice](#repeat-commands-after-an-edit).
On Apple Silicon macOS and on Linux without `sha256sum`, `dx run` and `dx check` can [reuse verified work](../spec/launcher.md#repeating-a-script-or-check) for a loose file.
On macOS with `sha256sum`, `wasm-tools` and Perl, the launcher can also reuse a loose command or module for `dx build`.
The first call after changing an input rebuilds the result.

Run `dx fetch --locked` with Git to install pinned libraries.
Install wasm-tools for WAT output, [source maps](../spec/mapping.md) and [component builds](../spec/components.md).
Use `dx run --source-map` to [locate a trap in a dependency](../../releases/v0.10.0.md).
The portable installation supports generated adapters and provider reports.
On Apple Silicon macOS and Linux ARM64, [provider composition](../spec/providers.md#composing-a-guest) requires v0.15.0 or a current checkout.
The same builds support `--format native` and directory grants for source scripts with the [native build tools](scripts.md#native-build-tools).
With the same tools, dX v0.16.0 and later can [run and measure child processes](cli.md#run-a-child-process) on both platforms.
Interactive children require Linux.
For [loopback TCP](rpc.md#connect-over-tcp) on ARM64, use v0.36.0 or later with the same SDK.
The [archive built from this checkout](#manual-installation) includes two JavaScript modules for the [offline browser page](#play-dusk-ferry).
The command line tools run without Node.
Keep the bundled compiler and tools together.
An explicit compiler must support the requested command and its protocol.
You can also [check, run and build from a source checkout](compiler.md#select-a-checkout-compiler) without Node.
Parts of the integration suite use Node.

### Additional Linux commands

With the native hosts installed, run loose scripts, check and build commands and Wasm modules, discover tests and run them.
If the cache directory is unavailable, `dx check`, `dx build` and `dx run` can still compile files directly with the bundled compiler or a matching `--compiler`.
In a library directory, use `dx check --target NAME`, `dx build --target NAME` and `dx run --target NAME` for commands that use only the standard runtime.
Use `dx check --workspace . app/main.dx` and `dx build --workspace . app/main.dx -o app.wasm` for a library that imports siblings.
Add `--module` before the entry file to build a Wasm module.
Use `dx run --workspace . app/main.dx` to run a command with WASI Preview 1 imports.
It can reuse the verified command from `dx build` with the grants you supply for this run.
Use `--stdio` for resident check, build and test sessions.
With wasm-tools, `dx build --stdio main.dx --format wat` can regenerate text output after each edit.
Run [`dx eval`](../../.claude/skills/dx/references/commands/evaluate.md) with an expression, pipe in multiple lines or use `--stdio` for JSON replies.
Interactive evaluation uses Bash 5 or newer with `stty`.
Use `dx test --list guide.md` to list tests across Markdown fences on one loose page and `dx test guide.md` to run them.
Help, search, formatting and [structural edits](../../.claude/skills/dx/references/commands/select.md) also work on loose dX files.
Use [`dx recover`](../../.claude/skills/dx/references/commands/wasm.md) for binary Wasm or add `wasm-tools` to the search path to recover WAT.
The [release checks](../../tests/release-loop.sh) exercise these commands from an external project with an empty dX cache.

Add `--source-map` before the source file to build a sidecar or annotate traps in a WASI command.
For commands using `std/clock`, use `dx run --allow-clock script.dx` or `dx run --allow-clock --target NAME`.
For commands that read files, use `dx run --read-dir DIR script.dx`.
Use `dx run --write-dir DIR script.dx` when the command also needs to create or modify files.
Installed runners can combine directory, clock and environment grants with child processes without Node or a C build.
Use `dx run --allow-run /absolute/program script.dx` to grant an exact executable path.
A directory grant affects the Wasm guest and leaves the child’s working directory and host permissions unchanged.
The same grants work with local and workspace library commands.
Repeat `--allow-run` before the script name for each additional executable.
Use `--env NAME` to share a variable with the script and its children.
Add `--allow-clock` to time child processes as in [the timing example](../../tests/fixtures/cli/time.dx).
Use `--source-map` to show dX locations when the script traps.
For [loopback TCP](../../.claude/skills/dx/references/commands/processes.md), pass `--allow-listen 127.0.0.1:PORT` to the server and `--allow-connect 127.0.0.1:PORT` to the client.
Installed native hosts check those grants on each run without compiling another host.
For [standalone native builds](scripts.md#native-build-tools), keep the SDK, C compiler and xxd available.
Use `dx fetch --plan [DIR]` to inspect direct Git pins and editable paths without Node or Git.
With Git and `mkfifo` available, both `dx fetch` and `dx fetch --locked` install pinned libraries without Node.
With v0.16.0 or later, use `dx deps --registry DIR` to [list package directories](../spec/dependencies.md#discovering-packages) offline.
An editable library and its caller can [share one Git pin](../../.claude/skills/dx/references/commands/dependencies.md#sharing-a-pin-with-an-editable-library) in the caller’s lockfile.
With wasm-tools, [component targets](../spec/components.md) support checks, builds and provider reports without Node.
Install the native build host to use compile-time expressions in components.

## Set up an editor

The [VS Code extension](../../plugins/vscode/README.md#install) includes an offline language server, a grammar and the dX skill for GitHub Copilot.
Use VS Code 1.110 or later and replace `code` with `code-insiders` for Insiders.
If you installed the original `dialect-x.dx` preview, uninstall that preview first.

```sh
code --install-extension dialect-x.dialect-x
```

If the gallery cannot find the extension, download the [latest VSIX](https://github.com/dialect-x/dx/releases/latest/download/dx.vsix) and its [SHA-256 checksum](https://github.com/dialect-x/dx/releases/latest/download/dx.vsix.sha256) into an empty directory.
Verify the file before installing.

```sh
curl -fsSLO https://github.com/dialect-x/dx/releases/latest/download/dx.vsix
curl -fsSLO https://github.com/dialect-x/dx/releases/latest/download/dx.vsix.sha256
shasum -a 256 -c dx.vsix.sha256 && code --install-extension ./dx.vsix
```

For Remote SSH, [install in the connected window](https://code.visualstudio.com/docs/remote/ssh#_managing-extensions) and check the Extensions list under the SSH host.
Open a `.dx` file and press F12 on an imported function to jump to its declaration.
With extension 0.2.0 or later, [check the workspace](../../plugins/vscode/README.md#check-a-project-before-saving) before saving or [rename a function and its callers](../../plugins/vscode/README.md#rename-an-exported-function) with F2.
In a trusted folder, [run named tests](../../plugins/vscode/README.md#run-tests) from Test Explorer or build WebAssembly from the Command Palette.
Use **dX: Install or Update Compiler** to change the default compiler for both commands.
With extension 0.13.0 or later, [select a workspace compiler](../../plugins/vscode/README.md#select-a-workspace-compiler) to keep one project on a specific release.
Use `dx upgrade` for the separate terminal command.
Other editors can [run the server over stdio](../../plugins/vscode/README.md#use-another-lsp-client), including [Neovim with its built-in LSP client](../../plugins/vscode/README.md#connect-neovim).

## Install the dX skill

The [dX skill](../../plugins/dx-language/skills/dx/SKILL.md) shows an agent how to find library functions, preview structural edits and test changes.
Use `dx --version` in the agent's terminal to check that it can run the compiler.

### Copy the skill

With dX v0.38.0 or later, choose one scope for your agent.
Run the project command from the project root or pass its directory as the last argument.
From a compiler checkout use `./dx` in place of `dx`.

| Agent | Just this project | All your projects |
| --- | --- | --- |
| [Codex](https://developers.openai.com/codex/skills/) | `dx skill install` | `dx skill install --global` |
| [GitHub Copilot](https://code.visualstudio.com/docs/agents/reference/agent-skills-reference#skill-locations) | `dx skill install --copilot` | `dx skill install --copilot --global` |
| [Claude Code](https://code.claude.com/docs/en/skills) | `dx skill install --claude` | `dx skill install --claude --global` |

For example, run `dx skill install ./demo` to add `demo/.agents/skills/dx/SKILL.md` to an existing project.
Use `--claude` for `.claude/skills/dx/SKILL.md`.
With `--global`, the same path starts at your home directory.
For Copilot, `--copilot` installs `.github/skills/dx/SKILL.md` in a project and `--copilot --global` installs `~/.copilot/skills/dx/SKILL.md`.
On v0.37.0, run `dx upgrade` to get the Copilot option or use the [plugin](#use-a-plugin).
The command only copies the bundled skill and works offline.
It leaves an identical copy in place and refuses to overwrite an edited skill or install through linked skill directories.

Start a new agent session and ask it to use the dX skill to write a small test and run `dx test`.
Commit a project copy to share it with collaborators.

With v0.54.0 or later, read the bundled instructions with `dx skill show`.
After `dx upgrade`, compare a project copy for Codex with the new version.

```sh
dx skill show | diff -u .agents/skills/dx/SKILL.md -
```

A difference prints the proposed changes and gives status 1.
Both files stay untouched.
Substitute the [path for your agent](#copy-the-skill) as needed.
With an older release, install the bundled skill in a temporary project to compare the two files.

### Use a plugin

The [language plugin](../../plugins/dx-language/plugin.json) provides the same skill and also works with older dX installations.
Choose your client and run both commands in its row.

| Client | Add the marketplace | Install the language plugin |
| --- | --- | --- |
| Codex | `codex plugin marketplace add dialect-x/dx` | `codex plugin add dx-language@dialect-x` |
| Claude Code | `claude plugin marketplace add dialect-x/dx` | `claude plugin install dx-language@dialect-x` |
| GitHub Copilot CLI | `copilot plugin marketplace add dialect-x/dx` | `copilot plugin install dx-language@dialect-x` |

Contributors working in this checkout can use the [dX](../../.claude/skills/dx/SKILL.md) and [compiler](../../.claude/skills/dx-compiler/SKILL.md) project skills without installing the plugin.

## Manual installation

Download `dx-tools.tar.gz` and `dx-tools.tar.gz.sha256` from the same [toolchain release](https://github.com/dialect-x/dx/releases/latest).
In a fresh directory on Linux, check the archive and try a short script.

```sh
sha256sum --check dx-tools.tar.gz.sha256
tar -xzf dx-tools.tar.gz
export PATH="$PWD/dx-tools:$PATH"
unset DX_COMPILER
printf '%s\n' '(import std/cli)' '(fn main [] unit/T (cli/println 42))' > hello.dx
dx run hello.dx
```

For an unpacked bundle with native host sources, configure the [SDK and C compiler](#native-sessions-on-linux-amd64) and run both build scripts from the directory containing `dx-tools`.

```sh
bash dx-tools/tools/build-host.sh
bash dx-tools/tools/test-host.sh
```

To create the same tool directory from a checkout, use Bash, Wasmtime and a trusted standalone compiler that matches these sources.
The following example uses the command produced by [bootstrapping](compiler.md) into `lib`.
The destination must be new.
You can move the whole directory and add it to your shell’s search path.

```sh
tools/distribute.sh lib/dx.wasm "$HOME/dx-tools"
export PATH="$HOME/dx-tools:$PATH"
unset DX_COMPILER
dx run examples/hello.dx "Hello from the bundle!"
```

The bundle uses its own `lib/dx.wasm`.
It includes the standard library, source tools, parser and launcher.
Keep the directory writable for caches and put your programs elsewhere.
To store dX caches elsewhere, set `DX_CACHE_DIR` to an absolute directory that only you control.
Wasmtime also keeps compiled code under `XDG_CACHE_HOME` or `HOME`.
If it cannot create that directory, `dx` runs without the Wasmtime cache and starts more slowly.
Set `DX_WASMTIME_CACHE=0` to skip this cache yourself.
The command and Wasm test runners automatically use disposable caches under the system temporary directory.
The launcher requires Bash and Wasmtime.
See [Working without Node](#working-without-node) for portable commands and the native hosts.
Git dependencies, WAT output and native builds need their usual additional tools.

### Test the unpacked archive

From the directory containing an extracted `dx-tools`, save this program as `stock.dx`.
It calculates how many items remain after filling a shipment.

```dx
(import std/cli)

(fn remaining [(stock i32/T) (boxes i32/T)] i32/T
  (- stock (* boxes 6)))

(test "two full boxes" (= (remaining 12 2) 0))
(test "one spare" (= (remaining 13 2) 1))

; Prints the number of items left after filling nine boxes.
(fn main [] unit/T (cli/println (remaining 71 9)))
```

Run the program and check the calculation independently with the bundled compiler.
Then run the tests, send two checks through the same compiler session and build with that compiler.

```sh
./dx-tools/dx run stock.dx
./dx-tools/dx eval --compiler "$PWD/dx-tools/lib/dx.wasm" '(- 71 (* 9 6))'
./dx-tools/dx test stock.dx
printf 'check\ncheck\n' | ./dx-tools/dx check --stdio stock.dx
./dx-tools/dx build --compiler "$PWD/dx-tools/lib/dx.wasm" stock.dx -o stock.wasm
wasmtime stock.wasm
```

The program prints `17` and the calculation gives `17 : i32/T`.
Both tests pass, the session returns two `{"ok":true}` replies and the built command prints `17`.

### Repeat commands after an edit

Start in an empty directory with the installed toolchain on your path.
Save this function in `state.dx`.

```lisp
; Returns the current count.
(export/fn value [] i32/T 42)
```

Save this program in `app.dx`.

```lisp
(import state)
(import std/cli)

; Prints the count supplied by the other module.
(fn main [] unit/T
  (cli/println (state/value)))
```

Save these tests in `pick.test.dx`.
Each test writes to a different stream so you can see which cases run.

```lisp
(import state)
(import std/cli)

(test "first case"
  (do
    (cli/println "first")
    (= (state/value) 42)))

(test "second case"
  (do
    (cli/eprintln "second")
    (= (state/value) 42)))
```

Run the program and repeat a focused test before running both cases.

```sh
dx check app.dx
dx run app.dx
dx check app.dx
dx run app.dx
dx test --filter "first case" pick.test.dx
dx test --filter "first case" pick.test.dx
dx test pick.test.dx
```

Both runs print `42`.
Each filtered test prints `first` and reports one passing case.
The full run also writes `second` to standard error and reports two passing cases.
Change `42` to `43` in `state.dx` and repeat the commands.
The program prints `43` and each selected test fails on every run.
Restore `42` to make both cases pass again.

### Supply a host function at run time

In an empty directory, save this module as `stock.dx`.
It supplies the number of boxes available today.

```dx
; Reports how many boxes are available.
(export/fn available [] i32/T 7)
```

Save the following command as `check.dx`.
Each box holds two rows of three items.
The compiler calculates the capacity of a box and the command asks the host for the box count.

```dx
(import std/cli)

; Reads the count from the module supplied by the caller.
(import/fn available "stock" "available" [] i32/T)

; Prints the total capacity.
(fn main [] unit/T
  (cli/println (* (available) (compile (* 2 3)))))
```

Build the command once and supply its `stock` import when starting Wasmtime.
You can also save the command as [WAT](../spec/launcher.md#single-file-publication) with wasm-tools installed.

```sh
dx build check.dx -o check.wasm
dx build --module stock.dx -o stock.wasm
wasmtime run --preload stock=stock.wasm check.wasm
dx build check.dx --format wat -o check.wat
wasmtime run --preload stock=stock.wasm check.wat
```

Both commands print `42`.
Change the count to `8` and rebuild only `stock.wasm` to see `48` from the same command.
`dx run check.dx` cannot provide the custom `stock` import.

# Use dX outside the checkout

[Documentation](../index.md#walkthroughs) · [Quick start](../../README.md#quick-start) · [Glossary](../glossary.md)

The [quick installer](../../README.md#quick-install) requires curl, tar and gzip in addition to the runtime prerequisites.
It uses sha256sum and flock on Linux and the system shasum and Perl on macOS.
On Linux amd64 with wasm-tools and GNU mv, the current installer runs without Node.
The v0.3.0 launcher runs its bundled updater with Node.js 26.
To upgrade without Node, rerun the quick installer from the main branch.
The installer verifies the compiler with wasm-tools before exercising the packaged launcher.
Without wasm-tools the installer uses Node.js 26 or later.
Some commands still use Node, including dependency downloads, documentation tests and sessions requiring library manifests.

The installer places a launcher at `~/.local/bin/dx` and refuses to replace an unrelated executable.
Add `~/.local/bin` to your shell’s search path for future sessions.
Unset `DX_COMPILER` to use the bundled compiler.

```sh
dx help run
dx help std
dx help std/array
dx help std/array/maybe-get
dx help --search truncate
dx upgrade
```

Help reads signatures and Markdown from the installed library without starting the compiler.
In a source checkout, try `./dx help std/array/get` or `./dx help 'std/i64/*'` to see built-in operations that need no import.

The installer and updater download the archive and its SHA-256 checksum from the same GitHub release channel.
They check the archive and compile a small example before switching the launcher.
Previously installed toolchains remain under `~/.local/share/dx/toolchains` so running commands can finish.
Source checkouts and manually unpacked bundles are managed separately.

## Native sessions on Linux amd64

Bundles after v0.3.0 include the sources for the native session hosts.
To build them during installation, export `WASMTIME_C_API` with the absolute path to the unpacked Wasmtime v48.0.11 C API SDK before running the quick installer.
Install wasm-tools and a C compiler available as `cc` or set `CC` to the compiler executable.
If you already installed a bundle with those sources, set the same variables and run `dx upgrade` to add the hosts.

The installer builds and checks the hosts before switching the launcher.
Keep the SDK configured for future release upgrades.
If setup fails, the old launcher stays active.
An unchanged release with the hosts already installed skips compilation.

## Install the dX skill

The [dX skill](../../plugins/dx-language/skills/dx/SKILL.md) teaches a coding agent how to find library functions, preview structural edits and test changes in your project.
It uses the dX command installed by the [quick installer](../../README.md#quick-install).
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

To create the same tool directory from a checkout, use a trusted standalone compiler that matches these sources.
The destination must be new.
You can move the whole directory and add it to your shell’s search path.

```sh
node tools/distribute.mjs "$(node tools/local-compiler.mjs)" "$HOME/dx-tools"
export PATH="$HOME/dx-tools:$PATH"
unset DX_COMPILER
dx run app/hello.dx "Hello from the bundle!"
```

The bundle uses its own `lib/dx.wasm`.
It includes the standard library, source tools, parser and launcher.
Keep the directory writable for caches and put your programs elsewhere.
To store dX caches elsewhere, set `DX_CACHE_DIR` to an absolute directory that only you control.
The command and Wasm test runners automatically use disposable caches under the system temporary directory.
Bash, Node.js and Wasmtime are still required.
Git dependencies, WAT output and native builds need their usual additional tools.

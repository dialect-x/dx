# dX

[Try dX in your browser](https://dialect-x.com/) · [Documentation](docs/index.md) · [Glossary](docs/glossary.md) · [Public domain · CC0 1.0](#license) · [Source](https://github.com/dialect-x/dx) · [Releases](https://github.com/dialect-x/dx/releases) · [Roadmap](docs/spec/milestones.md#release-roadmap)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://dialect-x.com/brand/mascot-dark.svg">
  <img align="right" width="122" src="https://dialect-x.com/brand/mascot-light.svg" alt="The leaping dialect-X lynx">
</picture>

dX is a general-purpose, statically typed language that compiles S-expressions directly to WebAssembly GC (WasmGC).
We want dX to feel natural for a one-off script or an everyday tool and to scale to reusable libraries, embedded plugins, production services and complex applications such as games.

## Quick install

```sh
curl -fsSL https://raw.githubusercontent.com/dialect-x/dx/main/install.sh | bash
```

Run `dx` in a terminal, try `(+ 20 22)` and press Ctrl-D to exit.
Use `dx --help` to list commands and `dx upgrade` (also `dx update`) to update dX.
From v0.54.0, a fresh installation supplies [private Wasmtime](docs/guide/installation.md#choose-the-host-tools) if it is missing.
For a system installation on macOS, use [`brew install wasmtime`](https://formulae.brew.sh/formula/wasmtime).
[Save an offline installation](docs/guide/installation.md#save-dx-for-an-offline-machine) to take dX and the host tools to another machine.

[Review the installer](install.sh) · [Install for one project](docs/guide/installation.md#install-dx-for-one-project) · [Requirements and manual installation](docs/guide/installation.md) · [Another command named dx](docs/guide/installation.md#keep-another-dx-command)

---

## VS Code

[Install dialect-X](docs/guide/installation.md#set-up-an-editor) for syntax highlighting, diagnostics, completion, go to definition and call hierarchy on desktop or the web.

```sh
code --install-extension dialect-x.dialect-x
```

Use `code-insiders` for VS Code Insiders.
You can also [install from a VSIX](docs/guide/installation.md#set-up-an-editor).
Editing works offline.
[Find a workspace package](plugins/vscode/README.md#find-a-workspace-package) with **dX: Find Workspace Package...** in dialect-X 0.15.0 or later.
With dialect-X 0.16.0, [jump to a dependency or find its callers](releases/v0.56.0.md#navigate-editable-dependencies) as you edit.
[Start a project](plugins/vscode/README.md#start-a-project) and [run it](plugins/vscode/README.md#run-a-command) with unsaved edits.
Your first Wasm build, command or [Test Explorer run](plugins/vscode/README.md#run-tests) offers a separate compiler download.
Other editors can [start the same language server over stdio](plugins/vscode/README.md#use-another-lsp-client).

## Coding agents

Run one command from your project with dX v0.38.0 or later.
For a [project installation](docs/guide/installation.md#install-dx-for-one-project), use `.local/bin/dx` in place of `dx`.
Use `dx upgrade` to update an older managed installation.

| Agent | This project | All your projects |
| --- | --- | --- |
| Codex | `dx skill install` | `dx skill install --global` |
| GitHub Copilot | `dx skill install --copilot` | `dx skill install --copilot --global` |
| Claude Code | `dx skill install --claude` | `dx skill install --claude --global` |

Start a new session and ask the agent to use the [dX skill](plugins/dx-language/skills/dx/SKILL.md) to write and run a test.
See [skill setup](docs/guide/installation.md#install-the-dx-skill) for file locations, other directories and plugin installation with earlier releases.

## Why dX

**WebAssembly is the foundation.**
Our goal is to run the same dX code wherever a host supports the Wasm features it needs, from browsers to servers.
For example, you could write a game’s simulation once, run it on the client and server and let players extend it with sandboxed mods.
We want hosts to grant each extension or AI-generated script only the access it needs, such as reading a document without access to the rest of the filesystem.

**Code, data and tools share one syntax.**
People and AI coding agents can use S-expressions to find, change and test small parts of a program.
Parentheses make the structure explicit, so a reader can find the boundaries of a call without resolving operator precedence.
That makes it easy to build small domain-specific languages like the selector below.
The same selector can query [typed tables](docs/guide/inspection.md#typed-tables-and-reports) without running the program.

Here’s [hello.dx](examples/hello.dx), a complete command that destructures its argument array.

```dx
(import std/cli)

(fn main [] unit/T
  (cli/println
    (match (cli/args)
      ((:array) "Hello from dX!")
      ((:array first :rest) first))))
```

To send the greeting to stderr, preview a change scoped to `main`.

```sh
./dx select '(replace (inside (form fn main) (atom cli/println)) cli/eprintln)' examples/hello.dx
```

The selector skips comments and strings.
Use `--check` to type-check the proposed edit or `--check --write` to apply it only if it passes.

## What works today

- **Static typing** with type inference, generics and traits in the style of Rust and MoonBit.
  Traits can declare associated types.
- **[Host-access checks](.claude/skills/dx/references/language/helper-bounds.md#named-rows)** with `:effects []` for host independence, `:effects [read]` for an imported function and `:effects [(call f)]` for a callback parameter.
  The checker follows known callbacks and concrete trait implementations and shows the call path when a check fails.
- **[Pipelines](.claude/skills/dx/references/language/pipelines.md#first-argument-pipelines)** pass each result to the next function’s first argument.
  For example, `(|> items iter/distinct (iter/take 5) array/of-iter)` collects the first five distinct items from an iterator.
- **Pattern matching** that destructures records, enum variants and arrays, with exhaustiveness checks.
- **[WebAssembly SIMD](.claude/skills/dx/references/numerics/simd.md)** with six lane layouts.
  The [replay example](https://github.com/dialect-x/app/blob/main/app/README.md#replay) advances four points at once and prints a state checksum.
- **[Scripting](docs/guide/scripts.md)** with `#!/usr/bin/env dx`, argument parsing, generated help and explicit grants for host access.
- **[Standard library](std)** with over 100 modules covering collections, parsing, compression, time zones and network protocols.
  [Search the library](https://dialect-x.com/library/), run `dx help std` to browse offline or use `dx help std/array/map` to inspect a function.
- **[Structural tools](docs/guide/inspection.md#finding-and-editing-code)** for tracing references, looking up types and definitions, renaming symbols and repairing missing delimiters.
  Preview a patch and type-check it before writing.
- **Editor support** with [VS Code and LSP](plugins/vscode/README.md), a [Tree-sitter grammar and highlighting queries](tree-sitter-dx) and a [resident checker](docs/guide/scripts.md#keep-a-checker-running).
  Use `dx check --stdio FILE` to inspect unsaved changes and reuse results while dependencies stay unchanged.
- **[Tests](#writing-tests)** that run in source files or Markdown, including generated inputs and reproducible failures.
- **[Self-hosting](docs/guide/compiler.md#bootstrap-the-standalone-compiler)** with a [compiler](compiler) and standard library written in dX.
  A released Wasm seed builds the current compiler, which then reproduces itself byte for byte.
- **[Installation and upgrades](#quick-install)** on Linux and Apple Silicon macOS.
  Run `dx upgrade` to update the launcher, compiler and standard library together.

We aim for fast parsing, short [edit and check cycles](bench/editor.md#editor-check-latency) and small binaries.
Syntax and APIs are still evolving.
The latest release is [v0.58.0](https://github.com/dialect-x/dx/releases/latest).
[Run a project command from another directory](releases/v0.58.0.md) and resume a suspended report.
[Run the same report from a pipe or an editable prompt](releases/v0.57.0.md) and build a native command.
[Trace a dependency and try removing it offline](releases/v0.56.0.md) before changing a project.
[Find a package and try an import](releases/v0.55.0.md) before accepting a dependency.
[Set up an offline project](releases/v0.54.0.md) and [use the same compiler in VS Code](plugins/vscode/README.md#install-a-compiler-offline).
[Find unread names in a draft](releases/v0.47.0.md) and preview a fix in the terminal or your editor.
[Explore a function at the prompt](releases/v0.46.0.md) and complete its arguments in the editor.
[Find a command or project target](releases/v0.45.0.md), complete arguments with Tab and check your installation.
[Preview the tests affected by Git changes](releases/v0.44.0.md) and follow edits in the terminal or VS Code.
[Run one typed service](releases/v0.43.0.md) as a command, JSON-RPC method, MCP tool or local HTTP and WebSocket endpoint.
[Find and run the tests affected by an edit](releases/v0.42.0.md) from the terminal or VS Code, even before saving.
[Review and apply a project rename](releases/v0.41.0.md) from the terminal and compare the original and updated builds.
[Check an unsaved API change](releases/v0.40.0.md) and rename an exported function across its callers and tests.
[Follow a call into another file](releases/v0.39.0.md), run a test before saving and build a Wasm command in VS Code.
[Start a command project](releases/v0.38.0.md), test an edit and share a single Wasm file.
[Play Dusk Ferry offline](releases/v0.37.0.md) and replay the same voyage in Wasmtime.
[Retry a failed check](releases/v0.36.0.md) on an editable service with independent test and lint workers.
[Preview and install a dependency update](releases/v0.35.0.md) while keeping the original files available for comparison.
[Use a dX record in Wasm](releases/v0.34.0.md) and swap the provider without recompiling the client.
[Review a package update](releases/v0.33.0.md) while the active project continues using its original dependencies.
[Share a price across interfaces](releases/v0.32.0.md) and check a client against a proposed component update offline.
[Build a native host offline](releases/v0.31.0.md) and try a change to its source packages before accepting a new lock.

Declarations are private by default.
For existing code, use the [one-time converter](releases/v0.26.0.md#upgrading-from-v0250) and check the public API before upgrading downstream projects.

See the [language reference](spec.md) and the [release roadmap](docs/spec/milestones.md#release-roadmap) for changes by version.

## Quick start

To run dX outside the repository, use the [quick install](#quick-install).
For a fresh checkout, install Wasmtime 48, [wasm-tools](https://github.com/bytecodealliance/wasm-tools) and curl.
Use Bash 5 on Linux amd64 or ARM64 and the system Bash on Apple Silicon macOS.
The quick start works without Node.
The [full integration suite](docs/guide/compiler.md) also uses Node.js 26.
On Apple Silicon, use the [aarch64 macOS build of Wasmtime 48.0.11](https://github.com/bytecodealliance/wasmtime/releases/download/v48.0.11/wasmtime-v48.0.11-aarch64-macos.tar.xz) and put the extracted `wasmtime` executable on your `PATH`.
This build cannot execute Wasm stack switching.
[Native packaging](docs/guide/scripts.md#native-build-tools) and directory grants for source scripts work on Linux x86-64, Linux ARM64 and Apple Silicon macOS.
With v0.16.0 or later, you can [run and capture child processes](docs/guide/cli.md#run-a-child-process) on all three platforms.
Interactive children require Linux.
With v0.36.0 or later you can [serve and call a loopback service](docs/guide/rpc.md#connect-over-tcp) on all three platforms.
Restricted Wasm commands require Linux x86-64.
Run these commands from the repository root.

```sh
tools/seed.sh
./dx run examples/hello.dx "Hello, dX!"
./dx test README.md
```

The first command uses Bash, curl, link and either sha256sum or shasum.
It downloads the [compiler seed](tools/seed.txt) and checks its SHA-256 digest against the value recorded in this checkout.
The launcher builds the current compiler from source on first use and caches it.
Skip the download if you already have a compatible `lib/dx.wasm`.
If your checkout still uses the v0.25.0 binary, [update its reader](docs/guide/compiler.md#update-an-existing-checkout) before testing compiler changes.
To build and verify both compiler interfaces without Node, start with [`tools/bootstrap.sh`](docs/guide/compiler.md#bootstrap-the-standalone-compiler) in a fresh checkout.
The same command accepts a local seed for offline builds.

Try [testing a library edit before saving it](docs/guide/inspection.md#test-a-module-before-saving-it).
The example uses `--stdin-import` and `dx select --check --test`, available since [v0.16.0](releases/v0.16.0.md).

The [hello script](examples/hello.dx) prints its first argument.
Edit [built-in commands and offline templates](examples/README.md) in this checkout.
Run the [standalone applications](https://github.com/dialect-x/app) from their own repository with an installed `dx`.
Try [building a command](docs/guide/scripts.md), [writing tests](#writing-tests) or [exploring the compiler](docs/guide/compiler.md).

Run `./dx` in a terminal to try expressions in a fresh scope each time.
With v0.46.0 or later, enter [`:help`](.claude/skills/dx/references/commands/evaluate.md#explore-the-prompt) to find functions, import modules and inspect types.
Try `:take 3 (iter/range 0 100)` to see `[0 1 2] : (array/T i32/T)`.
Use `./dx eval` to evaluate input from a pipe or file.
The `...` prompt waits for a closing delimiter.
Press Ctrl+C to discard unfinished input or interrupt a running expression.
Start with `./dx eval --timeout 100` to give each expression 100 milliseconds to run.
Try `./dx eval --import std/path '(path/resolve "src/lib" "../main.dx")'` to get `"src/main.dx" : text/T`.
Use `./dx eval --type '(lambda [(x i32/T)] (+ x 1))'` to infer `(-> i32/T i32/T)` without executing any code in the expression.

```console
$ ./dx eval
dx> (let x 6
...   (* x 7))
42 : i32/T
dx> (= 42 42)
true : bool/T
dx> (byte-array/literal 0 10 255)
[0x00 0x0a 0xff] : byte-array/T
dx> (array/literal _ 3 5 8)
[3 5 8] : (array/T i32/T)
dx> (array/repeat (array/literal _ 1 2) 2)
[[1 2] [1 2]] : (array/T (array/T i32/T))
```

Use `./dx eval '(+ 20 22)'` for one expression or [`./dx eval --stdio`](.claude/skills/dx/references/commands/evaluate.md) for a stream of typed JSON replies.

To inspect the generated code, [build a Wasm module and recover its dX source](docs/guide/wasm.md).

## Namespaces

Start with a small [inline namespace](.claude/skills/dx/references/language/namespaces.md).
Declarations are private by default.
Use [`export/fn`](.claude/skills/dx/references/language/namespaces.md#source-exports) to let another namespace call a function.

```dx
(namespace math
  (export/fn twice [(x i32/T)] i32/T (+ x x)))

(test "double a number" (= (math/twice 21) 42))
```

To split the code into files, move the function into `math.dx` and replace the namespace declaration with `(import math)`.
The test stays unchanged.
To share a namespace across checkouts, declare a [local library](.claude/skills/dx/references/language/namespaces.md#local-libraries) in `lib.dx`.
Browse [independent packages](https://github.com/dialect-x/pkg), including [static HTML views](https://github.com/dialect-x/pkg/tree/main/stable/web/html).
The checkout includes [pinned sources](support/README.md#offline-packages) for offline builds and tests.
The provider chooses which namespaces to expose.
The caller chooses a dependency name and can then write `(import numbers/math :as m)`.

With the self-hosted compiler you can name a [command target](.claude/skills/dx/references/commands/targets.md#named-commands) in `lib.dx`.
For example, put this manifest beside a copy of [hello.dx](examples/hello.dx).

```lisp
(library "demo"
  (target greet (command "hello.dx")))
```

From that directory, run `dx run --target greet "Hello!"` or build it with `dx build --target greet -o greet.wasm`.

Run `./dx deps DIR` to see the [resolved dependency graph](.claude/skills/dx/references/commands/dependencies.md) for a directory containing `lib.dx`.
Use `--json` before the directory to pipe it into another tool.

With dX v0.50.0 or later, [try your first packages](docs/guide/first-package.md) with `dx new` and a proposed dependency graph.
The walkthrough builds an HTML greeting, sends it to a clean project and compares the resulting Wasm offline.

Use a [pinned Git dependency](.claude/skills/dx/references/commands/dependencies.md#fetching-pinned-git-libraries) to share an exact revision.
Run `./dx fetch DIR` explicitly and commit `dx.lock` alongside `lib.dx`.
On a fresh checkout use `./dx fetch --locked DIR` to reproduce the complete graph.
With the snapshots installed, dX can check, build and run the program offline.

Use `dx deps --compare-lock previous.lock` to [review a Git package update](docs/guide/package-updates.md) offline.
The [invoice example](releases/v0.17.0.md) shows how a change to a dependency can alter a price while the catalog itself stays the same.

## Writing tests

A named test contains a boolean expression.
Save this as `math.test.dx`.

```dx
(fn next [(n i32/T)] i32/T (+ n 1))

(test "next increments once"
  (= (next 41) 42))
```

```sh
./dx test
./dx test --list
./dx test README.md
./dx test --filter integer tests/argument.test.dx
```

On Linux amd64, `./dx test` uses up to 12 compiler workers by default and up to 24 when more than 16 selected suites need compilation.
Available CPUs and memory can lower these limits.
Spare workers can run independent tests from a large suite with no Wasm imports.
Each case gets a fresh instance and results appear in discovery order.
Use `./dx test --jobs 1` for serial compilation and execution.

Add a seed binder to run a property over 100 cases with fresh Wasm state.
For example, `(test "double negation" [n] (= (- 0 (- 0 n)) n))`.
Use `--seed` and `--cases` to replay or expand a run.
The [generated array test](tests/random.test.dx) uses [std/gen](.claude/skills/dx/references/standard-library/generation.md#typed-generators) to check binary search against a linear count.

Pass a Markdown file explicitly to run [documentation tests](.claude/skills/dx/references/commands/tests.md#testing-markdown).
Each fenced `dx` example with a named test runs independently.
Directory runs discover `*.test.dx` recursively.
Pass a file explicitly to run tests alongside library code.
A failed test reports the file, line, column and original expression.
Write the actual value first and the expected value second.
Numeric and text equality report both.
Use `equal/same` for collections and custom types with `text/Display` to see their values on failure.
When a test ends in `and`, the first false operand supplies these details if it is a supported comparison.
See the [test reference](.claude/skills/dx/references/commands/tests.md) and the [CLI parser tests](tests/argument.test.dx).

## Guides

Run the examples from the checkout root.
The [documentation index](docs/index.md) links to the language, standard library and compiler references.

| Build or explore | Walkthrough |
| --- | --- |
| A script or command | [Run scripts](docs/guide/scripts.md) · [Write a CLI](docs/guide/cli.md) |
| Files and services | [Filter streams](docs/guide/filters.md) · [Serve JSON-RPC and HTTP](docs/guide/rpc.md) |
| Source and project data | [Inspect code, edit forms and query tables](docs/guide/inspection.md) |
| A Wasm host or editor | [Build a module](docs/guide/wasm.md) · [Build a WASI component](docs/guide/component.md) · [Embed the compiler](docs/guide/embedding.md) |
| A local toolchain | [Install outside the checkout](docs/guide/installation.md) · [Rebuild the compiler](docs/guide/compiler.md) |

The [live spec](spec.md) tracks implemented behavior, [design goals](spec.md#design-goals) and the next milestone.
The [benchmark guide](bench/README.md) describes compiler and runtime workloads.

## License

The [authors](AUTHORS.md) dedicate dX and its documentation to the public domain under [CC0 1.0 Universal](LICENSE).
We accept contributions under the same dedication.
Please add your name or GitHub handle to [AUTHORS.md](AUTHORS.md) with your first contribution.

Third-party material keeps its own license.
The tables in [std/character](std/character.dx), [std/grapheme](std/grapheme.dx) and [std/unicode](std/unicode.dx) derive from the [Unicode 17.0.0 Character Database](https://www.unicode.org/Public/17.0.0/ucd/) under the [Unicode License v3](unicode-license.txt).

The [WebAssembly specification test fixtures](tests/fixtures/wasm-spec) are distributed under [Apache 2.0](tests/fixtures/wasm-spec/LICENSE).

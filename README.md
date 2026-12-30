# dX

[Documentation](docs/index.md) · [Glossary](docs/glossary.md) · [Public domain · CC0 1.0](#license) · [Source](https://github.com/dialect-x/dx) · [Releases](https://github.com/dialect-x/dx/releases) · [Roadmap](docs/spec/milestones.md#release-roadmap)

dX is a general-purpose, statically typed language that compiles S-expressions directly to WebAssembly GC (WasmGC).
We want dX to feel natural for a one-off script or an everyday tool and to scale to reusable libraries, embedded plugins, production services and complex applications such as games.

## Quick install

Install the latest [release](https://github.com/dialect-x/dx/releases/latest) for your user with Bash and [Wasmtime 48](#quick-start).
Use Bash 5 and GNU mv on Linux or the system Bash and Perl on Apple Silicon macOS.
On macOS with Homebrew, run [`brew install wasmtime`](https://formulae.brew.sh/formula/wasmtime) if the runtime is missing.
If Deno or another program already supplies a `dx` command, [check the command path](docs/guide/installation.md#keep-another-dx-command) first.
On ARM64, use v0.15.0 or later for native builds and provider composition.
When [upgrading from v0.15.0](docs/guide/installation.md#upgrading-from-v0150), restart open sessions and update paths into the former `pkg/` directory.
When [upgrading from v0.14.0](docs/guide/installation.md#upgrading-from-v0140), rebuild both sides of a Wasm import if they exchange `glob/T` or `semver/T`.
For releases through v0.13.0, use Linux amd64 with wasm-tools or Apple Silicon macOS to work without Node.
Install [wasm-tools](https://github.com/bytecodealliance/wasm-tools) for component builds, source maps or the optional native hosts on Linux amd64.
To [upgrade from v0.3.0](docs/guide/installation.md#upgrading-from-v030) or an Apple Silicon release before v0.9.0 without Node, rerun the installer below.
For projects from v0.3.0 or v0.4.0, [rename library manifests](docs/guide/installation.md#upgrading-older-libraries) to `lib.dx` when upgrading to v0.5.0 or later.
See the [installation guide](docs/guide/installation.md#working-without-node) for portable commands and the Linux native hosts.

```sh
curl -fsSL https://raw.githubusercontent.com/dialect-x/dx/main/install.sh | bash
export PATH="$HOME/.local/bin:$PATH"
dx help
```

Try an expression with `dx eval '(+ 20 22)'`.
From a current checkout, run `./dx` in a terminal to enter the interactive evaluator and press Ctrl-D to exit.
Browse the standard library offline with `dx help std`.
Run [`dx --version`](docs/guide/installation.md#identify-the-compiler) to print the selected compiler's SHA-256 and its release when known.
Search with `dx help --search map` and open a function’s signature and documentation with `dx help std/array/map`.
Pipe `dx help --sexp std/array` into `dx select --forms '(form fn)' -` to list public function signatures.
Use `dx help run` for command options.
With dX v0.23.0 or later, `dx run --list-examples` lists the [installed CSV and JSON filters](docs/guide/installation.md#run-an-installed-example).
With dX v0.24.0 or later, [copy an editable project](docs/guide/installation.md#copy-an-example-to-edit) with `dx example extension edit`.
With dX v0.26.0 or later, try [one library with two public interfaces](docs/guide/library.md#try-both-implementations) with `dx example limits demo`.
With dX v0.29.0 or later, use `dx example shapes demo` to [replace a dX library with Rust](docs/guide/record-exchange.md) while keeping the same client binary.
With dX v0.32.0 or later, use `dx example market demo` to [pass one price between two interfaces](docs/guide/shared-types.md) and try a Rust implementation.
With dX v0.30.0 or later, use `dx example shipping demo` to [exchange typed errors with a native C provider](docs/guide/typed-errors.md).
Run `dx upgrade` to update the compiler, launcher and standard library together.

With a managed launcher from v0.13.0 onward, use [`dx upgrade --check`](docs/guide/installation.md#check-for-a-different-release) to compare the installed archive with the latest release.
To repeat a build with a known toolchain, [select a release](docs/guide/installation.md#install-a-specific-release) with `dx upgrade --release vX.Y.Z` and optionally supply a saved archive digest.
To [install offline](docs/guide/installation.md#install-from-a-saved-archive), supply both the version and the archive digest and add `--archive FILE`.
For older installations, use the same options with [`bash install.sh`](install.sh).

[Review the installer](install.sh) or [install manually](docs/guide/installation.md#manual-installation).
For coding agents, [install the optional dX skill](docs/guide/installation.md#install-the-dx-skill).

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

Here’s [hello.dx](support/app/hello.dx), a complete command that destructures its argument array.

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
./dx select '(replace (inside (form fn main) (atom cli/println)) cli/eprintln)' support/app/hello.dx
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
  Run `dx help std` to browse offline or `dx help std/array/map` to inspect a function.
- **[Structural tools](docs/guide/inspection.md#finding-and-editing-code)** for tracing references, looking up types and definitions, renaming symbols and repairing missing delimiters.
  Preview a patch and type-check it before writing.
- **Editor support** with a [Tree-sitter grammar and highlighting queries](tree-sitter-dx) and a [resident checker](docs/guide/scripts.md#keep-a-checker-running).
  Use `dx check --stdio FILE` to inspect unsaved changes and reuse results while dependencies stay unchanged.
- **[Tests](#writing-tests)** that run in source files or Markdown, including generated inputs and reproducible failures.
- **[Self-hosting](docs/guide/compiler.md#bootstrap-the-standalone-compiler)** with a [compiler](compiler) and standard library written in dX.
  A released Wasm seed builds the current compiler, which then reproduces itself byte for byte.
- **[Installation and upgrades](#quick-install)** on Linux and Apple Silicon macOS.
  Run `dx upgrade` to update the launcher, compiler and standard library together.

We aim for fast parsing, short [edit and check cycles](bench/editor.md#editor-check-latency) and small binaries.
Syntax and APIs are still evolving.
The [latest release](https://github.com/dialect-x/dx/releases/latest) is v0.36.0.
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
./dx run support/app/hello.dx "Hello, dX!"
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

The [hello script](support/app/hello.dx) prints its first argument.
Develop examples in [dialect-x/app](https://github.com/dialect-x/app) with an installed `dx`.
The compiler checkout includes [pinned sources](support/README.md#offline-applications) for offline tests and packaging.
Try [building a command](docs/guide/scripts.md), [writing tests](#writing-tests) or [exploring the compiler](docs/guide/compiler.md).

Run `./dx` in a terminal to try expressions in a fresh scope each time.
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
For example, put this manifest beside a copy of [hello.dx](support/app/hello.dx).

```lisp
(library "demo"
  (target greet (command "hello.dx")))
```

From that directory, run `dx run --target greet "Hello!"` or build it with `dx build --target greet -o greet.wasm`.

Run `./dx deps DIR` to see the [resolved dependency graph](.claude/skills/dx/references/commands/dependencies.md) for a directory containing `lib.dx`.
Use `--json` before the directory to pipe it into another tool.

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

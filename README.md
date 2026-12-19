# dX

[Documentation](docs/index.md) · [Glossary](docs/glossary.md) · [Public domain · CC0 1.0](#license) · [Source](https://github.com/dialect-x/dx) · [Releases](https://github.com/dialect-x/dx/releases)

dX is a general-purpose, statically typed language that compiles S-expressions directly to WebAssembly GC (WasmGC).
We want dX to feel natural for a one-off script or an everyday tool and to scale to reusable libraries, embedded plugins, production services and complex applications such as games.

## Quick install

On Linux or Apple Silicon macOS with Bash, Node.js 26 and [Wasmtime 48](#quick-start), install the latest [release](https://github.com/dialect-x/dx/releases/latest) for your user.

```sh
curl -fsSL https://raw.githubusercontent.com/dialect-x/dx/main/install.sh | bash
export PATH="$HOME/.local/bin:$PATH"
dx help
```

Browse the standard library offline with `dx help std`.
Search with `dx help --search map` and open a function’s signature and documentation with `dx help std/array/map`.
Pipe `dx help --sexp std/array` into `dx select --forms '(form fn)' -` to list public function signatures.
Use `dx help run` for command options.
Run `dx upgrade` to update the compiler, launcher and standard library together.
[Review the installer](install.sh) or [install manually](#use-dx-outside-the-checkout).
For coding agents, [install the optional dX skill](#install-the-dx-skill).

## Why dX

**WebAssembly is the foundation.**
Our goal is to run the same dX code wherever a host supports the Wasm features it needs, from browsers to servers.
For example, you could write a game’s simulation once, run it on the client and server and let players extend it with sandboxed mods.
We want hosts to grant each extension or AI-generated script only the access it needs, such as reading a document without access to the rest of the filesystem.

**Code, data and tools share one syntax.**
People and AI coding agents can use S-expressions to find, change and test small parts of a program.
Parentheses make the structure explicit, so a reader can find the boundaries of a call without resolving operator precedence.
That makes it easy to build small domain-specific languages like the selector below.
The same selector can query [typed tables](#typed-tables-and-reports) without running the program.

Here’s [hello.dx](app/hello.dx), a complete command that destructures its argument array.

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
./dx select '(replace (inside (form fn main) (atom cli/println)) cli/eprintln)' app/hello.dx
```

The selector skips comments and strings.
Use `--check` to type-check the proposed edit or `--check --write` to apply it only if it passes.

## What works today

- **Static typing** with type inference, generics and traits in the style of Rust and MoonBit.
  Traits can declare associated types.
- **[Host-access checks](.claude/skills/dx/references/language/helper-bounds.md#named-rows)** with `:effects []` for host independence, `:effects [read]` for an imported function and `:effects [(call f)]` for a callback parameter.
  The checker follows known callbacks and concrete trait implementations and shows the call path when a check fails.
- **[Pipelines](.claude/skills/dx/references/language/pipelines.md#first-argument-pipelines)** in the current checkout pass each result to the next function’s first argument.
  For example, `(|> items iter/distinct (iter/take 5) array/of-iter)` collects the first five distinct items from an iterator.
- **Pattern matching** that destructures records, enum variants and arrays, with exhaustiveness checks.
- **[WebAssembly SIMD](.claude/skills/dx/references/numerics/simd.md)** with six lane layouts.
  The [replay example](app/README.md#replay) advances four points at once and prints a state checksum.
- **[Scripting](#running-scripts)** with `#!/usr/bin/env dx`, argument parsing, generated help and explicit grants for host access.
- **[Standard library](std)** with over 100 modules covering collections, parsing, compression, time zones and network protocols.
  Run `dx help std` to browse offline or `dx help std/array/map` to inspect a function.
- **[Structural tools](#finding-and-editing-code)** for tracing references, looking up types and definitions, renaming symbols and repairing missing delimiters.
  Preview a patch and type-check it before writing.
- **Editor support** with a [Tree-sitter grammar and highlighting queries](tree-sitter-dx) and a [resident checker](#running-scripts).
  Use `dx check --stdio FILE` to inspect unsaved changes and reuse results while dependencies stay unchanged.
- **[Tests](#writing-tests)** that run in source files or Markdown, including generated inputs and reproducible failures.
- **[Self-hosting](#bootstrap-the-standalone-compiler)** with a [compiler](compiler) and standard library written in dX.
  A released Wasm seed builds the current compiler, which then reproduces itself byte for byte.
- **[Installation and upgrades](#quick-install)** on Linux and Apple Silicon macOS.
  Run `dx upgrade` to update the launcher, compiler and standard library together.

We aim for fast parsing, short [edit and check cycles](bench/README.md#editor-check-latency) and small binaries.
Syntax and APIs are still evolving.
See the [language reference and roadmap](spec.md) for details.

## Quick start

To run dX outside the repository, use the [quick install](#quick-install).
To work from a fresh checkout, use Bash, Node.js 26 and Wasmtime 48 on Linux or Apple Silicon macOS.
On Apple Silicon, use the [aarch64 macOS build of Wasmtime 48.0.11](https://github.com/bytecodealliance/wasmtime/releases/download/v48.0.11/wasmtime-v48.0.11-aarch64-macos.tar.xz) and put the extracted `wasmtime` executable on your `PATH`.
This build cannot execute Wasm stack switching.
Native packaging and the embedded runner for restricted Wasm commands and host grants require Linux x86-64.
Run these commands from the repository root.

```sh
node tools/seed.mjs
./dx run app/hello.dx "Hello, dX!"
./dx test README.md
```

The first command downloads the [compiler seed](https://github.com/dialect-x/dx/releases/tag/v0.2.0) and checks its SHA-256 digest against the value recorded in this checkout.
The launcher builds the current compiler from source on first use and caches it.
Skip the download if you already have a compatible `lib/dx.wasm`.
See [standalone setup](#bootstrap-the-standalone-compiler) for offline builds.

The [hello script](app/hello.dx) prints its first argument.
Try [building a command](#running-scripts), [writing tests](#writing-tests) or [exploring the compiler](#compiler-usage).

With a current standalone compiler, run `./dx eval` to try expressions in a fresh scope each time.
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

To inspect the generated code, [build a Wasm module and recover its dX source](#building-a-wasm-module).

## Namespaces

Start with a small [inline namespace](.claude/skills/dx/references/language/namespaces.md).

```dx
(namespace math
  (fn twice [(x i32/T)] i32/T (+ x x)))

(test "double a number" (= (math/twice 21) 42))
```

To split the code into files, move the function into `math.dx` and replace the namespace declaration with `(import math)`.
The test stays unchanged.
To share a namespace across checkouts, declare a [local library](.claude/skills/dx/references/language/namespaces.md#local-libraries) in `dx.lib`.
The [pkg directory](pkg) contains independently usable libraries developed alongside dX, including [static HTML views](pkg/html).
The provider chooses which namespaces to expose.
The caller chooses a dependency name and can then write `(import numbers/math :as m)`.

With the self-hosted compiler you can name a [command target](.claude/skills/dx/references/commands/targets.md#named-commands) in `dx.lib`.
For example, put this manifest beside a copy of [hello.dx](app/hello.dx).

```lisp
(library "demo"
  (target greet (command "hello.dx")))
```

From that directory, run `dx run --target greet "Hello!"` or build it with `dx build --target greet -o greet.wasm`.

Run `./dx deps DIR` to see the [resolved dependency graph](.claude/skills/dx/references/commands/dependencies.md) for a directory containing `dx.lib`.
Use `--json` before the directory to pipe it into another tool.

Use a [pinned Git dependency](.claude/skills/dx/references/commands/dependencies.md#fetching-pinned-git-libraries) to share an exact revision.
Run `./dx fetch DIR` explicitly and commit `dx.lock` alongside `dx.lib`.
On a fresh checkout use `./dx fetch --locked DIR` to reproduce the complete graph.
With the snapshots installed, dX can check, build and run the program offline.

## Writing tests

A named test contains a boolean expression.
Save this as `math.test.dx`.

```dx
(fn/private next [(n i32/T)] i32/T (+ n 1))

(test "next increments once"
  (= (next 41) 42))
```

```sh
./dx test
./dx test --list
./dx test README.md
./dx test --filter integer tests/argument.test.dx
```

By default, `./dx test` uses up to twelve workers based on available CPUs and memory.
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

## Generating a module reference

In the current checkout, inspect a local module without building it or following its imports.
Pass a symbol for its full documentation or pipe the public signatures into a selector.

```sh
./dx help --file pkg/catalog.dx
./dx help --file pkg/catalog.dx catalog
./dx help --sexp --file - < pkg/catalog.dx | ./dx select --forms '(form fn)' -
```

Run the [manual generator](pkg/README.md#generating-an-api-page) on a dX source file to create a self-contained HTML document.

```sh
./dx run pkg/manual.dx std/comment < std/comment.dx > comment.html
```

Open `comment.html` in a browser to read the module overview, navigate public signatures and follow documentation warnings.
The generator reads [documentation comments](.claude/skills/dx/references/language/syntax.md#documentation-comments) and displays fenced examples without executing them.
Run `./dx test std/comment.dx` separately to check its examples.

## Finding and editing code

Use `./dx type --with-definition std/option.dx --select '(name (form fn))'` to inspect public functions in one check.
The selector picks the name of each function, including generic functions, without matching calls in its body.

To find public functions that return a boolean, pipe the checked types into a second selector.

```sh
./dx type --sexp std/text.dx --select '(name (form fn))' |
  ./dx select --forms '(child (clause :result bool/T) (text))' -
```

This prints the names of functions such as `starts-with` and `contains`.
A boolean parameter alone does not match.

Run [`./dx effects app/hello.dx main`](.claude/skills/dx/references/commands/grants.md#querying-host-access) to trace a function’s host imports without running it.
Try `./dx effects app/serve.dx main respond` to compare the server with its host-independent request handler in one check.

Run `./dx definition tools/find-files.dx 19 20` to find the declaration of `repository/files` in `tools/repository.dx`.
Try `12 69` to trace `problem` back to the match pattern on line 11.
Compare `12 78` and `13 39` to see which record declares each `path` field.

Run `./dx type tools/find-files.dx 9 14` for the signature of `show`, `11 13` for the type of the pattern variable `problem` or `13 39` for the field `path`.
For repeated [type queries](.claude/skills/dx/references/commands/types.md), send `type LINE COLUMN` to `./dx check --stdio FILE`.

With the self-hosted compiler, pass the `start` of an atom from `dx select --json` directly to either command.
For example, the following queries inspect `cli/println` in the same version of the file.

```sh
./dx select --json '(atom cli/println)' app/hello.dx
./dx type app/hello.dx --offset 119
# (-> text/T unit/T)
./dx definition app/hello.dx --offset 119
```

To inspect several occurrences together, use `--select` with a query that returns atoms.
The compiler selects and resolves names in one snapshot, even if the file changes while the command runs.
Each result includes the original UTF-16 span and the inferred type or definition location.

```sh
./dx type tools/find-files.dx --select '(inside (form fn/private show) (atom path))'
# [{"start":292,"end":296,"type":"text/T"},{"start":353,"end":357,"type":"text/T"}]
./dx definition tools/find-files.dx --select '(inside (form fn/private show) (atom path))'
```

To see which uses belong to one binding, select a single occurrence.
Here the compiler finds three occurrences of the local `files` and skips the parameter with the same name in another function.

```sh
./dx references tools/find-files.dx --select '(inside (form iter/filter) (atom files))'
```

The search includes the declaration when present and covers only the same spelling in the current file.
For a file-wide view, [`./dx bindings tools/find-files.dx`](.claude/skills/dx/references/commands/analysis.md#binding-snapshots) links local reads to their declarations before optimization.
Use [`./dx calls tools/find-files.dx`](.claude/skills/dx/references/commands/analysis.md#call-snapshots) to see which function a call reaches and which parameter receives each argument.
Add `--bindings` before the filename to [trace results through local names](pkg/README.md#checking-unit-annotations).
For repeated analysis, start `./dx check --stdio FILE` and send `bindings`, `calls` or `calls --bindings` on separate lines.

To preview a local rename, give the same anchor and a new name.
The compiler rechecks the result and rejects a rename that would capture another variable.
This prints the updated file and leaves the original untouched.

```sh
./dx rename tools/find-files.dx --select '(inside (form iter/filter) (atom files))' paths
```

If you already have several starts, pass them with `--offsets` to share one checking pass.
Both commands return a JSON array in request order with `null` for positions that have no answer.
For example, the two `path` fields below have the same type but belong to different records.

```sh
./dx select --json '(atom path)' tools/find-files.dx
./dx type tools/find-files.dx --offsets 292 353
# ["text/T","text/T"]
./dx definition tools/find-files.dx --offsets 292 353
```

Use `--with-definition` to get both answers from the same check.
Each JSON row includes `type` and `definition`, either of which can be `null`.
A selector also returns the matching atom’s `start` and `end` offsets.

```sh
./dx type --with-definition tools/find-files.dx --offsets 292 353
./dx type --with-definition tools/find-files.dx --select '(atom path)'
```

Use `./dx search -l 'std/digraph'` for a repository-wide literal search or `./dx search 'digraph/connect' tools` for lines under one directory.
Use `./dx search -i STRASSE` to find spellings such as `Straße` and print the original lines.

Use [structural editing](.claude/skills/dx/references/commands/select.md) to find calls and preview changes without matching comments or string contents.

```sh
./dx select '(inside (form fn main) (form cli/println))' app/hello.dx
./dx select '(replace (inside (form fn main) (atom cli/println)) cli/eprintln)' app/hello.dx
```

Use `any` to inspect several names in one pass.
Each occurrence appears once in source order, even when it matches multiple alternatives.

```sh
./dx select --forms '(any (form fn map) (form fn scan))' std/iter.dx
./dx type app/hello.dx --select '(any (atom main) (atom cli/println))'
```

Use `(remove SELECTOR)` to delete matching forms while keeping the surrounding text.
Combine removals and replacements in a patch to preview several edits against the same source.
The following command changes the output stream and renames both occurrences of `first`.

```sh
./dx select --check '(patch (replace (atom cli/println) cli/eprintln) (replace (atom first) greeting))' app/hello.dx
```

Add `--write` before the patch to apply it to one file after the complete revision passes type checking.
If two rules target overlapping ranges, the entire patch fails and the file stays unchanged.

Use `--source` to pipe the revised program into another command without changing the file.

```sh
./dx select --source '(replace (atom cli/println) cli/eprintln)' app/hello.dx |
  ./dx fmt - |
  ./dx check -
```

Use `./dx select --spans '(path 1)' app/hello.dx` to see the enclosing declaration and token at UTF-16 offset 1.
The output is a stream of `(span "FILE" START END)` records, so an editor can request context without copying the text of every ancestor.

For [repeated lookups and previews](.claude/skills/dx/references/commands/selectors.md#selector-sessions), send one selector per line to `./dx select --stdio compiler std`.
Each reply contains matching records or a diagnostic.
The session notices file edits and reuses unchanged syntax trees.

Add `--write` before the patch to edit one file.
For a missing closing delimiter, preview `./dx fix FILE` before using `./dx fix --write FILE`.

## Exploring dependencies and data

Find the modules affected by a change to `std/json` or inspect just one file in a directory.
The [import report](compiler/dependency.dx) reads dX files under the granted directory and visits each namespace once, including in cycles.
Use `--reverse` with several starting namespaces to find their dependents in one traversal.
Use `--prefix std` to give those files their `std/` names and `--direct` to limit the report to immediate neighbors.

```sh
./dx run --read-dir std compiler/dependency.dx --prefix std --reverse std/json std/csv
./dx select '(inside (file "websocket.dx") (form fn advance))' std
printf '%s\n' '{"build":{"target":"wasm-gc"}}' | ./dx run tools/json-sexp.dx | ./dx select '(form field "target")' -
```

To list the WIT directories used by application targets, pipe the matching manifest forms into a dX script.

```sh
./dx select --forms '(inside (file "dx.lib") (form world))' app | ./dx run tools/sexp-query.dx path
```

The [tagged tree reader](std/sexp.dx) uses [typed parser combinators](.claude/skills/dx/references/standard-library/parsing.md#typed-parser-combinators).
Pipe a tree into the [query command](tools/sexp-query.dx) to print every matching subtree in preorder.

```sh
printf '%s\n' '{"prices":[1.00,2.50]}' | ./dx run tools/json-sexp.dx | ./dx run tools/sexp-query.dx number
```

Use `--records` to select only top-level records and preserve their exact spelling, including escapes and internal line breaks.

```sh
printf '%s\n' '(item  "a\u0062") (skip (item "nested"))' | ./dx run tools/sexp-query.dx --records item
```

See [directory and data queries](.claude/skills/dx/references/commands/search.md#directory-and-data-queries) for the traversal rules and JSON adapter.

## Typed tables and reports

The [test catalog](tools/test-group.dx) stores rows as dX values.
Its `Row` struct defines the columns.
The [report command](tools/test-report.dx) imports a filtered view and prints CSV.
The selector can inspect the same data without running the module.

```sh
./dx run tools/test-report.dx list --help
./dx run tools/test-report.dx show args
./dx run tools/test-report.dx list protocols
./dx run tools/test-report.dx --format names list streams protocols
./dx run tools/test-report.dx show csv -fcsv
./dx select '(column (where (rows Row) area (variant Area Protocols)) name)' tools/test-group.dx
```

To try completion, run the command for your shell from the repository root.

| Shell | Command |
| --- | --- |
| Bash | `source tools/test-report.bash` |
| Zsh (after `compinit`) | `source tools/test-report.zsh` |
| Fish | `source tools/test-report.fish` |

Type `test-report show arg` and press Tab to complete the group name.
Try `test-report --format=` followed by two Tabs for the available formats.
This only configures the current shell.
See [adding completion to your own command](.claude/skills/dx/references/commands/completion.md).

See [typed tables](.claude/skills/dx/references/commands/search.md) for filtering and patching individual cells.

## Running scripts

With a current checkout on your `PATH`, save this script as `greet` or `greet.dx`.
Use LF line endings so the operating system can find the interpreter.

```dx
#!/usr/bin/env dx
(import std/cli)

; Greets the caller.
(fn main [] unit/T (cli/println "Hello from dX!"))
```

```sh
chmod +x greet
./greet
```

Arguments after the script name go to `cli/args`.
For explicit host access, put grants before the filename as in `dx run --env USER greet`.
You can also use `dx check greet` and `dx build greet`.

The [hello script](app/hello.dx) prints its first argument and has a greeting for the no-argument case.
Commands automatically omit unreachable functions, types and text literals.
Public dX helpers stay available to other dX modules.
Use `export` or `export/values` to expose additional Wasm entry points.
See the [command size measurements](bench/README.md#command-size).

To compile generated command source without saving it first, pipe it to `./dx build -`.
For example, `./dx build - --format wat < app/hello.dx` prints the command as WebAssembly text.
Use `-o FILE` to save the result and `--workspace DIR` before `-` to allow local imports.

For a library called by a Wasm host, use `./dx build --module FILE.dx`.
A module needs no `main` and adds no command wrapper.
See the [embedded text extension](#embed-a-text-extension) and the [module round trip](#building-a-wasm-module).
To expose a typed interface to a component host, declare a [component target](wit/README.md#motion) with a versioned WIT world.
From `app/motion`, run `../../dx build --workspace ../.. --target motion` with wasm-tools on the search path.

```sh
./dx fmt --check app/hello.dx
./dx check app/hello.dx
./dx run app/hello.dx "hello 🙂"
./dx build app/hello.dx -o hello.wasm
wasmtime run -W gc=y,function-references=y,tail-call=y hello.wasm "hello 🙂"
```

On Linux x86-64, [inspect and run a built Wasm command](.claude/skills/dx/references/commands/grants.md) with explicit WASI and native grants.
The restricted linker currently accepts a monotonic clock read, a random-number operation and a SQLite version probe.
Use the source runner above for Preview 1 scripts such as Hello World.

The self-hosted compiler emits Wasm directly.
In the [command size benchmark](bench/README.md#command-size), an empty `(fn main [] unit/T ())` takes 49 bytes and a fixed greeting takes 2,051 bytes.
Adding unused imports of the JSON and WebSocket libraries leaves the greeting byte for byte unchanged.

For repeated edits, keep `./dx build --stdio app/hello.dx -o hello.wasm` running.
For a library or plugin, keep `./dx build --module --stdio FILE.dx` running instead.
Type `build` and press Enter after each save.
Restart the session after changing the compiler itself.
The [build session](.claude/skills/dx/references/commands/check.md#build-sessions) reports success or a diagnostic as one JSON line and keeps the last successful output on failure.

The standalone launcher reuses compiled Wasm across runs and builds without source maps.
It checks the compiler, workspace and source contents before each reuse.
Arguments, input and runtime permissions still apply separately to each run.
See [warm command measurements](bench/README.md#warm-command-launches).

Use `./dx run --source-map script.dx` to see dX source locations after a Wasmtime trap.
The original backtrace stays on stderr.
A mapped run leaves no sidecar on disk.
Put the flag before the script name so it goes to the launcher.

Add `--source-map` to a portable build to map Wasm byte offsets back to dX.
Copy the offsets from a runtime backtrace into [`dx locate`](.claude/skills/dx/references/commands/wasm.md#source-maps).
For example, if the first two frames report `0x2c0` and `0x7ab`, run `./dx locate 0x2c0 0x7ab < hello.wasm.map`.
Use the map from the same build.
Each output line gives a source path, line and column or `unmapped` for a frame without dX source.

For repeated checks from an editor, start `./dx check --stdio FILE`, send a line containing `check` after each save and read one JSON reply.
For unsaved edits, send `check-source` followed by a JSON string with the complete source on the same line.
Each revision uses the file’s import paths and applies only to that request.
Append a query to inspect the revision without saving it.

```sh
./dx check --stdio app/hello.dx <<'EOF'
check-source "(fn answer [] i32/T 42)" type --with-definition --select (atom answer)
check
EOF
```

The process exits on EOF.
[Command reference](.claude/skills/dx/references/commands.md)

| What to distribute | Build command | What the recipient needs |
| --- | --- | --- |
| One module across CPU architectures | `./dx build app/hello.dx -o hello.wasm` | A WasmGC runtime with WASI Preview 1 and tail calls |
| One executable for Linux x86-64 | `./dx build app/hello.dx --format native -o hello` | A compatible Linux x86-64 system with glibc |

The standalone compiler builds portable Wasm directly.
For WAT output and the runtime test suite, install wasm-tools 1.264.0.
Use `--format wat` to inspect the generated command.
Without a library manifest, file imports resolve relative to the entry file.
The command forwards arguments, standard streams and the guest exit status.

Scripts start with an empty guest environment.
Use `./dx run --env LANG script.dx` to make `(cli/env "LANG")` available.
When packaging, `./dx build --env LANG script.dx --format native` records the name and reads its value at launch.

### Writing a CLI

Use [typed argument declarations](.claude/skills/dx/references/commands/cli.md) to generate `-h` and `--help`, validate input and pass values directly to a handler.
Use `cli/combine`, `cli/combine3` or `cli/combine4` for two, three or four inputs.

Save this as `hello.dx`.
The handler receives a boolean and a string.
The default name appears in help automatically.

```dx
(import std/cli)
(import std/text)

(fn greet [(loud bool/T) (name text/T)] unit/T
  (cli/println (text/format (if loud "HELLO" "Hello") ", " name "!")))

(fn main [] unit/T
  (cli/parse-as "hello" "Greet someone."
    (cli/combine
      (cli/flag "loud" "l" "Capitalize the greeting.")
      (cli/optional-or "name" "world" "Who to greet.")
      greet)))
```

```sh
./dx run hello.dx --help
./dx run hello.dx             # Hello, world!
./dx run hello.dx -l Ada      # HELLO, Ada!
./dx build hello.dx -o hello.wasm
```

Pass flags directly after the filename.
Use `--` to treat subsequent words as positional arguments.
For example, `./dx run hello.dx -- -h` greets someone named `-h`.

For a list of positional integers, use `(cli/rest-integers "byte" :min 0 :max 255 :required true)`.
The [UTF-8 decoder](app/utf8-decode.dx) receives the checked values as an array.
Try `./dx run app/utf8-decode.dx 72 105 33` to print `Hi!`.

The [repeat command](app/repeat.dx) declares a required named integer with `(cli/required-integer-option "count" "n" :min 1 :max 100)`.
The handler gets an `i32/T`.
Try the script, then package the same source with its generated help.

```sh
./dx run app/repeat.dx -n2 hello
./dx build app/repeat.dx -o repeat.wasm
wasmtime run repeat.wasm --help
```

The [measure command](app/measure.dx) requires a choice of units.
Run `./dx run app/measure.dx -h` to see the available spellings.
Try `./dx run app/measure.dx -ubytes '🍐'` for 4 or `./dx run app/measure.dx --unit=utf16 '🍐'` for 2.

A single declaration can collect several values.
The [CSV column filter](app/csv-columns.dx) passes `(cli/integers "column" "c" "INDEX" :min 0 :required true)` to `cli/parse-as`.
The handler receives an `(array/T i32/T)` with the column indices in command-line order.

The [multilingual greeting](app/greet.dx) accepts typed language choices.
Try `./dx run app/greet.dx -l -Lfr`.

Try `./dx run app/greet.dx --version` to print `greet 1.0` and exit.
For [subcommands](.claude/skills/dx/references/commands/choices.md#subcommands), use `cli/run` with a handler per command.
Try `./dx run tools/test-report.dx -h` and `./dx run tools/test-report.dx list -h`.
See [declaring a CLI](.claude/skills/dx/references/commands/cli.md).

Use [argument labels and defaults](.claude/skills/dx/references/language/arguments.md#parameter-defaults) to leave out routine settings.
For example, `(argument/integer "jobs" :min 1 :max 32 :fallback 4)` defines a long option with a checked range.
Add `:help "Worker count."` to describe it.
Read the validated integer with `(argument/expect-number opts "jobs")`.
See [capture](app/capture.dx) for a complete command.
For text, `(argument/option "format" "f" :fallback "csv")` includes the default in generated help.
Read it with `(argument/expect-value opts "format")` and check `(argument/has opts "format")` for an explicit override.

To require a named option, declare `(argument/option "output" "o" "FILE" :required true)`.
Generated usage includes `--output <FILE>`.
After parsing, `(argument/expect-value opts "output")` reads the supplied value.

The [timing example](app/time.dx) measures a child process and writes the elapsed duration to stderr.
On the Linux x86-64 embedded host run `./dx run --allow-clock --allow-run /bin/echo app/time.dx --max 250ms /bin/echo hello`.
The optional limit checks elapsed time after the child exits and preserves child failures.
See [clock permissions](.claude/skills/dx/references/commands/grants.md#monotonic-clock).

The [capture example](app/capture.dx) combines a checked integer option with a child command.
On the Linux x86-64 embedded host try `./dx run --allow-run /usr/bin/printf app/capture.dx -l5 -- /usr/bin/printf '%s' hello`.

The [shell example](app/shell.dx) uses a fixed command with positional arguments.
Try `./dx run --allow-run /bin/sh app/shell.dx 'hello world'` with the Linux x86-64 embedding SDK.
Prefer `process/run` with an exact executable and argument array for ordinary tools.
**Granting a shell permits arbitrary commands as the host user.**
Child processes have host access beyond the script's directory grants.
See [process grants](.claude/skills/dx/references/commands/processes.md#child-processes).

On Linux x86-64, `./dx run --read-dir ./inputs script.dx` gives the script read-only access to one directory.
The [cat script](app/cat.dx) uses `cli/fold-file` to stream chunks to stdout and close the file automatically.
Try `./dx run --read-dir . app/cat.dx README.md`.
Source execution with this grant uses the same embedded Wasmtime host and build prerequisites as native packaging.
For a packaged command, `./dx build --read-dir ./inputs script.dx --format native` records the directory path.
A relative grant resolves from the working directory at launch.
Use `--write-dir ./outputs` to grant read and write access there.
A script can then call `(cli/write-file "report.bin" bytes)` to create or truncate that file in the granted directory.

The [replace command](app/replace.dx) previews literal edits on stdout.
To apply the edit, grant write access to the smallest trusted directory and pass `--write`.

```sh
./dx run --read-dir ./notes app/replace.dx draft.txt old new
./dx run --write-dir ./notes app/replace.dx --write draft.txt old new
```

The command rejects a final symlink and skips unchanged files.
A changed file is replaced by renaming a fully written sibling with new permissions.
Use a private directory without competing writers and review the [replacement guarantees](.claude/skills/dx/references/commands/streams.md) before editing sensitive files.

Try `./dx run --read-dir . app/list-directory.dx std` to list the standard library.
The [listing command](app/list-directory.dx) sorts names and appends `/` to directories and `@` to symlinks.
See [directory listing](.claude/skills/dx/references/commands/directories.md).

Run `./dx run --read-dir ./std app/file-summary.dx` to count regular files by extension.
The [report](app/file-summary.dx) walks subdirectories, skips symlinks and writes CSV in extension order.
A blank extension groups files such as `README` and `.env`.

For a recursive search by filename, run `./dx run --read-dir . tools/find-files.dx --suffix .dx std`.
For a [path pattern](.claude/skills/dx/references/standard-library/paths.md#path-patterns), try `./dx run --read-dir . tools/find-files.dx --glob 'std/**/g*.dx' std`.
Quote the pattern so the shell passes it through unchanged.
Add `--first` to stop after the first matching file.
The [finder](tools/find-files.dx) uses [directory traversal](.claude/skills/dx/references/commands/directories.md#walking-a-directory) and skips symlinks, hidden entries, `node_modules`, and `_build`.

To select the highest [semantic version](.claude/skills/dx/references/standard-library/identity.md#semantic-versions) from a stream, pass one version per line to [latest](app/latest.dx).

```sh
printf '%s\n' '1.2.0-rc.2' '1.2.0+linux' '1.2.0+mac' | ./dx run app/latest.dx
```

This prints `1.2.0+linux`.
Build metadata does not affect precedence, so the first version wins a tie.
Empty input or a malformed line exits with status 1 without printing a winner.

The [copy script](app/copy.dx) uses `cli/fold-stdin` to write each binary input chunk to stdout.
Try `printf 'Hello 🙂\n' | ./dx run app/copy.dx`.
Pass a destination to stream binary input to a file, for example `./dx run --write-dir ./output app/copy.dx saved.bin < input.bin`.
The [UTF-8 length script](app/utf8-length.dx) decodes successive chunks, counts UTF-16 code units and reports the byte offset of invalid input.

The [Base64 command](app/base64.dx) encodes binary stdin without line breaks.
Use `-d` to decode canonical padded Base64.
Decoding rejects whitespace, including a trailing newline.
By default, `-d` checks all input before writing bytes.
For bounded memory, use `-d --stream`.
This writes each complete group as it becomes available, so a later error can leave partial output.

```sh
printf 'hello' | ./dx run app/base64.dx
# aGVsbG8=
printf 'aGVsbG8=' | ./dx run app/base64.dx -d
# hello
```

The [checksum command](app/checksum.dx) reads binary stdin in chunks and prints CRC-32 or Adler-32.
The [deflate command](app/deflate.dx) writes deterministic gzip, zlib or raw DEFLATE streams.
The [inflate command](app/inflate.dx) checks the entire gzip, zlib or raw DEFLATE input before writing output.
Both compression commands buffer their input and output.
The input and output limits default to 16 MiB and can be set independently up to 64 MiB.

Use [`std/zip`](.claude/skills/dx/references/standard-library/bytes.md#zip-archives) to read and write bounded archives of named files in memory.

```sh
printf '123456789' | ./dx run app/checksum.dx crc32
# cbf43926
printf 'hello' | ./dx run app/deflate.dx gzip | ./dx run app/inflate.dx gzip --limit 5
# hello
```

The [CSV writer](app/csv-row.dx) turns its arguments into one row.
The [column filter](app/csv-columns.dx) reads CSV from stdin and prints one JSON array per row.
Indices start at zero.
Repeat a column to include it twice.
A missing field becomes `null` and an empty field stays `""`.

```sh
./dx run app/csv-row.dx apple "red, green" | ./dx run app/csv-columns.dx -c1 -c0 -c1 -c3
# ["red, green","apple","red, green",null]
```

The [JSON-RPC command](app/jsonrpc.dx) reads one message per line.
The [protocol library](.claude/skills/dx/references/standard-library/jsonrpc.md) can also handle complete messages from other transports.

```sh
printf '%s\n' '{"jsonrpc":"2.0","method":"echo","params":["hello"],"id":1}' | ./dx run app/jsonrpc.dx
```

An editor can send unsaved source to `dx/select` without granting filesystem access.
Pass the selector and source as two positional strings.
Each match is a half-open pair of UTF-16 offsets into the original source.

```sh
printf '%s\n' '{"jsonrpc":"2.0","method":"dx/select","params":["(atom x)","(add x x)"],"id":1}' | ./dx run app/jsonrpc.dx
# {"jsonrpc":"2.0","id":1,"result":[[5,6],[7,8]]}
```

Pass an array of selectors in the first position to parse a buffer once for several queries.
The result contains one array per selector in request order, including empty and repeated matches.

```sh
printf '%s\n' '{"jsonrpc":"2.0","method":"dx/select","params":[["(atom x)","(atom y)"],"(add x x)"],"id":3}' | ./dx run app/jsonrpc.dx
# {"jsonrpc":"2.0","id":3,"result":[[[5,6],[7,8]],[]]}
```

Use `dx/replace` with a third string containing one literal replacement form to preview a patch.
The service checks that the edits do not overlap or merge with neighboring tokens.
It returns the replacement once and leaves the document untouched.

```sh
printf '%s\n' '{"jsonrpc":"2.0","method":"dx/replace","params":["(atom x)","(add x x)","value"],"id":2}' | ./dx run app/jsonrpc.dx
# {"jsonrpc":"2.0","id":2,"result":{"spans":[[5,6],[7,8]],"replacement":"value"}}
```

Apply the returned spans from right to left to obtain `(add value value)`.
Discard the preview if the source has changed since the request.

Use `dx/patch` to preview simultaneous edits on an unsaved buffer.
A `remove` clause contributes an empty string to `replacements`.
Each edit contains the original start, exclusive end and zero-based index into `replacements`.
Apply the edits from right to left to swap the two tokens without an intermediate name.

```sh
printf '%s\n' '{"jsonrpc":"2.0","method":"dx/patch","params":["(patch (replace (atom y) x) (replace (atom x) y))","(f x y)"],"id":4}' | ./dx run app/jsonrpc.dx
# {"jsonrpc":"2.0","id":4,"result":{"replacements":["x","y"],"edits":[[3,4,1],[5,6,0]]}}
```

A `rewrite` clause can use the matched form with `(:use)` or select a child with a signed index such as `(:use -1)` for the last child.
The first match uses the clause’s original slot in `replacements`.
Each later match appends its own string in source order.
An unmatched rewrite leaves its slot empty.

```sh
printf '%s\n' '{"jsonrpc":"2.0","method":"dx/patch","params":["(patch (rewrite (form neg) (- 0 (:use -1))) (replace (atom y) z))","(neg x) y (neg 4)"],"id":5}' | ./dx run app/jsonrpc.dx
# {"jsonrpc":"2.0","id":5,"result":{"replacements":["(- 0 x)","z","(- 0 4)"],"edits":[[0,7,0],[8,9,1],[10,17,2]]}}
```

The patch expression can contain up to 32 clauses and 4,096 UTF-16 units including trivia.
The example limits selectors to 1,024 UTF-16 units.
An array can contain up to 32 selectors totaling at most 4,096 units and returning at most 65,536 matches.
The source, replacement and resulting document may each contain up to 65,536 UTF-16 units.
Malformed inputs and oversized arguments return error `-32602`.
Transport byte limits apply separately.

The [JSON-RPC server](app/serve.dx) handles the same messages over TCP.
On Linux x86-64 with the [native build tools](#native-build-tools), start it in one terminal.

```sh
./dx run --allow-listen 127.0.0.1:9000 app/serve.dx 9000 --timeout 30000
```

When the server prints `listening on 127.0.0.1:9000`, run the [client](app/request.dx) in a second terminal.

```sh
./dx run --allow-connect 127.0.0.1:9000 app/request.dx 9000 hello
```

The client prints `hello` and the server exits after one request.
Use `--count 3` after the server’s port to serve three connections in sequence.
The flags before the source name grant separate permissions to listen and connect.
The port after the source name tells the application which endpoint to use.
See [TCP grants and limits](.claude/skills/dx/references/commands/processes.md).

The [HTTP server](app/http-server.dx) handles JSON-RPC at `POST /rpc`, normalizes form fields at `/query` and echoes binary request bodies on other paths.
It uses the same [HTTP reader and writer](.claude/skills/dx/references/standard-library/http.md#http-requests) as the [stdin example](app/http.dx).
Run `./dx test app/http-server.test.dx` to exercise the router without opening a socket.
Use `./dx effects app/http-server.dx router/route` to check that routing needs no host permissions.

Replay one request from stdin without a network grant.
The response body is `tag=one+two&tag=dX`.

```sh
printf 'GET /query?tag=one%%20two&tag=dX HTTP/1.1\r\nHost: localhost\r\n\r\n' | ./dx run app/http.dx --mode replay
```

Start the server and run the second command in another terminal after the readiness message.

```sh
./dx run --allow-listen 127.0.0.1:9000 app/http-server.dx 9000 --timeout 30000
curl --http1.1 --data-binary 'hello' http://127.0.0.1:9000/echo
```

The server returns `hello` and closes the connection.
With `--count 3`, the HTTP server accepts up to three connections.
A timeout or reset on an accepted connection consumes one slot and the server reports the failure on stderr before accepting the next peer.
A timeout waiting for a connection ends the command.
This example accepts one fixed-length HTTP/1.1 request per connection and rejects transfer coding.
It returns 417 for requests with an Expect field.

The `/query` endpoint and the [query command](app/query.dx) share the same [form codec](.claude/skills/dx/references/standard-library/http.md).
Repeated keys keep their input order.

```sh
./dx run app/query.dx 'tag=dX&tag=a%2bb&title=one%20two&empty'
# tag=dX&tag=a%2Bb&title=one+two&empty=
```

The [typed client](app/request.dx) can also call the HTTP server.
Start the server again and run this command from a second terminal.

```sh
./dx run --allow-connect 127.0.0.1:9000 app/request.dx 9000 'hello 🙂' --http
# hello 🙂
```

The client checks HTTP framing and status before decoding the JSON-RPC reply.
Both ends require one `Content-Type: application/json` field and UTF-8 data.
The loopback exchange allows 65,536 bytes in each direction including headers.

To call the same [JSON-RPC handler](app/shared/rpc.dx) over HTTP, start the server again and send a request.

```sh
curl --json '{"jsonrpc":"2.0","method":"echo","params":["hello"],"id":1}' http://127.0.0.1:9000/rpc
# {"jsonrpc":"2.0","id":1,"result":["hello"]}
```

For [typed JSON output](.claude/skills/dx/references/standard-library/json.md#typed-json-encoding), add `:derive [json/Encode]` to a record and call `(json/write value)`.
A custom encoder can rename or omit fields.
For [typed JSON input](.claude/skills/dx/references/standard-library/decoding.md), derive `json/Decode` and call `((json/read-as Type) source)`.
Syntax errors carry an offset.
Decoding errors preserve the field and array path.

After decoding, [typed validation](.claude/skills/dx/references/standard-library/validation.md) checks application rules.
The [configuration command](app/check-config.dx) checks independent fields together and reports up to eight issues in server order.
Pass `--json` to get paths that a tool can follow without parsing diagnostic text.

```sh
printf '%s\n' '{"servers":[{"host":"","port":0}]}' | ./dx run app/check-config.dx --json
```

The command exits with status 1 and writes this report to standard error.

```json
{
  "issues": [
    {"path": ["servers", 0, "host"], "reason": "expected a nonempty host"},
    {"path": ["servers", 0, "port"], "reason": "expected a port from 1 through 65535"}
  ],
  "truncated": false
}
```

Run `./dx run --read-dir ./configs app/check-directory.dx --json` to [check a directory](app/README.md#validate-a-directory-of-server-configurations).
The checker reports each failing file and keeps going after a malformed record.
Preview [JSON formatting](app/README.md#format-a-directory-of-json-files) with `./dx run --read-dir ./configs app/format-json.dx`.
The formatter keeps duplicate keys, number spellings and string escapes intact.
Both directory commands support [JSON Lines diagnostics and progress](app/README.md#directory-diagnostics-and-progress) on stderr with `--json --progress`.

The [JSON Lines totals command](app/json-total.dx) checks each payment and adds up the paid amounts in cents.

```sh
printf '%s\n' '{"payments":[{"paid":true,"cents":125}]}' '{"payments":[{"paid":true,"cents":null}]}' | ./dx run app/json-total.dx
```

The first line prints `125`.
The second reports `line 2, $["payments"][0]["cents"]: expected number, got null` on stderr and exits with status 1.

The [log filter](app/log-filter.dx) compares instants across UTC offsets.
It includes `--since`, excludes `--before` and keeps input order.
Use `--utc` to normalize the leading timestamp while preserving the message.

```sh
printf '%s\n' '2026-10-25T02:30:00+02:00 first' '2026-10-25T02:30:00+01:00 second' |
  ./dx run app/log-filter.dx --utc --since 2026-10-25T01:00:00Z
# 2026-10-25T01:30:00Z second
```

The [zone converter](app/zone.dx) takes a single binary zone file on stdin.
These two instants are an hour apart even though both clocks read 02:30 in Zurich.
Use an installed TZif file or fetch the [pinned IANA data](.claude/skills/dx/references/standard-library/time.md#refreshing-time-zone-data) with Node.js, curl, tar and zic.

```sh
zones=$(node tools/tzdata.mjs)
./dx run app/zone.dx 2026-10-25T00:30:00Z 2026-10-25T01:30:00Z < "$zones/Europe/Zurich"
# 2026-10-25T02:30:00+02:00
# 2026-10-25T02:30:00+01:00
```

Use `--resolve reject` for the reverse conversion from a local clock reading to UTC.
It reports an error if the local time was skipped or occurred twice.
Choose `earlier` or `later` to resolve those cases explicitly.

```sh
./dx run app/zone.dx --resolve later 2026-10-25T02:30:00 < "$zones/Europe/Zurich"
# 2026-10-25T01:30:00Z
```

Select a field from a stream of JSON objects with the [JSON Lines filter](app/json-field.dx).
Use `./dx run app/json-field.dx --help` for usage or `-- -h` after the filename to select a key named `-h`.
Its handler uses [contextual variants](.claude/skills/dx/references/types/patterns.md#inferring-the-enum-name) to construct nested errors.

```sh
printf '%s\n' '{"id":42}' '{}' '{"id":null}' | ./dx run app/json-field.dx id
```

This prints `42` and `null` on separate lines.
Missing fields are skipped.
For duplicate keys the first match wins.

To write a CSV table, give the [JSON Lines to CSV filter](app/json-csv.dx) the keys in column order.

```sh
printf '%s\n' '{"id":42,"name":"Ada, Jr."}' '{"id":43,"name":null}' | ./dx run app/json-csv.dx name id
```

```csv
name,id
"Ada, Jr.",42
,43
```

The filter writes each row as it arrives and preserves the original spelling of numbers.
Both `null` and an empty string produce an empty cell.
A missing key, array or object in a selected field stops the filter with the line number and field path on stderr.
Rows already written remain in the output.

The [rolling median](app/median.dx) keeps a queue for arrival order and a [persistent ordered bag](.claude/skills/dx/references/standard-library/ordered.md) for rank queries.
It reads one signed integer per line and prints the lower median after each full window, counting duplicates.

```sh
printf '%s\n' 7 1 7 3 2 | ./dx run app/median.dx 3
# 7
# 3
# 3
```

For line-oriented input, the [number-lines script](app/number-lines.dx) uses `cli/fold-stdin-lines`.
Try `printf 'first\r\nsecond' | ./dx run app/number-lines.dx`.
It numbers both lines, including the unterminated final line.
To read a file, run `./dx run --read-dir . app/number-lines.dx README.md`.

To read whitespace-separated decimal integers, try `printf '0012 -7' | ./dx run app/read-integers.dx`.
The script prints each value on its own line and reports the first invalid or overflowing token with its one-based line and column.
A column counts Unicode scalar values.

### Native build tools

On Linux x86-64, `./dx build app/hello.dx --format native -o hello` produces an executable with Wasmtime embedded.
Run `./hello "hello 🙂"` on a compatible Linux system.
Building requires a C compiler, xxd and the Wasmtime v48.0.11 x86-64 Linux C API SDK.
Set `WASMTIME_C_API` to the unpacked SDK or place it in `~/.local/share/dx/wasmtime-v48.0.11`.
The recipient can run this executable without installing dX or Wasmtime.
It uses system libraries such as glibc.
For faster repeat launches, the host can store compiled guest code in the user's Wasmtime cache.
Each launch sets up a fresh guest with its own grants.
Set `DX_NATIVE_CACHE=0` when running the executable to skip the cache.
To distribute the same build across CPU architectures, ship the `.wasm` file and run it with a compatible WasmGC/WASI runtime on each machine.
Run `tests/commands.sh` to check the source and portable commands, or `tests/commands.sh --native` to exercise packaging too.
[Wasmtime releases](https://github.com/bytecodealliance/wasmtime/releases/tag/v48.0.11)

## Embed a text extension

The [dX extension](app/extension.dx) turns `->` into `→` in a UTF-8 document.
The [example host](app/extension-host.c) passes the document through one fixed page of Wasm memory.
The extension receives no file handles, network access or other host imports.

Try it with the standalone compiler and the [native build tools](#native-build-tools) on Linux.

```sh
(
  set -e
  scratch=$(mktemp -d)
  trap 'rm -rf -- "$scratch"' EXIT
  sdk=${WASMTIME_C_API:-$HOME/.local/share/dx/wasmtime-v48.0.11}
  ./dx build --module app/extension.dx -o "$scratch/edit.wasm"
  cc -O2 -I"$sdk/include" app/extension-host.c "$sdk/lib/libwasmtime.so" \
    -Wl,-rpath,"$sdk/lib" -o "$scratch/host"
  printf 'draft -> review -> publish\n' | "$scratch/host" "$scratch/edit.wasm"
)
```

The result is `draft → review → publish`.
Both input and output must fit in 65,536 bytes.
Each replacement needs one extra byte.

The compiler checks `:effects []` on the dX entry point.
The host independently checks the compiled interface before instantiation and meters execution from startup through the call.
See the [extension contract and limits](.claude/skills/dx/references/wasm-interop/components.md#embedded-text-extension) before adapting this example.

## Compiler usage

Run `node tests/bootstrap.mjs lib/dx.wasm` to verify the [self-hosting milestone](spec.md#self-hosting).
The bootstrap builds a compiler command that rebuilds itself byte for byte in Wasmtime.
The rebuilt command then emits a single WasmGC module containing the compiler and its in-memory host interface.
The test supplies that module with a snapshot of the compiler and standard library sources.
The clean bootstrap checks that the in-memory compiler reproduces its own WasmGC bytes.
The final in-memory generation rebuilds the original WASI command byte for byte.
The test also checks that edits, deletions and failed requests leave the compiler ready for the next program.
The test uses the rebuilt compiler to build the JSON command used by `./dx select` and the scanner used by `./dx search`.
It runs the JSON command in Wasmtime with WASI input and output and compares both tools with their production counterparts.
The rebuilt compiler also builds [find-files](tools/find-files.dx), [test-report](tools/test-report.dx) and [locate](tools/locate.dx).
These commands exercise directory traversal, argument parsing and typed JSON decoding.

### Compile dX in memory

Build [the compiler module](compiler/adapter.dx) once from a source checkout.
The resulting WasmGC module has no host imports.
It shares a fixed 64 KiB transfer page with the [JavaScript binding](tools/in-memory.mjs).
Build the module and use the binding from the same checkout.
A JavaScript host can supply source text and request functions by name without starting a process for each compilation.

```sh
./dx build --module compiler/adapter.dx -o compiler.wasm
```

Run this example as an ES module from the checkout root.
It prints `42`.

```js
import {readFileSync} from 'node:fs'
import {createCompiler} from './tools/in-memory.mjs'

const compiler = createCompiler(new WebAssembly.Module(readFileSync('compiler.wasm')))
const files = {'math.dx': '(fn double [(x i32/T)] i32/T (+ x x))'}
const {bytes, error} = compiler.compile(files, 'math.dx', 'double')
if (error) throw new Error(error)
const {instance} = await WebAssembly.instantiate(bytes)
console.log(instance.exports.double(21))
```

Use `compiler.compile(files, 'math.dx')` to build the same interface as `./dx build --module math.dx`.
For selected functions the [JavaScript adapter](tools/in-memory.mjs) accepts one name or a nonempty ordered array of names.
Pass a second argument to `createCompiler` to supply the standard library as a source object keyed by paths such as `std/array.dx`.
Use `compiler.buildCommand(files, 'app.dx')` for a WASI command with a `main` function.
The compiler returns bytes without running the command or granting it access to any host resources.
The runtime supplies the command’s arguments, imports and permissions.

For repeated builds, `const project = compiler.snapshot(files)` keeps a fixed copy of the sources.
Call `project.compile('math.dx', 'double')` or `project.buildCommand('app.dx')` to build from that copy.
Call `project.withChanges(path, changes)` to derive a new snapshot without resending the other files.
Each change supplies `text` and an optional half-open `range` with `start` and `end` positions.
Both positions use zero-based `line` and `character` values measured in UTF-16 code units within the line.
Omitting the range replaces the entire document.
Each range refers to the result of the preceding change.
Related snapshots share the parsed documents of the last successfully loaded project.
When edits change only function bodies, editor queries and plain module builds can reuse checked functions in unaffected namespaces across files.
A call such as `project.compile('math.dx')` uses its own baseline and emits fresh bytes every time.
Compiling selected functions or building a command still starts a fresh checking pass.
Opening a different entry can evict those documents without affecting the results of earlier snapshots.
An unknown file or an invalid range throws a `RangeError` and leaves the original snapshot intact.

```js
const project = compiler.snapshot(files)
const updated = project.withChanges('math.dx', [
  {range: {start: {line: 0, character: 0}, end: {line: 0, character: 0}}, text: '; Doubles a number.\n'},
])
console.log(updated.definitionAt('math.dx', 2, 5))
```

Source errors return a diagnostic in `error`.
A successful call returns the Wasm binary in `bytes` as a `Uint8Array` that remains valid across later requests.
The compiled program can have its own host imports.

Use the same snapshot to check a program or look up a symbol without generating Wasm.
For the source above, column 5 is the start of `double`.

| Call | Reply |
| --- | --- |
| `project.check('math.dx')` | `{ok: true}` |
| `project.effects('math.dx', 'double')` | `{ok: true, effects: '(effects)'}` |
| `project.typeAt('math.dx', 1, 5)` | `{ok: true, type: '(-> i32/T i32/T)'}` |
| `project.definitionAt('math.dx', 1, 5)` | `{ok: true, definition: 'math.dx:1:5'}` |
| `project.typeAtOffset('math.dx', 4)` | `{ok: true, type: '(-> i32/T i32/T)'}` |
| `project.definitionAtOffset('math.dx', 4)` | `{ok: true, definition: 'math.dx:1:5'}` |
| `project.typesAtOffsets('math.dx', [4, 0])` | `{ok: true, types: ['(-> i32/T i32/T)', null]}` |
| `project.definitionsAtOffsets('math.dx', [4, 0])` | `{ok: true, definitions: ['math.dx:1:5', null]}` |
| `project.selectTypes('math.dx', '(atom double)')` | `{ok: true, matches: [{start: 4, end: 10, type: '(-> i32/T i32/T)'}]}` |
| `project.selectDefinitions('math.dx', '(atom double)')` | `{ok: true, matches: [{start: 4, end: 10, definition: 'math.dx:1:5'}]}` |
| `project.detailsAtOffsets('math.dx', [4])` | `{ok: true, matches: [{type: '(-> i32/T i32/T)', definition: 'math.dx:1:5'}]}` |
| `project.selectDetails('math.dx', '(atom double)')` | `{ok: true, matches: [{start: 4, end: 10, type: '(-> i32/T i32/T)', definition: 'math.dx:1:5'}]}` |

Use `project.effects(path, names)` to inspect host dependencies for one name or a nonempty array of names.
Multiple names produce a `(reports ...)` form in request order.
Use `project.selectEffects('math.dx', '(form fn)')` to get a `(reports ...)` form in source order, even for a single match or an empty selection.
Both methods return the same S-expressions as [`./dx effects`](.claude/skills/dx/references/commands/grants.md#querying-host-access) without running the program.

Use `detailsAtOffsets` or `selectDetails` when an editor needs both the inferred type and the declaration.
Both methods return immutable rows with workspace-relative locations.
Each field can be `null` independently.
An invalid offset rejects the whole request and leaves the snapshot available for the next query.

To preview an edit to an unsaved buffer, pass a position or a selector and a replacement name.

```js
const project = compiler.snapshot(files)
const preview = project.renameAt('math.dx', 1, 14, 'n')
// {ok: true, source: '(fn double [(n i32/T)] i32/T (+ n n))'}
```

The same preview is available through `project.renameAtOffset('math.dx', 13, 'n')` or `project.renameSelected('math.dx', '(inside (form x) (atom x))', 'n')`.
The original snapshot stays unchanged.
Use the returned source only if the editor still has the revision that supplied the anchor.

Lines and columns start at one and columns count Unicode scalar values.
Offsets start at zero and count UTF-16 code units in the original source, just like JavaScript string indices.
A position with no answer returns `null` in the requested field.
Failures return `{ok: false, diagnostic}`.
Use `check` to validate the whole program since a symbol can resolve even with an invalid export.
Each snapshot keeps up to 64 recent replies including diagnostics and at most one full rename preview.
When you move the cursor within an entry, the compiler reuses the loaded sources and resolved declarations.
A successful check or position query retains checked bodies and source reports for the active graph.
Further type, definition and reference requests reuse them even when the cursor moves to a new position.
Rename previews also check the proposed source against the snapshot’s dependencies.
Changing the entry or standard library setting on a cache miss replaces the prepared graph.
For a single request, pass the sources first as in `compiler.check(files, 'math.dx')`.

### Bootstrap the standalone compiler

With a compatible local Wasm seed you can rebuild the compiler and run its dX tests.
Run these commands from the repository root with Bash, Node.js and Wasmtime available.
For a fresh checkout, `node tools/seed.mjs` installs the pinned command directly at `lib/dx.wasm`.
It refuses to replace an existing file.
For an offline build from a trusted local command or in-memory compiler, use the following commands instead.

```sh
unset DX_COMPILER
mkdir -p lib
node tools/bootstrap.mjs lib/dx.wasm /path/to/seed.wasm
./dx run app/hello.dx "Hello from dX!"
```

The bootstrap command creates a new file and refuses to overwrite an existing compiler.
A local seed can be a WASI compiler command or a compatible [in-memory compiler](#compile-dx-in-memory).
The bootstrap tool recognizes the format from the Wasm interface.
A WASI seed runs in Wasmtime.
An in-memory seed needs only Node.js with WasmGC for the bootstrap step.

To rebuild both artifacts using only Node.js, start with a trusted in-memory seed and choose fresh output paths.

```sh
node tools/bootstrap.mjs --module next-adapter.wasm /path/to/adapter.wasm
node tools/bootstrap.mjs next-command.wasm next-adapter.wasm
```

Install only a command with `build-inputs` support at `lib/dx.wasm` and keep the adapter for JavaScript hosts.
The launcher still uses Wasmtime for standalone compilation and script execution.
On first use, `./dx` compiles `compiler/lookup.dx` with that seed.
Later invocations reuse the build until the seed or an input changes, including imported standard library sources.
A failed rebuild reports the error and stops.
Restart a running session to pick up a new compiler.
You can clear `_build` without losing `lib/dx.wasm`.

To use a fixed compiler directly and skip local rebuilds, select it for the current shell.

```sh
work=$(mktemp -d)
node tools/bootstrap.mjs "$work/dx.wasm" /path/to/seed.wasm
export DX_COMPILER="$(cd "$work" && pwd)/dx.wasm"
./dx search 'fn main' app/hello.dx
./dx select '(form fn main)' app/hello.dx
./dx check app/hello.dx
printf 'check\ntype 5 5\ndefinition 6 6\n' | ./dx check --stdio app/hello.dx
./dx type app/hello.dx 5 5
./dx definition app/hello.dx 6 6
./dx run app/hello.dx "Hello from dX!"
./dx test
```

To verify a local seed against the checkout, run `node tests/bootstrap.mjs /path/to/seed.wasm`.
It compares successive compiler builds, runs the dX tests and documentation examples and executes a mapped script in a temporary workspace.
Add `--save-command FILE.wasm` to save the verified standalone compiler or `--keep-adapter FILE.wasm` to save the in-memory compiler.
Both options can be used together with distinct new paths outside the checkout.
The test saves the outputs only after all requested checks pass.
For the next compiler edit, run `node tools/bootstrap.mjs OUTPUT.wasm FILE.wasm` to rebuild the command from current sources without invoking Wasmtime.
The launcher continues to use its ordinary command seed.

On Linux x86-64, add `--native` to verify packaging, runtime grants and mapped traps with the rebuilt compiler.
This also requires the [native build tools](#native-build-tools), wasm-tools, Python 3 and the SQLite 3 shared library.

Choose a trusted compiler by absolute path so changing directories keeps the same selection.
An explicit `--compiler FILE.wasm` immediately after the command overrides the shell setting for one invocation.
An invalid compiler selection stops the command.
To inspect the generated module as text, run `./dx build app/hello.dx --format wat`.
Standalone WAT output requires `wasm-tools` on your path.
Standalone builds and runs support `--source-map` without a WAT assembler.
Run `unset DX_COMPILER` to restore automatic selection.
If the seed is missing, run `node tools/seed.mjs` from the checkout root or supply a trusted compiler explicitly.
Use a trusted compiler because Wasmtime gives it access to the source workspace and this checkout’s `std/` directory.
Scripts receive their own runtime grants separately.
The standalone compiler resolves local library imports when `dx.lib` sits beside the entry file.
The workspace defaults to the entry directory.
For [sibling libraries](.claude/skills/dx/references/commands/dependencies.md), grant their shared parent explicitly with `./dx run --compiler "$work/dx.wasm" --workspace . calculator/main.dx`.
Use `./dx deps --compiler "$work/dx.wasm" --workspace . calculator` to inspect the same graph.
For pinned Git libraries, run `./dx fetch --compiler "$work/dx.wasm" --locked calculator` to install an existing lockfile.
Subsequent builds verify the cached sources offline.
The standalone compiler runs all discovered `*.test.dx` suites in this checkout.
Pass a Markdown path explicitly to run its named examples, as in `./dx test --compiler "$work/dx.wasm" README.md`.

### Use dX outside the checkout

The [quick installer](#quick-install) requires curl, tar and gzip in addition to the runtime prerequisites.
It uses sha256sum and flock on Linux and the system shasum and Perl on macOS.
It places a launcher at `~/.local/bin/dx` and refuses to replace an unrelated executable.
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

#### Install the dX skill

The [dX skill](plugins/dx-language/skills/dx/SKILL.md) teaches a coding agent how to find library functions, preview structural edits and test changes in your project.
It uses the dX command installed [above](#quick-install).
Choose your client and run both commands in its row.

| Client | Add the marketplace | Install the language plugin |
| --- | --- | --- |
| Codex | `codex plugin marketplace add dialect-x/dx` | `codex plugin add dx-language@dialect-x` |
| Claude Code | `claude plugin marketplace add dialect-x/dx` | `claude plugin install dx-language@dialect-x` |
| GitHub Copilot CLI | `copilot plugin marketplace add dialect-x/dx` | `copilot plugin install dx-language@dialect-x` |

Contributors working in this checkout can use the [dX](.claude/skills/dx/SKILL.md) and [compiler](.claude/skills/dx-compiler/SKILL.md) project skills without installing the plugin.

#### Manual installation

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

### Rebuild and verify a compiler

Keep the smaller download `dx.wasm` as the seed for the next build.
The bootstrap helper uses Node.js and Wasmtime to compile the checkout once and requires a new output path.

To build a separate compiler from the latest release, use `node tools/bootstrap.mjs dx.wasm`.
The helper compares the downloaded bytes with `dx.wasm.sha256` before executing the compiler.
This detects corrupt downloads and mismatched release files.
You still need to trust the release publisher.
Supply a trusted local seed as the second argument for an offline build or an older checkout.
For a reproducible build, use the pinned seed from the [quick start](#quick-start).

Use [the compiler guide](.claude/skills/dx-compiler/references/lookup/command.md#building-a-wasi-command) to compile a different entry or emit a library.
Run `node tests/signatures.mjs --emit` to compare the dX command with the rebuilt in-memory compiler across the emission suite.
Run `tests/run-wasm.sh` from the checkout for the standalone module, CLI, runtime and ABI suites.

For an exact 64-bit integer, write `(i64/literal "9007199254740993")`.
An exported function returning i64 delivers a BigInt to a JavaScript caller.
For binary32, `(f32/literal "0.1")` rounds the decimal directly to f32.

The [standard library](std) is written in dX.
For example, `(import std/list) (import std/option) (option/value-or (list/head (list/prepend 42 (list/empty))) 0)` compiles a program that returns 42.

For a short feedback loop, run `./dx test --filter "test name" FILE.test.dx` and a focused WasmGC group.
For example, `tests/run-wasm.sh iterators float-recovery` runs the same iterator and floating-point round-trip assertions used by the full suite.
Use `gc-recovery` for GC references, records, arrays and function tables, `callback-recovery` for nested typed function references, `atomic-recovery` for atomic memory, `continuation-recovery` for continuations and suspension handlers, `simd-recovery` for vector arithmetic and memory round trips, `wasm-bodies` for instruction decoding and expression recovery, or `wasm-interface` for module declarations and interop.

Run `tests/commands.sh --list` to find command checks.
Pass one or more groups to focus on a change, for example `tests/commands.sh check-edits launcher`.
Use `tests/commands.sh --native --timings` for the full suite with native packaging and per-group timings.
Both runners use the current dX sources and reuse the compiler until its inputs change.
Pass `--compiler FILE.wasm` to select a particular build.
Use `--jobs 1` to run serially.
[Command test guide](.claude/skills/dx-compiler/references/tooling/commands.md)

The `csv` test group uses Python 3’s standard CSV reader as an independent check.

## Building a Wasm module

Build a function for a Wasm host, call it from Node and recover its source.
The original and rebuilt functions each return `42`.
The subshell removes its temporary files on exit.
Recovery and checking use the same compiler selection as the launcher.

```sh
(
  set -e
  scratch=$(mktemp -d)
  trap 'rm -rf -- "$scratch"' EXIT
  echo '(fn answer [] i32/T (+ 19 23))' > "$scratch/answer.dx"
  ./dx build --module "$scratch/answer.dx"
  ./dx recover "$scratch/answer.wasm" answer > "$scratch/recovered.dx"
  ./dx build --module "$scratch/recovered.dx"
  for file in "$scratch/answer.wasm" "$scratch/recovered.wasm"; do
    node -e "WebAssembly.instantiate(require('fs').readFileSync(process.argv[1])).then(({instance}) => console.log(instance.exports.answer()))" "$file"
  done
)
```

To skip the intermediate Wasm file, pipe the build directly into recovery.

```sh
./dx build --module counter.dx -o - | ./dx recover - increment read
```

You can also pipe dX source into a module build.
This Bash pipeline compiles, recovers and rebuilds a module without intermediate files.

```bash
set -o pipefail
echo '(fn answer [] i32/T 42)' |
  ./dx build --module - |
  ./dx recover - answer |
  ./dx build --module - -o rebuilt.wasm
```

With source on stdin, the module defaults to stdout and can import `std/` directly.
Use `./dx build --workspace . --module -` to resolve local imports from the current directory.
Diagnostics identify the piped source as `<stdin>`.
An empty stream fails the build so a failed recovery cannot silently produce an empty module.

You can also pipe source into `check`, `type`, `definition`, `references`, `rename`, `effects`, `calls` and `bindings`.
For example, rename a parameter and check the edited program without writing a file.

```sh
printf '%s\n' '(fn root [(x i32/T)] i32/T (+ x 1))' |
  ./dx rename - --select '(inside (form +) (atom x))' amount |
  ./dx check -
```

Use `--workspace DIR` before `-` to allow imports from that directory.
Use a file for a resident `--stdio` session because requests use stdin.

Use `-o -` for stdout and `dx recover -` for binary stdin.
For a text pipeline use `./dx build --module counter.dx --format wat -o - | ./dx recover --wat -`.

You can also recover WebAssembly text with `./dx recover counter.wat increment read > counter.dx`.
For `.wat` files, dX runs `wasm-tools parse` and recovers the assembled module.
WAT source comments do not survive assembly.
Binary `.wasm` input works without `wasm-tools`.

The recovered source follows the same two-space indentation and multiline `let/*` conventions as `dx fmt`.
Pass just the filename to recover all exports in binary order and every supported local function, including unreferenced private bodies.
Supply export names after the file to select a subset in the given order.
For example, `./dx recover counter.wasm increment read` preserves the counter shared by both functions.
The selection can also include i32 and i64 globals, linear memories, nullable function tables and exception tags.
For example, selecting both a function and its exported memory lets the host inspect bytes written by the function.
It writes a diagnostic to stderr and exits with a nonzero status when recovery fails.
See the [Wasm reader reference](.claude/skills/dx/references/wasm-reader.md) for supported signatures and instructions.

This example creates a project whose exported `answer` returns 42.

```sh
project=$(mktemp -d)
mkdir -p "$project/app"
echo '(fn twice [(x i32/T)] i32/T (+ x x))' > "$project/app/math.dx"
echo '(import app/math) (fn answer [] i32/T (math/twice 21))' > "$project/main.dx"
./dx build --module "$project/main.dx" -o "$project/main.wasm"
```

Imports resolve from the entry file’s directory.
With [local libraries](.claude/skills/dx/references/language/namespaces.md#local-libraries), each library resolves its own imports.
Two libraries can use different nicknames for one dependency and exchange values of its types.
A reader error points to the failing file, line and column.
Bundled standard-library modules are available automatically when imported.

The [live spec](spec.md) tracks implemented behavior, [design goals](spec.md#design-goals) and the next milestone.
The [benchmark guide](bench/README.md) describes compiler and runtime workloads.

## License

The [authors](AUTHORS.md) dedicate dX and its documentation to the public domain under [CC0 1.0 Universal](LICENSE).
We accept contributions under the same dedication.
Please add your name or GitHub handle to [AUTHORS.md](AUTHORS.md) with your first contribution.

Third-party material keeps its own license.
The tables in [std/character](std/character.dx), [std/grapheme](std/grapheme.dx) and [std/unicode](std/unicode.dx) derive from the [Unicode 17.0.0 Character Database](https://www.unicode.org/Public/17.0.0/ucd/) under the [Unicode License v3](unicode-license.txt).

The [WebAssembly specification test fixtures](tests/fixtures/wasm-spec) are distributed under [Apache 2.0](tests/fixtures/wasm-spec/LICENSE).

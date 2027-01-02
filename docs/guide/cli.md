# Writing a CLI

[Documentation](../index.md#walkthroughs) · [Quick start](../../README.md#quick-start) · [Glossary](../glossary.md)

Use [typed argument declarations](../../.claude/skills/dx/references/commands/cli.md) to generate `-h` and `--help`, validate input and pass values directly to a handler.
Choose [command/parse](../../.claude/skills/dx/references/commands/supplied-arguments.md) to test a parser with an argument array and `cli/parse-as` to read process arguments.
Use `command/combine`, `command/combine3` or `command/combine4` for two, three or four inputs.

## Create a named project

With dX v0.50.0 or later, use `dx new` to create a command and its first test.
In VS Code, [**dX: New Project...**](../../plugins/vscode/README.md#start-a-project) creates the same files without a terminal.
Choose a directory that does not exist yet.

```sh
dx new hello
cd hello
dx test
dx run . Ada
dx build . -o hello.wasm
wasmtime run hello.wasm
```

The command prints `Hello, Ada!` and the Wasm file prints `Hello, world!`.
Change `greeting/message` in `greeting.dx` and run `dx test` to see which expectation needs updating.
Use `dx run . --help` to inspect the arguments declared in `main.dx`.
The command target in `lib.dx` takes its name from the directory.
From its parent, use `dx check hello`, `dx run hello Ada` or `dx build hello -o hello.wasm`.
An explicit output path starts in the directory where you ran `dx`.

To start a library, run the following commands from the parent directory.

```sh
dx new --lib --name labels "shared labels"
cd "shared labels"
dx test
dx help --library .
dx eval --workspace . --import greeting '(greeting/message "Ada")'
```

The manifest exposes the `greeting` module.
Help shows the public import `labels/greeting` and the prompt uses `greeting` from inside the library.
Use [`--name`](../spec/commands.md#creating-a-project) when the directory and project need different names.
To use a library from another project, [propose a dependency](../spec/dependencies.md#adding-dependencies-without-fetching) and check the caller before accepting it.
The [first package walkthrough](first-package.md) uses both an editable library and a pinned HTML renderer.

## Start a command project

With dX v0.38.0 or later and Wasmtime on your path, choose a new directory called `demo` and run these commands.
The [example](../../examples/greet/lib.dx) works offline.
For an installed agent, you can also [copy the dX skill](installation.md#install-the-dx-skill) into the resulting project with `dx skill install` from inside `demo`.

```sh
dx example greet demo
cd demo
dx check .
dx run . --help
dx run . -l Ada
dx test
dx build . -o greet.wasm
wasmtime run greet.wasm Mira
```

The command prints `HELLO, Ada!` and the portable build prints `Hello, Mira!`.
Use a separate output such as `greet.wasm` to keep your source files intact.
In `demo`, the dot selects the [only command](../spec/components.md#named-commands) declared in `lib.dx`.
If you add another, choose one explicitly with `dx run --target greet`.
When `dx run --help` lists `--project`, you can also run `dx run --project demo --target greet Ada` from the parent directory.

The [entry point](../../examples/greet/main.dx) handles the terminal.
The [parser](../../examples/greet/greeting.dx) takes a flag and an optional name.
Its [four tests](../../examples/greet/greeting.test.dx) supply arguments directly, so they can check the default greeting, the flag, a name starting with a dash and an unknown option.

### Test a change

With dX v0.42.0 or later, stay in `demo` and check which tests depend on the parser.
The first command lists the four tests and their source locations.
The second runs just the case that passes a flag.

```sh
dx test --list --affected greeting.dx --explain
dx test --affected greeting.dx --filter loud
```

The first command explains the selection with `greeting.test.dx: input greeting.dx` on standard error.
The [selector](../spec/tests.md#selecting-tests-by-input) follows imports through other modules.
Repeat `--affected FILE` to try several changes together.
The project can be outside a Git checkout.

#### Test the Git working tree

In a Git project, use the [working tree](../spec/tests.md#testing-a-git-working-tree) to find the inputs.
The preview includes staged edits and untracked files.
An edit to a library can select its callers in other directories.
The last command compares with a named branch.

```sh
dx test --changed --list --explain
dx test --changed
dx test --changed --base main
```

#### Read a list of changed paths

If a build job already has a list of changed files, end each path with a NUL byte and pipe it to `--affected0-from -`.
The following command lists the same four tests once, even though the parser appears twice.

```sh
printf '%s\0' main.dx greeting.dx ./greeting.dx | dx test --list --affected0-from -
```

In a Git project, use `git diff --name-only --diff-filter=ACMR -z HEAD` from the repository root as the producer for added, copied, modified and renamed files.
This compares tracked files with the last commit.
Include untracked inputs explicitly with `--affected FILE` or supply a [saved list](../spec/tests.md#reading-test-paths).
An empty change list reports no tests and exits with status 1.

#### Test an unsaved import

To try a draft in the terminal, pipe a [source preview](inspection.md#test-a-module-before-saving-it) into `--stdin-import`.
The dot asks dX to find the callers in this directory.

```sh
dx select --source '(replace (exact "HELLO") "Hi" :expect 1)' greeting.dx |
  dx test --stdin-import greeting.dx . --filter loud
```

This command exits with status 1 because the loud greeting still has to start with `HELLO`.
Run `dx test --affected greeting.dx --filter loud` again to see the saved version pass.
Both commands leave the parser and its tests unchanged.

Open `greeting.dx` with [dialect-X 0.3.0 or later in VS Code](../../plugins/vscode/README.md#run-affected-tests) and run **dX: Select Affected Tests...**.
You can choose the case containing `loud` even when `greeting.test.dx` is closed.

### Rerun after each save

Start the watcher in `demo`.
Change the expected greeting in `greeting.test.dx`, save it and then restore it.
You should see a failing test followed by a passing run.

```sh
dx test --watch --filter loud
```

The [watcher](../spec/tests.md#watching-a-project) runs your selection once and repeats it when a source file, an imported JSON or CSV file or `dx.lock` changes.
Press Ctrl+C to stop.
In a larger Git project use `dx test --watch --changed` to limit each run to callers of current edits.
The selection refreshes after a commit even if you keep all the files open without saving again.
Use `dx test --workspace . --watch --list --changed --explain app` to keep a preview open for a directory that imports sibling libraries.

If your project keeps tests next to the functions they exercise, add [`--inline`](../spec/tests.md#discovering-inline-tests).
For example, run these commands from the root of the [application repository](https://github.com/dialect-x/app) to list the six Outline tests and rerun them on each edit.

```sh
dx test --workspace . --inline --list app/outline
dx test --workspace . --inline --watch app/outline
```

The tests live in `api.dx`.
The workspace lets the compiler follow imports into `vendor/` and the watcher pick up changes there.

### Check all callers before saving

With dX v0.40.0 or later, use `dx check --all` to check every source and test in the folder.
The editor has the same [workspace check](../../plugins/vscode/README.md#check-a-project-before-saving).
Stay in `demo` and try renaming the exported function without changing its callers.

```sh
dx check --all
dx select --source '(replace (atom arguments) parser :expect 1)' greeting.dx |
  dx check --all --stdin-file greeting.dx
```

The first command reports three checked files.
The pipeline exits with status 1 and points to `greeting/arguments` in both `greeting.test.dx` and `main.dx`.
Neither command runs the program or the tests.
Run `dx check --all` again to confirm that the saved project still passes.
Use [a workspace grant](../spec/commands.md#checking-a-project) when the project depends on a sibling library.

### Preview a fix for an unread name

With dX v0.47.0 or later, try this draft from the `demo` directory.
The name `sent` is never read, but the initializer prints a message when the program runs.

```sh
draft='(import std/cli)
(fn main [] unit/T
  (let sent (cli/println "Ready") ()))'
printf '%s\n' "$draft" | dx lint --stdin-file ready.dx
printf '%s\n' "$draft" | dx lint --preview-fix --stdin-file ready.dx
```

The first command reports the warning and the second prints a checked copy.

```text
ready.dx:43..47 warning [unused-local] No read of 'sent' in this snapshot.
(import std/cli)
(fn main [] unit/T
  (let _ (cli/println "Ready") ()))
```

Neither command writes `ready.dx` or runs the program.
The [preview](../spec/bindings.md) replaces only unread names bound directly by `let` or `let/*`.
A caller can use a parameter name as a label, so the preview preserves it.
In [dialect-X 0.7.0 or later](../../plugins/vscode/README.md#find-unread-names-before-saving), enable `dx.lint.unusedLocals` to fix one warning or all eligible bindings in the open file.

### Preview the rename across callers

Start at the call in `main.dx`.
With dX v0.41.0 or later, inspect the callers before choosing a new name.

```sh
dx references --all main.dx --select '(atom greeting/arguments)'
```

The [reference report](../../.claude/skills/dx/references/commands/types.md#find-project-references) points to the declaration in `greeting.dx`, the call in `main.dx` and two uses in `greeting.test.dx`.
The spans cover just `arguments`, including when written after `greeting/`.

Try `parser` as the new name.

```sh
dx rename --all main.dx --select '(atom greeting/arguments)' parser
```

The [preview](inspection.md#trace-uses-and-preview-a-rename) checks the proposed name at all four locations.
The flag `implicitWasmExport` also tells you that building `greeting.dx` as a module would change the exported name from `arguments` to `parser`.
The preview leaves your files alone.

With v0.45.0 or later, `dx references --all` and `dx rename --all` also check [marked examples](../../.claude/skills/dx/references/commands/tests.md#testing-source-examples).
A call in an example can use an import written inside the fence.
The preview preserves comment prefixes, aliases and unmarked documentation.
Run `dx test --inline` after applying the edits to exercise the examples.
To apply the edits in [VS Code](../../plugins/vscode/README.md#rename-an-exported-function), press **F2** on the same call and enter `parser`.

### Apply a reviewed rename

Use dX v0.41.0 or later to review and apply the change from the terminal.
Start with the original demo and save the preview under a new name.
After upgrading from v0.40.0, regenerate any saved preview with `dx rename --all`.
The older format lacks the [review digest](../spec/positions.md#applying-reviewed-renames).

```sh
dx rename --all main.dx --select '(atom greeting/arguments)' parser > parser.json
dx rename --review parser.json
```

Check the four edits in three files and the automatic Wasm export warning.
The review shows the first edit position on each changed line followed by the original and proposed text.

```text
greeting.dx:8:12
- (export/fn arguments [] (command/Parser text/T)
+ (export/fn parser [] (command/Parser text/T)
```

The review leaves the project unchanged.
If those are the changes you want, run the following commands from the same directory.

```sh
dx rename --apply parser.json
dx check --all
dx test
dx run . -l Ada
```

The command reports `Updated 3 files.` and all four tests still pass.
The greeting remains `HELLO, Ada!`.
The rename covers `.dx` files and leaves Markdown pages alone.
If your project has a guide that names the function, [find and test those pages](../../.claude/skills/dx/references/commands/types.md#check-markdown-pages-after-a-rename) as well.
If someone adds a caller or changes a file during review, [make a new preview](../../.claude/skills/dx/references/commands/types.md#apply-a-reviewed-rename) before trying again.

### Try a change before saving

Stay in `demo`.
This first change would break the greeting for `-l Ada`.

```sh
dx select --check --as-module --test greeting.test.dx --write \
  '(replace (exact "HELLO") "hello" :expect 1)' greeting.dx
```

The [checked edit](inspection.md#test-a-module-before-saving-it) reports the failed test, exits with status 2 and leaves `greeting.dx` unchanged.
Try renaming the long option while keeping the short one.

```sh
dx select --check --as-module --test greeting.test.dx --write \
  '(replace (exact "loud") "shout" :expect 1)' greeting.dx
dx run . --shout Ada
```

The tests pass and the command prints `HELLO, Ada!`.
Run `dx run . --help` to see `-l, --shout`.
The [completion protocol](../../.claude/skills/dx/references/commands/completion.md) picks up the new name from the same declaration.

### Share the command

Rebuild after the rename.
The recipient needs Wasmtime and the new `greet.wasm` file.

```sh
mkdir ../delivery
dx build . -o ../delivery/greet.wasm
cd ../delivery
wasmtime run greet.wasm --shout Mira
```

The command prints `HELLO, Mira!` in a directory without dX source files.
Run `wasmtime run greet.wasm --help` to see the same options.
The old `--loud` spelling now reports an unknown option and exits with status 2.

## Check a JSON timestamp

With dX v0.48.0 or later, [trace unit mismatches and repeated encoding](../spec/bindings.md#flow-analysis) through standard library calls.
In a fresh directory, save this command as `stamp.dx`.
It should print one JSON string for the instant one second after the Unix epoch.

```dx
(import std/cli)
(import std/duration)
(import std/json)
(import std/timestamp)

(fn date-label [(elapsed duration/T)] text/T
  (match (timestamp/maybe-of-unix-seconds (duration/milliseconds elapsed))
    ((Some instant)
      (let label (json/quote (timestamp/format instant))
        (json/quote label)))
    ((None) "null")))

(fn main [] unit/T
  (cli/println (date-label (duration/of-milliseconds 1000))))
```

```sh
dx run stamp.dx
dx lint --rule all --explain stamp.dx
```

The program type-checks and prints `"\"1970-01-01T00:16:40Z\""`.
The [timestamp constructor](../../std/timestamp.dx) expects seconds.
It reads 1,000 milliseconds as 1,000 seconds.
Then `json/quote` escapes the quotes that the first call already added.

The `unit-mismatch` warning links the millisecond result to the seconds parameter.
The `double-encoding` warning follows `label` to the second call.
Both calls share the same [encoder annotation](../../std/json.dx).
The extra notes describe values with no known source unit or encoding, including the literal `1000`.
These notes leave the exit status unchanged.
In [dialect-X 0.8.0](../../plugins/vscode/README.md#trace-units-and-repeated-encoding), enable `dx.lint.flow` to follow the same warnings before saving.

Read whole seconds with `duration/seconds` and return the first quoted value directly.
To try both edits without changing the original, save this [structural patch](../../.claude/skills/dx/references/commands/rewrite.md) as `stamp.sexp`.

```sexp
(patch
  (replace (atom duration/milliseconds) duration/seconds :expect 1)
  (rewrite (form let label) (:use 2) :expect 1))
```

```sh
dx select --check --source "$(cat stamp.sexp)" stamp.dx > corrected.dx
dx lint --rule all --deny-warnings corrected.dx
dx run corrected.dx
```

The patch keeps the second argument of the `let`, which is the first call to `json/quote`.
Each edit expects one match.
The corrected command prints `"1970-01-01T00:00:01Z"`.

## Encode a URL component once

Suppose a service stores an identifier such as `x/y` in one path segment.
The slash belongs to the identifier.
The server splits the path into segments and [decodes each one once](../../.claude/skills/dx/references/standard-library/http.md).
Save this example as `segment.dx`.

```dx
(import std/cli)
(import std/result)
(import std/url)

(fn segment [(id text/T)] (result/T text/T url/Error)
  (let escaped (url/encode-component id)
    (url/encode-component (try/result escaped))))

(fn main [] unit/T
  (cli/println (result/value-or (segment "x/y") "invalid identifier")))
```

```sh
dx run segment.dx
dx lint --rule encoding --explain segment.dx
```

The command prints `x%252Fy`.
The first call escapes the slash as `%2F` and the second escapes the percent sign as `%25`.
The server would read the identifier as `x%2Fy`.

The checker follows the [encoder](../../std/url.dx) through the read of `escaped` to the successful payload of `try/result`.
If encoding fails, the error returns immediately and the second call never runs.
Using `(if/let (Ok value) escaped (url/encode-component value) escaped)` also encodes the successful value twice.
In that case `--explain` points to the `Ok` pattern and the use of `value` at the second call.
To keep the first result, including its error, replace the `let` with its initializer.

```sexp
(rewrite (form let escaped) (:use 2) :expect 1)
```

Save the rewrite as `segment.sexp` and check the change before using it.

```sh
dx select --check --source "$(cat segment.sexp)" segment.dx > once.dx
dx lint --rule encoding --deny-warnings once.dx
dx run once.dx
```

The corrected command prints `x%2Fy`.
After one decode the server receives `x/y`.
Check the receiver before removing another layer of encoding.
An entire URL embedded in a different URL can require both layers.

## Keep a stable Wasm export

A module can give the host a permanent name while its dX callers adopt a new one.
Start in a separate empty directory.
These commands create a library, a caller and a test.

```sh
cat > rate.dx <<'DX'
(module/exports explicit)

; Returns the base price in cents.
(export/fn cost [] i32/T 42)
(export "fixed-price" cost)
DX
cat > order.dx <<'DX'
(import rate :as r)

; Adds a one-cent fee.
(export/fn total [] i32/T (+ (r/cost) 1))
DX
cat > order.test.dx <<'DX'
(import order)

(test "includes the fee" (= (order/total) 43))
DX
dx test order.test.dx
dx build --module rate.dx -o before.wasm
wasmtime run -W gc=y,function-references=y,tail-call=y --invoke fixed-price before.wasm
```

The host reads `42` through `fixed-price`.
The dX test sees the total of `43`.
Use a compiler with [review and apply](#apply-a-reviewed-rename) to rename the function from the aliased call.

```sh
dx rename --all order.dx --select '(atom r/cost)' price > price.json
dx rename --review price.json
```

Review the three edits in two files.
The explicit export becomes `(export "fixed-price" price)`.
The quoted name stays the same and the caller switches to `r/price`.

```sh
dx rename --apply price.json
dx check --all
dx test order.test.dx
dx build --module rate.dx -o after.wasm
wasmtime run -W gc=y,function-references=y,tail-call=y --invoke fixed-price after.wasm
```

The same host call still returns `42` and the test still passes.
List every stable host entry point explicitly when using [`module/exports explicit`](../../.claude/skills/dx/references/commands/types.md#preview-an-exported-function-rename).

## Start with one file

For the remaining examples, run commands from the compiler checkout.
Save this as `hello.dx`.
The handler receives a boolean and a string.
The default name appears in help automatically.

```dx
(import std/cli)
(import std/command)
(import std/text)

(fn greet [(loud bool/T) (name text/T)] unit/T
  (cli/println (text/format (if loud "HELLO" "Hello") ", " name "!")))

(fn main [] unit/T
  (cli/parse-as "hello" "Greet someone."
    (command/combine
      (command/flag "loud" "l" "Capitalize the greeting.")
      (command/optional-or "name" "world" "Who to greet.")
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

## Collect arguments and flags

For a list of positional integers, use `(command/rest-integers "byte" :min 0 :max 255 :required true)`.
The [UTF-8 decoder](../../tests/fixtures/cli/utf8-decode.dx) receives the checked values as an array.
Try `./dx run tests/fixtures/cli/utf8-decode.dx 72 105 33` to print `Hi!`.

The [repeat command](../../tests/fixtures/cli/repeat.dx) declares a required named integer with `(command/required-integer-option "count" "n" :min 1 :max 100)`.
The handler gets an `i32/T`.
Try the script, then package the same source with its generated help.

```sh
./dx run tests/fixtures/cli/repeat.dx -n2 hello
./dx build tests/fixtures/cli/repeat.dx -o repeat.wasm
wasmtime run repeat.wasm --help
```

The [measure command](../../tests/fixtures/cli/measure.dx) requires a choice of units.
Run `./dx run tests/fixtures/cli/measure.dx -h` to see the available spellings.
Try `./dx run tests/fixtures/cli/measure.dx -ubytes '🍐'` for 4 or `./dx run tests/fixtures/cli/measure.dx --unit=utf16 '🍐'` for 2.

A single declaration can collect several values.
The [CSV column filter](../../examples/csv-columns.dx) combines `command/integers` for repeated indices with `command/options` for repeated names.
Both arrays preserve command-line order.
The filter uses [command/validate](../../.claude/skills/dx/references/commands/supplied-arguments.md#validate-combinations) to require exactly one nonempty array before reading stdin.

The [multilingual greeting](../../tests/fixtures/cli/greet.dx) accepts typed language choices.
Try `./dx run tests/fixtures/cli/greet.dx -l -Lfr`.

Try `./dx run tests/fixtures/cli/greet.dx --version` to print `greet 1.0` and exit.
For [subcommands](../../.claude/skills/dx/references/commands/choices.md#subcommands), use `cli/run` with a handler per command.
Try `./dx run tools/test-report.dx -h` and `./dx run tools/test-report.dx list -h`.
See [declaring a CLI](../../.claude/skills/dx/references/commands/cli.md).

## Labels and required options

Use [argument labels and defaults](../../.claude/skills/dx/references/language/arguments.md#parameter-defaults) to leave out routine settings.
For example, `(argument/integer "jobs" :min 1 :max 32 :fallback 4)` defines a long option with a checked range.
Add `:help "Worker count."` to describe it.
Read the validated integer with `(argument/expect-number opts "jobs")`.
See [capture](../../tests/fixtures/cli/capture.dx) for a complete command.
For text, `(argument/option "format" "f" :fallback "csv")` includes the default in generated help.
Read it with `(argument/expect-value opts "format")` and check `(argument/has opts "format")` for an explicit override.

To require a named option, declare `(argument/option "output" "o" "FILE" :required true)`.
Generated usage includes `--output <FILE>`.
After parsing, `(argument/expect-value opts "output")` reads the supplied value.

## Read an editable line

Run `dx run --allow-terminal FILE.dx` to grant access to the foreground controlling terminal.
[Edit a line](../../.claude/skills/dx/references/commands/streams.md#editing-terminal-input) with `terminal/read-line` while keeping stdin and stdout available for piped data.
For an executable, include `--allow-terminal` when building with `--format native`.
Grant child programs separately with `--allow-run`.
Try both modes in the [tasks example](scripts.md#run-project-tasks).

## Run a child process

Use the [native build tools](scripts.md#native-build-tools) on Linux x86-64, Linux ARM64 or Apple Silicon macOS.
On ARM64, use v0.16.0 or later for these examples.

The [timing example](../../tests/fixtures/cli/time.dx) measures a child process and writes the elapsed duration to stderr.
Run `./dx run --allow-clock --allow-run /bin/echo tests/fixtures/cli/time.dx --max 250ms /bin/echo hello`.
The optional limit checks elapsed time after the child exits and preserves child failures.
See [clock permissions](../../.claude/skills/dx/references/commands/grants.md#monotonic-clock).

The [capture example](../../tests/fixtures/cli/capture.dx) combines a checked integer option with a child command.
Try `./dx run --allow-run /usr/bin/printf tests/fixtures/cli/capture.dx -l5 -- /usr/bin/printf '%s' hello`.

To limit the running time, pass a positive millisecond budget as the last argument to [`process/capture-with-timeout`](../../.claude/skills/dx/references/commands/processes.md#limiting-a-childs-lifetime).
It captures stdout and stderr separately and returns `TimeLimit` without partial output if the budget expires.

The [shell example](../../tests/fixtures/cli/shell.dx) uses a fixed command with positional arguments.
Try `./dx run --allow-run /bin/sh tests/fixtures/cli/shell.dx 'hello world'`.
Prefer `process/run` with an exact executable and argument array for ordinary tools.
**Granting a shell permits arbitrary commands as the host user.**
Child processes have host access beyond the script's directory grants.
See [process grants](../../.claude/skills/dx/references/commands/processes.md#child-processes).

## Relay binary output

Use `cli/write-bytes` for standard output and `cli/write-stderr-bytes` for standard error.
Both preserve the input bytes, including NUL and invalid UTF-8, and add no newline.
A write failure exits the command with status 1.

When [capturing a child](#run-a-child-process), keep diagnostics separate from the result.
For a successful `process/Streams` value named `streams`, use the two byte writers directly.

```dx
(do (cli/write-bytes (get streams stdout))
  (cli/write-stderr-bytes (get streams stderr)))
```

## Read and update files

On Linux x86-64, `./dx run --read-dir ./inputs script.dx` gives the script read-only access to one directory.
The [cat script](../../tests/fixtures/cli/cat.dx) uses `cli/fold-file` to stream chunks to stdout and close the file automatically.
Try `./dx run --read-dir . tests/fixtures/cli/cat.dx README.md`.
When this is the only grant, the installed native runner reads the directory path on each invocation without rebuilding the host.
Without the installed runner, dX builds a temporary host using the same prerequisites as native packaging.
For a packaged command, `./dx build --read-dir ./inputs script.dx --format native` records the directory path.
A relative grant resolves from the working directory at launch.
Use `--write-dir ./outputs` to grant read and write access there.
The installed runner applies the current grant even when it reuses a cached command.
A script can then call `(cli/write-file "report.bin" bytes)` to create or truncate that file in the granted directory.

The [replace command](../../tests/fixtures/cli/replace.dx) previews literal edits on stdout.
To apply the edit, grant write access to the smallest trusted directory and pass `--write`.

```sh
./dx run --read-dir ./notes tests/fixtures/cli/replace.dx draft.txt old new
./dx run --write-dir ./notes tests/fixtures/cli/replace.dx --write draft.txt old new
```

The command rejects a final symlink and skips unchanged files.
A changed file is replaced by renaming a fully written sibling with new permissions.
Use a private directory without competing writers and review the [replacement guarantees](../../.claude/skills/dx/references/commands/streams.md) before editing sensitive files.

Try `./dx run --read-dir . tests/fixtures/cli/list-directory.dx std` to list the standard library.
The [listing command](../../tests/fixtures/cli/list-directory.dx) sorts names and appends `/` to directories and `@` to symlinks.
See [directory listing](../../.claude/skills/dx/references/commands/directories.md).

From the [application checkout](https://github.com/dialect-x/app), run `dx run --read-dir ./app app/file-summary.dx` to count regular files by extension.
The [report](https://github.com/dialect-x/app/blob/main/app/file-summary.dx) walks subdirectories, skips symlinks and writes CSV in extension order.
A blank extension groups files such as `README` and `.env`.

For a recursive search by filename, run `./dx run --read-dir . tools/find-files.dx --suffix .dx std`.
For a [path pattern](../../.claude/skills/dx/references/standard-library/paths.md#path-patterns), try `./dx run --read-dir . tools/find-files.dx --glob 'std/**/g*.dx' std`.
Quote the pattern so the shell passes it through unchanged.
Add `--first` to stop after the first matching file.
The [finder](../../tools/find-files.dx) uses [directory traversal](../../.claude/skills/dx/references/commands/directories.md#walking-a-directory) and skips symlinks, hidden entries, `node_modules` and `_build`.

To find dX code examples without requiring a named test, run the [guide reader](../../tools/guide-example.dx) from the checkout.

```sh
./dx run --read-dir .claude/skills/dx/references/language tools/guide-example.dx ':effects ['
```

Each JSON line reports the relative path, fence index, opening line and original source.
The reader numbers closed dX fences from one within each page before applying the literal filter.
Use an empty string to include every closed dX fence.

---
name: dx
description: Write, inspect and test dX scripts and libraries when working with .dx files, lib.dx projects, standard library APIs or structural edits using the dX CLI.
---

# Writing dX

Use the project's dX command.
For a trusted installation under `.local`, run `.local/bin/dx --version` from the project root and use that launcher in place of `dx` below.
Run `.local/bin/dx doctor` to check its compiler and host tools before installing anything else.
Start with `dx help` and check `dx help COMMAND` for the flags available in that installation.
In the dX source checkout use `./dx` and follow the contributor instructions.

## Find a working example

- Read a nearby caller and its test before introducing a new pattern.
  Use `dx search TERM DIR` to find literal uses.
- Discover library operations with `dx help --search map` and inspect a signature with `dx help std/array/map`.
  Try a closed expression with `dx eval '(+ 20 22)'`.
- Run `dx check FILE` for a type check and `dx run FILE` for a script with a `main` function.
  Use `dx type FILE LINE COLUMN` or `dx definition FILE LINE COLUMN` on an identifier.

## Create a project

If `dx help new` lists the command, use `dx new hello` or `dx new --lib labels` in the parent directory.
Choose a new directory and run `dx test` inside it.
For the command, run `dx run . Ada` and expect `Hello, Ada!`.

To try `labels` in `hello`, run `dx fetch --workspace . --prepare-update review --add-path labels ../labels hello` from the parent.
Inspect `dx fetch --workspace . --plan --summary --candidate review hello` before resolving the proposal.
Use `--candidate review` for checks against the resolved inputs and keep acceptance separate from testing.

When the installed command supports `--exposes`, use `dx deps --registry --exposes MODULE DIR` to find packages in an ordinary checkout.
For a trusted repository and full commit ID, `dx fetch --registry REPOSITORY COMMIT --exposes MODULE --json` searches committed declarations.
Check the package directory when several libraries expose the same module.
In dialect-X 0.16.0 or later, use Go to Definition on a local dependency nickname or path and Find All References on the library name to see direct consumers.
When `dx deps --help` lists `--why`, trace a dependency with `dx deps --why NAME PROJECT` before proposing a removal.
Run `dx check --all --candidate review PROJECT` and `dx test --candidate review PROJECT` on the resolved proposal.
On a resolved proposal, use `dx fix --suggest-import --candidate review FILE.dx` and pipe the `--import` preview to `dx test --candidate review --stdin-file FILE.dx` before changing a saved test.

## Start with a test

Save this block in `score.test.dx` and run `dx test score.test.dx`.
The inline namespace qualifies the call as `score/points` while the declaration stays local.

```dx
(namespace score
  ; Computes the score for completed rounds.
  (export/fn points [(rounds i32/T)] i32/T
    (* rounds 3)))

(test "two rounds score six"
  (= (score/points 2) 6))
```

To extract the module, move the contents of `(namespace score ...)` into a sibling `score.dx` and replace the namespace form in the test with `(import score)`.
Run the same test again.
The caller stays unchanged.

For a small command, put the following in `main.dx` beside `score.dx`.
Run `dx run main.dx` and expect `6`.

```dx
(import score)
(import std/cli)

; Prints the score for two rounds.
(fn main [] unit/T
  (cli/println (score/points 2)))
```

## Edit a module

1. Inspect a declaration regardless of visibility with `dx select --forms '(any (form export/fn points) (form fn points))' score.dx`.
   For repeated queries, send one selector per line to `dx select --stdio score.dx`.
2. Preview a scoped change with `dx select '(replace (inside (form export/fn points) (atom 3)) 4)' score.dx` and review the matches.
   For a binding rename, select a single occurrence with `dx rename score.dx --select '(inside (form *) (atom rounds))' completed` and review the returned source.
   Neither preview writes the file.
3. During a series of edits, keep `dx check --stdio score.dx` open.
   Send `check` or `type --select (atom rounds)` on its own line and read one JSON reply per request.
   Send `check` again after saving the entry or an import.
4. Run `dx fmt --check score.dx score.test.dx` and `dx test score.test.dx` after the intended edit.
   For sibling libraries, pass `--workspace .` immediately after the command from the shared root, as in `dx test --workspace . --filter 'two rounds' score.test.dx`.
   Check the test names as well as the pass count.

When `dx test --help` lists `--changed`, preview the Git working tree with `dx test --changed --list --explain`.
Add `--inline` to include tests in ordinary sources and marked examples.
Omit `--list` to run the selected tests.
For an interactive loop, `dx test --watch --changed` follows saved edits until you press Ctrl+C.

## Check callers before saving

With dX v0.40.0 or later, run `dx check --all` at the project root to check all sources and tests without executing them.
Pipe a proposed `score.dx` into `dx check --all --stdin-file score.dx` to include unopened callers.
For an exported function, run `dx rename --all main.dx --select '(atom score/points)' total` to preview edits across the project.
Review each path, original source digest and UTF-16 range before editing.
If `dx rename --help` lists `--apply`, save the output in a new file and pass the reviewed bytes to `dx rename --apply PLAN.json` in the same workspace.
If a file or caller changed, review a new preview.
After a successful edit, run `dx check --all` and the relevant tests.
A true `implicitWasmExport` means the automatic Wasm name would change too.
Keep quoted host labels stable and check callers outside this project separately.

## Find a missing import

If `dx fix --help` lists `--suggest-import`, use `dx fix --suggest-import --json main.dx` on a complete qualified call.
Compare the module paths, signatures and documentation before choosing a provider.
For `cli/println`, preview `dx fix --import std/cli main.dx` and inspect the checked source.
Pipe that preview to `dx definition --stdin-file main.dx --select '(atom cli/println)'` to verify the target before writing.
Apply the reviewed choice with `dx fix --import std/cli --write main.dx` and run the affected tests.

## Review unread names

Use `dx lint FILE.dx` to find local names and parameters with no reads.
If `dx lint --help` lists `--preview-fix`, pipe a draft to `dx lint --preview-fix --stdin-file FILE.dx` to review a checked copy.
The preview replaces only unread direct `let` and `let/*` names with `_`.
Keep initializer effects, pattern bindings and parameter labels intact.
Run the relevant tests after applying a change.

## Expose a service

When `dx example --list` includes `catalog`, run `dx example catalog demo` and `dx test demo`.
Use `dx cli demo/greet.dx --help` to list methods and `dx cli demo/greet.dx greet --name Ada` to call one.
Keep the exported `catalog` and `handle` signatures in the example.
Use `dx jsonrpc` or `dx mcp` with the same file for standard input and output.
For a service below its `lib.dx` or one that imports a sibling library, put `--workspace DIR` immediately after the command name.
Include the manifest and its local dependencies in that directory.
Start a loopback listener only on request with an explicit port, connection count and timeout.

## Conventions

Indent by two spaces and start the first binding on the line after `(let/* [`.
Document each export with a direct summary starting with a single `;`.
Use `fn` for helpers and `T` for a module's principal type.
Put conversions on the destination module, as in `list/of-iter`.
Keep I/O in thin adapters so pure decisions can be tested directly.

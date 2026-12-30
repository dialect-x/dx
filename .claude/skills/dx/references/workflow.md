# Editing and testing a module

[Documentation](../../../../docs/index.md) · [Commands](commands.md) · [Glossary](../../../../docs/glossary.md)

## Editing an existing module

Inspect public signatures with `./dx help --file FILE` or add a name for the full Markdown.
Find examples with `./dx search TERM DIR`.
Keep [`./dx check --stdio ENTRY`](commands/types.md) open across edits to the entry or its imports.
For sibling libraries use `./dx check --workspace . --stdio ENTRY` from their shared root.
Each request takes one line and returns one JSON reply.

```sh
./dx check --stdio examples/hello.dx <<'EOF'
check
type --sexp --with-definition --select (atom cli/args)
patch (replace (inside (form fn main) (text "Hello from dX!")) "Ready")
EOF
```

The second reply reports the type and definition in `forms`.
The third returns the checked revision in `source` and leaves the file unchanged.
To apply a [structural edit](commands/select.md), review the matches and run `./dx select --check --write QUERY FILE`.
When exactly one form should change, use `(replace QUERY FORM :expect 1)` or `(remove QUERY :expect 1)` to catch a stale or overly broad selector.
Send `check` after saving and run the affected tests.
Check each named component target from its library directory with a workspace that includes the WIT files.
From the checkout root, run `(cd tests/fixtures/component/label && ../../../../dx check --workspace ../../../.. --target label)` for the label component.

## Short feedback loop

- Try a closed expression with `./dx eval '(+ 20 22)'` using a current standalone compiler.
  Use `./dx eval` for multiline expressions and `:cancel` to discard unfinished input.
  Add `--import std/path` for pure calls such as `(path/resolve "src" "main.dx")` and repeat `--import` for other standard namespaces.
  Use `./dx eval --type EXPR` to inspect a type without executing the expression, including functions that have no preview.
  Use `./dx eval --timeout 100` for an optional per-expression execution limit in milliseconds.
  For repeated single-line queries use [`./dx eval --stdio`](commands/evaluate.md).
- Run `./dx help --sexp --file FILE` to get each local member’s `(location LINE FORM-OFFSET NAME-OFFSET)`.
  Pass the name offset to `./dx type --with-definition FILE --offsets N` on the same revision.
  To list just the functions, pipe the help output to `./dx select --forms '(form fn)' -`.
- Run `./dx check FILE` for a complete program check and `./dx run FILE` for a script with a `main` function.
  See [hello.dx](../../../../examples/hello.dx).
- Use `./dx type FILE LINE COLUMN` and `./dx definition FILE LINE COLUMN` on an identifier.
  Query signatures and definitions of inline exports with `./dx type --with-definition FILE --select '(name (form export/fn))'`.
  Use `--sexp` to pipe checked signatures to `./dx select --forms '(clause :result bool/T)' -` for functions returning a boolean.
  Use `./dx references FILE --offset N` to find same-spelling uses of one binding in the entry file.
  Preview an explicit local rename with `./dx rename FILE --offset N NEW-NAME` before editing.
  For an unsaved buffer, [preview on its snapshot](../../../../docs/guide/embedding.md) and discard the answer if the buffer changes.
  For a broader change, use `./dx definition FILE --select '(atom NAME)'` to distinguish bindings that share a spelling.
  Use `./dx type FILE --select '(inside (form fn NAME) (atom TOKEN))'` to inspect types in one function.
  Use `./dx select --forms '(nth (form fn NAME) 2)' FILE` to inspect just a private function’s parameters.
  Change the index to `-1` for its final expression or add indices to [descend through nested groups](commands/select.md).
  Use `./dx effects FILE --select '(form export/fn)'` to inspect host imports and unresolved calls for all `export/fn` declarations in a single check.
  Use `./dx search TERM PATH` for examples and `./dx select '(form fn NAME)' FILE` for structure.
- Run `tools/seed.sh` once in a fresh checkout to install its pinned [seed](../../../../docs/guide/compiler.md#bootstrap-the-standalone-compiler).
  With a trusted command at `lib/dx.wasm`, the launcher rebuilds the compiler when its inputs change.
  Without a seed, supply a trusted standalone compiler explicitly or install the pinned release.
  To select another build, run `export DX_COMPILER="$PWD/dx.wasm"`.
  Override it once with `--compiler FILE.wasm` immediately after the command or restore the default with `unset DX_COMPILER`.
- For queries inside dX programs, reuse a [selector document](commands/selectors.md) for each source text.
- To inspect context at a zero-based UTF-16 offset, run `./dx select --spans '(path N)' FILE`.
  This keeps deeply nested results compact by emitting only file names and ranges.
  Use `./dx select --forms '(at N)' FILE` to inspect the innermost form before replacing it.
- For repeated structural lookups and patch previews, send one S-expression per line to [`dx select --stdio`](commands/selectors.md#selector-sessions).
- For repeated command edits, use [`dx build --stdio`](commands/check.md#build-sessions) and close stdin when finished.
  Compare fresh and resident builds with `bench/build-session.sh 7` before attributing a delay to code generation.
- Format related files together with `./dx fmt FILE...` or check formatting and public documentation across the checkout with `tools/check-docs.sh --source`.
  Write named boolean tests in `*.test.dx` and run `./dx test --filter TEXT FILE`.
  For [repeated tests](commands/tests.md#test-sessions), send `test` or `list` to `./dx test --stdio --filter TEXT FILE` after each edit.
  Pipe a quick test into `./dx test -` or [test an unsaved revision](commands/tests.md) with `./dx test --workspace . --stdin-file PATH.test.dx`.
- For repository work follow [AGENTS.md](../../../../AGENTS.md).
  Publish independently reusable libraries with their own `lib.dx` in [a package repository](https://github.com/dialect-x/pkg).
  Before integration, run `./dx check std/NAME.dx` and `./dx test tests/NAME.test.dx`.
  A standalone import only checks the checkout.

For example, save this as `map.test.dx` and run `./dx test map.test.dx`.

```dx
(import std/array)

(test "map doubles integers"
  (let/* [
    (xs (array/literal i32/T 1 2 3))
    (doubled (array/map xs (lambda [x] (* x 2))))]
    (= (array/get doubled 1) 4)))
```

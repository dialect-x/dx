# Inspect source and data

[Documentation](../index.md#walkthroughs) · [Quick start](../../README.md#quick-start) · [Glossary](../glossary.md)

## Generating a module reference

In the current checkout, inspect a local module without building it or following its imports.
Pass a symbol for its full documentation or pipe the public signatures into a selector.
Use `--search` to match public names and their documentation, including lines below the summary.
Structured results keep the locations in the original source.

```sh
./dx help --file support/catalog.dx
./dx help --file support/catalog.dx catalog
./dx help --file support/catalog.dx --search 'structured local'
./dx help --sexp --file - --search 'structured local' < support/catalog.dx | ./dx select --forms '(form location)' -
./dx help --sexp --file - < support/catalog.dx | ./dx select --forms '(form fn)' -
```

Run the [manual generator](../../support/README.md#generating-an-api-page) on a dX source file to create a self-contained HTML document.

```sh
./dx run support/manual.dx std/comment < std/comment.dx > comment.html
```

Open `comment.html` in a browser to read the module overview, navigate public signatures and follow documentation warnings.
The generator reads [documentation comments](../../.claude/skills/dx/references/language/syntax.md#documentation-comments) and displays fenced examples without executing them.
Run `./dx test std/comment.dx` separately to check its examples.

## Finding and editing code

Use `./dx type --with-definition std/option.dx --select '(name (form export/fn))'` to inspect public functions in one check.
The selector picks the name of each function, including generic functions, without matching calls in its body.

To find public functions that return a boolean, pipe the checked types into a second selector.

```sh
./dx type --sexp std/text.dx --select '(name (form export/fn))' |
  ./dx select --forms '(child (clause :result bool/T) (text))' -
```

This prints the names of functions such as `starts-with` and `contains`.
A boolean parameter alone does not match.

Run [`./dx effects examples/hello.dx main`](../../.claude/skills/dx/references/commands/grants.md#querying-host-access) to trace a function’s host imports without running it.
Try `./dx effects examples/serve.dx main respond` to compare the server with its host-independent request handler in one check.

## Find a missing import

With dX v0.52.0 or later on your path, start in an empty directory.
The new library supplies a greeting function, but the caller below only imports the standard command module.

```sh
dx new --lib welcome
cd welcome
cat > main.dx <<'DX'
(import std/cli)

(fn main [] unit/T
  (cli/println (greeting/message "Ada")))
DX
dx fix --suggest-import main.dx
```

The suggestion shows `(import greeting)`, the signature of `message` and its documentation.
The compiler checked that inserting this one import would fix the file.
Preview the revised text and follow the call to its definition without saving.

```sh
dx fix --import greeting main.dx
dx fix --import greeting main.dx |
  dx definition --stdin-file main.dx --select '(atom greeting/message)'
```

The definition points to `greeting.dx`.
Apply the import, run the caller and check the library test.

```sh
dx fix --import greeting --write main.dx
dx run main.dx
dx test
```

The command prints `Hello, Ada!` and the test passes.
Neither step changes `lib.dx` or needs a download.

If two modules supply the same function, compare both signatures and choose a path explicitly.
For example, a local `cli.dx` and `std/cli` can both supply `cli/println`.
In a library, suggestions can also come from an exposed module of a [direct dependency](first-package.md) that you already have locally.
Before accepting a [proposed package](../spec/dependencies.md#resolving-the-proposal-during-the-search), use `dx fix --suggest-import --candidate review main.dx` to see the imports available to the proposed version of the project.
Use the same `--candidate review` with `dx fix --import` to preview the change.
The preview leaves the source and accepted dependencies unchanged.
To [inspect the proposed dependency](../spec/commands.md#inspecting-the-proposed-project), pass the same directory to `dx definition` or `dx type` when piping in the preview.
In [dialect-X 0.12.0 or later](../../plugins/vscode/README.md#add-a-missing-import), choose a module in **Quick Fix** or complete `cli/pri` to insert both the function name and its import.
See [checked imports](../../.claude/skills/dx/references/commands/patch.md#add-a-checked-import) for aliases, JSON output and library workspaces.

## Look up a declaration

Run `./dx definition tools/find-files.dx --select '(atom repository-path/files)'` to find the declaration in `tools/repository-path.dx`.
Each match reports its UTF-16 span and the path, line and column of the declaration.
Try `'(inside (form fn show) (atom problem))'` to trace both uses of `problem` back to the match pattern.
Compare the two results for `'(inside (form fn show) (atom path))'` to see which record declares each `path` field.

Run `./dx type tools/find-files.dx --select '(atom show)'` for the signature of `show`.
Use the previous two selectors with `dx type` for the type of the pattern variable `problem` or the field `path`.
For repeated [type queries](../../.claude/skills/dx/references/commands/types.md), send `type LINE COLUMN` to `./dx check --stdio FILE`.

With the self-hosted compiler, pass the `start` of an atom from `dx select --json` directly to either command.
For example, the following queries inspect `cli/println` in the same version of the file.

```sh
./dx select --json '(atom cli/println)' examples/hello.dx
./dx type examples/hello.dx --offset 119
# (-> text/T unit/T)
./dx definition examples/hello.dx --offset 119
```

To inspect several occurrences together, use `--select` with a query that returns atoms.
The compiler selects and resolves names in one snapshot, even if the file changes while the command runs.
Each result includes the original UTF-16 span and the inferred type or definition location.

```sh
./dx type tools/find-files.dx --select '(inside (form fn show) (atom path))'
# [{"start":292,"end":296,"type":"text/T"},{"start":353,"end":357,"type":"text/T"}]
./dx definition tools/find-files.dx --select '(inside (form fn show) (atom path))'
```

## Trace uses and preview a rename

To see which uses belong to one binding, select a single occurrence.
Here the compiler finds three occurrences of the local `files` and skips the parameter with the same name in another function.

```sh
./dx references tools/find-files.dx --select '(inside (form iter/filter) (atom files))'
```

The search includes the declaration when present and covers only the same spelling in the current file.
For a file-wide view, [`./dx bindings tools/find-files.dx`](../../.claude/skills/dx/references/commands/analysis.md#binding-snapshots) links local reads to their declarations before optimization.
Use [`./dx calls tools/find-files.dx`](../../.claude/skills/dx/references/commands/analysis.md#call-snapshots) to see which function a call reaches and which parameter receives each argument.
Add `--bindings` before the filename to [trace results through local names](../../support/README.md#checking-unit-annotations).
For repeated analysis, start `./dx check --stdio FILE` and send `bindings`, `calls` or `calls --bindings` on separate lines.

To preview a local rename, give the same anchor and a new name.
The compiler rechecks the result and rejects a rename that would capture another variable.
This prints the updated file and leaves the original untouched.

```sh
./dx rename tools/find-files.dx --select '(inside (form iter/filter) (atom files))' paths
```

For an exported function, use [project references](../../.claude/skills/dx/references/commands/types.md#find-project-references) to include its declaration and callers across files.
This form requires a build where `./dx references --help` lists `--all`.

```sh
./dx references --workspace examples/greet --all examples/greet/main.dx --select '(atom greeting/arguments)'
```

To rename a public function, start at its declaration or a caller.
With dX v0.40.0 or later, preview all the affected files in one project.

```sh
./dx rename --workspace examples/greet --all examples/greet/main.dx --select '(atom greeting/arguments)' parser
```

The [JSON preview](../../.claude/skills/dx/references/commands/types.md#preview-an-exported-function-rename) lists four changes across three files.
It changes the declaration in `greeting.dx`, the call in `main.dx` and two uses in `greeting.test.dx`.
The call becomes `greeting/parser`.
The flag `implicitWasmExport` is true because a module built from `greeting.dx` would also expose the new name.
No files change on disk.
See [applying a reviewed rename](cli.md#apply-a-reviewed-rename) to save the preview and update a working copy of the example.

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

## Rename a named parameter

Start in an empty directory with dX v0.51.0 or later.
The library below takes a parameter called `name`.
Its caller supplies a local variable with the same spelling.

```sh
dx new --lib labels
cd labels
cat > main.dx <<'DX'
(import greeting)
(import std/cli)

(fn main [] unit/T
  (let name "Lin" (cli/println (greeting/message :name name))))
DX
dx run main.dx
dx definition main.dx --select '(atom :name)'
dx references --all main.dx --select '(atom :name)'
```

The definition points to the parameter in `greeting.dx`.
The project report identifies its function with `"parameterOf":"message"`.
It lists the declaration, the read inside `message` and the label in `main.dx`.

```sh
dx rename --all main.dx --select '(atom :name)' person > rename.json
dx rename --review rename.json
dx rename --apply rename.json
dx run main.dx
dx test
```

The review shows three edits in two files.
The call becomes `(greeting/message :person name)`.
The argument still reads the caller’s variable and the program prints `Hello, Lin!` both times.
The original test passes `"Ada"` positionally and needs no edit.
The same preview works from the parameter declaration or its use in the body.
If a field and its value share a shorthand such as `{:name}`, write `{name name}` to separate the two before renaming.

## Search and edit forms

Use `./dx search -l 'std/digraph'` for a repository-wide literal search or `./dx search 'digraph/connect' tools` for lines under one directory.
Use `./dx search -i STRASSE` to find spellings such as `Straße` and print the original lines.

Use [structural editing](../../.claude/skills/dx/references/commands/select.md) to find calls and preview changes without matching comments or string contents.

```sh
./dx select '(inside (form fn main) (form cli/println))' examples/hello.dx
./dx select '(replace (inside (form fn main) (atom cli/println)) cli/eprintln)' examples/hello.dx
```

Use `any` to inspect several names in one pass.
Each occurrence appears once in source order, even when it matches multiple alternatives.

```sh
./dx select --forms '(any (form export/fn map) (form export/fn scan))' std/iter.dx
./dx type examples/hello.dx --select '(any (atom main) (atom cli/println))'
```

Use `(remove SELECTOR)` to delete matching forms while keeping the surrounding text.
Combine removals and replacements in a patch to preview several edits against the same source.
The following command changes the output stream and renames both occurrences of `first`.

```sh
./dx select --check '(patch (replace (atom cli/println) cli/eprintln) (replace (atom first) greeting))' examples/hello.dx
```

Add `--write` before the patch to apply it to one file after the complete revision passes type checking.
If two rules target overlapping ranges, the entire patch fails and the file stays unchanged.

Use `--source` to pipe the revised program into another command without changing the file.

```sh
./dx select --source '(replace (atom cli/println) cli/eprintln)' examples/hello.dx |
  ./dx fmt - |
  ./dx check -
```

Use `./dx select --spans '(path 1)' examples/hello.dx` to see the enclosing declaration and token at UTF-16 offset 1.
The output is a stream of `(span "FILE" START END)` records, so an editor can request context without copying the text of every ancestor.

For [repeated lookups and previews](../../.claude/skills/dx/references/commands/selectors.md#selector-sessions), send one selector per line to `./dx select --stdio compiler std`.
Each reply contains matching records or a diagnostic.
The session notices file edits and reuses unchanged syntax trees.
To run the session in dX with a single directory grant, use `./dx select --stdio std -- text.dx array.dx`.
The paths after `--` are relative to `std`.

For a [rewrite](../../.claude/skills/dx/references/commands/rewrite.md) that reuses the original argument, try `./dx select --check '(rewrite (form cli/println) (cli/eprintln (:use 1)) :expect 1)' examples/hello.dx`.
For an unbound call such as `cli/println`, [find a missing import](#find-a-missing-import) and preview the checked source.
For a missing closing delimiter, preview `./dx fix FILE` before using `./dx fix --write FILE`.

## Test a module before saving it

A shop charges 10 per item and reduces the price to 8 when someone buys five or more.
Change the discount rule to say “at least five” without losing the discount on the fifth item.

Use [dX v0.16.0](../../releases/v0.16.0.md) or later and start in an empty directory.
If you use a source checkout, run `export PATH="$PWD:$PATH"` from its root before switching directories.
The price module tests the unit price directly.
The cart module tests the total for six items.
The order tests and the quote command also exercise the rule through the cart.

```sh
mkdir -p shop/src shop/tests
printf '%s\n' '(library "shop" (source "src") (expose cart))' >shop/lib.dx
cat >shop/src/price.dx <<'DX'
; Returns the unit price for this order.
(export/fn unit-price [(count i32/T)] i32/T (if (> count 4) 8 10))

(test "fifth item qualifies" (= (unit-price 5) 8))
DX
cat >shop/src/cart.dx <<'DX'
(import price)

; Returns the total after applying the quantity discount.
(export/fn total [(count i32/T)] i32/T (* count (price/unit-price count)))

(test "six discounted items" (= (total 6) 48))
DX
cat >shop/tests/order.test.dx <<'DX'
(import cart)

(test "four at full price" (= (cart/total 4) 40))
(test "five at a discount" (= (cart/total 5) 40))
DX
cat >shop/quote.dx <<'DX'
(import cart)
(import std/cli)

; Prints the total at the discount boundary.
(fn main [] unit/T (cli/println (cart/total 5)))
DX
module=shop/src/price.dx
suite=shop/tests/order.test.dx
dx test --as-module "$module" shop/src/cart.dx
dx test --find-library "$suite"
```

For repeated edits, [keep a checker open](../spec/commands.md#checking-a-change-to-an-imported-module) and send each proposed price function with `check-import`.

First try changing only the number.
The new comparison still returns a boolean, so the type check succeeds.
Run the suite against the preview to catch the change in behavior.

```sh
wrong='(replace (exact (> count 4)) (> count 5) :expect 1)'
dx select --check --as-module --against "$suite" --source "$wrong" "$module" |
  dx test --find-library --stdin-import "$module" "$suite"
```

The second test fails with an expected total of 40 and an actual total of 50.
The files on disk still contain their original text.
To [find the callers before saving](cli.md#test-a-change), pipe the same preview into `dx test --find-library --stdin-import "$module" shop`.
The directory selects matching `*.test.dx` files and leaves the inline module tests to `--as-module`.
To try several price rules, [keep a test session open](../../.claude/skills/dx/references/commands/tests.md#test-sessions) and send each draft with `test-import`.

Now change the operator as well.
Use `--against-module` to check the cart under its library name with the proposed price function.
Pipe the preview into `dx build` to try the command before saving.
It prints `40` for five items.
For several drafts, [start a build session](../spec/commands.md#checking-a-change-to-an-imported-module) and send each proposed price function with `build-import`.

```sh
patch='(replace (exact (> count 4)) (>= count 5) :expect 1)'
dx select --check --as-module --against-module shop/src/cart.dx --source "$patch" "$module" |
  dx build --stdin-import "$module" shop/quote.dx -o preview.wasm
wasmtime preview.wasm
```

Name the price module itself with `--test` to run the unit price test against the draft.
Use `--test-module` to run the cart’s own test with the same proposed price function.
Then check the quote command and run the order tests against the same draft.
The first failure stops the edit before anything is saved.
Build the saved command and compare its bytes with the preview.

```sh
dx select --check --as-module --test "$module" --test-module shop/src/cart.dx \
  --against shop/quote.dx --test "$suite" --write "$patch" "$module"
dx test --as-module "$module" shop/src/cart.dx
dx test --find-library "$suite"
dx build shop/quote.dx -o saved.wasm
cmp preview.wasm saved.wasm
```

All four tests pass on the saved project.
To work on a draft in an editor, use [`--stdin-file`](../../.claude/skills/dx/references/commands/select.md) with a preview in place of `--write`.

## Exploring dependencies and data

Find the modules affected by a change to `std/json` or inspect just one file in a directory.
The [import report](../../compiler/dependency.dx) reads dX files under the granted directory and visits each namespace once, including in cycles.
Use `--reverse` with several starting namespaces to find their dependents in one traversal.
For [JSON settings](../spec/data-imports.md) and [CSV columns](../spec/csv-imports.md), keep the double quotes around the path to distinguish it from a dX namespace.
Use `--prefix std` to give those files their `std/` names and `--direct` to limit the report to immediate neighbors.

```sh
./dx run --read-dir std compiler/dependency.dx --prefix std --reverse std/json std/csv
./dx run --read-dir tests compiler/dependency.dx --reverse '"fixtures/settings.json"'
./dx select '(inside (file "websocket.dx") (form export/fn advance))' std
printf '%s\n' '{"build":{"target":"wasm-gc"}}' | ./dx run tools/json-sexp.dx | ./dx select '(form field "target")' -
```

To list the WIT directories used by application targets, pipe the targets with a `path` into a dX script.

```sh
./dx select --forms '(inside (file "lib.dx") (enclosing (form world) (form path)))' examples | ./dx run tools/sexp-query.dx path
```

The [tagged tree reader](../../std/sexp.dx) uses [typed parser combinators](../../.claude/skills/dx/references/standard-library/parsing.md#typed-parser-combinators).
Pipe a tree into the [query command](../../tools/sexp-query.dx) to print every matching subtree in preorder.

```sh
printf '%s\n' '{"prices":[1.00,2.50]}' | ./dx run tools/json-sexp.dx | ./dx run tools/sexp-query.dx number
```

Use `--records` to select only top-level records and preserve their exact spelling, including escapes and internal line breaks.

```sh
printf '%s\n' '(item  "a\u0062") (skip (item "nested"))' | ./dx run tools/sexp-query.dx --records item
```

See [directory and data queries](../../.claude/skills/dx/references/commands/search.md#directory-and-data-queries) for the traversal rules and JSON adapter.

## Typed tables and reports

The [test catalog](../../tools/test-group.dx) stores rows as dX values.
Its `Row` struct defines the columns.
The [report command](../../tools/test-report.dx) imports a filtered view and prints CSV.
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
See [adding completion to your own command](../../.claude/skills/dx/references/commands/completion.md).

See [typed tables](../../.claude/skills/dx/references/commands/search.md) for filtering and patching individual cells.

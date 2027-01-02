# Querying types and definitions

[Documentation](../../../../../docs/index.md) · [Commands and scripts](../commands.md) · [Glossary](../../../../../docs/glossary.md)

Use `./dx type FILE LINE COLUMN` to print a type.
Lines and columns start at one.
Columns count Unicode scalars.
Place the cursor inside an identifier.
For a [named argument](../language/arguments.md), place it on the colon or the label.
In `(amount :tax tax)`, `dx definition FILE --select '(atom :tax)'` finds the parameter declared by `amount`.
The value after the label still resolves in the caller.
Use `dx type --with-definition FILE --select '(atom :tax)'` to see the expected input type at each call, including the unwrapped item type for optional arguments.

For a [nested library](../../../../../docs/spec/commands.md#finding-the-library-for-a-nested-entry), use `--find-library` to resolve imports from a test or command and `--as-module` to query the source under its import name.
Both options work with `type`, `definition`, `references`, `rename`, `effects`, `bindings` and `calls`.
Place the option after `--workspace DIR` and before output options such as `--with-definition` or `--edits`.
The working directory is the default search boundary.

Use `--stdin-file FILE.dx` in place of the filename to inspect an unsaved revision with its usual imports.
For example, `dx type --as-module --with-definition --stdin-file app/src/items.dx --select '(atom price)' < draft.dx` reports types and definitions for the draft.
The parent directory must exist but `items.dx` can be new.
Use the resulting spans only with that revision.

For a [proposed dependency](../../../../../docs/spec/commands.md#inspecting-the-proposed-project), add `--candidate DIR` before any output options and after any library selection.
Use the same proposal for both sides of a pipeline.
For example, run `dx fix --import page/view --candidate ../review main.dx | dx type --candidate ../review --with-definition --stdin-file main.dx --select '(atom view/render)'` to follow the proposed import without saving.
This works for named sources with `type`, `definition`, `references`, `bindings`, `calls` and `effects`.
Use the accepted project for `references --all` and `rename`.
See [how to inspect an effect change before saving](../../../../../docs/guide/method-effects.md#inspect-a-call-and-its-permissions).

For semantic queries on the current file, prefer `./dx type FILE --select QUERY` or `./dx definition FILE --select QUERY`.
The self-hosted compiler matches atoms and checks their meanings against the same snapshot.
Use an atom query such as `(atom files)` or constrain it with `(inside (form fn run) (atom files))`.
Form and enclosing queries return groups and are rejected even when they would match nothing.
The JSON array contains `start`, `end` and either `type` or `definition` for each match in source order.
Each range is half-open and counts UTF-16 code units from zero.
No matches produce `[]` while a matched atom without a semantic answer keeps its span and a `null` field.

Use `./dx references FILE LINE COLUMN`, `--offset N` or `--select QUERY` to inspect one binding with the self-hosted compiler.
The position must fall on a resolved symbol and a selector must match exactly one atom.
The result lists `start`, `end` and `definition` for each symbol or label in the entry file with the same name and declaration.
A label span includes its colon.
It includes the declaration when written there and excludes shadowed bindings.
For an exported dX function, [use `--all`](#find-project-references) to follow qualified calls in other files.
In `(export cost)`, the name refers to the declaration of `cost` in the same namespace.
In `(export "cost" cost)`, only the final name refers to the declaration.

For a [generic method](../../../../../docs/guide/method-effects.md#inspect-a-call-and-its-permissions), start on the name in the trait to find its implementations, effect grants and calls in that file.
An inherited use refers to the method on its declaring trait.
The name of a trait, an associated type or a type parameter also works as a starting point.
Parameters with the same spelling in separate declarations have separate results.

With a [settings file](../../../../../docs/spec/data-imports.md#check-a-settings-file-directly) as the entry, use `./dx type --with-definition tests/fixtures/settings.json --select '(atom port)'`.
The selector matches decoded keys and returns spans that include their original quotes.
Here `port` matches a getter, a field of `Record-preferred` and a field in each of three rows of `Row-servers`.
Use the last reported definition in `./dx references tests/fixtures/settings.json 24 6` for the three fields that share the first row’s declaration.
The selector `(atom enabled)` also works for references because it matches a single key.
For a [CSV table](../../../../../docs/spec/csv-imports.md#checking-a-table-directly), `./dx type --with-definition tests/fixtures/columns.csv --select '(atom code)'` locates the quoted header.
To change either file in a checker session, send `check-source` with the revised document.

To preview a local rename, use `./dx rename FILE LINE COLUMN NAME`, `./dx rename FILE --offset N NAME` or `./dx rename FILE --select QUERY NAME`.
Use a required parameter or an explicit local binding and supply one unqualified symbol as the new name.
For example, `./dx rename tools/find-files.dx --select '(inside (form iter/filter) (atom files))' paths` preserves the unrelated parameter named `files`.
In `(let keep (lambda [x] x) (let alias keep (alias 42)))`, renaming `keep` changes the declaration and the initializer of `alias`.
Renaming `alias` changes its binding and call while leaving `keep` intact.
By default the command writes the entire revised source to stdout and preserves line endings and trailing whitespace.
It never writes the file.
A failure produces a diagnostic on stderr and no source.
The compiler checks the revised program and compares local bindings for both names to catch capture even when the types agree.
Expand record shorthand first and handle optional parameters, defaulted parameters and top-level names separately.

Use `--edits` before the filename to get a checked [structural replacement](patch-api.md) as JSON.
Each pair in `spans` is a half-open range of UTF-16 code units in the original buffer, ordered by increasing start.
Apply the same `replacement` to the spans from last to first before making any other edits to that buffer.

```sh
printf '%s' '(fn f [(x i32/T)] i32/T (+ x 1))' | ./dx rename --edits - --offset 8 amount
```

```json
{"spans":[[8,9],[27,28]],"replacement":"amount"}
```

In a resident `dx check --stdio FILE` session, omit the file argument and send `rename LINE COLUMN NAME`, `rename --offset N NAME` or `rename --select QUERY NAME`.
Write the selector directly without shell quotes.
Add `--edits` immediately after `rename` for the same object in the reply’s `edits` field.
For an unsaved revision, the spans refer to the source supplied with `check-source`.
For a structural edit, send `patch` followed by one or more `(replace QUERY FORM)` or `(remove QUERY)` clauses on the same line.
Every clause matches the original entry and the compiler checks the combined result under that entry’s path.
Use `:expect N` inside a clause to [require a match count](patch.md).
An overlap, a count mismatch, zero matches across all clauses or a failed check returns a diagnostic without source.
Use `rename` when the edit needs to preserve local bindings.

The first request changes the parameter and its use to `amount`.
The second updates two expressions in the same unsaved buffer independently of the first preview.

```sh
./dx check --stdio examples/hello.dx <<'EOF'
check-source "(fn add [(x i32/T)] i32/T (+ x 1))" rename --select (inside (form +) (atom x)) amount
check-source "(fn add [(x i32/T)] i32/T (+ x 1))" patch (replace (atom +) -) (replace (atom 1) 2)
EOF
```

The `source` field contains the complete revised entry on success.
No request writes a file or installs its preview as the next revision.
To inspect the result, send it back as the source string of a new request.

With the self-hosted compiler, use `./dx type FILE --offset N` or `./dx definition FILE --offset N` to inspect a selector hit directly.
Take the zero-based UTF-16 `start` of an atom from `dx select --json` against the same file revision.
An enclosing form starts at a delimiter, so select its name when you need a symbol.
CRLF counts as two units and supplementary characters count as two units.
Splitting a surrogate pair or exceeding the source length is an error.
The end of the source is a valid cursor with no answer.
A position on a [marked example](tests.md#testing-source-examples) code line uses the file's test imports for type, definition and reference queries.
A batch that includes such a position uses the test entry for every answer.
Selectors still match ordinary source.

For multiple hits, use `./dx type FILE --offsets N ...` or `./dx definition FILE --offsets N ...` to check the graph once.
Pass at least one offset.
The output is a JSON array in the original order, including repeated positions and `null` for misses.
An invalid offset fails the whole request without partial output.

Use `dx type --with-definition FILE --offsets N ...` for a JSON array of paired answers from one checked snapshot.
Use `dx type --with-definition FILE --select QUERY` for the same answers with original atom spans.
Both forms accept `-` for stdin.

Use `dx type --sexp FILE --select QUERY` to produce one form per atom in source order.
For example, the following pipeline selects functions whose outer result is `bool/T`.

```sh
./dx type --sexp std/text.dx --select '(name (form export/fn))' |
  ./dx select --forms '(child (clause :result bool/T) (text))' -
```

A row such as `(type "value" (span 4 9) :type (-> i32/T) :result i32/T)` keeps the original spelling quoted and the inferred type queryable.
The half-open span counts UTF-16 units from zero in the original source.
Only arrow types include `:result`, which excludes trailing effect bounds.
An absent type prints as `:type ()` and no matches produce empty output.
Add `--with-definition` to include `:definition "PATH:LINE:COLUMN"` or `:definition ()`.
Pass `-` to read unsaved source from stdin.

In a resident checker, send `type --sexp --select QUERY` or `type --sexp --with-definition --select QUERY`.
The JSON reply contains the S-expression rows in a single `forms` string separated by newlines, with no trailing newline.
No matches returns an empty string.
For a `check-source` request the spans refer to the unsaved text and definitions retain the entry's file path.

Read `type` and `definition` independently because an inferred type can have no declaration.
For example, selecting `array/get` in `(|> flags (array/get 0))` with `flags` of type `(array/T bool/T)` gives `(-> (array/T bool/T) i32/T bool/T)` and a null definition.
The same rule applies to ordinary calls, packed array reads and writes, text indexing and scalar arithmetic.
Wide integer operations show a pair result with the low word first.
Memory operations show the runtime arguments and result, excluding memory names, offsets, alignment and literal lane indices.
Use `dx type FILE --select '(atom |>)'` to inspect the result of each written pipeline.
An unconditional early exit leaves the pipeline without a result type.
A function in a local namespace still points to its own declaration.

With a trusted standalone compiler, try `./dx type --compiler dx.wasm examples/hello.dx 5 5` and `./dx definition --compiler dx.wasm examples/hello.dx 6 6`.
This path supports function signatures, ordinary local bindings, record fields and enum constructors in checked functions.
It also follows named type annotations and reports absolute paths for definitions in local files and the standard library.
On a method call, the standalone compiler follows the requested trait separately from the method’s declaring trait.
On a method declaration, `type` shows the signature with `Self`.
On its implementation, it substitutes the receiver and associated types while preserving the method’s generic parameters.
For example, try the two commands below with a current standalone build.

```sh
./dx type --compiler dx.wasm std/fold.dx 18 5
# (-> Self Acc (-> Acc (type/of Foldable Item Self) Acc) Acc)
./dx type --compiler dx.wasm std/fold.dx 20 51
# (-> (array/T E) Acc (-> Acc E Acc) Acc)
```

## Find project references

Use `./dx references --all FILE.dx LINE COLUMN` to find an exported function or named parameter before choosing a new name.
For a function, start at the declaration, a separate export or a use of the function.
For a parameter, start at its declaration, a read in the body or a call label such as `:amount`.
The report names the enclosing function in `parameterOf` and excludes the colon from each label span.
Use `--offset N` or `--select QUERY` in place of the coordinates.
Choose the project with `--workspace DIR` before `--all` or run the command in its root.
Use `--stdin-file` after `--all` to substitute one unsaved entry.

```sh
./dx references --workspace examples/greet --all examples/greet/main.dx --select '(atom greeting/arguments)'
```

Read `definition` for the project-relative declaration location and `name` for the unqualified name.
Each item in `files` gives a project-relative `path`, the SHA-256 digest `sha256` of the checked UTF-8 source and sorted half-open UTF-16 `spans` starting at zero.
In `greeting/arguments`, only `arguments` falls inside the span.
The report includes four occurrences across three files and leaves the project unchanged.

Every caller must agree on the binding at each location.
A failed check, a changed input or a conflicting resolution invalidates the search.
Use the single-file form for a local binding.
An exported `main` is searchable but cannot be renamed.

For a [named parameter](../../../../../docs/guide/inspection.md#rename-a-named-parameter), use `dx rename --all` with the same anchor and a new unqualified name.
This includes matching parameter tags and checked examples in the preview.
Review both names in a call such as `:amount amount`.
Only the label changes when the value refers to a separate local binding.

## Preview an exported function rename

Use `./dx rename --all FILE.dx LINE COLUMN NEW` in the project directory.
Start at the declaration, a separate export or a use of the function.
The same `--offset N` and `--select QUERY` anchors work here.
Pass `--workspace DIR` before `--all` to choose the project explicitly or `--stdin-file` after it to supply the named file on standard input.

```sh
./dx rename --workspace examples/greet --all examples/greet/main.dx --select '(atom greeting/arguments)' parser
```

Read `definition`, `original` and `replacement` first.
If `implicitWasmExport` is true, `dx build --module` on the defining file would change its automatic export name.
Keep a stable host name with `(module/exports explicit)` and a quoted export such as `(export "cost" cost)`.
Check the other required host exports when switching the module to explicit exports.

Each entry in `files` contains a project-relative `path`, the original UTF-8 source's `sha256` and half-open UTF-16 `spans` in ascending order.
This preview never writes files.
When consuming spans in your own editor, verify every digest and apply the replacement from the last span to the first in each original buffer.

Use this preview for exported dX functions other than `main`.
Both project commands check [marked examples](tests.md#testing-source-examples) with their own imports and return spans in the original source.
You can start either command on the declaration, on the call in an example or at a reported span's start offset.
Review the lines starting with `;` and run `./dx test --inline` after applying the plan.
It refuses incomplete projects, edits outside the project and changes that would redirect a reference.
Check external consumers separately.

## Apply a reviewed rename

If `dx rename --help` lists `--apply`, follow the [terminal walkthrough](../../../../../docs/guide/cli.md#apply-a-reviewed-rename) in a working copy.
Save the exact output of `dx rename --all` in a new file.
Regenerate previews saved with v0.40.0 because they lack `reviewSha256`.
To keep an explicit host name during a dX rename, follow the [module example](../../../../../docs/guide/cli.md#keep-a-stable-wasm-export).
Use `dx rename --review PLAN.json` to check the saved project again and inspect each changed line without writing.
The report shows the edit and file counts, a warning for automatic Wasm exports and one before-and-after pair per changed line.
Each location gives the one-based line and Unicode scalar column of its first edit.
The terminal form escapes backslashes and control characters.
Keep the original JSON for applying the changes.

Run `dx rename --apply PLAN.json` from the same project after reviewing it.
For either command, put `--workspace DIR` before the action to choose another root or replace `PLAN.json` with `-` to read it from stdin.

The `reviewSha256` field covers the proposal, project inventory and other checked inputs, including manifest and lock probes.
It detects accidental changes.
Anyone who can replace the review can generate a different valid proposal, so keep the reviewed file under your control.
Do not reformat it or change a name, path or span.
If the project or proposal changed, generate a fresh preview and review it again.
A draft supplied with `--stdin-file` must match the saved file when reviewing or applying.

The [launcher](../../../../../docs/spec/positions.md#applying-reviewed-renames) keeps each original until the project checks succeed.
Wait for other writers to finish and keep a separate backup of important work.
If you see a recovery directory in the diagnostic, compare its `old` file with your current source before deciding what to restore.
Run `dx check --all` and your tests after applying the change.

### Check Markdown pages after a rename

`dx references --all` finds uses in `.dx` files, including marked examples in source comments.
Applying a `dx rename --all` preview updates those uses and leaves Markdown pages unchanged.
Search for the old name after applying the rename, then run the [named tests](tests.md) on those pages.

```sh
dx search greeting/arguments docs README.md
dx test --markdown docs
dx test README.md
```

A test that still uses the old name fails with its position in the page.
Update examples without a named test by hand, since `dx test` does not run them.

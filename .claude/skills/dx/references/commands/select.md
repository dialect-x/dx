# Structural editing

[Documentation](../../../../../docs/index.md) · [Commands and scripts](../commands.md) · [Glossary](../../../../../docs/glossary.md)

Pass a quoted S-expression and a path to `dx select`.
For example, `./dx select --forms '(form fn main)' support/app/hello.dx` prints the whole [entry function](../../../../../support/app/hello.dx).
Run `dx select --help` for the command syntax or `dx help select` for the options that check callers and run tests before saving.
Use `./dx select --stdio DIR -- PATH ...` for a [selector session](selectors.md#selector-sessions) with a directory grant.
The compiler reader parses both the query and the files.
The installed launcher can list matches and preview patches directly from a single source file or stdin.
This includes filename filters, `--forms`, `--spans`, `--json` and `--source`.
Use `dx select --check --source PATCH -` to type-check a revision from stdin before printing it.
Use `--workspace DIR` to allow local imports from a piped program.
To keep the filename for filters, match positions and imports, replace the input path with `--stdin-file FILE` after the query.
For example, try a change to a library module before saving an editor buffer.

```sh
dx select --check --as-module --source '(replace (atom 42) 43 :expect 1)' \
  --stdin-file app/src/menu/items.dx < draft.dx
```

A checked buffer needs a `.dx` path with an existing parent directory.
The file can be new or contain a different revision.
A named buffer is the only input and cannot be combined with `--write` or a selector session.

If repeated queries are slow on Linux amd64, run `DX_CACHE_TRACE=1 ./dx select --forms '(form fn answer)' sample.dx` with your query and file.
A validator that rejects required features forces a [private build](../../../../../docs/spec/launcher.md) on every miss.
The trace goes to stderr.
Use [the recommended wasm-tools version](../../../../../docs/guide/scripts.md) to restore caching.
Use `dx select --compiler dx.wasm --check --write PATCH FILE` to run the selector and check the complete revision with the chosen compiler.
A failed check leaves the file untouched and prints no match rows.
Omit `--write` to preview matches or use `--source` to inspect the checked source.
For a named file in a library, use [`--as-module`](../../../../../docs/spec/commands.md#checking-a-file-as-a-library-module) to check a patch under the file's import name.
Use `--find-library` for a nested test or command that needs the same imports.
Both options search up to `--workspace DIR` or the working directory by default.

To check a [saved caller](../../../../../docs/spec/commands.md#checking-a-change-to-an-imported-module) as well, add `--against ENTRY`.
In the [shop example](../../../../../docs/guide/inspection.md#test-a-module-before-saving-it), check the quote command before previewing the patch and add the price and order tests before saving it.

```sh
patch='(replace (exact (> count 4)) (>= count 5) :expect 1)'
dx select --check --as-module --against shop/quote.dx "$patch" shop/src/price.dx
dx select --check --as-module --test shop/src/price.dx --test-module shop/src/cart.dx \
  --against shop/quote.dx --test shop/tests/order.test.dx \
  --write "$patch" shop/src/price.dx
```

The launcher checks the module first.
It then checks each caller or suite in order with the same proposed source.
Use `--against ENTRY` to type-check a saved program and `--test SUITE.dx` to [run a suite](tests.md).
Use `--against-module FILE.dx` or `--test-module FILE.dx` when the caller needs its [library name](../../../../../docs/spec/commands.md#checking-a-file-as-a-library-module).
Pass the edited file itself to `--test` to exercise its own tests and `@example` blocks, even in a new `--stdin-file` buffer.
Other suites and callers must import the module directly or transitively.
A failed assertion, an empty suite or an unused module stops the edit with status 2 and the diagnostic on stderr.
A successful run prints only the requested preview or edit.

On Linux, pass 2 to 64 regular files together to reuse one selector without granting access to their directories.
The [launcher](../../../../../docs/spec/launcher.md) can batch up to 512 KiB in total.
It reads the batch before printing matches, keeps repeated paths and decodes only selected sources.
`--source` still requires one input.
The launcher can also [search directories](search.md#directory-and-data-queries) directly for files, source forms and patch previews.
It visits each requested directory in argument order, including repeated directories.
A downstream reader can stop a listing early.
If the reader closes the pipe during `--source`, the incomplete document causes the command to exit with status 1.
Linux checkouts with `sha256sum` can reuse this command after verifying the current compiler, tool and library inputs.
The launcher reuses a prepared selector across batches of files and directory grants.
With a trusted standalone compiler, `./dx select --compiler dx.wasm '(form fn main)' support/app/hello.dx -` runs the dX selector over the named file and then stdin without Node.
The launcher prepares the selector before reading stdin and preserves earlier matches if a later input fails.
This path supports `--forms`, `--spans`, `--json` and single-input `--source` previews.
The bundled selector reads [JSON and CSV files](search.md#inspecting-data-files) and [Markdown sections](markdown.md) as read-only views.
Directory queries run in dX with either compiler.
If a directory listing fails, the selector reports its path and exits with status 2 without replaying earlier matches.
Use `./dx fix --compiler dx.wasm FILE` for a repair preview.
Queries are data.
Names match source spellings, including import aliases and modifiers.
The matcher has no knowledge of binding identity or shadowing.

| Query | What it selects |
| --- | --- |
| `(path 1)` | All written forms containing offset 1 from the root to the innermost form |
| `(at 1)` | The innermost written form covering UTF-16 offset 1 |
| `(form)` | Any written group, including brackets and braces |
| `(form cli/println)` | Parenthesized forms headed by `cli/println` |
| `(form fn main)` | Forms headed by `fn` with second item `main` or a generic name list starting with `main` |
| `(atom cli/println)` | Exact unquoted tokens, including uses as values |
| `(exact (get walk read))` | Entire forms with the same delimiters, token spellings and child order |
| `(text)` | All quoted strings |
| `(text "name")` | Strings whose decoded value equals `name` |
| `(clause :effects [])` | Groups with the keyword immediately followed by an empty bracket group among their direct children |
| `(any (form export/fn) (form fn))` | Functions written with either declaration head |
| `(name (form export/fn))` | Names declared by `export/fn`, including generic names |
| `(nth (form export/fn) 2)` | Parameter lists of `export/fn` declarations |
| `(nth (form fn main) -1)` | Last child of each plain `fn main` declaration |
| `(inside (form fn main) (form cli/println))` | Matching calls at any depth below `main` |
| `(child (form fn main) (form let))` | Matching immediate children of the declaration |
| `(enclosing (form fn) (atom cli/println))` | Nearest surrounding `fn` form for each occurrence of `cli/println` |

Structural selectors match the written head of each declaration.
For instance, `(form fn)` also matches the declaration in `(export (fn ...))`.
Use [library help](../../../../../docs/spec/documentation.md#library-help) to inspect the resulting public interface.

The query `(text "a")` matches both `"a"` and `"\u0061"`.
With `--forms`, each match keeps its original quotes and escape spelling.

Use `(exact FORM)` when you know every child, including calls that start with another group.
Spaces, comments and commas between children do not affect a match.
The spelling of each leaf matters, so `(exact "a")` skips `"\u0061"` and `(exact [1])` skips `[01]` and `(1)`.
An unquoted atom works the same way as `(atom TOKEN)`.

For example, the first command finds every read of the field.
The second previews replacing a specific call while leaving the other use alone.

```sh
./dx select --forms '(exact (get walk read))' support/vendor/documentation/navigation.dx
printf '%s\n' '((get walk read) file) ((get walk read) other)' |
  ./dx select --source '(replace (exact ((get walk read) file)) (apply (get walk read) file) :expect 1)' -
```

A `clause` pattern matches its containing group once, even when the pair occurs more than once.
The value comparison preserves delimiters, token spelling and order while ignoring comments, whitespace and commas.
For example, `(clause :effects [read])` matches `:effects [ read ]` and excludes `:effects [read write]`.

Use `any` with two or more patterns at a single step.
Each alternative can be an `atom`, `text`, `exact`, `clause`, `form`, `at`, `path` or another `any`.
The query visits each matching occurrence once in source order.
Use `inside` or `child` around the alternatives to constrain the relationship.

```sh
./dx select --forms '(any (form fn nested-use) (form fn stores-input))' compiler/effect.dx
./dx select --forms '(enclosing (any (form export/fn) (form fn)) (atom closure-reads))' compiler/effect.dx
./dx type support/app/hello.dx --select '(any (atom main) (atom cli/println))'
```

An enclosing scope requires only form alternatives.
Semantic queries that require atoms accept atom alternatives at the final step or a `name` projection over groups.
A replacement applies once per span even if several patterns match it.
Distinct overlapping spans still reject the patch.

Use `./dx select --forms '(at 1)' support/app/hello.dx` to print `import`.
The offset is a zero-based decimal integer from 0 through 2147483647 and applies separately to each input.
A delimiter selects its group.
Whitespace and comments between children select the containing group, so preview the match before using `replace`.
Top-level gaps and the end of the file produce no match.
For example, `(enclosing (form import) (at 1))` selects the entire import declaration.
Semantic commands that require an atom selector accept `--offset N` for a cursor position.

Use `(enclosing (form ...) SELECTOR)` to return an enclosing group once even when several descendants match.
The matched node itself never counts as its own ancestor.
The inner selector can combine `at`, `path`, `atom`, `form`, `any`, `child` and `inside`.
Place `enclosing` at the outer level of a source query or wrap it in `name`.
A file filter goes outside both operations.
For example, `./dx select --forms '(inside (file "lib.dx") (enclosing (form target) (form world)))' support/app` prints component targets together with their entry files and WIT paths.
An enclosing patch replaces whole groups and rejects overlapping edits.

Use `(name SELECTOR)` around a query that always selects groups.
For each parenthesized form with a bare head, it selects the atom after the head or the first written atom of a grouped name.
For example, `(fn (keep A) ...)` contributes only `keep`.
It skips strings, missing names and names that would require another level of unwrapping.
This is a structural operation, so restrict the inner query to the declaration kinds you want.
A replacement changes the selected names only and leaves references untouched.

```sh
./dx type --with-definition std/option.dx --select '(name (form export/fn))'
./dx select --forms '(name (enclosing (form fn) (atom text/format)))' support/catalog.dx
```

Use `(nth SELECTOR INDEX ...)` to extract one written child from each selected group.
The first child is at index `0`, including the head of a call.
Negative indices count back from the end, so `-1` selects the last child.
Each further index descends one level.
A shorthand field such as `:count` in `(new Counter {:count})` occupies one written position.
An empty group, an out-of-range index or an intermediate atom gives no match for that path.
Indices are signed decimal 32-bit integers.
The input selector must always return groups.
The result can include groups, atoms and quoted strings, so it is suitable for structural edits and can be piped to another command with `--forms`.

For example, the parameters in a function declaration follow the head and the function name.
The next command reads the second parameter's name from the bracketed list in `array/filter-map`, yielding `transform`.
The second command reads the last expression in the same function.

```sh
./dx select --forms '(nth (form export/fn filter-map) 2 1 0)' std/array.dx
./dx select --forms '(nth (form export/fn filter-map) -1)' std/array.dx
```

Chain two or more selectors in `child` or `inside`.
Nest them to mix relationships.
For example, `(inside (form fn main) (child (form if) (atom true)))` finds a literal `true` directly in an `if` anywhere inside `main`.
Brackets count as a level.
The reader exposes no synthetic `list` or `map` tokens in the query tree.
Comments and strings cannot introduce matches.

Matches appear in source order.
`--json` prints one object per line with path, one-based line and Unicode scalar column, zero-based half-open UTF-16 start and end offsets, exact source text and, for a patch, replacement text.
Exit codes are 0 for matches, 1 for none and 2 for errors.

Use `--spans` for a compact read-only stream of `(span "FILE" START END)` records without source text.
It accepts source queries only and cannot be combined with `--write`, `--json` or `--forms`.
For example, `./dx select --spans '(path 1)' support/app/hello.dx` prints the import declaration and its first token.

```lisp
(span "support/app/hello.dx" 0 16)
(span "support/app/hello.dx" 1 7)
```

A path can contain overlapping ranges, so use `(at N)` or one enclosing form for a replacement.

Use `--forms` for read-only pipelines.
It prints the exact matched forms separated by newlines and quotes file paths as strings for metadata queries.
A form can span several lines.
Pipe arbitrary dX syntax into another selector on `-`.
For tagged trees with string leaves, use [`sexp/try-read-many`](../standard-library/parsing.md#s-expression-adapters) to consume the batch in dX.
Pipe the batch into `./dx run tools/sexp-query.dx --records TAG` to keep matching roots with their original source spelling.
Each selected root gets one trailing LF.
A malformed batch produces a diagnostic before any output.
Patch previews and `--json` cannot be combined with `--forms`.

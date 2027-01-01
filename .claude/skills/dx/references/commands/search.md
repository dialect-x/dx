# Typed tables, data queries and literal search

[Documentation](../../../../../docs/index.md) · [Commands and scripts](../commands.md) · [Glossary](../../../../../docs/glossary.md)

A local immutable struct supplies a typed header.
Keep positional constructors in a module and put computed views beside them.
For example, [test-group.dx](../../../../../tools/test-group.dx) exposes `rows`, `in-areas` and `names`.
Each call to `rows` returns a fresh iterator.
The [report command](../../../../../tools/test-report.dx) imports the module, selects areas and uses `csv/write-row` to quote values.

```sh
./dx run tools/test-report.dx list
./dx run tools/test-report.dx --format names list protocols
./dx run tools/test-report.dx show csv -fcsv
./dx select '(rows Row)' tools/test-group.dx
./dx select '(where (rows Row) area (variant Area Protocols))' tools/test-group.dx
./dx select '(column (where (rows Row) area (variant Area Protocols)) name)' tools/test-group.dx
./dx select '(replace (column (where (rows Row) name "websocket") coverage) "WebSocket frames and streams")' tools/test-group.dx
```

- `(rows Row)` selects every written `(new Row ...)` in the file, including constructors in helper functions.
  It needs a single top-level `struct Row` with immutable fields and positional constructors with the right field count.
  A declaration in `export`, `export/*` or `export/struct` works the same way.
  Use `(form export/struct Row)` to select that exact spelling.
  Keep unrelated constructors in separate modules.
- `(where ROWS FIELD VALUE)` selects matching rows.
  Nest filters for conjunction.
  It compares written tokens and delimiters, ignoring spacing, commas and comments.
  A string and a symbol differ.
  A computed expression such as `(+ 1 2)` differs from `3`.
- `(column ROWS FIELD)` selects the field expression in each row.
  Use it inside `replace` to preview individual cell changes.
  Unknown columns and incompatible shapes fail before writing.

A query resolves field positions separately for every document, so a reordered header still selects the named column.
A patch can combine table projections and ordinary source selectors if their matches do not overlap.

Source queries never run the module.
They do not check cell types or resolve imported schemas.
Use `./dx check tools/test-group.dx` to validate the table and `./dx run tools/test-report.dx list` to evaluate its views.

## Directory and data queries

```sh
./dx select '(file)' std
./dx select '(inside (file "digraph.dx") (form import))' std
./dx run --read-dir std compiler/dependency.dx --prefix std std/digraph
./dx run --read-dir std compiler/dependency.dx --prefix std --reverse std/json std/csv
./dx run --read-dir compiler compiler/dependency.dx --component signature
./dx run --read-dir tests compiler/dependency.dx --reverse '"fixtures/settings.json"'
./dx select '(inside (file "package.json") (form field "name"))' .
```

A directory query walks entries in sorted depth-first order.
It skips hidden entries, `node_modules`, `_build` and links encountered while walking.
`(file)` lists regular files without reading contents.
`(file "NAME")` filters by exact basename.
Place that filter first in `inside` to restrict which files are opened.
Source selectors on directories read `.dx` and `.sexp` files by default, including `lib.dx` manifests.
The launcher grants each requested directory separately and opens files for reading.
You can interleave explicit files and directories, for example `./dx select --spans '(form fn)' tools/select.dx support`.
Each file keeps the spelling you supplied and does not grant access to its parent.
On Linux a [single dX process](../../../../../docs/spec/launcher.md) can handle up to 64 mixed paths.
With the Linux amd64 build host installed, selection streams six or more regular files in groups of up to 8 MiB.
A larger file runs alone and results stay in argument order.
For example, use `./dx select --forms '(form export/fn try-format-file)' std/*.dx`.
An error stops the search and keeps the results from earlier files.
Use `-` to read dX or S-expression text from stdin.
A directory patch previews the matching edits in each source file without modifying it.
Each `:expect` applies to each file selected by the file filter.
An error in a later file preserves previews already printed for earlier files.
For example, `./dx select '(replace (atom old-name) new-name)' examples` shows each proposed replacement.
Writes require one explicit regular source file.

## Inspecting data files

Name a `.json`, `.csv` or [`.md` file](markdown.md) directly or use its exact basename in a directory query.
An unfiltered directory scan skips data files.
A directory query applies the selector to the converted text, so `(form number)` can match even when the input contains only digits.
This view is read-only.
A path ending in `#sexp` identifies positions in the generated S-expression.
`(form field "name")` matches a quoted string as the second item.
JSON keys remain data even when they contain syntax.
The generated view may occupy up to 64 MiB of UTF-8 including its final newline.
Use the [JSON adapter](../../../../../tools/json-sexp.dx) directly to inspect the same rendering in a checkout.

For JSON and CSV files, `--json` and `--stdio` also return an `original` object with the file path and half-open UTF-16 offsets `start` and `end`.
For JSON these ranges cover whole values, fields, keys and scalar payloads.
A generated tag such as the atom `array` has no original range.
Use the outer match offsets with the generated view and the nested offsets with the file.

```sh
./dx select --json '(nth (form field "groups") 2 1 1)' tests/fixtures/settings.json
```

The match shows `"🍋"` and the original range covers the entire spelling `"\ud83c\udf4b"`, including the quotes.

The CSV view is `(csv (row "code" "label") (row "0012" "Lemon"))` for a header and one data record.
All fields are text, including numbers and literal dX syntax.
A blank record becomes `(row)` and a quoted empty field becomes `(row "")`.
The view preserves unequal row lengths and treats the first row like any other.
The original range covers the entire file for `(form csv)` and excludes the record terminator for `(form row)`.
A field range includes any outer and doubled quotes.
An empty unquoted field or a blank record has equal start and end offsets.
For named getters and checks on the header and row widths, [import the table](../../../../../docs/spec/csv-imports.md) instead.

```sh
./dx select --forms '(form row "0012")' tests/fixtures/columns.csv
./dx select --forms '(nth (form row "0012") 2)' tests/fixtures/columns.csv
./dx select --json '(inside (file "columns.csv") (text "🍋"))' tests/fixtures
```

The second command prints `"🍋"` because index zero selects the `row` head.
Syntax errors report the UTF-16 offset in the original file even when the requested text is absent.

## Filtering CSV columns by name

Use `(rows csv)` to read the first record as a header and select all remaining records.
The header must contain distinct nonempty names.
Every record must have the same number of fields, including records excluded by a filter.
A diagnostic counts the header as record one.
Quote a column name containing spaces or punctuation, as in `(column (rows csv) "item name")`.

```sh
./dx select --forms '(column (where (rows csv) code "0012") label)' tests/fixtures/columns.csv
./dx select --forms '(inside (file "columns.csv") (column (rows csv) note))' tests/fixtures
```

The first command prints `"🍋"`.
Use a quoted string for the filter value because all CSV fields become string literals.
As with other table queries, the filter compares the written spelling in the view.
The same queries work on a single `(csv (row ...) ...)` form supplied on stdin.
An ordinary dX struct named `csv` keeps its own schema.

The JSON lines from `--json` include the written head and, when available, the name of a form.

## Inspecting imports

The [import report](../../../../../compiler/dependency.dx) reads regular `.dx` files under the granted directory using the [dX reader](../../../../../std/reader.dx).
It skips links, hidden entries, `_build` and `node_modules`.
File IDs are relative paths without the extension.
The optional `--prefix` prepends a namespace to file IDs, so a grant for `std` can be limited to that directory.
Targets keep their source paths.
The report lists [JSON](../../../../../docs/spec/data-imports.md) and [CSV](../../../../../docs/spec/csv-imports.md) imports as quoted paths without opening the data files.
Pass the quotes through the shell when using a reported data path as a start.
No manifest resolution or type checking occurs.

A file imports its inline namespaces.
Each namespace owns the imports in its body.
Supply one or more starting namespaces or quoted paths.
The report visits the distinct starts in argument order and then traverses breadth first, printing each namespace once.
Use `--reverse` to find namespaces that depend on any of the starts.
Use `--direct` to list only immediate neighbors in either direction, preserving the first occurrence across all starts.
A start appears in direct output only if it is also a neighbor.
Use `--component` or `-c` to keep only names that can both reach and be reached from at least one start.
The filter preserves the order of the ordinary, reverse or direct report.
With several starts it includes their strongly connected components and skips one-way paths between them.
An isolated start appears in its own component unless `--direct` excludes it.
An unknown namespace or a read or import error stops the report before it prints any names.

## Literal search

`./dx search [-i] [-l] [--] TERM [PATH ...]` matches one nonempty UTF-8 literal per query.
It prints each matching line once as path, one-based line number and text.
It handles LF, CR and CRLF.
Use `-l` for one path per matching file, `--` before a literal flag and `-` as a path to read stdin.
For example, `./dx search -- --stdio dx` finds the literal `--stdio` in the launcher.
Use `-i` or `--ignore-case` to match a substring of each line after Unicode full case folding.
For example, `./dx search -i STRASSE` finds `Straße` and prints its original spelling.
This mode replaces each maximal subpart of malformed UTF-8 with U+FFFD and leaves normalization unchanged.
Literal search compares the original bytes, so searching for U+FFFD without `-i` finds only the encoded character.
Exit codes are 0 for matches, 1 for none and 2 for errors.

With no paths the command searches the current directory and then its `.claude/skills` if present.
Pass `.` explicitly to search just the visible tree.
Search and the file finder share `tools/repository.dx`.
The dX walker visits siblings in name order, descends depth first and skips hidden entries, `_build`, `node_modules` and symlinks.
Explicit files bypass traversal filters.
Only an explicit `-` argument reads stdin.
A directory entry named `-` is searched as a regular file.
The command searches each file independently and skips files containing NUL bytes.
It does not interpret ignore files or regular expressions.

Both the checkout and installed launcher run literal searches in dX through Wasmtime without Node.
The launcher decodes invalid UTF-8 bytes in a search term with replacement characters before reading the input stream.
On Linux a shell batch can combine 4 to 64 regular files or 2 to 64 mixed paths with up to 512 KiB of explicit file contents.
With the Linux amd64 build host installed, search streams six or more regular files in groups of up to 8 MiB including four bytes per file.
A larger file runs alone and results stay in argument order.
Try `./dx search -l try-format-file std/*.dx` to search the standard library without granting access to the directory.
The matcher keeps repeated paths and restarts at line one for each file.
Lists of up to five regular files and directories can also use the same dX command once per path.
For example, `./dx search -l search spec.md docs` streams `spec.md` without a directory grant and then opens only `docs`.
A directory list shares one matcher and grants each root separately in argument order.
A path such as `../std` grants only that directory.
Search and structural queries remove repeated slashes and `.` from directory labels and keep every `..` component.
For example, `link/../std` can resolve to a sibling of the link target, so its matches keep the full `link/../std/` prefix.
Repeated directories repeat their matches.
A default search can reach the skills tree through the same grant.
A later read error leaves matches from earlier files on stdout.
Linux checkouts with `sha256sum` can reuse the same command after verifying its compiler, tool and imported sources.
Use `./dx search --compiler FILE.wasm -l TERM README.md -` to search a named file and stdin with a trusted standalone compiler and Wasmtime.
The same command accepts directories and searches the visible tree and skills by default when paths are omitted.
The compiler receives the tool sources and standard library.
The launcher finishes building before it reads stdin and visits named files in argument order.
It retains matches printed before a missing file and exits with status 2.
It also exits with status 2 if it cannot write the matches, unless the reader closed the pipe early.
On Linux amd64 with wasm-tools and sha256sum, the launcher caches the command in `_build/dx-run-v1/` and checks the selected compiler and all tool inputs before reuse.
An explicit compiler also works with `--stdio` without Node.

## Search sessions

Use `./dx search [-i] [-l] --stdio [DIR ...]` for several queries over the same directories.
With no directories the command visits the current tree and then its `.claude/skills` if present.
Use `--stdio DIR -- PATH ...` to select files or subdirectories relative to one directory grant.
For example, these queries search a single file and then list matching paths under two directories.

```sh
printf '%s\n' 'fn scalar-at' 'fn words' | ./dx search --stdio std -- text.dx
printf '%s\n' 'fold-case' 'read-bytes' | ./dx search -i -l --stdio compiler std
```

Send one nonempty literal per line, preserving spaces and leading dashes.
Read one JSON reply per term through LF.
`{"ok":true,"matches":[...]}` contains the usual output rows as strings, or an empty array for no matches.
With `-l` the strings are paths.
An empty term, a read error or a reply that exceeds the output buffer limit returns `{"ok":false,"diagnostic":"..."}` without partial matches.
The next query can continue.
Close stdin to exit.

The named directory grants must exist at launch and stay open for the session.
The command looks up the paths after `--` again on each request, so edits, replacements and newly created files are visible.
For example, `--stdio . -- src` also sees a replacement of `src` itself.
Avoid symlinks and keep selected paths within their grant.
A session retains enough memory for its largest buffered reply until it exits.
Use a single search to read from stdin, stream very large results or search a file without granting its directory.

# Applying patches and repairing missing closers

[Documentation](../../../../../docs/index.md) · [Commands and scripts](../commands.md) · [Glossary](../../../../../docs/glossary.md)

```sh
./dx select '(replace (inside (form fn main) (atom cli/println)) cli/eprintln)' examples/hello.dx
```

`(replace SELECTOR FORM)` previews a literal substitution for every match.
FORM can be a single atom, string or group.
Use a [rewrite](rewrite.md) to insert the match or any of its children into one form.
Use a [splice](rewrite.md#insert-sibling-forms) to insert sibling forms with the original match at any position.
`(remove SELECTOR)` deletes the exact span of every match.
A removal leaves surrounding whitespace and comments intact and fails if it would join two tokens or expose a new `#!` header.

```sh
printf '%s\n' '(f x (old 1))' | ./dx select --source '(remove (form old))' -
# (f x )
```

Add `--write` before the query to apply it to one regular file.
The tool rejects overlapping hits, token merges, malformed syntax and writes through links.
It reparses the result before replacing the file.
Outside matched ranges, comments, indentation and line endings stay intact.
Use `--source` with one regular file or `-` to print the entire revised source instead of match records.
The command preserves line endings and adds no final newline.
It cannot be combined with `--write`, `--json`, `--forms` or `--spans`.

Use `--check` with one regular file or stdin to preview only patches that pass type checking.
Add `--write` to apply the checked text atomically.
The compiler checks all edits together under the original file name, so a patch can repair an existing type error.
Add `--workspace DIR` for sibling library dependencies as with `dx check`.
Checked stdin has access to standard imports and needs `--workspace DIR` for local imports.
A type error exits with status 2, writes the diagnostic to stderr and leaves both stdout and the file untouched.
No matches still exit with status 1 without checking the file.
Omit `--check` for data or incomplete programs.
Run `./dx fmt --check FILE` separately to verify formatting.

Group one or more `replace`, `rewrite`, `splice` or `remove` clauses under `patch` to match every rule against the original document.
This lets you swap tokens without an intermediate name.

```sh
printf '%s\n' '(pair left right)' | ./dx select --json '(patch (replace (atom left) right) (replace (atom right) left))' -
```

Matches appear in source order with original UTF-16 offsets and the replacement for that occurrence.
By default each clause may match any number of forms, including zero.
Add `:expect N` to any edit clause to require exactly `N` distinct matches in the original document.
For example, rename two uses only when the new spelling is absent.

```sh
printf '%s\n' '(pair left left)' | ./dx select --source '(patch (replace (atom left) right :expect 2) (remove (atom right) :expect 0))' -
# (pair right right)
```

The count must be a nonnegative decimal integer that fits in `i32/T`.
A mismatch rejects the entire patch for that document before type checking or writing.
The diagnostic names the one-based edit number, expected count and actual count.
A successful `:expect 0` contributes no edits, so a command with no matches still exits with status 1.
Duplicate or nested targets, invalid forms and token merges reject the entire patch before writing.
Use source selectors with the same file scope for every rule.
Table projections and ordinary source selectors can occur in the same patch.
Use `--stdio` for repeated previews or `--write` with a single regular file for an atomic replacement.

See the [dX and JSON-RPC patch API](patch-api.md) to apply a patch in a script or preview edits in an unsaved buffer.

## Add a checked import

Use `./dx fix --suggest-import main.dx` to [find a missing import](../../../../../docs/guide/inspection.md#find-a-missing-import) for a complete qualified call.
For `cli/println` the compiler tries `cli` and `std/cli` separately, keeping only public functions that make the entire caller check.
The command skips an existing alias and leaves all files unchanged.
Choose the path by comparing the signatures and documentation.

Use `--json` immediately after `--suggest-import` for an array of objects with `target`, `name`, `signature` and `documentation`.
A file that already checks gives an empty array.
If no single import fixes the first error, the command reports that error on stderr and exits with status 2.
Use `--stdin-file` and the same workspace options as for a preview.
In a library, a call such as `price/cost` can also find an exposed path like `shop/price`.
The lookup uses the project's own exposures and those of direct dependencies under their declared nicknames.
For other nested paths or a different alias, specify the import explicitly.

To [try a dependency](../../../../../docs/spec/dependencies.md#checking-the-proposal-offline) in a proposal directory, add `--candidate DIR` before the source path or `--stdin-file FILE`.
For example, if `page` exposes `view` in the proposed project, run the following from the project directory.

```sh
dx fix --suggest-import --candidate ../review main.dx
dx fix --import page/view --candidate ../review main.dx |
  dx check --candidate ../review --stdin-file main.dx
```

Both import commands use the proposed manifest and its lock.
An anonymous pipe has no project identity, so name the input with `--stdin-file FILE`.
Accept the dependency update before using `--write` without `--candidate`.

When a call uses `cli/println` and its module is missing, preview `./dx fix --import std/cli main.dx`.
The command prints the complete source only if the revised file passes type checking.
Inspect the preview before running `./dx fix --import std/cli --write main.dx`.

Try it on a pipe without writing any files.

```sh
printf '%s\n' '(fn main [] unit/T (out/println "hello"))' |
  ./dx fix --import std/cli --as out -
```

The new line reads `(import std/cli :as out)`.
An existing import with the same path and local name leaves the source unchanged and still checks the file.
A different import, data file or namespace with that name blocks the edit.
The [insertion](../standard-library/source.md#planning-an-import) keeps the script header, leading documentation and line endings intact.

Use a path such as `store/price` without a file extension for a local module.
Supply `--workspace DIR` to check dependencies in a workspace.
For an unsaved file, pipe its text to `./dx fix --import store/price --workspace . --stdin-file cmd/order.dx`.
Use `--find-library` for an entry in a library or `--as-module` to give it its import name.
A plain `-` has no file name and needs `--workspace DIR` for local imports.
Only a saved file accepts `--write`.
A failed check leaves stdout empty and the original file untouched.
The command never changes a library manifest, installs a dependency or repairs missing delimiters during an import.

## Repairing missing closers

Use `./dx fix --edits FILE` for a short list of proposed insertions.
The line and Unicode scalar column refer to the original file.
An empty list means the source already parses.
If the repair fails, the command reports the error without printing partial edits.

```sh
printf '%s' '(+ 1 (* 2 3 ; total' | ./dx fix --edits -
```

The result is `<stdin>:1:12: insert '))'`.
`./dx fix FILE` prints the proposed source from [formatter/try-repair](../standard-library/source.md#source-formatting).
The installed command previews regular files and stdin with a bundled dX tool.
A checkout uses the seed by default so a broken compiler entry can itself be repaired.
If the preview command fails to build, the launcher builds a separate dX repair command before reading any input.
With Wasmtime, `./dx fix --compiler FILE.wasm --edits -` uses that command to list insertions on stdin without Node.
It uses two-space indentation and inserts closing delimiters before a recognized top-level declaration or at EOF, ahead of any trailing comment.
A `test` form at column one with a quoted name on the same line starts a new declaration.
An unquoted argument or a qualified call such as `test/helper` does not establish a boundary.
It leaves readable source alone.
It can also insert a missing `)` immediately before `]` when the last pair in a `let/*` binding list has exactly two children.
It refuses other mismatched closers, unterminated strings and inconsistent indentation.
The reader verifies the proposal but cannot infer the intended expression boundary in general.
Review it before running `./dx fix --write FILE`.
Repair writes require Wasmtime and a regular file with one link.
The launcher checks its contents and permissions before replacing it and leaves unchanged files alone.
Use `./dx fix -` to read dX from stdin and print the proposal without writing a file.

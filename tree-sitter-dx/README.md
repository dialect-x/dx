# Tree-sitter for dX

The grammar preserves parentheses, brackets and braces as distinct nodes so editors can work with the written source before the compiler expands it.
A nonempty list exposes its first form through the `head` field.
[Highlight queries](queries/highlights.scm) use this field to recognize declarations, bindings and calls.

## Try it

Run these commands from the repository root with Git, Node.js, npm and a C compiler installed.

```sh
cd tree-sitter-dx
npm ci
npm test
npx tree-sitter highlight ../std/array.dx
npx tree-sitter highlight --html ../app/hello.dx
```

The HTML command writes a complete page to standard output.
The CLI may warn about missing global parser directories when run from a fresh checkout.
The tests use the local grammar.

## Change the grammar

Keep token boundaries aligned with [the dX reader](../std/reader.dx).
Add tree shapes and incomplete input to [the corpus](test/corpus/forms.txt) and capture assertions to [the highlighting fixture](test/highlight/forms.dx).
The caret in each assertion marks the source column to check.

`npm test` regenerates the parser, runs both sets of fixtures and parses tracked dX sources and library manifests outside this directory.
The pinned CLI downloads a platform binary during installation.
When upgrading it, review the new installer and update the version in `allowScripts` alongside the dependency and lockfile.
Verify the change with a fresh `npm ci` followed by `npm test`.

Generated files under `src/` stay local.
Run `npm run generate` to rebuild them separately.

The grammar accepts general S-expressions.
Highlighting uses syntax and naming conventions, so a capitalized constructor can look like a type and a list head can look like a call.
Use `dx check` for language diagnostics.

# Documentation comments and offline help

[Specification](../../spec.md) · [Reader and developer tools](index.md#reader-and-developer-tools) · [Glossary](../glossary.md)

The [dX link checker](../../support/README.md#checking-markdown-links) resolves local Markdown links, heading fragments and source lines.
Link text and reference labels may wrap inside a paragraph.
Keep destinations, optional titles and reference definitions on one line.
The checker reports an inline destination on the line with `](`.
It reports each reference destination at its definition.
Only definitions used by ordinary links count toward a route from the index.
Run `tools/check-docs.sh --links` in a complete checkout or pass specific pages for a focused check.
Run `tests/commands.sh documentation` for [declaration summaries, broken links and route diagnostics](../../tests/commands/documentation.sh).

The [documentation index](../../docs/index.md) links to short language and compiler guides.
The [glossary](../../docs/glossary.md) connects terms to examples and implementation files.
The [bootstrap checks](../../tests/bootstrap.mjs) use `dx test --markdown` to discover guide examples in nested directories.
The [checker tests](../../tests/check-session.mjs) also use the [guide reader](../../tools/guide-example.dx) to check every closed dX fence containing `:effects [`, including examples without named tests.

[Checked dX examples](../../tools/builtin) supply the built-in calls, signatures and documentation in [standard module help](../../support/catalog.dx).
The [operation verifier](../../verify/help-operation.dx) compares the source spans between corresponding namespace prefixes in each template and installed example.
It checks the expected filenames and directory count so missing and unexpected files fail the comparison.
The [release checks](../../tests/help-examples.sh) also compile the examples and exercise the generic array calls with concrete types.
They check the expected count for each module so a missing final example fails just like a gap in the sequence.

The formatter and test runner share the [dX documentation reader](https://github.com/dialect-x/pkg/blob/1b355beef9e670dfdec206e2613199f59b961fef37a57924f7d0c952ed1b1e86/stable/tooling/documentation/README.md) for closed Markdown fences and marked source examples.
The portable distribution includes a [host adapter](../../support/documentation-reader.dx) in `lib/documentation-reader.wasm` for the Node test runner.
Native installation removes it with the fallback runner.
Run `./dx test support/documentation-reader.test.dx` to [check UTF-16 ranges, split surrogate pairs and invalid input offsets](../../support/documentation-reader.test.dx).
It formats closed `dx` and `lisp` fragments in place and numbers closed `dx` examples before filtering by content.
The [compiler inventory](../../tests/fixtures/function-name.dx) uses `std/comment` to collect top-level function names independently of the checked graph.
The [signature checks](../../tests/signatures.mjs) compare those names in source order with the compiler’s own declarations.

[Standard library help](../../.claude/skills/dx/references/commands/scripts.md) covers `text/format` and unsigned comparisons on both integer widths.
The variadic example includes its result type and required import in module help, direct lookup and search.
Run `bash tests/help-catalog.sh` to [compare the pinned snapshot](../../tests/help-catalog.sh) with fresh builds of the checkout and installed commands.
Both readers see the same CRLF source and built-in examples in plain and structured modes.
The checks distinguish final sigma from ordinary sigma in Greek searches and count the two UTF-16 units of an emoji before a declaration.

The launcher loads [command help](../../tools/command-help.sh) on demand for `dx help`, `dx help COMMAND` and its own usage errors.
The overview and command pages share summaries and use the same syntax as the launcher diagnostics.
These paths and the plain `dx help std` module index require only Bash.

Use `dx help --commands` to list the command names and summaries in the same order.
Add a literal search term to match a name, summary or usage line, ignoring case.
For example, `dx help --commands --watch` finds `dx test` and `dx help --commands --example` finds both `dx run` and `dx build`.
An empty term or a search with no matches returns status 2 and a diagnostic on standard error.
The search reads only the packaged [command topics](../../support/command-topic.dx) through Wasmtime.
It leaves standard input and the current project alone.

Add `--sexp` before `--commands` to get one `command` form per matching command.
Each includes its name, its group, a summary and one `usage` per unwrapped syntax line.
These are quoted strings, so embedded punctuation in a usage line stays inside that string.
A match on one line still returns every usage for the command.
To list the ways to use a command that accepts `--example`, pipe the results into the [selector](selector.md).

```sh
dx help --sexp --commands --example | dx select --forms '(child (form command "run") (form usage))' -
```

The packaged [help command](../../support/help.dx) uses [the dX catalog](../../support/catalog.dx) to select declarations and render plain text and S-expressions.
Wasmtime runs the command with the prepared examples in declaration order.
It matches exact symbols and searches qualified names and Markdown with Unicode lowercase mappings before formatting matching signatures.
On Linux amd64 a [seeded checkout](launcher.md) builds the [checkout entry point](../../support/checkout-help.dx) for the same reader.
It expands the [operation examples](../../support/operation.dx) for each requested module from the live templates.
Before the first compiler download, Wasmtime can run the [checkout snapshot](../../tools/offline/help.wasm) on the same inputs.
The [snapshot builder](../../tools/offline-help.sh) rebuilds the current compiler from the seed pinned in `tools/seed.txt` and uses it to reproduce that command.
The release workflow checks its bytes before packaging.
The [launcher checks](../../tests/launcher.mjs) compare both complete S-expression catalogs with a missing compiler path.

## Project targets

Run `dx help --targets` from a directory containing `lib.dx` or give the directory as the last argument.
The [target reader](../../support/project-target.dx) prints the source file and an example command for each declaration in source order.
For a component, it includes the versioned WIT world.
Run the suggested command from the directory containing that manifest.

```sh
dx example limits pair
dx help --targets pair/viewer
```

```text
Run from "pair/viewer"
Component "adapter.dx"  example:limits/viewer@1.0.0
  dx build --workspace .. --target viewer
```

The [manifest reader](../../std/manifest.dx) checks the whole declaration without opening the entries, following dependencies or reading a lockfile.
When direct library dependencies or a target's local WIT paths leave the project directory, the example suggests the nearest parent that contains them.
Review the [workspace](launcher.md#library-commands) before running the command.
A transitive dependency may require a wider workspace.

Use `dx help --sexp --targets pair/viewer` to read the same information as data.

```text
(target "viewer" (component "adapter.dx") (world "example:limits/viewer@1.0.0") (workspace ".."))
```

A command has a `command` field with its entry path in place of `component` and `world`.
The optional `workspace` field is relative to the project directory.
A library without targets prints a message in plain mode and no forms in structured mode.
A missing, linked or invalid manifest gives status 2 with a diagnostic on standard error and no partial list.
Use [shell completion](../guide/installation.md#complete-commands-with-tab) to choose a name at the prompt.

## Library help

With an installed compiler or a seeded checkout, use `dx help --library DIR` to list the dX declarations in the modules exposed by `DIR/lib.dx`.
The [dependency reporter](../../compiler/dependency-report.dx) reads the library manifest without resolving dependencies or building the project.
The catalog reads each exposed namespace under the declared source directory in name order.
Each page shows the import using the declared library name.
A component target adds no dX names on its own.

From a client, run `dx help --library DIR --dependency NAME` with a nickname from the client's `lib.dx`.
This form resolves the same [dependency graph](dependencies.md) as `dx deps DIR` and uses the nickname in the displayed imports.
It accepts direct dependencies only.
Add `--workspace ROOT` after the nickname for an editable dependency outside the caller's directory.
For a Git dependency, run `dx fetch` in the client first.
Help uses only the verified sources in the lock, without network access or a second read of the files.
A file added to the cache outside the lock cannot supply a missing module.

After `--dependency NAME`, add [`--candidate FILE`](dependencies.md#preparing-a-candidate-lock) to inspect the proposed versions under the client's import names.
Use `-` to read the lock from standard input.
Place `--workspace` and `--search` after the file.
The command leaves the project lock unchanged and fails if the proposal disagrees with the manifest or the cached files.

Append `--search TERM` to either command to match qualified names and documentation.
Add `--sexp` before `--library` to obtain one module form per matching page with full Markdown and signatures independent of the checkout path.
Use [file help](../../.claude/skills/dx/references/commands/scripts.md) for locations or to read one source before installing a compiler.
Both views show complete top-level declarations without type checking.
Run `dx check` on a caller to verify its imports.

A library with no exposed modules prints nothing.
A search with no matches exits with status 2.
The manifest and exposed modules must be regular UTF-8 files.
A missing module or a symbolic link in its relative path fails the request before any page is printed.

## Reading declarations

Use `(comment/fields source start :limit 3)` to read a function's head, name and parameter list.
The [documentation checker](../../support/vendor/documentation/check.dx) uses this after scanning complete top-level forms to avoid reading each function body twice.
The [signature reader](../../support/vendor/documentation/declaration.dx) and [help catalog](../../support/catalog.dx) use `comment/for-each-public` to skip private bodies and opaque layouts.
The visitor receives the complete declaration, bare name token and visible signature fields in source order.
Use `comment/try-for-each-public` for a [lock comparison](dependencies.md#comparing-public-dx-declarations) or another operation that needs the whole module.
It reports reader errors, invalid exports and missing signatures before visiting any names.
Use `comment/for-each-public` to show complete declarations while a user is still typing.
Neither visitor resolves imports or checks types.

The [declaration reader](../../std/declaration.dx) resolves inline, grouped and named exports within one namespace.
Help presents public signatures with their ordinary declaration heads, so select `(form fn)` in help output and `(form export/fn)` for that spelling in source.
The [compiler’s named types](../../compiler/symbol.dx) include `array/type`, `fn/type` and `cont/type`.
The reader also shows globals, tags, tables, memories, host imports and named segments.
For `(export/global (mut count) i32/T 0)`, look up `count` to see `(global (mut count) i32/T)`.
Global and table initializers stay out of signatures.
For a named segment, the signature keeps its name and any declared element type and omits the payload and placement.
An anonymous active segment adds no name.
The catalog calls `comment/compact-fields` only for matching signatures to preserve token spelling while removing comments and normalizing the spacing between fields.
A limited read validates only the requested fields.
The [field tests](../../tests/comment.test.dx) distinguish an unfinished field from an unread suffix.

Run `tools/check-docs.sh` to check public documentation in maintained modules.
Pass relative module paths to shorten the feedback loop or use `--list` to inspect the inventory.
The [pure checker](../../support/vendor/documentation/check.dx) reads declarations after a script shebang and keeps source line numbers.
The [tests](../../support/vendor/documentation/check.test.dx) cover parameter names, Markdown fences and tags that share a prefix with flow annotations.

Name modules in the singular.
For example, `(import std/byte-array)` brings `byte-array/T` and `byte-array/get` into scope.

[Documentation comments](../../.claude/skills/dx/references/language/syntax.md#documentation-comments) use a single `;` and Markdown.
A first-line `; @module` introduces a file overview separated from the first declaration by an empty source line.
Use `std/comment` to read and replace these blocks without rewriting surrounding code.
Put the summary immediately before the form or after its closing delimiter on the same line.
Optional `@param` and `@returns` tags describe behavior beyond the types.
Use [`@example`](../../.claude/skills/dx/references/commands/tests.md#testing-source-examples) above a fenced dX test to exercise it in the declaring module with `./dx test FILE.dx`.
The documentation checker verifies each `@param` name against the named inputs of a top-level public `fn`.

A slash groups related language forms.
Use `try/result` and `try/option` to propagate a failed result or a missing value.
Use `import` for a namespace and `import/fn`, `import/values`, `import/global`, `import/memory`, `import/table` or `import/tag` for a Wasm import.
Use `export/values` for a native multi-value export.
Ordinary identifiers can still contain hyphens, as in `array/try-map`.

Start with the [quick start](../../README.md#quick-start).
The following references describe implemented behavior.
The [goals](../../spec.md#design-goals) and [milestones](milestones.md) describe work in progress.

| Topic | Reference |
|---|---|
| Forms, bindings, control flow and namespaces | [Language](../../.claude/skills/dx/references/language.md) |
| Type checking, generics, inference and traits | [Types](../../.claude/skills/dx/references/types.md) |
| Arithmetic and conversions | [Numerics](../../.claude/skills/dx/references/numerics.md) |
| Collections, text, protocols and data formats | [Standard library](../../.claude/skills/dx/references/standard-library.md) |
| Imports, exports and low-level operations | [WebAssembly interop](../../.claude/skills/dx/references/wasm-interop.md) |
| Decoding and recovering modules | [WebAssembly reader](../../.claude/skills/dx/references/wasm-reader.md) |
| Running, building, testing and editing | [Commands](../../.claude/skills/dx/references/commands.md) |

## Documentation and independent libraries

The [package repository](https://github.com/dialect-x/pkg) contains libraries with independent manifests and public namespaces.
[Static HTML views](https://github.com/dialect-x/pkg/tree/main/stable/web/html) compose escaped text without browser dependencies.
Keep rendering pure and allow a future interactive host to supply events and effects separately.

`std/comment` reads declaration ranges and edits leading and tail comments.
The [documentation package](https://github.com/dialect-x/pkg/tree/main/stable/tooling/documentation) identifies Markdown fences and tags and maps runnable examples back to source lines.
Use `tests/commands.sh comment-examples` to compare those positions with the test runner across CRLF, LF and CR input.

Run `tests/commands.sh guide-examples` to [follow the plugin catalog and test the published example alongside nested guides](../../tests/commands/guide-examples.sh).
Run `tests/commands.sh guide-queries` to [answer the type and definition queries in the guides](../../tests/commands/guide-queries.sh) and build the modules from the [Wasm guide](../guide/wasm.md).
It also replays the [first command project](../guide/cli.md#start-a-command-project) with the checkout before an installation check repeats it after an upgrade.
Run `tests/commands.sh manual` for [HTML rendering, Markdown section searches and extraction](../../tests/commands/manual.sh).
Run `./dx run support/manual.dx std/comment < std/comment.dx > comment.html` for a [single-module HTML reference](../../support/README.md#generating-an-api-page).
The command consumes the documentation and HTML libraries through a [local manifest](../../support/lib.dx).
It renders paragraphs, headings, inline code and fenced examples and links diagnostics to the affected sections.
Use `./dx test support tests/comment.test.dx` to check field ranges, signature extraction, Markdown and rendering.
Defer browser state, messages and update loops until a page needs interaction.

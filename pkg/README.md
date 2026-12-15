# Libraries developed alongside dX

Keep each library in its own directory with a `dx.lib`, its source, tests and any documentation it needs to move independently.
Each library declares its public namespaces and dependencies.
Consumers choose the import prefix.
The directory name has no special meaning to the compiler.

Use `pkg/` for libraries with their own release schedule, evolving APIs or a particular application domain.
Use `std/` for broadly useful primitives shipped with dX.
Keep compiler internals in `compiler/`.
Avoid relative imports into the rest of the repository.

Run `./dx test pkg` from the repository root.
To test extraction, copy one library outside this checkout and use it from a sibling [local library](../.claude/skills/dx/references/language.md#local-libraries).
Pass their shared parent to `--workspace` when using a standalone compiler.

- [Code analysis](analysis) checks local names against a compiler snapshot and reports unread bindings.
- [Technical analysis](technical-analysis) computes paired moving averages and relative strength indices using SIMD.
- [Physics](physics/motion.dx) advances independent points under gravity with a floor and fixed time steps.
- [HTML](html) builds escaped fragments, local links and standalone documents.
- [Documentation](documentation) identifies Markdown fences, tags and runnable examples in dX source.

## Generating an API page

The project at the root of `pkg/` consumes both libraries through its own [manifest](dx.lib).
The [page renderer](page.dx) takes a title and a source string.
The [command](manual.dx) supplies its title argument and standard input.

```sh
./dx run pkg/manual.dx std/argument < std/argument.dx > argument.html
```

The output is one HTML document with inline styles, no scripts and no external assets.
A navigation index links to declarations in source order.
Warnings for missing summaries and unclosed code fences show the original source line and link to the relevant section.
Targets use UTF-16 offsets to distinguish declarations on the same line and may change when the source changes.

Use a checked dX module as input.
This command reads the source directly and stops at an unbalanced form.
It does not resolve imports, infer omitted types, expand inline namespaces or run code.
Use `./dx check FILE` for language diagnostics and `node tools/check-docs.mjs` to check the repository's summaries and tags.

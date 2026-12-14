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

- [HTML](html) builds static fragments for documentation.
- [Documentation](documentation) identifies Markdown fences, tags and runnable examples in dX source.

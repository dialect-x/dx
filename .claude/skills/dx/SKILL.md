---
name: dx
description: Write, test, run and debug dX programs, scripts and standard-library modules. Use for .dx code, language semantics, library APIs and CLI usage. For compiler internals and self-hosting use dx-compiler.
---

# Writing dX

For scripts and libraries, start with the [portable dX skill](../../../plugins/dx-language/skills/dx/SKILL.md).
It covers the installed CLI, extracting a module from a test and previewing edits.
Use `./dx` in this checkout for the development commands below.

Start with the source being changed and one similar use in `std/`, `examples/` or `tests/`.
Open the [documentation index](../../../docs/index.md) for a task or the [glossary](../../../docs/glossary.md) for an unfamiliar term.
Read only the topic needed for the change.
Use the [section reader](../../../docs/index.md#read-one-section) to find a term with `./dx run support/section.dx --search callback < docs/glossary.md`.
Find a term in a definition with `./dx run support/section.dx --contains NFKC < docs/glossary.md`.
Read one definition with `./dx run support/section.dx callback-row < docs/glossary.md`.
For compiler implementation work, switch to [dx-compiler](../dx-compiler/SKILL.md).

## Choose a reference

| Task | Starting point |
| --- | --- |
| Create a command or library and try local and pinned dependencies | [First packages](../../../docs/guide/first-package.md) |
| Edit, check or debug a module | [Development workflow](references/workflow.md) |
| Write a function, import a library or declare effects | [Language and host effects](references/language.md) |
| Choose a pattern, propagate a failure or compose iterators | [Idioms](references/patterns.md) |
| Define a type, specialize a callback or implement a trait | [Types and polymorphism](references/types.md) |
| Find a standard module or runnable example | [Standard library](references/standard-library.md) |
| Work with scalar conversions, wide integers or SIMD | [Numeric operations](references/numerics.md) |
| Run scripts, test, inspect code or distribute commands | [Commands](references/commands.md) |
| Exchange values, calls, tables or memory with a host | [Wasm interfaces](references/wasm-interop.md) |
| Inspect a binary, write metadata or recover source | [Wasm reader](references/wasm-reader.md) |

## Check a change

Use `./dx search TERM PATH` for examples and `./dx select '(form fn NAME)' FILE` for definitions.
For several queries over the same paths, keep a [search session](references/commands/search.md#search-sessions) or [selector session](references/commands/selectors.md#selector-sessions) open.
Run `./dx check FILE` and `./dx test --filter TEXT FILE` as you edit.
For repeated edits, keep a [checker session](references/workflow.md#editing-an-existing-module) open.
Run the [affected command or Wasm group](../../../AGENTS.md) when changing observable behavior.

## File names

Separate words in file names with hyphens, including `*.test.dx` files.
Use a singular noun for a module filename and let the import supply the namespace.
For example, define `get` in `std/byte-array.dx` and call `byte-array/get` after `(import std/byte-array)`.

## Conventions

Indent dX by two spaces per level.
Start the first binding on the line after `(let/* [`, two spaces deeper.
Write one complete sentence per line in prose, including comments and Markdown.
Separate paragraphs with a blank line.
Omit the comma before the final “and” in a list.

Document exported symbols with a single `;` per line.
Start new library modules with a detached `; @module` overview and leave an empty source line before code.
Write a direct third-person summary immediately before the form or a brief tail comment on its closing line.
Use [Markdown and documentation tags](references/language/syntax.md#documentation-comments) where they clarify behavior.

```dx
; Converts whole minutes to seconds.
(export/fn seconds [(minutes i32/T)] i32/T (* minutes 60))
```

Group related special forms with a slash.
Use `try/result` and `try/option` for propagation, `import/fn` for a host function and `export/values` for native multiple results.
Keep hyphens inside ordinary function names such as `array/try-map`.

Declarations are private to their namespace by default.
Use [source exports](references/language/namespaces.md#source-exports) to share a declaration with other dX modules.
For example, use `export/trait/object` or `export/trait/view` for a public packed interface.
Define names locally and qualify them at the use site through an import.
Prefer symbolic arithmetic operators and familiar collection names such as `head` and `tail`.
Use `T` for a module’s principal type.
Put conversions on the destination module.
Use `of-source` with the source module name, as in `list/of-iter`.
The `to-*` prefix is forbidden in standard-library function names.
Use `maybe-get` for optional indexed lookup and `try-` for variants with fallible callbacks or streams.
Keep plain names for naturally optional or fallible operations.

Keep protocol and data-processing logic in pure dX modules.
Pass external events in explicitly and use thin adapters for I/O and asynchronous execution.
See [protocols and host access](../../../spec.md#protocols-and-host-access).

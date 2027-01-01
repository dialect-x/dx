---
name: dx-compiler
description: Develop and test the self-hosted dX compiler, WasmGC backend, compiler sessions and developer tools. Use for compiler changes or self-hosting work in this repository.
---

# Developing the dX compiler

Read the [current bootstrap](../../../spec.md#current-bootstrap) and [next milestone](../../../spec.md#next-small-milestone).
Keep setup and current capabilities at the top of `spec.md` and put detailed implementation updates under [bootstrap details](../../../spec.md#bootstrap-details).
Use [dx](../dx/SKILL.md) for source syntax and library APIs.
Follow the repository’s [test and retrospective guidance](../../../AGENTS.md).

Open the [documentation index](../../../docs/index.md#work-on-the-compiler) for a compiler stage or the [glossary](../../../docs/glossary.md) for a term and its implementation.
Choose a task from the linked reference and read only the relevant topic.
To inspect a heading and its subsections, pass its fragment to the [section reader](../../../docs/index.md#read-one-section), as in `./dx run support/section.dx next-small-milestone < spec.md`.

## Choose the implementation

- **Self-hosting.**
  Work in `compiler/*.dx`.
  Check each change against its public behavior and the generated Wasm where relevant.
  The dX compiler can rebuild both its [standalone command](references/lookup/command.md#building-a-wasi-command) and its in-memory `compile` entry point.
  Keep the [in-memory compiler](../../../docs/guide/embedding.md) independent of CLI imports.
  Run `node tests/bootstrap.mjs lib/dx.wasm` after changes affecting compiler behavior.
  Add `--native` on Linux x86-64 for the standalone command and Wasm suites.
  Use the [reference checkout](references/migration/wasm.md#reproducing-the-reference-checks) for independent comparisons.
  Before publishing compiler source changes, run `tools/bootstrap.sh` with a fresh copy of the checksum-pinned release from `tools/seed.sh`.
  A development seed that has been rebuilt locally can accept syntax the published seed rejects.
  Unset `DX_COMPILER` to exercise automatic rebuilds from `lib/dx.wasm`.
  Restart resident sessions after editing the compiler.
  Run compiler unit tests from the checkout containing the implementation under test.
  `DX_COMPILER` selects the binary that compiles the suite, while `compiler/program.test.dx` imports the checkout’s own compiler sources.
  Run effect models from that same directory so mutation checks see the matching source.
  [Migration](references/migration.md) maps each stage to its files, query commands and tests.
- **New language behavior.**
  Implement it once in `compiler/*.dx`.
  Keep the compiler itself buildable with the supported seed before adopting new syntax in its sources.
  To check a newer local compiler against the release pin, install the seed at a fresh temporary path with `tools/seed.sh FILE.wasm` and run `node tests/bootstrap.mjs FILE.wasm`.
  For a syntax change migrate the library, examples, tests and docs together.
  For reader changes update the [Tree-sitter grammar and corpus](../../../tree-sitter-dx/README.md) and run `npm test` in `tree-sitter-dx` after `npm ci`.
  Include a corpus case for new syntax because the repository scan only covers tracked files and does not check node kinds.
- **Library and tooling.**
  Keep library logic in `std/*.dx`.
  For a new embedded module check [registration and resolution](references/frontend.md#libraries-and-resolution).
  Keep compiler queries and command tests in sync.

## Pick a focused check

| Change | Reference |
| --- | --- |
| Checking a local import graph, declaration, signature or body in dX | [dX compiler queries](references/lookup.md) |
| Command integration and test isolation | [Command tests](references/tooling/commands.md) |
| Write failures, full disks, closed pipes and missing directories | [Fault injection](references/tooling/faults.md) |
| Generated programs compared with an independent implementation | [Comparison with a model](references/tooling/models.md) |
| Reader, namespaces, imports, diagnostics, editor queries | [Front end](references/frontend.md) |
| Traits, generic inference, patterns, closures | [Type checking](references/typing.md) |
| WasmGC lowering, layout, reachability, binary recovery | [Backend](references/backend.md) |
| Sessions, caches, source maps, runner and codecs | [Tooling](references/tooling.md) |

Start with the smallest affected test and exercise the usual entry point.
When a compiler enum changes shape, search test fixtures for inferred constructors such as `(variant _ Native` and run the defining module’s suite before bootstrapping.
Run broader checks at integration boundaries.
Use `tests/commands.sh --list` for command groups.
Keep compiler sources stable during the full Wasm suite.

For a new language construct, implement typing, lowering and target validation.
Test successful lowering and rejected input in the affected compiler stage.
When new syntax exceeds the supported seed, test it as source text and exercise the rebuilt launcher.
Run tests under `compiler/` and `tests/standalone/` with the self-hosted compiler.
Keep the relevant reference and the milestone in the live spec current.

For parallel work, give each agent a bounded task, owned paths and a shared interface.
Use separate worktrees when builds or edits could interfere.
Compare the combined changes and rerun affected tests after integration.
Record durable lessons in the closest reference so the entry pages stay short.

---
name: dx-compiler
description: Develop the dX compiler, migrate compiler stages to dX and test the MoonBit bootstrap, WasmGC backend, compiler sessions and developer tools. Use for compiler changes or self-hosting work in this repository.
---

# Developing the dX compiler

Read the [current bootstrap](../../../spec.md#current-bootstrap) and [next milestone](../../../spec.md#next-small-milestone).
Use [dx](../dx/SKILL.md) for source syntax and library APIs.
Follow the repository’s [test and retrospective guidance](../../../AGENTS.md).

## Choose the implementation

- **Self-hosting.**
  Work in `compiler/*.dx`.
  Check each change against its public behavior and the generated Wasm where relevant.
  The dX compiler can rebuild both its [standalone command](references/lookup.md#building-a-wasi-command) and its in-memory `compile` entry point.
  Keep the [in-memory compiler](../../../README.md#compile-dx-in-memory) independent of CLI imports.
  Run `node tests/bootstrap.mjs lib/dx.wasm` after changes affecting compiler behavior.
  Add `--native` on Linux x86-64 for the standalone command and Wasm suites.
  Use the [reference checkout](references/migration.md#reproducing-the-reference-checks) for independent comparisons.
  Unset `DX_COMPILER` and `DX_MOONBIT` to exercise automatic rebuilds from `lib/dx.wasm`.
  Restart resident sessions after editing the compiler.
  [Migration](references/migration.md) maps each stage to its files, query commands and tests.
- **New language behavior.**
  Implement it once in `compiler/*.dx`.
  Keep the compiler itself buildable with the supported seed before adopting new syntax in its sources.
  To check a newer local compiler against the release pin, install the seed at a fresh temporary path with `node tools/seed.mjs FILE.wasm` and run `node tests/bootstrap.mjs FILE.wasm`.
  Use `src/compile.mbt` to trace the MoonBit reference pipeline.
  For a syntax change migrate the library, examples, tests and docs together.
- **Library and tooling.**
  Keep library logic in `std/*.dx`.
  For a new embedded module check [registration and resolution](references/frontend.md#libraries-and-resolution).
  Keep compiler queries and command tests in sync.

## Pick a focused check

| Change | Reference |
| --- | --- |
| Checking a local import graph, declaration, signature or body in dX | [dX compiler queries](references/lookup.md) |
| Command integration and test isolation | [Command tests](references/tooling.md#command-integration-tests) |
| Reader, namespaces, imports, diagnostics, editor queries | [Front end](references/frontend.md) |
| Traits, generic inference, patterns, closures | [Type checking](references/typing.md) |
| WasmGC lowering, layout, reachability, binary recovery | [Backend](references/backend.md) |
| Sessions, caches, source maps, runner and codecs | [Tooling](references/tooling.md) |

Start with the smallest affected test and exercise the usual entry point.
Run broader checks at integration boundaries.
Use `tests/commands.sh --list` for command groups.
Keep compiler sources stable during the full Wasm suite.

For a new language construct, implement typing, lowering and target validation.
Test successful lowering and rejected input in the affected compiler stage.
When a construct exceeds the reference parser, pass the new syntax as source text in a compiler test and exercise the standalone launcher.
Run tests under `compiler/` and `tests/standalone/` with the self-hosted compiler.
The frozen parser cannot read the compiler sources imported by the compiler tests.
The self-host comparison runs named tests in the README and dX guides with both compilers.
For standalone-only syntax or inference, show a function in the guide and exercise the example in `tests/standalone/*.test.dx`.
After unsetting `DX_COMPILER`, run `DX_MOONBIT=1 ./dx test --list FILE` on each changed shared suite before integration.
Use `./dx test --compiler FILE.wasm --list` for full discovery because the frozen compiler cannot check standalone suites.
For a port of existing behavior, test the migrated stage against the bootstrap.
Keep the relevant reference and the milestone in the live spec current.

For parallel work, give each agent a bounded task, owned paths and a shared interface.
Use separate worktrees when builds or edits could interfere.
Compare the combined changes and rerun affected tests after integration.
Record durable lessons in the closest reference so the entry pages stay short.

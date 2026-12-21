# dX language specification

## Current bootstrap

dX is a statically typed language that compiles S-expressions to WasmGC.
The [self-hosted compiler](#self-hosting) in `compiler/` builds a standalone command and an [in-memory compiler](docs/guide/embedding.md).
The [bootstrap checks](tests/bootstrap.mjs) rebuild both from the same sources and compare the resulting Wasm bytes.

On a [fresh checkout](README.md#quick-start) without `lib/dx.wasm`, run `node tools/seed.mjs` from the repository root.
With a trusted seed in place, leave `DX_COMPILER` unset so `./dx` rebuilds changed compiler sources.
Use `./dx test --filter TEXT FILE` for a focused test and `./dx test` for discovery.
The [test runner](.claude/skills/dx/references/commands/tests.md) can report the values of the first failed comparison in a final `and`.
Run unsaved tests with `./dx test -` or give them a library path with `./dx test --workspace . --stdin-file FILE.test.dx`.

The [type system](.claude/skills/dx/references/types.md) supports generic functions, traits, typed callbacks and pattern matching.
The [effect checker](#typed-effects) follows host calls through known callbacks and checks explicit bounds.
General row unification and quantification remain planned.
[Host grants](.claude/skills/dx/references/commands/grants.md) control access at runtime.

The [standard library](.claude/skills/dx/references/standard-library.md) lives in `std/` and the [example applications](app/README.md) exercise it in scripts, services and embedded extensions.
Use [structural editing](.claude/skills/dx/references/commands/select.md) to query and patch source or [Wasm recovery](.claude/skills/dx/references/commands/wasm.md) to inspect a compiled module.
Use the [documentation index](docs/index.md) to find a guide and the [glossary](docs/glossary.md) to locate an implementation by term.
The [bootstrap details](#bootstrap-details), [implementation notes](#implementation-notes) and [milestones](#milestones) describe coverage and remaining work.

The [pinned seed](tools/seed.mjs) is [dX v0.2.0](https://github.com/dialect-x/dx/releases/tag/v0.2.0).
The public compiler rebuilds itself byte for byte at `709e789b`.
The [release run](https://github.com/dialect-x/dx/actions/runs/50065282510) checked every standard module, native commands, the Wasm runtime and installation on Linux and Apple Silicon macOS.
The [external project checks](tests/release.sh) run an extensionless script through the installed launcher, including a spaced argument and a literal `--help`.
Keep the [milestone workflow](.github/workflows/compiler-release.yml) as the gate for a tagged release.

## Next small milestone

List [unsaved tests](docs/spec/tests.md) directly in dX with `dx test --list -`.
Keep filters, invalid UTF-8 diagnostics and workspace grants consistent with the saved suite runner.

## Bootstrap details

A [one-shot check or inspection](docs/spec/launcher.md) can reach a source via leading `../` components without starting Node.
The launcher preserves the original query label and keeps the ordinary host path for ambiguous link traversal.

A [partial local annotation](.claude/skills/dx/references/types/partial.md) fixes a single signature for a generic function reference.
An unannotated alias can still specialize at each call.
A generic predicate can supply the enum type while an array argument supplies the payload type.

A [change feed worker](app/README.md#relay-file-changes-to-local-workers) can send its `Change-Id` with DELETE to cancel the matching subscription.
A delayed request cannot remove a replacement subscription during the same run.

A [saved test session](docs/spec/tests.md) can keep up to 8 MiB of verified compiler inputs and compare their contents on later requests.
It rereads the files under the current grants and creates fresh test instances.

Flat [pattern alternatives](docs/spec/control-emission.md) write fields directly into the shared locals for their binding names.
A reordered choice still checks its payload type and the guard sees the first successful choice.

[Pattern matching](docs/spec/control-emission.md) tests simple projected values on the Wasm stack.
Selected arms retain non-null reference types while bindings that cross conditionals use defaultable locals.

The default [expression type stream](.claude/skills/dx/references/commands/evaluate.md) runs in dX and rechecks imported files for each request.
The [UTF-8 reader](.claude/skills/dx/references/standard-library/encoding.md) preserves incomplete scalars across reads and replaces malformed sequences.

The [flow checker](docs/spec/bindings.md) follows a checked `:as` alias around an entire `if/let` pattern.
It keeps projections and bindings inside alternatives unresolved.

[Host effect rows](docs/spec/row-polymorphism.md) accept records with writable fields when each field has a supported data type.
Calling a callback still requires its own permission, including after a write through another reference.

The [checkout build cache](docs/spec/launcher.md) reuses verified seed bytes when the compiler reproduces itself exactly.
It still validates the sources and verifies the published command separately.

[Composed unary aliases](.claude/skills/dx-compiler/references/lookup/declarations.md#checking-a-written-signature) can reuse earlier declaration checks within one source unit.
Uses still expand with fresh type occurrences and editor queries retain all source references.

A [build-time computation](docs/spec/compile.md#text-values) can return up to 128 UTF-16 code units.
The compiler inserts an ordinary text literal and preserves every code unit.

[Filtered test sessions](docs/spec/tests.md) finish nested build-time requests for both the complete and selected tables.
Failures keep the same relative paths as the full suite.

The Linux [launcher](docs/spec/launcher.md) can reuse a tool's cached entry key for search, selection and preview.
It still verifies the private command and every input and can recover from a stale key without Node.

A nested [tail match](docs/spec/control-emission.md) reports when its final path already exits.
An explicit return or enclosing arm then avoids a redundant transfer.

An ordinary [match in tail position](docs/spec/control-emission.md) can return a selected value directly.
A wildcard arm can fall through to the caller without a shared result block.

A [filtered test session](docs/spec/tests.md) can run in the current process when only excluded tests need WASI.
Selections that still need WASI run in a child with closed stdin and captured output.

Repeated [unary aliases](.claude/skills/dx-compiler/references/lookup/declarations.md#checking-a-written-signature) can share declaration lookup.
Each application keeps its own argument, source position and declaration references.

The [match emitter](docs/spec/control-emission.md) omits redundant branches after unconditional transfers.
When a later computation needs the value, arms that can finish normally still branch to the shared result.

Installed [library listings](docs/spec/launcher.md) use [dX](pkg/help.dx) to sort current module names without directory grants.
Library searches and structured listings of the entire library still use the host reader.

Installed [module and file help](docs/spec/launcher.md) can run the [dX catalog](pkg/help.dx) without Node.
The launcher sends one source on stdin without granting directory access.

A [nullable callback inside a result](.claude/skills/dx/references/language/fixed-inputs.md#a-nullable-result-payload) keeps the permissions of its own arm.
The [verifier](verify/helper-rows.md#fixed-bounds-and-case-dependencies) exercises both cases with closures and native references.

On Linux [search and selection](docs/spec/launcher.md) can share one dX command across a mixed list of files and directories.
The [reader](tools/repository.dx) keeps directory grants separate from file contents and resumes after the last published match.

[Test modules](docs/spec/emission.md) keep their WASI provider's exported memory even when the only call is `cli/exit`.
A narrower test table drops that memory when it has no remaining users.

A [saved test session](docs/spec/tests.md) can reuse checked dependencies after an edit.
It still checks every test and keeps a complete module for later runs.

The [Wasm emitter](compiler/emit.dx) writes literal bit constructions, word extractions and reinterpretations as typed constants.
[Dynamic operands](tests/standalone/literal.test.dx) still run once in source order.

On Linux the [formatter](docs/spec/formatting.md) can update a small batch of dX and Markdown files with one [dX command](tools/preview.dx).
It checks every file before sending revisions to the launcher.
The launcher verifies the byte counts and rereads each source before the first write.

[Text equality and test diagnostics](compiler/text-op.dx) share a UTF-16 comparison loop.
It skips empty inputs and stops at the first differing code unit or the common limit.
[Equality](tests/text.test.dx) also checks identity and length before entering the loop.

[UTF-8 encoding](std/utf8.dx) counts and copies complete groups of four ASCII code units at the start of a string.
The remaining text is validated before the output is allocated and [invalid surrogates](tests/utf8-stream.test.dx) retain their original UTF-16 offsets.

[Build-time expressions](docs/spec/compile.md) evaluate closed scalars in functions, tests and [global initializers](docs/spec/compile.md#global-initializers).
[Floating-point results](docs/spec/compile.md#floating-point-values) pass through the evaluator as integer bits and become typed `f32` or `f64` constants.
The [dependency check](compiler/staging.dx) follows even unused callbacks and the [effect checker](compiler/effect.dx) enforces written bounds.
Independent requests in a declaration follow source order and can share a compiler pass.
Each runs in an isolated Wasm instance during a build, and editor queries perform static checks only.

[Literal search](std/text.dx) can find the first occurrence before building a prefix table.
Splitting at a single UTF-16 code unit uses the same direct scan.

The effect checker follows [callback copies through fresh records](docs/spec/effect-inference.md#copying-callback-fields).
A choice can come before or after the field read, and only an invocation incurs the stored callback’s effects.

A [stored callback](docs/spec/effect-inference.md) can use a known boolean argument from its factory when checking a guard.
The checker still accounts for guard setup, runtime choices and both operands of `select`.

The effect checker can track [records returned from operands](docs/spec/effect-inference.md#records-returned-from-operands).
It checks setup at construction and follows each immutable callback when invoked.

[Written effect bounds](docs/spec/effect-inference.md#recursive-calls-and-known-cases) can check recursive calls over many enum cases together.
The checker retains callback targets and retries with precise cases on paths that need them.

On Linux the [launcher](docs/spec/launcher.md) can check a new loose file without starting Node after verifying its compiler and import root.
The dX command can display a nested source error for both direct checks and staged edits.

[Whole-file and standard input reads](std/cli.dx) load ASCII bytes directly into UTF-16 units after checking the block.
The [streaming tests](tests/stdin-lines.mjs) cover short reads and invalid UTF-8 across block boundaries.

The [source reader](std/reader.dx) checks the common ASCII token boundaries first.
Cached names must still match every UTF-16 unit, including the middle of a name with matching endpoints.

[Nominal type markers](verify/abi.md#nominal-record-identity) use a distinct separator in place of the `std/` prefix.
When upgrading from v0.2.0, recompile linked modules together if they exchange values carrying these standard type identities.

For compiler rebuilds and release checks, see [self-hosting](#self-hosting).
The [topic index](docs/spec/index.md) links to the implementation notes and tests for each area.

## Implementation notes

Find the subsystem in the [specification index](docs/spec/index.md) or look up a [term and its implementation](docs/glossary.md).

| Area | Coverage |
| --- | --- |
| [Direction and open work](docs/spec/index.md#direction-and-open-work) | Delivery order, exit conditions and runtime plans |
| [Bootstrap and distribution](docs/spec/index.md#bootstrap-and-distribution) | Release checks, command entry points and library loading |
| [Reader and developer tools](docs/spec/index.md#reader-and-developer-tools) | Forms, source locations, structural edits and diagnostics |
| [Iteration and execution](docs/spec/index.md#iteration-and-execution) | Caches, snapshots, editor checks and evaluation |
| [Type checking](docs/spec/index.md#type-checking) | Inference, calls, patterns and propagation |
| [Traits and generics](docs/spec/index.md#traits-and-generics) | Methods, projections, layouts and specialization |
| [Typed effects](docs/spec/index.md#typed-effects) | Bounds, rows, variance and reachability |
| [Higher-order effects](docs/spec/index.md#higher-order-effects) | Stored, returned and forwarded callbacks |
| [Code generation](docs/spec/index.md#code-generation) | Lowering, layout, binary encoding and optimization |
| [Wasm types and recovery](docs/spec/index.md#wasm-types-and-recovery) | Reference types, imports, control flow and decoding |
| [Standard library](docs/spec/index.md#standard-library) | Collections, text, codecs, numbers and parsers |
| [Services and data](docs/spec/index.md#services-and-data) | Streams, protocols, scheduling and data formats |
| [Testing and verification](docs/spec/index.md#testing-and-verification) | Test groups, models, mutation checks and proofs |

## Design goals

Accelerate development for people and coding agents by using dX to build dX.
Measure the time to locate code, inspect data, preview a change and verify it alongside compilation and runtime speed.
Turn repeated tasks into small dX programs that read and write reusable data.
Keep structured records in S-expressions where the same selectors can inspect source, query data and preview patches.
Exercise each tool on real repository work and preserve correctness checks as it gets faster.

Prioritize the standard library and programs that use it while maintaining [self-hosting](#self-hosting).
Use the default Wasmtime runtime for routine development.
Revisit engine comparisons when a reproducible failure affects a workload or a new deployment needs qualification.

Make CLI authoring a first-class use of dX.
A small script should declare inputs once, receive typed values and get useful help, errors and shell completion automatically.
Keep parsing pure and testable.
Exercise both scripts and packaged executables.
Use real tools to identify boilerplate and prefer composable declarations as commands grow.

Design dX for one-off scripts, everyday tools, reusable libraries, embedded extensions, production services and full applications including games.
Use the compiler as the first large application to exercise the language.
Check design decisions against other workloads as well.

Use WebAssembly as the common foundation across browsers, servers and embedded hosts.
Keep portable logic independent of the host and document the Wasm features and imports each deployment requires.
Let hosts limit what plugins and AI-generated scripts can access and bound the resources they can consume.
Keep the S-expression grammar small, preserve sound static types and target WasmGC throughout.
Develop the self-hosted compiler under conformance tests and keep the pinned seed usable.
Use the [compiler coverage milestones](#milestones) to identify gaps.

Read the [delivery order and library roadmap](docs/spec/goals.md) for priorities and [programs that guide the design](docs/spec/applications.md) for use cases.

### Standard library policy

Prefer a comprehensive standard library for widely useful, reusable functionality.
Use recurring tasks, established APIs and package demand to find gaps.
Check whether a popular dependency solves a general problem, supplies a framework convention or works around a missing runtime feature.
Keep vendor integrations and application-specific policy outside the core library.

Prioritize stream processing, path matching, structured decoding errors and version comparison.
Follow with time and identifiers, compression and bounded concurrency as programs need them.
Build pure operations independently of host adapters so a caller can use a parser or matcher without acquiring I/O capabilities.

Tree shaking should keep unused functions, data and host imports out of the binary.
Compare a small module with and without the new imports and measure checking time separately.
Avoid eager initialization that would make an unrelated feature observable.

Before a stable release, improve an API when the new contract is clearer.
Migrate the library, compiler, packages, examples, tests and documentation together and remove superseded names.
Search the whole repository for the module before narrowing the search to specific functions or constructors.
For changes that cross many projects, consider a structural rewrite with a preview and a type check.

### Typed effects

An effect describes what a program might do.
The host still controls which resources it may use and enforces limits at runtime.
Distinguish absence of host access from stronger claims about mutation, traps, termination and determinism.

The [effect design](docs/spec/host-effects.md) describes the supported bounds on host calls and the remaining work.

#### Row-polymorphic host effects

The checker supports [rows indexed by callback position](docs/spec/row-polymorphism.md).
See [helper positions and variance](docs/spec/helper-positions.md) for forwarding rules and the limits of inference.

### Formal verification

Build on the [existing proof checks](verify/README.md#library-laws-and-integer-proofs) for list operations and integer lowering.
Choose a precise law with each suitable library feature and test it with generated examples before attempting a proof.
The [path law](verify/paths.md) distinguishes a source argument about idempotence from finite checks of the compiled program.
The [effect model](verify/patterns.md#record-patterns-and-alternatives) checks record patterns inside enum payloads against reachable host calls.

Prefer checks over the actual dX definitions or emitted Wasm.
Use SMT solvers for bounded arithmetic and evaluate a proof assistant for structural or type-system arguments.
Document the trusted assumptions, include a failing mutation and replay counterexamples where practical.
Track which guarantees cover the standalone compiler separately from proofs about the bootstrap or a model.

### Tree shaking and initialization

Keep the cost of unused functionality close to zero.
Check all declarations, then emit the command reachable from `main`, explicit host exports and observable initialization.
Public visibility within dX alone should never force code into a command.
Preserve function identity, nominal type identity, traps, evaluation order and host effects.

Keep global initializers in the constant expression subset.
Put effectful setup in `start` or `main`.
An unused function may contain effects and can still be removed if it cannot run.
Do not drop an executed expression just because its result is unused.
Active data and element segments can modify imported storage or trap during instantiation.
Preserve them unless their removal is proven unobservable.
Measure binary size and compile time together when extending these rules.

### Development tools

Make command authoring a first-class workflow.
Aim for one declaration per argument and pass checked values directly to ordinary dX functions.
Keep scripts, portable WasmGC commands and native launchers consistent.
Extend command declarations with typed defaults and more shell adapters.
Keep help, validation and completion in sync by deriving them from the same data.
Evaluate ergonomics by migrating real tools and checking how much manual parsing remains.

Use the compiler reader as the shared source of syntax and ranges for structural tools.
Prefer small, composable dX scripts when the necessary library and host capabilities exist.
Keep the selection and editing rules independent of filesystem access.
Evolve the selector language toward reusable dX transformations as common edits establish a need.
Measure repeated use on the standard library.
Keep previews, exact original source outside edited ranges and regression tests for rejected edits.

### Data modules

The [built-in mappers](compiler/content.dx) expose [JSON settings](docs/spec/data-imports.md) and [CSV columns](docs/spec/csv-imports.md) through typed declarations with source ranges.
Keep the mapping read-only and require an explicit import or a named data file as the entry.
Check diagnostics, incremental queries, dependency tracking and tree shaking before adding another format.
Keep the mapper interface internal while these formats establish the requirements.

Use lazy child adapters for hierarchical data and explicit identity for graphs.
Keep application metadata, persistence and policy outside the traversal primitives.
Model shared parents, references and cycles without copying entire subtrees.
For example, a hierarchical knowledge store could keep its records in typed tables and index relationships by stable IDs.
Prefer read-only file adapters until a format has a reliable mapping from view positions back to source.
Measure the effect on recurring repository tasks before adding query syntax.

Keep small, human-maintained tables in importable dX modules when typed columns and reusable views help.
Use an immutable row struct, literal constructors, a fresh iterator per query and pure functions for filtering and projection.
Put reporting and persistence in thin commands.
Support source inspection and patch previews without evaluating code.
Use the compiler to check types and compiled views to compute values.
Keep external CSV and JSON interchangeable at the boundaries where practical.
Explore schema-driven import and export when another dataset needs them.

### Protocols and host access

See [protocols and host access](docs/spec/protocols.md) for grants, message framing and runtime adapters.

## Milestones

Development velocity is a project-wide goal alongside WebAssembly coverage, type soundness and WasmGC runtime quality.
Spend time early on improvements that shorten a recurring edit–check–run cycle.
Measure representative changes before and after, prioritizing time to the first useful failure and time to a verified milestone.
Use the same behavioral assertions for focused runs and full conformance.
Batch related changes for the broad run and retain negative cases, cross-module checks and executable round trips.

The [milestone table](docs/spec/milestones.md) describes how to check progress in each area.

## Organization and website

See [organization and website](docs/spec/organization.md) for repository ownership, releases and the planned package layout.

## Self-hosting

The dX compiler can rebuild its [standalone command and in-memory compiler](compiler/lookup.dx).

Keep compiler sources compatible with the supported seed until a replacement passes the [bootstrap checks](docs/spec/self-checks.md).

Follow the [bootstrap procedure](docs/spec/self-checks.md) for the first build and [release checks](docs/spec/bootstrap.md) before publishing.
The [compiler entry points](docs/spec/self-entry.md) describe the standalone queries, source loader and test discovery.
The [reader and declaration index](docs/spec/representation.md) connect source forms to checked definitions.

# Applications, interfaces and runtime selection

[Specification](../../spec.md) · [Direction and open work](index.md#direction-and-open-work) · [Glossary](../glossary.md)

## Programs that guide the design

Use each program to expose a missing capability.
Keep runnable examples and failure cases.
Revisit priorities when a real workload changes the tradeoffs.

| Program | Evidence of progress |
|---|---|
| JSON and CSV filter | Stream input, select fields, preserve data accurately and locate malformed records. |
| Directory search | Traverse a granted directory, handle inaccessible entries and stop at the grant boundary. |
| HTTP client and small server | Exchange a typed payload locally and handle timeouts, cancellation and denied network access. |
| Embedded plugin | Run a transformation on a supplied document, deny unrelated file and network access and stop a runaway extension within its budget. |
| Multiplayer game | Replay the same inputs through a simulation in a browser and on a server and compare the resulting state. |
| Test runner | Run the same dX test suite from source and a built command, isolate failures and reproduce a failing case. |
| Formatter and language server | Format real projects idempotently, resolve symbols across modules and refresh diagnostics after edits. |
| Compiler | Evaluate a bootstrap using the same conformance suite and representative compile-time and binary-size measurements. |

The [next small milestone](../../spec.md#next-small-milestone) continues this roadmap.
Local commands and components are implemented for the self-hosted compiler.
Keep the compiler focused on WasmGC and share artifacts across compatible hosts.
An application should describe what it needs without naming a particular execution engine.

## 1. Named targets and typed data

The compiler and source tools share the pure [manifest reader](../../std/manifest.dx).
Pass the text of `lib.dx` to `manifest/read` to inspect commands and components in declaration order without opening files or resolving dependencies.
Use `manifest/entry-target` to select a name or the sole command with `.`.
The compiler builds the [fetch plan](../../compiler/manifest-plan.dx) and checks the [lockfile](../../compiler/lock.dx) separately.
Use local command and component targets in `lib.dx`.
Keep direct file invocation for scripts.
Develop standalone programs and their tests in [dialect-x/app](https://github.com/dialect-x/app).
Keep the [offline templates](../../examples/README.md) and [compiler fixtures](../../tests/fixtures) with dX.
Keep domain libraries in [a package repository](https://github.com/dialect-x/pkg) and generic data support in `std/`.

```lisp
(library "demo"
  (target greet (command "hello.dx"))
  (target motion (component "motion.dx")
    (world "dx:motion/simulation@0.1.0" (path "../wit/motion/0.1.0"))))
```

Build typed decoding and canonical writing on [std/sexp](../../std/sexp.dx).
Preserve source locations for diagnostics and reject duplicate fields, unknown targets and paths outside the granted workspace.
Keep target semantics in the compiler.
Share a single resolved plan across `check`, `build`, `run` and dependency inspection.
Keep command builds byte-identical to direct file builds and component builds byte-identical to manual assembly.

## 2. Versioned interfaces and components

Store local WIT packages under `wit/<name>/<version>/` in standard WIT syntax.
Keep target choices and dependency metadata in S-expressions.
Check the package identity, exact version and selected world against the files.
Resolve local dependencies first and reject conflicts before compilation.
Keep revalidating the complete interface graph on each invocation while only the adapted core is cached.
Include all interface inputs and adapter versions in any future component cache keys and session invalidation.

The [scalar export test](../../tests/commands/motion.sh) compares the core and component results and checks signature rejection.
The [host test](../../tests/component-host.mjs) checks a required import with and without its grant.
Keep GC objects internal and implement canonical ABI handling for strings, lists, results and resource lifetimes incrementally.
Leave ordinary core modules and command builds independent of component tooling.

Extend the existing pinned Git graph only after local builds work.
Move the current JSON lock to a deterministic versioned S-expression when extending its schema.
Include transitive WIT inputs and content digests, verify offline and reject altered or missing files under `fetch --locked`.
Keep network access confined to explicit fetching.

## 3. Multiple runtimes and host implementations

Keep Wasmtime as the default and make runtime selection a launch option.
Record the requirements of the final artifact after tree shaking.
Distinguish core modules, commands and components, required Wasm features, imported interfaces and host grants.
A world declares requirements and never grants authority.
For prebuilt artifacts verify actual imports against policy before instantiation.
Reject unsupported features, missing providers and denied grants with a precise diagnostic.
Never silently switch runtimes or broaden permissions.

Qualify each engine version and execution mode separately.
For deterministic results compare the same validated bytes and inputs across at least three independent engines when available.
Count different modes of one engine as a single implementation.
Treat a two-to-one split as a lead and check it against the specification or an independent calculation.
Record unsupported features separately from incorrect results.
Start with pure modules and compare checksums, traps, GC allocation, tail calls and nested collections against independent expectations.
Require denial tests before enabling I/O.
Measure startup, warmed throughput, memory and distribution size separately.
Keep engine-specific compiled caches private to a compatible engine, configuration and architecture.

Use `host/` for native providers and runtime adapters once a custom interface needs one.
Try a Rust component host first and evaluate Zig for a small C ABI adapter if it reduces deployment cost.
Share contract tests across providers and keep existing command hosts working during evaluation.
Prefer standard WASI interfaces where available.
Keep custom interfaces narrow and explicitly versioned.

## 4. Interactive applications

The [motion package](../../support/vendor/physics/motion.dx) uses standard SIMD to advance four independent points per batch.
The [headless replay](https://github.com/dialect-x/app/blob/main/app/README.md#replay) checks the state after a fixed number of steps.
Keep the [scalar comparison](../../bench/simd.md#fixed-step-motion) and bitwise checks as the simulation grows.
Use SIMD for independent work such as integration and bounding box tests.
For contact constraints, batch only updates with disjoint writable bodies and preserve deterministic ordering between batches.
Check partial batches, shared contacts and the cost of packing before choosing a layout.
Add a thin window and input provider before GPU rendering.
Evaluate GTK bindings in their own package alongside a graphics package.
Keep handles scoped to their host and test cleanup, denied access and frame timing.
Use the first playable example to decide how much collision detection and rigid-body physics belongs in a reusable package.

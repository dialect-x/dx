# Reviewing compiler changes

## Command help and self-hosting

When assigning a new compiler entry point, include [the signature inventory](../../dx-compiler/references/migration/signatures.md) and require the `source-emission` group.
An isolated adapter can build and pass its own tests while its private helpers are missing from the compiler coverage check.
When moving a declaration, search the signature checks for the old file and the bare function name separately.
Run the emission group that calls it because the source inventory alone cannot check a symbol passed as a string.
Run `./dx check FILE.dx` directly on a new compiler module before checking its importers.
A public name such as `start` can work as a qualified member and still be reserved when the file is the entry point.

For [command help](../../../../tools/command-help.sh), include [the expected output](../../../../verify/help.dx) in the assignment and run `tests/commands.sh offline-help` before the full bootstrap.
For command pages, `contains` checks the terms in one logical line after verifying the width and joining indented continuations.
When changing the layout, compare complete usage forms with error output and search the host checks for positional reads such as `head -n 1`, `sed -n '3p'` and `split`.
Run `tests/commands.sh --native offline-help launcher eval-terminal type-query type-reports script-effects select-output component-contract arithmetic-map format-errors` to cover command pages and command-specific diagnostics.
The [offset checks](../../../../tests/commands/arithmetic-map.sh) and [formatter checks](../../../../tests/format-errors.sh) require concrete argument descriptions even when the overview and command pages agree.
Before submitting a compiler or standard library change, run [`tools/offline-help.sh --check PINNED.wasm`](../../../../tools/offline-help.sh) with the seed from [tools/seed.txt](../../../../tools/seed.txt).
The byte comparison works on Linux and Apple Silicon macOS.
If a tracked helper changes, regenerate it with `--write`, repeat the check and run [the offline examples](../../../../tests/offline-help.sh) with Bash.

After an emitter change, run [the portable checkout check](../../../../tests/checkout-portable.sh) with `--compiler lib/dx.wasm` from the pinned release.
The seed can emit different bytes on its first pass, so compare the checkout compiler’s own build with the [verified bootstrap](../../../../tools/bootstrap.sh).

For a syntax transition, build the compiler that reads the new syntax while its own sources still build with the pinned seed.
If a spelling changes meaning, test the same input with both compilers and keep any translation confined to the [bootstrap](../../../../tools/bootstrap.sh) copy.
Use it as `lib/dx.wasm` in a disposable checkout and run [the formatter](../../../../docs/spec/formatting.md) with a fresh cache.
Even with `DX_COMPILER` set, the launcher can use the checkout seed to build `tools/preview.dx`.
Compare both compiler interfaces and every helper before and after converting the sources.

Separate declarations from embedded input before splitting a migration among workers.
For a generator that emits both dX and WAT, identify each output by its consumer and compile one of each before applying the change across fixtures.
Check a command entry and a module export independently because both can use a function named `main`.
Before assigning [edit tests](../../../../tests/check-session.mjs), identify the input that changes and the assertion that observes it.
Check that replacements still change the fixture and that selectors match the intended declarations after migration.
When a declaration head changes width, align each [Tree-sitter caret](../../../../tree-sitter-dx/test/highlight/forms.dx) with its original token.
Run the [grammar and highlighting checks](../../../../tree-sitter-dx/README.md#try-it) before tagging because the development rehearsal only runs the compiler workflow.
For a [generator that emits type queries](../../../../verify/effect.sh), compare each position with the original token in the generated source before running the model.
The same line and column can refer to a declaration in one model and a call in another.
For a structural query, check the original spelling separately from [record field lookup](../../dx/references/commands/search.md), which also resolves grouped exports.
If an upgrade changes a [recorded composition plan](../../../../docs/spec/providers.md#verifying-a-recorded-composition-plan), run `dx deps --compare-plan` before changing the expectation.
Import columns are part of the plan, so a separate source export can preserve both the plan and the guest when the imports should stay private.

## Reviewing source reports

For [binding and call snapshots](../../../../docs/spec/bindings.md), verify the compiler output with `dx lint --rule all` on the same sources.
Default lint only reads bindings.
Include a generated trait function, an imported data getter and a lambda used at two types.
The [lint group](../../../../tests/commands/lint.sh) checks these cases with the reader that ships in the tool archive.
Check that repeated visits to one source call produce one result and that pipeline stages sharing a start keep their distinct ends.
When extending a reported callee range, preserve the checked name token for diagnostics and navigation.
For discard previews, put the only read of a shadowing name after an early exit and check the exact edit.
Rechecking a bad edit can succeed when the reference now resolves to an outer declaration.
For a call through an alias in a skipped branch, check its direct target as well as the occurrence count.
Compare explicit generic calls and native references with [position queries](../../../../compiler/position.test.dx) and [error locations](../../../../compiler/program.test.dx).

## Declaration visibility

For a change to [visibility](../../../../compiler/program.test.dx), compare the public signatures in `dx help --sexp --library DIR` and run the library’s internal tests.
A private record can contain a private type, but exposing the same layout publicly must fail.
Run `./dx test --filter "a private record may store" compiler/program.test.dx` for both cases.
Build a plain module with a private helper and check its actual exports separately from [the component contract](../../../../docs/spec/components.md#generating-wit-from-dx).

## Branch elimination and host imports

For branch elimination, compare [diagnostics in unreachable arms and effects in discarded results](../../dx-compiler/references/backend/lowering.md) as well as the code for a returned value.

For host imports, verify the number, order and types of both parameters and results and link a real call with the target runtime.
When Wasmtime rejects two identical printed signatures, compare their recursive type groups, including [markers for unit results](../../../../docs/spec/external.md).

When the [representation of an opaque type](../../../../verify/abi.md#opaque-records-across-upgrades) changes, link a producer and consumer built with each toolchain and test both mixed pairs.
Check the recommended migration with the same inputs before documenting it.
For a typed import that fails to link, repeat the test with an unchanged type to distinguish a layout change from a general toolchain incompatibility.

When a test expects a raw boolean result of `1`, [try returning `2`](test-migrations.md#callbacks-and-fixtures) as well as `0`.
When a provider returns fixed values, [count calls](../../../../tests/wasm/wide-recovery/run.sh) around each invocation and check that skipped and repeated calls both fail.

When reviewing a [stored callback proof](../../dx-compiler/references/migration/aggregates.md), disable one guard at a time in a disposable compiler.
Check that each new test catches the corresponding change and run the accepted counterexample with a counting host.
A discarded result can hide the call in the return value.

## Instruction recovery and source maps

When several instructions share an opcode, redirect a metadata entry to another matching opcode and verify that the site check fails.
For [source maps](test-migrations.md#compare-the-original-behavior), check both the start and the contents of each gap against the disassembly.
For repeated lookups, verify that shifting all intervals by one byte changes the expected result.

## Module names, inputs and entry points

When [batching independent modules](../../../../tests/wasm/derivations/run.sh), compare every output with its isolated build.
Keep the declared library name fixed when comparing generated projects because renaming a library can change the Wasm type of an imported record even after stripping.

For a [literal pool](../../../../compiler/literal-pool.dx) change, verify reuse separately from code, data and test location equality with a fresh build.
Try a transitive library edit and redirect one of its importers to another already loaded module.
The loader can rebuild an unchanged importer while a changed binding can leave the file order fixed.

After splitting a compiler module, check which tools have become [independent entry points](../../dx-compiler/references/migration/comparisons.md).
Run `tests/commands.sh --compiler FILE.wasm source-emission` to verify that `compilerEntries` still covers every declaration.

For [library callers](../../../../docs/spec/commands.md#checking-a-file-as-a-library-module), export `select` and use the three-argument built-in inside the module.
Verify the ordinary entry rejects the reserved name and the module check reaches the proposed dependency.

## Selectors and namespaces

When adding a [selector option](../../../../tools/selector-command.dx), check both the launcher and the [comparison reader](../../../../tools/span.dx) on a file whose result depends on the option.
The reader must either pass the option to its host or reject it before a write.

For [reference queries](../../dx/references/commands/types.md), start at both the declaration and a use and compare all returned spans.
Include an unrelated declaration with the same spelling because checking only uses can miss a declaration with no definition target.

When changing [entry namespaces](../../../../docs/spec/commands.md#checking-a-file-as-a-library-module), check a saved file and an unsaved edit through both rename and patch previews.
Include a workspace with [local siblings under `std/`](../../../../tests/commands/deps.sh) because a preview can lose the project path even when `check-source` succeeds.

Run each [collection preview](../../dx/references/commands/previews.md) with its documented imports alone before comparing a batch.
An unrelated import can supply a missing dependency of the generated wrapper.

## Runtime features and component caches

When changing Wasmtime features, check both the [shell launcher](../../../../dx) and the [Node fallback](../../../../tools/standalone.mjs) on each affected architecture.
Run both `proposals` and `continuations-emission` on ARM64 and x86-64.
On ARM64 Wasmtime 48, the [proposal checks](../../../../tests/commands/proposals.sh) verify matching builds and the disabled feature diagnostic while the [emission checks](../../../../tests/signatures.mjs) report cross-compilation.
Require a run without that report on a capable engine to verify continuation results and traps.

For [component reports](../../../../tests/commands/component.sh), compare a cold checkout without GNU `sha256sum` with the installed archive.
For batched input checks, change a file in a full batch and one in the last partial batch while preserving size and modification time.
Verify each change invalidates the cached result and restoring the bytes permits reuse.

Check both `deps --json --wit` and `deps --json --target NAME` because only the target also requires the component input reader.
On macOS, alternate these queries twice with distinct seed and checkout compiler bytes and count builds of `component-report.dx`.
Repeating either query alone can hide eviction of the other build.
Repeat the target query in the [checkout check](../../../../tests/checkout-portable.sh) with Node blocked and `DX_COMPILER` unset because the command runner exports a compiler.

Trace which Wasm module resolves a local component and one with a named WIT dependency because identical output can hide a fallback to the full compiler.
The archive ships prebuilt helpers and can pass even when the checkout cannot build them.

When tracing a regression across revisions, run the same command with the same seed on both sides of the change.
Repeat with each rebuilt compiler because some helpers use `lib/dx.wasm` directly.

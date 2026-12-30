# dX front end

[Documentation](../../../../docs/index.md) · [Glossary](../../../../docs/glossary.md)

## Reader and namespaces

The reader in [std/reader.dx](../../../../std/reader.dx) preserves the written forms and their source spans.
Keep the full written occurrence list for the entry file and every document that can become an entry on a later load.
For one-shot imports use `(reader/read-roots text :share-symbols true)` and check that malformed dependencies still report the first error at its original offset.
Compare names by text and identify occurrences by their forms, since repeated symbol values can share storage within a single read.
Keep the name table local to a fresh parse and check that edits, failed reads and promotion from dependency to entry preserve the written forms and their offsets.
[Source tests](../../../../compiler/source.test.dx) promote a cached dependency without parsing it again.
For token rules, bindings, conditionals, source diagnostics and package names, read [dX syntax, expressions and source modules](../../dx/references/language.md).

Use [namespaces](../../dx/references/language/namespaces.md) for source scopes and libraries for dependency units.
To extract `(namespace path :as label ...)`, move the body to `path.dx` and write `(import path :as label)`.
Compare command and library builds with `./dx test compiler/source.test.dx compiler/module.test.dx`.
Check private names and physical source positions.

For syntax in type positions, test both an entry file and an imported module.
Use focused runtime groups during edits, such as `tests/run-wasm.sh iterators` or `tests/run-wasm.sh float-recovery`.
Batch related changes and use `./dx test` and the full `tests/run-wasm.sh` for milestone conformance.
Measure recurring delays and improve feedback time while retaining the same assertions.

## Libraries and resolution

For [pinned Git libraries](../../dx/references/commands/dependencies.md#fetching-pinned-git-libraries), run `tests/commands.sh git-libraries git-graph`.
Verify a locked reinstall with an empty cache, keep providers unavailable during offline assertions and check warm cache hits after editing the snapshot.

When changing [local library resolution](../../dx/references/language/namespaces.md#local-libraries), run `tests/commands.sh libraries launcher check-edits dx-test`.
Exercise optional file creation and deletion after both a cached success and a cached diagnostic.
Track existence checks even when resolution stops before reading the file.
For import changes, redirect a binding between two already loaded providers while keeping source content and order fixed.
Compare warm diagnostics with a fresh check.

Put new modules in `std/` with executable tests in `tests/`.
When adding library functions to an intrinsic namespace, remove its path from `source/intrinsic` so the loader reads the file and keep its built-in aliases in `symbol/scalar`.
If a new module shares a prefix with instructions, check `symbol/scalar` in the compiler.
Test a type, a helper and an instruction through the same alias.
Run `tests/commands.sh --compiler FILE.wasm command-references` to check all standard imports together.
The [reachability checks](../../../../tests/commands/command-references.sh) discover modules from `std/` and compare a command importing all of them with an empty command.
They also check host interfaces on plain modules, where declared imports survive even without a call site.
Keep pure helpers separate from host adapters and update the expected interfaces when adding a new adapter.

## Diagnostics and fixtures

For standalone validation, carry `signature/Error` through nested checks and call `signature/format-error` at the text boundary.
Use `signature/problem` with the offending written token when a lookup fails.
Preserve any more specific location already supplied by a nested check.
Check the full diagnostic with an emoji before the error to catch confusion between UTF-16 offsets and displayed columns.

A compiler unit test builds the checker from its workspace sources.
`--compiler` selects the compiler that builds the test.
To verify a regression, run the [unsaved suite](../../dx/references/commands/tests.md) in both the old and new trees with the same compiler.
For example, run `./dx test --compiler "$command" --workspace . --filter 'assembled from captures' --stdin-file compiler/program.test.dx < "$new_suite"` in each tree.
Use absolute paths for the command and the new suite, then confirm that the same named test fails before the change and passes afterward.

For self-contained negative examples, use `rejects` in [the diagnostic suite](../../../../compiler/diagnostic.test.dx) and check the original column and message.
Use `node tests/check-session.mjs --compiler FILE.wasm --names` for examples that depend on the real standard library.
Test both the reason for rejection and the token it points to.
Reconstruct the full input from the test loop, including shared declarations, wrappers and imported modules.
An isolated fragment can compile on its own or fail for an unrelated missing name.
For fixed-arity operations with a named resource, test an incomplete call with an unknown name and a complete call with the same name.

For reader sugar, anchor a distinct source form and retain the original through rewriting.
Optimized builds can share synthetic keyword constants across locations.
Test a second occurrence after a valid first one with `tests/commands.sh check-edits`.

When a fixture includes top-level declarations, put the expression under test inside a function.
A loose expression after declarations can fail before the checker reaches it.

When accepting a previously rejected construct, run `./dx test compiler/diagnostic.test.dx`.
Pair each newly valid case with a nearby invalid use.

Scope independent fixture groups in long JavaScript verifiers inside a block or named function.
Run `node --check` before starting the suite to catch duplicate declarations.

Run `tests/run-wasm.sh cli-diagnostics` for source locations, `cli-imports` for project loading and launcher checks or `cli-recovery-pipeline` for Wasm round trips.
Pass several groups together to share one CLI build.
The diagnostics group runs name resolution, traits, calls and patterns as separate [dX projects](../../../../tests/wasm/cli-diagnostics/check.dx).
Use `tests/run-wasm.sh --jobs 1 cli-diagnostics` to replay the four projects serially.
Keep dependent file edits in the same fixture.
Share diagnostic setup through [the project plan](../../../../tests/wasm/cli-diagnostics/plan.dx).

## Editor queries

Use `./dx definition FILE LINE COLUMN` to follow local references, function calls, record fields, enum cases, type annotations and traits across imports.
For trait navigation, test the written trait, the declaring parent and the implementation function separately.
Move a method to a parent without changing its signature and verify the new location in a warm session.
For annotation queries, check a standalone file and an importing file.
Standalone files skip qualification during ordinary checking.
Verify that queries preserve both diagnostics and emitted code.
For member queries, test distinct types sharing a label and a reordered generic constructor.
Check the declaration position independently of the inferred type.
For changes to local optimizations, verify the location of both the initializer and the use after shadowing.
Compare queried and ordinary Wasm text with the optimization active.
When changing the resident checker, alternate type and definition requests at the same position, move the imported declaration, then introduce an error and compare both replies with `dx check`.
Include the query kind in cache keys.

Use [type queries](../../dx/references/commands/types.md) for inferred bindings, functions, fields, enum cases and trait members.
For trait changes, query the declaration, an unused implementation and a concrete call separately.
Each resolves a different set of type parameters.
Querying a type must preserve emitted WAT.
Compare it byte for byte with an ordinary build, especially for generic types that may allocate layouts.
Preserve the reader's original identifier object when rewriting binders.
For cached queries, select two tokens in the same file in one compiler session.
Include an inline namespace or a standard library entry, since a function with a namespace can still belong to the edited document.
Test shadowed names and warm generic queries with `tests/commands.sh type-query callback-edits project-edits`.
For launcher paths that can exit before loading the compiler, validate arguments before starting a background build.
Exercise help under parallel command checks to catch broken pipes.

## Source tools

Use [literal search](../../dx/references/commands/search.md#literal-search) for exact strings across dX, scripts and docs.
For example, `./dx search -l 'std/digraph'` checks clients and references after a rename.
Verify both the new name and absence of the old one.
Use `tests/commands.sh search` for the matcher and launcher.
For changes to shared file batches or directory traversal, run `./dx test tools/source-batch.test.dx` and `tests/commands.sh search select launcher`.
For compiler startup changes, run `tests/commands.sh cold-tools search-reuse search-cache` in addition.
It exercises real builds on an isolated copy, including failed builds, edits, reverts and concurrent cold starts.
Use the [cached search benchmark](../../../../bench/launch.md#cached-repository-search) to measure the public command and verify output across repeated runs.

Use [structural selectors](../../dx/references/commands/select.md) for scoped edits.
Preview with `./dx select '(replace (inside (form fn main) (atom cli/println)) cli/eprintln)' support/app/hello.dx`.
Inspect scope and shadowing before adding `--write`.
For malformed files, preview `./dx fix FILE` and check the proposed boundaries.
Run `tests/commands.sh fix select-directory select-output select-source select-typed select` for selector or repair changes.

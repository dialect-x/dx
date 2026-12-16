# Bootstrap front end

## Reader and namespaces

The reader in [src/reader.mbt](../../../../src/reader.mbt) turns S-expressions into forms.
Brackets and braces expand at read time.
For token rules, bindings, conditionals, source diagnostics and package names, read [dX syntax, expressions and source modules](../../dx/references/language.md).

Use [namespaces](../../dx/references/language.md#namespaces) for source scopes and libraries for dependency units.
To extract `(namespace path :as label ...)`, move the body to `path.dx` and write `(import path :as label)`.
Compare command and library builds with `moon test src/namespace_test.mbt`.
Check private names and physical source positions.

Implement language changes in the MoonBit compiler in `src/`.
For syntax in type positions, test both an entry file and an imported module.
Check how `src/private-types.mbt` resolves tokens before inference.
Use focused runtime groups during edits, such as `tests/run-wasm.sh iterators` or `tests/run-wasm.sh float-recovery`.
Batch related changes and use `moon test` and the full `tests/run-wasm.sh` for milestone conformance.
Measure recurring delays and improve feedback time while retaining the same assertions.

For sorted user-facing output in MoonBit use `sort_by(String::lexical_compare)` and test names of unequal lengths such as `common` and `left`.
Default string ordering compares lengths first.

Use `compile_wat_with_modules(forms, modules)` with a map from module names to source strings.

## Libraries and resolution

For [pinned Git libraries](../../dx/references/commands.md#fetching-pinned-git-libraries), run `tests/commands.sh git-libraries git-graph` and `moon test --filter '*Git library*'`.
Verify a locked reinstall with an empty cache, keep providers unavailable during offline assertions and check warm cache hits after editing the snapshot.

When changing [local library resolution](../../dx/references/language.md#local-libraries), run `tests/commands.sh libraries launcher check-edits dx-test`.
Exercise optional file creation and deletion after both a cached success and a cached diagnostic.
Track existence checks even when resolution stops before reading the file.
For import changes, redirect a binding between two already loaded providers while keeping source content and order fixed.
Compare warm diagnostics with a fresh check.

For a module shared with the reference compiler, register its embedded source in both `src/moon.pkg` and `src/imports.mbt`.
Keep modules that depend on standalone-only types in `std/` with executable tests in `tests/standalone/`.
When adding library functions to an intrinsic namespace, remove its path from `source/intrinsic` so the loader reads the file and keep its built-in aliases in `symbol/scalar`.
If a new module shares a prefix with instructions, check `symbol/scalar` in the compiler and `package_prefix` in the bootstrap.
Test a type, a helper and an instruction through the same alias.
Run `tests/commands.sh --compiler FILE.wasm command-references` to check all standard imports together.
The [reachability checks](../../../../tests/command-reachability.mjs) discover modules from `std/` and compare a command importing all of them with an empty command.
They also check host interfaces on plain modules, where declared imports survive even without a call site.
Keep pure helpers separate from host adapters and update the expected interfaces when adding a new adapter.

## Diagnostics and fixtures

For standalone validation, carry `signature/Error` through nested checks and call `signature/format-error` at the text boundary.
Use `signature/problem` with the offending written token when a lookup fails.
Preserve any more specific location already supplied by a nested check.
Check the full diagnostic with an emoji before the error to catch confusion between UTF-16 offsets and displayed columns.

For self-contained negative examples, use `rejects` in [the diagnostic suite](../../../../compiler/diagnostic.test.dx) and check the original column and message.
Use `node tests/check-session.mjs --compiler FILE.wasm --names` for examples that depend on the real standard library.
When migrating a rejection, compare the reason and token even when both compilers reject the source.
Reconstruct the full input from the test loop, including shared declarations, wrappers and imported modules.
An isolated fragment can compile on its own or fail for an unrelated missing name.
For fixed-arity operations with a named resource, test an incomplete call with an unknown name and a complete call with the same name.

For diagnostic tests that assert a source location, use `@dx.compile_source_with_loader` with the original source.
Passing parsed forms directly to `@dx.compile_wat` can yield the unlocated error instead.
For reader sugar, anchor a distinct source form and retain the original through rewriting.
Optimized builds can share synthetic keyword constants across locations.
Test a second occurrence after a valid first one in `node tests/check-session.mjs` as well as MoonBit.

For exact MoonBit assertions on compiler diagnostics, call `@dx.read` before the `try` that catches `@dx.compile_wat`.
Catching reader and compiler errors together widens the error type and prevents `assert_eq` from comparing it.
When a fixture includes top-level declarations, put the expression under test inside a function.
A loose expression after declarations can fail with `InvalidFunction` before the checker reaches it.

When accepting a previously rejected construct, run `moon test --filter 'compiler diagnostics'` alongside the focused tests before starting the full suite.
Check `src/diagnostics_test.mbt` for the old error and equivalent spellings.
Pair each newly valid case with a nearby invalid use.

Scope independent fixture groups in long JavaScript verifiers inside a block or named function.
Run `node --check` before starting the suite to catch duplicate declarations.

Run `tests/run-wasm.sh cli-diagnostics` for source locations, `cli-imports` for project loading and launcher checks or `cli-recovery` for Wasm round trips.
Pass several groups together to share one CLI build.
The diagnostics group runs name resolution, traits and calls in separate projects under `tests/cli-diagnostics*.mjs`.
Keep dependent file edits in the same fixture.
Share project setup through `tests/cli-fixture.mjs`.

### Source diagnostic payloads

MoonBit callers with source text can use `compile_source_with_loader` and match `UnboundNameAt(module, line, column, name)`.
The entry module has the empty name.
Named functions report `CallArityAt` when the number of value arguments or explicit type arguments is wrong.
The diagnostic includes the expected and supplied counts.
Callers compiling prebuilt forms receive `UnknownExpression` or `WrongArity`.

MoonBit source clients can match `ArgumentTypeAt(module, line, column, callee, argument, expected, actual)`.

Source-aware MoonBit clients can match `GuardTypeAt`, `UnreachablePatternAt` and `MissingCaseAt`.
Each carries the original module name, one-based line and Unicode scalar column.
`MissingCaseAt` also carries the subject type and uncovered case.

Source-aware MoonBit clients can match `MissingImplAt(module, line, column, callee, required, actual, required_by~)` or `CannotInferTypeArgumentAt(module, line, column, callee, parameter)`.

MoonBit source clients can inspect the `required_by` field of `MissingImplAt` and `DerivedFieldMissingImplAt`.
It contains enclosing (trait, type) pairs from the immediate requirement outward.
Direct failures have an empty array.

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

Use [type queries](../../dx/references/commands.md#querying-types) for inferred bindings, functions, fields, enum cases and trait members.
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

Use [literal search](../../dx/references/commands.md#literal-search) for exact strings across dX, MoonBit and docs.
For example, `./dx search -l 'std/digraph'` checks clients and references after a rename.
Verify both the new name and absence of the old one.
Use `node tests/search.mjs` for the matcher and launcher.
For compiler startup changes, run `node tests/search-cache.mjs` in addition.
It exercises real builds on an isolated copy, including failed builds, edits, reverts and concurrent cold starts.
Compare visible compiler wait with serial execution via `node bench/search.mjs --profile`.

Use [structural selectors](../../dx/references/commands.md#structural-editing) for scoped edits.
Preview with `./dx select '(replace (inside (form fn main) (atom cli/println)) cli/eprintln)' app/hello.dx`.
Inspect scope and shadowing before adding `--write`.
For malformed files, preview `./dx fix FILE` and check the proposed boundaries.
Run `node tests/select.mjs` for selector or repair changes.

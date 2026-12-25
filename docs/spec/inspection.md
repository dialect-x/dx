# Type queries and definitions

[Specification](../../spec.md) · [Reader and developer tools](index.md#reader-and-developer-tools) · [Glossary](../glossary.md)

The [compiler pipeline](../../compiler/pipeline.dx) shares validation and selector spans only for the graph and symbol index that produced them.
The [pipeline tests](../../compiler/pipeline.test.dx) replace each input separately and preserve the checked bodies across display path overrides.

The [checker and editor](../../compiler/pipeline.dx) resolve exports without importing the Wasm emitter.
The [builders](../../compiler/build.dx) and [expression evaluator](../../compiler/evaluation.dx) share [export records](../../compiler/program.dx) with the checker.

The [compiler dependency report](../../compiler/dependency.dx) groups the [checked declaration types](../../compiler/declaration.dx) with the symbol index and signature resolver.
An edit to a record or function checker can reuse this group.

Single source inspections now use the [dX request validator](../../compiler/session-request.dx) and [command renderer](../../compiler/lookup.dx).
For a loose file or piped input the [launcher](../../dx) can return a successful query without starting Node when the compiler is explicit, packaged or verified in a Linux checkout.
This includes `type --sexp --with-definition` and `calls --bindings`.
Piped queries share the empty workspace used by `check -` unless the caller supplies `--workspace`.
Queries on compiler files can use the bootstrap heap when Linux has enough available memory and the visible control groups impose no limit.
The [launcher tests](../../tests/local-compiler.mjs) compare explicit workspace selection with a direct file query.

Piped checks and inspections can now use an explicit `--workspace` directly with a packaged, supplied or verified checkout compiler.
The [launcher](../../dx) grants the resolved directory and the standard library.
[Checkout tests](../../tests/local-compiler.mjs) cover local dependency edits and diagnostics when a workspace link moves during a query.

The [dependency command](../../compiler/dependency.dx) uses [`reader/read-headed-roots`](../../std/reader.dx) to select top-level `import`, `namespace`, `module/name` and `module/exports` groups.
It checks the entire source for syntax errors, even when none of those groups are present.
The selected roots keep their nested forms and original UTF-16 offsets, so namespace imports and module diagnostics still use their source locations.
Editing and navigation still use full documents.
[Reader tests](../../tests/reader.test.dx) check multiple roots, shorthand fields and diagnostics after the first form.

File inspections and [checked structural edits](launcher.md) can share an explicit workspace without a layout subprocess.
The [launcher](../../dx) verifies that the entry is inside the workspace and passes a library entry relative to that root.
A loose file still resolves imports from its own directory and the standard library.
[Launcher checks](../../tests/launcher.mjs) exercise sibling libraries and the standard namespace with Node blocked.

Use `dx type --with-definition FILE --offsets N ...` or `dx type --with-definition FILE --select QUERY` for paired answers in a single command.
One checked snapshot supplies both fields, including for stdin and resident checker requests.
The fields can be missing independently.
Selector replies also preserve the original UTF-16 atom spans.

The compiler supplies the same one-based Unicode scalar coordinates to test listings, failure reports and source diagnostics.
Use a rebuilt compiler with the checkout's test runner.

`dx type --sexp` renders the original atom, span, inferred type and outer arrow result directly in dX.
Its optional definition paths use the same locations as the JSON queries.
The launcher supplies display roots independently of the compiler's directory grants.

The dX checker renders JSON and S-expression definition paths against the launcher's display roots.
The [position tests](../../compiler/position.test.dx) keep the underlying answers relative and preserve misses.
The resident checker retains successful inspections as UTF-8 bytes and revalidates every input before returning a cached reply.

[Position queries](../../compiler/position.dx) scan functions from the requested source when a batch refers to one file.
Callback inference still sees every checked body.
The [replay tests](../../compiler/position.test.dx) check repeated offsets within a token and exclude its end.

The [repository queries](../../tests/commands/repository-queries.sh) compare batched command output with individual resident answers at the same source locations.
Raw lookups share compiled code in fresh instances and compare granted and denied reads with the Wasmtime command.

[Direct position queries](../../compiler/symbol.dx) can share callee and member resolutions outside the queried file.
A resolution that reports an answer through an import remains specific to the cursor.
[Program tests](../../compiler/program.test.dx) cover that distinction for a circular import and a local type alias.

Use `dx type --sexp FILE --select QUERY` to pipe checked types into structural selectors.
Each match includes its quoted spelling, original UTF-16 span and type from one snapshot.
An outer arrow also exposes its result before any effect bound.
Add `--with-definition` to include the resolved location.
The [CLI tests](../../tests/commands/type-reports.sh) cover stdin, paths with spaces, missing answers and queries over the result.
Position queries skip projected callback inference for records proven to contain only data.

[`dx type`](../../.claude/skills/dx/references/commands/types.md) shows specialized signatures at the names of checked array reads and writes, text operations and scalar arithmetic.
Ordinary calls and pipeline stages share the same query path.
An intrinsic has no source definition, while an identically named function in a local namespace keeps its own declaration.

## Types on constructors

On a constructor’s type name, [`dx type`](../../.claude/skills/dx/references/commands/types.md) shows the instantiated type and `dx definition` follows the written name.

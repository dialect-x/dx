# References, renaming and positions

[Specification](../../spec.md) · [Reader and developer tools](index.md#reader-and-developer-tools) · [Glossary](../glossary.md)

[Go to definition](../../.claude/skills/dx/references/commands/types.md) follows function references across namespaces and imports.
Local uses resolve to their lexical bindings, including captured parameters, sequential bindings, pattern variables and inlined function aliases.
Field labels and enum cases lead to declarations on the resolved type, including generic instances and imported aliases.
A [named argument](../../.claude/skills/dx/references/language/arguments.md) resolves to the parameter in its checked slot even when an earlier argument exits or changes the order of the slots.
The label reports the type required at the call after specialization and before optional wrapping.
The expression beside the label resolves independently in the caller.
Named type annotations lead to the written declaration, preserving aliases as separate steps and respecting type parameter shadowing.
`dx definition FILE LINE COLUMN` and the resident checker's `definition LINE COLUMN` use the same one-based Unicode coordinates as type queries.
A cursor on a code line inside a [marked example](../../.claude/skills/dx/references/commands/tests.md#testing-source-examples) resolves in that file's test entry.
This applies to type, definition and reference queries by coordinate or UTF-16 offset.
An offset batch uses the test entry if any requested offset is on a marked code line.
The checker preserves the original line endings and rereads any extra imports outside its validated snapshot before replying again.
Structural selectors still see the ordinary source.

Trait references lead to the named trait.
Method and associated type labels lead to their declaring trait’s member, even through inheritance.
Implementation and default function references lead to the function body.
See the [four targets in one implementation](../../.claude/skills/dx/references/commands/types.md).

The standalone compiler supports position queries for functions, ordinary locals, record fields and enum cases.
It preserves definition links for generic aliases and callbacks that disappear during specialization.
On an inherited call, the trait name leads to the requested trait and the method name leads to its declaring parent.
Implementation and default function references lead to the functions they name.
A method signature in a trait retains `Self` and its associated types.
The same method in an implementation shows the receiver and associated types with the method’s own generic parameters still open.
Type queries on written `_` annotations show the inferred type in private results, local bindings, lambdas, array literals and record or enum constructors.
Constructor arguments follow the written order even when a type alias reverses them.
An inferred enum owner has no definition link of its own.
The case name links to its declaration.
A shorthand record label and its local can occupy the same source range.
Definition queries on the shorthand select the field while later uses select the local binder.

After a rename, the [editor checks](../../tests/check-session.mjs) verify both the inferred parameter type and the definition selected by the call.

The [session tests](../../tests/check-session.mjs) compare resident type queries and diagnostics with a fresh compiler after moving a row, tightening a fixed bound and restoring an imported helper alias.

After a verified edit the [position checker](../../compiler/position.dx) can record one function when all requested offsets lie within its body.
This requires an independent entry, a plain function with a fixed result and a declaration spanning at most a quarter of the file.
Header queries, queries that cross bodies and reports of calls or bindings need the complete entry.
The [revision tests](../../compiler/revision.test.dx) exercise both orders and check retained snapshots after a second edit.
A later build or revision still requires a complete check.

Successful editor checks and position queries share checked bodies on the same snapshot.
The [pipeline tests](../../compiler/pipeline.test.dx) cover both request orders, failed checks and invalid exports that still permit symbol lookup.
Use `bench/type-query.sh --large --check --adapter ADAPTER.wasm` to time the check and the first cursor move separately.

The resident checker and in-memory compiler reuse checked function and test bodies across cursor moves.
The [symbol index](../../compiler/symbol.dx) records type and definition reports for the entry before specialization can erase written names.
The [position tests](../../compiler/position.test.dx) compare both query kinds at every offset of a generic alias fixture and check isolation across programs.
Use [the large position benchmark](../../bench/README.md) to separate initial checking from new and repeated cursor positions.

The [in-memory compiler](../../tools/in-memory.mjs) previews local renames on unsaved snapshots by position, offset or selector.
The same dX implementation serves the command and editor with dependencies from the original graph.
Each revision shares one checking pass for exports, tests and local binder resolution.
The [rename benchmark](../../bench/rename.dx) exercises different replacements on the same snapshot.
The [editor checks](../../tests/editor.mjs) compare output and diagnostics through dependency changes, invalid edits and recovery.

The [local rename command](../../compiler/rename.dx) previews changes to explicit local bindings and required parameters without writing files.
It rechecks the proposed source with the original dependencies and compares local binder offsets for both spellings after adjusting for every edit.
For a cached graph, the preview forks the parsed documents from the original revision even if the workspace has since loaded another entry.
The preview and structural patches share the incremental checker with a private history so a successful or rejected preview leaves the original snapshot available.
Both revisions still resolve the local bindings of every affected spelling.
[dx rename --edits](../../.claude/skills/dx/references/commands/types.md) returns the checked binding and reference spans in the original buffer.
The [command checks](../../tests/commands/rename-edits.sh) compare saved and unsaved requests, ambiguous selectors and capture diagnostics.
The [regressions](../../compiler/rename.test.dx) include type-correct capture in both directions, nested closures and shared field shorthand.

The [project reference search](../../.claude/skills/dx/references/commands/types.md#find-project-references) checks the same inventory as `dx check --all`.
It resolves written references to one exported dX function or one named parameter in each original caller graph.
A checked parameter can belong to a private or exported function, including a generic function.
The `parameterOf` field identifies that function and `definition` locates the parameter.
Only a plain parameter name can be used as an argument label.
A parameter report covers its declaration, body reads and checked labels without the leading colon.
It excludes positional arguments, omitted inputs and prose.
For a function, the report includes the declaration, separate exports and uses through import aliases.
Spans cover the unqualified name and exclude quoted labels, comments and unrelated declarations.
The caller graphs must agree on the spans for each shared file.
The compiler rechecks the inventory and source inputs before returning any matches.
A search requires no replacement and produces no review digest.

The [project rename](../../compiler/project-rename.dx) previews a function or parameter rename across the same sources.
A [parameter rename](../guide/inspection.md#rename-a-named-parameter) keeps the host name and updates labels independently of argument values.
It also changes the parameter name in `@param`, `@param-unit`, `@encode` and `@encode-ok` tags attached to the function.
Tags in fenced examples and matching words in descriptions stay unchanged.
A record shorthand can hide a read behind the field definition.
If that read would reach or stop reaching the selected declaration, expand the shorthand before renaming.
The compiler resolves both spellings before and after the proposed change in each affected entry's import graph.
Every entry sharing a file must agree on the set of changes to its ordinary source, including an empty set.
For a file with [marked examples](../../.claude/skills/dx/references/commands/tests.md#testing-source-examples), the compiler also checks it as a test entry.
Only that entry exposes the examples, so their imports stay local to the test graph.
The second pass must agree with the first on edits outside the examples.
It can add written uses inside the marked fences.
Start either project command on a marked call, including its import alias, to obtain the same report as from the declaration.
The reference report, review digest and edits use the original source, including comment prefixes and line endings.
An example that cannot be checked from its own entry blocks the preview even when another caller can import the file.
The original and proposed graphs use separate [scan caches](sessions.md#project-checks).
Both passes recheck declarations containing requested positions and compute fresh definition answers under their own imports.
The [project tests](../../compiler/project-rename.test.dx) cover same-type capture and a shared call that resolves to different functions under two import roots.
An incomplete graph, an edit outside the project or a changed input invalidates the whole preview.
The [terminal preview](../../.claude/skills/dx/references/commands/types.md#preview-an-exported-function-rename) records the digest of each edited source and flags automatic Wasm export name changes.
The [language server](../../plugins/vscode/README.md#rename-an-exported-function) returns versioned edits for the same spans.
A [named parameter](../../plugins/vscode/README.md#rename-a-named-parameter) uses the project preview even when the cursor is on a local read in the function body.
For a client without versioned edits, a rename starting on the local binding or a read can proceed only if the checked edits all belong to the requesting buffer.
An explicit host label stays unchanged even when the dX function named by the export changes.

The self-hosted `dx references` command finds symbols and labels in the entry file that share a name and definition.
The reported span of a named argument includes the colon.
The [position tests](../../compiler/position.test.dx) cover captures and the initializer of a shadowing local.
The editor and in-memory APIs accept a position or a selector that identifies one symbol.

The [type and definition commands](../../dx) accept `--select QUERY` to resolve atom matches in source order.
The compiler indexes the entry’s original written forms on demand and checks all hits against the same graph.
The [editor tests](../../tests/editor.mjs) exercise moved matches, dependency edits and whitespace in quoted selectors.

The [self-hosted checker](../../compiler/position.dx) resolves a batch of type or definition queries in one checking pass.
Use `--offsets N ...` with either command or the resident session.
The [in-memory API](../../tools/in-memory.mjs) accepts ordered offset arrays and keeps duplicate hits and misses.
[Position tests](../../compiler/position.test.dx) compare answers with separate queries for generic calls, shadowed bindings and symbols erased by lowering.

The [position checker](../../compiler/position.dx) resolves selector offsets directly in the original source.
Use `--offset N` with `type` or `definition` in the self-hosted launcher and checker session.
The [in-memory compiler](../../tools/in-memory.mjs) exposes the same queries on immutable snapshots.
The checker rejects offsets outside the source or inside a surrogate pair and accepts a cursor at the end.

## Applying reviewed renames

Only `dx rename --apply PLAN.json` and its stdin form `dx rename --apply -` write a [project rename](../guide/cli.md#apply-a-reviewed-rename).
A preview saved with v0.40.0 lacks `reviewSha256`.
Both review and apply reject a missing or malformed digest before scanning any caller.
[Generate and review a new preview](../guide/cli.md#apply-a-reviewed-rename) after upgrading.
The compiler reads the proposed function identity and replacement and finds the exported declaration in the checked caller graphs.
It rebuilds the entire preview from the saved workspace and accepts the exact JSON with or without its final line feed.
The `reviewSha256` digest binds the preview to the file inventory and the other source, dependency and metadata reads, including missing inputs.
This detects stale edits and does not authenticate the author.

The [read-only report](../../compiler/rename-review.dx) for `dx rename --review PLAN.json` uses the same check and receives no staging directory.
It displays the automatic Wasm export warning when applicable and one pair of lines for each changed line.
Locations use the first affected column of the original line, counting Unicode scalars from one.
The report escapes literal backslashes, terminal controls, Unicode line separators and directional formatting.
An invalid or stale plan produces no report on stdout.

For `--apply`, the [compiler](../../compiler/lookup.dx) sends only its own paths, source bytes and replacements to a private staging directory.
The [launcher](../../tools/rename-files.sh) prepares every replacement beside its target before moving any original.
It requires writable regular files with a single link and ordinary permission bits.
It rejects linked ancestors below the workspace, checks the original bytes and preserves the permission bits on each new file.
The compiler checks the remaining inputs and source inventory again before and after publication.

Each original moves into a private directory before an exclusive link installs the new file.
An error rolls these steps back in reverse order.
The [host checks](../../tests/commands/project-rename.sh) interrupt publication, add a caller and save a competing edit as rollback withdraws a replacement.
If a concurrent save or deletion prevents restoration, the command leaves the conflicting path alone and reports the recovery directory containing the original as `old`.

This is a sequence of filesystem operations.
Other readers can briefly see missing files or a partially updated project.
A crash or forced termination can leave adjacent `.dx-rename-*` directories for manual recovery.
Ownership, extended attributes and access control lists are outside the permission guarantee.

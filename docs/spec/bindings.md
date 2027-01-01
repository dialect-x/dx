# Binding snapshots, calls and flow analysis

[Specification](../../spec.md) · [Reader and developer tools](index.md#reader-and-developer-tools) · [Glossary](../glossary.md)

[`dx lint FILE`](https://github.com/dialect-x/pkg/blob/1b355beef9e670dfdec206e2613199f59b961fef37a57924f7d0c952ed1b1e86/incubator/tooling/analysis/README.md#finding-unread-names) checks explicit local names and parameters without executing the program.
For the default `unused-local` rule the launcher obtains a binding snapshot and stages a copy of the entry source.
The dX reader validates the source digest before reporting warnings against the original path.
With `--sexp`, [the report](https://github.com/dialect-x/pkg/blob/1b355beef9e670dfdec206e2613199f59b961fef37a57924f7d0c952ed1b1e86/incubator/tooling/analysis/README.md#finding-unread-names) includes the revision even when no warnings remain.
With `--deny-warnings`, a report containing warnings gives exit status 3 in either output format.
Scripts can [parse the unread-name report](https://github.com/dialect-x/pkg/blob/1b355beef9e670dfdec206e2613199f59b961fef37a57924f7d0c952ed1b1e86/incubator/tooling/analysis/README.md#reading-lint-reports) against caller-supplied source text.
The [installed checks](../../tests/release-loop.sh) cover shadowing, ignored names, a failed check and recovery.

Use [`dx lint --stdin-file FILE.dx`](../../.claude/skills/dx/references/commands/analysis.md#binding-snapshots) to check one buffer at its logical path.
It accepts the same rule selection and output flags as a single saved entry.
The launcher reads the buffer once and supplies those bytes to both the compiler and the snapshot reader.
For flow checks only file zero reads the buffer.
Dependencies still use their [project and standard library grants](../../support/flow-source.dx).
The entry may be new and its parent must exist inside the selected workspace.
A failed check writes no partial report and the launcher never writes the buffer to the entry path.

`dx lint PATH...` checks every listed entry in order, including repeated paths.
The launcher collapses `.` and `..` in source paths before following directory links and preserves the supplied spelling in reports.
For `--workspace` the filesystem follows each link before resolving the next component.
The resolved source directory must be inside that workspace.
When linting a directory, the launcher looks for the [nearest library](commands.md#finding-the-library-for-a-nested-entry) up to the directory being scanned.
An explicit `--workspace DIR` sets that boundary for every argument, including a single saved or unsaved file and the check of a proposed fix.
Without either grant a single file keeps its own directory as the root.
In a library, lint, binding and call reports use the [import name](commands.md#checking-a-file-as-a-library-module) of an eligible source module, just like the editor.
A public function named `get` or `select` can then coexist with the built-in form or operation.
Entries outside the source tree, standard imports and dependency aliases cannot acquire a local library name.
Lint keeps the toolchain's own standard modules under `std/` even when a directory scan starts there.
A project's own directory named `std` stays local.
For example, `dx lint --workspace . examples/shapes/src/server/adapter.dx` resolves `server/wasm` from the [source root](../../examples/shapes/lib.dx).

A nested module without a manifest can rely on a loose caller.
For example, `dx lint --workspace . examples/shared/csv-input.dx` resolves `shared/input` from the `examples` directory.
If a direct import is missing relative to the entry, the [resolver](../../compiler/loose-module.dx) checks ancestor directories inside the grant.
A visible regular `.dx` file in a candidate directory must load a complete import graph that includes the module, directly or transitively.
The resolver uses the entry's current buffer even when that file has never been saved.
A matching filename alone is insufficient.
Two different caller roots are ambiguous and prevent a preview.
Commands, tests and modules with a complete graph keep their own import roots and diagnostics.

At each directory argument, the [dX discovery command](../../tools/lint-files.dx) walks visible regular `.dx` files in depth-first order with siblings sorted by name.
It skips hidden entries, symbolic links, `_build` and `node_modules` within the tree.
The launcher reads NUL-terminated paths so whitespace and newlines cannot split an entry.
The launcher sends up to 16 paths at a time to the compiler shipped with the command.
The default rule requests binding facts and the flow rules request calls and bindings together.
The compiler rereads each entry and its imports before reusing parsed source.
It returns one [length-prefixed result](../../tools/compiler-frame.dx) for each path.
The launcher verifies that the group is complete before publishing any reports from it.
For a complete group of successful replies, one reader checks [the ordered inputs](https://github.com/dialect-x/pkg/blob/d52cf480523236fc244dd314b9123728e0dd528934a2b2f5242bc72d33f75c91/incubator/tooling/analysis/README.md#checking-saved-snapshots-together) before the launcher publishes its output.
Each snapshot still needs the matching source revision and the original display path.
If the reader fails, the launcher discards its output and checks the staged snapshots individually to recover each diagnostic.
A source error occupies one result and leaves the other entries eligible for checking.
A truncated group, extra result or compiler interruption fails the group.
Separate groups keep library entries, bundled standard modules and loose files in different compiler grants.
A group of loose flow checks shares only the entry directory.
A failed nested lookup takes the single-file path so the compiler can still resolve an enclosing caller.
An explicit compiler keeps the single-file queries.
See the [directory lint measurements](../../bench/queries.md#directory-lint) and [reader comparison](../../bench/queries.md#sharing-the-report-reader).

An empty directory contributes no reports.
If traversal fails, the launcher discards the partial listing for that directory and continues with subsequent arguments.
Put options before the first path.
Invalid command syntax gives status 2 before checking any file.
A failed source check writes a diagnostic to standard error and leaves subsequent entries eligible for checking.
Status 1 for a failed check takes precedence over status 3 for denied warnings.
With several paths or a directory, text summaries include the supplied path and [machine reports](https://github.com/dialect-x/pkg/blob/1b355beef9e670dfdec206e2613199f59b961fef37a57924f7d0c952ed1b1e86/incubator/tooling/analysis/README.md#checking-several-files) carry the path separately from compiler-relative names.
The [unread name script](../../support/unread.dx) checks report order and source revisions against its arguments before printing results.

Use [`dx lint --rule unit FILE` or `dx lint --rule encoding FILE`](../../support/README.md#running-the-flow-rules) for annotated calls.
The launcher checks the compiler entry name and grants the source directory and standard library separately.
For a library with `--workspace DIR`, the workspace supplies the source root.
The compiler spells a project path under `std/` as `./std/…` to keep it distinct from the bundled sources.
The reader recognizes that prefix, rejects parent components and verifies each referenced revision before tracing values.
The machine-readable output uses the [flow diagnostic format](https://github.com/dialect-x/pkg/blob/1b355beef9e670dfdec206e2613199f59b961fef37a57924f7d0c952ed1b1e86/incubator/tooling/analysis/README.md#reading-flow-diagnostics).
Use `--rule flow` to run both checks in order with one shared call index.
Use [`--rule all`](https://github.com/dialect-x/pkg/blob/1b355beef9e670dfdec206e2613199f59b961fef37a57924f7d0c952ed1b1e86/incubator/tooling/analysis/README.md#reading-combined-lint-reports) to check unread names against the same snapshot before printing the two flow groups.
The launcher emits one combined report per successful entry and suppresses partial results if annotation validation fails.
In the development command, add `--explain` to see the two declared tags behind a warning and the reasons for incomplete inputs.
Each line links to its source with a path, one-based line and Unicode scalar column.
Follow reads, forwarding calls and branches in order.
The [editor and terminal example](../../plugins/vscode/README.md#trace-units-and-repeated-encoding) numbers parameters from one.
The default and `--sexp` reports retain zero-based slots and UTF-16 offsets.
A repeated application of the same encoder lists its annotation once.
Use [`diagnostic/evidence`](https://github.com/dialect-x/pkg/blob/06ab39f734096d6f573568812ee2eff1eedc91aecd25910957abe53c4bb38615/incubator/tooling/analysis/README.md#checking-typed-annotations) with the same prepared snapshot to resolve a warning without changing the versioned wire report.
For navigation from a producer to its receiving call in a language client, enable [unit and encoding warnings](editor-reuse.md#unit-and-encoding-warnings).
Only warnings trigger status 3 with `--deny-warnings`.

The [unit checker](../../support/README.md#checking-unit-annotations) traces results through guarded and unguarded `match` and `if/let` branches.
With `--bindings`, a checked read of an outer `:as` on either pattern leads to the subject.
For `if/let`, the new binding is visible in the guard and the successful branch.
The [tests](../../support/flow-lint.test.dx) distinguish those reads from calls used only for selection and check nested arm spans, pattern shadowing and the exact traversal budget.
[Return summaries](../../support/vendor/analysis/call.test.dx) keep projections and bindings inside alternatives unknown.

Use [`dx bindings --origins FILE`](../../.claude/skills/dx/references/commands/analysis.md#binding-snapshots) to distinguish a direct local binding from a parameter or pattern.
The version 2 declaration row is `(bind ID NAME START END ORIGIN)`.
The [compiler](../../compiler/binding.dx) takes the origin from checked parameters, local bindings and match arms.
For example, a record field unpacked by `let` has origin `pattern`.
Both `dx bindings FILE` and `dx calls --bindings FILE` keep the version 1 rows.
The [analysis library](../../support/vendor/analysis/binding.dx) reads both versions and leaves the origin unknown for version 1.

Binding and call snapshots include checked source inside `compile` expressions and after an early exit.
For example, in `(let cost 2 (if (return 3) cost 4))` the written read still resolves to the inner `cost`.
Discarding the name could silently redirect that read to a shadowed declaration.
A reported call can have an argument that returns before the callee runs.

Use [`dx lint --preview-fix`](../../.claude/skills/dx/references/commands/analysis.md#binding-snapshots) on one file or one unsaved entry.
The [preview](../../support/vendor/analysis/lint.dx) applies eligible spans in source order against the checked revision.
When the preview matches the verified source byte for byte, the [binding query already checked it](../../bench/queries.md#unchanged-lint-previews).
For a changed proposal or an unavailable comparison, the launcher runs `dx check --stdin-file` at the original path before printing it.
No source is printed if the original or proposed file fails to check.
The preview requires the default `unused-local` rule and excludes report flags.
The [installed command tests](../../tests/release-loop.sh) compare a draft with the same saved source and run the result to check that an effect still happens once.

The [editor quick fix](editor-reuse.md#unread-names-in-editor-checks) requires the `let` origin, a direct initializer and no reads of this binding.
It replaces only the name so an initializer with effects still runs.

The resident checker shares a validated graph across binding, call and cursor queries when they use the same namespace.
An ordinary command check can reject an unqualified spelling that is valid for an imported library function.
Use `dx check --workspace . --as-module --stdio FILE.dx` to keep all requests in the module namespace.
For [loose callers](../../compiler/loose-module.dx) the checker resolves the caller again on the next request because a new file can change the import root without changing any previous input.
[Session tests](../../tests/check-session.mjs) compare answers with fresh processes across edits, broken dependencies and recovery.
Changing just a declaration comment refreshes the imported revision even when the file length stays the same.
The [query benchmark](../../bench/queries.md#analysis-snapshots) measures unchanged requests separately from startup.

The [analysis library](https://github.com/dialect-x/pkg/tree/main/incubator/tooling/analysis) follows possible values through both conditional arms, sequence tails and local binding bodies.
It keeps a shortest explanation for each producer and receiving slot.
The [unit checker](../../support/README.md#checking-unit-annotations) reports unknown alternatives and budget exhaustion independently while retaining known mismatches.

`dx calls --bindings FILE` captures calls and resolved local reads in one check.
The [unit checker](../../support/README.md#checking-unit-annotations) follows simple immutable initializers through shadowing and closure captures.
Each warning gives the read ranges in producer-to-consumer order.
Projections, mutable field loads and arithmetic remain unknown.

The [analysis library](https://github.com/dialect-x/pkg/tree/main/incubator/tooling/analysis) verifies all referenced source revisions and joins nested call results to parameter slots.
The [unit checker](../../support/README.md#checking-unit-annotations) uses leading documentation to compare result and parameter labels.
It reports unknown inputs separately and leaves the language’s type rules unchanged.

[`dx calls FILE`](../../.claude/skills/dx/references/commands/analysis.md#call-snapshots) reports checked calls, declaration identities and result spans in the entry file.
Supplied arguments retain source order and carry their formal slots.
Omitted slots have no caller span.
A call to a generated trait constructor, forwarding method or data getter keeps its written arguments and reports the callee as indirect.
These functions have no written dX declaration to reference.
The report omits calls inside the generated implementation and never asks a reader to parse JSON or CSV as dX.
A forwarding lambda can be checked at several types.
Each written read and each call still appears once, while separate pipeline stages retain their own result ranges.
The [analysis reader](https://github.com/dialect-x/pkg/blob/aefe1c133216483181e88410ac716fdaa49eeeb4a247d1bd483202126c7dd687/incubator/tooling/analysis/README.md#linking-nested-results-to-parameters) retains the result range of each `call/frequency` or `call/targets` expression.
Only arguments inside the annotated invocation can fill its slots.
The binding query stays independent of call extraction.

The [analysis package](https://github.com/dialect-x/pkg/tree/main/incubator/tooling/analysis) validates binding snapshots and reports unread names in source order.
Closure captures count as reads.
An unused name never justifies an automatic deletion of its initializer.

`dx bindings FILE` exposes explicit local declarations and resolved reads on demand before optimization.
The report includes the entry file revision and half-open UTF-16 spans.
Ordinary builds skip the snapshot entirely.

## Linting a Git working tree

Use `dx lint --changed` for saved changes in the current Git working tree.
With no paths it scans the current directory.
Pass a workspace and one or more paths to limit which files can produce reports while retaining their imports.

```sh
dx lint --workspace . --changed --list --explain app
dx lint --workspace . --changed --rule all --deny-warnings app
```

For example, a change to a result unit in a sibling library selects an unchanged caller under `app`.
An intermediate import can pass that dependency along to another caller.
Use `--list` to print the selected paths in discovery order or `--print0` to terminate each path with a NUL byte.
Both previews stop before checking function bodies.

Add `--explain` to either preview to see one reason per selected path on standard error.
For example, editing `clock/time.dx` can produce `app/delay.dx: input clock/time.dx`.
The entry keeps the spelling from the path list and the input is relative to the Git root.
If several inputs changed, the first match follows the compiler's input order.
A missing import or malformed source can prevent the compiler from loading the graph.
In that case the preview includes the path with `could not resolve inputs`.
Omit the preview option to see the full diagnostic or run the usual rules.
With a flow report, `--explain` [traces the data flow](#flow-analysis) instead.

The [Git comparison](../../dx) uses the same paths as [affected tests](tests.md#testing-a-git-working-tree).
It compares saved contents with `HEAD`, including staged, unstaged and untracked files.
Use `--changed --base REV` to compare with another commit.
Before the first commit, staged and untracked files count as new.
Git supplies both sides of a rename and skips ignored untracked files.
A clean tree or empty selection succeeds without printing any reports.
An invalid base or missing input path fails the request.

The compiler loads each entry under its current grant and compares its physical inputs with the changed paths.
For selection only, up to 64 project entries can share successfully parsed imports from the same standard library.
The same batch covers [possible loose callers](../../compiler/loose-module.dx).
Each resolver binds the imports again and each new batch reads the standard library afresh.
Selection reopens project sources for every entry, including sources in a project directory named `std`.
It can reuse decoded text from the preceding entry only after comparing [all the bytes](../../std/cli.dx) under the same directory grant.
A [same-length edit with its timestamp restored](../../tests/commands/lint.sh) can change the next entry's selection.
The inputs also include imported data, searched manifests and the library lock, including absent paths.
When a loose module needs a caller, selection also accounts for the missing local import and the complete callers that establish the import root.
If loading fails, the entry stays in the selection so the normal lint command can report the error.
A report still checks its own source revision.
There is no saved lint result to invalidate.

The [command tests](../../tests/commands/lint-changed.sh) compare selected reports with explicit inputs and exercise a deleted local dependency that changes which annotation applies.
See the [application and registry timings](../../bench/queries.md#lint-after-a-library-edit).
Use a matching compiler for `--changed`.
The option works with saved files and excludes `--stdin-file` and `--preview-fix`.

## Flow analysis

The [JSON timestamp walkthrough](../guide/cli.md#check-a-json-timestamp) exercises both rules with standard library functions.
The [unit fixtures](../../tests/fixtures/lint-time.dx) also check time zone offsets, reordered clock fields and host timeouts.
The checker reads the declarations without running any host function.

The [parameter fixture](../../tests/fixtures/lint-parameter.dx) passes a millisecond budget through a captured alias to a nanosecond constructor.
Run `./dx lint --rule unit --explain tests/fixtures/lint-parameter.dx` to inspect the two reads.
The [analysis package](https://github.com/dialect-x/pkg/blob/0b1c4131febd9ff833dd80555c581c2066fb8e599d639c6188c09eef36778019/incubator/tooling/analysis/README.md#checking-a-parameter-inside-its-own-function) joins a typed parameter to its exact checked binding in the entry file.
It can recover the unit without an incoming call to the function.
In that case the function's own annotations stay inactive until it supplies an argument to a parameter with a known unit.
The lambda's own `limit` has a different identity and remains unknown.

A warning points to the typed binder and starts its path with the first read.
A second use of the same parameter in one input keeps a shortest path.
Other inputs are checked independently.
The call table, wire version and default unread-name rule stay unchanged.

For [a URL component](../guide/cli.md#encode-a-url-component-once), the encoding label on `url/encode-component` applies to its successful result.
The [analysis package](https://github.com/dialect-x/pkg/blob/efbb02df1b15577dd8a312f33b90e9db2a08174d9e61a26fb3a5c8a35fac14b5/incubator/tooling/analysis/README.md#checking-typed-annotations) follows one `Ok` extraction per path.
This covers `try/result`, including in pipelines, and checked bindings in `match` and `if/let`.
The shared diagnostic format records the implicit `Ok` branch of `try/result` as an `arm`.
The reader locates that branch in the verified source and rejects paths through the error mapper.

For an explicit pattern the checker uses the binding ID to follow only reads of the entire successful payload.
The [URL fixture](../../tests/fixtures/lint-url.dx) shadows the original parameter in one arm and checks the fallback independently.
The terminal and editor show both the pattern and read.
A version 1 report keeps the `read` span and binding ID so an existing reader can follow the path.
The collected `ReadOk` step also carries the pattern location before serialization.
[The regression tests](../../support/vendor/analysis/encoding.test.dx) distinguish an intact result from a payload after a branch and a shared alias.

The [analysis library](../../support/vendor/analysis/call.dx) stops treating a helper as a forwarding function when `raise`, `try/option` or `try/result` can return before its last expression.
The [call tests](../../support/vendor/analysis/call.test.dx) distinguish a return inside a nested lambda from one in the helper and cover a bare propagation stage in a pipeline.

The [analysis library](https://github.com/dialect-x/pkg/blob/1b355beef9e670dfdec206e2613199f59b961fef37a57924f7d0c952ed1b1e86/incubator/tooling/analysis/README.md#linking-nested-results-to-parameters) traces results through `try` and each exception handler.
The [call tests](../../support/vendor/analysis/call.test.dx) check scope, early exits, diagnostic spans and a limited traversal budget.

The [flow checker](../../support/README.md#running-the-flow-rules) accepts explicit `NAME=PATH` mappings under a single granted directory.
It validates the command-line mappings before reading files and checks source digests under their original snapshot names.

The flow checker follows immutable local callback aliases through their checked bindings.
Each rule summarizes a lambda once and uses the supplied arguments of each invocation independently.
Explanations distinguish the original lambda definition from the call site.

The flow checker traces unchanged arguments through immediately applied lambdas in `apply` and pipelines.
Every result path must reach the same checked parameter binding.
Explanations retain both the invocation range and the original lambda range.

The [flow checker](https://github.com/dialect-x/pkg/blob/1b355beef9e670dfdec206e2613199f59b961fef37a57924f7d0c952ed1b1e86/incubator/tooling/analysis/README.md#linking-nested-results-to-parameters) resolves chains of direct helpers that return one parameter unchanged.
Each rule builds its own return slots so explicit annotations stop only the corresponding rule.
Recursive dependencies, ambiguous return paths and omitted forwarded arguments leave the enclosing helper unresolved.

The [call reader](../../support/vendor/analysis/call.dx) reconstructs intermediate pipeline results from the entry source.
Flow searches and diagnostic checks distinguish results by both UTF-16 offsets because consecutive stages can share their start.

[Checked return summaries](https://github.com/dialect-x/pkg/blob/1b355beef9e670dfdec206e2613199f59b961fef37a57924f7d0c952ed1b1e86/incubator/tooling/analysis/README.md#linking-nested-results-to-parameters) and argument tracing now share the selection of result expressions in local bindings, conditionals, sequences and matches.
The [summary tests](../../support/vendor/analysis/call.test.dx) require every arm and explicit return to lead to the same parameter binding.

[Conditional return summaries](https://github.com/dialect-x/pkg/blob/1b355beef9e670dfdec206e2613199f59b961fef37a57924f7d0c952ed1b1e86/incubator/tooling/analysis/README.md#linking-nested-results-to-parameters) follow both arms to the same parameter through checked immutable aliases.
Each shared initializer is expanded once per summary.
The [flow tests](../../support/flow-lint.test.dx) exercise both rules on repeated calls with reordered arguments and leave different parameters or constants unknown.

[Return summaries](https://github.com/dialect-x/pkg/blob/1b355beef9e670dfdec206e2613199f59b961fef37a57924f7d0c952ed1b1e86/incubator/tooling/analysis/README.md#linking-nested-results-to-parameters) now follow checked immutable aliases in the entry file with `dx calls --bindings`.
A shadowing local resolves to its own initializer and the resulting parameter slot applies separately at each invocation.
A `return` inside a guard or initializer contributes its operand even when the binding goes unused.
The analysis checks these operands alongside the ordinary result and follows neither path if they disagree.
An implicit result from `raise`, `try/option` or `try/result` prevents a summary even in a pipeline.
A nested lambda has its own return destination.
A protected expression and each handler can forward a result.
A direct `throw`, `rethrow` or `trap` contributes no result.
A summary requires at least one completing path and the same parameter on every completing path.

The [flow diagnostic reader](https://github.com/dialect-x/pkg/blob/1b355beef9e670dfdec206e2613199f59b961fef37a57924f7d0c952ed1b1e86/incubator/tooling/analysis/README.md#reading-flow-diagnostics) checks source revisions and reconstructs ordered paths from `check-flow --sexp`.
Warnings, incomplete alternatives and budget exhaustion remain distinguishable in the same report.

The [flow rules](https://github.com/dialect-x/pkg/blob/1b355beef9e670dfdec206e2613199f59b961fef37a57924f7d0c952ed1b1e86/incubator/tooling/analysis/README.md#checking-typed-annotations) share a call index and validate each referenced declaration once.
The [command](../../support/check-flow.dx) checks both unit mismatches and repeated encoding with separate visit budgets.
A matching decoder stops the encoding trace while a different codec leaves it incomplete.
The [snapshot benchmark](../../bench/queries.md#flow-rules) compares both rules together with two independent runs.

`dx calls` now resolves chains of immutable aliases to a named function or native reference by binder identity.
A parameter or a conditional choice remains indirect even if it shadows a known alias.

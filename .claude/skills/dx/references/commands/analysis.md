# Resident analysis, call graphs and binding snapshots

[Documentation](../../../../../docs/index.md) · [Commands and scripts](../commands.md) · [Glossary](../../../../../docs/glossary.md)

Send `bindings`, `bindings --origins`, `calls` or `calls --bindings` to the self-hosted `./dx check --stdio FILE` session.
Read one JSON reply per line and check `ok` before parsing the S-expression string in `bindings` or `calls`.
Both call requests use the `calls` field.
For example, send `calls --bindings` when a rule needs both reports from the same revision.
Separate requests can observe different edits.
Successful replies share the session cache with cursor queries in the same namespace.
For a library module that exports a built-in spelling such as `get`, use `./dx check --workspace . --as-module --stdio FILE.dx` so ordinary checks and cursor queries see the same import name as the analysis.
Every request validates inputs including imported comments.
On failure the reply contains only `ok` and `diagnostic`.
Correct the input and retry in the same session.

## Call snapshots

Run `./dx calls FILE` with the self-hosted compiler to inspect checked calls in entry functions and tests.
The command checks the entire graph without running the program.
It produces one `(calls 1 ROW ...)` expression on success and no partial snapshot on error.
Use `./dx calls --bindings FILE` to append a [binding snapshot](#binding-snapshots) as the final row in the same expression.
Both reports share a checked graph and an entry revision.
Prefer this single check when tracing a result through immutable locals.
Build `(call/index facts)` once and pass it to `call/origins` to group producers by receiving argument.
Check `unknown` and `exhausted` even when the group contains a known producer.
One branch can yield a complete explanation while another remains unresolved.
Test the exact visit limit and one visit below it when changing traversal order.
For a rule that follows identity helpers, use `call/returned-slots` with the rule’s own inclusion predicate and pass the map to `call/origins` through `:returns`.
Test that a result annotation in an inner helper stops only the rule it describes.
For inline lambdas and local callbacks, include `dx calls --bindings` so each return path can be checked against the parameter token.
When testing an early `return`, place it in a guard or unused initializer and vary which parameter it returns.
Check that `(sink (return x))` never treats `x` as a supplied value that reaches the sink.
The flow checker’s `--explain` output points to the written lambda and locates the invocation of a local callback.
When testing shadowing, include calls before, inside and after the nested scope.
For `match`, use the `Arm` span to display the selected path and trace only the body.
Use a fixture with distinct calls in the scrutinee, guard and result to catch accidental edges.
A checked read of an outer `:as` can forward the whole scrutinee through the arm.
Pair a positive `(:as (:or ...) name)` case with a disjunction that binds the same name to the whole value in one alternative and a payload in another.

- `(file ID PATH REVISION)` identifies the entry as file zero and lists each additional file that defines a direct target.
  Paths are relative to the compiler input roots and revisions are `sha256:` followed by the digest of the UTF-8 source text.
- `(decl ID FILE START END NAME-START NAME-END)` points to the defining form and the name within it.
  Use the form range to associate leading documentation with a declaration and the name range for navigation.
- `(call ID START END TARGET INPUT ...)` gives each result its own identity and records the range of the invocation.
  A `(direct DECL)` target refers to a resolved declaration, including a chain of immutable aliases for one function or native reference.
  An `(indirect START END)` target locates a callee expression whose declaration is unknown to this query.
  This includes calls to generated trait functions and JSON or CSV getters with no written dX declaration.
  The report skips calls inside generated trait functions.
- `(arg SLOT START END)` records a supplied value in written order and identifies its zero-based parameter slot.
  `(omitted SLOT)` follows the supplied arguments for each defaulted or absent parameter.

For example, if `wait` takes `id`, `delay` and an optional `limit`, the inputs for `(wait :delay (clock) :id 3)` have slots 1, 0 and 2 in that order.
The first range covers `(clock)`, the second covers `3` and the last input is `(omitted 2)`.
A second call to `wait` shares the declaration ID and gets its own result ID.

All spans are half-open UTF-16 offsets starting at zero.
File, declaration and call IDs occupy independent spaces within one snapshot.
Call row order does not indicate execution order.
Intermediate pipeline calls span the original input through the end of the corresponding stage.
The last stage spans the whole pipeline.
For `(|> value make (apply arg))`, the indirect callee spans `value make` and the first argument spans `arg`.
A bare `apply` stage has no supplied arguments.
Use the complete range or call ID to distinguish results sharing a start offset.
An inline lambda stage reports the entire lambda as an indirect callee and the preceding result as its sole argument.
Query the `lambda` keyword with `dx type` for the checked function signature and the `|>` operator for the pipeline result.
The query covers checked function invocations before optimization, including nested closures.
Primitive operations, trait dispatch and expressions interrupted before invocation are outside this report.
Recheck after edits and verify every referenced revision before joining results to other data.
When the report names files relative to different roots, pass explicit `NAME=PATH` arguments to `support/check-flow.dx` under one directory grant.
For example, `check-flow.dx=support/check-flow.dx` maps the entry while `std/text.dx` needs no mapping.
Use [`call/try-parse`](https://github.com/dialect-x/pkg/blob/1b355beef9e670dfdec206e2613199f59b961fef37a57924f7d0c952ed1b1e86/incubator/tooling/analysis/README.md#linking-nested-results-to-parameters) for these checks and [`support/check-flow.dx`](../../../../../support/README.md#running-the-flow-rules) to check unit labels and repeated encoding on one snapshot.
Pass `--sexp` to the checker and pipe its output to `./dx select --forms '(form warning unit-mismatch)' -` to extract warnings or use [the typed reader](https://github.com/dialect-x/pkg/blob/1b355beef9e670dfdec206e2613199f59b961fef37a57924f7d0c952ed1b1e86/incubator/tooling/analysis/README.md#reading-flow-diagnostics) to verify revisions before displaying paths.

## Binding snapshots

Run `./dx lint FILE` for [unread names](https://github.com/dialect-x/pkg/blob/1b355beef9e670dfdec206e2613199f59b961fef37a57924f7d0c952ed1b1e86/incubator/tooling/analysis/README.md#finding-unread-names) without running the program.
For [multiple files](https://github.com/dialect-x/pkg/blob/1b355beef9e670dfdec206e2613199f59b961fef37a57924f7d0c952ed1b1e86/incubator/tooling/analysis/README.md#checking-several-files), put flags first and read one `(source "PATH" REPORT)` per successful file with `--sexp`.
Pass a directory to check visible `.dx` files recursively, for example `./dx lint --workspace . --rule flow support/vendor/analysis`.
Check the exit status because a failed file does not stop later checks.
Use `./dx lint --sexp FILE` to read the rule ID, severity, source revision and ranges in one versioned report.
Warnings show half-open UTF-16 ranges on standard output and leave the exit status at zero by default.
Pass `--deny-warnings` to exit with status 3 after printing a report with warnings.
An unread name can still have an initializer with effects.

Run `./dx lint --rule unit FILE` or `./dx lint --rule encoding FILE` for [annotated calls](../../../../../support/README.md#running-the-flow-rules).
Use `./dx lint --rule flow --explain FILE` to run both and explain incomplete inputs.
Follow the printed locations back to the source and receiving tags before deciding which conversion or label to change.
For an [encoder that can fail](../../../../../docs/guide/cli.md#encode-a-url-component-once), follow the `Ok` pattern and read through `match` or `if/let`.
An error payload or an intact result does not establish that the successful value reached the second encoder.
In the development command, a [declared parameter unit](../../../../../docs/spec/bindings.md#flow-analysis) follows reads inside the same function, including captures.
For a warning at a typed binder, follow the first read to find the use that reaches the call.
The development command and the editor number parameters from one in explanations.
Use the default or `--sexp` report for zero-based slots and UTF-16 offsets.
Use `./dx lint --rule all FILE` to report unread names first and run both flow rules on the same snapshot.
For a workspace library use `./dx lint --workspace DIR --rule unit --sexp FILE`.
When the file is nested below the source root, include its [enclosing manifest](../../../../../docs/spec/commands.md#finding-the-library-for-a-nested-entry) in the workspace.
For example, use `./dx lint --workspace . examples/shapes/src/server/adapter.dx` or check the directory with `./dx lint examples/shapes`.
For a loose module such as `examples/shared/csv-input.dx`, include the directory of a [caller](../../../../../docs/spec/bindings.md) that imports it.
Use `./dx lint --workspace . examples` in the checkout to include dependencies such as `support/vendor/frame`.
Check the unknown and exhausted counts before treating an empty warning list as complete analysis.

In a Git checkout, preview the [affected entries](../../../../../docs/spec/bindings.md#linting-a-git-working-tree) with `./dx lint --workspace . --changed --list examples`.
Use `--print0` in place of `--list` to preserve embedded newlines in a script.
Add `--explain` to either preview to see the first changed input for each entry on standard error.
If an entry says `could not resolve inputs`, run the check to see the load error.
Run `./dx lint --workspace . --changed --rule all --deny-warnings examples` to check those files.
Include the import root in the workspace even when you want reports only for a subdirectory.
Use `--changed --base main` on a topic branch to include committed changes since the chosen base.

To lint an unsaved edit, pass one `.dx` path after `--stdin-file`.
The parent directory must exist.
The file can be new.

```sh
printf '%s\n' '(fn add-one [(value i32/T) (extra i32/T)] i32/T (+ value 1))' |
  ./dx lint --stdin-file count.dx
```

The report names `extra` and leaves `count.dx` untouched.
Use `--workspace DIR --rule all --sexp --stdin-file PATH.dx` to check a buffer against the project's saved imports.
The entry digest and warning ranges describe the standard input.

Use `./dx lint --preview-fix FILE.dx` to print a checked copy that replaces unread direct `let` and `let/*` names with `_`.
For an unsaved entry, use `./dx lint --preview-fix --stdin-file FILE.dx`.
The preview preserves type annotations, initializer effects, parameter labels and names in patterns.
It keeps the file on disk unchanged and prints the original source if there are no eligible names.
Use a single file and omit reporting options.
For example, this prints `(fn answer [] i32/T (let _ 1 42))`.

```sh
printf '%s\n' '(fn answer [] i32/T (let spare 1 42))' |
  ./dx lint --preview-fix --stdin-file answer.dx
```

Run `./dx bindings FILE` to check the graph and inspect explicit local names in the entry file without executing it.
The self-hosted compiler returns one S-expression and writes no snapshot if checking fails.
For example, the expression `(fn f [(x i32/T)] i32/T x)` produces a declaration row `(bind 0 "x" 8 9)` and a use row `(read 0 24 25)`.

The envelope is `(bindings 1 (file PATH "sha256:HEX") ROW ...)`.
The path is relative to the compiler input root and the digest covers the UTF-8 entry text, including line endings.
Recheck when dependencies change even if the entry digest stays the same.
Join rows by snapshot-local integer ID and use zero-based half-open UTF-16 spans for display.
Traversal order carries no execution or source ordering guarantee.

For the checked declaration kind, use `./dx bindings --origins FILE`.
Version 2 appends `parameter`, `let` or `pattern` to each declaration row, as in `(bind 0 "x" 8 9 parameter)`.
Read rows keep the same shape.
A destructuring pattern in a `let` can bind several names and a constructor can itself be named `let`.
Use the [analysis package](https://github.com/dialect-x/pkg/blob/5962a342d75c6753fccb657fe3ab82525169698a5266796792254ff2d67fbb83/incubator/tooling/analysis/README.md#reusing-a-snapshot) to find unread direct bindings whose names can become `_`.
Keep the initializer and check the edit before applying it.

The report covers explicit function and lambda parameters, let bindings and patterns in checked function and test bodies.
Both snapshots include checked source inside `compile` expressions and operands that an early return skips.
Record shorthand such as `{:count}` includes the colon in the local span.
A disjunction uses the first alternative's binders.
Generated temporaries, imports and erased compile-time aliases are outside this view.
A missing read does not prove that evaluating the initializer has no effects.
Use the [analysis package](https://github.com/dialect-x/pkg/tree/main/incubator/tooling/analysis) to validate a snapshot and report unread names in source order.

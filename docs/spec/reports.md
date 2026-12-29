# Inspecting inferred effects

[Specification](../../spec.md) · [Typed effects](index.md#typed-effects) · [Glossary](../glossary.md)

Run `dx effects FILE NAME [NAME ...]` to trace several functions in one checked graph.
Use `dx effects FILE --select '(form export/fn)'` to inspect public functions in source order without naming them individually.
Both `argument/parse` and `argument/help` now have checked host-independent bounds, including their stored conversion and formatting callbacks.
The [command guide](../../.claude/skills/dx/references/commands/grants.md#querying-host-access) shows how to filter the named reports with `dx select`.

[`dx effects`](../../.claude/skills/dx/references/commands/grants.md#querying-host-access) identifies callbacks from standard result parameters with `(case "Ok")` or `(case "Err")`.
Each case keeps a shortest call path even when both bind the same effect row.
For a visible immutable result field, the report includes the field path before the case.
Direct parameters accept `(call task Ok)` or `(call task Err)` in the function bound and in a returned callback bound.
A helper can grant both cases with `(call (get box task))` or only the error callback with `(call (get box task) Err)`.
Returned callbacks can use the same grants through nested immutable fields and consecutive standard options.
An omitted optional field or a `None` layer contributes no callback calls.
The checker infers the field path for a direct return or a lambda forwarding its arguments to the field.
For example, `dx type` displays the latter dependency as `(row (get 0 task) Err)` when `box` is the first parameter.

A [method effect](row-polymorphism.md#static-method-effects) appears as `(method/ref "Trait" "method" "T" (path ...))` in the open function’s report.
For a generic method, a `(types "i32/T" "text/T")` group before the path lists the resolved arguments in declaration order.
Each distinct argument list has its own shortest path, even when two calls have the same receiver.
The receiver name follows the current binder through generic calls.
Without a written method dependency, a call on an unknown receiver stays `unresolved` even if all method types are known.
For an unresolved generic method on a type parameter, the reason identifies the specialization, receiver and declaring trait.
Calls with different type arguments or receivers remain distinct even on the same path.
A concrete report follows the chosen implementation and retains a shortest path to each host import.

A resident report can reuse standard function bodies from the [validated revision](revisions.md).
Each root still traces its own calls with the current callback arguments.
The [revision tests](../../compiler/revision.test.dx) follow a helper across a same-width caller edit, a changed body, an invalid callback contract and recovery.

Structural effect queries reuse the entry document and the checked graph.
The [pipeline tests](../../compiler/pipeline.test.dx) cover generic functions, private declarations, nested namespaces and empty selections.
The [session tests](../../tests/check-session.mjs) compare a selector with an explicit batch and move a matching call between functions.

The server’s effect report now resolves argument conversion and default rendering.
Checking the stored callbacks leaves the server Wasm unchanged and rejects replacements that perform host I/O.

Multiple effect queries share checked function bodies and keep separate paths for each report.
For a local timing comparison, run `dx effects std/iter.dx next fold find any all map filter take` and compare with eight separate calls using the same compiler.
The session tests check repeated names, missing names and edits in an imported namespace.

The [effect report tests](../../compiler/program.test.dx) check separate shortest paths for result cases and distinguish case tags from record field names.
The [generated checks](../../verify/result-rows.md#mixed-result-inputs) compare abstract callback reports with concrete host calls, including delayed calls and mixed fixed and named bounds.

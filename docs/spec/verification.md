# Effect verifier, models and mutations

[Specification](../../spec.md) · [Testing and verification](index.md#testing-and-verification) · [Glossary](../glossary.md)

The [dX model table](../../verify/model.dx) selects effect generators and declares expected diagnostics, support files and compiler edits.
The [selector](../../verify/effect-select.dx) checks every registered edit even when a focused run loads a single generator.

The [inspection plan](../../verify/effect-program.dx) groups adjacent queries about the same source in an [internal batch session](../../compiler/lookup.dx).
The compiler checks one snapshot, preserves each individual reply and validates imports again on the next request.

All [effect models](../../verify/effects.md#select-models) generate programs and predictions in dX.
The [result failure models](../../verify/result-failure.dx) also select the [discarded callback](../../verify/result-failure.test.dx) that detects reuse across different error types.
The host uses the original predictions for every compiler mutation.

The [standalone verifier](../../verify/effect.sh) sends generated programs directly to the compiler for inspection and module emission.
The [batch tests](../../tests/build-session.mjs) cover virtual entries, disk builds and changed imports.

The [selector](../../verify/effect-select.dx) builds one driver that imports the selected generators.
The [writer](../../verify/writer.dx) completes each prediction before the driver saves the cases for replay.

The [command runner](../../tests/commands.mjs) runs `verify/effect.sh` for `effect-model` by default.
With `--mutate` it runs the mutation suite once with its own baseline checks.
For focused mutations without Node, run `verify/effect.sh --model callbacks --mutate` or select other [checker and ordinary replay models](../../verify/mutations.md#run-mutation-checks).
The [standalone driver](../../verify/effect-mutation.dx) checks each earlier reply before accepting the first counterexample.
The [runner](../../verify/effect-mutation.sh) builds each distinct edit once from a private compiler snapshot and uses a fresh compiler process to emit each witness.
Use `tests/commands.sh --mutate effect-model` for that group alone or add `--mutate` to [bootstrap](../../tests/bootstrap.mjs) with `--native` or `--commands-only`.
Each [worker](../../verify/effects.md#parallel-workers-and-compiler-sessions) starts a fresh Wasmtime compiler session per model.
The verifier groups inspections, execution and the bound check for one case before moving to the next.
Requests supply the entry source in memory and the compiler rechecks imports before reusing a reply.
Only internal batch sessions accept `inspect-source JSON` followed by one or more inspections, each prefixed with a tab.
The compiler validates the entire list before running `check`, `module`, `effects NAME` and `type LINE COLUMN` queries in order.
One line holds the individual JSON replies separated by tabs.
An unbounded module request can share the same checked source as the preceding inspection.
Only entries named when starting a batch can replace the current entry.
The [session tests](../../tests/build-session.mjs) cover a denied switch, a changed import and a return to the original file.
The verifier compares observed host calls and results with each model’s independent predictions.
The [additional comparisons](../../verify/effects.md#compare-compiler-revisions) require identical replies and emitted modules when disabling row substitution or forcing shape collisions.
Use `verify/effect.sh --mutate --jobs 1` to run both the model checks and compiler builds serially.

## Callback verification

The [callback model](../../verify/recursion.md#recursive-helpers) checks the standalone compiler on 784 two-helper programs in each of two encodings, using callbacks and static trait methods.
Two more trait cases revisit the same helper with nested arrays whose outer constructors coincide.
Each graph must give the model’s exact path to the host or an empty report when its root has no bound.
Another 2,048 programs vary the written order of named arguments independently of their destinations on recursive calls.
The model checks the exact path in the report and the bound diagnostic, including revisits with swapped callbacks.
A further 144 programs compare explicit option constructors with supplied and omitted callback arguments for both ordinary functions and native references.
They check the reports and caller verdicts with and without callback declarations on the forwarding helpers.
The record model compares 144 field selections with the return values and host calls of the emitted modules.

The projections model checks 256 programs with a helper that declares one or two callback field dependencies.
Its caller must account for the selected field’s actual host access even if the helper’s own bound has already passed.
The paths model adds 128 programs where the same leaf belongs to two parent records and the second call can swap the parents.
Two more models check 256 conditional constructors each with `if` and guarded `match`.
Each module runs with both values of the flag so a missing target in either branch is observable.
The tags model adds 192 programs with different cases, including a repeated case in a guarded match.
It compares the result and host calls of all 512 executions with the selected payload.
Another 128 programs compare direct callback patterns with field reads through whole records.
Each runs with both inputs to check guard and body calls against the emitted Wasm.
The partial model checks 16 more programs where a helper receives a known argument before an alternative adds an unknown source.
The checker must revisit the helper even when the known part of the argument stays the same.
Another 128 programs exercise recursive forwarding of record arguments through concrete and generic helpers and compare both visits with executable Wasm.

The contracts model checks 48 combinations of callback producers, call syntax and whether the callee invokes the callback.
The aliases model checks 64 programs where two names for one declaration require host independence in different argument slots.
The higher model checks 48 combinations of constrained and ordinary helpers, captured calls, call syntax and callback producers.
The permissions model checks 108 named callback bounds against direct and captured choices with two independent host counters.
The native model checks 144 typed reference choices under empty and named bounds.
The optionalBounds model checks 192 combinations of presence, invocation, call syntax and callback permissions.
The selection model checks 144 helper choices and executes both outcomes of each choice.
The eager model compares evaluation and invocation counts in 144 programs with ordinary closures or native function references.

The producers and nativeProducers models each check 144 declared callback results and count construction and invocation separately.
The optionalProducers model checks 144 programs that match, forward or discard an optional callback result.
The fieldBounds model checks 144 constructions and updates with direct reads, destructuring or discarded records.
The optionalFields model checks 288 combinations of field presence, construction, replacement and invocation.

The fieldWrites model checks 168 assignments through direct and aliased receivers with reads, destructuring or discarded writes.
The payloadBounds model checks 224 direct and applied enum constructors with either payload position carrying the callback.
The constructorAliases model checks 96 direct and applied calls through concrete and generic constructor aliases.
Use `verify/effect.sh --model constructorAliases --mutate` to check the original programs and execute the modified compiler’s counterexample.
The returns model compares 48 programs that call returned functions directly or through another helper.
One additional program passes the same callback between exports inside dX and via the host.

The factory model compares 40 reports and bound checks with the results and host calls of the unbounded modules.
Another 64 programs put a wrapper around the factory and exercise both levels against executable Wasm.
Another 128 programs swap nested records and 80 replace a mutable link through an alias before invoking or discarding a callback.
The enum model compares 128 pairs of calls that vary case selection, callback representation, guard placement and record wrapping.
Run `verify/effect.sh --mutate` to catch a missing report entry and replay each unsound checker change against a Wasm host.

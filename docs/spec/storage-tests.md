# Storage and collection models

[Specification](../../spec.md) · [Testing and verification](index.md#testing-and-verification) · [Glossary](../glossary.md)

The [storage verifier](../../verify/storage.dx) generates 920 pairs of inline and aliased callback contracts in dX.
Its [tests](../../verify/storage.test.dx) distinguish rejected storage from a host call that actually executes.

The [storage setup generator](../../verify/pattern.dx) predicts host calls for 210 programs that store callbacks in fields and enum payloads.
The [tests](../../verify/pattern.test.dx) keep the callback contract when the verifier removes the root bound for replay.

The [task pattern generator](../../verify/task-pattern.dx) predicts callback choices, diagnostics and execution for 1,606 programs.
Its [tests](../../verify/task-pattern.test.dx) check both task orders and distinguish a discarded callback from a call during setup.

The [dX pattern generator](../../verify/pattern.dx) predicts setup calls and early returns in 1,024 programs with match guards.
Its [tests](../../verify/pattern.test.dx) check host calls during setup, rejection and invocation separately.

The [record generator](../../verify/record-call.dx) reads the selected collision and alternative fixtures through a shared [text buffer](../../verify/writer.dx).
Its [tests](../../verify/record-call.test.dx) distinguish a partial callback from a known local callback even when neither concrete input reads from the host.

The [record models](../../verify/record-call.dx) check when an assignment changes a callback seen through a field.
The [selection models](../../verify/delivery.dx) distinguish evaluating an operand from invoking the callback it returns.

The [callback models](../../verify/callback-result.dx) cover guarded record choices and repeated payload tags.
Their [tests](../../verify/callback-result.test.dx) check which input first reaches a host call, including the third branch of a match.

The [returned field models](../../verify/field-result.dx) compare inferred and declared callback types, effects, diagnostics and emitted bytes.
Their [tests](../../verify/field-result.test.dx) distinguish a missing case grant from a host read on the selected arm.

The [projection models](../../verify/projection.dx) check eager reads in both field initializers and delayed calls through immutable array slots.
Each of the 64 inferred and explicitly granted pairs must emit identical Wasm.

The [dX projection models](../../verify/projection.dx) check 256 single-field calls and 128 pairs of calls through nested records.
The [tests](../../verify/projection.test.dx) distinguish the first visit from the second after a swap and require the helper report to name only the field it invokes.

The [inferredFields model](../../verify/records.md#inferred-and-delayed-fields) compares inferred and written dependencies through record fields.
The live session test switches the selected field in an imported helper and compares both forms with fresh queries.

The [delayedFields model](../../verify/records.md#inferred-and-delayed-fields) checks returned closure contracts for both cases of a result field.
It compares the caller’s reported effects with executed imports for closures and native references.
Live checker tests move a returned grant between sibling fields while leaving the implementation pure.

The [caseCalls model](../../verify/result-rows.md#calls-and-dependencies-by-case) compares direct case grants with named rows for immediate calls and returned closures.
A grant overlaps any other permission for the same payload, including the whole parameter.

The [resultFieldCases model](../../verify/records.md#result-fields-and-diagnostic-paths) checks each grant separately and both orders of complementary grants.
The [compiler tests](../../compiler/program.test.dx) reject overlapping permissions and wrong-case calls through forwarding helpers.

The [resultFieldPaths model](../../verify/records.md#result-fields-and-diagnostic-paths) checks result callbacks reached through nested record fields.
The [session tests](../../tests/check-session.mjs) change a field’s visibility and mutability without changing the caller.

The [storageSetup model](../../verify/storage.md#effects-during-storage) compares inferred imports with host traces for immediate setup and delayed invocation.
The [compiler tests](../../compiler/program.test.dx) also reject forbidden callback bodies in discarded writes through implicit options and local enum constructors.

The [result storage models](../../verify/storage.md#result-fields-writes-and-payloads) check imported fields and enum payloads with fixed callback permissions in one result case.
They cover mutable aliases, discarded writes and error propagation through field reads and patterns.

## Collections

The [list callback models](../../verify/list-callback.dx) track argument order when a list or pair stores a delayed callback.
[Tests](../../verify/list-callback.test.dx) cover discarded lists, repeated calls and reordered arguments.

The [iterator models](../../verify/iterator-pull.dx) predict the host calls of 480 programs with two independently consumed iterators.
Their [tests](../../verify/iterator-pull.test.dx) cover setup, interleaving, exhaustion and the order of arguments passed to saved callbacks.

The [list callback models](../../verify/list-callback.dx) predict the host arguments of 703 programs over 916 executions.
Their [tests](../../verify/list-callback.test.dx) cover repeated calls, short-circuiting predicates and setup before an empty slice.

The `arrayClosures` model checks 180 returned closures against 360 Wasm executions.
It compares construction and invocation reports, inferred rows and execution through direct calls and higher-order helpers.

The `repeatedCallbacks` model checks 156 programs against 312 Wasm executions.
Compiler tests cover billion-element bounds without allocating runtime arrays and session tests change lengths in a dependency.

The `immutableCallbacks` model checks 432 programs against 864 Wasm executions.
The resident compiler also refreshes its report when a dependency reorders callbacks without changing its signature.

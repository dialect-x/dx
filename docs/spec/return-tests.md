# Models for returned callbacks

[Specification](../../spec.md) · [Testing and verification](index.md#testing-and-verification) · [Glossary](../glossary.md)

The [callback models](../../verify/callback-combination.dx) predict 1,524 executions of 768 programs combining callbacks.
Their [tests](../../verify/callback-combination.test.dx) check which rows reach a returned function and which inputs reach the host.

The [factory models](../../verify/factory-payload.dx) check 768 programs returning callbacks in options and results.
Their [tests](../../verify/factory-payload.test.dx) distinguish construction from invocation and compare each declared option bound with its inferred counterpart.

The [imported](../../verify/imported-bound.dx) and [wrapped](../../verify/wrapped-bound.dx) callback models generate 1,032 programs in dX.
They check inline and aliased bounds, omitted arguments and effect reports for helpers and their callers.

The [dX factory models](../../verify/factory.dx) generate 541 programs that return callbacks or store them in records.
The [tests](../../verify/factory.test.dx) check both invocation paths when an opaque closure passes through the host.

The [dX producer models](../../verify/producer.dx) compare 1,008 closure, native and optional callback programs.
The [tests](../../verify/producer.test.dx) separate the constructor call from a later invocation and check both inputs of an optional result.

The [effect verifier](../../verify/effect.mjs) checks a producer’s setup call separately from the callback it returns.
The [replays](../../verify/producers.md#closures-and-native-references) check the distinction even when both calls use the same import.

The [dX delivery models](../../verify/delivery.dx) generate callback programs, predicted effect paths and runtime witnesses for the effect verifier.
They cover conditional and guarded branches, earlier throws and callbacks carried by records, enum cases, optional fields and arrays.
The models for `try` compare both ordinary returns and handler results, including cases where a second throw replaces the callback.
The callback models vary nullable arguments, captured values and the slots invoked by each helper.
They count host calls while evaluating an argument separately from calls through the resulting callback.
The relay models compare eager and lazy choices and check the shortest path to a host call through a captured callback or a receiver.
The mixed row model distinguishes a receiver's declared effects from the calls its argument makes at runtime.
The field models follow writes through aliases and check that immutable siblings retain their targets.
They include a mutable callback that remains unresolved after a local replacement runs without calling the host.
Their [tests](../../verify/delivery.test.dx) check program uniqueness, input coverage and host calls for each choice of receiver and callback.
For a helper that ignores its argument, a receiver’s declared effect can rule out a call even if neither run reads from the host.
The tests distinguish that conservative path from a forbidden read that executes.

The [receiver models](../../verify/receiver.dx) distinguish a rejected callback contract from a forbidden host call.
The [receiver tests](../../verify/receiver.test.dx) check whether the receiver or its forwarding declaration is diagnosed first before executing the repaired source.
To check the runtime prediction of an incompatible contract, they widen the affected callback positions and replay the original arguments.

The [callback result models](../../verify/callback-result.dx) track returned functions through record fields, enum payloads and shared subtrees.
They check both outcomes of a skipped payload and the effect of replacing it through a mutable alias.
They also distinguish calls made by a factory from calls made through its result.
If only one branch can reach the host, the mutation test uses an input that takes that branch.
The [matched argument cases](../../verify/callback-result.test.dx) vary both the selected payload and the fallback and require distinct source programs.
The [enum callback models](../../verify/enum-callback.dx) also track early setup effects and invocations whose result is discarded.
Their [deferred call tests](../../verify/enum-callback.test.dx) vary the active branch, count repeated invocations and check argument order through a helper.
The [callback helper tests](../../verify/callback-helper.test.dx) distinguish denied, granted and absent reads even when a native callback returns no values.
The [pattern tests](../../verify/pattern.test.dx) distinguish setup, guard evaluation and the first input that can execute a forbidden callback.
A call inside `pick` includes the helper in its diagnostic path, while a saved callback can read the host after `pick` returns.
The [verifier](../../verify/effect.mjs) rejects duplicate sources within each model generated in dX.

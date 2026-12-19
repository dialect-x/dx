# Result model coverage

[Specification](../../spec.md) · [Testing and verification](index.md#testing-and-verification) · [Glossary](../glossary.md)

The [result models](../../verify/result-split.dx) also predict 4,048 executions through saved and forwarded callbacks.
Their [tests](../../verify/result-split.test.dx) distinguish reads in a factory from reads by its caller and track setup bypassed during propagation.

The [split result models](../../verify/result-split.dx) predict 6,720 executions of 2,496 programs that return a callback in either arm.
Their [tests](../../verify/result-split.test.dx) track independent callback rows, conditional setup and absent option layers.

The [mapper models](../../verify/result-mapper.dx) check 776 programs that propagate, chain or map options and results.
Their [tests](../../verify/result-mapper.test.dx) cover skipped callbacks, eager setup and the inferred effects of replacing one callback with another.

The [error models](../../verify/error-exit.dx) check 132 programs that return callbacks on missing options.
Their [tests](../../verify/error-exit.test.dx) track eager calls, shadowed aliases and construction through early and tail raises.

The [result storage verifier](../../verify/result-storage.dx) generates a shared library for 312 pairs of forwarding signatures and 160 programs with separate bounds on success and failure.
Its [tests](../../verify/result-storage.test.dx) count setup calls even when the program discards the result.

The [dX result producers](../../verify/result-producer.dx) check permissions on both result cases across 320 programs.
The [tests](../../verify/result-producer.test.dx) select the offending arm and separate callback construction from invocation.

The [result argument model](../../verify/result-delegation.dx) predicts both inputs, callback reports and failure paths for a named effect row paired with a fixed callback bound.
The [effect verifier](../../verify/result-rows.md#mixed-result-inputs) checks the diagnostic even when the consumer discards that callback.

The [result delegation models](../../verify/result-delegation.dx) generate checks for both callback positions across result and option layers.
Their [tests](../../verify/result-delegation.test.dx) relate each denied import to a concrete input and check that missing callbacks make no host calls.

The [generic helper and result models](../../verify/receiver.dx) check the host reads of a callback independently at each use.
The [receiver tests](../../verify/receiver.test.dx) distinguish calling a callback inside a helper from applying it after the helper returns.

The [error mapper models](../../verify/error-mapper.dx) predict the effects of constructing and invoking an error callback separately.
They compare the inferred factory type, its named effect report and three executions of the caller.

The [mixedResultInputs model](../../verify/result-rows.md#mixed-result-inputs) checks direct and forwarded result arguments with a named row in one case and a fixed callback bound in the other.
It checks both case orders under zero, one and two options, including helpers that discard the argument.

The [independentResults model](../../verify/result-rows.md#independent-and-delegated-results) checks two returned callbacks with different dependencies or a fixed bound on either case.
The [compiler tests](../../compiler/program.test.dx) also reject cross-case grants in local aliases and early fallbacks.

The [delegatedResults model](../../verify/result-rows.md#independent-and-delegated-results) follows a closure or native reference through a returned result and another producer.
It checks reported effects and types against execution for both named rows and individual callback dependencies.

The [pairedProducers model](../../verify/producers.md#independent-permissions-by-case) checks independent fixed permissions on both result cases through inline and aliased signatures.
The [pairedStorage model](../../verify/storage.md#paired-and-optional-result-storage) exercises imported fields, mutable aliases and enum payloads with separate setup and invocation counts.
The [optionalResultStorage model](../../verify/storage.md#paired-and-optional-result-storage) repeats these writes through two standard options and checks the selected payload at runtime.
The [compiler tests](../../compiler/program.test.dx) cover forwarding across imports, discarded writes, alias widening and immediate effects of inline error mappers.

The [optionalCaseProducers model](../../verify/producers.md#independent-permissions-by-case) checks 360 programs with optional callbacks on both result arms.
The verifier runs both flag values and compares inline and aliased signatures even when the consumer discards the result.

The [resultProducers model](../../verify/producers.md#optional-and-result-producers) checks fixed permissions on callbacks returned in either standard result case.
It compares imported closure and native reference factories across explicit returns, fallthrough and early errors.

The [resultBounds model](../../verify/optional-callbacks.md#result-and-nested-bounds) checks fixed callback permissions on either case of a standard result parameter.
It compares direct and aliased declarations, ignored arguments and setup calls against host traces.

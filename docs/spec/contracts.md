# Checking named contracts

[Specification](../../spec.md) · [Typed effects](index.md#typed-effects) · [Glossary](../glossary.md)

An unannotated callback places no upper bound on its host calls.
A parameter with `:effects []` requires a callback that can run without host calls.
The [signature checker](../../compiler/signature.dx) stores a null reference for a missing bound and a distinct permission record for each explicit annotation.
The two types have the same Wasm representation, so the checker must enforce the requirement before emission.
The [contracts model](../../verify/bounds.md#contracts-aliases-and-higher-order-calls) checks admission even when a callee ignores its argument.
A captured lambda is checked once per binding environment in each proof.
The [editor checks](../../tests/check-session.mjs) exercise a chain of 2,000 closures with two uses of each predecessor.

Local aliases now preserve callback requirements at direct calls and explicit `apply`.
The [aliases model](../../verify/bounds.md#contracts-aliases-and-higher-order-calls) checks both call orders when aliases impose different requirements on one declaration.
The editor follows each alias to its immediate binding and rechecks 4,000 links after an imported declaration changes.

Required helper parameters now check callback slots on indirect calls.
The [higher model](../../verify/bounds.md#contracts-aliases-and-higher-order-calls) exercises ordinary and constrained helpers with direct and captured calls.
An exported parameter cannot rely on a guarantee erased from its Wasm type.

Checked arguments now preserve helper requirements through conditional and pattern choices.
The [selection model](../../verify/control-flow.md#eager-selection) compares both outcomes with executable Wasm.
The editor invalidates a choice when an imported arm changes the slot it restricts.

Eager `select` tracks possible callback targets through helpers, factories and immutable fields.
The [eager model](../../verify/control-flow.md#eager-selection) counts host calls and the [runtime trace](../../tests/commands/callback-order.sh) checks operand order with both flag values.
Run `tests/commands.sh callback-order` for eager selection, conditional selection and discarded callbacks without Node.
Run `tests/commands.sh callback-results` to compare module bytes with and without effect annotations and check the host calls made by each returned callback.
Run `tests/commands.sh callback-fields` to check callback replacement, mutation through aliases, optional fields, enum constructors and rejected exports.
Run `tests/commands.sh callback-parameters` for bounded closures and function references, including optional arguments and explicit defaults.

A checked helper can now pass through the final expression of `do`, `let` or `let/*`.
The editor follows a 4,000-link argument alias chain and rechecks a change to the imported helper’s body.

Required callback parameters now accept named host permissions through direct calls, aliases and checked helper arguments.
The [permissions model](../../verify/bounds.md#callback-permissions-and-native-references) compares both branch outcomes and executes a counterexample after weakening the import check.
Editor queries qualify permission names in the caller’s namespace and invalidate a call when its dependency changes its bound.

Required native callbacks now accept empty and named effect bounds, including multi-result references.
The [native model](../../verify/bounds.md#callback-permissions-and-native-references) checks both outcomes and runs a counterexample after treating native targets as host-independent.
The [callback parameter suite](../../tests/commands/callback-parameters.sh) checks erasure, export rejection and byte equality with ordinary typed callbacks.

Required and optional parameters now accept a bounded callback in consecutive standard options.
The [optionalBounds model](../../verify/optional-callbacks.md#nullable-and-optional-bounds) checks both representations and counts host calls after replay.

A bounded callback in a standard option can default to `(variant _ None)`.
The [callback parameter suite](../../tests/commands/callback-parameters.sh) compares its Wasm bytes with an explicit absent argument for both closures and native references.

Named functions can now declare a closure result with empty or named host permissions.
The [producers model](../../verify/producers.md#closures-and-native-references) checks early returns, captured calls and discarded results.
The [editor tests](../../tests/check-session.mjs) recheck the producer and its consumer after edits to the imported declaration.

Native callback results now use the same permission checks as closures.
The [nativeProducers model](../../verify/producers.md#closures-and-native-references) checks both outcomes of direct and aliased reference choices.
The [returned callback suite](../../tests/commands/callback-results.sh) checks the order of host calls and byte equality for a multi-result reference.

Named functions can now return a standard option containing a bounded closure or native callback.
The [optionalProducers model](../../verify/producers.md#optional-and-result-producers) checks early returns, forwarding, invocation and discarded results.
The [returned callback suite](../../tests/commands/callback-results.sh) compares multi-result native references inside options with the same programs after removing annotations.

Immutable record fields now support direct closure and native callback bounds.
The [fieldBounds model](../../verify/storage.md#field-bounds-and-writes) verifies initializers and replacements including discarded records.
The [field and payload suite](../../tests/commands/callback-fields.sh) compares emitted bytes and checks the timing of host calls for captured and replaced callbacks.

Immutable callback fields accept consecutive standard options with explicit values, an optional payload or an absent default.
The [optionalFields model](../../verify/storage.md#field-bounds-and-writes) checks both representations against host counters.
The [field and payload suite](../../tests/commands/callback-fields.sh) compares annotated and unannotated bytes and checks that clearing a closure and installing a native reference runs only the replacement.

Mutable callback fields now check assignments through direct and aliased receivers.
The [fieldWrites model](../../verify/storage.md#field-bounds-and-writes) covers closures and native references with and without an option.
The [field and payload suite](../../tests/commands/callback-fields.sh) checks that a callback read before reassignment still invokes the earlier value.

Enum cases now support callback bounds directly and inside consecutive standard options.
The [payloadBounds model](../../verify/storage.md#payload-bounds-and-constructor-aliases) checks both payload positions and observes the results and host calls of each program.
The [field and payload suite](../../tests/commands/callback-fields.sh) checks a constructor passed to a helper with two independently bounded callback parameters.

Local constructor aliases now carry payload requirements through calls, generic specialization and forwarding.
The [constructorAliases model](../../verify/storage.md#payload-bounds-and-constructor-aliases) checks both accepted and rejected calls and executes a counterexample with the argument proof removed.
The [field and payload suite](../../tests/commands/callback-fields.sh) checks byte equality and invocation timing and the annotation session checks edits to an imported case.

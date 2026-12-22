# Substitution, forwarding and delegation

[Specification](../../spec.md) · [Higher-order effects](index.md#higher-order-effects) · [Glossary](../glossary.md)

The self-hosted `dx type` now shows [inferred host effect rows](../../spec.md#row-polymorphic-host-effects) on helpers that invoke required closure parameters.
The [position tests](../../compiler/position.test.dx) cover multiple slots, repeated calls and shadowed aliases.
The annotation session checks imported signatures, caller diagnostics and incomplete rows.

The checker now substitutes closed callback rows into inferred helper rows during host-bound checks.
The [substitutions model](../../verify/forwarding.md#closed-substitution-and-open-rows) compares checker replies and emitted modules with the concrete traversal and runs a counterexample when callback imports are dropped.

Forwarded callback rows now compose by binder identity.
The [openRows model](../../verify/forwarding.md#closed-substitution-and-open-rows) checks swapped slots, repeated slots and mixtures of fixed imports and forwarded callbacks.
A missing permission still reports the concrete call chain.

The checker now joins the host rows of possible callbacks selected by `if`, `select` and `match`.
The [rowChoices model](../../verify/callback-inputs.md#helper-rows-and-generic-calls) compares the inferred signature and the explicit bound with concrete traversal and executes both branches.

Generic helpers now specialize host rows at calls with scalar type arguments.
The [genericRows model](../../verify/helper-rows.md#specialized-trait-dispatch) checks calls with identical arrow types that dispatch to different trait implementations.
The annotation session checks that changing imported implementations invalidates their inferred rows.

A unary helper parameter can now promise `:effects [(row 0)]` or combine the callback’s effects with fixed imports.
The [helperRows model](../../verify/callback-inputs.md#helper-rows-and-generic-calls) checks the helper and the receiver independently and replays the concrete calls.

An inline lambda can now invoke the callback covered by a unary helper’s row.
The [lambdaRows model](../../verify/callback-inputs.md#local-functions-and-lambda-rows) checks repeated calls to a captured closure with different callbacks.
An independent test checks two closures created at one site with different captures.

A local lambda now retains the callback relationship when every use passes it to a checked helper parameter.
The [localRows model](../../verify/callback-inputs.md#local-functions-and-lambda-rows) compares extraction, alias chains and shadowing with the inline form.

Direct calls of a local unary helper now bind their callbacks independently, including when the same helper is passed as a checked argument.
The [mixedRows model](../../verify/forwarding.md#aliases-and-mixed-rows) checks both call orders and requires the shortest path when both calls reach the same import.

Written helper types now support multiple callback rows with scalar arguments between them.
The [slotRows model](../../verify/forwarding.md#parameter-slots) varies both the allowed positions and the callbacks actually invoked.
Imported receivers check the relationship independently of the supplying namespace.

## Delegation through relays

Explicit local aliases of named receivers can now narrow the fixed imports and callback positions allowed to a helper.
Each alias checks against its immediate source and leaves the original declaration unchanged.
The [aliasRows model](../../verify/forwarding.md#aliases-and-mixed-rows) checks both inline and locally bound lambdas.

A function can now forward a receiver whose helper depends on one or more callback rows.
The [receiverRows model](../../verify/forwarding.md#receivers-and-relay-choices) checks declarations and narrowed aliases through both ordinary calls and `apply`.

Typed aliases of forwarding functions now preserve receiver contracts.
The [forwardRows model](../../verify/forwarding.md#forwarding-through-relays) checks both directions of the permission comparison and inspects the alias separately from its original declaration.

Function arguments and typed aliases now share the same nested permission comparison.
The [relayRows model](../../verify/forwarding.md#forwarding-through-relays) passes a named forwarder through a function parameter and checks the resulting host calls.
A mismatch such as `callback input 0.1` identifies the second input of the first function parameter.

A named relay now supplies its actual receivers to inline and locally bound forwarding lambdas.
The [inlineRelays model](../../verify/forwarding.md#receivers-and-relay-choices) compares the same closure called with different receivers against the named version and checks captured imports.

Named relays now preserve forwarding lambdas selected by `if`, `select` and `match`.
The [relayChoices model](../../verify/forwarding.md#receivers-and-relay-choices) checks direct arguments and local bindings against both runtime branches.
A local choice can take its parameter types from its first checked use.

Generic functions now accept helper contracts such as `(-> (-> A) A :effects [(row 0)])`.
The [genericHelperRows model](../../verify/callback-inputs.md#helper-rows-and-generic-calls) checks explicit and inferred specializations and rejects unproven calls through generic results.

A generic function that calls a named factory now preserves the returned callback through local aliases and choices between named factories.
The [factoryInputs model](../../verify/returned-callbacks.md#helper-results-and-inline-factories) checks both branches and distinguishes producer effects from later invocation.

The checker follows callbacks returned by zero-argument inline factories through both direct application and generic calls.
An explicit `return` contributes its callback alongside any reachable fallthrough.
A return inside a nested lambda stays in that lambda.
Discarding the result still checks host calls made while building it.
The [factoryReturns model](../../verify/returned-callbacks.md#helper-results-and-inline-factories) checks both orders of a choice between a named factory and an inline factory with an early return.
The [inlineFactories model](../../verify/returned-callbacks.md#helper-results-and-inline-factories) checks distinct captured values at one lambda site, shadowing, discarded results and early returns.

An inline factory can return a record whose immutable fields hold callbacks.
For each field the checker combines possible targets from explicit returns and reachable fallthrough.
A mutable field can change before invocation and stays unresolved.
The [recordReturns model](../../verify/records.md#nested-results-and-record-updates) swaps the fields between the two paths and checks each projection separately.

For an enum, the checker combines callback targets within each reachable case.
An explicit return can select a different case or supply different callbacks for the same case.
A propagated `Err` or `None` can bypass the final constructor.
The [inline enum models](../../verify/records.md#enum-returns-from-inline-factories) check both the payload and the branch that runs in the caller.

Parameterized inline helpers such as `(lambda [make] (make))` now preserve the callback returned by each zero-argument factory.
The [helperResults model](../../verify/returned-callbacks.md#helper-results-and-inline-factories) checks that returning the helper itself preserves its invocation row even when the caller discards its result.

A returned callback can now declare `:effects [(call f)]` to share the host effects of an enclosing callback parameter.
The [resultRows and resultIdentity models](../../verify/returned-callbacks.md#result-rows-and-identity-functions) check independent instantiation and prevent a shared effect row from implying a shared function identity.

For an unannotated function returning a callback parameter directly or through aliases, `dx type` now shows the shared row.
It combines known alternatives and omits the result row if any exit is unresolved.
This query leaves concrete call checking and emitted Wasm unchanged.

# Effect generators and predictions

[Documentation](../docs/index.md) · [Verification](README.md) · [Glossary](../docs/glossary.md)

Use the [model index](models.md) to find a check.
When changing a generator, [compare the new programs and predictions](effects.md#change-a-shared-generator) with the originals.

## Callback delivery

The [dX delivery models](delivery.dx) generate source, effect paths and execution results for the models from `caughtCallbacks` through `recordUpdates`.
When a callback can be allowed or denied, the effect query drops the bound and execution keeps the original bound on accepted programs.

Compare [caught payloads](exceptions.md#callbacks-in-caught-payloads), [helper choices](callback-inputs.md#direct-calls-and-helper-choices) and [record updates](records.md#nested-results-and-record-updates) to see how a callback reaches its caller.

## Contracts and row diagnostics

The [dX contract models](contract.dx) predict diagnostics, replay sources, host calls and results for 160 parameterless programs across `contracts`, `aliases` and `higher`.
The [localClosures model](callback-inputs.md#unused-local-closures) separates eager setup from invocation for discarded and called values.
The [dX row models](row.dx) generate `lambdaRows`, `helperRows`, `openRows`, `rowChoices`, `slotRows` and `mixedForwardRows` with separate counts for `read` and `tick`.
The same module generates `permissions` and `native` for 252 choices whose callback bound applies even when the helper ignores its argument.
It also generates `mixedHelperRows` and `caseHelperRows` with 768 pairs of named and positional contracts.
The module also checks all four grant combinations for `read` and `tick` in `namedRows`, `namedResultRows`, `genericRows` and `substitutions`.
The [methodRows model](helper-rows.md#static-method-effects) checks a dependency on one of two bounded type parameters.
The [methodSpecializations model](helper-rows.md#static-method-effects) fixes the receiver and changes the data type in its method grant.
The [methodInputs model](helper-rows.md#static-method-arguments) distinguishes argument effects from those of the selected method.
The [methodResults, methodCaptures and methodFactories models](helper-rows.md#callbacks-from-static-methods) count setup and invocation separately for a callback returned by a static method.
`distinctRows`, `returnedCases` and `caseCalls` share a generator for independent result case permissions.

Each rejected row predicts the complete diagnostic following the source location, including the denied call path or the incompatible callback types.
The contract, row and receiver models return an empty `diagnostics` array for acceptance and otherwise list every shortest permitted diagnostic body.
Of 68 grant cases that forbid both imports, 63 have two equally short paths.
The other five keep both imports forbidden during execution but accept only the shorter path to `tick`.
`openRows` and `rowChoices` also supply a type query at the outer function’s declaration and choose an input that executes a denied read on rejection.
The contract and row models omit the path to skip an effect query, while a null path in a delivery case requests a report with no reachable import.

## Receivers and result delegation

The [dX receiver models](receiver.dx) generate `receiverRows`, `relayRows`, `forwardRows` and `aliasRows`.
Their 296 programs check the effect path and the callback types at each use.
They predict the complete diagnostic before repairing a rejected contract for execution.
In 128 programs the verifier repairs an incompatible contract before execution while keeping the original callback arguments.
Half of these repaired programs make no host calls.

The same module generates 60 `genericHelperRows` and 1,504 `resultRows` programs.
Its [returned-helper checks](returned-callbacks.md#rows-on-returned-helpers) include 384 `returnedHelpers` programs, 1,280 `combinedHelpers` programs, 128 `plainHelpers` programs, 256 `capturedHelpers` programs, 512 `chosenHelpers` programs, 256 `eagerHelpers` programs and 512 `setupHelpers` programs.
These groups compare equivalent contracts or callback arguments and check how often the application reads from the host.
The result cases also check that constructing a callback has an empty effect report, even when invoking it reads from the host.
The [comparator cases](returned-callbacks.md#sequences-composition-and-choices) check delayed calls through `std/order`.

The [dX result delegation models](result-delegation.dx) generate `independentResults`, `optionalDelegation` and `delegatedResults`.
All 560 programs check both producer types and the root’s effect report before replaying the unbounded root on each input.
A fixed result case receives the opposite host callback as its argument so a mistaken input dependency changes the report.
Of the 1,600 executions, 480 exercise an absent option layer without calling either import.

The same module generates 960 `mixedResultInputs` programs with a fixed permission on one case and a named dependency on the other.
These programs check separate reports for the consumer, its forwarder and the root.
The module also generates `pairedRows`, `fixedHelperRows` and `nullableResultHelpers` for 1,056 pairs of equivalent contract spellings.
Each pair must emit identical Wasm and preserve the calls and results on both inputs.

## Factories and callback results

The [dX factory models](factory.dx) generate `returns`, `factories`, `wrappers`, `callbackExits`, `recordExits`, `recordOperands`, `projectedFields` and `nestedFields`.
They check 169 programs with two independent callback choices or a closure that travels through the host.
Another 192 programs distinguish callback exits from code that cannot run and 180 follow records through early returns.
A further 210 move the return into a computed operand and execute both input values.
The 240 field copies and record choices test both orders of selecting a record and reading its callback.
Another 96 programs distinguish a read in a nested initializer from one in its stored callback, including copies and match arms.
The [tests](factory.test.dx) distinguish reads in each constructor and at invocation.

The [captured guard model](captured-guard.dx) reuses the factory predictions for two calls to one producer.
The [generator tests](captured-guard.test.dx) check the order of results and the input that reaches each denied read.

The [dX callback result models](callback-result.dx) generate `nestedResults`, `recordResults`, `recordReturns`, `caseResults`, `caseReturns` and `factoryPropagation`.
Their 1,186 programs check which callbacks survive a generic call and replay every rejected program with an input that actually reads the host.
The same module generates `inlineFactories`, `factoryInputs`, `factoryReturns` and `helperResults` for 358 programs that construct or return callbacks.
The 96 `duplicateTargets` programs compare repeated inputs with a different choice across two invocations.
It also generates 160 distinct `matchedInputs` programs that select callbacks from enum arguments.

## Error mapping and enum callbacks

The [dX error mapper models](error-mapper.dx) generate `inlineMappers`, `forwardedErrors`, `libraryMappers`, `savedMappers` and `savedPropagation`.
Their 336 programs check the inferred type and effect report for `make` separately from the calls and results of `root`.
An eager mapper can invoke a local callback without reading the host, while a mapper with an empty effect report can return a callback that reads the host later.

The [dX enum callback models](enum-callback.dx) generate `enumResults`, `capturedEnums`, `enumParameters`, `deferredHelpers`, `forwardingSlots` and `capturedResults`.

## Helpers and transforms

The [dX callback helper models](callback-helper.dx) generate `directHelperRows`, `optionalHelperRows` and `resultHelperRows`.
Of their 1,280 programs, 480 deny a host read, 480 grant a host read and 320 execute without one.

The [repeatedRows model](helper-rows.md#independent-calls-across-a-library-boundary) varies two callbacks independently while keeping the imported helper and its type argument fixed.
The [composedRows model](helper-rows.md#independent-calls-across-a-library-boundary) builds two closures from four independently chosen callbacks and invokes only one closure through a generic helper.
The [factoryRows model](helper-rows.md#independent-calls-across-a-library-boundary) imports the generic factory itself and reverses the order of its two specializations.
The [importedRows model](helper-rows.md#independent-calls-across-a-library-boundary) in [row.dx](row.dx) uses the same helper with two independent host grants and an order-sensitive result.

The [importedCaptures model](helper-rows.md#independent-calls-across-a-library-boundary) checks calls made during argument evaluation separately from calls through captured functions.
The [grant matrix tests](row.test.dx) parse generated programs before checking the predicted denials and diagnostic alternatives.

The callback helper module generates `packedRows`, `numericRows`, `arrayRows`, `aggregateRows`, `nullableDataRows`, `declaredArrayRows` and `recursiveArrayRows` with a common model of generic transforms.
The [data fixture](../tests/fixtures/transform-data.dx) declares the named array types and the helpers that call or skip a transform.
Each transform checks the result, the host calls and the root’s effect report, including reports with an empty path.
Named helpers also check the inferred callback type at the call site.

## Task patterns and match arms

The [dX task patterns](task-pattern.dx) generate `nestedEnumArms`, `delayedEnumArms`, `dispatchedEnumArms`, `aliasedEnumArms`, `alternativeEnumArms`, `recordArms` and `literalGuards`.
Their [tests](task-pattern.test.dx) distinguish setup, fallback and invocation even when a returned closure is discarded.
Of the 1,606 programs, 1,174 exceed their host bounds.

The [dX pattern models](pattern.dx) generate `nestedCases`, `partialPatterns` and `orderedAlternatives`.
These 670 programs distinguish 280 forbidden reads from 188 local calls and 202 discarded callbacks.
The same module generates `armPrefixes`, `splitArms`, `coveredCases` and `remainingCases` for 1,088 programs where a helper selects the callback.
Only the 256 programs that call it immediately inside `pick` include the helper in the expected diagnostic path.

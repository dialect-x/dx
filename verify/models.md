# Effect models

[Documentation](../docs/index.md) · [Verification](README.md) · [Glossary](../docs/glossary.md)

Find a check by topic or search this page for a selector from the [model table](model.dx).
Use `./dx run verify/site.dx --models TERM` to [find selectors by generator or fixture](effects.md#select-models).
To start from checker code, [find mutation sites](mutations.md#find-mutation-sites) by compiler path or literal text.

Run `verify/effect.sh --model nestedPropagation` from the repository root.
Use `verify/effect.sh --model nestedPropagation --mutate` to [test a deliberate compiler error](mutations.md).
See [running the verifier](effects.md) for compiler selection, concurrency and replay.

## Reachable host calls

Use `verify/effect.sh --list` for all models available without Node.
The `check` models compare compiler replies and all other modes also replay generated modules in Wasmtime.
Use `--mutate` for [mutation checks](mutations.md#run-mutation-checks) in all four modes.
Repeat `--model NAME` to select a subset.

| Check | `--model` selectors |
| --- | --- |
| [Recursive helpers](recursion.md#recursive-helpers) | `callbacks`, `methods` |
| [Two named callbacks](recursion.md#two-named-callbacks) | `forwarding` |
| [Conditional choices and guarded matches](bounds.md#conditional-choices-and-guarded-matches) | `choices`, `matches` |
| [Recursive case retries](bounds.md#recursive-case-retries) | `caseRetries` |
| [Derived methods and defaults](bounds.md#derived-methods-and-defaults) | `derived`, `defaults` |
| [Allowed imports and delegation](bounds.md#allowed-imports-and-delegation) | `allowances`, `delegation` |
| [Contracts, aliases and higher-order calls](bounds.md#contracts-aliases-and-higher-order-calls) | `contracts`, `aliases`, `higher` |
| [Callback permissions and native references](bounds.md#callback-permissions-and-native-references) | `permissions`, `native` |
| [Pipelines and early exits](control-flow.md#pipelines-and-early-exits) | `pipelines`, `pipelineApply`, `pipelineExits` |
| [Eager selection](control-flow.md#eager-selection) | `eager`, `selection` |
| [Conditional calls and loops](control-flow.md#conditional-calls-and-loops) | `conditionalCalls`, `conditionalTargets`, `loopConditions` |
| [Literal and unknown guards](control-flow.md#literal-and-unknown-guards) | `literalGuards`, `unknownGuards` |
| [Logical operands and negation](control-flow.md#logical-operands-and-negation) | `operandGuards`, `logicalGuards`, `negatedGuards` |
| [Guard setup, rejection and fallback](control-flow.md#guard-setup-rejection-and-fallback) | `setupGuards`, `rejectedGuards`, `catchAllGuards` |
| [Callbacks in caught payloads](exceptions.md#callbacks-in-caught-payloads) | `caughtCallbacks`, `caughtRecords`, `caughtCases`, `caughtOptionFields` |
| [Throws in expressions and branches](exceptions.md#throws-in-expressions-and-branches) | `payloadBindings`, `payloadSteps`, `scalarThrows`, `choiceThrows`, `leftThrows`, `rightThrows`, `conditionalThrows`, `interruptedThrows` |
| [Private helper throws](exceptions.md#private-helper-throws) | `helperThrows`, `earlierThrows` |
| [Enclosing handlers](exceptions.md#enclosing-handlers) | `nestedThrows`, `competingThrows` |
| [Throws in matches, bindings and sequences](exceptions.md#throws-in-matches-bindings-and-sequences) | `matchedThrows`, `throwingSubjects`, `throwingGuards`, `bindingThrows`, `sequenceThrows` |
| [Throws in tags, projections and initializers](exceptions.md#throws-in-tags-projections-and-initializers) | `taggedThrows`, `projectedThrows`, `indexedThrows`, `initializedThrows` |
| [Aggregate and result handlers](exceptions.md#aggregate-and-result-handlers) | `tryAggregates`, `tryResults`, `tryFactories`, `tryReturns`, `trySelections`, `trySiblings` |
| [Nested enum arms and dispatch](patterns.md#nested-enum-arms-and-dispatch) | `nestedEnumArms`, `delayedEnumArms`, `dispatchedEnumArms`, `aliasedEnumArms`, `alternativeEnumArms` |
| [Shared prefixes and split arms](patterns.md#shared-prefixes-and-split-arms) | `armPrefixes`, `splitArms` |
| [Case coverage and ordered alternatives](patterns.md#case-coverage-and-ordered-alternatives) | `coveredCases`, `remainingCases`, `orderedAlternatives` |
| [Record arms and partial patterns](patterns.md#record-arms-and-partial-patterns) | `recordArms`, `partialPatterns`, `nestedCases` |
| [Callbacks in enum payloads](patterns.md#callbacks-in-enum-payloads) | `payloads` |
| [Record patterns and alternatives](patterns.md#record-patterns-and-alternatives) | `patterns`, `alternatives` |
| [Branches and guarded arms](patterns.md#branches-and-guarded-arms) | `branches`, `arms` |
| [Case tags and partial arguments](patterns.md#case-tags-and-partial-arguments) | `tags`, `whole`, `partial` |

## Callback inputs and inferred rows

| Check | `--model` selectors |
| --- | --- |
| [Unused local closures](callback-inputs.md#unused-local-closures) | `localClosures` |
| [Unused options and data](callback-inputs.md#unused-options-and-data) | `unusedOptions`, `unusedData` |
| [Named inputs, captures and ignored arguments](callback-inputs.md#named-inputs-captures-and-ignored-arguments) | `namedInputs`, `captureCollisions`, `ignoredInputs`, `forwardedInputs` |
| [Direct calls and helper choices](callback-inputs.md#direct-calls-and-helper-choices) | `directChoices`, `helperChoices` |
| [Local functions and lambda rows](callback-inputs.md#local-functions-and-lambda-rows) | `localRows`, `lambdaRows` |
| [Helper rows and generic calls](callback-inputs.md#helper-rows-and-generic-calls) | `helperRows`, `rowChoices`, `genericHelperRows` |
| [Closed substitution and open rows](forwarding.md#closed-substitution-and-open-rows) | `substitutions`, `openRows` |
| [Parameter slots](forwarding.md#parameter-slots) | `slotRows` |
| [Receivers and relay choices](forwarding.md#receivers-and-relay-choices) | `receiverRows`, `relayChoices`, `inlineRelays` |
| [Forwarding through relays](forwarding.md#forwarding-through-relays) | `relayRows`, `forwardRows`, `mixedForwardRows` |
| [Aliases and mixed rows](forwarding.md#aliases-and-mixed-rows) | `aliasRows`, `mixedRows` |
| [Direct, optional and result helpers](helper-rows.md#direct-optional-and-result-helpers) | `directHelperRows`, `optionalHelperRows`, `resultHelperRows` |
| [Fixed bounds and case dependencies](helper-rows.md#fixed-bounds-and-case-dependencies) | `fixedHelperRows`, `nullableResultHelpers`, `mixedHelperRows`, `caseHelperRows` |
| [Recursive arrays and nullable data](helper-rows.md#recursive-arrays-and-nullable-data) | `recursiveArrayRows`, `declaredArrayRows`, `nullableDataRows` |
| [Aggregates and array transforms](helper-rows.md#aggregates-and-array-transforms) | `aggregateRows`, `arrayRows` |
| [Independent calls across a library boundary](helper-rows.md#independent-calls-across-a-library-boundary) | `repeatedRows`, `composedRows`, `factoryRows`, `importedRows`, `importedCaptures` |
| [Numeric and packed transforms](helper-rows.md#numeric-and-packed-transforms) | `numericRows`, `packedRows` |
| [Specialized trait dispatch](helper-rows.md#specialized-trait-dispatch) | `genericRows` |
| [Static method effects](helper-rows.md#static-method-effects) | `methodRows` and `methodSpecializations` |
| [Static method arguments](helper-rows.md#static-method-arguments) | `methodInputs` |
| [Event callbacks and enum errors](helper-rows.md#event-callbacks-and-enum-errors) | `eventRows`, `enumResults` |
| [Named rows](result-rows.md#named-rows) | `namedRows` |
| [Calls and dependencies by case](result-rows.md#calls-and-dependencies-by-case) | `caseCalls`, `distinctRows`, `returnedCases` |
| [Paired and named result rows](result-rows.md#paired-and-named-result-rows) | `pairedRows`, `namedResultRows` |
| [Mixed result inputs](result-rows.md#mixed-result-inputs) | `mixedResultInputs` |
| [Independent and delegated results](result-rows.md#independent-and-delegated-results) | `independentResults`, `optionalDelegation`, `delegatedResults` |
| [Calls through nullable references](optional-callbacks.md#calls-through-nullable-references) | `nullableCalls` |
| [Nullable and optional rows](optional-callbacks.md#nullable-and-optional-rows) | `nullableRows`, `nullableCaptures`, `projectedCaptures`, `conditionalCaptures`, `optionalRows`, `optional` |
| [Returns inside computed operands](optional-callbacks.md#returns-inside-computed-operands) | `returnPositions`, `returnTargets` |
| [Propagated absence](optional-callbacks.md#propagated-absence) | `genericAbsence` |
| [Data returned by generic helpers](optional-callbacks.md#data-returned-by-generic-helpers) | `optionValues` |
| [Guards and exits for optional callbacks](optional-callbacks.md#guards-and-exits-for-optional-callbacks) | `optionGuards`, `optionExits`, `optionJoins` |
| [Nested options and delayed results](optional-callbacks.md#nested-options-and-delayed-results) | `nestedOptions`, `omittedResultRows`, `delayedResultRows` |
| [Nested fallback rows](optional-callbacks.md#nested-fallback-rows) | `nestedFallbackRows` |
| [Result and nested bounds](optional-callbacks.md#result-and-nested-bounds) | `resultBounds`, `nestedBounds` |
| [Nullable and optional bounds](optional-callbacks.md#nullable-and-optional-bounds) | `nullableBounds`, `nullDefaults`, `optionalBounds` |

## Stored callbacks and collections

| Check | `--model` selectors |
| --- | --- |
| [Fields and projections](records.md#fields-and-projections) | `fields`, `projections` |
| [Inferred and delayed fields](records.md#inferred-and-delayed-fields) | `inferredFields`, `delayedFields` |
| [Result fields and diagnostic paths](records.md#result-fields-and-diagnostic-paths) | `resultFieldCases`, `resultFieldPaths` |
| [Field paths and nested records](records.md#field-paths-and-nested-records) | `paths`, `records`, `nested` |
| [Computed receivers and mutable fields](records.md#computed-receivers-and-mutable-fields) | `computedReceivers`, `mutable` |
| [Aggregate inputs and matches](records.md#aggregate-inputs-and-matches) | `aggregateInputs`, `matchedInputs`, `projectedInputs` |
| [Nested results and record updates](records.md#nested-results-and-record-updates) | `nestedResults`, `recordResults`, `recordReturns`, `recordUpdates`, `caseResults` |
| [Enum returns from inline factories](records.md#enum-returns-from-inline-factories) | `caseReturns`, `factoryPropagation` |
| [Paired and optional result storage](storage.md#paired-and-optional-result-storage) | `pairedStorage`, `optionalResultStorage` |
| [Result fields, writes and payloads](storage.md#result-fields-writes-and-payloads) | `resultFields`, `resultWrites`, `resultPayloads` |
| [Effects during storage](storage.md#effects-during-storage) | `storageSetup` |
| [Field bounds and writes](storage.md#field-bounds-and-writes) | `fieldBounds`, `optionalFields`, `fieldWrites` |
| [Payload bounds and constructor aliases](storage.md#payload-bounds-and-constructor-aliases) | `payloadBounds`, `constructorAliases` |
| [Indexed inputs and grants](array-callbacks.md#indexed-inputs-and-grants) | `indexedInputs`, `indexedGrants` |
| [Indices supplied by helpers and aliases](array-callbacks.md#indices-supplied-by-helpers-and-aliases) | `helperIndices`, `lambdaIndices`, `comparatorIndices`, `indexAliases`, `indexChoices` |
| [Safe lookup](array-callbacks.md#safe-lookup) | `safeLookup` |
| [Repeated and immutable callbacks](array-callbacks.md#repeated-and-immutable-callbacks) | `repeatedCallbacks`, `immutableCallbacks` |
| [Delayed payloads and list tails](traversals.md#delayed-payloads-and-list-tails) | `delayedPayloads`, `listTails` |
| [Slicing, concatenation and reversal](traversals.md#slicing-concatenation-and-reversal) | `listSlices`, `listConcat`, `listReverse` |
| [Folds, filters, predicates and search](traversals.md#folds-filters-predicates-and-search) | `listFolds`, `listFilter`, `listPredicates`, `listSearch` |
| [Lazy and saved iterator pulls](traversals.md#lazy-and-saved-iterator-pulls) | `lazyPulls`, `savedPulls`, `nestedPulls` |

## Returned callbacks and error handling

| Check | `--model` selectors |
| --- | --- |
| [Closures and native references](producers.md#closures-and-native-references) | `producers`, `nativeProducers` |
| [Callbacks from static methods](helper-rows.md#callbacks-from-static-methods) | `methodResults`, `methodCaptures` and `methodFactories` |
| [Optional and result producers](producers.md#optional-and-result-producers) | `optionalProducers`, `resultProducers` |
| [Independent permissions by case](producers.md#independent-permissions-by-case) | `pairedProducers`, `optionalCaseProducers` |
| [Callbacks returned in payloads](producers.md#callbacks-returned-in-payloads) | `payloadResults`, `optionalResults` |
| [Invoking returned callbacks](producers.md#invoking-returned-callbacks) | `returns` |
| [Captured boolean guards](producers.md#captured-boolean-guards) | `capturedGuards` |
| [Early exits, factories and wrappers](producers.md#early-exits-factories-and-wrappers) | `callbackExits`, `factories`, `nestedFields`, `projectedFields`, `recordExits`, `recordOperands`, `wrappers` |
| [Deferred helpers](returned-callbacks.md#deferred-helpers) | `deferredHelpers` |
| [Callback positions and data order](returned-callbacks.md#deferred-helpers) | `forwardingSlots`, `permutedHelpers` |
| [Captured results and enum parameters](returned-callbacks.md#captured-results-and-enum-parameters) | `capturedResults`, `capturedEnums`, `enumParameters` |
| [Sequences, composition and choices](returned-callbacks.md#sequences-composition-and-choices) | `comparatorRows`, `recursiveComparators`, `returningComparators`, `resultSequences`, `arrayClosures`, `resultComposition`, `resultChoices` |
| [Rows on returned helpers](returned-callbacks.md#rows-on-returned-helpers) | `returnedHelpers`, `nullableHelpers`, `optionalHelpers`, `optionBranches`, `nestedBranches`, `nullableBranches`, `earlyBranches`, `propagatedBranches`, `resultBranches`, `helperPropagation`, `resultHelpers`, `wrappedAliases`, `combinedHelpers`, `plainHelpers`, `capturedHelpers`, `chosenHelpers`, `eagerHelpers`, `setupHelpers` |
| [Result rows and identity functions](returned-callbacks.md#result-rows-and-identity-functions) | `resultRows`, `resultIdentity` |
| [Helper results and inline factories](returned-callbacks.md#helper-results-and-inline-factories) | `helperResults`, `inlineFactories`, `factoryInputs`, `factoryReturns`, `duplicateTargets` |
| [Splitting results and options](result-propagation.md#splitting-results-and-options) | `splitResults`, `optionalSplit` |
| [Saved, forwarded and native callbacks](result-propagation.md#saved-forwarded-and-native-callbacks) | `savedSplit`, `forwardedOptions`, `nativeSplit` |
| [Intermediate results and nested propagation](result-propagation.md#intermediate-results-and-nested-propagation) | `splitPropagation`, `intermediateResults`, `nestedPropagation` |
| [Data failures and fallbacks](result-propagation.md#data-failures-and-fallbacks) | `dataFailures`, `partialFailures`, `dataFallbacks`, `nestedDataFallbacks` |
| [Callbacks returned on failure](result-propagation.md#callbacks-returned-on-failure) | `failureResults`, `genericResults` |
| [Propagation and chained results](error-handling.md#propagation-and-chained-results) | `propagatedResults`, `chainedResults` |
| [Inline, library and saved mappers](error-handling.md#inline-library-and-saved-mappers) | `inlineMappers`, `libraryMappers`, `savedMappers`, `savedPropagation`, `mappedResults` |
| [Callbacks mapped by case](error-handling.md#callbacks-mapped-by-case) | `caseMappers`, `fallibleMappers`, `mappedCallbacks` |
| [Raised and forwarded errors](error-handling.md#raised-and-forwarded-errors) | `raisedErrors`, `forwardedErrors`, `matchedErrors`, `boundErrors`, `guardedErrors`, `pairedErrors` |
| [Saved and optional fallbacks](error-handling.md#saved-and-optional-fallbacks) | `savedFallbacks`, `optionFallbacks` |

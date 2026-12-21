# Language and host effects

[Documentation](../../../../docs/index.md) · [Glossary](../../../../docs/glossary.md)

## Syntax and declarations

- [Source files, documentation and the reader](language/syntax.md)
- [Functions and expressions](language/functions.md)
- [Inferred results and pipelines](language/pipelines.md)
- [Expressions and pattern loops](language/expressions.md)
- [Bindings, conditionals and unused values](language/control.md)
- [Sequential bindings and destructuring](language/destructuring.md)
- [Source diagnostics](language/diagnostics.md)
- [Labels, defaults and optional parameters](language/arguments.md)
- [Namespaces, libraries and aliases](language/namespaces.md)
- [Importing JSON settings](../../../../docs/spec/data-imports.md)
- [Importing CSV columns](../../../../docs/spec/csv-imports.md)

## Host access and callback contracts

- [Host-access bounds](language/host-access.md)
- [Fixed bounds on callback parameters](language/callback-bounds.md)
- [Returning and capturing callbacks](language/returned-callbacks.md)
- [Inferring callback rows through optional results](language/optional-results.md)
- [Inferring rows for success and failure](language/result-rows.md)
- [Returning callbacks in either result case](language/result-contracts.md)
- [Storing callbacks in records and enums](language/stored-callbacks.md)
- [Helper contracts and named rows](language/helper-bounds.md)
- [Static method effects selected by a type parameter](language/queries.md#static-method-effects)
- [Fixed callbacks beside a named row](language/fixed-inputs.md)
- [Forwarding a callback through cases, nulls and options](language/forwarding.md)
- [Passing a callback through a result](language/result-arguments.md)
- [Separate permissions for result cases](language/result-cases.md)
- [Combining callback permissions and sharing rows](language/shared-rows.md)
- [Generic helper contracts](language/generic-helpers.md) and [returning a helper](language/returned-helpers.md), including [nullable](language/returned-helpers.md#a-nullable-helper) and [optional](language/returned-helpers.md#an-optional-helper) results
- [Returning different helpers in the success and error cases of a result](language/result-helpers.md)

## Following effects through values

- [Receiver and forwarding types](language/receivers.md)
- [Reading inferred permissions](language/queries.md)
- [Callbacks in immutable arrays](language/arrays.md)
- [Callback fields and payloads](language/fields.md)
- [Optional callback parameters and shared rows](language/fields.md#optional-callback-parameters)
- [Following aliases and pattern matches](language/patterns.md)
- [Returning callbacks from factories and mappers](language/factories.md)
- [Captured collections and derived methods](language/collections.md)

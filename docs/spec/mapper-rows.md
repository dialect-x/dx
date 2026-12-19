# Callback returns and error mappers

[Specification](../../spec.md) · [Higher-order effects](index.md#higher-order-effects) · [Glossary](../glossary.md)

A lambda can select a returned callback by matching its enum argument, including through local aliases and record destructuring.
The checker distinguishes payload slots from other parameters and joins the possible returned targets for a branch-dependent input.
Guards and refutable payload patterns keep the conservative result.

Lambdas can return whole record and enum arguments, wrap them or select fields along an immutable record path.
Each call supplies its own values, even when two slots have the same type or a saved lambda is reused.
A mutable intermediate field keeps the call unresolved.

The checker follows callbacks through nested records and enum payloads constructed inside a lambda.
Each transformation visits shared children once and distinguishes separate values of the same type.
A recursive edge can remain unresolved while an immutable sibling retains its target.

The checker uses one representation for callbacks in immutable record fields and enum payloads returned by lambdas.
Field identity survives reordered initializers and separate calls to a generic helper.
A mutable field cannot hide the target of its immutable sibling.

Lambdas passed to generic helpers can return callbacks inside enum cases.
The checker follows a forwarded or replacement callback through `result/or-else` and `result/and-then` and distinguishes multiple slots in a user-defined enum.

Saved callback mappers and their aliases now retain the inline form’s effects with both `result/map-error` and `try/result`.
The checker accounts for escaping reads before deferring a lambda and distinguishes different inputs to the same mapper.

The checker follows a callback through a generic helper such as `result/map-error` when the helper calls its inline mapper directly.
The library and `try/result` forms share executable cases for the same inferred rows, decisions, host calls and return values.

An inline error mapper now gets its own argument binding and can capture callbacks from the enclosing function.
The checker distinguishes calls during conversion from subsequent invocation of a callback selected by the mapper.

The checker follows the error argument into a named mapper or its local alias.
It distinguishes calls made by the mapper from calls through its returned value.
Known host imports remain visible alongside unresolved alternatives.

Factory summaries now merge unchanged errors from multiple `try/result` sites with the final result.
Matching an error can recover a callback even when the operand and factory have different success types.
An unknown alternative still requires an indirect call check.

A generic callback factory can infer separate construction and invocation rows once a call fixes its error type.
The checker shares the original declaration and caches its effect analysis by ordered type arguments.
An unresolved error or a callback-bearing specialization retains the conservative check even when a scalar call came first.

A concrete enum error with scalar arguments and scalar payloads permits a separate callback row on `Ok`.
The checker resolves every case in the declaring namespace and falls back to conservative checking for recursive, hidden or callback-bearing payloads.
A mapper can translate between two eligible error enums without losing the success callback.

Optional native references now contribute inferred host rows for required options, optional arguments and defaults of `None`.
A known absent argument supplies an empty row during substitution while an unknown callback still requires the concrete check.
The checker also specializes required native references with scalar signatures.

The checker preserves callback targets when `try/result` or `try/option` unwraps a callback before returning it again.
It keeps mapper and fallback effects at the propagation site.
Calling the unwrapped callback before returning it charges both construction and invocation.
Type queries also show call rows for required native references alongside closure inputs.

The checker infers an invocation row on the success payload of a standard result with a scalar error.
It preserves setup on the error branch and uses the enum summary to recover callback targets after a match.
Imported factories specialize independently at each call and an unknown success payload prevents a partial row.

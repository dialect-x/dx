# Rows for inputs and paired results

[Specification](../../spec.md) · [Higher-order effects](index.md#higher-order-effects) · [Glossary](../glossary.md)

A `(call f)` entry allows the helper to invoke its named callback parameter `f` directly or through forwarding helpers.
The parameter can be a function, a native function reference or a standard option containing either.
A `(call (get h run))` entry permits the same callback types in an immutable field `run` of parameter `h` without its own bound.
A path such as `(call (get (get h left) run))` can traverse multiple immutable fields visible from the declaration.
For a standard result field, a trailing `Ok` or `Err` restricts the grant to that case and requires a callback in its payload.
The opposite case remains reachable and invoking its callback requires a separate grant.
A grant for the entire field overlaps either case and repeating any grant is an error.
Each path needs its own entry even when two paths select the same field on different parents.

The report names the parameter followed by each field in selection order.
For example, `(callback "h" "left" "run" (path "invoke"))` identifies the dependency of `invoke`.
When following a parameter through a recursive helper, the checker stops a path that repeats a selection site at the same type.
Separate written selections of the same field remain distinct.
A report requested outside an opaque record’s namespace leaves calls through hidden fields unresolved.
Reports name the original parameter when its payload is invoked under a pattern binding.
The checker resolves the binder by its parameter slot and follows the actual callback when checking each bounded caller.
A local binding with the same spelling has its own identity.

Each caller must cover the reachable imports even when another caller allows more.
Bounds neither retain unused imports in a command nor grant access at runtime.
The checker follows immutable aliases and diagnoses a path to an imported operation or an unresolved call.
It tracks known callback arguments through generic helpers, named arguments and recursive calls.
For example, a bounded caller can use `array/map` with a text transformation chosen by `if` or `match`.
The checker follows arm results through local bindings and the final expression of `do`.
It checks the match input, guards and intermediate expressions independently.
For `(select a b flag)`, evaluation proceeds through `a`, `b` and `flag` in order even when the result is discarded.
Only `a` and `b` supply possible callbacks.
A later invocation depends on both targets when the condition is unknown.
When the condition has a known final boolean, the checker follows only the selected callback while retaining the effects of evaluating all three operands.
A direct `Some` pattern on `option/T` carries known callback targets through aliases and forwarding calls.
Omission and explicit `None` contribute no target, while an unknown payload leaves an unresolved call.

For a locally constructed record the checker follows immutable callback fields through direct reads, local aliases and named helper arguments.
It revisits a helper when a field changes targets, including when two fields exchange callbacks.
It selects the field by declaration and checks every initializer in the construction.
A field can hold another record, including a different instantiation of the same generic record.
The checker reuses comparisons of shared subtrees and stops at a repeated concrete type on a field path.
Without a declared field bound, invoking a callback through a mutable link or an unknown record remains unresolved.

For a known enum or record constructor the checker follows nested case and record patterns before inspecting the guard and body.
An `:as` alias keeps the projected value while the inner pattern introduces its own names.
The enum declaration, case index and original payload positions distinguish visits even when the callbacks are identical.
An incompatible case supplies no target to a callback binder.
For `:or` patterns the checker aligns binders by name and combines their possible targets across alternatives.
A whole record or enum retains its known fields and payloads for later use in guards, arm bodies and helper calls.
An excluded alternative imposes no constraint on the other alternatives.
An alternative whose callback source is unknown still contributes an unresolved call.
A matching case with an unknown payload still leaves an unresolved call.
The checker inspects every initializer and the guard and body of each reachable arm.
A complete set of possible cases can exclude a tag or a nested payload pattern independently of the other arms.
An unknown alternative keeps every case reachable until more information is available.

A named factory can return a callback, record or enum through local bindings, the final expression of a `do` or a call to another named factory.
Calling a returned function or native reference follows the target at the point of invocation.
A generic identity function preserves the caller’s callback dependency, including when the caller passes the result to another helper.
For `if`, `match` and `select`, the checker keeps every possible enum case and combines callback targets by immutable field and payload position within each case.
A branch that constructs `Skip` leaves the callbacks of `Use` unchanged, while a branch that constructs `Use` with an unknown payload prevents a proof about that payload.
Expansion stops at recursive calls and reuses completed field summaries for matching types and callback arguments.
For factories without a result bound the checker specializes each call separately and inspects factory initializers.
A final lambda that forwards its parameters unchanged to a named function or captured callback transfers the target’s effects to invocation.
The checker recognizes these lambdas separately in each result arm of `if`, `match` and `select`.
A choice saved in an immutable local keeps those invocation effects when returned through aliases.
A branch that returns early bypasses later calls to the saved local.
It also follows the payload of `Some` when the result is a standard option of a callback.
An absent case adds no invocation effects, while an unknown payload prevents inference of a complete result row.

For `result/T` with two unbounded callback types, infer a row per case when each final path constructs or forwards a result with identifiable callbacks.
Each `try/option` unwraps one layer of a forwarded result.
An early absence produces `None` at the outermost layer of the enclosing function.
A known `Some` excludes that exit even when its payload is itself `None`.
Include guarded returns in sequences and bindings when the checker can follow both the return and the continuation.
Keep setup in the call row and charge the caller for each callback it may invoke.
Include propagated failures and option fallbacks in the error row.
A forwarding lambda in a propagated error can defer its effects when the operand has a data-only success type or two unbounded callback types with identifiable targets.
Collect nested propagation sites independently within the enclosing function.
An inner failure skips later setup and the outer mapper.
Check explicit returns separately and stop collecting at a lambda boundary.
Use the same targets when resolving the unwrapped success in local bindings and inline constructors.
Charge the success callback to construction if invoked there and include its row in each case that returns it.
Evaluating the operand and invoking an error mapper still count toward construction.

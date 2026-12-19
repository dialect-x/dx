# Rows in recursive collections

[Specification](../../spec.md) · [Higher-order effects](index.md#higher-order-effects) · [Glossary](../glossary.md)

When an aggregate result depends on a predicate call, the [host effect checker](../../spec.md#row-polymorphic-host-effects) can select a branch if every known target returns the same boolean literal.
This includes named functions, inline lambdas and predicates ending in a literal after setup.
An early return can bypass the literal and prevents that proof.
The [filter model](../../verify/traversals.md#folds-filters-predicates-and-search) checks callback identities and the calls made while constructing and filtering the input.

The [host effect checker](../../spec.md#row-polymorphic-host-effects) follows callbacks through `list/take` and `list/drop` with known inputs and literal counts.
A helper can compare a known count with a signed integer literal and pass a positive count minus one to its recursive step.
A shrinking input still has to justify the recursion.
Unknown counts retain both possible branches and setup effects still apply.
The [slice model](../../verify/traversals.md#slicing-concatenation-and-reversal) compares the selected callbacks with executed Wasm.

The [host effect checker](../../spec.md#row-polymorphic-host-effects) follows callback groups through `list/concat`.
A nested fold can work on an element type of the enclosing collection.
A forwarding lambda preserves the named helper’s parameter slots even when arguments are reordered.
The [concatenation model](../../verify/traversals.md#slicing-concatenation-and-reversal) compares each selected element with an append chain and a fold over independently ordered groups.

The [host effect checker](../../spec.md#row-polymorphic-host-effects) tracks callbacks through `list/reverse` and equivalent folds.
A fold can grow an immutable accumulator while consuming known children of its input.
Invoking the reversed head requires only the last callback’s permissions, while setup calls still count.
The [reversal model](../../verify/traversals.md#slicing-concatenation-and-reversal) checks every position and one past the end with both inline and named steps.

The host effect checker tracks optional callbacks returned by a search such as `list/find`.
A recursive search may continue when the next input is a known child of the matched value.
Unknown tails and repeated inputs still prevent a proof.
The [search model](../../verify/traversals.md#folds-filters-predicates-and-search) distinguishes invoking an element inside the predicate from invoking the selected callback later.

The host effect checker follows transforms that invoke callback elements in `list/map` and predicates passed through `list/any`, `list/all` and `list/filter`.
It distinguishes a direct call inside the traversal step from storing a callback for later.
Setup calls still count when the list is empty.
The [traversal models](../../verify/traversals.md#folds-filters-predicates-and-search) check mapped values in order and compare possible host effects with actual calls under several predicate thresholds.

The host effect checker follows inline and saved steps through `list/fold` and `list/for-each` over finite lists of callbacks.
It checks the body with the element supplied at each invocation.
An empty traversal skips the step, while invoking a callback from an unknown tail still requires a proof.
The [traversal model](../../verify/traversals.md#folds-filters-predicates-and-search) compares named, inline and saved steps with Wasm execution.

The host effect checker follows finite chains of enum payloads through immutable constructors and known branches.
Repeated `list/tail` calls can select a callback at any known position without requiring the effects of its siblings.
The [list model](../../verify/traversals.md#delayed-payloads-and-list-tails) checks both branches of a choice between equal-length lists with different closures.
Cached case depth rules out unequal shapes before comparing their contents.
Recursive construction and substitution of unknown tails retain conservative checks.

A helper such as `list/prepend` can forward a callback unchanged into an immutable enum payload.
The host effect checker follows immutable aliases and argument positions through generic helpers.
The [effect model](../../verify/traversals.md#delayed-payloads-and-list-tails) compares direct constructors with helpers that reorder their inputs.

The host effect checker separates constructing a list of closures from invoking its head.
A direct lambda in the final returned enum constructor keeps its lexical bindings until the caller invokes it.
Other arguments still run during construction.
The [effect model](../../verify/traversals.md#delayed-payloads-and-list-tails) compares list heads and independent payloads with actual Wasm calls.

[Callback rows](../../.claude/skills/dx/references/language/shared-rows.md#values-in-callback-rows) support immutable recursive data such as `(list/T i32/T)`.
Optional callbacks can infer a row over these values and written helper contracts can carry them between calls.
The [effect model](../../verify/helper-rows.md#event-callbacks-and-enum-errors) checks closures and native references over a recursive enum.
The [editor checks](../../tests/check-session.mjs) change a dependency from plain recursive data to a type carrying a callback and back.
They also compare inferred types, runtime host calls and missing permissions for `list/map` and `list/filter`.

# Defaults, call arguments and constructors

[Documentation](../../../../../docs/index.md) · [Compiler inspection](../lookup.md) · [Glossary](../../../../../docs/glossary.md)

For defaults, run `./dx run --read-dir . compiler/lookup.dx --std --entry compiler/source.dx body load`.
The printed arrow includes the trailing boolean.
Direct calls may omit it or name it with `:standard`.
Use `call/plan` to inspect written values and omitted slots.
Keep supplied arguments in written order and look up each parameter by its slot.
Trace bare references through `check-operands` for fixed signatures, local receivers and immediately applied lambdas.
A later callback slot can resolve an earlier use of the same binding or an alias.
Use `infer-inputs` for generic retries that depend on type variables.
Test a callback inside a sequence with an unconstrained result because an expected result can hide a missing input hint.
Trace positional arguments through [call/positional-inputs](../../../../../compiler/call.dx).
It numbers slots from zero after skipping the callee and any `apply` marker.
Check the nullable label on `call/Input` and `body/Argument` for the original keyword token.
A missing label can mean a supplied positional value or a default, so inspect the `omitted` flag separately.
Only direct calls wrap optional payloads and insert omitted values.
A stored function and `apply` take the complete arrow.

Explicit calls put the type arguments in the call head.
For example, `((list/empty Frame))` has one type argument and no value arguments.
Use `_` for individual unknowns, as in `((pick i32/T _) 1 true)`.
Nested holes such as `(-> _ _)` can resolve independently.
The numeric subset includes `i64/literal` with signed decimal or unsigned hexadecimal text, `f64/reinterpret-i64`, `f64/from-i32`, `i32/truncate-saturating-f64` and `f64/=`.

For nested calls, run `./dx run --read-dir . compiler/lookup.dx --std --entry compiler/coverage.dx body expand strings product`.
In `expand`, the result of the outer fold guides the inner empty list.
In `strings` and `product`, the callback signature supplies the option declaration while the payload determines its element type.
Use `body branch sibling-hint learn-siblings collect-arms finish-inputs` on `compiler/body.dx` to trace deferred expressions.
Use `inference/progress` to retry pending callbacks when a binder gains a concrete type or a partial shape becomes more specific.
Counting occupied slots alone misses a refinement from `Step A B` to `Step i32/T B`.
For generic arguments, record concrete bindings before the attempt and the guide revision after it.
This lets another argument trigger a retry without making an unresolved nested call repeat its own work.
Test the same alternatives under both an `if` and a generic function that accepts one shared type.
Test arm permutations in separate functions because a shared enclosing choice can supply evidence that masks an order dependency.
Include a cycle with no known input to check termination.
In `named-call`, preserve a partially inferred nominal result when specialization still needs an argument.
Check that two factories can supply complementary slots and that a bare result variable still needs independent evidence.
Only use a partial constructor as evidence for the expression that produced it.
Check the form identity in `partial-result` so an unresolved nested argument cannot supply the outer result type.
When that check succeeds, retry a call if the sibling fills an open slot in its result.
Use the syntax checks in `gains-evidence` only for expressions that have no partial result yet.
Follow `signature/open-type` and `annotated` for holes in local annotations and `as` expressions.
Each written hole has its own token even when an alias reorders or discards arguments.
Use `inference/require-complete` when a diagnostic needs the first missing binder.
Test an alias that keeps its first argument alongside one that keeps its second argument to distinguish identical `_` spellings.
For constructor queries, follow `constructor-result` in `compiler/body.dx`.
Check the owner name, case name and each hole separately.
A definition can resolve through name lookup even when the cursor never received the instantiated type.
Report local constructor holes again after repeated operands have unified their types.
The binder can belong to the declaration, so report the type at the original argument token before expanding aliases.
Check the whole owner and individual arguments separately with `type --select (atom _)` in a checker session.

An immediate `apply` of `variant/fn` uses `make-variant` with the payload starting at slot two.
Direct `variant` starts at slot three.
Keep both spellings in `gains-evidence` so an omitted owner can learn from a sibling and supply the missing payload type in return.
For a delayed local case reference, follow `local-callback` into ordinary lambda specialization.
Run `./dx test --compiler FILE.wasm tests/variant-functions.test.dx` and `node tests/signatures.mjs --exports` to compare immediate and direct construction byte for byte.

Direct calls and `apply` infer type arguments through arrays, named types, aliases and callback signatures.
An earlier argument can supply the expected type of a later one.
An expected result can fill in missing type arguments.
A generic function used as a value needs enough evidence from the callback type to resolve its own parameters.
Follow `inference/partial` and `inference/collect-result` when a known callback input determines an unknown output.
For example, this checks a call in which the list and predicate determine the type of the empty accumulator.

```sh
./dx run --read-dir . compiler/lookup.dx --std --entry std/list.dx body filter
```

Trace `delay` and `target` in `compiler/body.dx` for a plain alias of a generic declaration.
A `Generic` local retains the declaration and each use runs ordinary specialization.
For forwarding lambdas, follow `forwarding` and `applied-lambda` to see how the declared slots guide the caller’s arguments.
Run `./dx test --compiler FILE.wasm tests/vector.test.dx tests/generic-apply.test.dx tests/parameters.test.dx tests/enum-defaults.test.dx`.

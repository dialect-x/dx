# Partial types and callback inference

[Documentation](../../../../../docs/index.md) · [Type checker regression cases](../typing.md) · [Glossary](../../../../../docs/glossary.md)

Treat [inferred private results](../../../dx/references/language/pipelines.md) as signature dependencies.
Use [`signature/has-hole`](../../../../../compiler/signature.dx) to detect inference in nested annotations, including when selecting body spans for reuse.
When changing what can be inferred from a body, test a body-only edit that changes the result under an unchanged caller, both generic and concrete.
Compare fresh and resident diagnostics after the edit and after repair.
Cache structural annotations only.
Check that resolving them with the original generic bindings reproduces the inferred type, especially when a parameter shadows a concrete type name.

For [partial local annotations](../../../dx/references/types/partial.md) and [ascriptions](../../../dx/references/types/partial.md#partial-type-ascriptions), check direct and nested failures separately.
An empty literal used as the initializer can point to the binding’s missing element type.
Preserve the inner diagnostic when an unrelated nested literal fails.
For alias conflicts, trace the failing type through substitutions to the caller’s written argument before falling back to the alias name.
Test a reordered argument and a component fixed by an imported alias so an error cannot silently move into the dependency.
Run `node tests/check-session.mjs --compiler FILE.wasm --annotations` across repairs.
Keep nested ascriptions on the checker work stack.
The Wasm suite checks 12,000 nested annotations around one observable call.

When testing inference from a partial result, compare a function whose return type spells out a nested record with one that forwards the entire record through a single type parameter.
Use an empty array inside the record so a lost hint is observable.
Run `./dx test tests/partial-locals.test.dx`.
Also test a compound operand such as `(pair/T A B)` with only `A` known.

When changing result inference, run the same body with a bare hole and a partially written result.
Move the only concrete evidence between an early return and the final expression.
Check that removing it points back to the written result hole.
See `tests/partial-locals.test.dx`.

For branch inference, collect evidence from checked results.
A typed expression after an unconditional exit can look like a valid sibling when inspecting syntax alone.
Test a sequence that returns before an incompatible tail and verify that the surviving arm keeps its own type.
Run `./dx test tests/partial-locals.test.dx`.

For partial annotations, follow [`signature/open-type`](../../../../../compiler/signature.dx) into `signature/type-form` and preserve the reader’s underscore token for each inferred slot.
Test a missing payload through the CLI and query two distinct holes in a generic body after multiple specializations.
When combining hints, check the inferred signature against each original annotation.
Include a reordered alias and an unused alias parameter so expansion cannot silently discard a constraint.
For a returned local, keep the original annotation for checking the completed initializer and reporting its holes.
Test both the unresolved position and the resolved types with distinct input and output types.
Run `./dx test --filter 'returned partial local' compiler/body.test.dx` and `tests/commands.sh local-inference` for the partially annotated local in `tests/step-inference.test.dx`.

When changing retries, nest a result that stays ambiguous under the supplied hint as well as one the hint resolves.
Use a cursor on an initializer token and `symbol/report-count` to detect repeated visits independently of machine speed.
Run `./dx test --filter 'nested sequence results' compiler/program.test.dx` and include an incompatible final value after an early exit in [partial locals](../../../../../tests/partial-locals.test.dx).

## Callback inference

Run `./dx test --filter 'nested callback' compiler/body.test.dx compiler/pipeline.test.dx` for nested parameter conflicts and receiver queries.
Use `node tests/signatures.mjs --compiler FILE.wasm --siblings --quick` to check inference from sibling expressions.

A pending generic callback can share the declaration and its written local constraints.
Keep unfinished hints borrowed from the caller out of this evidence.
Otherwise a function from `T` to `(array/T T)` passed twice to parameters of type `(-> A A)` can grow the same array type on every retry.
Run `./dx test --filter 'partial declaration reference' compiler/body.test.dx tests/generic-apply.test.dx`.

When a sibling supplies a missing input, use the retried branch for any remaining diagnostic.
Keep an exiting body's control flow separate from the inferred result in its callback signature.
Run `node tests/check-session.mjs --compiler FILE.wasm --exits` to compare edits.
Keep both arms reachable through an exported function parameter.
Run `tests/commands.sh local-inference` to exercise the normal path and the mapped trap when changing exit handling.

Each call checks operands in source order and uses evidence from earlier operands to infer later ones.
Regression tests execute 100 nested type-ascribed `pair/make` calls and exercise 4,000 nested generic calls, including early return and a diagnostic for an invalid innermost operand.

When generalizing [local lambdas](../../../dx/references/types/lambdas.md), check repeated calls in both orders, under a constructor and across a shadowing binder.
Check an escaping use separately.
For reordered calls, include a three-way rotation with distinct types.
A swap is its own inverse and cannot expose a reversed mapping.
Compare the binding and call types after a body-only edit with `tests/commands.sh callback-edits`.
Keep the decision about which uses refer to a binding independent of whether the surrounding operation supplies an inference hint.
For a lambda that returns a parameter directly, check the call in both arms of a conditional with an incompatible sibling.
The conflict belongs to the conditional even when the enclosing function fixes the result type.

When changing constructor diagnostics, run `node tests/check-session.mjs --compiler dx.wasm --constructors --exits --bindings`.
Check both a written alias with reordered parameters and an anonymous case guided by a hole in a lambda parameter.

When a lambda reuses a parameter, test with more destination positions than inputs.
Check the last occurrence with a type query, compare the lambda and target arities and use a side effect to confirm one evaluation per argument.

For inference from sibling arguments, test an unannotated local initializer so the function result cannot supply a hidden hint.
For result-driven inference, remove the sibling value and change only the result annotation.
When a transparent wrapper forwards an expression’s result, use `tail-error` to carry partial type evidence from that expression to the wrapper.
Test two result arms that each determine a different type argument, then wrap just one arm and check that inference still succeeds.
Compare the same lambda inline and bound by `let`.
When looking ahead through aliases, rebind the source name to a different type after creating the alias.
Check the captured value and the call argument separately, then substitute a dependent initializer to test for circular inference.
For [generic callbacks](../../../dx/references/types/callback-choice.md#partially-known-callback-results), place the argument supplying a result type before and after a lambda whose input types are already known.
Check a callback choice on its own and inside a generic call or constructor.
Try both a known input and an open input that only a sibling can supply.
Check [complementary results](../../../../../tests/callback-results.test.dx) across two deferred operands so finishing the first body too early cannot go unnoticed.
Check a failing import through an alias and assert the original token’s spelling and position.
Keep that token intact until lookup when the checker needs it for diagnostics.

For type queries on helpers with fixed operands, check the binding and a concrete call.
Ordinary numeric literals have no query anchor.
Before adding observations for a new token kind, verify that the reader retains its source position and the resolver preserves its identity.

For [callback inference benchmarks](../../../../../bench/callbacks.md#callback-inputs-in-the-resident-checker), exercise deep initializers on the default stack with `bench/callback-input.sh`.
Optimized execution can hide stack growth.
Test a flat chain of bodies and a chain nested in initializer position.
Interleave bindings with effectful `do` prefixes to expose recursion between checker paths.
Run `tests/commands.sh command-exports` to verify order and early exit.

When inferring callback dependencies, collect evidence from checked arms in their lexical scopes.
Test a pattern variable shadowing a global and verify that checking order preserves runtime argument order.

When deferring [array elements](../../../dx/references/standard-library/arrays.md) or generic operands, check which parameters the pattern uses.
Counting bindings can mistake an unrelated enclosing type parameter for evidence.
Run `./dx test tests/partial-arrays.test.dx` for a generic function whose first lambda needs a later callback.

For deferred calls, test two nested calls that each supply a missing type for the other.
Compare runtime behavior with explicitly typed code.
Inference order can change internal Wasm type numbering.
To check that editor queries preserve emitted code, compare the same source with and without the query.

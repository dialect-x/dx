# Calls, constructors and pattern inference

[Documentation](../../../../../docs/index.md) · [Compiler testing](../migration.md) · [Glossary](../../../../../docs/glossary.md)

For labeled calls, reverse two arguments with conflicting types to verify which parameter determines inference.
Inspect the typed arguments separately to confirm they keep source evaluation order.
Check that defaults use declaration tokens, omitted values provide no inference evidence and optional payloads wrap once.
Compare a direct call with `apply` and a stored function.
In `named-call`, keep the diagnostic label for value arguments separate from the name used to specialize a native reference.
Let `specialize` choose the first unsolved binder even when the reference has no contextual type.
Keep the resulting demand retryable so a sibling can supply a signature.

After changing compiler imports, check each affected module as an entry file as well as through `compiler/lookup.dx`.
A cycle back to the entry can give one declaration two identities.
For cross-compiler fixtures, load the compiler sources once and import the module under test from a separate adapter.
See `checkSymbolIndex` in `tests/signatures.mjs` for sharing nominal types across a cycle without maintaining a second dependency list.
Pass the opaque index between independently emitted dX modules and check lookup answers.
For shared enum inputs, construct each case from its declaration so a new case cannot silently leave a hand-written Wasm type out of date.
Run `node tests/frontend.mjs ADAPTER.wasm` to check reader diagnostics and symbol lookup.
Keep function header checks above the shared type resolver so default validation can use enum lookup without a cycle.
Use `declaration/Binding` for projected names and `declaration/Parameter` for incoming arguments.
Importing the function checker from the pattern checker would introduce a cycle through destructuring.

For explicit calls, compare the caller’s written type token separately from the callee’s declaration.
Test two holes in one annotation with distinct inferred types.
When both value and type arguments are wrong, check value arity first, then type arity, then resolve the written types.

When deferring an argument or literal element, preserve its original position in the typed operands.
Check both the result type and the operand order in `body.test.dx`.
Use distinct caller and callee binders with the same spelling to catch accidental capture.
For array literals, compare the one-based element number and the source position on a mismatch.

For propagation, compare a successful operand with a different enclosing success type.
Include a generic operand in a discarded position so no success hint can mask missing error inference.
Check that an unresolved outer type variable never becomes evidence for a concrete inner specialization.
Check the return target on the typed node inside a lambda and verify that a mismatched error names the lambda.
Check an early exit in the first arm with no contextual type.
The first arm that can produce a value should determine the type.

Run `node tests/signatures.mjs --siblings --quick` for callback inference before the self-build comparison.
Check both arm orders and a case where neither result is known.
A later result can complete the function type while its parameter annotation conflicts with an earlier input.
Assert the source position of the conflicting annotation as well as the expected and actual types.

For lambda annotations, reuse the enclosing signature’s `body-context`.
Test a type parameter that shadows a named type and a private type inside a public function.
Both should resolve locally.
Keep the separate negative test for exposing a private type in a public signature.

For record fields, check opacity before examining field names.
For writes, check for an exact immutable field before filtering suggestions to mutable fields.
Compare declaration tokens across reads and writes and use different type arguments on the same record.
Exercise a field whose type mentions both a local declaration in the defining file and a caller type parameter of the same name.
Check the checker itself with `./dx run --read-dir . compiler/lookup.dx --std --entry compiler/body.dx body arrow`.

For bare record constructors, resolve the declaration by name before collecting type arguments.
A caller’s type parameter can have the same spelling as the record.
Compare two different instantiations in one body and check the field declaration token across `new` and `get`.

For deep constructors, run `tests/run-wasm.sh depth cli-diagnostics` and repeat `depth` with the adapter.
Put the recursive child inside `ref/nullable` and use a generic field in the same test.
Keep the checker and emitter on their constructor stacks across this conversion.
Reuse `signature/substitution` when forwarding an inferred argument so each field keeps its written token without adding a wrapper at every level.

For named construction, test three orders separately.
Declarations determine field indices.
Source order determines evaluation.
Inference may need a later argument first.
Check defaults using the declaration’s type parameters before specialization.
A concrete call can otherwise hide an invalid generic default.
Inspect the typed tree for optional fields because the stored result type alone cannot detect a second wrapper.

For enum cases, check that a nullary default can construct a case opaque to the caller when the record and enum share a namespace.
A direct call outside that namespace must fail without exposing candidate names.
Compare the position of the `:default` marker separately from the case token of an explicit constructor.

For match changes, compare usefulness and missing cases with the independent boolean truth tables and integer enumeration in `compiler/coverage.test.dx`.
Include an overlapping pair of patterns that covers each column separately but leaves a particular combination unmatched.
Guarded arms must be reachable but add no coverage.
Within one `:or`, earlier alternatives still cover later ones.
Check a redundant choice with different bindings to verify that reachability wins over binding compatibility.
Test choices in two sibling fields against a previously covered combination.
Check binder identity in guards, bodies and fallbacks, including a shadowed outer parameter of the same type.

For text coverage, test equal literals with different source escapes.
Use an enum payload with a second field to check that a literal and a wildcard can cover different parts of the same row.

For integer coverage, exercise both signed endpoints and a gap of one value.
Compare missing cases at the top level and inside a payload.
Keep a test where overlapping ranges cover different values of a sibling field.

For record and array patterns, distinguish binding order from coverage order.
For a match with one uncovered combination, assert the reported pattern and check that adding it as the last arm makes the match exhaustive.
Include a constructor with a constrained payload next to a constrained sibling field so a misplaced wildcard cannot pass unnoticed.
Reverse the labels in a duplicate arm and check the original binder identities separately.
Compare exact lengths and prefixes through one element beyond the longest pattern.
Include an unconstrained product before a constrained sibling, such as `(P (:array :rest) true)`.
The missing case should identify the sibling’s `false` value.

For generic calls, check the same bound on an inferred call, an explicit call and a function reference.
Resolve the bound in the callee’s namespace, each parent in its declaring namespace and diagnostic names in the caller’s namespace.
Use two unrelated traits with the same name and a caller with two distinct type parameters to catch accidental matches.
A diamond must share the common parent within each parameter while keeping the parameters separate.

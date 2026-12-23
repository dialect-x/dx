# Traits and associated types

[Documentation](../../../../../docs/index.md) · [Type checker regression cases](../typing.md) · [Glossary](../../../../../docs/glossary.md)

After changing trait diagnostics, run `tests/commands.sh signature-queries implementations-emission`.
When a diagnostic intentionally gains detail, assert the exact dX message and location.
Give method and implementation parameters different names and import the required trait through an alias.
Rename just the declaration binder in a resident session and check that the diagnostic changes before restoring the bound.

When changing [trait evidence reuse](../../../../../docs/spec/trait-pass.md), run `./dx test --filter 'trait evidence'`.
Exercise an unconstrained call before a constrained call on the same receiver and compare an imported implementation edit against a fresh check.
The first success must leave the later constraint and its source location intact.

For [associated types](../../../dx/references/types/traits.md#associated-types), check a method with its own type parameter and one whose signature depends only on the receiver.
Query both labels in an imported implementation.
In an unused generic function, try passing an item between two independently bounded receivers and require a type error.
Run `./dx test tests/associated-types.test.dx`.

For associated type inference, make the first argument of a function type match and its result conflict with the same variable.
Check both receiver positions with an untyped callback and repair only the imported implementation.
Compare a call in result position with the same call discarded by `do`.
In `infer-inputs`, learn from earlier receivers before `inference/with-result` copies the bindings for a contextual hint.
Only the copy may learn from a receiver supplied by the expected result.
Run `node tests/check-session.mjs --compiler dx.wasm --items` for those edits and `node tests/signatures.mjs --associated --quick` for execution and rejection checks.
Omit `--quick` to check the self-built emitter too.
For an existing candidate, run `node tests/signatures.mjs --compiler FILE.wasm --associated` without `--quick`.

For [packed views](../../../dx/references/types/views.md#packing-a-view-with-fixed-associated-types), substitute only the associated types visible to the trait that declares each method.
Test a parent whose method returns a nominal type with the same spelling as a child's item.
Also shadow a closed method argument with a generic view parameter.
Run `./dx test tests/trait-views.test.dx`.

For direct `Self` results, [view expansion](../../../../../compiler/view.dx) calls the pack function with the enclosing view parameters and the hidden concrete type.
Use the child packer even for methods declared on a parent.
For `(option/T Self)` and `(result/T Self E)`, resolve the wrapper in the declaring namespace and qualify it for the packing namespace.
Keep the method call inside a single `try/option` or `try/result` operand and specialize the error type separately.
Test an alias collision between namespaces and verify both call counts and the identity of a reference error.
For an [unfold step](../../../dx/references/types/views.md#iterating-from-a-packed-cursor), resolve both the option and pair in the declaring trait.
Bind the returned pair once and pack only its second field.
Verify the original item's identity and call counts after exhaustion.
For a fallible step, propagate the outer result once before matching the option.
Check that a child view retains its methods on the successor and that an error keeps its identity.
Exercise constructor aliases in the declaring namespace and reject lookalike types in every wrapper position.
Run `tests/commands.sh --compiler "$(node tools/local-compiler.mjs)" packed-view` for dispatch and rejection cases.
Run `node tests/signatures.mjs --views` to compare the two generations of the dX emitter.
When a previously rejected signature becomes valid, check the shared rejection cases for an obsolete expectation and keep a nearby invalid case.

For [bound methods](../../../dx/references/types/methods.md#binding-an-instance-method), check the receiver binding outside the lambda and one distinct token per forwarded parameter.
Keep synthetic tokens at zero width so editor queries reach the source label.
For [method references](../../../dx/references/types/methods.md), forward every declared parameter and check a zero-argument static method to catch an accidental receiver offset.
Run `./dx test --filter method compiler/body.test.dx` for binder identity and the `packed-view` command group for runtime behavior, bounds and imported method queries.
For immediate application, keep the outer call span for emission and the inner method label for editor queries.
Count only the arguments written after the binding in `apply` diagnostics.
Run `node tests/signatures.mjs --views --quick` to compare the emitted bytes with direct calls.

When delaying a method reference, distinguish an unknown receiver from a known receiver with unresolved method parameters.
For an unknown receiver, check that the method is an instance method before interpreting the first argument as its receiver.
For a known receiver, retain the partially resolved callback signature and its defining scope.
Check the call arguments in the caller’s scope and recheck all fixed parts of a partial annotation after specialization.
Exercise both paths with a conflicting fixed slot in a local callback annotation.
Test a repeated method parameter against conflicting input and result annotations while a different parameter is still open.
An exiting argument supplies no type evidence and must leave the diagnostic at the original method label.

For [type projections](../../../dx/references/types/traits.md#naming-an-associated-type), check a projected argument before its receiver and a callback that supplies the receiver in its own result.
Early unification can leave a nested projection unchecked.
Require a mismatched callback input to fail after substitution and check source order with `./dx test tests/projections.test.dx`.

For [generic trait methods](../../../dx/references/types/traits.md#generic-trait-methods), reuse the same parameter spelling on the receiver constructor and method, then instantiate them with different types.
Include an unused target that swaps the two.
Check both directions of bound enforcement with `./dx test tests/generic-methods.test.dx`.

Check [receiver patterns](../../../dx/references/types/receiver-patterns.md) with `./dx test compiler/overlap.test.dx`.
Test both declaration orders and a cycle through more than one parameter.
For variable-arity constructors, test both matching and overlap with shorter and longer signatures that share a prefix.
Identically named parameters in separate implementations are independent.
When testing a cycle, connect the parameters explicitly through matching positions and include a finite control case.
An unused implementation with only associated types can trigger layout creation even without a generic function.
Compare emitted WAT with and without that declaration in command and library modes.

When changing native receiver lookup, compare a direct implementation with one written through a type alias.
A named callback and an anonymous continuation created from it can carry the same declaration in `native-id`.
When both declarations are null, compare the parameter and result slots structurally as in the [signature tests](../../../../../compiler/signature.test.dx).
Check their kinds as well as declaration identity with the [receiver tests](../../../../../compiler/program.test.dx) and run `tests/commands.sh continuations-emission`.

For negative trait tests, define a local type that implements only the prerequisites.
Check the missing trait and receiver in the diagnostic.
This keeps the test valid when a primitive gains a standard implementation.

When a trait supplies a callback input through an associated type, test a receiver that lacks the implementation with both inferred and annotated lambda inputs.
Both calls should identify the missing implementation.
Check obligations against known receiver types only after inference stalls.

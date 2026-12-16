# Type checker regression cases

## Traits and associated types

After changing trait diagnostics, run `node tests/signatures.mjs --cross --types` to catch differences from the bootstrap before the full emission comparison.
When a diagnostic intentionally gains detail, assert the exact dX message and location and compare rejection with the reference where its wording differs.
Give method and implementation parameters different names and import the required trait through an alias.
Rename just the declaration binder in a resident session and check that the diagnostic changes before restoring the bound.

For [associated types](../../dx/references/types.md#associated-types), check a method with its own type parameter and one whose signature depends only on the receiver.
Query both labels in an imported implementation.
In an unused generic function, try passing an item between two independently bounded receivers and require a type error.
Run `moon test --filter '*associated types*'` and `./dx test tests/associated-types.test.dx`.

For associated type inference, make the first argument of a function type match and its result conflict with the same variable.
Check both receiver positions with an untyped callback and repair only the imported implementation.
Compare a call in result position with the same call discarded by `do`.
In `infer-inputs`, learn from earlier receivers before `inference/with-result` copies the bindings for a contextual hint.
Only the copy may learn from a receiver supplied by the expected result.
Run `node tests/check-session.mjs --compiler dx.wasm --cross --items` for those edits and `node tests/signatures.mjs --associated --quick` for execution and rejection checks.
Omit `--quick` to check the self-built emitter too.
For an existing candidate, run `node tests/signatures.mjs --compiler FILE.wasm --associated` without `--quick`.

For [packed views](../../dx/references/types.md#packing-a-view-with-fixed-associated-types), substitute only the associated types visible to the trait that declares each method.
Test a parent whose method returns a nominal type with the same spelling as a child's item.
Also shadow a closed method argument with a generic view parameter.
Run `./dx test tests/trait-views.test.dx` and `moon test --filter '*trait views*'`.

For direct `Self` results, [view expansion](../../../../compiler/view.dx) calls the pack function with the enclosing view parameters and the hidden concrete type.
Use the child packer even for methods declared on a parent.
For `(option/T Self)` and `(result/T Self E)`, resolve the wrapper in the declaring namespace and qualify it for the packing namespace.
Keep the method call inside a single `try/option` or `try/result` operand and specialize the error type separately.
Test an alias collision between namespaces and verify both call counts and the identity of a reference error.
For an [unfold step](../../dx/references/types.md#iterating-from-a-packed-cursor), resolve both the option and pair in the declaring trait.
Bind the returned pair once and pack only its second field.
Verify the original item's identity and call counts after exhaustion.
For a fallible step, propagate the outer result once before matching the option.
Check that a child view retains its methods on the successor and that an error keeps its identity.
Exercise constructor aliases in the declaring namespace and reject lookalike types in every wrapper position.
Run `tests/commands.sh --compiler "$(node tools/local-compiler.mjs)" packed-view` for dispatch and rejection cases.
Run `node tests/signatures.mjs --views` to compare the two generations of the dX emitter.
When a previously rejected signature becomes valid, check the shared rejection cases for an obsolete expectation and keep a nearby invalid case.

For [bound methods](../../dx/references/types.md#binding-an-instance-method), check the receiver binding outside the lambda and one distinct token per forwarded parameter.
Keep synthetic tokens at zero width so editor queries reach the source label.
For [method references](../../dx/references/types.md#passing-a-method-as-a-callback), forward every declared parameter and check a zero-argument static method to catch an accidental receiver offset.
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

For [type projections](../../dx/references/types.md#naming-an-associated-type), check a projected argument before its receiver and a callback that supplies the receiver in its own result.
Early unification can leave a nested projection unchecked.
Require a mismatched callback input to fail after substitution and check source order with `./dx test tests/projections.test.dx`.

For [generic trait methods](../../dx/references/types.md#generic-trait-methods), reuse the same parameter spelling on the receiver constructor and method, then instantiate them with different types.
Include an unused target that swaps the two.
Check both directions of bound enforcement with `moon test --filter '*generic trait methods*'` and `./dx test tests/generic-methods.test.dx`.

For [receiver patterns](../../dx/references/types.md#array-patterns-in-trait-implementations), compare overlap decisions with [independently enumerated substitutions](../../../../src/receiver-patterns_wbtest.mbt).
Test both declaration orders and a cycle through more than one parameter.
For variable-arity constructors, test both matching and overlap with shorter and longer signatures that share a prefix.
Identically named parameters in separate implementations are independent.
When testing a cycle, connect the parameters explicitly through matching positions and include a finite control case.
An unused implementation with only associated types can trigger layout creation even without a generic function.
Compare emitted WAT with and without that declaration in command and library modes.

For negative trait tests, define a local type that implements only the prerequisites.
Check the missing trait and receiver in the diagnostic.
This keeps the test valid when a primitive gains a standard implementation.

When a trait supplies a callback input through an associated type, test a receiver that lacks the implementation with both inferred and annotated lambda inputs.
Both calls should identify the missing implementation.
Check obligations against known receiver types only after inference stalls.
See [receiver diagnostics](../../../../src/repeated-impl_test.mbt).

## Patterns and fields

For [checked type patterns](../../dx/references/types.md#reference-patterns-and-checked-casts), track uncovered values of the tested type separately from all other types of its heap kind.
Run `./dx test tests/checked-patterns.test.dx` for same-layout records and `node tests/check-session.mjs --patterns --verify-cli` for imported field visibility and locations.

For [nullable matches](../../dx/references/types.md#nullable-values-and-reference-patterns), reuse a presence check only for the saved subject.
Run `./dx test tests/nullable-patterns.test.dx` with a null element inside a present array.
Use `moon test --filter '*nullable*'` to check both arm orders and the emitted null tests.

For [array patterns](../../dx/references/types.md#array-patterns), test shorter and longer subjects, including an empty nested array.
Establish the length before projecting elements.
Compare coverage with independent enumeration in `node tests/check-session.mjs --patterns`.
For prefixes up to length N, include length N + 1 to distinguish an exact arm from an open one.
Inspect the emitted Wasm for unnecessary reads or a copy of the ignored remainder.
On guard failure keep the length fact and forget mutable contents.
Test a stable alternative beside a mutable one and check both reachability and the missing case after mutation.
Check both a guard that replaces a reference and one that falls through after mutation with `./dx test tests/array-patterns.test.dx`.

For [packed record fields](../../dx/references/types.md#packed-fields), use `RecordDef::packed_max` for both the truncation mask and pattern bounds.
Reapply the bounds after a failed guard clears a mutable field’s value constraints.
Test a width-only edit on an imported generic record with `node tests/check-session.mjs --patterns --verify-cli` and run `tests/run-wasm.sh bytes` for every stored value.

For [byte patterns](../../dx/references/types.md#byte-patterns), check the storage range separately from the type of a binding.
Switch a warm match between `byte-array/T` and `(array/T i32/T)` with identical bounds.
Use `tests/run-wasm.sh bytes wasm-sections websocket` to check all 256 values, truncated headers and error precedence.
When replacing a binary parser’s length checks, mutate each byte of each truncated prefix and compare both the error kind and offset.

## Reference casts

When widening concrete cast eligibility, check `TypeEnv::is_abi_value` too.
It also governs function imports, indirect calls, both result fields, globals and tags.
For changes to array element identity, run `moon test --filter '*array*'` alongside the element-specific tests.
Test both result positions with independent modules.
Change only one result in negative link tests so a parameter mismatch cannot mask a missing check.
Run `tests/run-wasm.sh packed-refs` for the packed types.
In a dX provider, use `export/values` for a zero-result host import.
An ordinary `unit/T` function returns an i32.

For callback casts and patterns, keep `ref/test`, `ref/cast` and `:is` on the same eligibility rule in `src/nullable.mbt`.
Verify the match across independently compiled modules with different type declaration orders.
Include a mismatch confined to an inner argument or its nullability.
For a recursive signature, also test a direct export and import without a local typed reference.
Taking a reference can hide an incorrect implicit Wasm signature.
See [checked casts](../../dx/references/types.md#reference-patterns-and-checked-casts).

When changing native reference inference, check both `ref/func` and `ref/values` through an imported alias and `cont/new`.
For partial signatures, put the only known slot between two unknowns and check a callback choice whose condition mutates a later argument’s input.
Compare function identity across the factory, global, table initializer and element segment.
Use boolean and integer specializations to detect accidental sharing of a Wasm signature.

## Recursive types

[Growth checking](../../../../compiler/growth.dx) connects the defining parameter of a record or enum to each parameter that receives it.
Use the resolved declaration and binder position so import aliases and repeated names cannot change parameter identity.
A wrapping edge requires a return path to the same parameter before it can imply infinite specialization.
Test a parameter swap, a constant replacement and an array on either side of a recursive type application.
Run `./dx test compiler/program.test.dx` and `node tests/check-session.mjs --compiler FILE.wasm --cross --growth` to cover declaration checks and edits across files.

## Private functions and partial types

Treat [inferred private results](../../dx/references/language.md#inferred-private-results) as signature dependencies.
Use `first_type_hole()` to detect inference in nested annotations, including when selecting body spans for reuse.
When changing what can be inferred from a body, test a body-only edit that changes the result under an unchanged caller, both generic and concrete.
Compare fresh and resident diagnostics after the edit and after repair.
Cache structural annotations only.
Check that resolving them with the original generic bindings reproduces the inferred type, especially when a parameter shadows a concrete type name.

For [partial local annotations](../../dx/references/types.md#partial-local-annotations) and [ascriptions](../../dx/references/types.md#partial-type-ascriptions), check direct and nested failures separately.
An empty literal used as the initializer can point to the binding’s missing element type.
Preserve the inner diagnostic when an unrelated nested literal fails.
For alias conflicts, trace the failing type through substitutions to the caller’s written argument before falling back to the alias name.
Test a reordered argument and a component fixed by an imported alias so an error cannot silently move into the dependency.
Run `node tests/check-session.mjs --annotations --compare-acceptance dx.wasm --diagnostic-diff` to compare locations and inferred types across repairs.
Run `moon test --filter '*partial locals*'` and `moon test --filter '*ascription*'`.
Keep nested ascriptions on the checker work stack.
The Wasm suite checks 12,000 nested annotations around one observable call.

When testing inference from a partial result, compare a function whose return type spells out a nested record with one that forwards the entire record through a single type parameter.
Use an empty array inside the record so a lost hint is observable.
Run `./dx test tests/partial-locals.test.dx` and `moon test --filter '*forwarded partial results*'`.
Also test a compound operand such as `(pair/T A B)` with only `A` known.

When changing result inference, run the same body with a bare hole and a partially written result.
Move the only concrete evidence between an early return and the final expression.
Check that removing it points back to the written result hole.
See `moon test --filter '*private array exits*'` and `tests/partial-locals.test.dx`.

For branch inference, collect evidence from checked results.
A typed expression after an unconditional exit can look like a valid sibling when inspecting syntax alone.
Test a sequence that returns before an incompatible tail and verify that the surviving arm keeps its own type.
Run `moon test --filter '*array branch hints*'` and `./dx test tests/partial-locals.test.dx`.

For partial annotations, preserve the reader’s underscore tokens through module resolution with `NominalScope::expression_type`.
Test a missing payload through the CLI and query two distinct holes in a generic body after multiple specializations.
When combining hints, check the inferred signature against each original annotation.
Include a reordered alias and an unused alias parameter so expansion cannot silently discard a constraint.
For a returned local, keep the original annotation for checking the completed initializer and reporting its holes.
Test both the unresolved position and the resolved types with distinct input and output types.
Run `./dx test --filter 'returned partial local' compiler/body.test.dx` and the `partial.dx` case in `tests/script.mjs`.

## Callback inference

When a sibling supplies a missing input, use the retried branch for any remaining diagnostic.
Keep an exiting body's control flow separate from the inferred result in its callback signature.
Run `node tests/check-session.mjs --compare-acceptance FILE.wasm --exits` to compare edits and validate accepted callback choices together in one module.
Keep both arms reachable through an exported function parameter.
Exercise the normal path and the mapped trap in `tests/script.mjs` when changing exit handling.

The MoonBit checker uses an explicit work stack for nested named function calls and type ascriptions.
Each call checks operands in source order and uses evidence from earlier operands to infer later ones.
Regression tests execute 100 nested type-ascribed `pair/make` calls and exercise 4,000 nested generic calls, including early return and a diagnostic for an invalid innermost operand.

When generalizing [local lambdas](../../dx/references/types.md#function-values), check repeated calls in both orders, under a constructor and across a shadowing binder.
Check an escaping use separately.
For reordered calls, include a three-way rotation with distinct types.
A swap is its own inverse and cannot expose a reversed mapping.
Compare the binding and call types after a body-only edit with `tests/commands.sh callback-edits`.
Keep the decision about which uses refer to a binding independent of whether the surrounding operation supplies an inference hint.
For a lambda that returns a parameter directly, check the call in both arms of a conditional with an incompatible sibling.
The conflict belongs to the conditional even when the enclosing function fixes the result type.

When changing constructor diagnostics, run `node tests/check-session.mjs --compiler dx.wasm --cross --constructors --exits --bindings`.
Check both a written alias with reordered parameters and an anonymous case guided by a hole in a lambda parameter.
Compare individual diagnostics with `--compare-acceptance dx.wasm --diagnostic-diff` because a lower total can hide a new regression.

When a lambda reuses a parameter, test with more destination positions than inputs.
Check the last occurrence with a type query, compare the lambda and target arities and use a side effect to confirm one evaluation per argument.

For inference from sibling arguments, test an unannotated local initializer so the function result cannot supply a hidden hint.
For result-driven inference, remove the sibling value and change only the result annotation.
When a transparent wrapper forwards an expression’s result, use `tail-error` to carry partial type evidence from that expression to the wrapper.
Test two result arms that each determine a different type argument, then wrap just one arm and check that inference still succeeds.
Compare the same lambda inline and bound by `let`.
When looking ahead through aliases, rebind the source name to a different type after creating the alias.
Check the captured value and the call argument separately, then substitute a dependent initializer to test for circular inference.
For [generic callbacks](../../dx/references/types.md#partially-known-callback-results), place the argument supplying a result type before and after a lambda whose input types are already known.
Check a callback choice on its own and inside a generic call or constructor.
Try both a known input and an open input that only a sibling can supply.
Check [complementary results](../../../../tests/callback-results.test.dx) across two deferred operands so finishing the first body too early cannot go unnoticed.
Check a failing import through an alias and assert the original token’s spelling and position.
Keep that token intact until lookup when the checker needs it for diagnostics.

For type queries on helpers with fixed operands, check the binding and a concrete call.
Ordinary numeric literals have no query anchor.
Before adding observations for a new token kind, verify that the reader retains its source position and the resolver preserves its identity.

For [callback inference benchmarks](../../../../bench/README.md#callback-inputs-in-the-resident-checker), exercise deep initializers on the default stack with `node --liftoff-only bench/callback-inputs.mjs`.
Optimized execution can hide stack growth.
Test a flat chain of bodies and a chain nested in initializer position.
Interleave bindings with effectful `do` prefixes to expose recursion between checker paths.
Run `tests/commands.sh --reference command-reachability` to verify order and early exit.

When inferring callback dependencies, collect evidence from checked arms in their lexical scopes.
Test a pattern variable shadowing a global and verify that checking order preserves runtime argument order.

When deferring [array elements](../../dx/references/standard-library.md#arrays) or generic operands, check which parameters the pattern uses.
Counting bindings can mistake an unrelated enclosing type parameter for evidence.
Run `./dx test tests/partial-arrays.test.dx` for a generic function whose first lambda needs a later callback.

For deferred calls, test two nested calls that each supply a missing type for the other.
Compare runtime behavior with explicitly typed code.
Inference order can change internal Wasm type numbering.
To check that editor queries preserve emitted code, compare the same source with and without the query.
Run `moon test --filter '*deferred calls*'`.

## Local functions and specialization

For inference across bindings, shadow a captured name with a different type at the call and query both uses in command and library mode.
For aliases, also shadow the original function and call a surviving alias.
Test reserved names with matching arity so an arity mismatch cannot mask a mistaken call target.
Check both a standalone file and one with imports.
The checker can see either a written `let/*` or its expansion into nested `let` forms.
See [lambda input tests](../../../../src/lambda-inputs_test.mbt).

For local projections, run `moon test --filter '*local projection*'` and `./dx test tests/lambda-inputs.test.dx`.
Include a call without enough type evidence after another projection of the same shape.
Shared code must still report the current parameter’s name and location.
Test closure identity by returning the callback twice and comparing the results with `ref/same`.
Comparing the original binder directly can force a single signature and bypass specialization.

Test a local callback helper with one call and with two distinct signatures.
A second call can switch the inference path.
For the single call, use an inline lambda whose input comes from a later argument.
Make the call the entire final expression of the binding to exercise the immediate-call optimization.
Wrapping it in an assertion can bypass that path.
For the repeated calls, move the callback slot through a forwarder and pass a local identity function.
Run `./dx test tests/lambda-inputs.test.dx`.

For forwarding chains, test a helper whose only written call is inside the next lambda.
Call only the last forwarder at two types.
An extra direct call to the helper can hide a failure to propagate those uses.
Run `tests/run-wasm.sh arrays` and check that sharing generated code preserves fresh allocations.

For local constructor lambdas, distinguish declaration order, written field order, lambda input order and type parameter order.
Query the constructor and binding after a three-way rotation.
Check that shorthand navigates to the field and explicit values to the input.
Test two fields or payloads of the same type parameter so incompatible arguments fail at the call.
For missing evidence, check both the arguments and the expected result.
Remove the annotation from just one call and verify the other call cannot fill its gap.
Run `moon test src/local-projection_test.mbt` and `./dx test tests/lambda-inputs.test.dx`.

When a local binding depends on an enclosing type parameter, query the binding and its uses after two different specializations of the enclosing function.
The binding should still show the declared parameter.
Check library and command queries in `src/local-projection_test.mbt` and edits with `tests/commands.sh callback-edits`.

When specializing named record construction, test two constructors of the same type and arity that omit different fields.
Include a positional constructor in the same module.
Their specializations must distinguish both the field selection and the optional payload convention.
Check `tests/optional-fields.test.dx`, `tests/array-defaults.test.dx` and `tests/enum-defaults.test.dx`.

For forwarding lambdas, compare labeled and positional bodies in library and command mode with `moon test --filter '*forwarding*'`.
Compare generated code against a named alias with the same binding structure so grouping blocks match.
Check direct calls and `apply` independently inside and outside the lambda.
Even an in-order call may need to wrap optional payloads.
Use distinct input types to check type and definition queries after reordering.
Test caller effects and early exits with `./dx test tests/generic-apply.test.dx`.
For an early return, give the exiting slot a known type or infer it from another argument.
A return alone supplies no input type.
Use the positions from `call_operands` to distinguish written arguments from inserted defaults.
Check opaque enum tags with a nonzero case and array freshness across repeated calls in `tests/array-defaults.test.dx`.

For callback caching, pass two lambdas with the same signature and target but different argument order to the same receiver.
Verify both results, shared identity through an alias and distinct identity across bindings.
Check that a direct-only version emits no closure allocation.

When adding lookahead from local bindings, run the [callback benchmark](../../../../bench/README.md#callback-inputs-in-the-resident-checker).
Compare inferred and annotated results as the chain grows.
A scan from every binding can be quadratic even if each individual walk is iterative.
For warm inference measurements, edit the function that contains the bindings in every workload.
Changing only a callee body can leave the caller cached.
Check the first and last inferred types and compare a failing edit with a fresh check.

For local call inference and closure optimizations run `moon test src/command-reachability_test.mbt` before integration.
It covers call diagnostics, captures and handlers that a lambda name filter misses.
If an optimization removes an environment read, test the direct path and retain a separate escaping case that exercises the field layout.

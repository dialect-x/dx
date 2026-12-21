# Local functions and specialization

[Documentation](../../../../../docs/index.md) · [Type checker regression cases](../typing.md) · [Glossary](../../../../../docs/glossary.md)

For inference across bindings, shadow a captured name with a different type at the call and query both uses in command and library mode.
For aliases, also shadow the original function and call a surviving alias.
Test reserved names with matching arity so an arity mismatch cannot mask a mistaken call target.
Check both a standalone file and one with imports.
The checker can see either a written `let/*` or its expansion into nested `let` forms.

For local projections, run `./dx test tests/lambda-inputs.test.dx`.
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
Run `./dx test tests/lambda-inputs.test.dx`.

When changing type argument equality, run `./dx test --filter "type equality" compiler/signature.test.dx`.
Check unequal lengths first and stop at the first mismatched argument before traversing later types.
Compare deeply nested callback results as well as callback inputs.
A descent through a nonfinal argument may leave siblings pending.
Test differences in the deepest input, an inner result and the outer result.

For deep type tests, double the nesting at each alias as in `callback-program` in [program.test.dx](../../../../../compiler/program.test.dx).
This keeps the input shallow enough to isolate the checker from the reader.
Try `dx check FILE`, `dx check -` and `dx type` on the final use.
Compare a successful check with a result mismatch because only some paths print the expanded type.
To isolate inference, put an unbound name after a projected argument or inside a call with a deeply nested expected result.
Both paths should reach the name and report its original position.
Keep the first written argument as evidence when the same variable appears again in a pending result.
To check substitution before result preview, follow a deeply typed empty array literal with an [unbound name](../../../../../compiler/diagnostic.test.dx).
With `./dx eval --stdio`, send a valid request before and after the error to detect a lost session.
Run `./dx test --filter "type rendering" compiler/signature.test.dx compiler/program.test.dx`.

For a mismatch in a partial call, use the same alias twice and change only a fixed part of the second expansion.
Check the exact source location with `marked` in [diagnostic.test.dx](../../../../../compiler/diagnostic.test.dx).
A shared definition token cannot identify which use failed.
Repeat the check through an outer alias that reorders or drops an argument.
For a wide alias, edit the source between requests so a cached reply cannot hide repeated argument scans.

When specializing aliases, test an argument used twice and one dropped by a nested alias.
The written argument can reuse work from the expansion.
Two expanded occurrences still need distinct identities for recursive growth checks.
Run `./dx test --filter alias compiler/signature.test.dx compiler/pipeline.test.dx` and compare compact and fully written callback modules.

When a local binding depends on an enclosing type parameter, query the binding and its uses after two different specializations of the enclosing function.
The binding should still show the declared parameter.
Check edits with `tests/commands.sh callback-edits`.

When specializing named record construction, test two constructors of the same type and arity that omit different fields.
Include a positional constructor in the same module.
Their specializations must distinguish both the field selection and the optional payload convention.
Check `tests/optional-fields.test.dx`, `tests/array-defaults.test.dx` and `tests/enum-defaults.test.dx`.

For forwarding lambdas, compare labeled and positional bodies in library and command mode.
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

When adding lookahead from local bindings, run the [callback benchmark](../../../../../bench/callbacks.md#callback-inputs-in-the-resident-checker).
Compare inferred and annotated results as the chain grows.
A scan from every binding can be quadratic even if each individual walk is iterative.
For warm inference measurements, edit the function that contains the bindings in every workload.
Changing only a callee body can leave the caller cached.
Check the first and last inferred types and compare a failing edit with a fresh check.

It covers call diagnostics, captures and handlers that a lambda name filter misses.
If an optimization removes an environment read, test the direct path and retain a separate escaping case that exercises the field layout.

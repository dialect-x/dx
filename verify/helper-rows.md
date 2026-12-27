# Helper contracts and generic transforms

[Verification](README.md) · [Effect models](models.md) · [Running the verifier](effects.md)

## Direct, optional and result helpers

Run `verify/effect.sh --model directHelperRows --mutate` for 128 programs and 256 executions.
Compare positional and named rows on closure inputs and native references with zero, one or two results.
Check the inferred signature of each named helper and replay the emitted module against an independent host call count.
A native reference with no results can read the host even when it leaves the same return value as a local callback.
Removing the invocation of a callback slot must expose a forbidden host call.

Run `verify/effect.sh --model optionalHelperRows --mutate` for 384 programs and 768 executions.
Repeat the same comparisons for helpers that match a standard option.
Pass both a named helper and an inline lambda with reordered arguments.
Exercise present, absent and conditional callbacks with independent host calls during setup.
Put the host callback on either branch and select a replay input that reaches it.
Losing the target of a present callback must permit an executable forbidden read.

Run `verify/effect.sh --model resultHelperRows --mutate` for 768 programs and 1,536 executions.
Compare closure and native signatures with callbacks in either result payload for successful, failed and conditional tasks.
Check that the data case skips invocation while setup calls remain visible in every case.
Run the callback on either input for both `Ok` and `Err`.
Discarding the callback target during row substitution must expose a forbidden host call.

## Fixed bounds and case dependencies

Run `verify/effect.sh --model fixedHelperRows --mutate` for 1,152 programs and 2,304 executions.
Pass a fixed callback and a delegated callback in both orders, using closures and native references.
Call the same helper with a local function and a host import and compare the reported paths with the calls across both executions.
Named and positional signatures must produce the same types and Wasm bytes.
Pass the fixed callback directly, in either case of a standard result or as a nullable reference, with zero to two standard options around each form.
The first call passes data in the 384 result programs and null in the 192 nullable programs.
The second supplies a callback that invokes `tick`.
Half of each group name both the fixed input and the helper with type aliases.
In 240 programs the fixed permission is missing on the helper argument itself.
The diagnostic names `k` and the delegated input position even if the surrounding root has no explicit bound.
Treating the fixed input as host-independent must let a helper execute an unauthorized import.

Run `verify/effect.sh --model nullableResultHelpers --mutate` for 384 programs and 768 executions.
Each pair of named and positional contracts places a nullable callback inside the same arm of a standard result.
The first call passes a null reference and the second passes a callback that invokes `tick`.
Vary the arm, both callback types, argument order and zero to two surrounding options.
The mutation keeps the result arm but drops the callback's host permission.
Its witness must execute a forbidden call through the present value.

Run `verify/effect.sh --model mixedHelperRows --mutate` for 768 programs and 1,536 executions.
Pass the mixed result directly and beneath one or two standard options.
Compare the inferred types and emitted Wasm of equivalent named and positional helper contracts.
Exercise both callback orders, a pure or host-calling fallback, inline and named implementations and aliased signatures.
Only a named implementation adds `invoke` between `use` and the denied read in the diagnostic.
Removing the projected call from the checker must expose an unauthorized read at runtime.

Run `verify/effect.sh --model caseHelperRows --mutate` for 768 programs and 1,536 executions.
Compare named and positional permissions on a helper whose input carries two callbacks.
Wrap the result in zero, one or two standard options and check a missing payload at every depth.
When the helper selects `Err`, only the false input reaches the forbidden read.
Passing `tick` in the unselected case must leave its host count at zero.
Check that omitting the receiver’s own row annotations still infers the selected case at both the declaration and the call.
Exercise inline and named helpers, type aliases and all combinations of closures and native references.
Require identical Wasm for equivalent contracts and count calls to the permitted and unpermitted imports separately.
Dropping a selected callback during invocation must expose a forbidden host read.

## Recursive arrays and nullable data

Run `verify/effect.sh --model recursiveArrayRows --mutate` for 192 programs and 384 executions.
Exercise nullable and required elements in both recursive array namespaces.
Read a self reference through the original mutable array and check the length of an immutable array returned by the callback.

Run `verify/effect.sh --model declaredArrayRows --mutate` for 144 programs and 288 executions.
Check that helpers preserve the identity of a mutable array, return a new array of immutable records and truncate a byte written through a packed subtype.
Compare each inferred row and host call with the same oracle used for built-in arrays.

Run `verify/effect.sh --model nullableDataRows --mutate` for 144 programs and 288 executions.
Pass null and present tagged integers, imported records and arrays through generic helpers.
Check the result of replacing a null input, the effects of choosing a callback and any host read during invocation.
A skipped transform preserves null.

## Aggregates and array transforms

Run `verify/effect.sh --model aggregateRows --mutate` for 144 programs and 288 executions.
Pass imported generic records or an enum containing a record through a helper with a written callback row.
For a mutable record, discard the result and read the updated field through the original reference.
Compare direct calls, calls through a receiver and inline helpers that use or ignore the callback.
The receiver must cover the declared row of an inline helper even when it returns the original input.
Six of these programs report a read even though neither input invokes the callback.
Three grant the read and three reject it.
Check host reads in argument setup separately from calls made by the transform.

Run `verify/effect.sh --model arrayRows --mutate` for 96 programs and 192 executions.
Check mutable and immutable arrays and an imported alias for a mutable array of immutable arrays.
Read the original mutable array after the call to distinguish an in-place update from a copy.
Compare host reads during argument evaluation and callback invocation even when the helper ignores its callback.
Dropping the callback row must expose a forbidden read.

## Independent calls across a library boundary

Run `verify/effect.sh --model repeatedRows --mutate` for 48 programs and 96 executions.
Every root calls the same unannotated [imported transform](../tests/fixtures/transform-data.dx) twice at `i32/T`, directly or through a receiver with a written row.
At each site the inferred arrow shares `(row 1)` between the callback and the transform.
Each callback independently adds one or adds the result of the host import `read`.
The first result has weight ten and the second has weight one so swapping the callbacks changes the result when their effects differ.

Both calls can run or a constant condition can disable either one.
Check the root’s reported path, its bound with and without `read`, the two inferred signatures and the number of host calls.
The 14 denied roots run without their bounds to confirm that the forbidden call executes.
Dropping the substituted effects must admit a forbidden read.

Run `verify/effect.sh --model composedRows --mutate` for 128 programs and 256 executions.
Each call to `save` captures two functions that append either the digit one or the result of `read` to the input.
The root builds two closures, selects one and invokes it through `data/compose` or a relay that moves both callback slots.
Check the inferred construction and invocation rows, the diagnostic path, the order of the digits and the number of reads.
The 48 roots missing permission run again without their bounds to confirm the prohibited reads.
Ignoring captures in two-parameter factories must admit a forbidden call.

Run `verify/effect.sh --model factoryRows --mutate` to check an imported generic factory at two different intermediate types.
Both returned functions accept and return an integer.
One adds two amounts and the other checks a threshold before choosing a score.
Each step can read from the host or use a local value.
Vary the four steps, which function runs, the order of construction and the root's grant.
Check both type queries, the host path, the number of reads and the result at zero and one.
The 128 programs include 32 silent ones and 48 denied by their written bounds.
Disabling capture tracking at generic calls must allow a prohibited read that runs in Wasmtime.

Run `verify/effect.sh --model importedRows --mutate` for 108 programs with separate grants for `read` and `tick`.
Each call supplies an inline callback that multiplies its input by 16 and adds zero, the value of `read` or the value of `tick`.
The second call receives the first result, so reading then ticking produces 123 while ticking then reading produces 183.
Disabling either call passes its input through unchanged.
Check all four grant combinations and accept either shortest diagnostic when both calls require a missing grant.
The checker inspects these inline lambdas in the caller, so their paths go directly from `root` to the host operation.
Deferring every lambda argument must allow a forbidden read.

Run `verify/effect.sh --model importedCaptures --mutate` for 128 programs with two closures.
One closure captures `read` and the other captures a local function.
Each closure can also capture the value of `tick` during argument evaluation.
The [imported helpers](../tests/fixtures/transform-data.dx) independently invoke or skip each closure.
Check both inferred signatures, the order-sensitive result, each host call count and all four grant combinations.
The first mutation witness skips both callbacks but still calls `tick` while constructing the first closure.
Ignoring argument evaluation admits this forbidden call.

## Numeric and packed transforms

Run `verify/effect.sh --model numericRows --mutate` for 64 programs using vectors and tagged integers.
Each program sends two signed inputs through an imported generic helper, directly or through a checked receiver.
The host sees only scalar inputs and results.
Check lane two of a four-lane vector and the signed 31-bit payload after adding a host value, including wraparound at each width.
Skipping the callback must preserve the input and still charge any host read during argument setup.

Run `verify/effect.sh --model packedRows --mutate` for 160 programs using text and packed arrays.
A separate generic library either invokes a transform or returns its input unchanged.
Query the specialized arrow at each call, including calls through a helper with an explicit row.
Compare the first code unit or packed element and count host reads during argument setup and invocation.
Dropping a substituted callback row must admit an executable forbidden read.

## Specialized trait dispatch

Run `verify/effect.sh --model genericRows --mutate` to check specialized trait dispatch in 256 programs.
A generic helper invokes its callback and calls a static trait method selected by the second type argument.
The method returns a constant for `i32/T` and calls `read` for `bool/T`.
Each root calls one local alias twice, varying both type arguments, the callbacks and the allowed imports.
The verifier checks the unspecialized declaration and both call-site types, including calls whose arrows differ only in their host rows.
It compares all checker replies and emitted modules with substitution disabled.
Ignoring type arguments in the cache must expose a forbidden call.

## Static method effects

Run `verify/effect.sh --model methodRows --mutate` for 64 pairs of annotated generic helpers.
Each helper selects a static method on one of two type parameters with the same trait.
Vary direct dispatch, immediate application of a method reference, a local copy and a call through another generic helper.
Exercise one or two calls, with or without an ordinary callback.
Specialize a local alias twice, changing which call reaches `read`.

In each pair the correct grant selects the invoked binder and the incorrect grant selects the other binder.
That sibling always has a host-independent implementation.
Check the declaration and both specialized types on the accepted programs.
For the rejected programs remove the bound for execution and require identical Wasm within each pair.
Ignoring the receiver binder in the mutation must accept a false promise and execute a forbidden read.

Run `verify/effect.sh --model methodSpecializations --mutate` for another 64 pairs.
Keep the receiver fixed within each pair and change only the method type argument in the grant.
Check inherited names, aliases, calls through another helper and evaluation of an argument that calls `tick`.
Both concrete calls evaluate that argument and only one implementation calls `read`.
The verifier compares each inferred dependency with the method on the declaring trait.
Ignoring the ordered method types must allow an incorrect grant to reach `read`.

## Static method arguments

Run `verify/effect.sh --model methodInputs --mutate` to compare direct calls, applied references and aliases of static methods with data parameters.
The open function grants the method on a specific type parameter.
Specializing the receiver selects either a local implementation or a host call.
The arguments can perform a separate host call, even in the second slot.
Compare the observed inputs, output and number of calls with the prediction for each receiver.
The mutation skips an argument and must expose a forbidden call to `tick`.

## Callbacks from static methods

Run `verify/effect.sh --model methodResults --mutate` for 192 programs with a nullary method.
One implementation is local and the other calls `tick` and returns a callback that calls `read`.
Use direct dispatch, a method reference, a local binding or a generic helper.
Two more variants delay the method call inside a lambda.
Switch the order of the two specializations and return either a named function or a closure.

Run `verify/effect.sh --model methodCaptures --mutate` for 96 programs that call `tick` to obtain a data argument.
Pass it directly, through an alias of a method reference, through a generic helper or inside a delayed call.
The selected implementation captures the argument and the host implementation also ticks during setup.
Discarding its immediate result must preserve both ticks without calling `read`.
Invoking it adds the read to the captured value.
The last 32 cases call a local method reference that returns a callback in an immutable field.
The callback can capture a scalar or a record containing that scalar.

Run `verify/effect.sh --model methodFactories --mutate` for 96 programs with a generic static method.
Each program captures an integer and a boolean in different closures.
Swap the live and pure implementations, reverse the two calls and select the method directly, through a reference or through a local alias.
The live implementation always calls `tick` and calls `read` only when the caller invokes its result.
The checker accepts 36 programs and rejects 60.
Forgetting the returned callback admits a program that executes a forbidden read.

Compare all four grants for a caller that discards or invokes the result.
Count the setup tick even when the immediate result is discarded.
Discarding a lambda that delays the method call skips both imports.
Require the same Wasm across all four grant combinations after removing rejected bounds.
Each mutation must expose a forbidden read when setup is allowed.
The first drops the method’s return target.
The second substitutes a callable closure with no effects so the alias still resolves when invoked.

## Event callbacks and enum errors

Run `verify/effect.sh --model eventRows --mutate` for 360 programs passing a record or an enum to an optional callback.
The [event generator](callback-helper.dx) compares a scalar observer with concrete and generic transformations that return the same type as the input.
When the transformation is absent, read the original event instead of the observer’s default zero.
Exercise a scalar payload, a recursive list, an optional field and an enum case containing a specialized record.
Compare the inferred slot and executed host calls for closures, native references and omitted arguments.
A host read during event construction still counts when the callback is absent.
Removing the contribution of an invoked callback must expose a forbidden host read.

Run `verify/effect.sh --model enumResults --mutate` for 256 programs using enum errors and success callbacks.
Compare direct propagation with conversion from a specialized generic enum to another enum or an immutable error record.
Read the converted error code both directly and through an enum stored in the record.
Check both signatures, early returns, discarded results, error values and the number of host calls on each branch.
When the error has no payload, setup can still call `tick` before constructing `Missing`.
Both relay calls run setup even when the caller discards the first result.
The mutation drops the successful callback during propagation and must expose a reachable host call.

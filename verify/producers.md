# Callback producers and exits

[Verification](README.md) · [Effect models](models.md) · [Running the verifier](effects.md)

## Closures and native references

Run `node verify/effect.mjs --model producers --mutate` for 144 pairs returning a closure with an inline or aliased permission list.
The [dX generators](producer.dx) predict the bound on each return, the selected input and both call traces.
Use both branches, named targets and captured aliases with or without an early return.
Run `node verify/effect.mjs --model nativeProducers --mutate` for 144 matching pairs returning direct or aliased native references.
Every construction calls `tick` once and only an invoked callback contributes another call.
Check the constructor event before comparing later imports with the callback bound.
A producer returning a callback outside its bound still fails to type-check if the caller discards the callback.
That execution cannot witness an invocation.
Each replay checks this distinction before the same event rule is used for mutation witnesses.
Replay rejected programs with the annotations removed and check both input values.
Removing just the result proof must let a forbidden invocation execute.

## Optional and result producers

Run `node verify/effect.mjs --model optionalProducers --mutate` for 144 groups of three optional callback results.
Compare a written contract with an alias of the callback and an alias of the complete option.
Vary the callback representation, permissions, early return and which branch supplies a payload.
Match the result, forward it to a checked helper or discard it.
Check both input values against the expected number of calls for construction and invocation.
Skipping the result proof must allow a forbidden host call in the present branch.

Run `node verify/effect.mjs --model resultProducers --mutate` for 64 pairs of result producers forwarding an [imported factory](../tests/fixtures/result-factory.dx).
The [dX generator](result-producer.dx) predicts the imported callback path and keeps the original factory bounds during replay.
Compare inline and aliased bounds on either case through fallthrough, explicit returns, error propagation and an identity mapper.
Check the displayed return type and the separate effect reports for construction and invocation.
Replay both flag values with the result matched or discarded.
Skipping the early error proof must let a forbidden call run.

## Independent permissions by case

Run `node verify/effect.mjs --model pairedProducers --mutate` for 192 programs with independent permissions on `Ok` and `Err`.
The [dX generator](result-producer.dx) selects a witness input for the arm that exceeds its own permission list.
Vary closure and native reference representations independently, then return branches directly, exit explicitly or propagate a fallback or mapped error.
Compare inline and aliased contracts, query the producer type and check separate reports for construction and use.
Replay both inputs with the result matched or discarded and count each host call.
Skipping the error case proof must let a callback invoke the success case’s import.

Run `node verify/effect.mjs --model optionalCaseProducers --mutate` for 360 programs with [optional callbacks in both result cases](result-producer.dx).
Vary the number of options on each arm independently of the options surrounding the result.
Match both cases or discard the result, then compare both flag values and the inline and aliased signatures.
Removing the inner options from the tag check must allow a forbidden call through a present outer option.

## Callbacks returned in payloads

The [dX factory models](factory-payload.dx) check a callback returned in an option or either arm of a result.
Their [tests](factory-payload.test.dx) count setup in both factory calls and check that a caller can discard the returned value without invoking its callback.

Run `node verify/effect.mjs --model payloadResults --mutate` for 288 programs returning callbacks through `result/T`.
Compare closure and native reference rows across early returns, discarded results and matches in the caller or a helper.
Place the callback in either case and count setup in the opposite case separately from invocation.
The mutation drops the payload target during pattern matching and must expose a reachable host call.

Run `node verify/effect.mjs --model optionalResults --mutate` for 240 pairs of inferred and explicitly bounded optional callbacks.
Compare type queries and Wasm bytes for closures and native references.
Execute each pair with both branches selected to check setup, discarded options, pattern extraction and calls through a helper.
Save both the payload before wrapping and the entire option after wrapping.
Count initializer calls separately from unconditional setup when only the present branch saves a closure.
The mutation ignores a present callback and must expose an undeclared host call.

## Invoking returned callbacks

Run `node verify/effect.mjs --model returns --mutate` for 48 programs that invoke returned callbacks directly or pass them to another helper.
Each program supplies two independently chosen callbacks to the same function.
The checker follows generic identities, aliases, chained calls and immutable field reads.
A forwarding lambda reports the captured callback at invocation and leaves construction host-independent.
A direct return passes the callback to its consumer even when a later expression names a different function.

A final program exports both a producer and a consumer.
Returning the import as a closure requires no host call and the consumer reports a dependency on its argument.
Check that passing the closure inside dX and passing it back through the host each reach the same import exactly once.

## Captured boolean guards

Run `node verify/effect.mjs --model capturedGuards --mutate` for 288 pairs of calls to a [callback factory](captured-guard.dx).
The factory returns an immutable field, an enum payload or a record through an early exit inside an arithmetic operand.
Each argument can be true, false, a runtime input or a host read followed by false.
The callback tests the flag directly, negates it, performs setup before the test, uses an eager `select`, copies the flag or shadows it.

Execute both input values and check the number of reads and the value of each callback.
The model expects 36 accepted programs and 252 rejected ones.
Ignoring the argument values when reusing a factory result must allow a read for opposite flags.

## Early exits, factories and wrappers

Run `node verify/effect.mjs --model callbackExits --mutate` for 192 callback producers with an unconditional exit.
Vary the position of a host call before and after the exit in a `do` or binding sequence.
Use both values of the flag to check which callback runs after nested returns, bindings and branch choices.
Replacing the exit with the unreachable suffix must expose a host call on the selected input.

Run `node verify/effect.mjs --model factories --mutate` for 48 programs that call a record factory twice with independently chosen callbacks.
The factory stores the callback directly or through an alias, captures it in a lambda, invokes it during initialization or returns early.
The consumer reads the field directly or through a named helper.
The model checks the reported path and bound, then executes each unbounded module to verify the result and number of host calls.
A guard returning a record exposes its callback to the consumer.
The same applies when a return interrupts an arithmetic operand.
The mutation loses a captured callback in an immutable field and must allow a forbidden read.

Run `node verify/effect.mjs --model recordExits --mutate` for 180 programs that return a record from either branch.
Store an argument directly or through a forwarding lambda and compare both flag values.
The root invokes the callback, passes the record to a helper or discards it.
Replacing an early return with the continuation must expose a forbidden call on the selected input.

Run `node verify/effect.mjs --model recordOperands --mutate` for 210 programs with [a return inside an operand](../docs/spec/effect-inference.md#records-returned-from-operands).
The seven forms cover addition, a sequence, a scalar field initializer, a call argument and three ways of filling a callback field.
Check both input values and distinguish a read during setup from a read through a returned callback.
The mutation drops the early values from the join while preserving the information that their lambdas are stored.
It must expose a missed call when the consumer invokes the earlier field.

Run `node verify/effect.mjs --model projectedFields --mutate` for 240 programs that [copy callback fields](../docs/spec/effect-inference.md#copying-callback-fields) or choose between records.
Compare selecting a field before and after an `if` or `select`, including an extra copy on just one branch.
The mutation forgets a stored callback when checking the receiver of a field read.
A witness must call that callback through the copy.

Run `node verify/effect.mjs --model nestedFields --mutate` for 96 programs returning a callback inside one or two enclosing records.
Compare discarding the result with invoking the field directly or through a helper.
Each pair of runs distinguishes the branch selected by `if` or `match` from the two operands evaluated by `select`.
A sequence of local copies must preserve the selected callback and its initializer.
Check the factory’s own effect report and the caller’s path to the host.
The mutation forgets a nested callback and must let a forbidden `read` execute through the helper.

Run `node verify/effect.mjs --model wrappers --mutate` for 72 more programs where the outer factory calls an inner factory.
Vary which factory captures a callback, invokes it eagerly or returns early.
Compare both calls with the executed Wasm even when their arguments have the same types.

# Independent result rows and delegation

[Verification](README.md) · [Effect models](models.md) · [Running the verifier](effects.md)

## Named rows

Run `node verify/effect.mjs --model namedRows --mutate` to compare 36 pairs of explicit and inferred host rows.
Two callback positions share a row name and receive arguments in reverse label order.
Each pair must agree on the displayed type, caller permissions, Wasm bytes, result and host calls.
The mutation checks that an abstract callback permission cannot authorize an unrelated concrete host call.

## Calls and dependencies by case

Run `node verify/effect.mjs --model caseCalls --mutate` to compare direct case permissions with named rows across 672 programs.
The same choices flow through a bare result, an optional result argument and a defaulted parameter with two option layers.
The model compares emitted Wasm for equivalent contracts and checks host calls for both immediate and delayed invocations.
It alternates direct and named case permissions, starting with the two nested options that exercise the mutation.

Run `node verify/effect.mjs --model distinctRows --mutate` for 56 programs with independently named result callbacks.
Vary the selected case, closure or native reference, grant order and caller bound.
Check that each declaration and call site report the same case even when both callbacks are permitted.
Replay both inputs after correcting invalid grants and compare the two host counters with the selected branch.
Granting the opposite case must expose an executable forbidden call.

Run `node verify/effect.mjs --model returnedCases --mutate` for the corresponding 56 returned callback contracts.
A contract that grants both cases retains both in the displayed return type even if the body invokes only one.
Check an invalid grant with an unrestricted caller, then check the caller against a valid grant.
An invalid returned contract identifies the returned callback before giving the path to the indirect call.
A valid contract can instead fail at the caller when it invokes the returned callback.
Dropping a selected case during substitution must allow an executable forbidden import.

## Paired and named result rows

Run `node verify/effect.mjs --model pairedRows --mutate` for 288 pairs of shared names and whole-parameter permissions.
Only the shared name should collapse the two input rows in type queries.
Require separate callback cases in the immediate helper’s effect report for both spellings.
For delayed calls the report stays empty until the caller invokes the returned closure.
Check closures and native references in both cases of a result input.
Compare type queries, host bounds and Wasm bytes for immediate and delayed invocation.
In 32 programs both imports are forbidden and their paths are equally short.
Accept either complete path through the immediate helper or directly from the root when the callback is delayed.
Run both outcomes and verify that dropping the success callback from the returned bound permits a forbidden host call.

Run `node verify/effect.mjs --model namedResultRows --mutate` for 192 pairs of shared and individual permissions.
A required result and a direct callback contribute to an immediate call or a returned closure.
Vary which payload carries the callback, the supplied case, the two actual callbacks and the caller’s permitted imports.
Check the inferred positions, emitted bytes, return value and host calls.
Dropping the result parameter’s callback from a returned bound must allow a forbidden import to execute.

## Mixed result inputs

Run `node verify/effect.mjs --model mixedResultInputs --mutate` for 960 programs that mix a named row with a fixed callback bound on a result parameter.
Check the result on its own and beneath one or two standard options.
Private helpers exercise each case separately, both cases and neither case while the exported entry takes only a boolean.
Compare the helper and forwarder reports against the selected case and fixed imports, then check the concrete caller’s report against both Wasm executions.
Of 384 fixed argument rejections, 192 invoke the forbidden callback on input zero.
The other 192 skip that callback, including 96 that discard the entire task and call neither import on either input.
A further 192 programs pass the argument check but forbid the named case at the root, where input one invokes `read`.
The mutation skips the fixed argument check and exposes a forbidden host call.

## Independent and delegated results

Run `node verify/effect.mjs --model independentResults --mutate` for 160 programs with two returned callbacks.
Vary closure and native reference types independently and use individual dependencies, named rows or a fixed bound on either side.
Check the types of both producers and the host trace for invoking just one case or discarding the result.
Removing the error dependency must allow a forbidden host call through `try/result`.

Run `node verify/effect.mjs --model optionalDelegation --mutate` for 320 programs returning the two callbacks beneath one or two standard options.
Check explicit returns and forwarding through consecutive `try/option` expressions.
The 1,120 executions cover both result cases and a missing value at each option layer.
Removing the input dependency from a wrapped result must expose a forbidden host call.

Run `node verify/effect.mjs --model delegatedResults --mutate` for 80 programs returning a callback with an input dependency in either result case.
Compare `(call f)` with a named row on closures and native references.
Match or discard the result directly and through a second producer using `try/result`.
Check the inferred rows, host paths and both runtime inputs.
Dropping the dependency after substitution must allow a forbidden host call.

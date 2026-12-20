# Callbacks in arrays

[Verification](README.md) · [Effect models](models.md) · [Running the verifier](effects.md)

## Indexed inputs and grants

Run `node verify/effect.mjs --model indexedInputs --mutate` for 128 programs selecting closures and native references by literal index.
Each program checks the helper’s reported callback and inferred type against the imports and return value of a concrete caller.
The [dX model](projection.dx) covers direct array parameters and immutable record fields with immediate and deferred calls.
The [projection tests](projection.test.dx) check that deferring the call moves its row to the returned callback and leaves the helper report empty.
Inferred and explicitly annotated pairs must emit identical Wasm.
The mutation shifts the selected index by one and must allow a forbidden host call to execute.

Run `node verify/effect.mjs --model indexedGrants --mutate` for 48 combinations of single and multiple grants, positions and invocation times.
The [dX model](contract.dx) places a host import in the invoked slot and local callbacks everywhere else.
The [tests](contract.test.dx) require both orderings of positions zero and two to leave position one forbidden.
Only a deferred call must report a returned callback exceeding its permitted effects.
Removing the permission bound lets the harness execute each rejected example and observe the call.
The mutation extends a grant into the preceding gap and must admit a forbidden call.

## Indices supplied by helpers and aliases

Run `node verify/effect.mjs --model comparatorIndices --mutate` to check literal and computed indices through comparator chains.
The first 144 programs select a callback from an immutable array and compare its result with 20.
The other 144 programs use `order/by` to project both indices through the captured array.
Equal indices must still execute the corresponding callback twice.
A reversed comparator and a comparator that breaks a tie must visit the same indices and give opposite results.
Ignoring indices in the capture cache must hide a reachable read on a later comparison.

Run `node verify/effect.mjs --model helperIndices --model lambdaIndices --mutate` for 288 programs that pass a literal or computed index to a helper.
The [dX index models](index.dx) cover named helpers, forwarding with reordered arguments and local lambdas that receive or capture the array.
Two executions per program count all host calls and check the result of the last callback.
Reading while evaluating the index gives a direct path from the root even when a forwarding helper also reaches the import.
Each mutation removes the index comparison from one cache and must miss a forbidden import on a repeated call.

Run `node verify/effect.mjs --model indexAliases --mutate` for 144 programs that copy indices at the call and inside the helper.
The models compare two runs per program with named and captured helpers, including a shadowing binding and repeated calls.
The [tests](index.test.dx) include a copied dynamic index that reaches the host only on input one.
The mutation forces a copied index to zero and must admit a reachable import.

Run `node verify/effect.mjs --model indexChoices --mutate` for 192 programs that select a closure with `if`, `select` or a guarded `match`.
The [dX model](index.dx) varies the two captured tables independently.
Two executions per program check both outcomes and count calls made by the condition or guard.
The mutation discards the second target and must admit a reachable import.

## Safe lookup

Run `node verify/effect.mjs --model safeLookup --mutate` for 288 programs that invoke callbacks returned by safe lookup.
The model compares the standard library with a generic helper and an additional forwarding call.
Each program runs with two valid and two invalid indices.
The [tests](index.test.dx) include a failed lookup whose index still reads the host and a second lookup that succeeds after an initial miss.
The mutation ignores indices when reusing a cached result and must admit a forbidden import when one caller selects different slots.

## Repeated and immutable callbacks

Run `node verify/effect.mjs --model repeatedCallbacks --mutate` for 156 programs that store callbacks in repeated immutable arrays.
The [dX model](index.dx) checks that an initializer runs once even when a repeat has length zero or its result is discarded.
Two executions distinguish evaluating a repeat from skipping the branch that constructs it.
The model also checks computed lengths, computed indices and branches that mix repeats with literals.
The mutation drops the repeated callback and must expose a forbidden host call at runtime.

Run `node verify/effect.mjs --model immutableCallbacks --mutate` for 432 programs that invoke callbacks from immutable array literals.
Two executions per program check named functions, native references and closures through literals, copies, factories and parameters.
The model counts eager initializer and index calls separately from the selected callback.
The [tests](index.test.dx) distinguish a factory that reads while constructing the array from a shorter path through an invoked callback.
The mutation checks that considering only the first element for a computed index admits a forbidden host call.

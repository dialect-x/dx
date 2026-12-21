# Callback arguments and helper choices

[Verification](README.md) · [Effect models](models.md) · [Running the verifier](effects.md)

## Unused local closures

Run `node verify/effect.mjs --model localClosures --mutate` for 128 programs and 256 executions.
The [generator](local-closure.dx) varies setup and invocation independently for direct closures, aliases, captures, bound methods and static references.
Compare the inferred effects and the diagnostic paths for every subset of the two permissions.
Replaying a rejected program without its bound must preserve the Wasm bytes, including any call that evaluates a receiver.
The mutation skips the initializer of an unread binding and admits an executable call to `tick`.

## Unused options and data

Run `node verify/effect.mjs --model unusedOptions --mutate` for 96 programs and 192 executions.
Compare optional arguments, explicit options, conditional presence and defaults with named functions, inline lambdas and saved closures.
The mutation loses the target inside a present option and accepts a call that executes a forbidden import.

Run `node verify/effect.mjs --model unusedData --mutate` for 128 programs and 256 executions.
Compare an imported generic function, a local lambda, an inline lambda and a conditional choice over records and nested enums.
Pass the callback inline or through a binding and vary the host call during argument setup independently of invocation.
Check both outcomes of the choice and require an executable forbidden read when the checker skips an invoked callback.

## Named inputs, captures and ignored arguments

Run `node verify/effect.mjs --model namedInputs --mutate` for 160 programs that pass two callbacks to a named helper.
Compare a direct call with reversed named arguments, a local alias and three choices between a named function and a local lambda.
Exercise both branches with and without a host call during argument preparation.
The mutation skips a callback body even when the named function invokes it.

Run `node verify/effect.mjs --model captureCollisions --mutate` for 108 programs that permute three callback arguments across two calls to a local helper.
Every pair of permutations shares the same lookup key and each helper invokes one slot.
Passing the host import directly makes the invocation responsible for exposing it.
The mutation ignores argument identity and must admit a reachable read on the second call.

Run `node verify/effect.mjs --model ignoredInputs --mutate` for 96 programs with a host callback and a pure callback.
Swap their positions and vary whether the first local helper uses the host callback.
The second helper always uses the pure callback.
Both branches must still evaluate any setup call when the callback is inline or locally bound.
Skipping every inline callback body must admit an executable forbidden read.

Run `node verify/effect.mjs --model forwardedInputs --mutate` for 48 programs passing a closure through a named forwarder.
The receiving function makes zero, one or two local copies before invoking the closure or returning a constant.
Vary inline and saved closures, a read during argument setup and the root’s permission to read.
The model checks the exact effect path, bound, result and number of reads.
Skipping an invoked closure body must admit an executable forbidden read.

## Direct calls and helper choices

Run `node verify/effect.mjs --model directChoices --mutate` for 96 programs that call a selected helper through an alias.
The same local helper also reaches a receiver with a checked row.
Vary the two callbacks independently and compare both call orders, including cases where neither helper invokes the callback.
In twelve rejected programs the receiver passes `read` to a helper that ignores its argument.
The receiver’s declared row still reports `root → use → read` while both executions make zero host calls.
Replay both branches and use the branch that selects the calling helper to demonstrate the mutation.

Run `node verify/effect.mjs --model helperChoices --mutate` for 72 programs that choose between invoking a callback once or twice.
Compare inline and locally bound choices under `if`, eager `select` and guarded `match`.
Run both inputs for each program and distinguish reads in the condition or arm from reads made through the callback.
Skipping callback invocation in the checker must admit a forbidden read at runtime.

## Local functions and lambda rows

Run `node verify/effect.mjs --model localRows --mutate` for 96 programs with two helper arguments.
Compare the inline form with a local binding, an alias and a chain that shadows the original name.
Either receiver can supply a reading callback and the initializer can independently read once.
The model checks the shortest path in the effects report, the bound diagnostic, the result and the number of reads.
Treating the local lambda as already checked without accounting for its callback must execute a forbidden read.

Run `node verify/effect.mjs --model lambdaRows --mutate` for 72 programs that pass an inline helper.
The lambda makes two calls, each to its callback, a local function or an imported function.
Half the cases route both calls through the same captured closure.
The receiver chooses a local or reading callback and independently permits or excludes the extra import.
Compare the result and both import counts after removing the bounds from rejected programs.
Reusing a closure visit across different arguments must admit an executable counterexample.

## Helper rows and generic calls

Run `node verify/effect.mjs --model helperRows --mutate` for 66 groups of three programs with a unary helper parameter.
Each group compares a numeric row, an inline named row and a generic contract alias.
Half the combinations include a fixed host import.
The receiver invokes the helper directly or through a local alias with a local or reading callback.
The helper invokes that callback zero, one or two times and can also call `tick`.
In 18 rejected programs the receiver omits `read` even though the helper ignores its callback.
Twelve of those make no host calls and six execute only a permitted `tick`.
The helper must have permission for its own `tick` independently of the callback.
A denied `tick` identifies the callback argument and the path through `helper`, while a missing `read` names the bound on `use`.
For rejected programs the replay removes the two bounds and checks the return value and both import counts.
Skipping the proof of the supplied helper must let a forbidden `tick` execute.

Run `node verify/effect.mjs --model rowChoices --mutate` for 192 programs that choose between two callbacks.
Each side can be a forwarded parameter, a host import or a local function.
The helper can invoke the selected callback or ignore it.
In half the programs, the condition and the first operand each call `tick`.
The verifier runs each program once with a true condition and once with a false condition.
Only `select` evaluates both operands, so the host counters distinguish it from `if` and `match` even when the helper ignores its argument.
In the inferred type, the leading flag shifts the callback slots to `(row 1)` and `(row 2)`.
The verifier compares inferred types, bound diagnostics and emitted modules against concrete traversal.
Dropping the alternatives’ rows must expose a call to `read` without permission.

Run `node verify/effect.mjs --model genericHelperRows --mutate` to check 20 groups of three programs with a generic helper contract.
Compare numeric, named and aliased signatures at both the declaration and its specialized calls.
Reuse the same name for the inner helper and outer function and verify that it resolves to different positions in the two scopes.
Compare declaration and call-site rows for inferred and explicit types with both named and inline helpers.
Both named and inline helpers preserve the returned host function and identify the same read at the consumer.

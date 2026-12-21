# Host grants and callback bounds

[Verification](README.md) · [Effect models](models.md) · [Running the verifier](effects.md)

## Conditional choices and guarded matches

Run `node verify/effect.mjs --model choices --model matches --mutate` for 432 [callback bound checks](bound.dx).
The `choices` model passes two conditional callbacks in reverse label order and varies which parameters are invoked.
Of the 155 rejected programs, 56 can read only when the flag is true.
Each witness uses zero if the false branch reads and one otherwise.

The `matches` model chooses among a guarded arm, its fallback and a distinct enum case.
A guard can read even when the helper ignores its callback.
Of the 73 rejected programs, 19 have equally short paths through `enabled` and `invoke`.
The model accepts either diagnostic path and selects the first input that reaches a forbidden read.

The conditional callback model checks 324 programs.
A helper takes two callbacks by label in reverse order and invokes neither, either or both.
Each callback chooses between two branches using the same flag.
Each branch can name either of two local functions or the host import.
The reference evaluates both flag values and rejects the program if either reaches the import in an invoked slot.

Another 108 programs choose a callback with a guarded enum match.
Each of three arms selects either local function or the host import.
The guard may call the host independently of whether the helper invokes the callback.
The model tries three inputs to cover a successful guard, its fallback and a separate case.
It records an input that reaches the host for replay with a faulty checker.

## Recursive case retries

Run `node verify/effect.mjs --model caseRetries --mutate` for 144 [pairs of recursive calls](case-retry.dx).
Each call unwraps zero, one or two constructors before returning a local value, reading from the host or invoking one of two callbacks.
The verifier compares each unbounded module's result and host reads with the independent prediction.
It then checks the explicit empty bound and accepts either shortest diagnostic when the paths tie.

The [generator tests](case-retry.test.dx) count 36 accepted cases, 108 rejected cases and 12 ties.
The mutation keeps visits from a failed proof.
The retry then skips the root even though the emitted module calls the host.

## Derived methods and defaults

Run `node verify/effect.mjs --model derived --model defaults --mutate` for the 148 [derived implementation checks](bound.dx).
The `derived` model varies whether equality, hashing and ordering reach the host through a field of a record or enum.
Each operation contributes a path only if the program uses it and its field implementation reads.
The `defaults` model checks a generic box with two nested fields.
A written default or an optional field bypasses its element’s default implementation.
The verifier accepts every equally short diagnostic path in 20 operation checks and one default check.

A separate comparison covers 112 programs with derived equality, hashing and ordering.
A record or a populated enum case contains one key with three explicit methods.
Each of the eight possible subsets of those methods can call the host.
Each root uses one of the seven nonempty subsets of operations.
The expected result is rejection exactly when the two subsets intersect.
Each operation reaches the key because the test uses a single field and compares the value with itself.

Another 36 programs construct a record through a generic wrapper’s derived default.
Each of two enum fields is required, optional or initialized with a written case.
For each pair of choices the model checks all four subsets of default methods that can call the host.
A host call is reachable only through a required field without a written case.

## Allowed imports and delegation

Run `node verify/effect.mjs --model allowances --model delegation --mutate` for 208 [dX grant checks](grant.dx).
The `allowances` model checks 64 programs with three host functions.
The same helper first runs through the checker with exactly the imports it uses and then with all three allowed.
The final caller independently chooses one of the eight possible bounds.
For each of the eight subsets of calls, the checker must accept exactly when the final bound contains every used import.
Each of the 37 rejections must name a missing import and the complete path through the helper.
Ten programs have several equally short paths, including one with all three imports denied.

The `delegation` model checks 144 programs.
A helper declares two callback effects and invokes neither, either or both parameters.
Its caller supplies the arguments in reverse label order and chooses each from a local function and two host imports.
Each of the four possible import bounds is checked against the imports reached through the invoked slots.
Of the 42 rejected programs, two have equally short paths to distinct denied imports.
Four others call the same denied import twice and retain both calls in slot order with one diagnostic path.

## Contracts, aliases and higher-order calls

Run `node verify/effect.mjs --model contracts --mutate` for 48 programs that pass callbacks to a helper with a host-independent parameter.
Use a local function or host import directly, through an identity or alias, in a lambda or factory or as an alternative in a conditional.
Call the helper with a label or with `apply` and vary whether the helper uses the parameter.
Of the 20 rejected programs, ten pass the host callback to a helper that ignores it.
All four choices between the host and the local function under a literal false condition pass only the local function.
Remove the parameter guarantee for runtime comparisons so rejected cases can execute.
Check both the returned value and the number of host calls.

Run `node verify/effect.mjs --model aliases --mutate` for 64 programs with two aliases of one declaration.
One alias restricts the first callback and the other restricts the second.
Vary the order of the aliases, call syntax and all four callback arguments.
Require the first failing argument in source order to name the correct parameter even in the 16 programs where both calls violate a contract.
Run accepted modules with both requirements intact and remove them for the rejected cases.
Check the weighted result and exact number of host invocations.

Run `node verify/effect.mjs --model higher --mutate` for 48 programs that pass a helper to another function.
Vary the helper’s own requirement, direct or captured invocation, call syntax and callback expression.
All 24 rejections identify the parameter of `pass` even when `invoke` accepts an unrestricted callback.
Check accepted modules unchanged and remove the requirements from denied modules before replay.
Skipping the indirect check lets a constrained helper call a host import.

## Callback permissions and native references

Run `node verify/effect.mjs --model permissions --mutate` for 108 programs with a named callback allowance.
The caller may use both imports while the callback may use one or both.
Vary the two possible targets, closure capture and whether the helper calls its argument.
Remove only the callback bound for rejected programs and count reads and ticks separately for both flag values.
Of the 40 rejections, 20 apply to a helper that returns zero without calling its argument.
Allowing any import under a nonempty bound must execute a denied host call.

Run `node verify/effect.mjs --model native --mutate` for 144 native callback programs.
Choose between typed references with `if` or an aliased `select` and vary the bound from empty to both imports.
Check each flag value even when the helper discards its argument.
The helper makes no call in 36 of the 72 rejected programs.
Eight programs with an empty bound allow either of two equally short diagnostic paths.
A repeated target contributes only one path.
Treating every native reference as host-independent must let a forbidden call execute.

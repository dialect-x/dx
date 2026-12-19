# Row substitution and forwarding

[Verification](README.md) · [Effect models](models.md) · [Running the verifier](effects.md)

## Closed substitution and open rows

Run `node verify/effect.mjs --model substitutions --mutate` to compare closed row substitution with concrete checking.
Each root calls one alias twice through a forwarding helper that always calls `tick`.
Each argument can be local, the same `tick` import, a separate `read` import or a wrapper around `read`.
The sixteen pairs and four allowances give 64 programs.
The model checks a shortest path to a forbidden import and executes every program, removing the root bound only for rejected cases.
A forbidden `tick` outranks a `read` reached only through `wrapped`.
A direct `read` and a direct `tick` are equally short.
It compares complete checker replies and module bytes with substitution disabled.
A separate mutation drops callback imports from substitution and must allow an actual forbidden call.

Run `node verify/effect.mjs --model openRows --mutate` to check forwarding between higher-order helpers.
The inner helper can invoke neither, either or both callbacks.
Each argument can be one of the outer parameters, a host import or a local function.
The outer helper calls the declaration with reversed argument labels or invokes a local alias positionally.
Two possible permissions for the fixed import give 256 programs.
The model checks both the inferred type and the explicit bound and replays the program with distinct concrete callbacks.
Passing the same outer callback twice contributes one row variable even when both calls execute.
When no callback parameter contributes to the outer row, the expected type still shows the fixed imports or an explicit empty row.
It compares both replies and the emitted bytes with substitution disabled.
The mutation allows fixed imports whenever a row has a free slot and must expose a forbidden call.

## Parameter slots

Run `node verify/effect.mjs --model slotRows --mutate` for 160 programs with callbacks in positions zero and two.
The intervening scalar contributes to the result and occupies a position without contributing an effect.
Choose any nonempty subset of permitted callbacks and any subset of actual invocations.
Supply the same import twice or two different imports in either order.
Check named helpers and inline lambdas against each contract.
For valid helpers also check the receiver with one required import omitted and query the normalized type.
Across the 64 omissions, 28 replays never call the missing import, split evenly between `read` and `tick`.
The other 36 reach the denied import.
For 32 incompatible helpers check the path to the indirect call and remove both bounds before replaying.
Replacing every row position with zero must allow a forbidden call through the third input.

## Receivers and relay choices

Run `node verify/effect.mjs --model receiverRows --mutate` for 96 programs forwarding a receiver through a function parameter.
Compare the helper permitted by the forwarding function with the receiver’s allowance through a declaration or a narrowed alias.
For a mismatch, allow both positions on the receiver for execution while leaving the callback arguments unchanged.
Swapping the two positions during invocation must expose a forbidden read.

Run `node verify/effect.mjs --model relayChoices --mutate` for 96 programs that choose a forwarding lambda with `if`, `select` or `match`.
Vary where the host read occurs and whether the relay invokes the chosen function.
Run both inputs of each module to distinguish eager operand evaluation from invocation.
In four programs `select` evaluates a reading initializer on both inputs even though the relay ignores its argument.
Dropping the second alternative must allow a forbidden host call.

Run `node verify/effect.mjs --model inlineRelays --mutate` to compare 60 named, inline and locally bound forwarders.
Vary the captured callback independently of the two receivers and include a relay that ignores its argument.
Check the shortest diagnostic path as well as the result and exact host call count.
A captured read takes precedence over a longer path through the online receiver even when both contribute to the result.
Replacing a captured forwarding lambda with an empty target must let a forbidden read execute.

## Forwarding through relays

Run `node verify/effect.mjs --model relayRows --mutate` for 96 programs passing a named forwarder through another function.
Vary the relay’s contract independently of the helper supplied by the forwarder and the receiver supplied by the relay.
Distinguish an invalid forwarder from an invalid receiver and from an otherwise valid call that reaches a forbidden import.
If both contracts fail, the receiver error takes precedence in the relay.
Replay with a compatible intermediate contract and verify both ordinary calls and `apply`.
Ignoring calls through local functions must expose a forbidden read.

Run `node verify/effect.mjs --model forwardRows --mutate` for 72 programs that alias the forwarding function itself.
Check the original helper’s row against the alias and the alias against the supplied receiver.
If both contracts fail, the alias error takes precedence and names the required and declared helper types.
Inspect the alias binder, initializer and call independently.
For rejected programs repair only incompatible bounds before replaying the same callback selections.
Ignoring callback dispatch must expose a forbidden read.

Run `node verify/effect.mjs --model mixedForwardRows --mutate` for 256 programs and 512 executions.
Compare named and inline contracts through a forwarding alias and a supplied receiver.
Vary the fixed permission independently at each level and check the input path and both payload types of each mismatch.
Repair incompatible permissions before querying the alias and its initializer.
Input one selects the open callback and reads from the host, while input zero calls either `tick` or a local function.
Check both case orders with closures and native references and require identical Wasm for equivalent spellings.
Skipping the selected result callback must expose a forbidden read.

## Aliases and mixed rows

Run `node verify/effect.mjs --model aliasRows --mutate` for 32 programs with a typed receiver alias.
Narrow an unrestricted or two-position helper to one position and swap which callback reads from the host.
Check the alias type and compare results and host calls for inline and locally bound lambdas.
Erasing the row at the call site must allow a forbidden read.

Run `node verify/effect.mjs --model mixedRows --mutate` for 96 programs mixing a local call with a checked argument.
Vary each callback independently, call through an alias and exchange the order of the calls.
The direct call only incurs the callback’s imports if the lambda invokes it.
The receiver must account for its declared row even when the supplied lambda ignores its argument.
Eight rejected programs report `root → use → read` while executing zero reads and returning zero.
When both calls can read, the report and diagnostic must choose the direct path in either order.
Replacing the captured helper with an empty target must allow an executable forbidden read.

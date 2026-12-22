# Record fields and projections

[Verification](README.md) · [Effect models](models.md) · [Running the verifier](effects.md)

## Fields and projections

Run `node verify/effect.mjs --model fields --mutate` for 144 programs that select one of two immutable callback fields.
Each field holds a local function, a host import or a local function constructed after an immediate host call.
The [dX generator](projection.dx) varies positional and reversed named initializers, direct and aliased receivers, the selected field and the function representation.
The 112 rejected programs include reads performed while constructing the unselected field.
The verifier removes the root bound and requests every module in one replay session.
It compares both the return value and the number of host calls with the model, including for programs rejected under `:effects []`.

Run `node verify/effect.mjs --model projections --mutate` for 256 programs with a helper that permits one or both immutable callback fields.
The report for the helper must name only the parameter and field it invokes, even when both fields appear in its bound.
The caller supplies a concrete record with a local function or host import in each field.
The [dX models](projection.dx) vary direct and aliased reads, ordinary functions and native references, field initialization order and named argument order.
Only the 128 callers that select the local function satisfy the empty bound.
Each unbounded caller must return the selected callback's result plus one and make exactly the expected number of host calls.

## Inferred and delayed fields

Run `node verify/effect.mjs --model inferredFields --mutate` for 128 pairs of inferred and explicitly bounded field reads.
The [dX models](field-result.dx) compare displayed rows, construction and invocation reports, emitted bytes and host calls.
They cover alias copies, nested records and both result cases.
A direct native field returns a `FnRef` while a closure around the same read returns an ordinary function with the same row.
Erasing field identity must admit an executable forbidden read.

Run `node verify/effect.mjs --model delayedFields --mutate` for 64 programs and 128 executions.
Check the returned type and the caller’s host access for direct and nested result fields.
All 32 grants for the wrong case must fail at the returned lambda, even for the [16 with no host calls](field-result.test.dx) on either input.
Replay both inputs with the correct grant and verify that granting both cases would admit a forbidden host call.

## Result fields and diagnostic paths

Run `node verify/effect.mjs --model resultFieldCases --mutate` for 960 programs and 2,304 executions.
The [dX models](field-result.dx) check each case permission separately and compare all 240 pairs of complementary permissions in opposite orders for identical Wasm.
Diagnose a missing grant on the helper with an unrestricted caller and replay the same body with a whole-field grant.
Among the 320 missing grants, replay reaches a host read on the missing arm in 160 programs, only on the [permitted arm](field-result.test.dx) in 40 and on neither arm in 120.
Widening a single case to the entire field must allow an executable forbidden read.

Run `node verify/effect.mjs --model resultFieldPaths --mutate` for 240 programs and 576 executions.
Select one or both result callbacks through a direct or nested field using a read or a record pattern.
Both field models also wrap a closure and a native function reference in a result under two options.
Replay both result cases and each absent layer, which must return zero without calling the host.
Check the reported field and case against each selected arm and compare the caller’s bound with the observed host calls.
Dropping one branch from a merged result must expose a forbidden read.

## Field paths and nested records

Run `node verify/effect.mjs --model paths --mutate` for 128 programs where both `left` and `right` lead to the same `run` declaration.
The helper permits one or both paths and calls one field directly or through an alias of the child record.
Its report must name the parameter, parent field and leaf in order.
The caller invokes the helper twice and optionally swaps the child records before the second call.
Only 48 callers avoid host access on both visits.
The Wasm replay weights the first result twice and counts calls to the host.
The [projection tests](projection.test.dx) distinguish a host call on the first visit from one on the second even when both executions make a single host call.

Run `node verify/effect.mjs --model records --mutate` to check 128 recursive programs with record arguments.
The [dX models](record-call.dx) follow a helper that calls one field through two forwarding steps, then calls itself once with either the original record or a record with the two fields exchanged.
The forwarding step uses either a concrete helper or a generic helper with a callback parameter.
Both visits invoke the selected field.
Querying the field reader on its own must identify the callback field on its record parameter.
The result weights the first invocation twice so the Wasm replay detects a change in order.
The checker must report the shortest path to a host call, including the second visit when only the swap reaches the import.

Run `node verify/effect.mjs --model nested --mutate` for another 128 rotations with each callback inside its own record.
The field reader alone reports the selected parent field followed by `run`.
Compare the two visits even when only a nested field changes.

## Computed receivers and mutable fields

Run `node verify/effect.mjs --model computedReceivers --mutate` for 72 programs that compute a callback field’s receiver inside or outside a returned lambda.
Distinct host arguments identify receiver evaluation and callback invocation.
The [tests](record-call.test.dx) distinguish an empty argument trace from a parameterless call.
A receiver outside a lambda runs once even when the caller discards the callback.
Compare the trace for zero, one and two invocations with the report and bound check.
Dropping the selected field from the inferred targets must allow a forbidden callback to run.

Run `node verify/effect.mjs --model mutable --mutate` for 80 programs that replace the callback or its enclosing record through an alias.
Every call through a mutable link without a declared field bound must stay unresolved.
The checker rejects all 48 such calls under the empty bound, including 24 with no host reads in the concrete replay.
A direct call and a closure capturing the receiver observe the replacement.
A callback copied before the write observes the original value.
Check the return value and host call count for both representations and verify that discarding either callback runs neither host function.

## Aggregate inputs and matches

Run `node verify/effect.mjs --model aggregateInputs --mutate` for 128 programs passing records and enums through lambdas.
Two arguments of the same type carry opposite targets, and the mutation resolves both to the first argument.
The programs reverse field order and write through aliases after wrapping the values.
An update to the mutable left field leaves the target of the right field intact.

Run `node verify/effect.mjs --model matchedInputs --mutate` for 160 programs matching enum arguments in inline and saved lambdas.
Each program runs both values of a boolean flag and returns a callback directly or inside a record.
Two cases carry identical payload types but select different slots.
A constant `Skip` ignores the order of the fields.
The model uses it once per fallback and varies the flag between `B` and `Skip` in 16 programs with opposite targets.
Eight reach the host on the false branch and eight on the true branch.
The mutation ignores the case identity and permits a reachable import.

Run `node verify/effect.mjs --model projectedInputs --mutate` for 48 programs selecting immutable and mutable paths inside a lambda.
Each lambda returns a callback, a new record holding the callback or the original nested record.
The mutation always reads field zero and admits a reachable import from the other field.

## Nested results and record updates

Run `node verify/effect.mjs --model nestedResults --mutate` for 98 programs returning nested callbacks through a generic helper.
The model checks mixed enum and record paths, alias writes to mutable fields and shared children.
Writing through an alias replaces the second payload even when its original case was `Skip`.
Two programs use 27 records to represent over 67 million paths to one callback.
The mutation treats distinct children of the same type as identical and allows a reachable host call.

Run `node verify/effect.mjs --model recordResults --mutate` for 256 programs returning records through a generic helper.
Exercise closures and native references in fixed and generic records with positional and reordered named initializers.
Reversing the field identities must expose an unpermitted call.

Run `node verify/effect.mjs --model recordReturns --mutate` for 512 programs with an explicit return inside the inline factory.
In 256 conditional cases the fallthrough swaps the two callback fields.
Both inputs execute, so the checker must account for a host read on either path.
The other 256 cases return unconditionally and leave the swapped pair unreachable.
Ignoring the early return must expose a host read through a field that holds a local function on fallthrough.

Run `node verify/effect.mjs --model recordUpdates --mutate` for 32 writes through an alias of a returned record.
The mutable field remains unresolved while the immutable sibling retains its target.
In eight rejected programs the mutable field holds a local replacement that returns 3 without calling the host.
Trusting the original value of the mutable field must allow a forbidden replacement to run.

Run `node verify/effect.mjs --model caseResults --mutate` for 48 programs returning a fixed or generic enum through a user-defined helper.
Swap two callback payloads and check both positions independently.
Skipping the payload returns one while ignoring both callbacks in a present payload returns zero.
A checker that reverses the positions must accept a program that invokes a forbidden import.

## Enum returns from inline factories

Run `node verify/effect.mjs --model caseReturns --mutate` for 144 programs that return either case early or swap two callbacks between instances of the same case.
Every program runs with both values of its condition.
Ignoring the explicit return can hide the only case that calls the host.

Run `node verify/effect.mjs --model factoryPropagation --mutate` for 128 programs that leave the factory through `try/result` or `try/option`.
A failure can forward a callback, use the fallback callback or build one with an error mapper.
Propagating `None` can also select a callback in the caller without carrying it as a payload.
The generator tests both positions of each failure, both callback representations and an explicit return before an unreachable host callback.
Removing the propagation step from the checker must let a forbidden import execute.

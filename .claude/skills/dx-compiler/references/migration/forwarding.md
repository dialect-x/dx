# Named rows, captures and forwarding

[Documentation](../../../../../docs/index.md) · [Compiler testing](../migration.md) · [Glossary](../../../../../docs/glossary.md)

For named host rows, follow `function/named-slots` from the written input tokens to `effect/authorize-row` on the enclosing bound or `result-slots` on a returned callback.
Keep every slot for checking but render each written row only once in diagnostics.
Preserve the case tag on `signature/Dependency` through both `effect/grant-binding` and `effect/result-targets`.
Run `returnedCases` alongside `distinctRows` and generate valid replay permissions at the output position because the input binder can have identical text.
Use the `resultRows` model to compare named and individual result dependencies through construction and invocation.
Keep a row parameter unrestricted so an unknown callback never gains a proof of host independence.
Resolve the name to all matching callback slots within the declaration and substitute the actual arguments separately at each call.
Run `node verify/effect.mjs --adapter ADAPTER.wasm --model namedRows --mutate` to check permissions, inferred types and byte identity with and without row substitution.
For a focused mutation check with a command you already built, pass `--compiler COMMAND.wasm` and let the verifier build the adapter once.
Keep bootstrap builds on the checkout’s compiler entry points so temporary paths do not bypass the compiler heap settings.
Run the full mutation suite in one process so that models making identical edits can share the compiler build.
When changing this build path, compare the adapter bytes against fresh builds and check the emitted counterexample for every model.

Infer construction and invocation in separate scopes and test that a single unresolved exit suppresses the inferred result row.
For a returned forwarding lambda, compare the checked argument slots and parameter tokens before treating the target as the result.
For ordinary calls, use the same complete case summary for payload projection and arm selection.
Keep the subject in the invocation walk and check written callback contracts on all arms.
A cached row can overstate the requirements of a known case, so compare specialized queries with substitution disabled using `node verify/effect.mjs --model caseMappers --mutate`.

For a deferred match, preserve each pattern around its target and check the subject against the lambda parameters by token identity.
Preserve captured copies around the match in the effect view and leave copies of invocation arguments inside the lambda.
Run `node verify/effect.mjs --model capturedEnums --model enumParameters` to test both paths with identical payload types.
Use `capturedResults` to compare eager setup with zero, one and two invocations.

When several parameters need a proof, `effect/scan-inputs` shares a walk of the checked body.
Keep the counts separate by binder identity and resolve copies in binding order.
A source position can narrow a search only when parameter positions increase strictly.
Check a relay that repeats or drops a parameter and one that shadows a name after copying it.
Check the entire diagnostic path because a later invocation can still reject a misclassified callback.
Compare narrow calls with a wide relay whose callbacks all have the same type.

Inspect a forwarding helper through `effect/body-entry` to avoid recursively normalizing its body.
Use `effect/forwarding-op` to resolve local copies in evaluation order before comparing slots.
Check every initializer, including unread ones, because resolving only the final callee can hide a host call.
Check binder identities against `Argument.slot` at each call with `effect/forwards-inputs`.
The argument array preserves evaluation order, so a labeled argument can occur at a different index.
Mark a pending chain before following its next call and keep the cache local to the checked bodies.
Work back from the final call and cache the invoked parameter slot and whether every step preserves data order in `Body.forwards`.
Only an ordered chain may replace the returned lambda with its captured callback.
For a permutation, check that each remaining binder occurs exactly once and that all callback arguments and results qualify as data.
Keep the helper body for invocation and pass known indices through its checked slots.
An immutable callback table with one host entry distinguishes the two argument orders even if both callers infer the same row.
Run `node verify/effect.mjs --model deferredHelpers --model forwardingSlots --model permutedHelpers --mutate` for execution and `node tests/check-session.mjs --compiler FILE.wasm --annotations` for edits that change only the helper body.
Use `capturedEnums` to check that the selected tag and payload slot determine the deferred callback.
Use `enumParameters` to check repeated invocations of one returned lambda.
Use `delayedEnumArms` and `dispatchedEnumArms` for nested constructors on captures and invocation parameters respectively.
When testing an unknown callback, grant any known fallback import so that its diagnostic cannot mask the unresolved call.
When testing a cache that might incorrectly merge visits, put a harmless call on both sides of the effectful call so either traversal order exposes the error.
Follow only result positions when rewriting the effect view.
When all paths return explicitly, check both the displayed row and invocation through a local alias.
The outer expression can have the exit type even though the factory returns a callback.
A strict operation can retain checked operands after an exit.
Use `signature/exits` before following a tail in `effect/collect-targets` and `demand/every-target`.
Check both the producer’s bound and an invocation with a host read in an unused inline lambda using `--model combinedHelpers --mutate`.
Use `:nested false` when scanning for exits that bypass the current result.
Test a nested return with an expected host path and a pure counterpart so an unresolved call cannot pass as a correct rejection.
Keep all setup expressions in the effect pass and leave the emitted lambda intact.
Preserve the original record constructor when it has no early return.
The stored lambda accounts for captured inputs while the checker decides which arguments it can defer.
When testing returns inside operands, compare a discarded record, direct invocation and invocation through a helper.
Mutate the join separately from the construction walk so charging a stored callback during setup cannot hide a missing invocation.
Use the same expression identities in the construction walk and the target summary.
Check both orders of selecting a record and copying its callback.
Include a wide record when changing how the checker identifies stored sites so a linear scan for every field is visible.
Run `node verify/effect.mjs --model factories --model wrappers --model recordExits --model recordOperands --model projectedFields --mutate` and the stored lambda cases in `compiler/program.test.dx` after changing this analysis.
For a match with early exits, join the continuing values before analyzing the suffix.
Test successive multi-arm choices to catch accidental expansion of every possible path.
Compare host call counts for both inputs to distinguish strict `select` from conditional setup in `if` and `match`.
Test the same consumer with a substituted argument and with two swapped callbacks.
When summarizing a returned closure as a union of targets, prove that intermediate results cannot carry callbacks and preserve every higher-order argument slot.
Use runtime call counts and return values to test repeated calls because a row records only distinct effects.
Check that unsupported operations keep the entire original body available for conservative inspection.
Collect bindings before following called aliases because demand inspection can reach a body before its initializers.
Use declaration token identity to distinguish shadowing and visit each shared alias once per closure.
Test an unused callback alias separately from an unread initializer that invokes the callback.
Before substituting a saved closure in the effect view, check all uses of its aliases in reverse binding order.
Test a direct call during setup separately from an escape through another alias.
Compare an unused copy of a callback with the same copy stored in a mutable field.
For saved choices, split early returns before simplifying the continuing arms so a later call cannot reach an early result.
When lifting an initializer’s setup into the enclosing sequence, compute the guard scan bounds from the rewritten sequence.
Exercise an early return before the saved lambda with both branches selected.
For propagation, follow the successful operand separately from the mapper or fallback.
Count calls before and after propagation on both paths and test a discarded result with an eager callback call.
Compare native and closure call rows with their returned invocation rows.
Keep the original checked body when a transformation depends on type arguments.
Use the same specialization for the effect walk, factory eligibility and type queries.
Test scalar and callback errors in both orders and execute an early failure that invokes the error payload.
For an unmapped `try/result`, merge only the operand’s `Err` slots into the enclosing result under its specialized type.
When deferring a mapper to a helper, use the same eligibility check for binding the argument and skipping the eager visit.
Track each forwarded argument by declaration and checked slot and specialize the next call with the current bindings.
A cycle can reuse a visit with the same type arguments but cannot prove that a mapper exists.
Count all reads through local copies and retain the eager walk when any read can escape.
Check captured inputs with `caseMappers` and edit the imported matching arm in a live checker session.
Test a helper that calls its mapper and also returns it.

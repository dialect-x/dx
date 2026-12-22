# Callback positions and variance

[Specification](../../spec.md) · [Typed effects](index.md#typed-effects) · [Glossary](../glossary.md)

A required helper parameter of type `(-> (-> i32/T) i32/T :effects [(row 0)])` ties its upper bound to its input.
The checker verifies each supplied helper even when the receiver ignores it.
Inside the receiver each call instantiates the row with its own callback and always includes the helper’s fixed imports.
A helper can mix closures, native function references and value inputs.
A closure or native reference input may appear directly or in either case of one standard result.
Consecutive standard options may wrap the callback or the result.
The opposite result payload must pass the data check in the declaring namespace or be a second callback.
In the latter case check both callback signatures and preserve the known case during substitution.

When one callback has a fixed bound, a positional grant must select the other case explicitly.
The helper needs its own permission for any imports it may invoke through the fixed callback.
The same rule applies when a fixed closure or native function reference and a delegated callback occupy separate inputs.
For example, `(-> (-> i32/T :effects []) (-> i32/T) i32/T :effects [(row 1)])` requires a host-independent first input and delegates the second.
A separate fixed callback can be a nullable closure or native function reference beneath consecutive standard options.
If the helper invokes that callback, it must cover the permitted imports even when one caller passes null.
At the call site, a present null can select a different fallback from an absent option.

The [fixed input](../../.claude/skills/dx/references/language/fixed-inputs.md#a-fixed-result-beside-a-named-row) can also be a standard result with fixed callbacks in one or both cases.
For a single fixed callback the other case must contain supported data.
Consecutive standard options can wrap the result or its fixed callbacks.
A [nullable callback in a result](../../.claude/skills/dx/references/language/fixed-inputs.md#a-nullable-result-payload) can distinguish a successful lookup that found no callback from a failed lookup.
A null has no target, while a present callback must satisfy the permission on its own case.
An alias preserves each payload's own bound.
Check each reachable callback against the permission on its case and include its imports in the helper’s proof when the helper can invoke it.
An absent callback cannot weaken the contract that the helper must satisfy for other calls.
Only a delegated input can supply a row.
Check each fixed input against its own bound and prove the helper with every import allowed by that bound, even if one caller supplies a local function.
For `(result/T i32/T (-> i32/T))`, a known `Ok` contributes no callback imports and a possible `Err` contributes the fallback callback’s imports.
Bind a local row name on the payload arrow or refer to the position of the entire wrapper.
A known `None` contributes no callback imports while a possible `Some` contributes the payload’s imports.
The helper’s own imports and the effects of evaluating the argument still apply.
Its result and the inputs and result slots of each callback must independently qualify as supported data or type variables.
A bare type variable never declares a callback position, even if a caller specializes it to a closure.

Write `(row i)` for a whole position or use `(row i Ok)` and `(row i Err)` for individual callbacks in a pair, counting all inputs from zero.
The checker rejects duplicate positions, non-callback positions and positions outside the input list.
Type queries and diagnostics show the fixed imports followed by the positions in ascending order.
At a call the receiver accounts for every listed callback even when a particular helper omits one.
A supplied helper cannot invoke an unlisted callback.
When a receiver is passed to a forwarding function, the receiver must accept every helper the forwarder may supply.
Compare the forwarder’s permitted slots and imports as a subset of those accepted by the receiver.
Use the alias type for this comparison when the receiver has been narrowed.
Resolve named receiver inputs in the namespace of their declaration.
A receiver with checked inputs needs a call boundary and cannot escape through a return, record field or enum payload.

An alias of the forwarder can require a more capable receiver.
At each bounded input the original helper’s permissions must be a subset of those written on the alias.
The alias permissions must in turn be a subset of those accepted by the supplied receiver.
Keep each bounded input in place across alias chains.
Reject adding a restriction to a previously unrestricted receiver input because the original forwarder could supply an unchecked helper.

Each further step into a function input reverses the permission comparison.
Check each branch producing a forwarder because its ordinary function type can hide a missing receiver restriction.
Checking a forwarder’s inputs gives no permission to store or return a receiver with checked inputs.

The inner row shown by type queries remains implicit in source.
A lambda supplied at this boundary is checked using a fresh binding for its callback.
For a local lambda, inspect every read through aliases and nested closures before deferring the body.
If every use is a direct call or checked argument, follow direct calls with their actual callbacks and use each receiver’s declared bound for checked arguments.
For a checked argument or a direct call target, follow each possible helper through choices and immutable aliases.
Check each argument against the parameter contract and inspect each direct target with the supplied callbacks.
Count condition, guard and arm setup effects in the caller.
A direct invocation adds no named step to the diagnostic path.
A checked helper can receive an inline closure in a position outside its declared rows without taking on the closure’s host calls.
The helper must already satisfy the bound for arbitrary callbacks in that position.
An intermediary can copy a callback and pass it on under the same rule when every use leaves the callback outside the row.
If a function returns its checked parameter directly, the checker can still use that parameter’s row when the result type omits it.
For a choice between such functions’ results, check the position against every possible target before skipping an inline callback body.
Any explicit contract on the callback still applies.

For a helper over supported data and callbacks over that data, the checker can also prove a parameter unused by inspecting every possible target.
The proof covers a direct closure or a closure wrapped in `ref/nullable`.
Consecutive standard options may surround either form, including the implicit wrapper for a supplied optional argument.
Check aggregate visibility in the lexical context of the call, including when a captured lambda runs in another function.
Follow named declarations across imports and use the checked parameter slot even when arguments are reordered.
Missing bodies and unknown targets prevent the proof.
A declared callback contract still applies to an unused input.
Count references inside nested closures and distinguish shadowed names by binder identity.
An unused slot does not invoke the body of an inline or locally bound callback.
Keep setup effects and inspect any other uses independently.
Escaping uses retain the conservative walk.
Effects of evaluating the initializer still count in the enclosing function.
The receiver accounts for the promised effects when it invokes the helper, including after returning it through a factory.
Captured functions retain their own obligations.

When a named function takes a forwarder, inspect an inline forwarding lambda with its original bindings and the actual receiver at each invocation.
A locally bound lambda can use the same proof when its uses stay within checked calls.
For a choice of forwarders, combine all possible invocation targets.
Check effects of conditions, match subjects, guards and earlier initializer expressions even when the relay ignores the result.
An inferred local choice retains the receiver contract at later uses.
Forwarding the same closure recursively can reuse a previous visit.
When recursion creates new forwarding closures, inspect their bodies conservatively to keep the search finite.

The checker can also [project a static method’s host calls](row-polymorphism.md#static-method-effects) from a bounded type parameter.
Generalize row variables in function signatures and instantiate them freshly at each use.
Unify rows across higher-order calls and preserve the relationship through local aliases and imported signatures.
Count a repeated host import once and keep unresolved rows distinct from the empty row.
Check inferred requirements against explicit `:effects` upper bounds.
Retain a path to any offending import and compare emitted Wasm and host traces with the original checker.

## Rows on returned helpers

A function can return a [helper](../../.claude/skills/dx/references/language/returned-helpers.md) whose host bound depends on callbacks supplied later.
For example, `(-> (-> i32/T) i32/T :effects [(row 0)])` binds its first callback input on each invocation.
The function that constructs this helper accounts for its own setup effects separately.
Check every returned value with arbitrary callbacks in the helper’s granted positions.
The helper must cover any other host access with fixed imports.
At each use, combine those imports with the actual callbacks in the listed slots, even if the body ignores one.
Calling a copy of the same helper instantiates the row again.

A numeric row position or a named row binder on an input of the returned arrow introduces a local scope.
Names then resolve only against that arrow’s inputs and can shadow a producer’s row names.
Use `(call parameter)` to add a producer dependency alongside local rows.
Without local binders or numeric positions, `(row E)` on a returned arrow still refers to the producer’s inputs.

For example, `(-> (-> A) A :effects [(call save) (row 0)])` allows a returned helper to invoke both a captured `save` and its own first argument.
Resolve the captured input when the producer is called and the local argument afresh at each invocation.
The helper’s fixed imports and both dependencies contribute to each call, even if its implementation ignores one.
Constructing the helper still accounts for setup alone.
Producer dependencies can also select [immutable fields and result cases](row-polymorphism.md#row-polymorphism-and-proof-obligations).
A case selection in one scope never authorizes the same case in the other.

When both scopes use slot zero, `dx type` marks a local binder inside the returned arrow.
On an arrow with both kinds of dependencies it displays `(call 0)` for the producer’s first parameter and `(row 0)` for the helper’s first input.
Write the producer’s parameter name in source.
An input outside the local rows can still reach a captured callback through an argument or shared mutable state.
A named producer can return a lambda directly or choose between lambdas with `if`, `select` or `match`.
Defer an ordinary inline callback outside the local rows only if every possible returned lambda leaves that parameter unread.
When an `if` tests a direct parameter whose argument has a known Boolean value, inspect only the selected branch.
A `do` or `let` can precede the choice or supply the test when setup cannot return another helper first.
Keep the enclosing bindings when a selected branch returns a local alias.
With `select`, narrow the result to the selected operand only when neither operand can return early.
Include setup in both operands even when the result is known.
Make this choice separately at each call, including when the condition comes from a captured parameter of a returned lambda.
Count reads inside nested closures and follow immutable aliases by binder identity.
For `let` and `do`, check the lambdas delivered by early returns as well as the final value.
The producer still accounts for the effects of conditions, guards and setup.
Resolve a producer called through a chain of immutable bindings to the named function.
When a wrapper returns a parameter, follow the argument supplied for that parameter.
Trace the final value back through `let` bindings and the last expression of a `do`.
Match immutable copies by binder identity, including copies made inside an initializer.
Include the value of every explicit return from the wrapper, including returns in an initializer, condition or guard.
When every path returns, no extra helper can arrive by falling through.
A checked operand after a guaranteed exit supplies no callback, even inside one arm of a larger choice.
A return inside a nested lambda exits only that lambda.
For a plain arrow without an effect bound, check the same input in every returned lambda and every supplied helper.
For `if`, `select` and nonempty `match` expressions, follow every possible result back to a lambda or a parameter.
An unread input discharges only its own obligation.
The call still needs a known target or a suitable effect bound.
Check each distinct parameter once, even when multiple branches return copies of it.
Every supplied helper must ignore the same input.
Keep the effects of computing each condition and guard even when it returns a helper directly.
Match each parameter to its argument by slot so named arguments may appear in any order.
Omitted arguments and destructured parameters do not establish this proof.
Keep checking setup effects in every argument and any independent uses of the same callback.

A function can return the helper directly or as a [nullable reference](../../.claude/skills/dx/references/language/returned-helpers.md#a-nullable-helper).
An alias can name the arrow or the complete result.
Consecutive [standard options](../../.claude/skills/dx/references/language/returned-helpers.md#an-optional-helper) can surround either result.
Resolve helper rows and fixed imports in the defining scope of each alias.
An alias has no producer parameters to capture.
Write an arrow that mentions `(call seed)` directly on the producer.
Match `Some` or use `try/option` to extract the helper.
When the producer returns a known option case or a known null or non-null reference, check only the reachable match arms.
A known boolean argument can select the constructor in a final `if`.
Keep the helper’s declared permissions on a present value and count calls in the producer and its arguments in either case.
For an unknown flag, combine the possible constructors at each option layer.
For example, choosing between `None` and `Some (Some h)` cannot reach a `Some (None)` arm.
Likewise `None`, `Some null` and `Some (non-null h)` take distinct arms even if invoking the helper has no host effects.
A choice between null and non-null retains the possible calls of the non-null helper.
A producer can also use an early `return` in a conditional before the ordinary result.
Follow a known flag and otherwise include the returns from both branches.
Include the ordinary result only when a path reaches it.
In a sequence or binding, `try/option` on a known `None` returns the outer `None` before the producer reaches its next step.
A known `Some` continues and an unknown operand allows both outcomes.
Count calls made while evaluating the operand on either path.
Keep the declared bound when an unresolved exit in a guard or operand can bypass the constructor.
When a match binds the non-null helper or `ref/require-non-null` narrows it, instantiate the local rows at each invocation.
Check effects from the null branch separately.
Use the ordinary helper rules for data and callback positions, including result case selection.
A receiver requiring checked inputs cannot be returned.
A positional row cannot serve as a fixed permission in storage.
Check each alias use in its own context, even when a previous result used the same alias.

Each [returned result case](../../.claude/skills/dx/references/language/result-helpers.md) can carry its own helper beneath consecutive options and a nullable reference.
Check the local positions against the inputs of that case’s arrow.
A producer can grant different captures to each case.
When the producer returns a known `Ok` or `Err`, keep the selected payload’s permissions and exclude the unreachable match arm.
An unresolved condition keeps every possible case with its own permissions.
Include effects from evaluating the arguments and producing the result in either situation.
Check early errors from `try/result` against the error helper’s bound, including errors produced by a mapper.
For a producer with a known operand, a failed `try/result` or `try/option` with `:error` can select the outer `Err` before the ordinary return.
A successful operand reaches the next step.
An unknown operand keeps both paths possible.
The [recovery example](../../.claude/skills/dx/references/language/result-helpers.md#mapping-an-error-to-a-helper) checks a mapper that constructs a new helper from data.
The other case must carry data or a bounded callback.
The [returned helper models](../../verify/returned-callbacks.md#rows-on-returned-helpers) compare written and inferred effects and check repeated invocations with swapped arguments.

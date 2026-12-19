# Parameter and result permissions

[Specification](../../spec.md) · [Typed effects](index.md#typed-effects) · [Glossary](../glossary.md)

The self-hosted compiler accepts [host-access bounds](../../.claude/skills/dx/references/language/host-access.md) on public and private named functions.
`:effects []` requires host independence across helpers and recursive groups before tree shaking.
A nonempty bound such as `:effects [read clock/read-nanoseconds]` permits calls to the listed `import/fn` or `import/values` declarations.
Entries resolve in the declaring namespace and must be unique by declaration identity.
An ordinary helper, an imported resource or an unknown name cannot stand for an imported function.
A named row on one callback payload of a required `result/T` grants only that case when the other payload binds a different name.
For a result carrying two callbacks, `dx type` distinguishes `(row 0 Ok)` from `(row 0 Err)` in the first slot even when neither callback binds a row.
A shared name keeps the whole-slot display `(row 0)`.
A returned closure can defer a captured callback through a chain of named helpers that ends by invoking the callback.
Each call must preserve the data arguments by slot, even when labels change their written order.
A closure or helper can copy local inputs through `let` and `let/*` before the call.
The checker follows the original bindings through shadowing and checks setup calls even in unused bindings.
A closure can match a copy of a captured enum and retain the dependency on the selected payload.
A closed dispatcher matching a copy of its own input selects the case separately at each call.
For an ordinary match with a known tag, the invocation check can select the first matching arm when every arm has an irrefutable payload and no guard.
The checker retains evaluation of the subject and arguments and checks written callback contracts independently.
This lets a pure caller pass a host callback to `result/map` for a known `Err` while the general helper type still includes the callback row.
An inline mapper can keep its captured environment through named wrappers that forward it to a checked match.
The checker follows immutable copies and labeled argument slots and falls back to eager checking when the callback can escape.
A cycle alone cannot establish a callback dependency.
A returned callback can declare a dependency on either named result case or both.
The checker verifies this promise separately from construction and substitutes only the permitted cases when the callback runs.
A higher-order helper can likewise grant one callback in a result input using a local name or a position and case such as `(row 0 Ok)`.
A receiver alias cannot widen the permission or switch cases.

A required parameter such as `(f (-> A B :effects []))` on a named function requires a host-independent callback.
The guarantee belongs to invocation of the supplied callback.
Evaluating the argument expression still contributes to the caller’s own effects.
The checker proves the requirement at each direct call, including calls written with `apply` or labeled arguments.
It checks all possible targets even if the helper ignores the argument or the caller has permission to use the host.
A named function can satisfy the requirement by its body without an explicit annotation.
Captured callbacks retain their defining bindings and a forwarded unrestricted parameter fails the proof.
No `(call f)` permission is needed or accepted for such a parameter.

A nonempty callback bound such as `(f (-> i32/T :effects [read clock/tick]))` permits a subset of the named host imports.
Each name must resolve to a distinct `import/fn` or `import/values` in the declaring namespace.
Two declarations of the same host module and field are distinct permissions.
Inside the helper, calling `f` requires accounting for its entire allowance.
A caller supplying a known callback can rely on its narrower effects.
The argument must meet its bound even when the helper never calls it.
Use `(call f)` only for an unrestricted callback.
The inner bound checks the callback independently of the outer function’s own host access.

The same checks apply to typed native callbacks such as `(f (FnRef i32/T :effects [read]))`.
Use `ref/func` for a single result or `ref/values` for native result slots such as `(FnRef [i32/T i32/T] :effects [fetch])`.
The result list precedes the effect list.
Only a known target with the expected non-null signature can satisfy the callback requirement.
Ascribing `funcref`, `non-null-funcref` or a nullable type hides the more precise source type.
A cast or null check alone cannot prove what a callback may call.
Constrained helpers themselves cannot become native references.

A standard result parameter can carry a bounded callback in `Ok` or `Err` when the other case carries data or another bounded callback.
Each case has its own permission list.
Consecutive standard options can wrap the result when both permissions are fixed or one case carries data and the other has a fixed permission.
The checker verifies all possible callbacks before the call even if the helper discards the argument.
A known opposite case adds no invocation effects.
The same contract can be shared across checked boundaries through a type alias.

A parameter may wrap the bounded callback in consecutive standard options, including through a namespace alias.
A required option takes an explicit value.
With `:optional`, a direct call can omit the argument or supply its payload by label.
An `apply` call takes the full option in either case.
Every possible present callback must meet its bound even when the helper ignores it.
Omission and known absence contribute no invocation effects.
The expressions constructing the option still contribute their own effects.
With `:default (variant _ None)`, omission supplies the absent case and a written argument must be a full option.
The declaration and any checked alias must agree on how arguments are supplied.
Other defaults and unrelated generic containers cannot carry this guarantee.

The guarantee applies to a named declaration or a local alias of that declaration.
An unannotated `let` or `let/*` alias preserves every requirement and specializes generic declarations at each use.
A local alias of a nongeneric helper can explicitly require host independence in additional callback slots.
Each slot must retain the declared type.
An alias can narrow a permission list and cannot widen or remove it.
The checker uses the alias selected at that call, so a stricter alias has no effect on other uses of the same helper.
It reports the first failing callback argument in source order.

A required parameter such as `(k (-> (-> i32/T :effects []) i32/T))` accepts a helper that takes a host-independent callback.
The receiving function must prove that every callback it supplies to `k` meets the requirement, including through `apply`, local aliases and captured calls.
The inner guarantee says nothing about host access by `k` itself.
Use `:effects [(call k)]` when the receiving function delegates host access to that helper.

A named helper can be passed directly if each slot it restricts is also restricted by the receiving parameter.
A helper accepting callbacks with `[read write]` can fill a slot whose caller promises to supply only `[read]` callbacks.
The reverse would let the caller pass `write` to a helper that excludes it.
An ordinary helper can accept the same checked arguments.
Forwarding a helper parameter uses the same rule.
A checked argument can select a helper with `if`, `if/likely`, `if/unlikely`, `if/let`, `match` or `select`.
Check each result arm against the receiving slot before joining types, including arms behind constant conditions.
Only the result arms inherit that slot.
The final expression of `do`, `let` or `let/*` can also supply a checked helper.
Earlier expressions still contribute their effects and cannot use the slot to hide a requirement.
An initializer that happens to be returned by name may have other uses, so it receives only inference hints.
Conditions, scrutinees, guards, casts and generic identities cannot use it to erase a requirement.
The host access report includes all possible targets even when the emitted code selects just one.
Only one level of checked helper inputs is supported.

A named function can declare a closure result such as `(-> i32/T :effects [read])` or a native result such as `(FnRef i32/T :effects [read])`.
Each explicit return and the final expression must independently satisfy this promise even if the result is discarded.
A return inside a lambda belongs to that lambda.
Parameters captured by a returned closure need sufficient bounds for every call the closure makes.
The producer’s outer `:effects` list covers construction, including callbacks invoked before returning.
A direct call to the producer supplies its declared permission set when the resulting callback is invoked or passed to another helper.
This is an upper bound even when a particular call returns a host-independent function.
A receiver with a narrower allowance rejects the result.
Recursive construction can conservatively count nested lambda bodies when the same producer is entered again.
A native producer can return `(ref/func read)` or use `ref/values` for multiple slots such as `(FnRef [i32/T i32/T] :effects [fetch])`.
A matching type annotation preserves the producer’s permission set.
A runtime cast can recover an erased signature but cannot prove its host access.
A result may wrap either representation in consecutive standard options, including through a namespace alias.
For example, `(option/T (-> i32/T :effects [read]))` requires every possible `Some` payload to satisfy the declared bound.
Returning `None` requires no callback proof but still checks the expressions evaluated to construct it.
A caller can match the option or forward it to a compatible option parameter.
The declaration supplies the upper bound for any present payload even when a particular call returns `None`.
A standard result may carry independent callback permissions in both cases.
A directly returned result can use fixed permissions, input dependencies or a combination of both in either case.
A result beneath standard options can use independent fixed permissions.
An inline error mapper pays for immediate host access during propagation and checks any returned callback against the error case’s own bound.
The producer checks each explicit return and the final value separately.
For an error callback it also checks each propagated `Err`, mapped error and `try/option` fallback.
A caller can propagate the declared bound through another result without invoking the callback.
The result annotation cannot introduce a callback bound through an arbitrary generic container.

[Fixed callback contracts](../../.claude/skills/dx/references/language/callback-bounds.md) now check every present payload beneath nested options.
The [nestedBounds model](../../verify/optional-callbacks.md#result-and-nested-bounds) compares imported helpers with inline and aliased contracts.
The [program tests](../../compiler/program.test.dx) check discarded constructors, record updates, mutable assignments and returns.

[Callback rows](../../.claude/skills/dx/references/language/forwarding.md#passing-a-callback-through-an-option) retain the original parameter slot across nested options.
[Generated checks](../../verify/optional-callbacks.md#nested-options-and-delayed-results) compare inferred and written rows on imported helpers, including concrete host calls and setup effects.

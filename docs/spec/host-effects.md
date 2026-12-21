# Host bounds and design goals

[Specification](../../spec.md) · [Typed effects](index.md#typed-effects) · [Glossary](../glossary.md)

Typed errors and runtime host grants already cover parts of the problem.
The static check follows named calls and known callbacks and rejects host imports outside the declared set.
It conservatively rejects operations whose host access cannot yet be determined.
The checker tracks callback dependencies by parameter name.
An empty host bound permits local mutation, including changes that another reference can observe.
A [callback row](row-polymorphism.md) can use a record whose writable fields hold data.
The checker still cannot use a mutable field’s initial value to determine which callback will run.
It follows a native callback through a direct `throw` to a matching `catch` or `catch/ref` when the operands are local variables, literals or function references, including nullable references.
This also works through enum payloads and immutable record fields constructed from those values.
A throw can read a callback through nested fields if evaluating the receiver cannot deliver another payload.
An `if` or `select` inside an operand can supply either callback.
The checker inspects the condition and both operands for earlier throws, including the discarded value of an eager `select`.
An explicit [return inside an operand](../../verify/optional-callbacks.md#returns-inside-computed-operands) can bypass the selection or an enclosing constructor.
The checker only replaces a return with its value when the surrounding branch or sequence would return that value unchanged.
When a callback factory can return early, the checker combines the returned callbacks with the ordinary result.
This includes a return while evaluating an ignored argument and excludes returns from nested lambdas.
A [factory ending in `try`](../../verify/exceptions.md#aggregate-and-result-handlers) can supply a closure or native reference through normal completion or a handler.
The checker combines those targets and keeps a callback unresolved when it cannot determine which payload reached the handler.
When a protected expression returns from the function, evaluating the returned value can still throw to its handler.
For an eager `select`, either choice or the condition can deliver a callback before selection completes.
When a protected expression always exits, only explicit returns and handlers can supply the callback.
The invocation check follows each operand through the first guaranteed exit in a sequence or interrupted call.
Later returns cannot reach the caller, though their declared callback contracts still apply.
It checks the operands of each scalar instruction even when a handler ignores the result.
When a throw operand supplies a callback through a `do`, `let` or `let/*`, the checker includes every step, binding initializer and result in the [check for earlier throws](../../verify/exceptions.md#throws-in-expressions-and-branches).
A Wasm trap bypasses the handler while a call in an operand can deliver a different callback.
An immutable array read retains the selected slot for a known index and combines the possible callbacks in a known array otherwise.
The checker includes both the index and any array initializers when checking for earlier throws.
When `if` or `match` selects a throw, the checker combines possible values at each payload position separately for each local tag.
Distinct imported tags can share one runtime tag, so a handler can rely on an imported payload only when all possible imported throws use its declaration.
An arm can pass a callback from its pattern to the handler.
A protected `let` can pass a locally bound callback and the checker includes throws from every initializer and every step of a `do` sequence up to the first definite exit.
The checker also follows a direct call to a [private helper](../../verify/exceptions.md#private-helper-throws) with no type parameters whose entire body is a single throw.
It evaluates arguments in the caller and resolves the payload in the helper’s scope.
The call supplies no ordinary callback result.
If a predicate, scrutinee, guard, call argument or payload operand can deliver a competing exception, the handler’s callback stays unresolved.
The same uncertainty applies to calls with unknown behavior.
For a callback returned directly or inside a record, enum or immutable array, the checker combines the possible results of the protected expression and its handlers.
An [enclosing handler](../../verify/exceptions.md#enclosing-handlers) adds no callback choice when the inner expression can throw only one local tag and its first matching handler supplies a direct value.
This applies through any number of immediately nested `try` expressions.
A rethrow, a competing tag or an unknown call keeps the enclosing handlers possible.
The checker still inspects calls and callback bounds in every handler.
A throw or rethrow produces no normal value.
The checker can infer rows for higher-order helpers and substitute closed rows at eligible calls.
General row unification and quantification in the type checker remain planned.

Named functions can declare a dependence on a callback’s effects with `(call f)`.
They can also name a [static method effect](row-polymorphism.md#static-method-effects) without taking a callback argument.
Function types can carry concrete upper bounds on host access.
Required callbacks and callbacks inside consecutive standard options support empty and named effect bounds without knowing their callers.
Named functions can promise a checked closure or native callback result.
A result bound may combine fixed host imports with `(call f)` for an individual callback or `(row E)` for a group of direct, optional or result-wrapped callbacks.
Each slot or result case may occur only once in the bound, including when a named row overlaps an individual dependency.
Each reference resolves to the enclosing parameter and uses that input’s effect row at the call site.
The dependency says nothing about the arguments passed to that input or the value it returns.
Only the proof of a returned callback can use these permissions.
Construction, field initialization and passing a callback to another checked function have their own obligations.
A standard option can wrap the entire result or a callback in either case.
Each case can have its own number of option layers and its own permission list.
The checker distinguishes an absent outer result from a present case with no callback.
Record fields check direct, option-wrapped and result-wrapped callback bounds at construction, replacement and assignment through aliases.
Enum payloads check the same bounds at construction and carry them into case patterns.
Check higher-order calls, trait dispatch and imported signatures across library boundaries.
Keep the syntax open until those cases work together.

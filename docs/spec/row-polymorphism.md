# Row polymorphism and proof obligations

[Specification](../../spec.md) · [Typed effects](index.md#typed-effects) · [Glossary](../glossary.md)

A host effect can depend on a [static method](#static-method-effects) selected by a bounded type parameter.
dX also supports rows tied to callback positions.
In a function with an explicit host bound, a named callback can bind a row with `(-> i32/T :effects [(row E)])`.
The callback may be a required input, the innermost payload of consecutive standard options or either payload of a required standard result.
Both direct functions and higher-order helpers can receive that result in consecutive standard options.
One case can carry data and the other a callback, or both cases can carry callbacks with shared or independent rows.
The outer option may be required, optional or defaulted to `None`.
A supplied `:optional` argument gains exactly one `Some` layer and a defaulted parameter accepts the whole option.
A bare result with a named callback row still requires a supplied argument.
The checker follows `Some` through every layer before selecting the callback case.
The opposite payload can carry data or a callback with a fixed host bound.
A direct function can bind different names on the two callback payloads and grant either or both in its own bound.
Use `(call task Ok)` or `(call task Err)` to select a payload directly in either the immediate or returned bound.

A shared name or `(call task)` covers both payloads.
Only a shared name ties the two inputs together for inference.
Without annotations the checker infers separate dependencies for the two cases.
Returned callback contracts can grant either or both case names independently.
A returned bound can also name an immutable callback field with `(call (get box task))` and select a result payload with `(call (get box task) Ok)`.
The checker follows the field path on the actual argument at each call.
An inferred return can combine field dependencies with direct callback positions.
Repeated reads of the same field contribute one dependency.
A mutable step or an unresolved alternative prevents the checker from reporting a complete inferred path.

A function can return a lambda directly and leave its host calls to the caller that invokes it.
For this check the lambda must return supported data.
It can [capture data and callbacks](../../verify/returned-callbacks.md#sequences-composition-and-choices) if it calls each captured callback directly or passes it to a helper that invokes it.
Each helper must take only required parameters and pass every data input through exactly once.
The callback can occupy any parameter slot and move between slots as helpers call one another.
Labels can change the written order of the arguments.
The last helper can invoke one callback or [compose several callbacks](../../.claude/skills/dx/references/language/forwarding.md#composing-captured-callbacks).

For a composition such as `(second (first x))`, every parameter of the last helper must appear exactly once as a call target or a data argument.
Immutable local copies can refer to the same parameters.
The checker verifies the callback inputs, outputs and remaining data arguments in the factory’s namespace after substituting the helper’s type arguments.
An extra call, a default argument or an intermediate value containing another callback prevents this proof.
The checker follows the body at each invocation to preserve the order and source of the host calls.

When the [factory](factory-rows.md) is also generic, substitute its type arguments before proving that the intermediate values carry only data.
In the [order example](../../releases/v0.12.0.md), both the price and announcement functions map an integer to an integer.
The first passes an integer between steps and the second passes a Boolean.
The calls have distinct captures and the type queries place both callback rows on the returned functions.
Constructing a function in this example needs no host permission.
Any call made during construction still contributes to the factory's own row.
An open type variable in the unspecialized definition cannot prove this property for every use.

When a returned lambda captures a callback parameter directly, its helpers can permute the callback’s data arguments.
The callback’s inputs and results must pass the data checks below in the factory’s namespace.
The checker follows the actual argument slots through every helper when the closure runs.
For example, a callback that indexes an immutable table with its first argument will read the second input after a swap.
Only a chain that invokes one callback and preserves data order at every step can be replaced by its captured callback during analysis.

Calling through an immutable local copy keeps the original callback’s effects even after a new binding shadows its name.
An unused callback or an unused local copy contributes no invocation effects.
When the caller chooses an unused callback, evaluating the condition still counts at construction.
Evaluating the arguments still contributes to the caller’s effects even if it discards the lambda.

At two calls to the same imported helper, the checker substitutes each call’s own callback effects even when both calls use the same type arguments.
The [repeatedRows model](../../verify/helper-rows.md#independent-calls-across-a-library-boundary) checks this substitution against observed host calls.
When an imported helper ignores a callback, the checker still charges any host calls that initialize its captures.
The `importedCaptures` model checks that distinction with separate permissions for construction and invocation.

Higher-order helper types can select one callback by name or by position and case.
An omitted optional callback, a known `None` or the data case of a result contributes no invocation effects to the helper or a returned closure.
The checker follows a known `->` or `FnRef` through `ref/nullable`, `ref/require-non-null` and `non-null` patterns.
A nullable callback can supply a named row or a dependency written as `(call f)`.
A dependency can also select an immutable field that holds the nullable callback.
Each enclosing standard option stays visible in the inferred type.
A null reference contributes no callback target.
The [default checker](../../compiler/default.dx) accepts `(ref/null _)` only for a declared nullable type after alias expansion.
An [omitted argument or field](../../tests/nullable-defaults.test.dx) produces a null of the specialized type.
An explicit override still needs to satisfy the [callback bound](../../verify/optional-callbacks.md#nullable-and-optional-bounds).
`None` and `Some null` can select different fallback expressions.
The checker still verifies fixed host imports in the fallback branch and effects of evaluating the argument.
An unknown nullable callback keeps an indirect call unresolved even when another branch has a known target.
An enclosing `:effects [(row E)]` permits the helper to invoke any callback binding that name.
Multiple binders contribute their union and each call substitutes its own arguments.
The name is local to the function and occupies a separate namespace from types and values.
The checker rejects unknown names and duplicate permissions for the same callback.
A variable part of a row requires a callback dependency or a static method selected by a type parameter.

For a helper that logs and invokes a callback with host effect row `ε`, the inferred requirement is `{log} ∪ ε`.
The [query notation](../../.claude/skills/dx/references/language/helper-bounds.md#named-rows) uses `(row 0)` for the first parameter and numbers subsequent positions from there.
Repeated invocations share a slot and each invoked closure parameter contributes its own slot.
The compiler derives this information on demand from the checked body and renders imports in the querying namespace.
Unknown operations leave the type unrestricted.
Type queries do not change emitted code.

When checking a host bound, the compiler can prove a call by combining the helper’s fixed imports with those of each invoked callback.
It substitutes each call independently and merges imports by declaration identity.
[Inferred rows](../../compiler/position.test.dx) count a repeated import once per row, even when a returned callback reaches it through separate helpers.
Two declarations targeting the same host field still require distinct permissions.
This proof accepts the built-in values listed below as helper results, value parameters, generic arguments and callback inputs or results.
These values cannot carry a callback across a call.
A required closure or native function reference can supply a row, as can an unbounded callback inside consecutive standard options or one standard result.
A result with two callbacks uses one parameter position for both cases and checks the data restrictions on both signatures.
The option parameter may be required, optional or defaulted to the absent case.
The helper and callback may take or return nested records, enums and typed arrays.
Check each record field in its declared type, including mutable fields.
Writes through aliases must preserve that type.
A mutable field can hold a counter or another record of data.
A declared callback or erased reference prevents this proof.
Casting a parent to a child can reveal additional fields.
The parent’s row grants no permission to call a callback stored in a child field.
For an `array/type` declaration, check the element in its declared storage type, including through aliases and nested arrays.
Packed elements contain integers and mutable array elements follow the same data restriction as immutable ones.
The four built-in [recursive arrays](../../.claude/skills/dx/references/standard-library/arrays.md) qualify because each non-null element has the same type as its array.
The proof needs no traversal of the stored values, even if a mutable array contains itself.

The same data check applies to generic arguments after substitution.
Check all type arguments, specialized fields and case payloads in the helper’s namespace.
Within one proof, visit each declaration with the same resolved arguments once.
An exact recursive edge introduces no new obligations, but the first visit still checks every other field and case.
Fall back to concrete traversal on expanding recursion, an inaccessible or unresolved type or an unsupported leaf.
Limit each proof to 128 distinct record, enum or declared array types and fall back if it needs more.

For a generic helper, check the inputs and results after substitution at each call.
Only a callback declared inside the option supplies a row, even when a bare payload variable resolves to a callback.
An omitted callback contributes no invocation but host imports in the fallback still count.
Type queries use the resolved arguments at the call site to select trait implementations.
The checker caches each declaration’s rows separately for each ordered sequence of type arguments.
An unresolved trait call outside a written method dependency leaves the inferred arrow unrestricted.
Each invoked callback can resolve to one or more named functions or forwarded parameters with supported inputs and results.
A choice joins all their imports and caller slots.
An unresolved alternative prevents a proof from the remaining alternatives.
An unused parameter contributes no invocation effects, even when its argument is a choice.
A forwarded parameter contributes its slot in the caller’s signature.
Substitution is simultaneous, so swapping two arguments swaps their dependencies and passing one argument twice contributes one slot.
A checked `(call f)` permission covers only the corresponding binder.
Any fixed imports remain separate obligations even if the caller also grants a callback permission.
Supported scalars are `unit/T`, `bool/T`, `i32/T`, `i64/T`, `f32/T` and `f64/T`.
The other supported built-in values are `v128/T`, `i31/T`, `text/T`, `byte-array/T`, `immutable-byte-array/T`, `u16-array/T` and `immutable-u16-array/T`.
Packed array writes can change the contents of a buffer without invoking a host function.

Both `array/T` and `immutable-array/T` qualify when their elements recursively resolve to supported data.
A `Nullable` reference qualifies as data when its non-null payload qualifies.
For example, `(Nullable (array/T (Nullable text/T)))` can cross a helper boundary, while `(Nullable any/T)` can conceal a callback.
A written helper contract can use a concrete record or enum in any value position if the same data check succeeds in the declaring namespace.
A bare type variable is also allowed in a value position but cannot identify a callback slot.
An unresolved element type, a callback or an erased reference such as `any/T` prevents this proof.
Other calls and any unsuccessful proof use the concrete traversal, which retains a shortest diagnostic path.
The caller still accounts for effects incurred while evaluating its arguments.

A type alias for a callback arrow can carry fixed host imports and local row positions.
Check each alias body with its own type variables and resolve permissions in its declaring namespace.
A parameter using an alias enforces the expanded contract, including through another alias or a typed local binding.
Fixed callback contracts also work on function results, record fields and enum payloads.
Use `(Nullable (-> i32/T :effects []))` for a null reference or a host-independent closure.
A nullable `FnRef` can likewise restrict the imports a native function may call.
The checker follows an alias of the callback or its nullable wrapper and checks every supplied value even for an unused argument.
A nullable callback result can also depend on the enclosing function’s inputs through `(call f)`.
Each position accepts consecutive standard options around a fixed contract.
A helper row that depends on its own inputs can appear on a checked parameter or a [returned helper](helper-positions.md#rows-on-returned-helpers), including either case of a standard result.
The checker rejects contract aliases inside arbitrary generic containers.

In each of these helper positions, `(-> (-> i32/T :effects [(row E)]) i32/T :effects [(row E)])` binds `E` to the helper’s first input.
A helper with local row binders resolves its row names only against its own inputs.
Those names can shadow an enclosing function’s rows and never escape the helper.
A [returned helper](helper-positions.md#rows-on-returned-helpers) can combine those local rows with explicit `(call parameter)` dependencies from its producer.
A shared name expands to all matching positions before the checker validates duplicates and callback types.

## Static method effects

A named function can use `(call (method/ref Trait method T))` in its immediate host bound.
The [method reference](../../.claude/skills/dx/references/language/queries.md#static-method-effects) must select a static method on a bounded type parameter `T`.
For a generic method, write `(call (method/ref Trait (method Type ...) T))` with every method type argument present.
Resolve the type arguments in the caller's scope and check their bounds.
Each type argument must be closed and provably data, even when it appears only in the result.
After substitution every method parameter must be provably data in the declaring trait’s namespace.
This excludes callbacks, erased references and unresolved uses of `Self` or an associated type.
The [JSON example](../../.claude/skills/dx/references/language/queries.md#static-methods-with-data-arguments) passes a parsed tree through a generic reader.
Neither an instance method nor a concrete receiver can introduce this dependency.
Callback contracts, field permissions and returned arrows cannot grant it.

Resolve the method to its declaring trait, including inherited members.
The declaring trait, method name, receiver binder and ordered method type arguments identify the dependency.
Compare the resolved types after expanding aliases.
Repeated grants of the same dependency are invalid.
At an open call, substitute the caller’s receiver before matching the grant.
If the call misses a method grant, show its ordered type arguments in the caller's namespace beside the written permission.
Two type parameters with the same bound remain distinct.
A helper’s own host calls and any callback requirements remain separate obligations.
The method grant never covers evaluation of an argument such as a call to a host clock.
Type queries on the method name in a grant show the same input and result types as its reference.

At each concrete call, follow the selected implementation with that call’s type arguments.
An unresolved operation prevents an empty host bound.
When a static method returns a callback, check every argument and the work of producing the callback.
For a [generic method](../guide/method-effects.md), specialize its own type arguments as well as the receiver before looking up the implementation.
Each method type argument must be closed and both the type arguments and the parameter types must be provably data.
An open receiver can project the immediate method dependency with the same data types.
The [specialization verifier](../../verify/helper-rows.md#static-method-effects) checks that changing only a granted type invalidates the promise.
Follow the returned callback separately if its implementation is known and the caller invokes it.
This also applies to a callback stored in an immutable field of a fresh record.
The checker follows such a field through a local alias of the method reference, even when the method takes a record argument.
A mutable field can change between construction and invocation, so the original target alone cannot justify a call through it.
An open or recursive producer with no known target cannot prove a promised callback bound.
The [methodResults verifier](../../verify/helper-rows.md#callbacks-from-static-methods) distinguishes immediate calls from calls delayed by a lambda.
The [methodCaptures verifier](../../verify/helper-rows.md#callbacks-from-static-methods) also checks callbacks that capture a method argument.
The [methodFactories verifier](../../verify/helper-rows.md#callbacks-from-static-methods) specializes the same method at two data types and swaps the two receivers.
The [methodInputs verifier](../../verify/helper-rows.md#static-method-arguments) checks calls through aliases and evaluation of later arguments.
The [methodRows verifier](../../verify/helper-rows.md#static-method-effects) compares both receiver orders, aliases and concrete host traces.
General quantification and unification of arbitrary rows remain open.

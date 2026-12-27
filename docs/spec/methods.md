# Bound and unbound methods

[Specification](../../spec.md) · [Traits and generics](index.md#traits-and-generics) · [Glossary](../glossary.md)

[Generic trait methods](../../.claude/skills/dx/references/types/traits.md#generic-trait-methods) infer their own type arguments at each call with a bare method name.
Receiver arguments precede method arguments when specializing the implementation.
The compiler checks method targets even when no call selects the implementation.
A target can require fewer bounds on a method parameter than the trait declares.
It cannot require stronger bounds.
Packed trait objects require fixed signatures.
The compiler supports `trait/object` and `trait/view`.
An object introduces ordinary functions for its own method labels.
Inherited methods and methods on a view remain accessible through `method`.
Packing evaluates the receiver once and shares it across the stored closures.
An inherited method keeps its original argument and result types even when the packing namespace has no direct import for those types.

In `method`, `method/static`, `method/ref` and `method/bind`, a caller can write [explicit method type arguments](../../.claude/skills/dx/references/types/methods.md#explicit-method-type-arguments) as `(name Type ...)`.
Require one or more arguments and check their count against the method's own binders.
Resolve them in the caller's scope and keep them fixed when checking value arguments, bounds and the expected result.
Receiver inference remains independent.
The [method query checks](../../compiler/position.test.dx) follow an inherited name to the declaring trait and an alias in a type argument to the caller's definition.
On a receiver type in a static call, method reference or [effect grant](row-polymorphism.md#static-method-effects), a type query shows the resolved type and a definition query follows the written name.
[Reference queries](../../.claude/skills/dx/references/commands/types.md) include the declaration of a method, trait, associated type or type parameter in the entry file.
The method label in an implementation resolves to the declaration in the trait and its target resolves to the implementing function.

The self-hosted compiler supports [packed methods returning their own type](../../.claude/skills/dx/references/types/views.md#returning-a-packed-receiver) directly as `Self` or inside `(option/T Self)` or `(result/T Self E)`.
The generated closure packs the returned concrete value in the original view, including its type arguments and child methods.
Each call runs once and preserves `None` or the original `Err` payload.
The [packed view tests](../../tests/fixtures/packed-view.dx) exercise two implementations, inherited methods, defaults, typed errors and repeated calls.
Run [`tests/commands.sh packed-view`](../../tests/commands/packed-view.sh) to exercise the [imported method examples](../../tests/fixtures/packed-method/main.dx), inspect inferred types and check definition locations across modules.

A [packed cursor](../../tests/fixtures/persistent-cursor.dx) can return `(option/T (pair/T Item Self))` directly to `iter/unfold`.
The step keeps the item and packs the successor into the original child view.
A fallible step returns `(result/T (option/T (pair/T Item Self)) E)` to `iter/try-unfold`.
Each pull invokes the method once until the first error or normal exhaustion.
The compiler preserves the item and error values and only packs a successor for a successful item.
Only the standard option, result and pair declarations qualify, including through import aliases.
Additional parameters, yielded items, error types and other nested results cannot contain `Self`.

The self-hosted compiler supports [bound instance methods](../../.claude/skills/dx/references/types/methods.md#binding-an-instance-method) with `(method/bind Trait label receiver)`.
It evaluates the receiver once and returns a closure over the remaining arguments.
The receiver determines associated types and the expected callback signature can specialize generic methods.
The [binding tests](../../tests/fixtures/bound-method.dx) cover shared cursor state, escaping callbacks, packed results and argument order.
An immediate `(apply (method/bind Trait label receiver) args ...)` infers method parameters from the arguments and expected result.
It lowers to a direct method call with the receiver evaluated first.
Editor queries show the specialized callback type without the receiver and argument errors count from the first supplied argument.

An unannotated local such as `(let save (method/bind Keep keep x) (save 42))` can infer the callback signature from its use.
The checker retains the receiver’s lexical scope while checking the arguments in the caller’s scope.
Direct calls, `apply` and higher-order uses share one specialization across aliases.
If the signature remains unresolved, the diagnostic points to the method label.

The self-hosted compiler accepts [unbound method references](../../.claude/skills/dx/references/types/methods.md) such as `(method/ref order/Ord compare i32/T)`.
An instance callback takes the receiver first and a static callback takes only the declared parameters.
The written type selects the implementation, including inherited and default methods.
Immediate application emits a direct call and generic references share the inference rules of bound methods.

An [instance reference](../../tests/fixtures/method-reference.dx) such as `(method/ref order/Ord compare _)` infers its receiver from the first callback input or the first argument of an application.
A local reference can wait for a later call and shares the resulting signature with its aliases.
The compiler checks fixed annotation slots after specialization and reports the inferred receiver at the underscore.
A static method can infer its implementation type from the expected callback or call result when the declaration returns `Self` directly or inside a type such as `(option/T Self)`.
The first argument of a static method is always an ordinary argument.
Write the type explicitly when the result context leaves `Self` unknown.

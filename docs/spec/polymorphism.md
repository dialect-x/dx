# Polymorphic local functions

[Specification](../../spec.md) · [Type checking](index.md#type-checking) · [Glossary](../glossary.md)

[Local projections](../../.claude/skills/dx/references/types/lambdas.md) such as `(lambda [x] x)` and `(lambda [a b] b)` can specialize independently at repeated direct calls, `apply` sites and callback arguments to concrete or generic functions.
The receiving parameter must declare a function type, possibly through a type alias.
Plain aliases preserve the projection or receiver they name at binding time.
For a projection with one direct call, `dx type` shows the concrete function type at its binding.
Multiple direct calls preserve the generic binding type such as `(-> T0 T1 T1)` even when the calls share the same specialization.
A callback returned to the caller keeps its identity per binding and concrete signature, including through nested captures.
A lambda that escapes as a value still receives a single contextual signature.

[Local field getters](../../.claude/skills/dx/references/types/composition.md) such as `(lambda [(item (Box _))] (get item value))` can specialize at repeated direct calls, `apply` sites and callback arguments.
The receiver annotation selects the record or an alias.
Only type holes vary across calls.
The getter checks field visibility and reads the current value on each invocation.

[Local field setters](../../.claude/skills/dx/references/types/composition.md) such as `(lambda [(item (Cell _)) x] (set item value x))` infer the value type from the mutable field and return `unit/T`.
The value can precede the receiver.
Direct calls, `apply` and typed callback arguments specialize independently and preserve caller evaluation order.

[Local array operations](../../.claude/skills/dx/references/types/composition.md) can specialize `array/length`, `array/get`, `array/set` and `array/fill` at multiple element types.
Only `array/length` needs a partial array annotation to distinguish it from abstract reference length.
Indices and counts may be fixed `i32/T` literals or parameters.
Calls and callbacks follow the lambda’s parameter order and preserve Wasm bounds traps.

[Local array constructors](../../.claude/skills/dx/references/types/composition.md) such as `(lambda [x] (array/literal _ x))` and `(lambda [n x] (array/repeat x n))` can build arrays of several element types in one scope.
A literal may reorder and repeat inputs.
Each call creates a fresh array.
Repeating a reference shares the seed object across all slots.
Repeated calls through a chain of local forwarding lambdas also specialize the original helper.

[Local array copies](../../.claude/skills/dx/references/types/composition.md) infer source and destination elements independently.
A reference may widen during the copy while both arrays retain their original types.
The same array parameter can supply both operands for an overlapping copy.
Direct calls, forwarding lambdas and callbacks check the element types even in unused generic bodies.

[Local constructor references](../../.claude/skills/dx/references/types/constructors.md) such as `(let wrap (variant/fn o/T Some) ...)` can specialize independently at direct calls, `apply` sites and callback arguments.
A partial owner such as `(variant/fn (r/T _ text/T) Ok)` fixes the error type and infers the success type at each use.
An expected result can supply missing type arguments for a case with no payload.
Direct calls avoid closure allocation.
Callback identity is shared across aliases of one binding at the same concrete signature.

[Local enum constructor lambdas](../../.claude/skills/dx/references/types/constructor-inference.md) such as `(lambda [x] (variant o/T Some x))` can specialize independently at direct calls, `apply` sites and callback arguments.
Each input must occur at least once as a payload.
Repeated positions share the same type and value.
Each call can use its expected result to supply type arguments absent from the payloads, such as the error type of `Ok`.
For example, `(lambda [x] (variant (result/T _ text/T) Ok x))` fixes the error type and infers the success type.
Reordering inputs preserves caller evaluation order.

[Local record constructor lambdas](../../.claude/skills/dx/references/types/constructor-inference.md) specialize like enum constructors.
An expected record type can supply arguments absent from the fields, including the type of an omitted optional field.
In `(new (Box _) x)`, each call can supply a different type for `x`.
Written types, including enclosing generic parameters, stay fixed.
Named construction can omit default and optional fields.
A supplied named optional field takes the payload, while a positional argument takes the stored option.
Positional construction, named fields and shorthand all preserve caller evaluation order.
Each call creates a fresh record.
In `(lambda [x] (new Twice x x))`, the caller evaluates the argument once and the constructor stores the same value in both fields.

[Constructor lambdas](../../.claude/skills/dx/references/types/constructor-inference.md) can infer type parameters through nested arrays, nominal applications, callback signatures and aliases.
A discarded alias argument or an associated type projection alone provides no evidence.
Each call must resolve its own type arguments.
A zero-argument constructor can take all of them from the expected result.
A generic alias can also name the constructor itself.
Its fixed and reordered arguments constrain every use, and the underlying record or enum retains its identity and visibility.

[Local callback invocation](../../.claude/skills/dx/references/types/lambdas.md) infers `(-> (-> T0 T1) T0 T1)` for `(lambda [f x] (apply f x))`.
A callback may have zero or more arguments.
Reordering or repeating inputs preserves caller evaluation order.
A forwarding helper can move the callback slot and still accept a local projection at several types.

[Callback composition](../../.claude/skills/dx/references/types/lambdas.md) shares the type of each intermediate value across nested calls.
A local helper such as `(lambda [x f g] (g (f x)))` can specialize at several types.
Each callback parameter has one signature per specialization.
For multiple direct calls, `dx type` shows the shared type variables in the composition and concrete types at each call.
An incompatible callback or seed is diagnosed at the conflicting argument.
Repeated calls execute independently.
For example, `(lambda [f x] (f (f x)))` requires the input and result types of `f` to agree, while `(lambda [join f x y] (join (f x) (f y)))` only requires the types of `x` and `y` to agree.

[Returned closures](../../.claude/skills/dx/references/types/composition.md) can capture callbacks and delay their invocation.
The local helper `(lambda [g f] (lambda [x] (g (f x))))` infers independent input, intermediate and result types.
Calls at the same signature share code and retain separate captures.

[Local forwarding lambdas](../../.claude/skills/dx/references/types/forwarding.md) can specialize independently when they pass each parameter unchanged at least once to a generic function, in any order.
Repeated arguments share a value.
The input type must satisfy every destination, including trait bounds on distinct type parameters.
A direct call inside the lambda can use labels, omit default or optional arguments and wrap supplied optional payloads in `Some`.
Omitted arguments use the target’s defaults at each invocation.
An `apply` in the body requires every argument and takes complete options unchanged.
Calls to the lambda remain positional and require all inputs.
A forwarding lambda can also specialize at each callback argument where the receiving parameter declares a function type.
The same binding and signature share a closure across aliases and nested captures.
Direct calls alone allocate no closure.
Arguments evaluate once in the caller’s written order.
The lambda’s type reflects its own parameter order.
The target is resolved at the binding.
The same trait checks and specializations apply as for a named generic alias.

# Associated types and shared item types

[Specification](../../spec.md) · [Traits and generics](index.md#traits-and-generics) · [Glossary](../glossary.md)

[Associated types](../../.claude/skills/dx/references/types/traits.md#associated-types) let a trait declare `(type Item)` and each implementation define it.
Whole constructors use `:params [E]` to name their receiver arguments.
The same fold contract works directly with `array/fold` and `list/fold`.
Inside a bounded function the element stays abstract until specialization.

[Associated type projections](../../.claude/skills/dx/references/types/traits.md#naming-an-associated-type) use `(type/of Trait Member Receiver)` in function signatures and local annotations.
Private result inference preserves the receiver across arrays and callbacks.
A caller must supply evidence for the receiver independently of the item type.

[Associated type equalities](../../.claude/skills/dx/references/types/item-types.md) on named functions and generic methods can fix an item to a concrete type.
For example, `(T (Fold (Item i32/T)))` supports integer addition in a fold callback.
The checker verifies the equality at calls and rejects implementations that strengthen the method contract.

[Shared item types](../../.claude/skills/dx/references/types/item-types.md#sharing-an-item-type) use a projection on an earlier parameter.
For example, `(T Source) (U (Sink (Item (type/of Source Item T))))` lets a function write to a sink using a value read from a different type.
Generic methods can declare the same relation.
The checker follows chains in declaration order and rejects self references and forward references.

[Item parameter inference](../../.claude/skills/dx/references/types/item-types.md#inferring-an-item-parameter) lets `(fn (read-value E (T (Source (Item E)))) [(x T)] E ...)` infer `E` from the receiver.
Generic methods, named callbacks and private result inference use the same relation.
The compiler checks explicit arguments and other inferred types for agreement.
Knowing the item alone cannot select a receiver.

[Shared key lookup](../../.claude/skills/dx/references/standard-library/maps.md) infers `Key` and `Value` from a `lookup/Lookup` receiver.
`lookup/get` uses the map’s hash index or returns the first equal key’s value in an array, list or vector of pairs.
The returned option distinguishes missing keys from stored `None` values.

[Layered lookup](../../.claude/skills/dx/references/standard-library/maps.md#layered-lookup) uses `lookup/of` to pack sources as live `(lookup/T K V)` views.
Arrays, lists and vectors of views implement `lookup/Lookup` and stop at the first hit.
`vector/find-map` and `array/find-map` join the list and iterator operations for ordered searches that return a transformed value.

Child traits can use inherited associated types in new method signatures.
Two inheritance paths to the same declaration agree.
Unrelated declarations of the same name are ambiguous when used.
[Fallible folds](../../.claude/skills/dx/references/standard-library/folds.md) use this in `fold/TryFold`, which extends `fold/Foldable`.
Shared traversal stops on the first error and leaves any remaining iterator items available.

[Compound item constraints](../../.claude/skills/dx/references/types/item-types.md#inferring-parameters-inside-an-item) infer earlier parameters inside a type such as `(Item (array/T E))` or `(Item (-> A B))`.
Generic functions and methods can forward the same equality.
Repeated parameters must agree and nested projections still require a known receiver.

[Receiver items in method bounds](../../.claude/skills/dx/references/types/item-types.md#using-the-receivers-item-in-a-method-bound) let a destination require a source with a matching item.
In `(Source (Item Item))`, the right-hand side refers to the enclosing trait's item.
This also works for inherited items, default methods and the whole receiver through `Self`.

[Method projections](../../.claude/skills/dx/references/types/traits.md#projecting-an-item-in-a-method-signature) support `(type/of Source Item S)` in trait method parameters and results.
A later argument can determine an earlier callback's input.
Declaration checks also cover unused traits and projections on `Self` through a parent.

`dx check` and `dx type` recognize standard library files by their `std/NAME.dx` path.
They check the edited file in its own namespace, so a name such as `get` can coexist with field access.

[Trait member queries](../../.claude/skills/dx/references/commands/types.md) show symbolic method signatures and associated types at their declaration.
On an implementation label, `dx type` substitutes the receiver and its item definitions while keeping method parameters distinct.

Static factories accept `_` in both `method/ref` and `method/static` when the expected result identifies `Self` even through nested constructors.
For example, `json/read-with` can select the integer decoder from the expected read result.
Constructor identity comes from the declaring namespace so an unrelated type with the same name cannot supply the receiver.
The [method reference fixture](../../tests/fixtures/method-reference.dx) covers inherited defaults, immediate calls, delayed aliases and two implementations sharing an input type.
The [position tests](../../compiler/position.test.dx) check the inferred type at the underscore and the declaring trait at the method name.
